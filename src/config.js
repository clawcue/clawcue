const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

const required = ['BOT_TOKEN'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.warn(`⚠️  Missing environment variables: ${missing.join(', ')}`);
}

module.exports = {
  botToken: process.env.BOT_TOKEN || '',
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'clawcue.sqlite'),
  defaultTimezone: process.env.DEFAULT_TIMEZONE || 'UTC',
};
