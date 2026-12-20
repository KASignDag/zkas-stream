// Preview secret rotation requires a fresh Cloudflare Pages deployment.
// Dedicated experimental telemetry. Never read/write the production community mining keys.
const LEGACY_KEY = 'triple-mining:snapshot:v1';
const KEY = 'triple-mining:5559:snapshot:v1';
const COMMUNITY_KEY = 'triple-mining:5561:snapshot:v1';
const FIELDS = ['workers', 'hashrateHps', 'acceptedShares', 'zkasBlocks', 'kasBlocks', 'blockBlocks'];
const json = (body, status=200) => Response.json(body, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function clean(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.schemaVersion !== 1) return null;
  const sourcePort = body.sourcePort === undefined ? 5558 : body.sourcePort;
  if (sourcePort !== 5558 && sourcePort !== 5559 && sourcePort !== 5561) return null;
  const result = {schemaVersion:1,sourcePort};
  for (const field of FIELDS) {
    const n = body[field];
    if (n === null) result[field] = null;
    else if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER && (field === 'hashrateHps' || Number.isSafeInteger(n))) result[field] = n;
    else return null;
  }
  if (sourcePort === 5561 && body.connectionsUsed !== undefined) {
    if (body.connectionsUsed !== null && (!Number.isSafeInteger(body.connectionsUsed) || body.connectionsUsed < 0 || body.connectionsUsed > 31)) return null;
    result.connectionsUsed = body.connectionsUsed;
  }
  if ((sourcePort === 5559 || sourcePort === 5561) && body.miner != null) {
    const m = body.miner;
    if (typeof m !== 'object' || Array.isArray(m) || m.name !== 'KS7' || !['mining','waiting','idle'].includes(m.status)) return null;
    const miner = {name:'KS7',status:m.status};
    for (const field of ['hashrateHps','acceptedShares','rejectedShares','difficulty']) {
      const n=m[field];
      if (n === null) miner[field]=null;
      else if (typeof n === 'number' && Number.isFinite(n) && n>=0 && n<=Number.MAX_SAFE_INTEGER && (!['acceptedShares','rejectedShares'].includes(field)||Number.isSafeInteger(n))) miner[field]=n;
      else return null;
    }
    for(const field of ['uptimeSeconds','lastShareAt','zkasBlocks','kasBlocks','blockBlocks']){
      if(m[field]===undefined)continue;
      const n=m[field];
      if(n===null)miner[field]=null;
      else if(Number.isSafeInteger(n)&&n>=0)miner[field]=n;
      else return null;
    }
    for(const field of ['zkasPayout','kasPayout','blockPayout']){
      if(m[field]===undefined)continue;
      if(!['configured','not_configured','unknown'].includes(m[field]))return null;
      miner[field]=m[field];
    }
    result.miner=miner;
  }
  return result;
}
async function authorized(request, expected) {
  if (!expected) return false;
  const supplied = request.headers.get('Authorization') || '';
  const encoder = new TextEncoder();
  const [a,b] = await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(supplied)),crypto.subtle.digest('SHA-256',encoder.encode('Bearer '+expected))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0; for(let i=0;i<x.length;i++) diff |= x[i]^y[i];
  return diff===0;
}
function liveSnapshot(stored, sourcePort) {
  const snapshot=clean(stored);
  if (!snapshot || snapshot.sourcePort!==sourcePort || !Number.isFinite(stored.updatedAt)) return null;
  const updatedAt=stored.updatedAt;
  if(Date.now()-updatedAt>180000||updatedAt>Date.now()+30000) return {schemaVersion:1,state:'stale',updatedAt};
  return {...snapshot,state:'live',updatedAt};
}
export async function onRequestGet({env,request}) {
  const reply=(body)=>{
    const response=json(body);
    const origin=request?.headers.get('Origin');
    if(origin==='https://zkas.stream'||origin==='https://www.zkas.stream') response.headers.set('Access-Control-Allow-Origin',origin);
    response.headers.set('Vary','Origin');
    return response;
  };
  const requested = request ? new URL(request.url).searchParams.get('sourcePort') : null;
  if (requested !== null && requested !== '5559' && requested !== '5561') return json({error:'Invalid source port'},400);
  const port=requested==='5561'?5561:5559;
  let local=null;
  try {
    if(env.TRIPLE_MINING_KV) local=liveSnapshot(await env.TRIPLE_MINING_KV.get(port===5561?COMMUNITY_KEY:KEY,'json'),port);
  } catch {}
  if(local?.state==='live') return reply(local);
  // Public read-only fallback to the already configured preview telemetry.
  // Fixed origin; no credentials forwarded, no writes, and never recurse on preview.
  const host=request ? new URL(request.url).hostname : '';
  if(host==='zkas.stream'||host==='www.zkas.stream') {
    const ctrl=new AbortController(), timeout=setTimeout(()=>ctrl.abort(),5000);
    try {
      const upstream=await fetch('https://preview-triple-mining-beta.zkas-stream.pages.dev/api/triple-mining?sourcePort='+port,{signal:ctrl.signal,redirect:'error'});
      if(upstream.ok) {
        const raw=await upstream.json();
        if(raw.state==='live') {
          const remote=liveSnapshot(raw,port);
          if(remote?.state==='live') return reply(remote);
        }
      }
    } catch {} finally {clearTimeout(timeout);}
  }
  return reply(local||{schemaVersion:1,sourcePort:port,state:'waiting'});
}
export async function onRequestPost({request,env}) {
  if (!env.TRIPLE_MINING_KV || !env.TRIPLE_MINING_SECRET) return json({error:'Telemetry not configured'},503);
  if (!await authorized(request,env.TRIPLE_MINING_SECRET)) return json({error:'Unauthorized'},401);
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return json({error:'JSON required'},415);
  if(Number(request.headers.get('Content-Length'))>8192) return json({error:'Too large'},413);
  let body;
  try {
    const raw=await request.text();
    if(raw.length>8192) return json({error:'Too large'},413);
    body=clean(JSON.parse(raw));
  } catch { return json({error:'Invalid JSON'},400); }
  if (!body) return json({error:'Invalid snapshot'},400);
  // Strict allowlist: no addresses, IPs, payout aliases, secrets or arbitrary metadata stored.
  await env.TRIPLE_MINING_KV.put(body.sourcePort === 5561 ? COMMUNITY_KEY : body.sourcePort === 5559 ? KEY : LEGACY_KEY,JSON.stringify({...body,updatedAt:Date.now()}),{expirationTtl:600});
  return json({ok:true});
}
