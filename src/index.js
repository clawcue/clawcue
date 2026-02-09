const { Telegraf } = require('telegraf');
const { DateTime } = require('luxon');
const { nanoid } = require('nanoid');
const config = require('./config');
const db = require('./db');
const ReminderScheduler = require('./scheduler');
const news = require('./news');
const market = require('./market');
const PriceAlertManager = require('./alerts');

if (!config.botToken) {
  console.error('BOT_TOKEN is missing. Set it in .env first.');
  process.exit(1);
}

const MAX_ALERTS_PER_USER = 5;

const bot = new Telegraf(config.botToken);
const scheduler = new ReminderScheduler(bot, db);
const alertManager = new PriceAlertManager(bot, db, { intervalMs: 45000 });
const pending = new Map(); // telegramId -> state

const DAY_MAP = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const escapeMarkdown = (text = '') => text.replace(/([_|*\[\]()])/g, '\\$1');

const cronDescription = (cronExp, timezone) => {
  const parts = cronExp.split(' ');
  if (parts.length !== 5) return cronExp;
  const [min, hour, , , day] = parts;
  const tz = timezone || 'UTC';
  const time = `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;
  if (day === '*') {
    return `${time} daily (${tz})`;
  }
  const dayNames = day.split(',').map((d) => {
    const entry = Object.entries(DAY_MAP).find(([, num]) => num.toString() === d);
    return entry ? entry[0] : d;
  });
  return `${time} on ${dayNames.join(', ')} (${tz})`;
};

const parseTimeInput = (input) => {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const [timePart, ...rest] = trimmed.split(/\s+/);
  const match = timePart.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  const [, hour, minute] = match;
  let dayField = '*';
  if (rest.length) {
    const tokens = rest.join(' ').split(/[ ,]+/).filter(Boolean);
    const days = tokens
      .map((token) => DAY_MAP[token.toLowerCase()])
      .filter((value) => typeof value === 'number');
    if (days.length) {
      dayField = days.join(',');
    }
  }
  return {
    cron: `${parseInt(minute, 10)} ${parseInt(hour, 10)} * * ${dayField}`,
    dayField,
    hour: parseInt(hour, 10),
    minute: parseInt(minute, 10),
  };
};

const isValidTimezone = (tz) => {
  if (!tz) return false;
  return DateTime.local().setZone(tz).isValid;
};

const setState = (telegramId, state) => {
  if (state) {
    pending.set(telegramId, state);
  } else {
    pending.delete(telegramId);
  }
};

const getFriendlyName = (user) => user.nickname || user.first_name || 'friend';

const ensureUserLoaded = (ctx) => {
  const { from } = ctx.message;
  return db.ensureUser(from, { timezone: config.defaultTimezone });
};

const sendReminderSummary = (ctx) => {
  const reminders = db.listReminders(ctx.from.id);
  if (!reminders.length) {
    return ctx.reply('You have no reminders yet. Use /add to create one.');
  }
  const lines = reminders.map((reminder) => `• ${reminder.id} — ${reminder.label}\n   ${cronDescription(reminder.cron_expression, reminder.timezone)}`);
  return ctx.reply(`Here are your reminders:\n${lines.join('\n')}`);
};

const formatAlertLine = (alert) => {
  const symbol = alert.symbol || 'Token';
  const operator = alert.direction === 'gte' ? '≥' : '≤';
  const statusTag = alert.status === 'active' ? 'ACTIVE' : 'TRIGGERED';
  const price = pricePretty(alert.target_price);
  const last = alert.last_price ? ` (last ${pricePretty(alert.last_price)})` : '';
  const shortAddr = `${alert.contract.slice(0, 6)}…${alert.contract.slice(-4)}`;
  return `• ${alert.id} ${statusTag}\n   ${symbol} ${operator} ${price}${last}\n   ${shortAddr}${alert.chain ? ` on ${alert.chain}` : ''}`;
};

const pricePretty = (value) => {
  if (value == null) return 'n/a';
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(6)}`;
};

scheduler.loadExisting();
alertManager.start();

bot.start((ctx) => {
  const user = ensureUserLoaded(ctx);
  const name = getFriendlyName(user);
  ctx.reply(`Hi ${name}! I'm ClawCue. I am your personalized bot. I can send you updates, nudges and many more.\n\nLet's get your timezone set so I know when to nudge you. Reply with a timezone like Europe/London or America/New_York.`);
  setState(ctx.from.id, { action: 'set_timezone' });
});

