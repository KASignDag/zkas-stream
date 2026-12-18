import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Activity, ArrowUpRight, Box, Clock3, Cpu, Expand, GitMerge, Maximize, Minus, Pause, Play, Plus, RotateCcw, Rotate3D, ShieldCheck } from 'lucide-react';
import { fetchBlockRelationships, type BlockRow, type BlockRelationships, type DashboardData } from '../api';
import { advanceBlockFlow, createBlockFlow, ingestSnapshot, mergeObserved, motionAlpha } from './dag-flow';
import './live-dag.css';

type Vec = [number, number, number];
type Point = { x: number; y: number; z: number; scale: number };
type Palette = 'emerald' | 'ice' | 'amber';
type Layout = 'timeline' | 'orbit';
const HASH = /^[0-9a-f]{64}$/i;
const cache = new Map<string, BlockRelationships>();
const retryAfter = new Map<string, number>();
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const short = (h: string) => `${h.slice(0, 9)}…${h.slice(-6)}`;
const count = (n: number | null) => n === null || !Number.isFinite(n) ? '—' : number.format(n);
const hashRate = (n: number | null) => n === null || !Number.isFinite(n) ? '—' : `${number.format(n / 1e15)} PH/s`;
const hues: Record<Palette, number> = { emerald: 159, ice: 204, amber: 36 };
const valid = (b: BlockRow) => HASH.test(b.hash) && Number.isFinite(b.timestamp) && b.timestamp > 0;

function useParentRecords(blocks: BlockRow[], paused: boolean) {
  const [relations, setRelations] = useState(() => new Map(cache));
  const [busy, setBusy] = useState(false);
  const current = useRef(blocks);
  current.current = blocks;
  useEffect(() => {
    if (paused) { setBusy(false); return; }
    let cancelled = false, running = false;
    const controller = new AbortController();
    async function poll() {
      if (cancelled || running || document.hidden) return;
      const hashes = current.current.filter(b => !cache.has(b.hash) && (retryAfter.get(b.hash) ?? 0) <= Date.now()).slice(0,4).map(b => b.hash);
      if (!hashes.length) return;
      running = true; setBusy(true);
      try {
        let records: BlockRelationships[];
        if (import.meta.env.DEV) {
          const settled = await Promise.allSettled(hashes.slice(0,2).map(h => fetchBlockRelationships(h, controller.signal)));
          records = settled.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
        } else {
          const query = new URLSearchParams(); hashes.forEach(h => query.append('hash',h));
          const res = await fetch(`/api/dag-relationships?${query}`, { signal: controller.signal });
          if (!res.ok) throw Error('Parent feed unavailable');
          const payload = await res.json();
          records = Array.isArray(payload.relationships) ? payload.relationships : [];
        }
        if (cancelled) return;
        for (const rel of records) {
          if (!hashes.includes(rel.hash) || !Array.isArray(rel.parents) || rel.parents.some(h => !HASH.test(h))) continue;
          cache.set(rel.hash, {hash:rel.hash, parents:[...new Set(rel.parents)].filter(h=>h!==rel.hash), selectedParent:rel.parents.includes(rel.selectedParent ?? '') ? rel.selectedParent : null});
        }
        for (const hash of hashes) if (!cache.has(hash)) retryAfter.set(hash, Date.now()+45000);
        while (cache.size > 700) cache.delete(cache.keys().next().value!);
        for (const [hash, when] of retryAfter) if (when < Date.now()-60000) retryAfter.delete(hash);
        setRelations(new Map(cache));
      } catch {
        for (const hash of hashes) retryAfter.set(hash, Date.now()+45000);
      } finally { running = false; if (!cancelled) setBusy(false); }
    }
    void poll();
    const timer = window.setInterval(poll, 2200);
    return () => { cancelled = true; controller.abort(); clearInterval(timer); };
  }, [paused]);
  return { relations, busy };
}

