import type { Message } from 'discord.js';
import { loadBotData } from '../storage/jsonStore.js';
import type { PrefixCommand } from '../commands/prefix/types.js';
import { installMessageResponseBranding } from '../embeds/response.js';

const DEFAULT_PREFIX = '.';

export async function handlePrefixMessage(
  message: Message,
  commands: readonly PrefixCommand[],
): Promise<void> {
  if (message.author.bot || !message.guild) return;
  installMessageResponseBranding(message);

  const data = await loadBotData();
  const prefix = data.guildConfigurations?.[message.guild.id]?.prefix ?? DEFAULT_PREFIX;
  if (!message.content.startsWith(prefix)) return;

  const [name, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!name) return;

  const command = commands.find(({ name: commandName }) => commandName === name.toLowerCase());
  if (!command) return;

  try {
    await command.execute(message, args);
  } catch (error) {
    console.error(`[prefix-command] Failed to execute ${prefix}${name}:`, error);
    await message.reply('There was an error while running this command.').catch((replyError: unknown) => {
      console.error('[prefix-command] Could not send error reply:', replyError);
    });
  }
}
