const STORAGE_KEYS = {
  community: 'community-mining:v1',
  'community-107': 'community-mining:v1:community-107',
};

const COUNTER_KEYS = {
  community: 'community-mining:counters:v1:community',
  'community-107': 'community-mining:counters:v1:community-107',
};

// Verified from the Community Mining dashboard screenshot captured
// 2026-09-14 20:43, before the Windows Update reboot at 22:00.
const RESTORE_VERSION = 'pre-reboot-2026-09-14-2043';
const RESTORE_BASELINES = {
  community: {
    'asic-15-gll': { zkas: 34, kas: 34, kasPayoutSet: true },
    'asic-16-gll': { zkas: 26, kas: 26, kasPayoutSet: true },
    'KS7-pnw': { zkas: 5, kas: 5, kasPayoutSet: true },
    'ks0ultra1-rn2': { zkas: 0, kas: 0, kasPayoutSet: true },
    'ks0ultra2-rn2': { zkas: 0, kas: 0, kasPayoutSet: true },
    'ks0ultra3-rn2': { zkas: 0, kas: 0, kasPayoutSet: true },
  },
  'community-107': {
    'KSOULTRA-pnw': { zkas: 0, kas: 1, kasPayoutSet: false },
    'KSOPRO-pnw': { zkas: 0, kas: 0, kasPayoutSet: false },
  },
};

function json(body, status = 200, cache = 'no-store') {
  return Response.json(body, { status, headers: { 'Cache-Control': cache, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } });
}

async function authorized(request, expected) {
  if (!expected) return false;
  const supplied = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  if (!supplied) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(supplied)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = left.length ^ right.length;
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) difference |= left[i] ^ right[i];
  return difference === 0;
}

function finiteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function counterValue(value) {
  const n = finiteNonNegative(value);
  return n === null ? 0 : Math.floor(n);
}

