let sk='date',sd=-1,_showRet=false,_ownOnly=false,_unsavedOnly=false;

const STATS=[...new Set(D.flatMap(d=>[...d.own_factors,...d.parents.flatMap(p=>p.factors)].filter(f=>f.cat==='stat').map(f=>f.name)))].sort();
const APTS=[...new Set(D.flatMap(d=>[...d.own_factors,...d.parents.flatMap(p=>p.factors)].filter(f=>f.cat==='aptitude').map(f=>f.name)))].sort();
const CHARAS=[...new Set(D.map(d=>d.name))].sort();
const statFilters={},aptFilters={},skillFilters=[],charaFilters=new Set();

D.forEach(d=>{
  d._totals={};d._ownTotals={};
  const add=f=>{d._totals[f.name]=(d._totals[f.name]||0)+f.stars};
  const addOwn=f=>{d._ownTotals[f.name]=(d._ownTotals[f.name]||0)+f.stars};
  d.own_factors.forEach(f=>{add(f);addOwn(f)});
  d.parents.forEach(p=>p.factors.forEach(add));
  d._obs=d.own_blue?d.own_blue.stars:0;
  d._ops=d.own_pink?d.own_pink.stars:0;
  const _isWhite=f=>f.cat!=='stat'&&f.cat!=='aptitude'&&f.cat!=='charuniq';
  const _allFactors=[...d.own_factors,...d.parents.flatMap(p=>p.factors)];
  d.wsk=_allFactors.filter(_isWhite).length;
  if(d.owsk==null)d.owsk=d.own_factors.filter(_isWhite).length;
});

const SURFACE_PINKS=new Set(['Turf','Dirt']);
const STRAT_PINKS=new Set(['Front Runner','Stalker','Pace Chaser','Late Surger']);
const DIST_PINKS=new Set(['Sprint','Mile','Medium','Long']);
function _hasMixed(pinks,group){
  let found=null;
  for(const p of pinks){if(!group.has(p))continue;if(found&&found!==p)return true;found=p}
  return false;
}
function _pinkConflict(pinks){
  return (_hasMixed(pinks,SURFACE_PINKS)?1:0)+(_hasMixed(pinks,STRAT_PINKS)?0.5:0)+(_hasMixed(pinks,DIST_PINKS)?0.25:0);
}
const _STAT_W={Power:6,Stamina:5,Speed:4,Intelligence:2,Guts:1};
const _WHITE_T1=new Set(['Groundwork','Front Runner Savvy \u25CB','Front Runner Straightaways \u25CB','Front Runner Corners \u25CB']);
const _WHITE_T2=new Set(['Focus','Ramp Up','Early Lead','Final Push','Moxie','Corner Adept \u25CB','Straightaway Adept','Corner Recovery \u25CB','Tail Held High','Leader\'s Pride','Dodging Danger']);
function _qualityScore(d){
  let s=0;
  d.own_factors.forEach(f=>{
    if(f.cat==='stat')s+=f.stars*(_STAT_W[f.name]||2);
    else if(f.cat==='aptitude')s+=f.stars*4;
    else if(f.cat==='charuniq')return;
    else if(f.cat==='unique')s+=5;
    else if(_WHITE_T1.has(f.name))s+=4;
    else if(_WHITE_T2.has(f.name))s+=2.5;
    else if(f.cat==='race')s+=1;
    else s+=1.5;
  });
  const h3s=d.own_factors.some(f=>f.cat==='stat'&&f.stars===3);
  const h3a=d.own_factors.some(f=>f.cat==='aptitude'&&f.stars===3);
  if(h3s)s+=15;
  if(h3a)s+=8;
  return Math.round(s);
}
D.forEach(d=>{
  d._qs=_qualityScore(d);
  d._gk=d.name+'|'+(d.own_blue?d.own_blue.type:'')+'|'+(d.own_pink?d.own_pink.type:'');
});

(function(){
  const groups={};
  D.forEach(d=>{
    if(!groups[d._gk])groups[d._gk]=[];
    groups[d._gk].push(d);
  });
  Object.values(groups).forEach(g=>{
    g.sort((a,b)=>b._qs-a._qs);
    g.forEach((d,i)=>{d._gr=i+1;d._gs=g.length});
  });
})();

