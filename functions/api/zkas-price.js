const SOURCES = [
  {
    name: 'NonKYC ZKAS/USDT',
    url: 'https://api.nonkyc.io/api/v2/market/getbysymbol/ZKAS_USDT',
    read(payload) {
      const symbol = typeof payload?.symbol === 'string' ? payload.symbol.replace('/', '_').toUpperCase() : '';
      if (symbol !== 'ZKAS_USDT' || payload?.isActive !== true || payload?.isPaused !== false) return NaN;
      return Number(payload?.lastPriceNumber ?? payload?.lastPrice);
    },
  },
];

function json(body, status = 200, cacheControl) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': cacheControl ?? (status === 200
        ? 'public, max-age=20, s-maxage=30, stale-while-revalidate=120'
        : 'public, max-age=10'),
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function fetchQuote(source) {
  const response = await fetch(source.url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6500),
    cf: { cacheEverything: true, cacheTtl: 30 },
  });
  if (!response.ok) throw new Error(`${source.name}: HTTP ${response.status}`);
  const priceUsdt = source.read(await response.json());
  if (!Number.isFinite(priceUsdt) || priceUsdt <= 0) throw new Error(`${source.name}: invalid quote`);
  // Keep priceUsd for other page sections that still consume this API.
  return { priceUsdt, priceUsd: priceUsdt, source: source.name, updatedAt: Date.now() };
}

export async function onRequestGet(context) {
  const cache = caches.default;
  const cacheUrl = new URL('/__cache/zkas-usd-last-good-nonkyc-v1', context.request.url);
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

  try {
    const quote = await Promise.any(SOURCES.map(fetchQuote));
    context.waitUntil(cache.put(cacheKey, json(quote, 200, 'public, max-age=604800')));
    return json(quote);
  } catch {
    // Try the last known good edge snapshot if the active exchange feed is unavailable.
  }

  try {
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      const quote = await cachedResponse.json();
      if (quote.source === SOURCES[0].name && Number.isFinite(quote.priceUsdt) && quote.priceUsdt > 0) return json({ ...quote, stale: true });
    }
  } catch {
    // Return the normal temporary error below when the edge cache is unavailable.
  }

  return json({ error: 'zkas_quote_unavailable' }, 502);
}
