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
  return Response.json({state:'live',sourcePort:5561,schemaVersion:1,miners,...nums(d,[...fields,'updatedAt','connectionsUsed','workers','triple','dual'])},{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return fail()}
}