export async function onRequestGet({env}) {
  const headers = {'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}
  try {
    const r = await env.BLOCKLE_STATS.fetch('https://stats.invalid/summary')
    if (!r.ok) throw Error()
    const d = await r.json()
    if (d.v !== 1 || !Number.isSafeInteger(d.at) || Math.abs(Date.now()/1000-d.at)>60) throw Error()
    return Response.json(d,{headers})
  } catch {
    return new Response(null,{status:503,headers})
  }
}
