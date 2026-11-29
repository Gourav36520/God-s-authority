import type { Message } from 'discord.js';
import type { PrefixCommand } from '../commands/prefix/types.js';

export async function handlePrefixMessage(
  message: Message,
  commands: readonly PrefixCommand[],
  prefix: string,
): Promise<void> {
  if (message.author.bot || !message.guild || !message.content.startsWith(prefix)) return;

  const [name, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!name) return;

  const command = commands.find(({ name: commandName }) => commandName === name.toLowerCase());
  if (!command) return;

  try {
    await command.execute(message, args);
  } catch (error) {
    console.error(`[prefix-command] Failed to execute .${name}:`, error);
    await message.reply('There was an error while running this command.').catch((replyError: unknown) => {
      console.error('[prefix-command] Could not send error reply:', replyError);
    });
  }
}
