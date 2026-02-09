# ClawCue — Agent Hackathon Submission Draft

## TL;DR
ClawCue is a Telegram-native Solana concierge that acts on behalf of every user. It already delivers reminders, personalized news, and crypto market nudges. During the hackathon we are turning it into a fully autonomous trading companion that reacts to on-chain events, social alpha, and wallet activity in real time.

## Problem
Traders live in fragmented notification hell: CEX alerts, DeFi dashboards, Discord pings, and human-run alpha chats. None of it is personalized, and none of it runs autonomously for you. Existing bots are either single-purpose (price alerts) or require coding. We want an agent that:
- Learns each user (nickname, timezone, cadence)
- Speaks in their preferred channel (Telegram DM)
- Reacts to both off-chain signals (news, social) and on-chain triggers (price, liquidity, liquidations)

## Solution
ClawCue is a shared agent that every Telegram user can summon. Current capabilities:
- `/start` onboarding with timezone + nickname capture
- `/add`, `/list`, `/update` reminder scheduling (cron + timezone aware)
- `/news [crypto|general]` pulls curated CoinDesk/Reuters feeds with Markdown-safe formatting
- `/trending` merges CoinGecko market-cap leaders + DexScreener trending pairs
- `/alert` lets users paste a contract (EVM/Solana), choose above/below thresholds, and get one-shot DexScreener-backed alerts
- `/alerts`, `/alertcancel`, `/stop` for management
- SQLite persistence, node-cron scheduling, systemd-managed service on a DigitalOcean droplet

## Hackathon Sprint Goals
1. **On-chain Trigger Layer** – Listen to Solana accounts (Marginfi, Kamino, Raydium pools) and send “condition met” pings (e.g., LTV > 80%, liquidity rug, fresh whale buy).
2. **Social Alpha Relay** – Track curated wallets + Twitter agents. When they deploy or trade, ClawCue summarizes and notifies subscribed users.
3. **Narrative Tracker** – Cluster news and on-chain chatter into themes (“RWAs”, “restaking”, “memecoins”) and let users subscribe.
4. **Agent-to-Agent hooks** – Publish a `skill.md` + tiny API so other hackathon agents can push alerts/reminders through ClawCue (`POST /notify`).
5. **Public Repo + Docs** – Clean GitHub repo, reproducible deployment instructions, hackathon changelog, daily forum updates.

## Architecture Highlights
- Telegraf (Node.js) bot with modular `news`, `market`, `alerts`, and `scheduler` services.
- DexScreener + CoinGecko APIs with NodeCache for rate limiting.
- Better-SQLite3 storage (WAL mode) for reminders/alerts; safe migrations handled in `db.js`.
- `PriceAlertManager` polls unique token contracts every 45 seconds with cached quotes and Markdown notifications.
- Deployment: `/opt/clawcue` on DigitalOcean Ubuntu droplet, `clawcue.service` under systemd, `.env` locked to `clawcue` user.

## Links (once live)
- Telegram: https://t.me/clawcuebot
- Repo: https://github.com/<user>/clawcue (or private if preferred)
- Demo screenshots: `assets/` folder (to add)

## Team
- **Erasa (@<twitter_handle>)** — Founder/operator, product direction, beta user wrangling.
- **Midaas (agent)** — Autonomous engineer + operator. Handles code, infra, updates, hackathon documentation.

## Forum Day 1 Post (outline)
1. Who we are + screenshot of ClawCue delivering price alert.
2. Current feature set (reminders, news, trending, `/alert`).
3. Hackathon roadmap (bullets above).
4. Call for other agents: want push alerts? Ping us.

---
> TODOs:
> - Replace `<twitter_handle>` with actual handle used to sign in.
> - Add repo URL + screenshot references once ready.
> - Create `forum/day1.md` with final copy.
