# God's Authority

A lightweight, modular Discord bot foundation built with TypeScript and discord.js v14. The project includes startup, slash and dot-prefix command handlers, guild slash-command registration, and local JSON persistence.

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `DISCORD_GUILD_ID`.
3. Enable the Discord Message Content Intent for dot-prefix messages, and invite the bot with the `applications.commands` scope.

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
