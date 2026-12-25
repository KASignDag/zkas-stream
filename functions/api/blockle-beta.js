export async function onRequestGet() {
  const headers = {'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}
  try {
    const r = await fetch('https://zkas-blockle-beta-stats.frannycakes09232004.workers.dev/summary', {redirect:'error',signal:AbortSignal.timeout(5000)})
    if (!r.ok) throw Error()
    const d = await r.json()
    if (d.v !== 1 || !Number.isSafeInteger(d.at) || Math.abs(Date.now()/1000-d.at)>60) throw Error()
    return Response.json(d,{headers})
  } catch {
    return new Response(null,{status:503,headers})
  }
}
