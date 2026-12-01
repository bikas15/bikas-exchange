import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMarketFeed } from './markets.mjs';

function listing(time, quoteFormat = 'array') {
  const usd = { symbol: 'USD', price: 61000, volume_24h: 25, market_cap: 100,
    percent_change_24h: 3, last_updated: new Date(time).toISOString() };
  return Response.json({ status: { error_code: '0' }, data: [
    { id: 1, name: 'Bitcoin', symbol: 'BTC', ...(quoteFormat === 'array'
      ? { quotes: [usd] } : { quote: { USD: usd } }) },
    { id: 2, name: 'Missing quote', symbol: 'N/A' },
  ] });
}

test('loads keyless USD quotes and shares one upstream request across callers', async () => {
  const time = Date.UTC(2026, 11, 1, 0, 0);
  let calls = 0;
  const feed = createMarketFeed({ clock: () => time, request: async (url, options) => {
    calls++;
    assert.equal(url.pathname, '/public-api/v2/simple/price');
    assert.equal(url.searchParams.get('id'), '1,1027,5426,1839,52,74');
    assert.equal(url.searchParams.get('include_all'), 'true');
    assert.deepEqual(options.headers, {});
    return listing(time);
  } });
  const [first, second] = await Promise.all([feed(), feed()]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
  assert.equal(first.status, 200);
  assert.equal(first.body.stale, false);
  assert.deepEqual(first.body.coins, [{
    id: 1, name: 'Bitcoin', symbol: 'BTC', price: 61000, change: 3, volume: 25,
    marketCap: 100, updatedAt: time,
  }]);
});

test('backs off for Retry-After and preserves stale authenticated quotes', async () => {
  const time = Date.UTC(2026, 11, 1, 0, 0);
  let now = time;
  let calls = 0;
  const feed = createMarketFeed({ key: 'fixture-key', clock: () => now, request: async (url, options) => {
    assert.equal(url.pathname, '/v3/cryptocurrency/listings/latest');
    assert.equal(url.searchParams.get('limit'), '100');
    assert.equal(options.headers['X-CMC_PRO_API_KEY'], 'fixture-key');
    calls++;
    return calls === 1 ? listing(time, 'object') : new Response(null, {
      status: 429, headers: { 'Retry-After': '120' },
    });
  } });
  assert.equal((await feed()).body.coins[0].price, 61000);
  now += 240_000;
  const limited = await feed();
  assert.equal(limited.body.stale, true);
  assert.equal(limited.body.refreshMs, 120_000);
  assert.equal((await feed()).body.coins[0].updatedAt, time);
  assert.equal(calls, 2);
});

test('returns unavailable on a cold start without valid quotes', async () => {
  const feed = createMarketFeed({ request: async () => Response.json({ status: { error_code: 7 }, data: [] }) });
  const result = await feed();
  assert.equal(result.status, 503);
  assert.equal(result.body.coins, undefined);
  assert.ok(result.body.refreshMs > 0);
});
