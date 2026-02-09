const NodeCache = require('node-cache');
const market = require('./market');

class PriceAlertManager {
  constructor(bot, db, options = {}) {
    this.bot = bot;
    this.db = db;
    this.intervalMs = options.intervalMs || 45000;
    this.cache = new NodeCache({ stdTTL: 25, checkperiod: 30 });
    this.timer = null;
    this.isTicking = false;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    this.tick();
  }

  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  forceTick() {
    this.tick();
  }

  async tick() {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const alerts = this.db.getActiveAlerts();
      if (!alerts.length) {
        return;
      }
      const grouped = alerts.reduce((acc, alert) => {
        const key = alert.contract.toLowerCase();
        acc[key] = acc[key] || [];
        acc[key].push(alert);
        return acc;
      }, {});

      for (const [contract, list] of Object.entries(grouped)) {
        try {
          const quote = await this.lookupPrice(contract);
          if (!quote || quote.price == null) {
            continue;
          }
          for (const alert of list) {
            if (this.shouldTrigger(alert, quote.price)) {
              await this.notify(alert, quote);
            }
          }
        } catch (err) {
          console.error('Price lookup failed', contract, err.message);
        }
      }
    } finally {
      this.isTicking = false;
    }
  }

  async lookupPrice(contract) {
    const key = `quote-${contract}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const quote = await market.getTokenQuote(contract);
    if (quote) {
      this.cache.set(key, quote);
    }
    return quote;
  }

  shouldTrigger(alert, price) {
    if (alert.direction === 'gte') {
      return price >= alert.target_price;
    }
    if (alert.direction === 'lte') {
      return price <= alert.target_price;
    }
    return false;
  }

  async notify(alert, quote) {
    const directionWord = alert.direction === 'gte' ? 'above' : 'below';
    const shortContract = `${alert.contract.slice(0, 6)}…${alert.contract.slice(-4)}`;
    const formattedPrice = priceToPretty(quote.price);
    const targetPretty = priceToPretty(alert.target_price);
    const name = quote.symbol || alert.symbol || 'Token';
    const lines = [
      `🔔 *Price alert*`,
      `${name} (${shortContract}) just moved ${directionWord} ${targetPretty}.`,
      `Live price: ${formattedPrice}${quote.chain ? ` on ${quote.chain}` : ''}`,
    ];
    if (quote.url) {
      lines.push(`[Chart](${quote.url})`);
    }
    try {
      await this.bot.telegram.sendMessage(alert.telegram_id, lines.join('\n'), {
        parse_mode: 'Markdown',
        disable_web_page_preview: !quote.url,
      });
      this.db.markAlertTriggered(alert.id, quote.price);
    } catch (err) {
      console.error('Failed to send alert', alert.id, err.message);
    }
  }
}

function priceToPretty(amount) {
  if (amount >= 1) {
    return `$${amount.toFixed(2)}`;
  }
  if (amount >= 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  return `$${amount.toFixed(6)}`;
}

module.exports = PriceAlertManager;
