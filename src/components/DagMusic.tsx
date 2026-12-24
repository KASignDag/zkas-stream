import {useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react';
import {Music2,Pause,Play,SkipForward,Volume2,VolumeX} from 'lucide-react';

const tracks=[
  {title:'Guard the Flame',src:'/music/guard-the-flame.m4a'},
  {title:'Keepers of the Veil',src:'/music/keepers-of-the-veil.m4a'},
  {title:'Some Things Are Mine',src:'/music/some-things-are-mine.m4a'},
  {title:'ZKAS Knights',src:'/music/zkas-knights.m4a'},
  {title:'Shadows of Freedom',src:'/music/shadows-of-freedom.m4a'},
  {title:'Privacy Held in Our Hands',src:'/music/privacy-held-in-our-hands.m4a'},
  {title:'Keep the Key',src:'/music/keep-the-key.m4a'},
  {title:'Tomorrow Is Still Mine',src:'/music/tomorrow-is-still-mine.m4a'},
  {title:'Privacy Is Our Right',src:'/music/privacy-is-our-right.m4a'},
  {title:'Born to Be Free',src:'/music/born-to-be-free.m4a'},
  {title:'Fjord of Decentralization',src:'/music/fjord-of-decentralization.m4a'},
  {title:'ZKAS – Shield of Freedom',src:'/music/zkas-shield-of-freedom.m4a'},
  {title:'Raise the Shield for ZKAS',src:'/music/raise-the-shield-for-zkas.m4a'},
];
const key='zkas-dag-music-preferences';
function preferences(){
  try {
    const p=JSON.parse(localStorage.getItem(key)||'{}');
    return {volume:typeof p.volume==='number'&&Number.isFinite(p.volume)?Math.max(0,Math.min(1,p.volume)):.45,muted:p.muted===true};
  } catch {return {volume:.45,muted:false};}
}
export type DagMusicHandle={startFromNavigation:()=>void};
export function DagMusic({entryRef}:{entryRef?:Ref<DagMusicHandle>}){
  const [prefs,setPrefs]=useState(preferences);
  const [track,setTrack]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  const player=useRef<HTMLAudioElement|null>(null);
  const current=useRef(0);
  const generation=useRef(0);
  const mounted=useRef(true);
  const awaitingGesture=useRef(false);
  const attempted=useRef(false);
  const latest=useRef(prefs);latest.current=prefs;
  const applyVolume=()=>{
    const a=player.current;if(!a)return;
    // Ease the first and last two seconds of each track without changing the stored volume.
    const remaining=Number.isFinite(a.duration)?a.duration-a.currentTime:2;
    a.volume=latest.current.volume*Math.max(0,Math.min(1,a.currentTime/1.2,remaining/2));
    a.muted=latest.current.muted;
  };
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}applyVolume();},[prefs]);
  useImperativeHandle(entryRef,()=>({startFromNavigation:()=>void start(current.current)}));
  useEffect(()=>{
    mounted.current=true;const a=player.current;
    // Try on entry; a fresh browser may require its first trusted interaction.
    const retry=(event:Event)=>{
      if(!event.isTrusted||!mounted.current||(!awaitingGesture.current&&attempted.current))return;
      if(event.target instanceof Element&&event.target.closest('.v2-dag-music'))return;
      void start(current.current);
    };
    // Capture the real gesture before graph selection/navigation handlers
    // can consume it. Touch-end covers Safari when canvas taps omit a click.
    document.addEventListener('touchend',retry,{capture:true,passive:true});
    document.addEventListener('click',retry,true);
    document.addEventListener('keydown',retry,true);
    // Direct URLs have no navigation gesture; try autoplay once. A synchronous
    // navigation play() call takes precedence and skips this timer.
    const timer=window.setTimeout(()=>{if(!attempted.current)void start(current.current);},0);
    return()=>{
      mounted.current=false;awaitingGesture.current=false;attempted.current=false;generation.current++;
      window.clearTimeout(timer);
      document.removeEventListener('touchend',retry,true);
      document.removeEventListener('click',retry,true);document.removeEventListener('keydown',retry,true);
      a?.pause();a?.removeAttribute('src');a?.load();
    };
  },[]);
  async function start(index:number,reset=false){
    const a=player.current;if(!a)return;
    const token=++generation.current;
    attempted.current=true;awaitingGesture.current=false;
    if(reset||!a.getAttribute('src')||current.current!==index||a.error){
      current.current=index;setTrack(index);a.src=tracks[index].src;
    }
    setUnavailable(false);applyVolume();
    try{await a.play();}
    catch(error){
      if(mounted.current&&token===generation.current){
        const blocked=(error as Error)?.name==='NotAllowedError';
        awaitingGesture.current=blocked;
        setPlaying(false);setUnavailable(!blocked);
      }
    }
  }
  function toggle(){
    const a=player.current;if(!a)return;
    if(!a.paused){awaitingGesture.current=false;generation.current++;a.pause();}else void start(current.current);
  }
  function next(){
    const a=player.current; if(!a)return;
    const index=(current.current+1)%tracks.length;const resume=!a.paused||awaitingGesture.current;
    generation.current++;
    if(resume){void start(index,true);}
    else{current.current=index;setTrack(index);setUnavailable(false);a.removeAttribute('src');a.load();}
  }
  return <div className="v2-dag-music" role="group" aria-label="Music player">
    <audio ref={player} preload="none" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
      onTimeUpdate={applyVolume} onLoadedMetadata={applyVolume} onEnded={()=>void start((current.current+1)%tracks.length,true)}
      onError={()=>{setPlaying(false);setUnavailable(true);}}/>
    <Music2 size={18} className="v2-music-icon" aria-hidden="true"/>
    <div className="v2-music-track"><span>{unavailable?'Music unavailable':'Soundtrack'}</span><strong data-no-i18n>{tracks[track].title}</strong></div>
    <div className="v2-music-actions">
      <button className="v2-button" onClick={toggle} aria-label={playing?'Pause music':'Play music'} title={playing?'Pause music':'Play music'}>{playing?<Pause size={15}/>:<Play size={15}/>}<span>{playing?'Pause music':'Play music'}</span></button>
      <button className="v2-icon" onClick={next} aria-label="Next track" title="Next track"><SkipForward size={17}/></button>
      <button className="v2-icon" onClick={()=>setPrefs(p=>({...p,muted:!p.muted}))} aria-label={prefs.muted?'Unmute music':'Mute music'} title={prefs.muted?'Unmute music':'Mute music'}>{prefs.muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button>
      <label className="v2-music-volume"><span>Volume</span><input aria-label="Volume" type="range" min={0} max={100} value={Math.round(prefs.volume*100)} onChange={e=>setPrefs(p=>({...p,volume:Number(e.target.value)/100}))}/></label>
    </div>
  </div>;
}