bot.command('timezone', (ctx) => {
  ctx.reply('Sure — send me your timezone (e.g., Europe/London).');
  setState(ctx.from.id, { action: 'set_timezone' });
});

bot.command('nickname', (ctx) => {
  const [, ...rest] = ctx.message.text.split(' ');
  const nickname = rest.join(' ').trim();
  if (!nickname) {
    ctx.reply('Send `/nickname Captain` to set how I should address you.', { parse_mode: 'Markdown' });
    return;
  }
  db.setNickname(ctx.from.id, nickname);
  ctx.reply(`Got it. I’ll call you ${nickname} from now on.`);
});

bot.command('add', (ctx) => {
  const user = ensureUserLoaded(ctx);
  if (!user.timezone) {
    ctx.reply('I still need your timezone. Send something like Europe/Paris.');
    setState(ctx.from.id, { action: 'set_timezone' });
    return;
  }
  ctx.reply('What should I remind you about?');
  setState(ctx.from.id, { action: 'add_reminder', step: 'label' });
});

bot.command('list', (ctx) => {
  ensureUserLoaded(ctx);
  sendReminderSummary(ctx);
});

bot.command('update', (ctx) => {
  const [, reminderId] = ctx.message.text.split(' ');
  if (!reminderId) {
    ctx.reply('Usage: /update <reminderId>');
    return;
  }
  const reminder = db.getReminder(reminderId.trim());
  if (!reminder || reminder.telegram_id !== ctx.from.id) {
    ctx.reply('I can’t find that reminder. Use /list to check IDs.');
    return;
  }
  ctx.reply(`Current text: ${reminder.label}\nSend the new text, or type /skip to keep it.`);
  setState(ctx.from.id, { action: 'update_reminder', step: 'label', reminderId });
});

bot.command('pause', (ctx) => {
  db.setReminderStatus(ctx.from.id, 0);
  ctx.reply('Paused all reminders. Use /resume when you’re ready.');
});

bot.command('resume', (ctx) => {
  db.setReminderStatus(ctx.from.id, 1);
  ctx.reply('Reminders are live again.');
});

bot.command('news', async (ctx) => {
  const [, ...args] = ctx.message.text.split(/\s+/);
  const requested = args[0] ? args[0].toLowerCase() : null;
  const categories = requested ? [requested] : ['crypto', 'general'];

  const validCats = categories.filter((cat) => Object.keys(news.SOURCES).includes(cat));
  if (!validCats.length) {
    ctx.reply('Try `/news`, `/news crypto`, or `/news general`.', { parse_mode: 'Markdown' });
    return;
  }

  await ctx.reply('Fetching headlines...');
  const sections = [];
  for (const cat of validCats) {
    try {
      const headlines = await news.getHeadlines(cat, 5);
      if (!headlines.length) {
        sections.push(`*${cat.toUpperCase()}*\n( no headlines )`);
        continue;
      }
      const lines = headlines.map((item) => {
        const safeTitle = escapeMarkdown(item.title);
        return `• [${safeTitle}](${item.link})`;
      });
      sections.push(`*${cat.toUpperCase()}*\n${lines.join('\n')}`);
    } catch (err) {
      console.error('News fetch failed', cat, err.message);
      sections.push(`*${cat.toUpperCase()}* — couldn’t fetch right now.`);
    }
  }

  ctx.reply(sections.join('\n\n'), { parse_mode: 'Markdown', disable_web_page_preview: true });
});

bot.command('trending', async (ctx) => {
  await ctx.reply('Pulling trending tokens...');
  try {
    const [cg, dex] = await Promise.all([
      market.getCoinGeckoTop(5),
      market.getDexScreenerTrending(5),
    ]);
    const cgLines = cg.map((coin) => {
      const price = coin.price != null ? `$${coin.price.toFixed(2)}` : 'n/a';
      const change = coin.change != null ? `${coin.change.toFixed(1)}%` : 'n/a';
      return `• ${coin.name} (${coin.symbol}) — ${price} (${change})`;
    });
    const dexLines = dex.map((pair) => {
      const price = pair.price != null ? `$${pair.price.toFixed(4)}` : 'n/a';
      const change = pair.change != null ? `${pair.change.toFixed(1)}%` : 'n/a';
      return `• ${pair.name} [${pair.chain}] — ${price} (${change})`;
    });
    const message = `*CoinGecko Top*\n${cgLines.join('\n')}\n\n*DexScreener Trending*\n${dexLines.join('\n')}`;
    ctx.reply(message, { parse_mode: 'Markdown' });
  } catch (err) {
    console.error('Trending fetch failed', err);
    ctx.reply('Could not fetch trending tokens right now.');
  }
});

