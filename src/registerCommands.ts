import { DiscordAPIError, REST, Routes } from 'discord.js';
import { config } from './config.js';
import { slashCommands } from './commands/slash/index.js';

const rest = new REST({ version: '10' }).setToken(config.token);

try {
  await rest.put(Routes.applicationCommands(config.clientId), {
    body: slashCommands.map((command) => command.data.toJSON()),
  });
  console.info(`[commands] Registered ${slashCommands.length} global slash command(s).`);
} catch (error) {
  console.error('[commands] Failed to register slash commands:', error);
  if (error instanceof DiscordAPIError && 'errors' in error.rawError) {
    console.dir(error.rawError.errors, { depth: null });
  }
  process.exitCode = 1;
}
