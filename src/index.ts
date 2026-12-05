import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { config } from './config.js';
import { handleInteraction } from './handlers/slashCommandHandler.js';
import { handlePrefixMessage } from './handlers/prefixCommandHandler.js';
import { prefixCommands } from './commands/prefix/index.js';
import { slashCommands } from './commands/slash/index.js';
import { loggingService } from './logging/service.js';
import { registerLoggingHandlers } from './logging/handlers.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.User],
});

loggingService.init(client);
registerLoggingHandlers(client);

client.once('ready', (readyClient) => {
  console.info(`[startup] Logged in as ${readyClient.user.tag}`);
});

client.on('interactionCreate', async (interaction) => {
  try { await handleInteraction(interaction, slashCommands); }
  catch (error) { console.error('[slash-command] Unhandled interaction error:', error); }
});
client.on('messageCreate', async (message) => {
  try { await handlePrefixMessage(message, prefixCommands); }
  catch (error) { console.error('[prefix-command] Unhandled message error:', error); }
});
client.on('error', (error) => console.error('[discord] Client error:', error));
process.on('unhandledRejection', (reason) => console.error('[process] Unhandled promise rejection:', reason));
process.on('uncaughtException', (error) => { console.error('[process] Uncaught exception:', error); process.exitCode = 1; });
console.info('[startup] Connecting to Discord…');
client.login(config.token).catch((error: unknown) => { console.error('[startup] Failed to connect to Discord:', error); process.exitCode = 1; });
