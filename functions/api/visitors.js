const BASELINE = 5000;
const KEY = 'visitors:total:v1';
const COOKIE = 'zkas_visitor_v1';
function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
export async function onRequestPost({request, env}) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Invalid origin'},403);
  if (!env.VISITOR_COUNTER) return json({error:'Visitor storage not configured'},503);
  try {
    const raw = await env.VISITOR_COUNTER.get(KEY);
    const count = raw === null ? BASELINE : Number(raw);
    if (!Number.isSafeInteger(count) || count < BASELINE) return json({error:'Invalid stored count'},503);
    const seen = (request.headers.get('Cookie') || '').split(';').some(v => v.trim() === COOKIE+'=1');
    if (seen) return json({value:count,baseline:BASELINE});
    const next = count + 1;
    await env.VISITOR_COUNTER.put(KEY,String(next));
    return json({value:next,baseline:BASELINE},200,{'Set-Cookie':COOKIE+'=1; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax'});
  } catch {
    return json({error:'Visitor storage unavailable'},503);
  }
}

// v2 preview reads the existing aggregate without incrementing production visits.
export async function onRequestGet({env}) {
  if (!env.VISITOR_COUNTER) return json({error:'Visitor storage not configured'},503);
  try {
    const raw = await env.VISITOR_COUNTER.get(KEY);
    const count = raw === null ? BASELINE : Number(raw);
    if (!Number.isSafeInteger(count) || count < BASELINE) return json({error:'Invalid stored count'},503);
    return json({value:count,baseline:BASELINE});
  } catch {
    return json({error:'Visitor storage unavailable'},503);
  }
}
