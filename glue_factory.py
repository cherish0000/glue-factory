"""
Glue Factory — capture roster data and generate an interactive HTML viewer.

Usage:
    python glue_factory.py            # listen for roster packet, generate HTML, exit
    python glue_factory.py --regen    # regenerate HTML from roster_history.json
"""

import glob
import importlib
import io
import json
import os
import socket
import sqlite3
import subprocess
import sys
import webbrowser
from collections import defaultdict
from datetime import datetime

DEPS = {"msgpack": "msgpack", "Cryptodome": "pycryptodomex"}
missing = [pip for mod, pip in DEPS.items() if not importlib.util.find_spec(mod)]
if missing:
    print(f"Installing dependencies: {', '.join(missing)}")
    subprocess.check_call([sys.executable, "-m", "pip", "install", *missing])

import msgpack
from Cryptodome.Cipher import AES

try:
    sys.stdout.reconfigure(encoding="utf-8")
except AttributeError:
    pass

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
HISTORY_FILE = os.path.join(SCRIPT_DIR, "roster_history.json")
OUTPUT_FILE = os.path.join(SCRIPT_DIR, "roster.html")
PACKETS_DIR = os.path.join(SCRIPT_DIR, "packets")

DB_PATHS = [
    os.path.expandvars(r"%userprofile%\AppData\LocalLow\Cygames\Umamusume\master\master.mdb"),
    os.path.expandvars(r"%userprofile%\AppData\LocalLow\Cygames\UmamusumePrettyDerby_Jpn\master\master.mdb"),
]


# ---------------------------------------------------------------------------
#  Game database lookup
# ---------------------------------------------------------------------------

class MDB:
    def __init__(self):
        db_path = next((p for p in DB_PATHS if os.path.exists(p)), None)
        if not db_path:
            print("[!] Could not find master.mdb"); sys.exit(1)
        self.conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        self._cache = {}
        self._chara_rels = defaultdict(set)
        for rt, cid in self.conn.execute("SELECT relation_type, chara_id FROM succession_relation_member"):
            self._chara_rels[cid].add(rt)
        self._rel_points = {}
        for rt, pts in self.conn.execute("SELECT relation_type, relation_point FROM succession_relation"):
            self._rel_points[rt] = pts

    def _text(self, cat, idx):
        k = (cat, idx)
        if k not in self._cache:
            r = self.conn.execute('SELECT text FROM text_data WHERE category=? AND "index"=?', (cat, idx)).fetchone()
            self._cache[k] = r[0] if r else None
        return self._cache[k]

    def chara_name(self, cid): return self._text(170, cid) or f"Chara#{cid}"
    def card_outfit(self, cid): return self._text(5, cid) or ""

    def card_chara_id(self, card_id):
        k = ("card", card_id)
        if k not in self._cache:
            r = self.conn.execute("SELECT chara_id FROM card_data WHERE id=?", (card_id,)).fetchone()
            self._cache[k] = r[0] if r else None
        return self._cache[k]

    FACTOR_TYPES = {1: "stat", 2: "aptitude", 3: "charuniq", 4: "skill",
                    5: "race", 6: "unique", 7: "event", 8: "scenario"}

    def factor_info(self, factor_id):
        name = self._text(147, factor_id) or f"Factor#{factor_id}"
        r = self.conn.execute("SELECT rarity, factor_type FROM succession_factor WHERE factor_id=?", (factor_id,)).fetchone()
        if not r:
            return (name, 0, "unknown")
        return (name, r[0], self.FACTOR_TYPES.get(r[1], "unknown"))

    def compute_pair_affinity(self, cid1, cid2, wsid1, wsid2):
        rels1 = self._chara_rels.get(cid1, set())
        rels2 = self._chara_rels.get(cid2, set())
        rel_score = sum(self._rel_points.get(rt, 0) for rt in rels1 & rels2)
        win_score = len(set(wsid1) & set(wsid2)) * 3
        return rel_score + win_score

    def count_g1_wins(self, races):
        n = 0
        for r in races:
            if r.get("result_rank") != 1: continue
            row = self.conn.execute(
                """SELECT ra.grade FROM single_mode_program smp
                   JOIN race_instance ri ON smp.race_instance_id=ri.id
                   JOIN race ra ON ri.race_id=ra.id WHERE smp.id=?""",
                (r["program_id"],)).fetchone()
            if row and row[0] == 100: n += 1
        return n