let _dupKeep=0,_dupMode=0,_ndrop=0;
function _runDedup(){
  D.forEach(d=>d._dom=false);
  if(_dupKeep===0){_ndrop=0;return}
  const groups={};
  D.forEach(d=>{
    if(!groups[d._gk])groups[d._gk]=[];
    groups[d._gk].push(d);
  });
  _ndrop=0;
  Object.values(groups).forEach(g=>{
    if(g.length<=_dupKeep)return;
    const ranked=[...g].sort((a,b)=>b._qs-a._qs);
    for(let i=_dupKeep;i<ranked.length;i++){ranked[i]._dom=true;_ndrop++}
  });
}
function _dupUI(){
  document.getElementById('dup-cnt').textContent=_ndrop?_ndrop+' droppable':'';
  const tog=document.getElementById('dup-tog');
  tog.textContent=['Show All','Droppable Only','Hide Droppable'][_dupMode];
  tog.classList.toggle('on',_dupMode>0);
}
document.getElementById('dup-keep').onchange=function(){
  _dupKeep=parseInt(this.value);_runDedup();_dupUI();render();
};
document.getElementById('dup-tog').onclick=function(){
  _dupMode=(_dupMode+1)%3;_dupUI();render();
};
_runDedup();_dupUI();

document.getElementById('ret-tog').onclick=function(){
  _showRet=!_showRet;
  this.classList.toggle('on',_showRet);
  document.getElementById('ret-st').textContent=_showRet?'ON':'OFF';
  render();
};
document.getElementById('own-tog').onclick=function(){
  _ownOnly=!_ownOnly;
  this.classList.toggle('on',_ownOnly);
  document.getElementById('own-st').textContent=_ownOnly?'ON':'OFF';
  render();
};
document.getElementById('unsaved-tog').onclick=function(){
  _unsavedOnly=!_unsavedOnly;
  this.classList.toggle('on',_unsavedOnly);
  document.getElementById('unsaved-st').textContent=_unsavedOnly?'ON':'OFF';
  render();
};

const SKILL_CATS=new Set(['skill','scenario','event']);
const skillNames=new Set();
D.forEach(d=>{
  const add=f=>{if(SKILL_CATS.has(f.cat))skillNames.add(f.name)};
  d.own_factors.forEach(add);
  d.parents.forEach(p=>p.factors.forEach(add));
});
const skillList=[...skillNames].sort();

