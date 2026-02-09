const cron = require('node-cron');
const { DateTime } = require('luxon');

class ReminderScheduler {
  constructor(bot, db) {
    this.bot = bot;
    this.db = db;
    this.jobs = new Map();
  }

  loadExisting() {
    this.jobs.forEach((job) => job.stop());
    this.jobs.clear();
    const records = this.db.getActiveRemindersWithUsers();
    records.forEach((record) => this.schedule(record));
  }

  schedule(record) {
    if (!record || !record.cron_expression) return;
    const tz = record.timezone || record.user_timezone || 'UTC';
    if (this.jobs.has(record.id)) {
      this.cancel(record.id);
    }

    const job = cron.schedule(record.cron_expression, async () => {
      const reminder = this.db.getReminder(record.id);
      const user = this.db.getUser(reminder.telegram_id);
      if (!reminder || !user) return;
      if (!reminder.active || user.reminders_enabled === 0) return;
      try {
        const name = user.nickname || user.first_name || 'friend';
        const timeHeader = DateTime.utc().setZone(user.timezone || 'UTC').toFormat('ccc, HH:mm');
        await this.bot.telegram.sendMessage(reminder.telegram_id, `⏰ Hey ${name}! (${timeHeader})\n${reminder.label}`);
      } catch (err) {
        console.error('Failed to send reminder', record.id, err.message);
      }
    }, {
      timezone: tz,
    });

    job.start();
    this.jobs.set(record.id, job);
  }

  cancel(reminderId) {
    const job = this.jobs.get(reminderId);
    if (job) {
      job.stop();
      this.jobs.delete(reminderId);
    }
  }

  reschedule(record) {
    this.cancel(record.id);
    this.schedule(record);
  }
}

module.exports = ReminderScheduler;
