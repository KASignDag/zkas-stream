// Dedicated experimental telemetry. Never read/write the production community mining keys.
const LEGACY_KEY = 'triple-mining:snapshot:v1';
const KEY = 'triple-mining:5559:snapshot:v1';
const FIELDS = ['workers', 'hashrateHps', 'acceptedShares', 'zkasBlocks', 'kasBlocks', 'blockBlocks'];
const json = (body, status=200) => Response.json(body, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function clean(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.schemaVersion !== 1) return null;
  const sourcePort = body.sourcePort === undefined ? 5558 : body.sourcePort;
  if (sourcePort !== 5558 && sourcePort !== 5559) return null;
  const result = {schemaVersion:1,sourcePort};
  for (const field of FIELDS) {
    const n = body[field];
    if (n === null) result[field] = null;
    else if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER && (field === 'hashrateHps' || Number.isSafeInteger(n))) result[field] = n;
    else return null;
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
export async function onRequestGet({env}) {
  if (!env.TRIPLE_MINING_KV) return json({schemaVersion:1,state:'waiting'});
  const stored = await env.TRIPLE_MINING_KV.get(KEY,'json');
  const snapshot = clean(stored);
  if (!snapshot || snapshot.sourcePort !== 5559 || !Number.isFinite(stored.updatedAt)) return json({schemaVersion:1,state:'waiting'});
  const updatedAt = stored.updatedAt;
  if(Date.now()-updatedAt>180000||updatedAt>Date.now()+30000) return json({schemaVersion:1,state:'stale',updatedAt});
  return json({...snapshot,state:'live',updatedAt});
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
  // Strict allowlist: no addresses, IPs, aliases, secrets or arbitrary metadata stored.
  await env.TRIPLE_MINING_KV.put(body.sourcePort === 5559 ? KEY : LEGACY_KEY,JSON.stringify({...body,updatedAt:Date.now()}),{expirationTtl:600});
  return json({ok:true});
}