function makePositions(blocks: BlockRow[], layout: Layout): Map<string, Vec> {
  const result = new Map<string, Vec>();
  const groups = new Map<string, BlockRow[]>();
  // Equal DAA scores occupy adjacent lanes; the display order is not consensus order.
  for (const block of [...blocks].reverse()) {
    const key = block.daaScore === null ? block.hash : String(block.daaScore);
    const group = groups.get(key) ?? []; group.push(block); groups.set(key,group);
  }
  const ordered = [...groups.values()].sort((a,b) => (a[0].daaScore ?? 0)-(b[0].daaScore ?? 0) || a[0].timestamp-b[0].timestamp);
  const range = Math.max(1,ordered.length-1);
  ordered.forEach((group,i) => {
    const t = i/range;
    group.sort((a,b)=>a.hash.localeCompare(b.hash)).forEach((block,j) => {
      const seed = parseInt(block.hash.slice(0,8),16)/0xffffffff;
      const theta = seed*Math.PI*2 + j*2.39996;
      const lane = group.length > 1 ? 32+Math.min(55,group.length*10) : 20;
      if(layout==='orbit') {
        const angle = t*Math.PI*3.25;
        const r = 95 + 48*t + lane*.38;
        result.set(block.hash,[Math.cos(angle)*r, (t-.5)*255 + Math.sin(theta)*lane, Math.sin(angle)*r + Math.cos(theta)*lane]);
      } else {
        result.set(block.hash,[(t-.5)*740, Math.sin(theta)*lane, Math.cos(theta)*lane]);
      }
    });
  });
  return result;
}

const cubeCorners: Vec[] = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const cubeFaces = [[0,1,2,3],[4,7,6,5],[0,4,5,1],[2,6,7,3],[0,3,7,4],[1,5,6,2]];