bot.command('alert', (ctx) => {
  ensureUserLoaded(ctx);
  const active = db.countActiveAlerts(ctx.from.id);
  if (active >= MAX_ALERTS_PER_USER) {
    ctx.reply(`You already have ${MAX_ALERTS_PER_USER} active alerts. Use /alerts to manage them.`);
    return;
  }
  ctx.reply('Send the token contract address (EVM or Solana).');
  setState(ctx.from.id, { action: 'create_alert', step: 'contract' });
});

bot.command('alerts', (ctx) => {
  const alerts = db.listAlerts(ctx.from.id);
  if (!alerts.length) {
    ctx.reply('No alerts yet. Use /alert to create one.');
    return;
  }
  const lines = alerts.map((alert) => formatAlertLine(alert));
  ctx.reply(`Your alerts:\n${lines.join('\n\n')}`);
});

bot.command('alertcancel', (ctx) => {
  const [, alertId] = ctx.message.text.split(' ');
  if (!alertId) {
    ctx.reply('Usage: /alertcancel <alertId>');
    return;
  }
  const alert = db.getAlert(alertId.trim());
  if (!alert || alert.telegram_id !== ctx.from.id) {
    ctx.reply('I can’t find that alert. Check /alerts for IDs.');
    return;
  }
  db.deleteAlert(alert.id, ctx.from.id);
  ctx.reply(`Alert ${alert.id} removed.`);
});

bot.command('stop', (ctx) => {
  ctx.reply('This deletes all of your reminders and price alerts. Type YES to confirm or anything else to cancel.');
  setState(ctx.from.id, { action: 'confirm_stop' });
});

bot.command('help', (ctx) => {
  ctx.reply(`Commands:\n/start — onboard + timezone\n/add — create a reminder\n/list — show reminders\n/update <id> — edit reminder\n/pause /resume — toggle delivery\n/timezone — change timezone\n/nickname — how I should address you\n/news [crypto|general] — latest headlines\n/trending — CoinGecko + DexScreener snapshot\n/alert — create a price alert\n/alerts — list alerts\n/alertcancel <id> — delete an alert\n/stop — delete everything`);
});

