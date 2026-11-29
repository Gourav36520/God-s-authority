import { REST, Routes } from 'discord.js';
import { config } from './config.js';
import { slashCommands } from './commands/slash/index.js';

const rest = new REST({ version: '10' }).setToken(config.token);

try {
  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: slashCommands.map((command) => command.data.toJSON()),
  });
  console.info(`[commands] Registered ${slashCommands.length} guild slash command(s).`);
} catch (error) {
  console.error('[commands] Failed to register slash commands:', error);
  process.exitCode = 1;
}