function esc(s){const d=document.createElement('div');d.textContent=s;return d.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;')}

function addFilterRow(name,filterObj,filterList,container){
  const f={name,min:'',max:''};
  filterObj[name]=f;
  filterList.push(f);
  const row=document.createElement('div');row.className='sf-row';
  row.innerHTML='<span class="rm">\u00d7</span><span class="fname" title="'+esc(name)+'">'+esc(name)+'</span> '+
    '<input type="number" min="0" max="9" placeholder="\u2013" data-f="min"> <span class="dash">\u2013</span> '+
    '<input type="number" min="0" max="9" placeholder="\u2013" data-f="max">';
  row.querySelector('.rm').onclick=()=>{
    filterList.splice(filterList.indexOf(f),1);
    delete filterObj[name];
    row.remove();render();
  };
  row.querySelectorAll('input').forEach(inp=>{
    inp.addEventListener('input',()=>{f[inp.dataset.f]=inp.value;render()});
  });
  container.appendChild(row);
  render();
}

const statList=[];
const statInp=document.getElementById('statsrch'),statDD=document.getElementById('statdd'),statFDiv=document.getElementById('statf');
const STAT_ANY='Any Stat';
function showStatDD(q){
  const existing=new Set(statList.map(f=>f.name));
  const all=existing.has(STAT_ANY)?STATS:[STAT_ANY,...STATS];
  const list=all.filter(s=>!existing.has(s)&&s.toLowerCase().includes(q)).slice(0,30);
  if(!list.length){statDD.classList.remove('open');return}
  statDD.innerHTML='';
  list.forEach(n=>{
    const o=document.createElement('div');o.className='opt';o.textContent=n;
    o.onclick=()=>{addFilterRow(n,statFilters,statList,statFDiv);statInp.value='';statDD.classList.remove('open')};
    statDD.appendChild(o);
  });
  statDD.classList.add('open');
}
statInp.addEventListener('focus',()=>showStatDD(statInp.value.toLowerCase()));
statInp.addEventListener('input',()=>showStatDD(statInp.value.toLowerCase()));
document.addEventListener('click',e=>{if(!e.target.closest('#stat-panel'))statDD.classList.remove('open')});

const aptList=[];
const aptInp=document.getElementById('aptsrch'),aptDD=document.getElementById('aptdd'),aptFDiv=document.getElementById('aptf');
const APT_ANY='Any Aptitude';
function showAptDD(q){
  const existing=new Set(aptList.map(f=>f.name));
  const all=existing.has(APT_ANY)?APTS:[APT_ANY,...APTS];
  const list=all.filter(s=>!existing.has(s)&&s.toLowerCase().includes(q)).slice(0,30);
  if(!list.length){aptDD.classList.remove('open');return}
  aptDD.innerHTML='';
  list.forEach(n=>{
    const o=document.createElement('div');o.className='opt';o.textContent=n;
    o.onclick=()=>{addFilterRow(n,aptFilters,aptList,aptFDiv);aptInp.value='';aptDD.classList.remove('open')};
    aptDD.appendChild(o);
  });
  aptDD.classList.add('open');
}
aptInp.addEventListener('focus',()=>showAptDD(aptInp.value.toLowerCase()));
aptInp.addEventListener('input',()=>showAptDD(aptInp.value.toLowerCase()));
document.addEventListener('click',e=>{if(!e.target.closest('#apt-panel'))aptDD.classList.remove('open')});

const cinp=document.getElementById('csrch'),cdd=document.getElementById('cdd'),cfDiv=document.getElementById('cf');
function showCDD(q){
  const list=CHARAS.filter(c=>!charaFilters.has(c)&&c.toLowerCase().includes(q)).slice(0,30);
  if(!list.length){cdd.classList.remove('open');return}
  cdd.innerHTML='';
  list.forEach(n=>{
    const o=document.createElement('div');o.className='opt';o.textContent=n;
    o.onclick=()=>{addCharaFilter(n);cinp.value='';cdd.classList.remove('open')};
    cdd.appendChild(o);
  });
  cdd.classList.add('open');
}
cinp.addEventListener('focus',()=>showCDD(cinp.value.toLowerCase()));
cinp.addEventListener('input',()=>showCDD(cinp.value.toLowerCase()));
document.addEventListener('click',e=>{if(!e.target.closest('#chara-panel'))cdd.classList.remove('open')});

function addCharaFilter(name){
  charaFilters.add(name);
  const chip=document.createElement('span');chip.className='cf-chip';
  chip.innerHTML=esc(name)+'<span class="rm">\u00d7</span>';
  chip.querySelector('.rm').onclick=()=>{charaFilters.delete(name);chip.remove();render()};
  cfDiv.appendChild(chip);
  render();
}

const sinp=document.getElementById('ssrch'),sdd=document.getElementById('sdd'),sfDiv=document.getElementById('sf');
function showSDD(q){
  const existing=new Set(skillFilters.map(f=>f.name));
  const list=skillList.filter(s=>!existing.has(s)&&s.toLowerCase().includes(q)).slice(0,30);
  if(!list.length){sdd.classList.remove('open');return}
  sdd.innerHTML='';
  list.forEach(n=>{
    const o=document.createElement('div');o.className='opt';o.textContent=n;
    o.onclick=()=>{addSkillFilter(n);sinp.value='';sdd.classList.remove('open')};
    sdd.appendChild(o);
  });
  sdd.classList.add('open');
}
sinp.addEventListener('focus',()=>showSDD(sinp.value.toLowerCase()));
sinp.addEventListener('input',()=>showSDD(sinp.value.toLowerCase()));
document.addEventListener('click',e=>{if(!e.target.closest('#skill-panel'))sdd.classList.remove('open')});

function addSkillFilter(name){
  const f={name,min:'',max:''};
  skillFilters.push(f);
  const row=document.createElement('div');row.className='sf-row';
  row.innerHTML='<span class="rm">\u00d7</span><span class="fname" title="'+esc(name)+'">'+esc(name)+'</span> '+
    '<input type="number" min="0" max="9" placeholder="\u2013" data-f="min"> <span class="dash">\u2013</span> '+
    '<input type="number" min="0" max="9" placeholder="\u2013" data-f="max">';
  row.querySelector('.rm').onclick=()=>{
    skillFilters.splice(skillFilters.indexOf(f),1);
    row.remove();render();
  };
  row.querySelectorAll('input').forEach(inp=>{
    inp.addEventListener('input',()=>{f[inp.dataset.f]=inp.value;render()});
  });
  sfDiv.appendChild(row);
  render();
}

function mat(d){
  if(d.retired&&!_showRet)return false;
  if(_unsavedOnly&&d.fav>=0)return false;
  if(_dupKeep>0&&_dupMode===1&&!d._dom)return false;
  if(_dupKeep>0&&_dupMode===2&&d._dom)return false;
  if(charaFilters.size>0&&!charaFilters.has(d.name))return false;
  const t=_ownOnly?d._ownTotals:d._totals;
  for(const f of statList){
    if(f.min===''&&f.max==='')continue;
    if(f.name===STAT_ANY){
      const total=STATS.reduce((s,n)=>s+(t[n]||0),0);
      if(f.min!==''&&total<parseInt(f.min))return false;
      if(f.max!==''&&total>parseInt(f.max))return false;
    }else{
      const v=t[f.name]||0;
      if(f.min!==''&&v<parseInt(f.min))return false;
      if(f.max!==''&&v>parseInt(f.max))return false;
    }
  }
  for(const f of aptList){
    if(f.min===''&&f.max==='')continue;
    if(f.name===APT_ANY){
      const total=APTS.reduce((s,n)=>s+(t[n]||0),0);
      if(f.min!==''&&total<parseInt(f.min))return false;
      if(f.max!==''&&total>parseInt(f.max))return false;
    }else{
      const v=t[f.name]||0;
      if(f.min!==''&&v<parseInt(f.min))return false;
      if(f.max!==''&&v>parseInt(f.max))return false;
    }
  }
  for(const f of skillFilters){
    const v=t[f.name]||0;
    if(f.min!==''&&v<parseInt(f.min))return false;
    if(f.max!==''&&v>parseInt(f.max))return false;
  }
  return true;
}

function fhi(f){
  const sf=statFilters[f.name];
  if(sf)return sf.min!==''||sf.max!=='';
  const af=aptFilters[f.name];
  if(af)return af.min!==''||af.max!=='';
  return skillFilters.some(x=>x.name===f.name&&(x.min!==''||x.max!==''));
}

const COLS=[
  {k:'name',l:'Character',w:'175px',sort:1},
  {k:'score',l:'Score',w:'60px',sort:1},
  {k:'_obs',l:'Own Blue',w:'80px',sort:1},
  {k:'_ops',l:'Own Pink',w:'80px',sort:1},
  {k:'affinity',l:'Affinity',w:'70px',sort:1},
  {k:'_qs',l:'Quality',w:'60px',sort:1},
  {k:'g1',l:'G1',w:'40px',sort:1},
  {k:'wsk',l:'WSk',w:'40px',sort:1},
  {k:'owsk',l:'OWSk',w:'45px',sort:1},
  {k:'date',l:'Date',w:'85px',sort:1},
];

const CAT_ORDER={stat:0,aptitude:1,charuniq:2};
function aggFactors(d){
  const m={};
  d.own_factors.forEach(f=>{
    if(!m[f.name])m[f.name]={cat:f.cat,total:0,own:0};
    m[f.name].total+=f.stars;m[f.name].own+=f.stars;
  });
  d.parents.forEach(p=>p.factors.forEach(f=>{
    if(!m[f.name])m[f.name]={cat:f.cat,total:0,own:0};
    m[f.name].total+=f.stars;
  }));
  return Object.entries(m).sort((a,b)=>{
    const ca=CAT_ORDER[a[1].cat]??3,cb=CAT_ORDER[b[1].cat]??3;
    if(ca!==cb)return ca-cb;
    return b[1].total-a[1].total;
  });
}
const _VALID_CATS=new Set(['stat','aptitude','charuniq','skill','race','unique','event','scenario','unknown']);
function ftag(name,f,hi){const cat=_VALID_CATS.has(f.cat)?f.cat:'unknown';return '<span class="t t-'+cat+(hi?' hi':'')+'"><span class="s">'+f.total+'\u2605</span>'+esc(name)+' <span class="own">('+f.own+')</span></span>'}

function rh(){
  const tr=document.getElementById('hr');tr.innerHTML='';
  COLS.forEach(c=>{
    const th=document.createElement('th');th.style.width=c.w;
    th.textContent=c.l+(sk===c.k?(sd===-1?' \u25BC':' \u25B2'):'');
    if(sk===c.k)th.classList.add('on');
    if(c.sort)th.onclick=()=>{if(sk===c.k)sd*=-1;else{sk=c.k;sd=-1}render()};
    tr.appendChild(th);
  });
}

const PAGE=100;
let _filtered=[],_shown=0;

function starCol(stars,type){
  if(!type)return '<span class="star-0">-</span>';
  const cls=stars>=3?'star-3':stars>=2?'star-2':'star-1';
  return '<span class="'+cls+'">'+'\u2605'.repeat(stars)+'</span> '+esc(type);
}
function affCol(val,detail){
  const sym=val>=151?'\u25ce':val>=51?'\u25cb':'\u25b3';
  const cls=val>=151?'aff-hi':val>=51?'aff-mid':'aff-lo';
  const tip=detail?esc('P1:'+detail[0]+' P2:'+detail[1]+' P\u00d7P:'+detail[2]):'';
  return '<span class="'+cls+'" title="'+tip+'">'+val+' <span class="aff-sym">'+sym+'</span></span>';
}

const _STICKERS=['\u{1F955}','\u{1F35A}','\u{1F9CB}','\u{1F370}','\u{1F370}','\u2666\uFE0F','\u2660\uFE0F','\u2764\uFE0F','\u2663\uFE0F','\u{1F45F}','\u{1F45F}','\u{1F45F}','\u{1F45F}','\u{1F45F}','\u{1F91D}'];

function mkRow(d){
  const frag=document.createDocumentFragment();
  const cls=[];if(d._dom)cls.push('dom');if(d.retired)cls.push('ret');
  const tr=document.createElement('tr');
  tr.className=cls.join(' ')+' row-data';
  let td;
  const badge=d._dom?'<span class="drop-badge">DROP</span>':'';
  const retBadge=d.retired?'<span class="ret-badge">GLUED</span>':'';
  const favIcon=d.fav>=0&&d.fav<15?'<span class="fav-icon" title="Sticker '+d.fav+'">'+_STICKERS[d.fav]+'</span>':d.fav===100?'<span class="fav-icon" title="Team locked">\u{1D413}</span>':'';
  const grCls=d._gr===1?'gr-1':d._gr===2?'gr-2':d._gr===3?'gr-3':'gr-rest';
  const grBadge=d._gs>1?'<span class="gr-badge '+grCls+'">#'+d._gr+'/'+d._gs+'</span>':'';
  td=document.createElement('td');td.innerHTML='<div class="cn">'+favIcon+esc(d.name)+grBadge+badge+retBadge+'</div><div class="co">'+esc(d.outfit)+'</div>';tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.textContent=d.score;tr.appendChild(td);
  td=document.createElement('td');td.className='ob';td.innerHTML=starCol(d._obs,d.own_blue?d.own_blue.type:null);tr.appendChild(td);
  td=document.createElement('td');td.className='op';td.innerHTML=starCol(d._ops,d.own_pink?d.own_pink.type:null);tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.innerHTML=affCol(d.affinity||0,d.aff_detail);tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.textContent=d._qs;tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.textContent=d.g1;tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.textContent=d.wsk;tr.appendChild(td);
  td=document.createElement('td');td.className='n';td.textContent=d.owsk;tr.appendChild(td);
  td=document.createElement('td');td.className='dt';td.textContent=d.date;tr.appendChild(td);
  frag.appendChild(tr);

  const tr2=document.createElement('tr');
  tr2.className=cls.join(' ')+' row-factors';
  td=document.createElement('td');
  td.colSpan=COLS.length;
  const p1=d.parents[0],p2=d.parents[1];
  const af=aggFactors(d);
  let parents='';
  if(p1)parents+='<div class="pname">'+esc(p1.name)+(p1.rental?' <span class="rl">R</span>':'')+'</div>';
  if(p2)parents+='<div class="pname">'+esc(p2.name)+(p2.rental?' <span class="rl">R</span>':'')+'</div>';
  td.innerHTML='<div class="frow2"><div class="fparents">'+parents+'</div><div class="tags">'+af.map(([n,f])=>ftag(n,f,fhi({name:n}))).join('')+'</div></div>';
  tr2.appendChild(td);
  frag.appendChild(tr2);
  return frag;
}

function showMore(){
  const tb=document.getElementById('tb');
  const end=Math.min(_shown+PAGE,_filtered.length);
  for(let i=_shown;i<end;i++)tb.appendChild(mkRow(_filtered[i]));
  _shown=end;
  const lm=document.getElementById('lm');
  if(_shown<_filtered.length){
    lm.style.display='';
    document.getElementById('lm-cnt').textContent=_shown+' of '+_filtered.length+' shown';
  }else{lm.style.display='none'}
}

function render(){
  _filtered=D.filter(mat);
  _filtered.sort((a,b)=>{let va=a[sk],vb=b[sk];if(typeof va==='string'){va=va.toLowerCase();vb=vb.toLowerCase()}return va<vb?-1*sd:va>vb?sd:0});
  _filtered.forEach((d,i)=>d._n=i+1);
  _shown=0;
  document.getElementById('tb').innerHTML='';
  document.getElementById('nope').style.display=_filtered.length?'none':'block';
  document.getElementById('cnt').textContent=_filtered.length+' / '+D.length;
  showMore();
  rh();
}
document.getElementById('lm-btn').onclick=showMore;
render();
