const host='https://zkas.stream';
const head={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY'};
const reject=(status=404)=>new Response(null,{status,headers:head});
export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(url.origin!==host||url.search||Date.now()>=1797823703461||!env.CHECK_ONLY)return reject();
 if(request.method==='GET'){
  const nonce=crypto.randomUUID();
  return new Response(`<!doctype html><meta charset="utf-8"><title>Private verification | ZKAS.stream</title>
  <style nonce="${nonce}">body{background:#08271e;color:#fff;font:17px/1.5 system-ui;margin:12vh auto;max-width:35em;padding:24px}h1{color:#69ebc5}button{padding:12px}</style>
  <main hidden><h1>Private Turnstile check</h1><p>Complete the Cloudflare check below. No registration will be created.</p><div id="widget"></div><p id="status">Waiting for verification</p></main>
  <script nonce="${nonce}">
   const key=location.hash.slice(1);history.replaceState(null,'',location.pathname);
   if(/^[a-f0-9]{64}$/.test(key)){
    document.querySelector('main').hidden=false;
    const out=document.getElementById('status');
    const tag=document.createElement('script');
    tag.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.onload=()=>turnstile.ready(()=>turnstile.render('#widget',{sitekey:'0x4AAAAAAG52UzdCjNx5JLY1',action:'register','response-field':false,callback:async proof=>{
     out.textContent='Checking token and replay protection…';
     try{
      const r=await fetch(location.pathname,{method:'POST',headers:{'x-check':key,'x-mode':'test','x-proof':proof},cache:'no-store',redirect:'error',credentials:'omit'});
      if(!r.ok||!(await r.json()).passed)throw Error();
      out.textContent='Passed. Host and action verified. Reuse rejected. You can close this tab.';
     }catch{out.textContent='Verification failed. No registration was created.'}
    },'error-callback':()=>{out.textContent='The widget could not verify this session.';return true}}));
    document.head.append(tag);
   }
  </script>`,{headers:{...head,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"' https://challenges.cloudflare.com; style-src 'nonce-"+nonce+"'; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; form-action 'none'"}});
 }
 if(request.method!=='POST'||request.headers.get('origin')!==host)return reject();
 const key=request.headers.get('x-check')||'';
 if(!/^[a-f0-9]{64}$/.test(key))return reject();
 const result=await env.CHECK_ONLY.fetch('https://check.internal/verify',{method:'POST',headers:{'x-mode':request.headers.get('x-mode')||'','x-check':key,'x-proof':request.headers.get('x-proof')||'','x-host':url.hostname,'x-client-ip':request.headers.get('cf-connecting-ip')||''}});
 if(!result.ok)return reject(result.status);
 return Response.json({passed:(await result.json()).passed===true},{headers:head});
}