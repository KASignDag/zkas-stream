export const activeExchangeIds = ['nonkyc', 'xt'] as const;
export type ExchangeId = typeof activeExchangeIds[number];
type MarketVolumes = { volume24h: number; quoteVolume24h: number };
type Feed = { ticker: MarketVolumes | null };

export function impliedMarketCap(price: number | null | undefined, supply: number | null) {
  if (price == null || !Number.isFinite(price) || price <= 0 || supply == null || !Number.isFinite(supply) || supply <= 0) return null;
  return price * supply;
}

// Only the independently enabled active exchange IDs contribute to 24h totals.
// A missing/failed feed or invalid turnover is excluded instead of estimated.
export function summarizeMarkets(feeds: Partial<Record<ExchangeId, Feed>>, errors: Partial<Record<ExchangeId,string>>, supply: number | null) {
  const sources: ExchangeId[] = [];
  let quoteVolume=0, zkasVolume=0;
  for(const id of activeExchangeIds){
    const ticker=feeds[id]?.ticker;
    if(errors[id] || !ticker || !Number.isFinite(ticker.volume24h) || ticker.volume24h<=0 || !Number.isFinite(ticker.quoteVolume24h) || ticker.quoteVolume24h<=0)continue;
    sources.push(id);
    quoteVolume+=ticker.quoteVolume24h;
    zkasVolume+=ticker.volume24h;
  }
  const weightedPrice=zkasVolume>0?quoteVolume/zkasVolume:null;
  return {sources,quoteVolume,zkasVolume,weightedPrice,marketCap:impliedMarketCap(weightedPrice,supply)};
}
