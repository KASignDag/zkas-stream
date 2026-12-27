import { useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, BookOpen, ExternalLink, RefreshCw, TriangleAlert } from 'lucide-react';
import { fetchKasUsd } from '../otc';
import { activeExchangeIds as exchangeIds, impliedMarketCap, summarizeMarkets, type ExchangeId } from './market-summary';

type Interval = '5m' | '15m' | '1h' | '4h' | '1d';
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Level = { price: number; quantity: number; orders: number };
type Trade = { trade_id: string; side: 'buy' | 'sell'; quantity: number; price: number; total: number; executed_at: string };
type MarketFeed = {
  exchange: { id: ExchangeId; name: string; website: string; tradeUrl: string };
  pair: string;
  interval: Interval;
  ticker: {
    sourceTimestamp?: number;
    lastPrice: number;
    changePercent: number;
    high24h: number;
    low24h: number;
    volume24h: number;
    quoteVolume24h: number;
    trades24h: number | null;
    bestBid: number | null;
    bestAsk: number | null;
  } | null;
  orderbook: { bids: Level[]; asks: Level[] };
  candles: Candle[];
  trades: Trade[];
  chartSource: string;
  updatedAt: number;
};

// Enable additional markets only after independent confirmation of active trading.
const exchangeNames: Record<ExchangeId, string> = { nonkyc: 'NonKYC', xt: 'XT.COM' };
const fallbackTradeUrls: Record<ExchangeId, string> = {
  nonkyc: 'https://nonkyc.io/market/ZKAS_USDT',
  xt: 'https://www.xt.com/en/trade/zkas_usdt',
};
const intervals: Interval[] = ['5m', '15m', '1h', '4h', '1d'];
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

// Display policy: polling every 10 s cannot guarantee an exchange’s upstream timestamp is fresh.
function isDelayed(feed: MarketFeed | undefined | null, now = Date.now()) {
  if (!feed) return false;
  return !Number.isFinite(feed.updatedAt) || now - feed.updatedAt > 30_000 || (feed.ticker?.sourceTimestamp != null && now - feed.ticker.sourceTimestamp > 300_000);
}
function feedStatus(feed: MarketFeed | undefined | null) {
  return !feed ? 'Unavailable' : isDelayed(feed) ? 'Delayed' : feed.ticker?.sourceTimestamp == null ? 'Received · source time unknown' : 'Fresh';
}

function usd(value: number | null | undefined, digits = 6) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function amount(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return number.format(value);
}

function kas(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const digits = value < .001 ? 8 : value < 1 ? 6 : 4;
  return `${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })} KAS`;
}

