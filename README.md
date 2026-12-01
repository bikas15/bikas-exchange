# Bikas Exchange

Run the paper trading terminal with Node.js 24 and `npm start`. Open `http://localhost:8787`.

The demo reads CoinMarketCap's keyless Simple Price API for BTC, ETH, SOL, BNB, XRP and DOGE, refreshing at most once a minute while the app is in use. Set the optional server variable `CMC_API_KEY` to load 100 ranked assets with a four-minute refresh that conserves the free plan's monthly credits. The terminal labels live references, cached quotes, and simulation prices separately. Orders use virtual funds.

Railway uses its public domain for same-origin requests. Mount a Railway volume to preserve the sandbox account SQLite database across deployments, or set `BIKAS_DB_PATH` to a persistent database file path.