function DagCanvas({blocks, relations, selected, onSelect, palette, layout, allParents, autoRotate, zoom, setZoom, reset, paused}: {blocks:BlockRow[];relations:Map<string,BlockRelationships>;selected:string|null;onSelect:(hash:string)=>void;palette:Palette;layout:Layout;allParents:boolean;autoRotate:boolean;zoom:number;setZoom:(value:number)=>void;reset:number;paused:boolean}) {
  const canvas=useRef<HTMLCanvasElement|null>(null);
  const points=useRef<{hash:string;x:number;y:number;z:number;r:number}[]>([]);
  const camera=useRef({yaw:-.15,pitch:.20});
  const drag=useRef<{x:number;y:number;distance:number;id:number}|null>(null);
  const pointers=useRef(new Map<number,{x:number;y:number}>());
  const pinch=useRef(0);
  const model=useMemo(()=>makePositions(blocks,layout),[blocks,layout]);
  const settings=useRef({blocks,relations,selected,palette,layout,allParents,autoRotate,zoom,model,paused});
  settings.current={blocks,relations,selected,palette,layout,allParents,autoRotate,zoom,model,paused};
  useEffect(()=>{camera.current={yaw:-.15,pitch:.20};},[reset,layout]);
  useEffect(()=>{
    const el=canvas.current; if(!el)return;
    const ctx=el.getContext('2d'); if(!ctx)return;
    let width=0,height=0,frame=0,previous=0;
    type VisualNode = { position:Vec; opacity:number; block:BlockRow; rank:number };
    const tween=new Map<string,VisualNode>();
    const edgeOpacity=new Map<string,number>();
    const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let initialized=false;
    let background:CanvasGradient|null=null;
    let lastHue=-1;
    function resize(){if(!el)return;const r=el.getBoundingClientRect();width=r.width;height=r.height;background=null;const ratio=Math.min(2,window.devicePixelRatio||1);el.width=Math.max(1,Math.round(width*ratio));el.height=Math.max(1,Math.round(height*ratio));ctx!.setTransform(ratio,0,0,ratio,0,0);}
    const ro=new ResizeObserver(resize);ro.observe(el);resize();
    function render(time:number){
      frame=requestAnimationFrame(render);
      if(!width||!height||document.hidden)return;
      const s=settings.current;
      const dt=Math.min(40,time-(previous||time));previous=time;
      if(s.autoRotate&&!drag.current&&!reduceMotion.matches) camera.current.yaw+=dt*.00017;
      const {yaw,pitch}=camera.current, cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
      const scale=Math.min(width/830,height/390)*s.zoom;
      const project=(v:Vec):Point=>{const x=v[0]*cy+v[2]*sy, z=-v[0]*sy+v[2]*cy, y=v[1]*cp-z*sp, depth=v[1]*sp+z*cp;const p=1000/Math.max(220,1000-depth);return{x:width/2+x*p*scale,y:height/2+y*p*scale,z:depth,scale:p*scale};};
      ctx!.clearRect(0,0,width,height);
      const hue=hues[s.palette];
      if(!background||lastHue!==hue){
        background=ctx!.createRadialGradient(width*.52,height*.46,8,width*.52,height*.46,Math.max(width,height)*.55);
        background.addColorStop(0,`hsla(${hue},65%,18%,.52)`);background.addColorStop(1,'rgba(5,13,21,0)');lastHue=hue;
      }
      ctx!.fillStyle=background;ctx!.fillRect(0,0,width,height);
      ctx!.fillStyle='rgba(169,216,222,.12)';
      for(let x=24;x<width;x+=36)for(let y=24;y<height;y+=36){ctx!.beginPath();ctx!.arc(x,y,.65,0,Math.PI*2);ctx!.fill();}

      const snap=reduceMotion.matches||s.paused||!initialized;
      const travel=snap?1:motionAlpha(dt,560);
      const fade=snap?1:motionAlpha(dt,330);
      const ranks=new Map(s.blocks.map((block,rank)=>[block.hash,rank]));
      for(const [hash,target] of s.model){
        const rank=ranks.get(hash)!;
        const block=s.blocks[rank];
        const node=tween.get(hash)??{position:snap||s.layout==='orbit'?[...target] as Vec:[target[0]+55,target[1],target[2]] as Vec,opacity:snap?1:0,block,rank};
        node.position=node.position.map((v,i)=>v+(target[i]-v)*travel) as Vec;
        node.opacity+=(1-node.opacity)*fade;node.block=block;node.rank=rank;
        tween.set(hash,node);
      }
      for(const [hash,node] of tween) {
        if(ranks.has(hash))continue;
        node.opacity*=1-fade;
        if(s.layout==='timeline')node.position[0]-=dt*.028;
        if(node.opacity<.015)tween.delete(hash);
      }
      if(s.blocks.length)initialized=true;
      const projected=new Map([...tween].map(([hash,node])=>[hash,project(node.position)]));
      const drawnEdges=new Set<string>();
      // Fade only verified direct parents. No predicted blocks or invented edges.
      for(const [hash,node] of tween){
        const from=projected.get(hash)!;const rel=s.relations.get(hash);if(!rel)continue;
        for(const ph of rel.parents){
          const to=projected.get(ph);const parent=tween.get(ph);if(!to||!parent)continue;
          const primary=rel.selectedParent===ph;if(!s.allParents&&!primary)continue;
          const key=hash+':'+ph;drawnEdges.add(key);
          const strength=(edgeOpacity.get(key)??(snap?1:0));const next=strength+(1-strength)*fade;edgeOpacity.set(key,next);
          const highlighted=s.selected===hash||s.selected===ph;
          const alpha=next*Math.min(node.opacity,parent.opacity)*(highlighted ? .82 : primary ? .52 : .25);
          ctx!.strokeStyle=`hsla(${hue},80%,${highlighted?76:64}%,${alpha})`;ctx!.lineWidth=highlighted?1.6:primary?1:.65;
          ctx!.beginPath();ctx!.moveTo(from.x,from.y);ctx!.lineTo(to.x,to.y);ctx!.stroke();
        }
      }
      for(const key of edgeOpacity.keys())if(!drawnEdges.has(key))edgeOpacity.delete(key);
      const visible=[...tween].map(([hash,node])=>({hash,node,p:projected.get(hash)!})).sort((a,b)=>a.p.z-b.p.z);
      points.current=[];
      for(const {hash,node,p} of visible){
        const live=ranks.has(hash),tip=live&&node.rank===0,selected=live&&s.selected===hash;
        const radius=(s.blocks.length>180?4.1:s.blocks.length>80?5.5:8.5)*(selected||tip?1.25:1);
        const age=Math.min(1,node.rank/Math.max(1,s.blocks.length-1));
        const color=hue+age*30;
        const r=radius*p.scale;
        const center=node.position;
        ctx!.globalAlpha=node.opacity*(1-age*.34);
        if(selected||tip){ctx!.strokeStyle=`hsla(${color},94%,75%,.72)`;ctx!.lineWidth=1.1;ctx!.beginPath();ctx!.arc(p.x,p.y,Math.max(12,r*2.3),0,Math.PI*2);ctx!.stroke();}
        const vertices=cubeCorners.map(c=>project([center[0]+c[0]*radius,center[1]+c[1]*radius,center[2]+c[2]*radius]));
        const faces=cubeFaces.map((ids,j)=>({ids,j,depth:ids.reduce((n,id)=>n+vertices[id].z,0)/4})).sort((a,b)=>a.depth-b.depth);
        for(const face of faces){
          const light=[24,42,56,31,40,51][face.j];ctx!.fillStyle=`hsla(${color},68%,${light+(tip||selected?9:0)}%,.88)`;ctx!.strokeStyle=`hsla(${color},88%,79%,${tip||selected ? .94 : .55})`;ctx!.lineWidth=tip||selected?1:.6;
          ctx!.beginPath();face.ids.forEach((id,j)=>{const a=vertices[id];if(j===0)ctx!.moveTo(a.x,a.y);else ctx!.lineTo(a.x,a.y);});ctx!.closePath();ctx!.fill();ctx!.stroke();
        }
        if(live&&node.opacity>.35)points.current.push({hash,x:p.x,y:p.y,z:p.z,r:Math.max(10,r*1.8)});
        if(selected||tip){ctx!.font='11px ui-monospace, SFMono-Regular, monospace';ctx!.fillStyle='#d4fff1';ctx!.fillText(hash.slice(0,9)+'…',Math.min(width-88,p.x+13),Math.max(14,p.y-12));}
        ctx!.globalAlpha=1;
      }
    }
    frame=requestAnimationFrame(render);
    return()=>{cancelAnimationFrame(frame);ro.disconnect();};
  },[]);
  useEffect(()=>{const el=canvas.current;if(!el)return;const wheel=(e:WheelEvent)=>{e.preventDefault();setZoom(Math.max(.55,Math.min(2.8,settings.current.zoom*(e.deltaY<0?1.08:.92))));};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel);},[setZoom]);
  const pointerDown=(e:PointerEvent<HTMLCanvasElement>)=>{e.currentTarget.setPointerCapture(e.pointerId);pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});drag.current={x:e.clientX,y:e.clientY,distance:0,id:e.pointerId};if(pointers.current.size===2){const [a,b]=[...pointers.current.values()];pinch.current=Math.hypot(a.x-b.x,a.y-b.y);}};
  const pointerMove=(e:PointerEvent<HTMLCanvasElement>)=>{if(!pointers.current.has(e.pointerId))return;pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const d=drag.current;if(!d)return;if(pointers.current.size===2){const[a,b]=[...pointers.current.values()];const n=Math.hypot(a.x-b.x,a.y-b.y);if(pinch.current>0)setZoom(Math.max(.55,Math.min(2.8,settings.current.zoom*n/pinch.current)));pinch.current=n;d.distance=100;return;}const dx=e.clientX-d.x,dy=e.clientY-d.y;d.distance+=Math.hypot(dx,dy);d.x=e.clientX;d.y=e.clientY;camera.current.yaw+=dx*.008;camera.current.pitch=Math.max(-1.4,Math.min(1.4,camera.current.pitch+dy*.008));};
  const pointerUp=(e:PointerEvent<HTMLCanvasElement>)=>{const d=drag.current;pointers.current.delete(e.pointerId);if(pointers.current.size){drag.current=null;return;}drag.current=null;pinch.current=0;if(!d||d.distance>6||e.type==='pointercancel')return;const r=e.currentTarget.getBoundingClientRect();const x=e.clientX-r.left,y=e.clientY-r.top;const hit=[...points.current].reverse().find(p=>Math.hypot(p.x-x,p.y-y)<=p.r);if(hit)onSelect(hit.hash);};
  return <canvas ref={canvas} className="v2-dag-canvas" tabIndex={0} aria-label="Interactive 3D BlockDAG" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','='].includes(e.key))e.preventDefault();if(e.key==='ArrowLeft')camera.current.yaw-=.12;if(e.key==='ArrowRight')camera.current.yaw+=.12;if(e.key==='ArrowUp')camera.current.pitch=Math.max(-1.4,camera.current.pitch-.12);if(e.key==='ArrowDown')camera.current.pitch=Math.min(1.4,camera.current.pitch+.12);if(e.key==='+'||e.key==='=')setZoom(Math.min(2.8,zoom*1.1));if(e.key==='-')setZoom(Math.max(.55,zoom*.9));}}/>;
}

