const fetch = require('node-fetch');
const { XMLParser } = require('fast-xml-parser');
const NodeCache = require('node-cache');

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
});

const cache = new NodeCache({ stdTTL: 300, checkperiod: 60 });

const SOURCES = {
  crypto: 'https://www.coindesk.com/arc/outboundfeeds/rss',
  general: 'https://www.reuters.com/rssFeed/topNews',
};

const sanitize = (text = '') => text.replace(/<[^>]+>/g, '').trim();

async function fetchFeed(url) {
  const cached = cache.get(url);
  if (cached) return cached;

  const res = await fetch(url, { timeout: 10000 });
  if (!res.ok) throw new Error(`Feed request failed: ${res.status}`);
  const xml = await res.text();
  const parsed = parser.parse(xml);
  cache.set(url, parsed);
  return parsed;
}

async function getHeadlines(kind = 'crypto', limit = 5) {
  const key = kind.toLowerCase();
  if (!SOURCES[key]) {
    throw new Error('Unknown feed type');
  }
  const feed = await fetchFeed(SOURCES[key]);
  const items = feed?.rss?.channel?.item || [];
  return items.slice(0, limit).map((item) => ({
    title: sanitize(item.title),
    link: item.link,
    published: item.pubDate,
  }));
}

module.exports = {
  SOURCES,
  getHeadlines,
};