# ---------------------------------------------------------------------------
#  Roster building
# ---------------------------------------------------------------------------

CAT_ORDER = {"stat": 0, "aptitude": 1, "charuniq": 2}


def _get_factors(arr, mdb):
    factors = [{"name": n, "stars": s, "cat": c}
               for n, s, c in (mdb.factor_info(f["factor_id"]) for f in arr)]
    factors.sort(key=lambda f: CAT_ORDER.get(f["cat"], 3))
    return factors


def build_roster(charas, mdb, favorites=None):
    sticker_map = {f["trained_chara_id"]: f.get("icon_type", 0) for f in (favorites or [])}
    roster = []
    for ch in charas:
        card_id = ch["card_id"]
        chara_id = mdb.card_chara_id(card_id)
        name = mdb.chara_name(chara_id) if chara_id else f"#{card_id}"

        own_factors = _get_factors(ch.get("factor_info_array", []), mdb)
        own_blue = next(({"type": f["name"], "stars": f["stars"]} for f in own_factors if f["cat"] == "stat"), None)
        own_pink = next(({"type": f["name"], "stars": f["stars"]} for f in own_factors if f["cat"] == "aptitude"), None)

        char_wsids = ch.get("win_saddle_id_array", [])

        parents = []
        parent_cids = []
        parent_wsids_list = []
        for p in ch.get("succession_chara_array", [])[:2]:
            pc = mdb.card_chara_id(p["card_id"])
            p_wsids = p.get("win_saddle_id_array", [])
            p_factors = _get_factors(p.get("factor_info_array", []), mdb)
            parents.append({
                "name": mdb.chara_name(pc) if pc else "???",
                "outfit": mdb.card_outfit(p["card_id"]),
                "rental": p.get("owner_viewer_id", 0) != 0,
                "factors": p_factors,
            })
            parent_cids.append(pc)
            parent_wsids_list.append(p_wsids)

        aff_pairs = []
        for pc, pw in zip(parent_cids, parent_wsids_list):
            if chara_id and pc:
                aff_pairs.append(mdb.compute_pair_affinity(chara_id, pc, char_wsids, pw))
            else:
                aff_pairs.append(0)
        if len(parent_cids) >= 2 and parent_cids[0] and parent_cids[1]:
            aff_pairs.append(mdb.compute_pair_affinity(
                parent_cids[0], parent_cids[1],
                parent_wsids_list[0], parent_wsids_list[1]))
        else:
            aff_pairs.append(0)

        raw_date = ch.get("create_time", "")
        date_str = raw_date[:16] if raw_date else ""

        roster.append({
            "id": ch.get("trained_chara_id", 0),
            "name": name,
            "outfit": mdb.card_outfit(card_id),
            "score": ch.get("rank_score", 0),
            "stats": {
                "spd": ch.get("speed", 0),
                "sta": ch.get("stamina", 0),
                "pow": ch.get("power", 0),
                "int": ch.get("wiz", 0),
                "gut": ch.get("guts", 0),
            },
            "g1": mdb.count_g1_wins(ch.get("race_result_list", [])),
            "wsk": sum(1 for f in own_factors + [f for p in parents for f in p["factors"]]
                       if f["cat"] not in ("stat", "aptitude", "charuniq")),
            "owsk": sum(1 for f in own_factors if f["cat"] not in ("stat", "aptitude", "charuniq")),
            "fav": sticker_map.get(ch.get("trained_chara_id", 0), 100 if ch.get("is_locked") else -1),
            "date": date_str,
            "own_factors": own_factors,
            "own_blue": own_blue,
            "own_pink": own_pink,
            "affinity": sum(aff_pairs),
            "aff_detail": aff_pairs,
            "parents": parents,
        })
    return roster