export function LiveDag({data,status,onInspect,expanded=false,onExpand}: {data:DashboardData;status:'connecting'|'live'|'stale';onInspect:(hash:string)=>void;expanded?:boolean;onExpand:()=>void}) {
  const [flow,setFlow]=useState(()=>createBlockFlow(data.source==='live'?data.blocks:[]));
  const [limit,setLimit]=useState(100);
  const [paused,setPaused]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const [allParents,setAllParents]=useState(true);
  const [layout,setLayout]=useState<Layout>('timeline');
  const [palette,setPalette]=useState<Palette>('emerald');
  const [autoRotate,setAutoRotate]=useState(false);
  const [zoom,setZoom]=useState(1);
  const [reset,setReset]=useState(0);
  const [now,setNow]=useState(Date.now());
  const [isFullscreen,setIsFullscreen]=useState(false);
  const holder=useRef<HTMLElement|null>(null);
  const adjustZoom=useCallback((n:number)=>setZoom(n),[]);
  const latest = useMemo(()=>mergeObserved([],data.source==='live'?data.blocks:[])[0], [data.blocks,data.source]);
  useEffect(()=>{if(!paused&&data.source==='live')setFlow(prev=>ingestSnapshot(prev,data.blocks));},[data.blocks,data.source,paused]);
  useEffect(()=>{
    if(paused||!flow.pending.length)return;
    const timer=window.setTimeout(()=>setFlow(advanceBlockFlow),flow.interval);
    return()=>window.clearTimeout(timer);
  },[paused,flow.pending,flow.interval]);
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  useEffect(()=>{const handler=()=>setIsFullscreen(document.fullscreenElement===holder.current);document.addEventListener('fullscreenchange',handler);return()=>document.removeEventListener('fullscreenchange',handler);},[]);
  const blocks=useMemo(()=>flow.observed.slice(0,limit),[flow.observed,limit]);
  const {relations,busy}=useParentRecords(blocks,paused);
  const active=blocks.find(b=>b.hash===selected)??blocks[0]??null;
  const verified=blocks.filter(b=>relations.has(b.hash)).length;
  const edgeCount=useMemo(()=>{const visible=new Set(blocks.map(b=>b.hash));return blocks.reduce((n,b)=>n+(relations.get(b.hash)?.parents.filter(p=>visible.has(p)).length??0),0);},[blocks,relations]);
  const stale=status==='stale'||!latest||now-latest.timestamp>90000;
  const liveStatus=paused?'Paused':!blocks.length?'CONNECTING':stale?'LIVE · RETRYING':'LIVE SNAPSHOT';
  const fullScreen=async()=>{if(document.fullscreenElement){await document.exitFullscreen().catch(()=>{});return;}if(isFullscreen){setIsFullscreen(false);return;}if(holder.current?.requestFullscreen){try{await holder.current.requestFullscreen();return;}catch{}}setIsFullscreen(true);};
  useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.fullscreenElement)setIsFullscreen(false);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[]);
  const inspect=async()=>{if(!active)return;if(document.fullscreenElement===holder.current)await document.exitFullscreen().catch(()=>{});setIsFullscreen(false);onInspect(active.hash);};
  return <section ref={holder} className={`v2-dag ${expanded?'v2-dag-expanded':''} ${isFullscreen?'v2-fullscreen':''}`} aria-label="ZKAS Live 3D">
    <header className="v2-dag-head"><div className="v2-dag-title"><div className="v2-dag-icon"><GitMerge size={22}/></div><div><h2>ZKAS Live 3D</h2><span className="v2-dag-source">ZKAS MAINNET <span>·</span> PUBLIC ONLY</span></div></div><div className="v2-dag-head-actions"><span className={`v2-live-status ${stale||paused?'delayed':''}`}><i/>{liveStatus}</span>{!expanded&&<button className="v2-button v2-open" onClick={onExpand}><Expand size={15}/> Live 3D</button>}<button className="v2-icon" aria-label={isFullscreen?'Exit full screen':'Full screen'} title={isFullscreen?'Exit full screen':'Full screen'} onClick={()=>void fullScreen()}><Maximize size={17}/></button></div></header>
    <div className="v2-dag-body">
      <div className="v2-stage">
        <div className="v2-stage-summary"><span><Activity size={14}/> {count(data.bps)} BPS</span><span><Box size={14}/> {blocks.length} / {limit}</span><span><GitMerge size={14}/> {edgeCount}</span></div>
        <DagCanvas blocks={blocks} relations={relations} selected={active?.hash??null} onSelect={setSelected} palette={palette} layout={layout} allParents={allParents} autoRotate={autoRotate&&!paused} zoom={zoom} setZoom={adjustZoom} reset={reset} paused={paused}/>
        {!blocks.length&&<div className="v2-dag-wait"><GitMerge size={32}/><strong>Waiting for recent public BlockDAG data.</strong><span>Connecting to ZKas mainnet.</span></div>}
        <div className="v2-stage-axis" aria-hidden="true"><span>History</span><i/><span>Latest block</span></div>
      </div>
      <aside className="v2-dag-detail">
        <h3>Block details</h3><div className="v2-active-hash" data-no-i18n>{active?short(active.hash):'—'}</div>
        <dl><div><dt>DAA score</dt><dd>{count(active?.daaScore??null)}</dd></div><div><dt>Blue score</dt><dd>{count(active?.blueScore??null)}</dd></div><div><dt>Transactions</dt><dd>{count(active?.txCount??null)}</dd></div><div><dt>Parent blocks</dt><dd>{active&&relations.get(active.hash)?relations.get(active.hash)!.parents.length:'—'}</dd></div><div><dt>Timestamp</dt><dd>{active?new Date(active.timestamp).toLocaleTimeString():'—'}</dd></div></dl>
        <label className="v2-dag-select"><span>Blocks</span><select aria-label="Select a block" value={active?.hash??''} onChange={e=>setSelected(e.target.value)}>{!active&&<option value="">—</option>}{blocks.map(b=><option key={b.hash} value={b.hash}>{short(b.hash)}</option>)}</select></label>
        <button className="v2-button v2-inspect" disabled={!active} onClick={()=>void inspect()}>Inspect block <ArrowUpRight size={15}/></button>
        <button className="v2-button" onClick={()=>setSelected(null)}>Follow latest block</button>
      </aside>
    </div>
    <div className="v2-dag-controls">
      <div className="v2-control-set"><button className={`v2-button ${layout==='timeline'?'active':''}`} onClick={()=>setLayout('timeline')}>Timeline</button><button className={`v2-button ${layout==='orbit'?'active':''}`} onClick={()=>setLayout('orbit')}>Orbit</button></div>
      <label className="v2-dag-control"><span>Blocks</span><select value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[50,100,250,500].map(n=><option value={n} key={n}>{n}</option>)}</select></label>
      <label className="v2-dag-control"><span>Color</span><select value={palette} onChange={e=>setPalette(e.target.value as Palette)}><option value="emerald">Emerald</option><option value="ice">Ice</option><option value="amber">Amber</option></select></label>
      <button className={`v2-button ${allParents?'active':''}`} aria-pressed={allParents} onClick={()=>setAllParents(v=>!v)}>{allParents?'All parent links':'Selected links'}</button>
      <div className="v2-control-set v2-camera-controls"><button className="v2-icon" onClick={()=>setZoom(v=>Math.max(.55,v-.15))} aria-label="Zoom out" title="Zoom out"><Minus size={16}/></button><button className="v2-icon" onClick={()=>setZoom(v=>Math.min(2.8,v+.15))} aria-label="Zoom in" title="Zoom in"><Plus size={16}/></button><button className={`v2-icon ${autoRotate?'active':''}`} onClick={()=>setAutoRotate(v=>!v)} aria-label="Auto rotate" aria-pressed={autoRotate} title="Auto rotate"><Rotate3D size={17}/></button><button className="v2-icon" onClick={()=>{setZoom(1);setReset(v=>v+1);}} aria-label="Reset view" title="Reset view"><RotateCcw size={17}/></button><button className="v2-button" onClick={()=>setPaused(v=>!v)}>{paused?<Play size={16}/>:<Pause size={16}/>} {paused?'Resume':'Pause'}</button></div>
    </div>
    <div className="v2-dag-foot"><span><ShieldCheck size={13}/> Verified parent records: <b>{verified}/{blocks.length}</b>{busy?' · Loading':''}</span><span><Clock3 size={13}/> {latest?new Date(latest.timestamp).toLocaleTimeString():'—'}</span><span>Drag to rotate · Scroll to zoom</span></div>
    <p className="v2-dag-note">Real observed blocks and verified parent links. Position is illustrative; missing links are omitted. Updates arrive with public API snapshots.</p>
  </section>;
}

