import type { BlockRow } from '../api';

const HASH = /^[0-9a-f]{64}$/i;
const HISTORY_LIMIT = 500;
const MAX_PENDING = 100;

// This queue contains only genuine observed blocks, normalized and deduplicated.
export function mergeObserved(previous: BlockRow[], incoming: BlockRow[], limit = HISTORY_LIMIT): BlockRow[] {
  const unique = new Map<string, BlockRow>();
  for (const block of [...previous, ...incoming]) {
    if (!HASH.test(block.hash) || !Number.isFinite(block.timestamp) || block.timestamp <= 0) continue;
    const hash = block.hash.toLowerCase();
    unique.set(hash, { ...block, hash });
  }
  return [...unique.values()].sort((a,b) => b.timestamp-a.timestamp || a.hash.localeCompare(b.hash)).slice(0,limit);
}

export type BlockFlow = { observed: BlockRow[]; pending: BlockRow[]; interval: number };

export function createBlockFlow(snapshot: BlockRow[] = []): BlockFlow {
  return { observed: mergeObserved([], snapshot), pending: [], interval: 900 };
}

// Render the first snapshot immediately; subsequent snapshots are played oldest-first.
// A resumed/backgrounded session catches up using a bounded queue, not fabricated blocks.
export function ingestSnapshot(flow: BlockFlow, snapshot: BlockRow[]): BlockFlow {
  const incoming = mergeObserved([], snapshot);
  if (!incoming.length) return flow;
  if (!flow.observed.length) return createBlockFlow(incoming);
  const shown = new Set(flow.observed.map(block => block.hash));
  const oldest = flow.observed.at(-1)!.timestamp;
  const pending = mergeObserved(flow.pending, incoming.filter(block => !shown.has(block.hash) && block.timestamp >= oldest), MAX_PENDING)
    .filter(block => !shown.has(block.hash));
  if (!pending.length) return flow;
  return { ...flow, pending, interval: Math.max(180, Math.min(1000, Math.round(12000 / pending.length))) };
}

export function advanceBlockFlow(flow: BlockFlow): BlockFlow {
  if (!flow.pending.length) return flow;
  const block = flow.pending.at(-1)!;
  return { ...flow, observed: mergeObserved(flow.observed, [block]), pending: flow.pending.slice(0,-1) };
}

export const motionAlpha = (dt: number, duration: number) => 1 - Math.exp(-Math.max(0,dt)/duration);
