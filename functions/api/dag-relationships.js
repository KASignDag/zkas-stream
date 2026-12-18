// Preview-only, read-only edge cache. Never contacts a private node or wallet.
const HASH = /^[0-9a-f]{64}$/i;
const BASE = 'https://explorer.zkas.info/api/blocks/';
const pending = new Map();

function json(body, status = 200, cache = 'no-store') {
  return Response.json(body, { status, headers: { 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });
}

export function normalizeParentRecord(raw, requestedHash) {
  const actual = raw?.block_hash ?? raw?.blockHash ?? raw?.hash ?? raw?.header?.hash;
  const first = raw?.header?.parents?.[0]?.parentHashes;
  if (typeof actual !== 'string' || actual.toLowerCase() !== requestedHash || !Array.isArray(first) || first.length > 128 || first.some(p => typeof p !== 'string' || !HASH.test(p))) {
    throw new Error('Invalid parent record');
  }
  const parents = [...new Set(first.map(p => p.toLowerCase()))].filter(p => p !== requestedHash);
  const selected = raw?.verboseData?.selectedParentHash;
  const selectedParent = typeof selected === 'string' && parents.includes(selected.toLowerCase()) ? selected.toLowerCase() : null;
  return { hash: requestedHash, parents, selectedParent };
}

async function lookup(context, hash) {
  const cache = caches.default;
  const key = new Request(new URL(`/__cache/v2-dag-parent/${hash}`, context.request.url).toString());
  const hit = await cache.match(key);
  if (hit) return await hit.json();
  if (pending.has(hash)) return await pending.get(hash);
  const job = (async () => {
    const response = await fetch(BASE + hash, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Parent record unavailable');
    const result = normalizeParentRecord(await response.json(), hash);
    await cache.put(key, json(result, 200, 'public, max-age=604800')).catch(() => {});
    return result;
  })();
  pending.set(hash, job);
  try { return await job; } finally { pending.delete(hash); }
}

export async function onRequestGet(context) {
  const hashes = [...new Set(new URL(context.request.url).searchParams.getAll('hash').map(s => s.toLowerCase()))];
  if (!hashes.length || hashes.length > 4 || hashes.some(h => !HASH.test(h))) return json({ error: 'invalid_hashes' }, 400);
  const relationships = [], unavailable = [];
  // Two concurrent requests at most; cached verified records need no upstream request.
  for (let i = 0; i < hashes.length; i += 2) {
    await Promise.all(hashes.slice(i, i + 2).map(async hash => {
      try { relationships.push(await lookup(context, hash)); } catch { unavailable.push(hash); }
    }));
  }
  return json({ relationships, unavailable });
}
