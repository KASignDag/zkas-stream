// Optional history from the trusted collector. Never derive miner identity from a display name.
// Historical records are independent of the live bridge counters and fail closed.
const minerName=/^(KS7|KS0 Pro|Rig [a-f0-9]{12})$/;
const publicId=/^rig-[a-f0-9]{24,64}$/;
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
function cleanHistory(d,miners){
 try{
  const h=d.minerHistory;
  if(!h||h.schemaVersion!==1||!Array.isArray(h.records)||h.records.length>500||
     !Number.isSafeInteger(h.updatedAt)||Math.abs(d.updatedAt-h.updatedAt)>45000)return null;
  const active=new Set();
  for(const m of d.miners){
   if(typeof m.minerId!=='string'||!publicId.test(m.minerId)||active.has(m.minerId))return null;
   active.add(m.minerId);
  }
  const seen=new Set();
  const timestamp=n=>Number.isSafeInteger(n)&&n>0&&n<=h.updatedAt? n:null;
  const records=h.records.map(r=>{
   if(!r||typeof r.minerId!=='string'||!publicId.test(r.minerId)||seen.has(r.minerId)||
      typeof r.name!=='string'||!minerName.test(r.name))throw Error();
   seen.add(r.minerId);
   const firstSeenAt=timestamp(r.firstSeenAt),lastSeenAt=timestamp(r.lastSeenAt);
   if((r.lastSeenAt!==null&&lastSeenAt===null)||(firstSeenAt!==null&&lastSeenAt!==null&&firstSeenAt>lastSeenAt))throw Error();
   const counts=Object.fromEntries(['zkas','kas','block'].map(c=>[c,count(r.recordedBlocks?.[c])]));
   const verified=Object.fromEntries(['zkas','kas','block'].map(c=>[c,counts[c]!==null&&r.lifetimeVerified?.[c]===true]));
   return {minerId:r.minerId,name:r.name,firstSeenAt,lastSeenAt,uptimeSeconds:count(r.uptimeSeconds),
    sessions:count(r.sessions),recordedShares:count(r.recordedShares),kasWithoutHash:count(r.kasWithoutHash),recordedBlocks:counts,lifetimeVerified:verified,
    status:active.has(r.minerId)?'online':'offline'};
  });
  // Require an actual persistent record for each connected identity.
  if([...active].some(id=>!seen.has(id)))return null;
  const byId=new Map(records.map(r=>[r.minerId,r]));
  for(let i=0;i<miners.length;i++){
   const record=byId.get(d.miners[i].minerId);
   miners[i].recordedBlocks=record.recordedBlocks;
   miners[i].recordedShares=record.recordedShares;
   miners[i].kasWithoutHash=record.kasWithoutHash;
   miners[i].lifetimeBlocks=Object.fromEntries(['zkas','kas','block'].map(c=>[c,record.lifetimeVerified[c]?record.recordedBlocks[c]:null]));
  }
  return {schemaVersion:1,updatedAt:h.updatedAt,truncated:h.truncated===true,
   records:records.filter(r=>r.status==='offline').sort((a,b)=>b.lastSeenAt-a.lastSeenAt)};
 }catch{return null}
}
export async function onRequest({request,env}){
 const fail=()=>new Response(null,{status:503});
 try{
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
  if(new URL(request.url).search)return new Response(null,{status:400});
  const r=await env.MINER_STATS.fetch('https://stats.internal/summary');
  if(!r.ok)return fail();
  const d=await r.json();
  if(d.state!=='live'||d.sourcePort!==5561||!Number.isSafeInteger(d.updatedAt)||Math.abs(Date.now()-d.updatedAt)>45000||!Number.isInteger(d.connectionsUsed)||d.connectionsUsed<0||d.connectionsUsed>31||!Array.isArray(d.miners)||d.miners.length>31||d.miners.length!==d.workers)return fail();
  const nums=(o,keys)=>Object.fromEntries(keys.map(k=>[k,Number.isFinite(o[k])&&o[k]>=0?o[k]:null]));
  const fields=['hashrateHps','acceptedShares','zkasBlocks','kasBlocks','blockBlocks'];
  const miners=d.miners.map(m=>{
   if(!/^(KS7|KS0 Pro|Rig [a-f0-9]{12})$/.test(m.name)||typeof m.name!=='string')throw Error();
   return {name:m.name,mode:['triple','dual'].includes(m.mode)?m.mode:null,status:['mining','idle','sampling'].includes(m.status)?m.status:null,
    ...nums(m,[...fields,'difficulty','rejectedShares','lastShareAt','uptimeSeconds']),
    payouts:Object.fromEntries(['ZKAS','KAS','BLOCK'].map(k=>[k,m.payouts?.[k]==='configured'?'configured':'unknown']))};
  });
  const minerHistory=cleanHistory(d,miners);
  const raw=d.reconciled;
  const sessionTotal=k=>miners.every(m=>count(m[k])!==null)?miners.reduce((n,m)=>n+m[k],0):null;
  const currentSessions={acceptedShares:sessionTotal('acceptedShares'),zkasBlocks:sessionTotal('zkasBlocks'),kasBlocks:sessionTotal('kasBlocks'),blockBlocks:sessionTotal('blockBlocks')};
  let recorded=null;
  if(raw&&minerHistory){
   const keys=['recordedShares','kasHashes','zkasHashes','kasWithoutHash','bridgeShares','bridgeZkas','bridgeKas','sessions','identities'];
   const t=Object.fromEntries(keys.map(k=>[k,count(raw[k])]));
   const all=[...miners,...minerHistory.records];
   const sum=fn=>all.reduce((a,r)=>a+(fn(r)??0),0);
   if(!minerHistory.truncated && (all.length!==t.identities || sum(r=>r.recordedBlocks?.kas)!==t.kasHashes || sum(r=>r.recordedBlocks?.zkas)!==t.zkasHashes || (t.recordedShares!==null && sum(r=>r.recordedShares)!==t.recordedShares)))return fail();
   recorded={...t,kasBlocks:t.kasHashes===null||t.kasWithoutHash===null?null:count(t.kasHashes+t.kasWithoutHash)};
  }
  return Response.json({currentSessions,recorded,state:'live',sourcePort:5561,schemaVersion:1,miners,minerHistory,...nums(d,[...fields,'updatedAt','connectionsUsed','workers','triple','dual']),acceptedShares:recorded?.recordedShares??null,zkasBlocks:recorded?.zkasHashes??null,kasBlocks:recorded?.kasBlocks??null},{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return fail()}
}