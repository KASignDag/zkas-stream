import assert from 'node:assert/strict';
import {advanceBlockFlow, createBlockFlow, ingestSnapshot, mergeObserved, motionAlpha} from '../src/components/dag-flow.ts';

const block = (n, timestamp = 1700000000000 + n * 1000) => ({
  hash: n.toString(16).padStart(64,'0'), timestamp, daaScore:n,
  blueScore:n, difficulty:null,txCount:1,txs:[]
});
let flow = createBlockFlow([block(1),block(2),block(3),block(3)]);
assert.deepEqual(flow.observed.map(x=>x.daaScore),[3,2,1]);
flow = ingestSnapshot(flow,[block(6),block(4),block(5),block(4),block(3),{...block(7),hash:'invalid'}]);
assert.deepEqual(flow.observed.map(x=>x.daaScore),[3,2,1],'snapshot does not jump to new tip');
assert.deepEqual(flow.pending.map(x=>x.daaScore),[6,5,4]);
flow=advanceBlockFlow(flow);
assert.equal(flow.observed[0].daaScore,4);
flow=ingestSnapshot(flow,[block(6),block(5),block(4),block(7)]);
assert.deepEqual(flow.pending.map(x=>x.daaScore),[7,6,5]);
for(const n of [5,6,7]) {flow=advanceBlockFlow(flow);assert.equal(flow.observed[0].daaScore,n);}
assert.equal(flow.pending.length,0);
assert.equal(advanceBlockFlow(flow),flow,'no observed data means no new block');
assert.equal(ingestSnapshot(flow,[]),flow);
let bounded=createBlockFlow(Array.from({length:500},(_,i)=>block(i+1)));
bounded=ingestSnapshot(bounded,Array.from({length:200},(_,i)=>block(i+501)));
assert.equal(bounded.pending.length,100);
assert.equal(bounded.pending[0].daaScore,700);
assert.ok(bounded.interval>=180&&bounded.interval<=1000);
while(bounded.pending.length)bounded=advanceBlockFlow(bounded);
assert.equal(bounded.observed.length,500);
assert.equal(new Set(bounded.observed.map(x=>x.hash)).size,500);
assert.equal(bounded.observed[0].daaScore,700);
assert.equal(mergeObserved([],[{...block(1),timestamp:0}]).length,0);
assert.equal(motionAlpha(0,560),0);
assert.ok(motionAlpha(16,560)>0&&motionAlpha(16,560)<.04);
console.log('Verified genuine block deduplication, paced chronological playback, bounded history/backlog, no fabricated arrivals and frame interpolation.');