function PriceChart({ candles, lastPrice }: { candles: Candle[]; lastPrice: number | null }) {
  const chart = useMemo(() => {
    const rows = candles.filter((c) => [c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite));
    if (!rows.length) return null;
    const width = 1000;
    const height = 410;
    const left = 18;
    const right = 92;
    const top = 22;
    const priceBottom = 292;
    const volumeTop = 320;
    const volumeBottom = 382;
    const lows = rows.map((c) => c.low);
    const highs = rows.map((c) => c.high);
    const rawMin = Math.min(...lows);
    const rawMax = Math.max(...highs);
    const rawSpan = rawMax - rawMin || Math.max(rawMax * .08, .000001);
    const min = Math.max(0, rawMin - rawSpan * .08);
    const max = rawMax + rawSpan * .08;
    const span = max - min || 1;
    const innerWidth = width - left - right;
    const step = innerWidth / Math.max(rows.length, 1);
    const candleWidth = Math.max(3, Math.min(18, step * .58));
    const maxVolume = Math.max(...rows.map((c) => c.volume), 1);
    const x = (index: number) => left + step * index + step / 2;
    const y = (price: number) => top + (1 - (price - min) / span) * (priceBottom - top);
    const volumeY = (volume: number) => volumeBottom - (volume / maxVolume) * (volumeBottom - volumeTop);
    return { rows, width, height, left, right, volumeTop, volumeBottom, min, max, x, y, volumeY, candleWidth };
  }, [candles]);

  if (!chart) return <div className="exchange-chart-empty">Waiting for completed exchange trades…</div>;
  const labelIndexes = Array.from(new Set([0, Math.floor((chart.rows.length - 1) / 2), chart.rows.length - 1]));
  const priceTicks = [0, .25, .5, .75, 1].map((ratio) => chart.max - (chart.max - chart.min) * ratio);
  const currentY = lastPrice !== null && lastPrice >= chart.min && lastPrice <= chart.max ? chart.y(lastPrice) : null;

  return (
    <div className="exchange-chart-wrap">
      <svg className="exchange-chart" viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" aria-label="Live ZKAS USDT candlestick chart">
        {priceTicks.map((price) => {
          const y = chart.y(price);
          return <g key={price}><line x1={chart.left} x2={chart.width - chart.right} y1={y} y2={y} className="exchange-grid" /><text x={chart.width - chart.right + 10} y={y + 4} className="exchange-axis">{price.toFixed(price >= .1 ? 4 : 6)}</text></g>;
        })}
        <line x1={chart.left} x2={chart.width - chart.right} y1={chart.volumeTop - 12} y2={chart.volumeTop - 12} className="exchange-grid" />
        {chart.rows.map((candle, index) => {
          const x = chart.x(index);
          const openY = chart.y(candle.open);
          const closeY = chart.y(candle.close);
          const highY = chart.y(candle.high);
          const lowY = chart.y(candle.low);
          const up = candle.close >= candle.open;
          const bodyTop = Math.min(openY, closeY);
          const bodyHeight = Math.max(2.5, Math.abs(closeY - openY));
          return <g key={`${candle.time}-${index}`} className={up ? 'candle-up' : 'candle-down'}>
            <line x1={x} x2={x} y1={highY} y2={lowY} className="candle-wick" />
            <rect x={x - chart.candleWidth / 2} y={bodyTop} width={chart.candleWidth} height={bodyHeight} rx="1.5" className="candle-body" />
            <rect x={x - chart.candleWidth / 2} y={chart.volumeY(candle.volume)} width={chart.candleWidth} height={chart.volumeBottom - chart.volumeY(candle.volume)} rx="1" className="candle-volume" />
          </g>;
        })}
        {currentY !== null && <g><line x1={chart.left} x2={chart.width - chart.right} y1={currentY} y2={currentY} className="exchange-current-line" /><rect x={chart.width - chart.right + 3} y={currentY - 12} width={86} height={24} rx="5" className="exchange-current-tag" /><text x={chart.width - chart.right + 46} y={currentY + 4} textAnchor="middle" className="exchange-current-text">{lastPrice?.toFixed(6)}</text></g>}
        {labelIndexes.map((index) => <text key={index} x={chart.x(index)} y={407} textAnchor={index === 0 ? 'start' : index === chart.rows.length - 1 ? 'end' : 'middle'} className="exchange-axis">{new Date(chart.rows[index].time * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</text>)}
      </svg>
    </div>
  );
}

function MarketMetric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: 'bid' | 'ask' }) {
  return <div className={`exchange-metric ${tone ?? ''}`}><span>{label}</span><b>{value}</b><small>{detail}</small></div>;
}

