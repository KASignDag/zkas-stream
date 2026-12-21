export function access(request,env){
 if(env.ENROLLMENT!=='approved'||!env.SERVICE_TOKEN||env.SERVICE_TOKEN.length<40)return false;
 const u=new URL(request.url);
 if(env.PROFILE==='public')return u.origin==='https://zkas.stream'&&env.POOL==='stratum+tcp://68.132.22.226:5561';
 return false;
}
// Pages binding COMMUNITY must be a private service, never a public bridge URL.
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export async function onRequest({request,env}){
 const fail=()=>reply({error:'unavailable'},503);
 try{
 const url=new URL(request.url), post=request.method==='POST';
 if(!access(request,env)||!env.COMMUNITY||url.protocol!=='https:'||url.search)return fail();
 if(!/^stratum\+tcp:\/\/[a-z0-9.-]+:[1-9][0-9]{0,4}$/i.test(env.POOL||'')||Number(env.POOL.split(':').pop())>65535)return fail();
 if(!post && request.method!=='GET')return reply({},405);
 const headers={authorization:'Bearer '+env.SERVICE_TOKEN};
 let body;
 if(post){
 if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return reply({},403);
 const ip=request.headers.get('cf-connecting-ip');
 if(!ip||ip.length>45||!/^[a-fA-F0-9.:]+$/.test(ip))return reply({},403);
 const length=Number(request.headers.get('content-length'));
 if(!Number.isInteger(length)||length<1||length>512)return reply({},413);
 if(env.PROFILE==='public'){
  const challenge=request.headers.get('x-proof');
  if(!challenge||challenge.length>2048)return reply({},403);
  headers['x-proof']=challenge;
 }
 body=await request.arrayBuffer();if(body.byteLength!==length)return reply({},413);
 headers['x-client-ip']=ip;headers['content-type']='application/json';
 }
 const upstream=await env.COMMUNITY.fetch('https://community.internal/'+(post?'register':'capacity'),{method:request.method,headers,body,signal:AbortSignal.timeout(12500)});
 if(upstream.status===403)return reply({},403);if(!upstream.ok)return [400,429,413].includes(upstream.status)?reply({},upstream.status):fail();
 const r=await upstream.json();
 if(post)return upstream.status===201&&typeof r.id==='string'&&/^p\.[0123456789abcdefghjkmnpqrstvwxyz]{14}$/.test(r.id)?reply({id:r.id,pool:env.POOL},201):fail();
 if(r.limit!==31||!Number.isInteger(r.free)||r.free<0||r.free>31||!Array.isArray(r.workers)||r.workers.length>31||!r.workers.every(x=>typeof x==='string'&&/^rig-[a-f0-9]{12}$/.test(x)))return fail();
 return reply({limit:31,free:r.free,workers:r.workers,pool:env.POOL});
 }catch{return fail()}
}