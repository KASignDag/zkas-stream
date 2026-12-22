'use strict';
const $=id=>document.getElementById(id);
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const format=(n,d=0)=>valid(n)?n.toLocaleString('en-US',{maximumFractionDigits:d}):'—';
const diff=n=>valid(n)?n.toExponential(3):'—';
const hps=n=>{if(!valid(n))return '—';for(const [scale,unit] of [[1e15,'PH/s'],[1e12,'TH/s'],[1e9,'GH/s'],[1e6,'MH/s'],[1e3,'kH/s']])if(n>=scale)return format(n/scale,2)+' '+unit;return format(n,2)+' H/s'};
const names={native:'Native',sha256d:'SHA-256d',scrypt:'Scrypt',x11:'X11',blake2b:'Blake2b',blake2s:'Blake2s',blake3:'Blake3',eaglesong:'Eaglesong',kheavyhash:'kHeavyHash',equihash:'Equihash'};
const set=(id,value)=>{$(id).textContent=value};
const label=lane=>names[lane]||lane;
const time=n=>valid(n)?new Date(n*1000).toLocaleString():'—';
const status=(id,msg,cls)=>{set(id,msg);$(id).className='status '+cls};
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el};
const empty=(tbody,cols,msg)=>{const row=node('tr'),cell=node('td',msg);cell.colSpan=cols;row.append(cell);tbody.replaceChildren(row)};
let chain=null, chainBusy=false, communityBusy=false, receivedMining=false;
function renderBlocks(){
 const tbody=$('blocks-body'); if(!chain)return;
 const filter=$('filter').value;
 const rows=chain.blocks.filter(b=>filter==='all'||b.lane===filter);
 tbody.replaceChildren();
 if(!rows.length)empty(tbody,5,'No matching blocks in the latest snapshot. Try another lane.');
 for(const b of rows){
  const tr=node('tr');const height=node('td');const a=node('a','#'+format(b.height));a.href='https://blockle.org/explorer/block/'+b.hash;a.target='_blank';a.rel='noopener noreferrer';height.append(a);
  tr.append(height,node('td',label(b.lane),b.lane==='kheavyhash'?'kh lane-name':'lane-name'),node('td',valid(b.reward)?format(b.reward,8)+' BLOCK':'—'),node('td',format(b.txs)),node('td',time(b.time)));tbody.append(tr);
 }
 set('block-count',rows.length+' of '+chain.blocks.length+' recent blocks');
}
function renderChain(d){
 chain=d;
 set('height',format(d.height));set('supply',format(d.supply,2));set('lanes',format(d.lanes.length));set('mempool',format(d.mempool));
 const age=Date.now()-d.updatedAt;status('feed-status',age>180000?'Stale source snapshot':'Chain feed online',age>180000?'stale':'live');
 set('updated','Source updated '+new Date(d.updatedAt).toLocaleString());
 const totals=d.lanes.every(x=>valid(x.blocks))?d.lanes.reduce((s,x)=>s+x.blocks,0):null;
 const kh=d.lanes.find(x=>x.lane==='kheavyhash'),last=d.blocks.find(b=>b.lane==='kheavyhash');
 set('kh-count',format(kh?.blocks));set('kh-diff',diff(kh?.difficulty));set('kh-last',last?'#'+format(last.height):'Not in recent feed');
 const tbody=$('lane-body');tbody.replaceChildren();
 for(const x of [...d.lanes].sort((a,b)=>(b.blocks??-1)-(a.blocks??-1))){
  const tr=node('tr',undefined,x.lane==='kheavyhash'?'kh':'');const p=totals>0&&valid(x.blocks)?x.blocks/totals*100:null;
  const share=node('td'),group=node('div',undefined,'share'),bar=node('span',undefined,'bar'),fill=node('i');fill.style.width=(p??0)+'%';bar.append(fill);bar.setAttribute('aria-hidden','true');group.append(bar,node('span',p===null?'—':p.toFixed(2)+'%'));share.append(group);
  tr.append(node('td',label(x.lane),'lane-name'),share,node('td',format(x.blocks)),node('td',diff(x.difficulty)));tbody.append(tr);
 }
 $('block-strip').replaceChildren(...d.blocks.slice(0,40).map(b=>{const s=node('i',undefined,b.lane==='kheavyhash'?'kh':'');s.title='#'+b.height+' '+label(b.lane);return s}));
 renderBlocks();
 window.dispatchEvent(new CustomEvent('blockle-chain-snapshot',{detail:d}));
}
async function loadChain(){
 if(chainBusy)return;chainBusy=true;$('refresh').disabled=true;
 try{
  const r=await fetch('/api/blockle-chain',{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Feed unavailable');const d=await r.json();
  if(!valid(d.height)||!valid(d.updatedAt)||!Array.isArray(d.lanes)||!Array.isArray(d.blocks)||!d.blocks.length)throw Error('Invalid snapshot');
  renderChain(d);
 }catch{window.dispatchEvent(new Event('blockle-chain-unavailable'));status('feed-status',chain?'Last available snapshot · refresh failed':'Chain feed unavailable','stale');if(!chain){set('updated','Retrying automatically');empty($('lane-body'),4,'Blockle feed temporarily unavailable.');empty($('blocks-body'),5,'Blockle feed temporarily unavailable.');}}
 finally{chainBusy=false;$('refresh').disabled=false}
}
async function loadMining(){
 if(communityBusy)return;communityBusy=true;
 try{
  const r=await fetch('/api/miner-stats',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const d=await r.json();
  if(d.state!=='live'||d.sourcePort!==5561||!valid(d.updatedAt)||Math.abs(Date.now()-d.updatedAt)>45000)throw Error();
  receivedMining=true;status('mining-status','Bridge telemetry online','live');
  set('workers',format(d.workers));set('hashrate',hps(d.hashrateHps));set('block-accepted',format(d.blockBlocks));set('capacity',Number.isInteger(d.connectionsUsed)&&d.connectionsUsed>=0&&d.connectionsUsed<=31?(31-d.connectionsUsed)+' / 31':'—');
 }catch{status('mining-status',receivedMining?'Bridge telemetry stale':'Bridge telemetry unavailable','stale');['workers','hashrate','block-accepted','capacity'].forEach(id=>set(id,'—'))}
 finally{communityBusy=false}
}
$('filter').addEventListener('change',renderBlocks);
$('refresh').addEventListener('click',()=>{loadChain();loadMining()});
function theme(t){document.documentElement.dataset.theme=t;$('theme').textContent=t==='dark'?'☀':'☾';$('theme').setAttribute('aria-label',t==='dark'?'Switch to light mode':'Switch to dark mode');try{localStorage.setItem('blockle-theme',t)}catch{}}
try{theme(localStorage.getItem('blockle-theme')==='light'?'light':'dark')}catch{theme('dark')}
$('theme').addEventListener('click',()=>theme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
loadChain();loadMining();setInterval(()=>{if(!document.hidden){loadChain();loadMining()}},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadChain();loadMining()}});