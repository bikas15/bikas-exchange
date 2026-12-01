const source = 'CoinMarketCap';
const feedUrl = 'https://pro-api.coinmarketcap.com';
const listingsPath = '/v3/cryptocurrency/listings/latest';
const demoPricePath = '/public-api/v2/simple/price';
const demoCoinIds = '1,1027,5426,1839,52,74';
const unavailableMessage = 'CoinMarketCap quotes are temporarily unavailable.';

function normalizeMarkets(payload, now) {
  if (Number(payload?.status?.error_code) !== 0 || !Array.isArray(payload?.data)) {
    throw new Error('CoinMarketCap returned an invalid listings response');
  }
  const coins = payload.data.flatMap(coin => {
    if (!coin || !Number.isSafeInteger(coin.id) || typeof coin.name !== 'string'
        || typeof coin.symbol !== 'string') return [];
    const quotes = coin.quote ?? coin.quotes;
    const quote = Array.isArray(quotes)
      ? quotes.find(item => item?.symbol === 'USD')
      : quotes?.USD;
    if (!Number.isFinite(quote?.price) || quote.price <= 0) return [];
    const time = Date.parse(quote.last_updated || coin.last_updated);
    return [{
      id: coin.id,
      name: coin.name,
      symbol: coin.symbol,
      price: quote.price,
      change: Number.isFinite(quote.percent_change_24h) ? quote.percent_change_24h : null,
      volume: Number.isFinite(quote.volume_24h) ? quote.volume_24h : null,
      marketCap: Number.isFinite(quote.market_cap) ? quote.market_cap : null,
      updatedAt: Number.isFinite(time) && time <= now + 60_000 ? time : null,
    }];
  });
  if (!coins.length) throw new Error('CoinMarketCap returned no valid USD quotes');
  return { source, time: Math.max(...coins.map(coin => coin.updatedAt || 0)), coins };
}

function retryDelay(header, now) {
  if (!header) return 300_000;
  const seconds = Number(header);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(delay) ? Math.max(delay, 60_000) : 300_000;
}

export function createMarketFeed({ key, request = fetch, clock = Date.now } = {}) {
  const refreshMs = key ? 240_000 : 60_000;
  const maxQuoteAgeMs = refreshMs + 120_000;
  const url = new URL(key ? listingsPath : demoPricePath, feedUrl);
  url.search = new URLSearchParams(key ? { limit: '100', convert: 'USD' }
    : { id: demoCoinIds, convert: 'USD', include_all: 'true' }).toString();
  let cache;
  let pending;
  let nextFetch = 0;
  let failed = false;

  async function update() {
    let wait = refreshMs;
    try {
      const response = await request(url, {
        headers: key ? { 'X-CMC_PRO_API_KEY': key } : {},
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if (!response.ok) {
        if (response.status === 429) wait = retryDelay(response.headers.get('Retry-After'), clock());
        throw new Error('CoinMarketCap HTTP ' + response.status);
      }
      cache = normalizeMarkets(await response.json(), clock());
      failed = false;
    } catch (error) {
      failed = true;
      console.warn('Market refresh failed:', error.message);
    } finally {
      nextFetch = clock() + wait;
    }
  }

  return async function getMarketFeed() {
    if (pending || clock() >= nextFetch) {
      pending ||= update().finally(() => { pending = undefined; });
      await pending;
    }
    const now = clock();
    const retryMs = Math.max(1000, nextFetch - now);
    if (!cache) return { status: 503, body: { source, error: unavailableMessage, refreshMs: retryMs } };
    const stale = failed || now - cache.time > maxQuoteAgeMs;
    return { status: 200, body: { ...cache, refreshMs: retryMs, maxQuoteAgeMs, stale } };
  };
}