function OrderBook({ feed }: { feed: MarketFeed | null }) {
  const asks = [...(feed?.orderbook.asks ?? [])]
    .filter((level) => level.price > 0 && level.quantity > 0)
    .sort((a, b) => a.price - b.price)
    .slice(0, 10)
    .reverse();
  const bids = [...(feed?.orderbook.bids ?? [])]
    .filter((level) => level.price > 0 && level.quantity > 0)
    .sort((a, b) => b.price - a.price)
    .slice(0, 10);
  const bestAsk = asks.at(-1)?.price ?? feed?.ticker?.bestAsk ?? 0;
  const bestBid = bids[0]?.price ?? feed?.ticker?.bestBid ?? 0;
  const spread = bestAsk > 0 && bestBid > 0 ? ((bestAsk - bestBid) / bestAsk) * 100 : null;
  const renderRows = (levels: Level[], side: 'ask' | 'bid') => levels.length
    ? levels.map((level, index) => (
      <div className={`exchange-book-row ${side}`} key={`${side}-${level.price}-${index}`}>
        <span>{level.price.toFixed(6)}</span>
        <span>{amount(level.quantity)}</span>
        <span>{usd(level.price * level.quantity, 2)}</span>
      </div>
    ))
    : <div className="exchange-book-empty">{feed ? `No open ${side === 'ask' ? 'sell' : 'buy'} orders` : 'Order book unavailable'}</div>;

  return (
    <section className="panel exchange-orderbook-panel">
      <div className="exchange-orderbook-head">
        <div><span className="panel-icon"><BookOpen size={20} /></span><div><h2>Order book</h2><p>{feed?.exchange.name ?? 'Exchange'} · Open ZKAS/USDT orders</p></div></div>
        <span className="range-chip">{feedStatus(feed).toUpperCase()}</span>
      </div>
      <div className="exchange-book-columns"><span>Price (USDT)</span><span>Amount (ZKAS)</span><span>Total (USDT)</span></div>
      <div className="exchange-book-side asks">{renderRows(asks, 'ask')}</div>
      <div className="exchange-book-mid">
        <b>{usd(feed?.ticker?.lastPrice)}</b>
        <span>{spread === null ? 'Spread unavailable' : `Spread ${spread.toFixed(2)}%`}</span>
      </div>
      <div className="exchange-book-side bids">{renderRows(bids, 'bid')}</div>
      <p className="exchange-book-note">Open orders are requested every 10 seconds; the upstream order-book timestamp may be unavailable. Totals show price × amount.</p>
    </section>
  );
}

