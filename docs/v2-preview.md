# ZKAS.stream v2.0 — isolated preview

This branch is a review build, not a production release. Do not merge to main or modify Cloudflare production settings until the site owner approves the preview.

## What's new
- The default Intelligence homepage shows the original Intelligence dashboard and summary metrics; the interactive three-dimensional DAG lives only on the standalone Live 3D tab. Legacy `#intelligence` links still open the homepage. Explorer (`#explorer`), Exchange (`#exchanges`) and Live 3D (`#live-3d`) are standalone navigation tabs; the other network pages remain grouped.
- Existing page implementations, public tools, translations, referrals, APIs and suspended OTC restoration code are retained. The preview reads the visitor count without incrementing it.
- Genuine block IDs are reused from the existing public recent-block snapshot. Direct parent edges are shown only when verified by the block detail response; graph coordinates are illustrative and do not represent exact consensus ordering. The window grows up to 500 observed blocks over time. A missing response is not a fabricated graph.
- Snapshot playback starts from genuine observed blocks, then introduces newly observed blocks individually in chronological order through a bounded queue. Canvas motion interpolates positions and fades entry/exit and verified edges, without increasing dashboard poll frequency or simulating blocks. Reduced-motion preferences and pause are respected.
- Parent verification uses a bounded batch of up to four IDs at roughly 2.2-second intervals while a visualizer is open, at most two upstream calls per edge request, immutable successful record caching, and retry delay. The renderer is client-side; no mining node changes are required.
- Desktop and mobile layout, camera drag/keyboard controls, zoom, pause/resume, fullscreen, color palettes, timeline/orbit, and public block inspection.
- New labels are added to all 24 existing language dictionaries. The preview is marked noindex.

## Verification
```sh
npm ci
node scripts/test-v2-dag.mjs
npm run build
npm run dev
```
Local Vite development directly verifies a limited set of blocks against the public explorer. The built version uses the Pages function `/api/dag-relationships`; use the isolated branch's Pages preview to test the same-origin function and existing server-side integrations. The named v2 preview displays the existing production Community Mining dashboard inside a preview-only frame, with links back to the preview and to the live dashboard in a new tab. This preserves live read-only telemetry and avoids sharing production bindings. Other preview environments without production bindings may show unavailable metrics. Do not copy secrets or connect write-capable integrations for testing.
