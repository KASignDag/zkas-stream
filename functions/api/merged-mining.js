const UPSTREAM_URL = 'https://explorer.zkas.info/api/info/merged-mining';

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function onRequest({ request }) {
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET' },
    });
  }
  try {
    const response = await fetch(UPSTREAM_URL, {
      headers: { Accept: 'application/json' },
      cf: { cacheTtl: 20, cacheEverything: true },
    });

    if (!response.ok) {
      return Response.json(
        { error: 'Merged-mining source unavailable', status: response.status },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const raw = await response.json();
    const nodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
    const attributionUpdatedAt = numberOrNull(raw?.attributionUpdatedAt)
      ?? numberOrNull(raw?.attribution?.attributionUpdatedAt)
      ?? numberOrNull(raw?.attribution);

    const summary = {
      scannedAt: numberOrNull(raw?.scannedAt ?? raw?.scanned_at),
      peers: numberOrNull(raw?.peers) ?? nodes.length,
      checked: numberOrNull(raw?.checked),
      merged: numberOrNull(raw?.merged ?? raw?.foundCount ?? raw?.mergedCount ?? raw?.peersFound),
      attributionMatched: numberOrNull(raw?.attributionMatched),
      attributionUpdatedAt,
      ports: Array.isArray(raw?.ports) ? raw.ports : [],
      nodes: nodes.map((node, index) => ({
        id: node?.id ?? `peer-${index + 1}`,
        country: node?.country ?? null,
        countryName: node?.countryName ?? null,
        net: node?.net ?? null,
        zkasPort: node?.zkasPort ?? null,
        userAgent: node?.userAgent ?? null,
        blocksRelayed: node?.blocksRelayed ?? null,
        checked: node?.checked ?? null,
        reachable: node?.reachable ?? null,
        kaspa: node?.kaspa ?? null,
        kaspaAddress: node?.kaspaAddress ?? null,
        mergeMined: node?.mergeMined ?? null,
      })),
    };

    return Response.json(summary, {
      headers: {
        'Cache-Control': 'public, max-age=20, stale-while-revalidate=40',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return Response.json(
      { error: 'Merged-mining source request failed' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