# ---------------------------------------------------------------------------
#  History tracking
# ---------------------------------------------------------------------------

def sync_history(roster):
    now = datetime.now().isoformat(timespec="seconds")

    history = {}
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                for entry in json.load(f):
                    history[entry["id"]] = entry
        except (json.JSONDecodeError, KeyError) as e:
            print(f"[!] Corrupted roster_history.json ({e}), starting fresh")
            history = {}

    current_ids = set()
    for rec in roster:
        tid = rec["id"]
        current_ids.add(tid)
        if tid in history:
            rec["first_seen"] = history[tid].get("first_seen", now)
            if rec.get("fav", -1) < 0 and history[tid].get("fav", -1) >= 0:
                rec["fav"] = history[tid]["fav"]
        else:
            rec["first_seen"] = now
        rec["last_seen"] = now
        rec["retired"] = 0
        history[tid] = rec

    for tid, entry in history.items():
        if tid not in current_ids and not entry.get("retired"):
            entry["retired"] = 1

    merged = list(history.values())
    with open(HISTORY_FILE, "w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False)

    n_active = sum(1 for e in merged if not e.get("retired"))
    n_retired = sum(1 for e in merged if e.get("retired"))
    print(f"History: {n_active} active, {n_retired} retired, {len(merged)} total")
    return merged


TEMPLATE_FILE = os.path.join(SCRIPT_DIR, "template.html")
SCRIPT_FILE = os.path.join(SCRIPT_DIR, "roster.js")


# ---------------------------------------------------------------------------
#  HTML generation
# ---------------------------------------------------------------------------

def _save_packet(data):
    os.makedirs(PACKETS_DIR, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = os.path.join(PACKETS_DIR, f"{ts}_response.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    print(f"Saved raw packet: {path}")


def generate_html(data):
    _save_packet(data)

    inner = data.get("data") or {}
    charas = inner.get("trained_chara_array")
    if not charas:
        print("[!] No trained_chara_array in packet."); return False

    own = [c for c in charas if c.get("owner_viewer_id", 0) == 0]
    rented = len(charas) - len(own)
    if rented:
        print(f"Skipping {rented} rented character(s)")
    charas = own

    favorites = inner.get("trained_chara_favorite_array", [])
    mdb = MDB()
    try:
        print(f"Processing {len(charas)} characters...")
        roster = build_roster(charas, mdb, favorites)
    finally:
        mdb.conn.close()

    merged = sync_history(roster)
    _write_html(merged)
    return True


def regenerate_html():
    if not os.path.exists(HISTORY_FILE):
        print("[!] No roster_history.json found. Run a capture first."); return False
    try:
        with open(HISTORY_FILE, "r", encoding="utf-8") as f:
            merged = json.load(f)
    except json.JSONDecodeError as e:
        print(f"[!] Corrupted roster_history.json: {e}"); return False
    print(f"Loaded {len(merged)} characters from history")
    _write_html(merged)
    return True


def _write_html(merged):
    with open(TEMPLATE_FILE, "r", encoding="utf-8") as f:
        template = f.read()
    with open(SCRIPT_FILE, "r", encoding="utf-8") as f:
        script = f.read()
    data_json = json.dumps(merged, ensure_ascii=False).replace("</", "<\\/")
    html_content = template.replace("%%DATA%%", data_json).replace("%%SCRIPT%%", script)
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        f.write(html_content)
    print(f"Generated: roster.html ({len(html_content)//1024} KB)")


# ---------------------------------------------------------------------------
#  Packet capture
# ---------------------------------------------------------------------------

def capture_roster(callback=None):
    key = iv = encrypted_data = None
    expected_chunks = received_chunks = 0

    def reset():
        nonlocal key, iv, encrypted_data, expected_chunks, received_chunks
        key = iv = encrypted_data = None
        expected_chunks = received_chunks = 0

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 8 * 1024 * 1024)

    try:
        sock.bind(("127.0.0.1", 17229))
    except OSError as e:
        print(f"[!] Cannot bind to 127.0.0.1:17229: {e}")
        print("    Is another sniffer already running?")
        sys.exit(1)

    print("Listening on 127.0.0.1:17229 — open your roster in-game...")
    print("Press Ctrl+C to cancel.\n")

    try:
        while True:
            message, _ = sock.recvfrom(262144)
            if len(message) < 3:
                continue

            msg_type = message[0]

            if msg_type != 4:
                msg_len = message[1] * 256 + message[2]
                if len(message) < msg_len + 3:
                    continue
                payload = message[3:msg_len + 3]
            else:
                payload = message

            if msg_type == 0:
                reset()
                encrypted_data = payload
            elif msg_type == 1:
                key = payload
            elif msg_type == 2:
                iv = payload
                if key and iv and encrypted_data:
                    try:
                        cipher = AES.new(key, AES.MODE_CBC, iv=iv)
                        decrypted = cipher.decrypt(encrypted_data)[4:]
                        data = msgpack.Unpacker(io.BytesIO(decrypted), strict_map_key=False).unpack()
                    except Exception as e:
                        print(f"[!] Decryption failed: {e}")
                        reset()
                        continue
                    reset()
                    if isinstance(data, dict) and (data.get("data") or {}).get("trained_chara_array"):
                        charas = data["data"]["trained_chara_array"]
                        print(f"[*] Roster packet received — {len(charas)} characters")
                        if callback:
                            callback(data)
                        else:
                            return data
            elif msg_type == 4:
                reset()
                expected_chunks = message[1]
                received_chunks = 0
                encrypted_data = b""
            elif msg_type == 5:
                if encrypted_data is not None:
                    received_chunks += 1
                    encrypted_data += payload

    except KeyboardInterrupt:
        print("\nCancelled.")
        return None
    finally:
        sock.close()


# ---------------------------------------------------------------------------
#  Entry point
# ---------------------------------------------------------------------------

def backfill(packet_dir):
    files = sorted(glob.glob(os.path.join(packet_dir, "*_response.json")))
    if not files:
        print(f"[!] No response files found in {packet_dir}"); return

    roster_packets = []
    for fpath in files:
        try:
            with open(fpath, "r", encoding="utf-8") as f:
                d = json.load(f)
            if (d.get("data") or {}).get("trained_chara_array"):
                roster_packets.append(fpath)
        except (json.JSONDecodeError, UnicodeDecodeError):
            continue

    if not roster_packets:
        print("[!] No packets with trained_chara_array found"); return

    print(f"Found {len(roster_packets)} roster packets in {packet_dir}")

    if os.path.exists(HISTORY_FILE):
        print("Existing roster_history.json will be merged (not replaced)")

    mdb = MDB()
    merged = None
    try:
        for i, fpath in enumerate(roster_packets):
            with open(fpath, "r", encoding="utf-8") as f:
                data = json.load(f)
            charas = data["data"]["trained_chara_array"]
            own = [c for c in charas if c.get("owner_viewer_id", 0) == 0]
            rented = len(charas) - len(own)
            favorites = data["data"].get("trained_chara_favorite_array", [])
            roster = build_roster(own, mdb, favorites)
            merged = sync_history(roster)
            tag = f"-{rented} rental" if rented else "all owned"
            print(f"  [{i+1}/{len(roster_packets)}] {os.path.basename(fpath)}: "
                  f"{len(own)} chars ({tag})")
    finally:
        mdb.conn.close()

    if merged:
        _write_html(merged)


def main():
    ok = False
    if "--regen" in sys.argv:
        print("Regenerating from history...")
        ok = regenerate_html()
    elif "--backfill" in sys.argv:
        idx = sys.argv.index("--backfill")
        if idx + 1 >= len(sys.argv):
            print("Usage: --backfill <packet_directory>"); return
        backfill(sys.argv[idx + 1])
        ok = os.path.exists(OUTPUT_FILE)
    else:
        print("Waiting for roster packet...")
        data = capture_roster()
        if data:
            print("Generating roster.html...")
            ok = generate_html(data)

    if ok:
        webbrowser.open(OUTPUT_FILE)


if __name__ == "__main__":
    main()
