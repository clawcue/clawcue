const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const config = require('./config');

const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  telegram_id INTEGER PRIMARY KEY,
  first_name TEXT,
  last_name TEXT,
  username TEXT,
  timezone TEXT DEFAULT 'UTC',
  nickname TEXT,
  reminders_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  telegram_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  cron_expression TEXT NOT NULL,
  timezone TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (telegram_id) REFERENCES users(telegram_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  telegram_id INTEGER NOT NULL,
  contract TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('gte','lte')),
  target_price REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  chain TEXT,
  symbol TEXT,
  last_price REAL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  triggered_at TEXT,
  FOREIGN KEY (telegram_id) REFERENCES users(telegram_id)
);

CREATE INDEX IF NOT EXISTS reminders_user_idx ON reminders(telegram_id);
CREATE INDEX IF NOT EXISTS alerts_status_idx ON alerts(status, contract);
CREATE INDEX IF NOT EXISTS alerts_user_idx ON alerts(telegram_id);
`);

const updateUserStmt = db.prepare(`
  INSERT INTO users (telegram_id, first_name, last_name, username, timezone, nickname)
  VALUES (@telegram_id, @first_name, @last_name, @username, @timezone, @nickname)
  ON CONFLICT(telegram_id) DO UPDATE SET
    first_name = excluded.first_name,
    last_name = excluded.last_name,
    username = excluded.username,
    updated_at = CURRENT_TIMESTAMP
`);

module.exports = {
  db,
  ensureUser(user, defaults = {}) {
    updateUserStmt.run({
      telegram_id: user.id,
      first_name: user.first_name || null,
      last_name: user.last_name || null,
      username: user.username || null,
      timezone: defaults.timezone || config.defaultTimezone,
      nickname: defaults.nickname || null,
    });
    return this.getUser(user.id);
  },
  getUser(id) {
    return db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(id);
  },
  setTimezone(id, timezone) {
    db.prepare('UPDATE users SET timezone = ?, updated_at = CURRENT_TIMESTAMP WHERE telegram_id = ?').run(timezone, id);
    return this.getUser(id);
  },
  setNickname(id, nickname) {
    db.prepare('UPDATE users SET nickname = ?, updated_at = CURRENT_TIMESTAMP WHERE telegram_id = ?').run(nickname, id);
    return this.getUser(id);
  },
  setReminderStatus(id, enabled) {
    db.prepare('UPDATE users SET reminders_enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE telegram_id = ?')
      .run(enabled ? 1 : 0, id);
  },
  createReminder(reminder) {
    db.prepare(`
      INSERT INTO reminders (id, telegram_id, label, cron_expression, timezone, active)
      VALUES (@id, @telegram_id, @label, @cron_expression, @timezone, @active)
    `).run(reminder);
    return this.getReminder(reminder.id);
  },
  getReminder(id) {
    return db.prepare('SELECT * FROM reminders WHERE id = ?').get(id);
  },
  listReminders(telegramId) {
    return db.prepare('SELECT * FROM reminders WHERE telegram_id = ? ORDER BY created_at DESC').all(telegramId);
  },
  updateReminder(id, changes) {
    const fields = [];
    const values = [];
    Object.entries(changes).forEach(([key, value]) => {
      fields.push(`${key} = ?`);
      values.push(value);
    });
    if (!fields.length) {
      return this.getReminder(id);
    }
    values.push(id);
    db.prepare(`UPDATE reminders SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...values);
    return this.getReminder(id);
  },
  setReminderActive(id, active) {
    db.prepare('UPDATE reminders SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(active ? 1 : 0, id);
    return this.getReminder(id);
  },
  deleteReminder(id) {
    db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
  },
  deleteAllReminders(telegramId) {
    db.prepare('DELETE FROM reminders WHERE telegram_id = ?').run(telegramId);
  },
  getActiveRemindersWithUsers() {
    return db.prepare(`
      SELECT r.*, u.timezone AS user_timezone, u.reminders_enabled, u.nickname, u.first_name
      FROM reminders r
      JOIN users u ON u.telegram_id = r.telegram_id
      WHERE r.active = 1
    `).all();
  },
  createAlert(alert) {
    db.prepare(`
      INSERT INTO alerts (id, telegram_id, contract, direction, target_price, status, chain, symbol, last_price)
      VALUES (@id, @telegram_id, @contract, @direction, @target_price, @status, @chain, @symbol, @last_price)
    `).run(alert);
    return this.getAlert(alert.id);
  },
  getAlert(id) {
    return db.prepare('SELECT * FROM alerts WHERE id = ?').get(id);
  },
  listAlerts(telegramId) {
    return db.prepare('SELECT * FROM alerts WHERE telegram_id = ? ORDER BY created_at DESC').all(telegramId);
  },
  countActiveAlerts(telegramId) {
    const row = db.prepare("SELECT COUNT(*) AS total FROM alerts WHERE telegram_id = ? AND status = 'active'").get(telegramId);
    return row?.total || 0;
  },
  deleteAlert(id, telegramId) {
    db.prepare('DELETE FROM alerts WHERE id = ? AND telegram_id = ?').run(id, telegramId);
  },
  deleteAllAlerts(telegramId) {
    db.prepare('DELETE FROM alerts WHERE telegram_id = ?').run(telegramId);
  },
  getActiveAlerts() {
    return db.prepare("SELECT * FROM alerts WHERE status = 'active'").all();
  },
  markAlertTriggered(id, price) {
    db.prepare(`
      UPDATE alerts
      SET status = 'triggered', last_price = @price, triggered_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `).run({ id, price });
  },
};
