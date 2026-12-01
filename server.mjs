import { sandbox } from './sandbox.mjs';
import { createMarketFeed } from './markets.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
  ['/indicators.js', 'indicators.js', 'text/javascript'],
  ['/futures.js', 'futures.js', 'text/javascript'],
  ['/exchange.js', 'exchange.js', 'text/javascript'],
  ['/react.js', 'react.js', 'text/javascript'],
  ['/react-dom.js', 'react-dom.js', 'text/javascript'],
].map(async ([route, filename, type]) => [
  route, { body: await readFile(new URL('./' + filename, import.meta.url)), type },
])));
const getMarketFeed = createMarketFeed({ key: process.env.CMC_API_KEY?.trim() });
const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
const publicUrl = process.env.BIKAS_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL
  || (railwayDomain ? 'https://' + railwayDomain : undefined);
const publicOrigin = publicUrl ? new URL(publicUrl) : null;
if (publicOrigin && publicOrigin.protocol !== 'https:') throw new Error('BIKAS_PUBLIC_URL must use HTTPS');
const port = Number(process.env.PORT || 8787);
const localHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  const allowedHost = publicOrigin ? req.headers.host === publicOrigin.host : localHosts.has(req.headers.host);
  const expectedOrigin = publicOrigin?.origin || 'http://' + req.headers.host;
  if (!allowedHost
      || (req.headers.origin && req.headers.origin !== expectedOrigin)
      || (req.method === 'POST' && req.headers['sec-fetch-site'] === 'cross-site')) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (req.url.startsWith('/api/sandbox/')) return sandbox(req, res);
  const asset = assets.get(req.url.split('?', 1)[0]);
  if (asset) {
    res.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(asset.body);
  }
  if (req.url !== '/api/markets') {
    res.writeHead(404);
    return res.end();
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.writeHead(405, { Allow: 'GET' });
    return res.end(JSON.stringify({ error: 'GET required' }));
  }
  const { status, body } = await getMarketFeed();
  if (status === 503) res.setHeader('Retry-After', String(Math.ceil(body.refreshMs / 1000)));
  res.writeHead(status);
  res.end(JSON.stringify(body));
}).listen(port, publicOrigin ? '0.0.0.0' : '127.0.0.1', () => console.log('Bikas listening on port ' + port));