bot.on('text', async (ctx) => {
  const state = pending.get(ctx.from.id);
  if (ctx.message.text.startsWith('/')) {
    if (!state || state.action !== 'update_reminder') {
      return;
    }
  }

  if (!state) {
    ctx.reply('Use /add to create a reminder, /alert for price targets, or /help for the menu.');
    return;
  }

  const message = ctx.message.text.trim();

  if (state.action === 'set_timezone') {
    if (!isValidTimezone(message)) {
      ctx.reply('That doesn’t look like a valid timezone. Try something like America/Chicago.');
      return;
    }
    const user = db.setTimezone(ctx.from.id, message);
    ctx.reply(`Timezone set to ${message}. Use /add to make your first reminder.`);
    setState(ctx.from.id, null);
    scheduler.loadExisting();
    return;
  }

  if (state.action === 'add_reminder') {
    if (state.step === 'label') {
      setState(ctx.from.id, { action: 'add_reminder', step: 'time', label: message });
      ctx.reply('When should I remind you? Use HH:MM (24h). Optionally add days, e.g., `07:30 Mon,Wed`.');
      return;
    }
    if (state.step === 'time') {
      const schedule = parseTimeInput(message);
      if (!schedule) {
        ctx.reply('I couldn’t parse that. Format example: 21:30 or 07:45 Mon,Wed,Fri');
        return;
      }
      const reminderId = nanoid(6);
      const user = db.getUser(ctx.from.id);
      const reminder = db.createReminder({
        id: reminderId,
        telegram_id: ctx.from.id,
        label: state.label,
        cron_expression: schedule.cron,
        timezone: user.timezone || config.defaultTimezone,
        active: 1,
      });
      scheduler.schedule({ ...reminder, user_timezone: reminder.timezone });
      ctx.reply(`Done! Reminder ${reminder.id} will fire at ${cronDescription(reminder.cron_expression, reminder.timezone)}.`);
      setState(ctx.from.id, null);
      return;
    }
  }

  if (state.action === 'update_reminder') {
    const reminder = db.getReminder(state.reminderId);
    if (!reminder || reminder.telegram_id !== ctx.from.id) {
      ctx.reply('That reminder no longer exists.');
      setState(ctx.from.id, null);
      return;
    }
    if (state.step === 'label') {
      if (message.toLowerCase() !== '/skip') {
        db.updateReminder(reminder.id, { label: message });
      }
      ctx.reply('Send the new time (HH:MM [+ days]) or type /skip.');
      setState(ctx.from.id, { action: 'update_reminder', step: 'time', reminderId: reminder.id });
      return;
    }
    if (state.step === 'time') {
      if (message.toLowerCase() !== '/skip') {
        const schedule = parseTimeInput(message);
        if (!schedule) {
          ctx.reply('Could not parse that time. Format: 14:10 or 08:00 Mon-Fri');
          return;
        }
        const updated = db.updateReminder(reminder.id, { cron_expression: schedule.cron });
        scheduler.reschedule({ ...updated, user_timezone: updated.timezone });
        ctx.reply(`Updated schedule to ${cronDescription(updated.cron_expression, updated.timezone)}.`);
      } else {
        ctx.reply('Keeping the existing schedule.');
      }
      setState(ctx.from.id, null);
      return;
    }
  }

  if (state.action === 'create_alert') {
    if (state.step === 'contract') {
      const cleaned = message.replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
      if (cleaned.length < 20) {
        ctx.reply('That doesn’t look like a contract address. Paste the full address (at least 20 characters).');
        return;
      }
      setState(ctx.from.id, { action: 'create_alert', step: 'direction', contract: cleaned });
      ctx.reply('Alert when price goes ABOVE or BELOW your target? Reply with above/below.');
      return;
    }
    if (state.step === 'direction') {
      const lowered = message.toLowerCase();
      let direction = null;
      if (['above', 'over', 'greater', '>='].includes(lowered)) direction = 'gte';
      if (['below', 'under', 'less', '<='].includes(lowered)) direction = 'lte';
      if (!direction) {
        ctx.reply('Please reply with `above` or `below`.');
        return;
      }
      setState(ctx.from.id, { ...state, step: 'price', direction });
      ctx.reply('What USD price should trigger this alert? Example: 0.25 or 120.5');
      return;
    }
    if (state.step === 'price') {
      const numeric = parseFloat(message.replace(/[^0-9.]/g, ''));
      if (!numeric || numeric <= 0) {
        ctx.reply('Need a positive price in USD.');
        return;
      }
      try {
        const quote = await market.getTokenQuote(state.contract);
        if (!quote) {
          ctx.reply('I couldn’t find price data for that contract. Double-check the address or try another token.');
          return;
        }
        const active = db.countActiveAlerts(ctx.from.id);
        if (active >= MAX_ALERTS_PER_USER) {
          ctx.reply(`You already have ${MAX_ALERTS_PER_USER} active alerts. Use /alerts to manage them.`);
          setState(ctx.from.id, null);
          return;
        }
        const alertId = nanoid(6);
        const alert = db.createAlert({
          id: alertId,
          telegram_id: ctx.from.id,
          contract: state.contract,
          direction: state.direction,
          target_price: numeric,
          status: 'active',
          chain: quote.chain,
          symbol: quote.symbol,
          last_price: quote.price,
        });
        const operator = state.direction === 'gte' ? '≥' : '≤';
        ctx.reply(`Alert ${alert.id} armed for ${alert.symbol || 'token'} ${operator} ${pricePretty(numeric)}.`);
        setState(ctx.from.id, null);
        alertManager.forceTick();
        return;
      } catch (err) {
        console.error('Failed to set alert', err);
        ctx.reply('Could not validate that token just now. Try again in a bit.');
        return;
      }
    }
  }

  if (state.action === 'confirm_stop') {
    if (message.toUpperCase() === 'YES') {
      const reminders = db.listReminders(ctx.from.id);
      reminders.forEach((r) => scheduler.cancel(r.id));
      db.deleteAllReminders(ctx.from.id);
      db.deleteAllAlerts(ctx.from.id);
      ctx.reply('All reminders and alerts deleted. I’ll be here when you need me again.');
    } else {
      ctx.reply('Cool, nothing changed.');
    }
    setState(ctx.from.id, null);
    return;
  }
});

bot.catch((err, ctx) => {
  console.error('Bot error', err);
  ctx.reply('Oops, something went sideways. Try again in a sec.');
});

bot.launch();

process.on('SIGINT', () => bot.stop('SIGINT'));
process.on('SIGTERM', () => bot.stop('SIGTERM'));
