'use strict';
(() => {
  const el = id => document.getElementById('live3d-' + id);
  const palette = {
    native: ['Native','#8c9aaa'], sha256d: ['SHA-256d','#f6ad55'],
    scrypt: ['Scrypt','#a78bfa'], x11: ['X11','#f472b6'],
    blake2b: ['Blake2b','#60a5fa'], blake2s: ['Blake2s','#f87171'],
    blake3: ['Blake3','#c4db63'], eaglesong: ['Eaglesong','#f6d365'],
    kheavyhash: ['kHeavyHash','#27e0b1'], equihash: ['Equihash','#67e8f9']
  };
  const num = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const fmt = (n,d=0) => num(n) ? n.toLocaleString('en-US',{maximumFractionDigits:d}) : '—';
  const make = (tag, cls, value) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (value !== undefined) x.textContent = value;
    return x;
  };
  let snapshot = null, selected = null, rendered = '', known = new Set(), lastHeight = null;
  const track = el('track'), scroller = el('scroll');
  if (!track || !scroller) return;
  for (const [key,[label,color]] of Object.entries(palette)) {
    const item=make('span','live3d-key'+(key==='kheavyhash'?' live3d-key-kh':''));
    const dot=make('i');dot.style.backgroundColor=color;
    item.append(dot,make('span','',label));el('legend').append(item);
  }
  function setStatus(label, state) {
    el('status').textContent=label;
    el('status').className='status '+state;
  }
  function latest() {
    scroller.scrollTo({left:scroller.scrollWidth,behavior:'instant'});
  }
  function showBlock(b) {
    selected=b.hash;
    el('detail').hidden=false;
    el('height').textContent='#'+fmt(b.height);
    el('lane').textContent=palette[b.lane][0];
    el('lane').style.setProperty('--block-color',palette[b.lane][1]);
    el('reward').textContent=num(b.reward)?fmt(b.reward,8)+' BLOCK':'—';
    el('txs').textContent=fmt(b.txs);
    el('time').textContent=num(b.time)?new Date(b.time*1000).toLocaleString():'—';
    const lane=snapshot.lanes.find(l=>l.lane===b.lane);
    el('difficulty').textContent=num(lane?.difficulty)?lane.difficulty.toExponential(3):'—';
    el('hash').textContent=b.hash;
    el('explorer').href='https://blockle.org/explorer/block/'+b.hash;
    for(const button of track.querySelectorAll('button[data-hash]')) {
      const active=button.dataset.hash===b.hash;
      button.setAttribute('aria-pressed',String(active));
      button.classList.toggle('selected',active);
    }
  }
  function draw(animate=false) {
    if(!snapshot) return;
    const count=Number(el('count').value);
    const blocks=snapshot.blocks.slice(-count);
    const signature=blocks.map(b=>b.hash).join(',');
    if(signature!==rendered) {
      const oldScroll=scroller.scrollLeft;
      const oldFocus=document.activeElement?.dataset?.hash;
      const fragment=document.createDocumentFragment();
      for (let i=0;i<blocks.length;i++){
        const b=blocks[i], tip=b.height===snapshot.height;
        if(i>0) {
          const gap=b.height!==blocks[i-1].height+1;
          const edge=make('div','live3d-edge'+(gap?' gap':''));
          edge.setAttribute('aria-hidden','true');fragment.append(edge);
        }
        const entry=make('div','live3d-entry');
        const button=make('button','live3d-block'+(tip?' tip':'')+(animate&&!known.has(b.hash)&&b.height>(lastHeight??b.height)?' arriving':''));
        button.type='button';button.dataset.hash=b.hash;
        button.style.setProperty('--block-color',palette[b.lane][1]);
        button.setAttribute('aria-label','Block '+b.height+', '+palette[b.lane][0]);
        const cube=make('span','live3d-cube');cube.setAttribute('aria-hidden','true');
        cube.append(make('i','cube-top'),make('i','cube-side'),make('i','cube-face',b.lane==='kheavyhash'?'KH':'B'));
        button.append(cube,make('span','live3d-block-height','#'+fmt(b.height)),make('span','live3d-block-lane',palette[b.lane][0]));
        if(tip) button.append(make('span','live3d-tip-badge','TIP'));
        button.addEventListener('click',()=>showBlock(b));
        entry.append(button);fragment.append(entry);
      }
      track.replaceChildren(fragment);rendered=signature;
      if(el('follow').checked) latest();else scroller.scrollLeft=oldScroll;
      if(oldFocus) track.querySelector('button[data-hash="'+oldFocus+'"]')?.focus({preventScroll:true});
    }
    el('range').textContent=blocks.length+' blocks · #'+fmt(blocks[0].height)+' — #'+fmt(blocks.at(-1).height);
    el('tip-label').textContent='CHAIN TIP #'+fmt(snapshot.height);
    const chosen=blocks.find(b=>b.hash===selected)||blocks.at(-1);
    showBlock(chosen);
  }
  window.addEventListener('blockle-chain-snapshot',({detail:d})=>{
    const seen=new Set();
    const blocks=d.blocks.filter(b=>{
      if(!b||!Number.isSafeInteger(b.height)||b.height<0||b.height>d.height||!Object.hasOwn(palette,b.lane)||typeof b.hash!=='string'||!/^[0-9a-f]{64}$/i.test(b.hash)||seen.has(b.hash))return false;
      seen.add(b.hash);return true;
    }).sort((a,b)=>a.height-b.height);
    if(!blocks.length){setStatus('No usable blocks in snapshot','stale');return;}
    const fresh=Date.now()-d.updatedAt<=180000;
    setStatus(fresh?'Chain feed online':'Stale source snapshot',fresh?'live':'stale');
    const follow=el('follow').checked;
    const oldTip=selected===snapshot?.blocks.at(-1)?.hash;
    snapshot={...d,blocks};
    if(follow&&oldTip)selected=blocks.at(-1).hash;
    draw(fresh&&lastHeight!==null);
    known=new Set(blocks.map(b=>b.hash));lastHeight=d.height;
  });
  window.addEventListener('blockle-chain-unavailable',()=>{
    setStatus(snapshot?'Last snapshot · refresh failed':'Chain feed unavailable','stale');
    if(!snapshot)track.replaceChildren(make('p','live3d-wait','Blockle feed unavailable. Retrying automatically.'));
  });
  el('count').addEventListener('change',()=>draw());
  el('follow').addEventListener('change',()=>{if(el('follow').checked&&snapshot){showBlock(snapshot.blocks.at(-1));latest()}});
  el('tip').addEventListener('click',()=>{if(snapshot){showBlock(snapshot.blocks.at(-1));latest()}});
})();
