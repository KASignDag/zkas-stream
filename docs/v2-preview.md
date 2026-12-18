# ZKAS.stream v2.0 — isolated preview

This branch is a review build, not a production release. Do not merge to main or modify Cloudflare production settings until the site owner approves the preview.

## What's new
- The default Intelligence homepage shows the original Intelligence dashboard and summary metrics; the interactive three-dimensional DAG lives only on the standalone Live 3D tab. Legacy `#intelligence` links still open the homepage. Explorer (`#explorer`), Exchange (`#exchanges`) and Live 3D (`#live-3d`) are standalone navigation tabs; the other network pages remain grouped.
- Existing page implementations, public tools, translations, referrals, APIs and suspended OTC restoration code are retained. The preview reads the visitor count without incrementing it.
- Genuine block IDs are reused from the existing public recent-block snapshot. Direct parent edges are shown only when verified by the block detail response; graph coordinates are illustrative and do not represent exact consensus ordering. The window grows up to 500 observed blocks over time. A missing response is not a fabricated graph.
- Snapshot playback starts from genuine observed blocks, then introduces newly observed blocks individually in chronological order through a bounded queue. Canvas motion interpolates positions and fades entry/exit and verified edges, without increasing dashboard poll frequency or simulating blocks. Reduced-motion preferences and pause are respected.
- Parent verification uses a bounded batch of up to four IDs at roughly 2.2-second intervals while a visualizer is open, at most two upstream calls per edge request, immutable successful record caching, and retry delay. The renderer is client-side; no mining node changes are required.
- Desktop and mobile layout, bounded timeline rotation, camera drag/keyboard controls, fixed-fit framing without graph zoom, pause/resume, fullscreen, color palettes, timeline/orbit, and public block inspection.
- New labels are added to all 24 existing language dictionaries. The preview is marked noindex.

## Verification
```sh
npm ci
node scripts/test-v2-dag.mjs
node scripts/test-dag-framing.mjs
npm run build
npm run dev
```
Local Vite development directly verifies a limited set of blocks against the public explorer. The built version uses the Pages function `/api/dag-relationships`; use the isolated branch's Pages preview to test the same-origin function and existing server-side integrations. The named v2 preview displays the existing production Community Mining dashboard inside a preview-only frame, with links back to the preview and to the live dashboard in a new tab. This preserves live read-only telemetry and avoids sharing production bindings. Other preview environments without production bindings may show unavailable metrics. Do not copy secrets or connect write-capable integrations for testing.

## Pre-launch gate (2026-12-18)

- Production snapshot: `ee72bac5e45ed0cf457a78903feeddc1a0e79f23`.
  The `backup-2026-12-18-pre-v2-production` branch pins this exact source revision; the previous source ZIPs remain intact.
- Synchronize the production market validation, converter and translation changes with the preview; preserve the preview navigation and all 24 dictionaries. Active exchange aggregates allow only validated NonKYC and XT markets, with positive base and quote volumes; suspended OTC and NeoxEX cannot enter totals.
- Run `node scripts/test-dag-flow.mjs`, `node scripts/test-market-summary.mjs`, the DAG test above and the production build. Verify preview deployment and community telemetry read-only.
- The production visitor count increments only on the official domain; other hosts read without recording visits.

## Release procedure (requires explicit owner approval)

1. Recheck the current production head and pin a fresh backup if it has moved; integrate any intervening production fixes and repeat tests.
2. Prepare a release candidate from the reviewed preview: remove preview-only title/badges and the preview-only noindex meta tag from the production artifact. Keep the preview itself noindex. Verify the actual production community-mining route does not use a preview iframe.
3. Build and validate the release candidate; promote through the existing deployment workflow without changing Cloudflare settings, mining services, secrets or zkas.io.
4. Verify production routes, asset delivery, telemetry, active market totals, languages, public tools, visitor counter and indexing metadata. Do not submit real transactions, payouts, or publishing jobs as tests.
5. If rollback is needed, restore the pinned production source tree through a new commit preserving Git history; verify the existing deployment and production telemetry. Source backups do not include live secrets, KV records or mining history.

### Live 3D soundtrack preview

The soundtrack player is mounted exclusively at the bottom of the Live 3D visualization. Navigation to Live 3D synchronously mounts the audio element and requests playback within the visitor’s actual click/tap, including iOS Safari. Direct links attempt playback automatically on entry and repeats the five supplied tracks in order, with short volume fades, pause, next, mute and volume controls. If a browser blocks autoplay, the player retries after the first trusted page interaction (including touch-end on the graph) or a manual Play music press. Volume and mute preferences are local; manual pause is respected until the visitor resumes or re-enters the route. Leaving the route stops and unloads audio. Music is bundled in the preview deployment as the supplied M4A files. Playlist order: Shadows of Freedom, Privacy Held in Our Hands, Keep the Key, Privacy Is Our Right, Fjord of Decentralization. Confirm public-use licensing before production promotion.
