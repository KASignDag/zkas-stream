// Public, read-only Blockle snapshot; no local node or bridge access.
const SOURCE='https://blockle.org/api/chain';
const lanes=new Set(['native','sha256d','scrypt','x11','blake2b','blake2s','blake3','eaglesong','kheavyhash','equihash']);
const uint=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
const hash=h=>typeof h==='string'&&/^[0-9a-f]{64}$/i.test(h)?h:null;
export function normalize(d){
 if(d?.ticker!=='BLOCK'||d?.name!=='blockle-main'||uint(d.height)===null||!Array.isArray(d.lanes)||!Array.isArray(d.blocks)||!uint(d.updated)||d.updated>Date.now()/1000+120)throw Error('Invalid chain snapshot');
 const seen=new Set();
 const laneRows=d.lanes.filter(x=>lanes.has(x?.lane)).map(x=>{
  if(seen.has(x.lane))throw Error('Duplicate lane');seen.add(x.lane);
  return {lane:x.lane,blocks:uint(x.blocks),difficulty:finite(x.next_difficulty),bits:typeof x.next_bits==='string'&&/^[0-9a-f]{8}$/i.test(x.next_bits)?x.next_bits:null};
 });
 const blocks=d.blocks.slice(0,40).filter(x=>uint(x?.height)!==null&&x.height<=d.height&&hash(x.hash)&&lanes.has(x.lane))
 .map(x=>({height:x.height,hash:x.hash,lane:x.lane,time:uint(x.time),txs:uint(x.txs),reward:uint(x.reward)===null?null:x.reward/1e8})).sort((a,b)=>b.height-a.height);
 if(!laneRows.length||!blocks.length||blocks[0].height!==d.height)throw Error('Incomplete snapshot');
 return {source:SOURCE,updatedAt:d.updated*1000,height:d.height,supply:uint(d.supply)===null?null:d.supply/1e8,premine:uint(d.premine)===null?null:d.premine/1e8,mempool:uint(d.mempool),lanes:laneRows,blocks};
}
export async function onRequest({request}){
 const fail=()=>Response.json({error:'Blockle chain feed unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
 if(new URL(request.url).search)return new Response(null,{status:400});
 try{
  const r=await fetch(SOURCE,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000),cf:{cacheTtl:30,cacheEverything:true}});
  if(!r.ok)return fail();
  const raw=await r.text();if(raw.length>250000)return fail();
  const data=normalize(JSON.parse(raw));
  return Response.json(data,{headers:{'Cache-Control':'public, max-age=20','X-Content-Type-Options':'nosniff'}});
 }catch{return fail()}
}