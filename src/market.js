const CoinGecko = require('coingecko-api');
const fetch = require('node-fetch');
const NodeCache = require('node-cache');

const cgClient = new CoinGecko();
const cache = new NodeCache({ stdTTL: 120, checkperiod: 60 });

async function getCoinGeckoTop(limit = 5) {
  const cacheKey = `coingecko-${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const { success, data } = await cgClient.coins.markets({
    vs_currency: 'usd',
    order: CoinGecko.ORDER.MARKET_CAP_DESC,
    per_page: limit,
    page: 1,
    price_change_percentage: '24h',
  });
  if (!success) throw new Error('CoinGecko request failed');
  const formatted = data.map((coin) => ({
    name: coin.name,
    symbol: coin.symbol.toUpperCase(),
    price: coin.current_price,
    change: coin.price_change_percentage_24h,
  }));
  cache.set(cacheKey, formatted);
  return formatted;
}

async function getDexScreenerTrending(limit = 5) {
  const cacheKey = `dex-${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const res = await fetch('https://api.dexscreener.com/latest/dex/tokens/trending');
  if (!res.ok) throw new Error(`Dexscreener failed: ${res.status}`);
  const json = await res.json();
  const pairs = (json?.pairs || []).slice(0, limit).map((pair) => ({
    name: pair.baseToken?.symbol || pair.symbol || 'Unknown',
    chain: pair.chainId,
    price: pair.priceUsd ? Number(pair.priceUsd) : null,
    change: pair.priceChange?.h24 ? Number(pair.priceChange.h24) : null,
  }));
  cache.set(cacheKey, pairs);
  return pairs;
}

async function getTokenQuote(contract) {
  if (!contract) return null;
  const normalized = contract.toLowerCase().trim();
  const cacheKey = `quote-${normalized}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${normalized}`);
  if (!res.ok) {
    if (res.status === 404) {
      return null;
    }
    throw new Error(`Dexscreener token lookup failed: ${res.status}`);
  }
  const json = await res.json();
  const pairs = (json?.pairs || []).filter((pair) => pair.priceUsd);
  if (!pairs.length) {
    return null;
  }
  pairs.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const top = pairs[0];
  const quote = {
    price: Number(top.priceUsd),
    symbol: top.baseToken?.symbol || top.baseToken?.name || top.symbol || 'Token',
    chain: top.chainId,
    url: top.url || top.infoUrl || null,
    contract: normalized,
  };
  cache.set(cacheKey, quote, 25);
  return quote;
}

module.exports = {
  getCoinGeckoTop,
  getDexScreenerTrending,
  getTokenQuote,
};
