# God's Authority

A lightweight, modular Discord bot foundation built with TypeScript and discord.js v14. The initial project contains the startup system, empty slash and dot-prefix command registries, guild slash-command registration, and a small local JSON persistence helper. Planned authority and moderation features are intentionally not implemented.

## Requirements

- Node.js 20 or newer
- A Discord application and bot, with the bot invited to your test server

## Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env` and set:
   - `DISCORD_TOKEN`: bot token from the Discord Developer Portal
   - `DISCORD_CLIENT_ID`: application ID
   - `DISCORD_GUILD_ID`: server ID used for guild-scoped slash-command registration

3. In the Discord Developer Portal, enable the **Message Content Intent** for the bot. This is required to receive dot-prefix messages. Grant the bot the appropriate server scopes and permissions when inviting it; slash commands require the `applications.commands` scope.

## Run

Build and start the bot:

```sh
npm run build && npm start
```

For development with automatic restarts:

```sh
npm run dev
```

Register (or refresh) the current guild slash commands separately:

```sh
npm run register:commands
```

The command registry is empty initially, so registration clears/sets the guild command list to the commands currently defined in the project (currently none). Add future modules to `src/commands/slash` or `src/commands/prefix` and export them from their respective `index.ts` files.

## Local persistence

`src/storage/jsonStore.ts` provides `loadBotData` and `saveBotData` for future staff records and role configuration. It creates `.data/bot-data.json` only when data is saved; `.data/` is gitignored. No database or authority/permission behavior is included yet.