export function ExchangesPage({ circulatingSupply }: { circulatingSupply: number | null }) {
  const [feeds, setFeeds] = useState<Partial<Record<ExchangeId, MarketFeed>>>({});
  const [selected, setSelected] = useState<ExchangeId>('xt');
  const [interval, setInterval] = useState<Interval>('15m');
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<Partial<Record<ExchangeId, string>>>({});
  const [kasUsd, setKasUsd] = useState<number | null>(null);

  useEffect(() => {
    let stopped = false;
    const controllers = new Map<ExchangeId, AbortController>();
    async function refresh(exchangeId: ExchangeId) {
      if (controllers.has(exchangeId)) return;
      const controller = new AbortController();
      controllers.set(exchangeId, controller);
      const timeout = window.setTimeout(()=>controller.abort(), 9000);
      try {
        const response = await fetch(`/api/exchange-market?exchange=${exchangeId}&pair=ZKAS_USDT&interval=${interval}`, {signal:controller.signal,cache:'no-store'});
        if (!response.ok) throw new Error('Feed unavailable');
        const value = await response.json() as MarketFeed;
        if (value.exchange?.id !== exchangeId || !value.ticker || !Number.isFinite(value.ticker.lastPrice) || value.ticker.lastPrice <= 0) throw new Error('Invalid market feed');
        if (!stopped) {
          setFeeds(previous=>({...previous,[exchangeId]:value}));
          setErrors(previous=>{const next={...previous};delete next[exchangeId];return next;});
        }
      } catch {
        if (!stopped) {
          setFeeds(previous=>{const next={...previous};delete next[exchangeId];return next;});
          setErrors(previous=>({...previous,[exchangeId]:exchangeNames[exchangeId]+' feed temporarily unavailable.'}));
        }
      } finally {
        window.clearTimeout(timeout);
        controllers.delete(exchangeId);
        if (!stopped) setLoading(false);
      }
    }
    const refreshAll = () => exchangeIds.forEach(id=>void refresh(id));
    setLoading(true);
    refreshAll();
    const timer=window.setInterval(refreshAll,10000);
    return ()=>{stopped=true;controllers.forEach(c=>c.abort());window.clearInterval(timer);};
  }, [interval]);

  useEffect(() => {
    let stopped = false;
    let controller: AbortController | null = null;
    async function refreshKas() {
      controller?.abort();
      controller = new AbortController();
      const [kasResult] = await Promise.allSettled([fetchKasUsd(controller.signal)]);
      if (stopped || controller.signal.aborted) return;
      if (kasResult.status === 'fulfilled') setKasUsd(kasResult.value.priceUsd);
    }
    void refreshKas();
    const timer = window.setInterval(refreshKas, 30_000);
    return () => { stopped = true; controller?.abort(); window.clearInterval(timer); };
  }, []);

  const visibleExchangeIds = exchangeIds;
  const activeSelected = selected;
  const feed = errors[activeSelected] ? null : feeds[activeSelected] ?? null;
  const ticker = feed?.ticker ?? null;
  const selectedMarketCap = impliedMarketCap(ticker?.lastPrice, circulatingSupply);
  const bidBelowAsk = ticker?.bestAsk && (ticker.bestBid ?? 0) > 0
    ? ((ticker.bestAsk - (ticker.bestBid ?? 0)) / ticker.bestAsk) * 100
    : null;
  const delayedIds = exchangeIds.filter(id => !errors[id] && isDelayed(feeds[id]));
  const liveCount = exchangeIds.filter(id => feeds[id]?.ticker && !errors[id] && !delayedIds.includes(id)).length;
  const summaryErrors = {...errors};
  delayedIds.forEach(id => { summaryErrors[id] = 'Delayed market data'; });
  const allMarketsSummary = summarizeMarkets(feeds,summaryErrors,circulatingSupply);
  const marketSources = allMarketsSummary.sources.map(id=>exchangeNames[id]).join(' + ') || 'No verified volume';
  const averagePriceKas = allMarketsSummary.weightedPrice !== null && kasUsd !== null && kasUsd > 0
    ? allMarketsSummary.weightedPrice / kasUsd
    : null;
  return (
    <div className="page-stack exchanges-page">
      <div className={`exchange-status ${liveCount === 0 ? 'error' : 'live'}`}>
        <span className="exchange-status-dot" />
        <div><b>{liveCount ? `${liveCount} reporting exchange ${liveCount === 1 ? 'market' : 'markets'}` : 'Exchange feeds retrying'}</b><span>{liveCount ? 'Public data is requested every 10 seconds; upstream timestamps may lag.' : Object.values(errors)[0] || 'Unable to load exchange data.'}</span></div>
        <span className="exchange-refresh"><RefreshCw size={13} className={loading ? 'spinning' : ''} /> 10 sec refresh</span>
      </div>

      {delayedIds.length > 0 && <div className="privacy-callout" role="status"><TriangleAlert size={21} /><div><b>Delayed market data: {delayedIds.map(id=>exchangeNames[id]).join(', ')}</b><span>Snapshots remain visible for context but are excluded from combined VWAP and volume. A response older than 30 seconds or a reported exchange timestamp older than 5 minutes triggers this notice.</span></div></div>}
      <div className="privacy-callout"><TriangleAlert size={20} /><div><b>Native ZKAS network only</b><span>ZKAS is a Layer-1 coin without a token contract. Verify deposit and withdrawal network and availability directly with the exchange. Venue and regional eligibility may vary. <a href="https://zkas.info/trade" target="_blank" rel="noreferrer">Official trading directory ↗</a></span></div></div>
      <section className="exchange-combined-summary" aria-live="polite">
        <div className="exchange-combined-copy">
          <span>Implied market cap (24h VWAP) <small>{marketSources} · 24h VWAP</small></span>
          <strong>{usd(allMarketsSummary.marketCap, 0)}</strong>
          <em>{usd(allMarketsSummary.weightedPrice)} · {kas(averagePriceKas)} per ZKAS</em>
        </div>
        <div className="exchange-combined-stat">
          <span>Total 24h volume</span>
          <b>{allMarketsSummary.quoteVolume > 0 ? `${usd(allMarketsSummary.quoteVolume, 2)} USDT` : '—'}</b>
          <small>{`${marketSources} · OTC suspended`}</small>
        </div>
        <div className="exchange-combined-stat">
          <span>Total ZKAS traded (24h)</span>
          <b>{allMarketsSummary.zkasVolume > 0 ? `${amount(allMarketsSummary.zkasVolume)} ZKAS` : '—'}</b>
          <small>{`${marketSources} · OTC suspended`}</small>
        </div>
      </section>

      <div className="exchange-selector" aria-label="Select chart exchange">
        {visibleExchangeIds.map((exchangeId) => {
          const item = errors[exchangeId] ? undefined : feeds[exchangeId];
          const marketCap = impliedMarketCap(item?.ticker?.lastPrice, circulatingSupply);
          return <button key={exchangeId} className={activeSelected === exchangeId ? 'active' : ''} onClick={() => setSelected(exchangeId)}><span>{exchangeNames[exchangeId]} <i className={item ? 'online' : ''} /></span><b>{usd(item?.ticker?.lastPrice)}</b><small>{errors[exchangeId] || `ZKAS / USDT · ${feedStatus(item)} · Implied MC ${usd(marketCap, 0)}`}</small></button>;
        })}
      </div>


      <section className="exchange-price-dock" aria-live="polite">
        <div><span>{feed?.exchange.name || exchangeNames[activeSelected]} · ZKAS / USDT</span><small>{ticker?.sourceTimestamp ? `${feedStatus(feed)} · Exchange ticker: ${new Date(ticker.sourceTimestamp).toLocaleString()}` : feed ? `${feedStatus(feed)} · Received ${new Date(feed.updatedAt).toLocaleTimeString()}` : 'Market feed unavailable'}</small></div>
        <div><small>LAST TRADE</small><strong>{usd(ticker?.lastPrice)}</strong><em className={(ticker?.changePercent ?? 0) >= 0 ? 'positive' : 'negative'}>{ticker ? `${ticker.changePercent >= 0 ? '+' : ''}${ticker.changePercent.toFixed(2)}% 24h` : '—'}</em></div>
      </section>

      <section className="exchange-metrics">
        <MarketMetric label="Last trade" value={usd(ticker?.lastPrice)} detail="Most recently matched price" />
        <MarketMetric label="Best bid" value={usd(ticker?.bestBid)} detail="Highest live buying offer" tone="bid" />
        <MarketMetric label="Best ask" value={usd(ticker?.bestAsk)} detail="Lowest live selling offer" tone="ask" />
        <MarketMetric label="Actual 24h volume" value={ticker ? `${usd(ticker.quoteVolume24h, 2)} USDT` : '—'} detail={`${amount(ticker?.volume24h)} ZKAS traded`} />
        <MarketMetric label="24h trades (reported/sample)" value={amount(ticker?.trades24h)} detail={bidBelowAsk === null ? 'Spread unavailable' : `Bid ${bidBelowAsk.toFixed(2)}% below ask`} />
        <MarketMetric label="Implied market cap" value={usd(selectedMarketCap, 0)} detail="Last price × live circulating supply" />
      </section>

      <div className="exchange-market-grid">
        <OrderBook feed={feed} />

        <section className="panel exchange-chart-panel">
        <div className="exchange-chart-head">
          <div><span className="panel-icon"><BarChart3 size={20} /></span><div><h2>Real-time ZKAS price chart</h2><p>{feed ? `${feed.exchange.name} · ${feed.chartSource}` : 'Loading live market history…'}</p></div></div>
          <div className="exchange-intervals" aria-label="Chart timeframe">{intervals.map((value) => <button key={value} className={interval === value ? 'active' : ''} onClick={() => setInterval(value)}>{value}</button>)}</div>
        </div>
        <div className="exchange-chart-summary"><span>24h low <b>{usd(ticker?.low24h)}</b></span><span>24h high <b>{usd(ticker?.high24h)}</b></span><span>USDT volume <b>{ticker ? usd(ticker.quoteVolume24h, 2) : '—'}</b></span></div>
        <PriceChart candles={feed?.candles ?? []} lastPrice={ticker?.lastPrice ?? null} />
        <div className="exchange-chart-legend"><span><i className="up" /> Price up</span><span><i className="down" /> Price down</span><span><i className="volume" /> ZKAS volume</span></div>
        </section>
      </div>

      <section className="panel exchange-list-panel">
        <div className="panel-head"><div><span className="panel-icon"><Activity size={20} /></span><h2>ZKAS exchange markets</h2></div><span className="range-chip">{liveCount} REPORTING</span></div>
        <div className="exchange-table-scroll"><table><thead><tr><th>Exchange</th><th>Pair</th><th>Last price</th><th>Implied market cap</th><th>Best bid</th><th>Best ask</th><th>24h USDT volume</th><th>Status</th><th /></tr></thead><tbody>{visibleExchangeIds.map((exchangeId) => {
          const item = errors[exchangeId] ? undefined : feeds[exchangeId];
          const marketCap = impliedMarketCap(item?.ticker?.lastPrice, circulatingSupply);
          return <tr key={exchangeId}><td><b>{exchangeNames[exchangeId]}</b></td><td>ZKAS/USDT</td><td>{usd(item?.ticker?.lastPrice)}</td><td>{usd(marketCap, 0)}</td><td className="bid-text">{usd(item?.ticker?.bestBid)}</td><td className="ask-text">{usd(item?.ticker?.bestAsk)}</td><td>{item?.ticker ? usd(item.ticker.quoteVolume24h, 2) : '—'}</td><td>{item && !isDelayed(item) ? <span className="exchange-live-chip"><i /> {feedStatus(item)}</span> : <span className="exchange-retry-chip">{item ? "Delayed" : "Retrying"}</span>}</td><td><div className="exchange-actions"><a href={item?.exchange.tradeUrl || fallbackTradeUrls[exchangeId]} target="_blank" rel="noreferrer">Trade <ExternalLink size={13} /></a></div></td></tr>;
        })}
          <tr>
            <td><b>CiciTrade</b></td>
            <td>ZKAS/USDT</td>
            <td colSpan={5}>Live market data available on CiciTrade</td>
            <td>External listing</td>
            <td><div className="exchange-actions"><a href="https://cicitrade.com/en/trade/ZKAS_USDT" target="_blank" rel="noreferrer">Trade <ExternalLink size={13} /></a></div></td>
          </tr>
        </tbody></table></div>
        <p className="source-note"><TriangleAlert size={15} /> Implied market cap uses each exchange's last trade price × the same live circulating ZKAS supply. Low-liquidity trades can move the estimate substantially. The 24h summary uses reported USDT turnover divided by ZKAS volume; suspended OTC trades and flagged delayed feeds are excluded. A feed without a source timestamp is marked as such. USDT is used as a USD proxy.</p>
      </section>

      <section className="panel market-trackers-panel" aria-labelledby="market-trackers-title">
        <div>
          <span className="panel-icon"><ExternalLink size={19} /></span>
          <div><h2 id="market-trackers-title">ZKAS Market Trackers</h2><p>Independent ZKAS market profiles and pricing pages.</p></div>
        </div>
        <nav aria-label="ZKAS market tracker links">
          <a href="https://coincodex.com/crypto/zkas/" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=coincodex.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinCodex</span><ExternalLink size={12} /></a>
          <a href="https://coincheckup.com/coins/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=coincheckup.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinCheckup</span><ExternalLink size={12} /></a>
          <a href="https://www.coincarp.com/currencies/zkas/" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.coincarp.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinCarp</span><ExternalLink size={12} /></a>
          <a href="https://www.coingecko.com/en/coins/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.coingecko.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinGecko</span><ExternalLink size={12} /></a>
          <a href="https://www.theblock.co/price/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.theblock.co&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>The Block</span><ExternalLink size={12} /></a>
          <a href="https://coinstats.app/coins/zkas/" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=coinstats.app&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinStats</span><ExternalLink size={12} /></a>
          <a href="https://defillama.com/token/ZKAS" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=defillama.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>DefiLlama</span><ExternalLink size={12} /></a>
          <a href="https://coingeography.com/markets/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=coingeography.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinGeography</span><ExternalLink size={12} /></a>
          <a href="https://www.coinaltura.com/coins/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.coinaltura.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>CoinAltura</span><ExternalLink size={12} /></a>
          <a href="https://www.coinfolytics.com/coins/zkas" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.coinfolytics.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>Coinfolytics</span><ExternalLink size={12} /></a>
          <a href="https://miningboard.com/mining/zkas/price" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=miningboard.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>MiningBoard</span><ExternalLink size={12} /></a>
          <a href="https://www.bybit.com/en/price/zkas/" target="_blank" rel="noreferrer"><img src="https://www.google.com/s2/favicons?domain=www.bybit.com&amp;sz=64" alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} /><span>Bybit</span><ExternalLink size={12} /></a>
        </nav>
      </section>
    </div>
  );
}
