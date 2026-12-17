const EXCHANGES = {
  xt: { name: 'XT.COM', website: 'https://www.xt.com', tradeUrl: 'https://www.xt.com/en/trade/zkas_usdt', pairs: ['ZKAS_USDT'] },
  nonkyc: {
    name: 'NonKYC',
    website: 'https://nonkyc.io',
    tradeUrl: 'https://nonkyc.io/market/ZKAS_USDT',
    pairs: ['ZKAS_USDT'],
  },
};

const intervals = new Set(['1m', '5m', '15m', '1h', '4h', '1d']);
const intervalSeconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': status === 200
        ? 'public, max-age=5, s-maxage=10, stale-while-revalidate=30'
        : 'public, max-age=5',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6500),
    cf: { cacheEverything: true, cacheTtl: 10 },
  });
  if (!response.ok) throw new Error(`Upstream returned HTTP ${response.status}`);
  return response.json();
}

function numeric(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function exchangeInfo(exchangeId) {
  const exchange = EXCHANGES[exchangeId];
  return { id: exchangeId, name: exchange.name, website: exchange.website, tradeUrl: exchange.tradeUrl };
}

function tradesToCandles(trades, interval) {
  const seconds = intervalSeconds[interval];
  const buckets = new Map();
  for (const trade of trades) {
    const time = Math.floor(trade.timestampMs / 1000 / seconds) * seconds;
    const current = buckets.get(time);
    if (!current) {
      buckets.set(time, { time, open: trade.price, high: trade.price, low: trade.price, close: trade.price, volume: trade.quantity });
    } else {
      current.high = Math.max(current.high, trade.price);
      current.low = Math.min(current.low, trade.price);
      current.close = trade.price;
      current.volume += trade.quantity;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time).slice(-500);
}

async function nonkycMarket(pair, interval) {
  const encodedPair = encodeURIComponent(pair);
  const [ticker, orderbook, tradesPayload] = await Promise.all([
    readJson(`https://api.nonkyc.io/api/v2/market/getbysymbol/${encodedPair}`),
    readJson(`https://api.nonkyc.io/api/v2/market/getorderbookbysymbol/${encodedPair}`).catch(() => null),
    readJson(`https://nonkyc.io/api/v2/market/tradehistory?symbol=${encodedPair}&limit=500`).catch(() => null),
  ]);
  const lastPrice = numeric(ticker?.lastPriceNumber ?? ticker?.lastPrice);
  const tickerSymbol = typeof ticker?.symbol === 'string' ? ticker.symbol.replace('/', '_').toUpperCase() : '';
  if (tickerSymbol !== pair || ticker?.isActive !== true || ticker?.isPaused !== false || lastPrice <= 0) {
    throw new Error('NonKYC active market price not verified');
  }
  const tradesAvailable = Array.isArray(tradesPayload);
  const trades = (tradesAvailable ? tradesPayload : [])
    .map((trade, index) => {
      const timestampMs = numeric(trade.createdAt);
      const quantity = numeric(trade.quantity);
      const price = numeric(trade.price);
      return {
        trade_id: `NONKYC-${timestampMs || index}-${index}`,
        side: trade.triggeredby === 'sell' ? 'sell' : 'buy',
        quantity,
        price,
        total: numeric(trade.total, price * quantity),
        timestampMs,
        executed_at: timestampMs > 0 ? new Date(timestampMs).toISOString() : '',
      };
    })
    .filter((trade) => trade.timestampMs > 0 && trade.price > 0 && trade.quantity > 0);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;

  return {
    ticker: {
      lastPrice,
      changePercent: numeric(ticker?.changePercentNumber ?? ticker?.changePercent),
      high24h: numeric(ticker?.highPriceNumber ?? ticker?.highPrice),
      low24h: numeric(ticker?.lowPriceNumber ?? ticker?.lowPrice),
      volume24h: numeric(ticker?.volumeNumber ?? ticker?.volume),
      quoteVolume24h: numeric(ticker?.volumeSecondaryNumber ?? ticker?.volumeSecondary),
      trades24h: tradesAvailable ? trades.filter((trade) => trade.timestampMs >= cutoff).length : null,
      bestBid: numeric(ticker?.bestBidNumber ?? ticker?.bestBid),
      bestAsk: numeric(ticker?.bestAskNumber ?? ticker?.bestAsk),
    },
    orderbook: {
      bids: (Array.isArray(orderbook?.bids) ? orderbook.bids : []).map((level) => ({ price: numeric(level.numberprice ?? level.price), quantity: numeric(level.quantity), orders: 1 })),
      asks: (Array.isArray(orderbook?.asks) ? orderbook.asks : []).map((level) => ({ price: numeric(level.numberprice ?? level.price), quantity: numeric(level.quantity), orders: 1 })),
    },
    candles: tradesToCandles([...trades].sort((a, b) => a.timestampMs - b.timestampMs), interval),
    trades: trades.map(({ timestampMs, ...trade }) => trade),
    chartSource: tradesAvailable ? 'Candles calculated from NonKYC completed trades' : 'NonKYC trade history temporarily unavailable',
  };
}

async function xtMarket(pair, interval) {
  const symbol = pair.toLowerCase();
  const get = async (path, extra = '') => {
    const response = await fetch('https://sapi.xt.com/v4/public/' + path + '?symbol=' + encodeURIComponent(symbol) + extra, {headers:{Accept:'application/json'}, signal:AbortSignal.timeout(6500)});
    if (!response.ok) throw new Error('XT HTTP ' + response.status);
    const payload = await response.json();
    if (payload.rc !== 0 || payload.result == null) throw new Error('XT invalid response');
    return payload.result;
  };
  const [info, rows, depth, klines] = await Promise.all([
    get('symbol').catch(() => null), get('ticker/24h'), get('depth','&limit=50').catch(() => null), get('kline','&interval='+interval+'&limit=200').catch(() => null)
  ]);
  const market = info?.symbols?.find(x=>x.symbol?.toLowerCase()===symbol);
  const t = Array.isArray(rows) && rows.find(x=>x.s?.toLowerCase()===symbol);
  const pos = x => x != null && x !== '' && Number.isFinite(Number(x)) && Number(x)>0;
  if ((market && (market.state !== 'ONLINE' || market.tradingEnabled !== true)) || !t ||
      ![t.c,t.o,t.h,t.l,t.q,t.v,t.t].every(pos) || Number(t.t)>Date.now()+300000 || Date.now()-Number(t.t)>86400000)
    throw new Error('XT active market data not verified');
  const levels = rows => {
    if (!Array.isArray(rows)) return [];
    return rows.filter(x=>Array.isArray(x)&&pos(x[0])&&pos(x[1])).map(x=>({price:Number(x[0]),quantity:Number(x[1]),orders:1}));
  };
  const bids=levels(depth?.bids).sort((a,b)=>b.price-a.price);
  const asks=levels(depth?.asks).sort((a,b)=>a.price-b.price);
  const candles=(Array.isArray(klines) ? klines : []).filter(x=>[x.t,x.o,x.h,x.l,x.c].every(pos)&&x.q!=null&&Number.isFinite(Number(x.q))&&Number(x.q)>=0)
    .map(x=>({time:Math.floor(Number(x.t)/1000),open:Number(x.o),high:Number(x.h),low:Number(x.l),close:Number(x.c),volume:Number(x.q)})).sort((a,b)=>a.time-b.time);
  return {ticker:{sourceTimestamp:Number(t.t),lastPrice:Number(t.c),changePercent:(Number(t.c)/Number(t.o)-1)*100,high24h:Number(t.h),low24h:Number(t.l),volume24h:Number(t.q),quoteVolume24h:Number(t.v),trades24h:null,bestBid:bids[0]?.price??null,bestAsk:asks[0]?.price??null},orderbook:{bids,asks},candles,trades:[],chartSource:'XT public spot candles'};
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const exchangeId = (url.searchParams.get('exchange') || 'nonkyc').toLowerCase();
  const pair = (url.searchParams.get('pair') || 'ZKAS_USDT').toUpperCase();
  const interval = url.searchParams.get('interval') || '15m';
  const exchange = EXCHANGES[exchangeId];

  if (!exchange) return json({ error: 'unsupported_exchange' }, 400);
  if (!exchange.pairs.includes(pair)) return json({ error: 'unsupported_pair' }, 400);
  if (!intervals.has(interval)) return json({ error: 'unsupported_interval' }, 400);

  try {
    const market = await (exchangeId === 'xt' ? xtMarket(pair, interval) : nonkycMarket(pair, interval));
    return json({ exchange: exchangeInfo(exchangeId), pair, interval, ...market, updatedAt: Date.now() });
  } catch (error) {
    return json({
      error: 'exchange_market_unavailable',
      message: error instanceof Error ? error.message : 'Unable to load exchange market data',
    }, 502);
  }
}