export function V2Home({data,onNavigate,children}: {data:DashboardData;onNavigate:(target:'health'|'merged'|'explorer'|'exchanges'|'supply'|'reference')=>void;children:ReactNode}) {
  return <div className="v2-home">
    <div className="v2-metrics">{[
      {label:'15m observed block flow',value:data.bps===null?'—':`${count(data.bps)} BPS`,icon:<Activity size={18}/>},
      {label:'Network hashrate',value:hashRate(data.hashrate),icon:<Cpu size={18}/>},
      {label:'Circulating supply',value:data.supply===null?'—':`${new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:2}).format(data.supply)} ZKAS`,icon:<Box size={18}/>},
      {label:'BLOCK REWARD',value:data.reward===null?'—':`${count(data.reward)} ZKAS`,icon:<ShieldCheck size={18}/>},
    ].map(m=><article key={m.label} className="v2-metric"><span>{m.icon}{m.label}</span><strong>{m.value}</strong></article>)}</div>
    {children}
    <div className="v2-section-heading"><h2>Explore ZKAS</h2></div>
    <div className="v2-shortcuts">
      <button onClick={()=>onNavigate('health')}><Activity/><div><strong>Network Health</strong><small>Live network signals</small></div><ArrowUpRight/></button>
      <button onClick={()=>onNavigate('merged')}><Cpu/><div><strong>Merged Mining</strong><small>Mining producer & hashrate distribution</small></div><ArrowUpRight/></button>
      <button onClick={()=>onNavigate('explorer')}><GitMerge/><div><strong>Explorer</strong><small>Privacy-aware chain explorer</small></div><ArrowUpRight/></button>
      <button onClick={()=>onNavigate('exchanges')}><Activity/><div><strong>Exchange</strong><small>Live exchange market</small></div><ArrowUpRight/></button>
      <button onClick={()=>onNavigate('supply')}><ShieldCheck/><div><strong>Supply & Privacy</strong><small>Shielded activity · observer history</small></div><ArrowUpRight/></button>
      <button onClick={()=>onNavigate('reference')}><Box/><div><strong>Resources</strong><small>Public explorer and wallet tools</small></div><ArrowUpRight/></button>
    </div>
  </div>;
}
