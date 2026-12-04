# God's Authority

A lightweight, modular Discord bot foundation built with TypeScript and discord.js v14. The project includes startup, slash and dot-prefix command handlers, global slash-command registration, and local JSON persistence.

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `GOD_AUTHORITY_LOGO_URL` to the official black-and-gold logo URL.
3. Enable the Discord Message Content Intent for dot-prefix messages, and invite the bot with the `applications.commands` scope. Grant the bot **Manage Webhooks** so branded prefix-command responses can automatically find or create the dedicated `GOD'S AUTHORITY` webhook in each response channel. Without this permission, responses safely fall back to the bot account.

The bot automatically reuses the dedicated webhook for each response channel and stores its credential in `.data/bot-data.json`, which is gitignored. Never share that file. Temporary bot messages and moderation DMs are deleted after 5 seconds. User command messages and responses with interactive components are not automatically deleted.

## Run and register commands

```sh
npm run build && npm start
npm run register:commands
```

The implemented slash commands configure roles only; no moderation functionality is included:

- `/manager set role` and `/manager remove`
- `/admin set role` and `/admin remove`
- `/mod set role` and `/mod remove`
- `/staff set role`, `/staff remove`, `/staff add role`, and `/staff remove-access`
- `/manage whole role` and `/manage remove`
- `/timeout add role` and `/timeout remove`
- `/warn add role` and `/warn remove`

Every configuration action requires the actual Discord server owner. Manager, Admin, Mod, and Whole roles cannot bypass that check.

Role data is stored in `.data/bot-data.json`, partitioned by guild ID. The JSON store retains existing top-level data when updating role configurations. `.data/` is gitignored.
