const host='https://zkas.stream';
const head={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY'};
const reject=(status=404)=>new Response(null,{status,headers:head});
export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(url.origin!==host||url.search||Date.now()>=1797825060000||!env.CHECK_ONLY)return reject();
 if(request.method==='GET'){
  const nonce=crypto.randomUUID();
  return new Response(`<!doctype html><meta charset="utf-8"><title>Private verification | ZKAS.stream</title>
  <style nonce="${nonce}">body{background:#08271e;color:#fff;font:17px/1.5 system-ui;margin:12vh auto;max-width:35em;padding:24px}h1{color:#69ebc5}button{padding:12px}</style>
  <main hidden><h1>Private Turnstile check</h1><p>Complete the Cloudflare check below. A successful check triggers an isolated registration test. Existing payout IDs remain unchanged.</p><div id="widget"></div><p id="status">Waiting for verification</p></main>
  <script nonce="${nonce}" data-cfasync="false">
   const key=location.hash.slice(1);history.replaceState(null,'',location.pathname);
   if(/^[a-f0-9]{64}$/.test(key)){
    document.querySelector('main').hidden=false;
    const out=document.getElementById('status');
    let started=false,done=false;
    function show(text){out.textContent=text}
    show('Loading Cloudflare verification');
    document.addEventListener('securitypolicyviolation',e=>{
      if(!done&&['script-src-elem','connect-src','frame-src'].includes(e.effectiveDirective))show('Browser policy blocked '+e.effectiveDirective);
    });
    window.renderVerification=()=>{
     if(started)return;
     started=true;
     show('Rendering the verification widget');
     try{
      window.turnstile.render('#widget',{
       sitekey:'0x4AAAAAAG52UzdCjNx5JLY1',action:'register','response-field':false,
       appearance:'always',theme:'light',
       'error-callback':code=>{show('Cloudflare error '+(/^[0-9]{6}$/.test(String(code))?code:'unknown'));return true},
       'timeout-callback':()=>show('Verification timed out'),
       callback:async proof=>{
        done=true;
        show('Checking token and replay protection');
        try{
         const r=await fetch(location.pathname,{method:'POST',headers:{'x-check':key,'x-mode':'test','x-proof':proof},cache:'no-store',redirect:'error',credentials:'omit'});
         if(!r.ok){show('Verification rejected '+r.status);return}
         show((await r.json()).passed?'Passed. Host and action verified. Reuse rejected. You can close this tab.':'Verification incomplete');
        }catch{show('Verification request failed')}
       }
      });
      if(!done)show('Cloudflare widget initialized');
     }catch(e){show('Widget render failed '+(e.name==='TurnstileError'?'TurnstileError':'JavaScript'))}
    };
    setTimeout(()=>{if(!started&&out.textContent==='Loading Cloudflare verification')show('Cloudflare loader did not initialize')},12000);
   }
  </script>
  <script nonce="${nonce}" data-cfasync="false" src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=renderVerification&amp;render=explicit" defer></script>`,{headers:{...head,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"' https://challenges.cloudflare.com; style-src 'nonce-"+nonce+"'; img-src data: https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; form-action 'none'"}});
 }
 if(request.method!=='POST'||request.headers.get('origin')!==host)return reject();
 const key=request.headers.get('x-check')||'';
 if(!/^[a-f0-9]{64}$/.test(key))return reject();
 const result=await env.CHECK_ONLY.fetch('https://check.internal/verify',{method:'POST',headers:{'x-mode':request.headers.get('x-mode')||'','x-check':key,'x-proof':request.headers.get('x-proof')||'','x-host':url.hostname,'x-client-ip':request.headers.get('cf-connecting-ip')||''}});
 if(!result.ok)return reject(result.status);
 return Response.json({passed:(await result.json()).passed===true},{headers:head});
}