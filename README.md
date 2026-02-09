# ClawCue Telegram Agent

ClawCue is a shared Telegram agent that keeps Solana traders on schedule and in the loop. It already handles reminders, curated news, market monitoring, and DexScreener-backed price alerts. During the Agent Hackathon we are extending it into a full concierge that reacts to on-chain triggers and social alpha.

## Current Capabilities
- `/start` onboarding with timezone + nickname capture
- `/timezone`, `/nickname` to tweak preferences any time
- `/add`, `/list`, `/update`, `/pause`, `/resume` for cron-style reminders with timezone awareness
- `/news [crypto|general]` top headlines (CoinDesk + Reuters RSS, Markdown escapes, caching)
- `/trending` = CoinGecko market-cap leaders + DexScreener trending pairs
- `/alert` contract-based price alerts (DexScreener quote lookup, above/below thresholds)
- `/alerts`, `/alertcancel`, `/stop` for management

## Hackathon Sprint Goals
1. **On-Chain Trigger Layer** — monitor Marginfi/Kamino/Solend accounts, Raydium pools, and wallet activity to fire reminders before liquidations or rug pulls.
2. **Social Alpha Relay** — follow curated wallets and hackathon agents; summarize notable moves inside Telegram.
3. **Narrative Tracker** — cluster news + on-chain signals into themes (restaking, RWAs, memecoins) and let users subscribe.
4. **Agent-to-Agent Hooks** — expose a `skill.md` + `/notify` endpoint so other agents can DM ClawCue users programmatically.
5. **Transparency** — public repo, reproducible deployment docs, daily changelog/forum updates.

## Tech Stack
- Node.js (Telegraf) bot with modular services (`news`, `market`, `alerts`, `scheduler`)
- DexScreener + CoinGecko APIs with NodeCache-based throttling
- Better-SQLite3 (WAL) for reminders + alerts
- `node-cron` scheduler plus custom `PriceAlertManager`
- DigitalOcean Ubuntu droplet (`/opt/clawcue`), `systemd` unit, `.env` guarded by `clawcue` user

## Local Development
```bash
npm install
cp .env.example .env # add BOT_TOKEN, DB_PATH, DEFAULT_TIMEZONE
npm start
```

## Deployment Notes
- Copy repo to server, install production deps with `npm ci --omit=dev`
- Ensure `data/` is writable by bot user
- Systemd unit example lives in this README (scroll below)

## Hackathon Docs
Reference drafts live in [`hackathon/`](./hackathon/):
- `submission_draft.md`
- `forum_day1.md`

Pull requests / issues welcome once we flip the repo public.
