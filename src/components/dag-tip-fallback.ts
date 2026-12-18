import type { BlockRow } from '../api';

const HASH = /^[0-9a-f]{64}$/i;
export const BLOCK_FRESH_MS = 90_000;
const plain = (v:unknown):Record<string,unknown> => v && typeof v==='object' && !Array.isArray(v) ? v as Record<string,unknown> : {};

export function latestBlockTime(blocks:BlockRow[]):number {
  return blocks.reduce((latest,block)=>HASH.test(block.hash)&&Number.isFinite(block.timestamp)?Math.max(latest,block.timestamp):latest,0);
}

// Only official, publicly reported DAG tips are eligible; at most two detail
// requests per existing dashboard poll. Never invent a block or its timestamp.
export function tipCandidates(dag:unknown):string[] {
  const d=plain(dag);
  return [...new Set([d.sink,...(Array.isArray(d.tipHashes)?d.tipHashes:[])].filter((h):h is string=>typeof h==='string'&&HASH.test(h)).map(h=>h.toLowerCase()))].slice(0,2);
}

export function verifiedTip(raw:unknown,hash:string,normalize:(raw:unknown)=>BlockRow,now:number):BlockRow|null {
  const item=plain(raw), header=plain(item.header);
  const actual=item.block_hash??item.blockHash??item.hash;
  const timestamp=Number(header.timestamp??item.timestamp??item.time);
  if(typeof actual!=='string'||actual.toLowerCase()!==hash||!Number.isFinite(timestamp)||timestamp<=0)return null;
  const ms=timestamp<10_000_000_000?timestamp*1000:timestamp;
  if(ms<now-BLOCK_FRESH_MS||ms>now+BLOCK_FRESH_MS)return null;
  const block=normalize(raw);
  if(block.hash.toLowerCase()!==hash||block.timestamp!==ms)return null;
  return {...block,hash};
}

export async function recoverRecentBlocks(recent:BlockRow[],dag:unknown,fetchDetail:(hash:string)=>Promise<unknown>,normalize:(raw:unknown)=>BlockRow,now=Date.now()):Promise<{blocks:BlockRow[];tipFallback:boolean}> {
  if(latestBlockTime(recent)>=now-BLOCK_FRESH_MS)return {blocks:recent,tipFallback:false};
  const candidates=tipCandidates(dag);
  const results=await Promise.all(candidates.map(async hash=>{
    try{return verifiedTip(await fetchDetail(hash),hash,normalize,Date.now());}catch{return null;}
  }));
  const tips=results.filter((b):b is BlockRow=>b!==null);
  if(!tips.length)return {blocks:recent,tipFallback:false};
  const merged=new Map(recent.map(b=>[b.hash.toLowerCase(),b]));
  for(const tip of tips)merged.set(tip.hash,tip);
  return {blocks:[...merged.values()].sort((a,b)=>b.timestamp-a.timestamp||a.hash.localeCompare(b.hash)).slice(0,500),tipFallback:true};
}
