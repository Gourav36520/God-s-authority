import { DiscordAPIError, REST, Routes } from 'discord.js';
import { config } from './config.js';
import { slashCommands } from './commands/slash/index.js';

const rest = new REST({ version: '10' }).setToken(config.token);
const commandPayload = slashCommands.map((command) => command.data.toJSON());

try {
  await rest.put(Routes.applicationCommands(config.clientId), {
    body: commandPayload,
  });
  console.info(`[commands] Registered ${slashCommands.length} global slash command(s).`);
} catch (error) {
  console.error('[commands] Failed to register slash commands:', error);
  if (error instanceof DiscordAPIError && error.rawError.errors) {
    const validationErrors = error.rawError.errors;
    const details: Array<{
      commandIndex: number;
      commandName: string | undefined;
      fieldPath: string;
      errors: unknown;
    }> = [];

    const collectValidationDetails = (value: unknown, path: string[] = []): void => {
      if (typeof value !== 'object' || value === null) return;
      if ('_errors' in value) {
        const commandIndex = Number(path[0]);
        if (Number.isInteger(commandIndex) && path[0] !== undefined) {
          details.push({
            commandIndex,
            commandName: commandPayload[commandIndex]?.name,
            fieldPath: path.slice(1).join('.') || '(command)',
            errors: value._errors,
          });
        }
      }
      for (const [key, nestedValue] of Object.entries(value)) {
        if (key !== '_errors') collectValidationDetails(nestedValue, [...path, key]);
      }
    };

    collectValidationDetails(validationErrors);
    console.error('[commands] Discord validation errors (JSON):');
    console.error(JSON.stringify({ validationErrors, details }, null, 2));
  }
  process.exitCode = 1;
}
