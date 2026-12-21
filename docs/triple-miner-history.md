# Triple Community Bridge miner history (5561)

The website reads history from the existing trusted MINER_STATS service, not browser storage or the public registration endpoint. The frozen bridge stays unchanged. The existing live summary schema remains v1; history is an optional extension. Until the collector publishes it, the page explicitly reports that historical telemetry is unavailable.

## Collector contract

For every live `miners[]` entry, add a persistent opaque `minerId` matching `rig-[a-f0-9]{24,64}`. Derive it privately using a durable keyed digest of an unambiguous miner identity, not a connection ID or display alias. Never publish wallet addresses, IP addresses, payout IDs, credentials, or digest keys. Avoid merging ambiguous anonymous rigs; preserve separate records if identity is uncertain.

Add `minerHistory` to the same trusted summary:
- `schemaVersion: 1`, `updatedAt`: integer UTC epoch milliseconds, within 45 seconds of the live snapshot; `truncated`: true if the published view omits older records.
- `records`: at most 500 records (store all permanently on the collector; publish all active records and the latest offline records), unique minerId. Include every currently connected identity.
- Each record: `minerId`, `name` (existing allowlist KS7, KS0 Pro, Rig plus 12 lowercase hex characters), `firstSeenAt` (null if unknown), `lastSeenAt` (verified positive epoch ms), `uptimeSeconds` (nullable total observed session duration), `sessions` (nullable), `recordedBlocks: {zkas,kas,block}` (nullable nonnegative integers), `lifetimeVerified: {zkas,kas,block}` (true only for independently verified complete lifetime count). Zero requires affirmative evidence; null means unverified. Counts are accepted blocks, not rewards settled. History is rejected independently if malformed; live stats continue.

## Windows collector implementation / recovery

1. Read-only audit existing collector snapshots/cache/database, bridge logs, accepted-block records, and session/connection identity. Verify exact association; never assign global/unattributed accepts to individual miners or infer zero from missing records. Restore only recorded evidence. No bridge rebuild, restart, templates, miner setting changes or counter resets.
2. Persist histories and identity mapping in durable, backed-up local storage (SQLite transaction or atomic checkpoint). Keep separate sessions, deduplicate accepted-block events by chain + exact block ID when available; otherwise use verified session IDs with monotonic counter deltas, never repeatedly add snapshot totals. Handle reconnects, collector restarts, repeated snapshots, gaps, and counter resets without double count. Preserve unknowns. Historical uptime and session totals must reflect actual evidence.
3. Extend the existing collector's trusted summary publication with the contract above. Test with isolated copies and deploy only collector/telemetry changes. Do not restart the mining bridge or blockchain services. Maintain all 31 slots, registration and payout isolation. Verify a disconnected miner appears in history and a reconnect moves them back into Live Miners without losing records. Check totals against logs and note historical gaps.
4. Never label incomplete history as lifetime. Keep existing global live acceptance totals and unattributed KAS gap unchanged. Do not publish raw logs or private identifiers.