function cleanAlias(value) {
  if (typeof value !== 'string') return null;
  const alias = value.trim();
  return /^[A-Za-z0-9._#-]{1,32}$/.test(alias) ? alias : null;
}

function payoutStatus(value, { allowLegacy = true } = {}) {
  if (value?.kasPayoutStatus === 'miner' || value?.kasPayoutStatus === 'fallback') {
    return value.kasPayoutStatus;
  }
  if (value?.kasPayoutStatus === 'unknown') return 'unknown';
  if (allowLegacy && typeof value?.kasPayoutSet === 'boolean') return value.kasPayoutSet ? 'miner' : 'fallback';
  return 'unknown';
}

function cleanMiner(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const alias = cleanAlias(value.alias);
  if (!alias) return null;
  // A legacy collector sends only kasPayoutSet. With bridge 1.0.12 that
  // Boolean is false merely because the payout metric is absent, so it is
  // not safe evidence of fallback routing for a new snapshot.
  const cleanPayoutStatus = payoutStatus(value, { allowLegacy: false });
  return {
    alias,
    status: value.status === 'online' || value.status === 'attention' ? value.status : 'offline',
    hashrateHps: finiteNonNegative(value.hashrateHps),
    uptimeSeconds: finiteNonNegative(value.uptimeSeconds),
    acceptedShares: finiteNonNegative(value.acceptedShares),
    invalidShares: finiteNonNegative(value.invalidShares),
    staleShares: finiteNonNegative(value.staleShares),
    lastShareAt: finiteNonNegative(value.lastShareAt),
    zkasBlocks: finiteNonNegative(value.zkasBlocks),
    kasBlocks: finiteNonNegative(value.kasBlocks),
    kasPayoutStatus: cleanPayoutStatus,
    kasPayoutSet: cleanPayoutStatus === 'miner' ? true : cleanPayoutStatus === 'fallback' ? false : null,
  };
}

function counterTotal(saved) {
  return counterValue(saved?.zkas?.total) + counterValue(saved?.kas?.total);
}

function resolveStoredAlias(state, incomingAlias) {
  const exact = state.miners[incomingAlias];
  if (counterTotal(exact) > 0) return incomingAlias;

  // New collectors consistently append the final three wallet characters to
  // the public worker alias. Move an older unsuffixed record to that stable
  // alias so enabling the suffix does not split or reset lifetime totals.
  const suffixed = incomingAlias.match(/^(.+)-[A-Za-z0-9]{3}$/);
  if (suffixed) {
    const baseAlias = suffixed[1];
    const base = state.miners[baseAlias];
    if (counterTotal(base) > 0) {
      state.miners[incomingAlias] = base;
      delete state.miners[baseAlias];
      return incomingAlias;
    }
  }

  // After a bridge restart, some bridge builds report only the worker's base
  // name (for example `KS7`) instead of its previously published stable alias
  // (`KS7-pnw`). Reattach that live worker to its one unambiguous historical
  // record so lifetime and pre-restart rewards do not appear to reset.
  const historicalMatches = Object.keys(state.miners).filter((alias) => (
    alias.startsWith(`${incomingAlias}-`) && counterTotal(state.miners[alias]) > 0
  ));
  return historicalMatches.length === 1 ? historicalMatches[0] : incomingAlias;
}

function accumulateCounter(previous, raw) {
  const lastRaw = counterValue(previous?.lastRaw);
  const total = counterValue(previous?.total);
  const currentRaw = counterValue(raw);
  if (!previous) return { lastRaw: currentRaw, total: currentRaw };
  const delta = currentRaw >= lastRaw ? currentRaw - lastRaw : currentRaw;
  return { lastRaw: currentRaw, total: total + delta };
}

function addBaseline(counter, amount) {
  const existing = counter || { lastRaw: 0, total: 0 };
  return {
    lastRaw: counterValue(existing.lastRaw),
    total: counterValue(existing.total) + counterValue(amount),
  };
}

function restoreVerifiedPreRebootTotals(state, gateway) {
  state.restores = state.restores && typeof state.restores === 'object' ? state.restores : {};
  if (state.restores[RESTORE_VERSION]) return;
  const baseline = RESTORE_BASELINES[gateway] || {};
  for (const [alias, blocks] of Object.entries(baseline)) {
    const previous = state.miners[alias] || {};
    state.miners[alias] = {
      ...previous,
      zkas: addBaseline(previous.zkas, blocks.zkas),
      kas: addBaseline(previous.kas, blocks.kas),
      kasPayoutSet: blocks.kasPayoutSet === true,
      updatedAt: Date.now(),
    };
  }
  state.restores[RESTORE_VERSION] = Date.now();
}

function lifetimeTotals(state) {
  return Object.values(state.miners || {}).reduce((totals, miner) => {
    totals.zkas += counterValue(miner?.zkas?.total);
    totals.kas += counterValue(miner?.kas?.total);
    return totals;
  }, { zkas: 0, kas: 0 });
}

function preserveGatewayTotals(state) {
  const derived = lifetimeTotals(state);
  const saved = state.gatewayTotals && typeof state.gatewayTotals === 'object' ? state.gatewayTotals : {};
  state.gatewayTotals = {
    zkas: Math.max(counterValue(saved.zkas), derived.zkas),
    kas: Math.max(counterValue(saved.kas), derived.kas),
  };
  return state.gatewayTotals;
}

function historicalMinerRow(alias, saved) {
  const last = saved?.lastSnapshot && typeof saved.lastSnapshot === 'object' ? saved.lastSnapshot : {};
  const savedPayoutStatus = payoutStatus(saved);
  return {
    alias,
    status: 'offline',
    historical: true,
    hashrateHps: finiteNonNegative(last.hashrateHps),
    uptimeSeconds: finiteNonNegative(last.uptimeSeconds),
    acceptedShares: finiteNonNegative(last.acceptedShares),
    invalidShares: finiteNonNegative(last.invalidShares),
    staleShares: finiteNonNegative(last.staleShares),
    lastShareAt: finiteNonNegative(last.lastShareAt),
    lastSeenAt: finiteNonNegative(saved?.lastSeenAt)
      ?? finiteNonNegative(last.lastShareAt)
      ?? finiteNonNegative(saved?.updatedAt),
    zkasBlocks: counterValue(saved?.zkas?.total),
    kasBlocks: counterValue(saved?.kas?.total),
    zkasBeforeRestart: counterValue(saved?.sessionBaseline?.zkas),
    kasBeforeRestart: counterValue(saved?.sessionBaseline?.kas),
    zkasSinceRestart: Math.max(0, counterValue(saved?.zkas?.total) - counterValue(saved?.sessionBaseline?.zkas)),
    kasSinceRestart: Math.max(0, counterValue(saved?.kas?.total) - counterValue(saved?.sessionBaseline?.kas)),
    kasPayoutStatus: savedPayoutStatus,
    kasPayoutSet: savedPayoutStatus === 'miner' ? true : savedPayoutStatus === 'fallback' ? false : null,
  };
}

async function loadCounterState(store, gateway, snapshot) {
  if (snapshot?._counterState && typeof snapshot._counterState === 'object') {
    return snapshot._counterState;
  }
  // One-time migration path from the previous two-write design.
  return (await store.get(COUNTER_KEYS[gateway], 'json')) || { schemaVersion: 1, miners: {} };
}

function applyLifetimeBlockCounters(state, gateway, miners, bridgeStartedAt) {
  if (!state.miners || typeof state.miners !== 'object' || Array.isArray(state.miners)) state.miners = {};
  restoreVerifiedPreRebootTotals(state, gateway);

  const cleanBridgeStartedAt = finiteNonNegative(bridgeStartedAt);
  const previousBridgeStartedAt = finiteNonNegative(state.bridgeStartedAt);
  const newBridgeSession = cleanBridgeStartedAt !== null
    && (previousBridgeStartedAt === null || cleanBridgeStartedAt !== previousBridgeStartedAt);

  if (newBridgeSession) {
    for (const saved of Object.values(state.miners)) {
      saved.sessionBaseline = {
        zkas: counterValue(saved?.zkas?.total),
        kas: counterValue(saved?.kas?.total),
      };
    }
    state.bridgeStartedAt = cleanBridgeStartedAt;
  }

  const published = miners.map((miner) => {
    const resolvedAlias = resolveStoredAlias(state, miner.alias);
    const publishedMiner = resolvedAlias === miner.alias ? miner : { ...miner, alias: resolvedAlias };
    const previous = state.miners[resolvedAlias] || null;
    const zkas = accumulateCounter(previous?.zkas, miner.zkasBlocks);
    const kas = accumulateCounter(previous?.kas, miner.kasBlocks);
    const now = Date.now();
    const priorSnapshot = previous?.lastSnapshot && typeof previous.lastSnapshot === 'object'
      ? previous.lastSnapshot
      : {};
    const shouldCapture = miner.status !== 'offline' || !previous?.lastSnapshot;
    const lastSnapshot = shouldCapture ? {
      hashrateHps: miner.hashrateHps ?? finiteNonNegative(priorSnapshot.hashrateHps),
      uptimeSeconds: miner.uptimeSeconds ?? finiteNonNegative(priorSnapshot.uptimeSeconds),
      acceptedShares: miner.acceptedShares ?? finiteNonNegative(priorSnapshot.acceptedShares),
      invalidShares: miner.invalidShares ?? finiteNonNegative(priorSnapshot.invalidShares),
      staleShares: miner.staleShares ?? finiteNonNegative(priorSnapshot.staleShares),
      lastShareAt: miner.lastShareAt ?? finiteNonNegative(priorSnapshot.lastShareAt),
    } : priorSnapshot;
    const lastSeenAt = miner.status !== 'offline'
      ? now
      : finiteNonNegative(previous?.lastSeenAt)
        ?? finiteNonNegative(miner.lastShareAt)
        ?? finiteNonNegative(previous?.updatedAt)
        ?? now;

    const sessionBaseline = previous?.sessionBaseline && typeof previous.sessionBaseline === 'object'
      ? previous.sessionBaseline
      : { zkas: counterValue(previous?.zkas?.total), kas: counterValue(previous?.kas?.total) };

    state.miners[resolvedAlias] = {
      ...previous,
      zkas,
      kas,
      sessionBaseline,
      kasPayoutStatus: miner.kasPayoutStatus,
      kasPayoutSet: miner.kasPayoutSet,
      lastSnapshot,
      lastSeenAt,
      updatedAt: now,
    };

    if (miner.status === 'offline') return historicalMinerRow(resolvedAlias, state.miners[resolvedAlias]);
    return {
      ...publishedMiner,
      historical: false,
      lastSeenAt,
      zkasBlocks: zkas.total,
      kasBlocks: kas.total,
      zkasBeforeRestart: counterValue(sessionBaseline.zkas),
      kasBeforeRestart: counterValue(sessionBaseline.kas),
      zkasSinceRestart: Math.max(0, zkas.total - counterValue(sessionBaseline.zkas)),
      kasSinceRestart: Math.max(0, kas.total - counterValue(sessionBaseline.kas)),
    };
  });

  const currentAliases = new Set(published.map((miner) => miner.alias));
  for (const [alias, saved] of Object.entries(state.miners)) {
    if (!currentAliases.has(alias)) {
      published.push(historicalMinerRow(alias, saved));
    }
  }

  state.schemaVersion = 2;
  state.gateway = gateway;
  state.updatedAt = Date.now();
  const totals = preserveGatewayTotals(state);
  return {
    state,
    miners: published,
    bridgeStartedAt: finiteNonNegative(state.bridgeStartedAt),
    lifetimeZkasBlocks: totals.zkas,
    lifetimeKasBlocks: totals.kas,
  };
}

function publicSnapshot(snapshot, gateway) {
  if (!snapshot) return { schemaVersion: 1, gateway, updatedAt: null, gatewayOnline: false, miners: [], lifetimeZkasBlocks: 0, lifetimeKasBlocks: 0 };
  const { _counterState, ...safe } = snapshot;
  return { ...safe, gateway };
}

// The isolated v2 branch has its own empty KV. Read the public production
// snapshot only on the named preview hostname; never forward writes, auth
// headers, cookies or arbitrary URLs, and leave the main site's storage intact.
async function readPreviewTelemetry(gateway) {
  if (!Object.hasOwn(STORAGE_KEYS, gateway)) return json({ error: 'invalid_gateway' }, 400);
  const upstream = new URL('https://zkas-stream.pages.dev/api/community-mining');
  upstream.searchParams.set('gateway', gateway);
  try {
    const response = await fetch(upstream.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return json({ error: 'production_telemetry_unavailable', reason: 'upstream_http', upstreamStatus: response.status }, 502);
    const snapshot = await response.json();
    if (snapshot?.gateway !== gateway || !Array.isArray(snapshot.miners) ||
        typeof snapshot.gatewayOnline !== 'boolean' ||
        !(snapshot.updatedAt === null || Number.isFinite(snapshot.updatedAt))) {
      return json({ error: 'production_telemetry_unavailable', reason: 'invalid_snapshot' }, 502);
    }
    return json(publicSnapshot(snapshot, gateway), 200, 'public, max-age=5');
  } catch {
    return json({ error: 'production_telemetry_unavailable', reason: 'upstream_fetch_failed' }, 502);
  }
}

export async function onRequest(context) {
  const requestUrl = new URL(context.request.url);
  if (requestUrl.hostname === 'v2-preview.zkas-stream.pages.dev' && context.request.method === 'GET') {
    return readPreviewTelemetry(requestUrl.searchParams.get('gateway') || 'community');
  }
  const store = context.env.COMMUNITY_MINING || context.env.OTC_TRADES;
  if (!store) return json({ error: 'storage_not_configured' }, 503);

  const url = new URL(context.request.url);
  const gateway = url.searchParams.get('gateway') || 'community';
  const storageKey = STORAGE_KEYS[gateway];
  if (!storageKey) return json({ error: 'invalid_gateway' }, 400);

  if (context.request.method === 'GET') {
    const snapshot = await store.get(storageKey, 'json');
    return json(publicSnapshot(snapshot, gateway), 200, 'public, max-age=5');
  }

  if (context.request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!(await authorized(context.request, context.env.MINING_INGEST_SECRET))) return json({ error: 'unauthorized' }, 401);

  const contentLength = Number(context.request.headers.get('Content-Length') || 0);
  if (contentLength > 100_000) return json({ error: 'payload_too_large' }, 413);

  let body;
  try { body = await context.request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!Array.isArray(body?.miners) || body.miners.length > 500) return json({ error: 'invalid_miners' }, 400);
  const cleanMiners = body.miners.map(cleanMiner).filter(Boolean);
  if (cleanMiners.length !== body.miners.length) return json({ error: 'invalid_miner_row' }, 400);

  try {
    const previousSnapshot = await store.get(storageKey, 'json');
    const counterState = await loadCounterState(store, gateway, previousSnapshot);
    const counted = applyLifetimeBlockCounters(counterState, gateway, cleanMiners, body.bridgeStartedAt);
    const snapshot = {
      schemaVersion: 4,
      gateway,
      updatedAt: Date.now(),
      gatewayOnline: body.gatewayOnline !== false,
      bridgeStartedAt: counted.bridgeStartedAt,
      zkasRpcConnected: typeof body.zkasRpcConnected === 'boolean' ? body.zkasRpcConnected : null,
      kaspaRpcConnected: typeof body.kaspaRpcConnected === 'boolean' ? body.kaspaRpcConnected : null,
      miners: counted.miners,
      lifetimeZkasBlocks: counted.lifetimeZkasBlocks,
      lifetimeKasBlocks: counted.lifetimeKasBlocks,
      _counterState: counted.state,
    };

    // One KV write per telemetry update. Counter state and permanent gateway
    // lifetime totals are stored privately inside the snapshot and stripped
    // from all public GET responses except the published lifetime totals.
    await store.put(storageKey, JSON.stringify(snapshot));
    return json({ ok: true, gateway, miners: counted.miners.length, updatedAt: snapshot.updatedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return json({ error: 'ingest_failed', message }, 500);
  }
}
