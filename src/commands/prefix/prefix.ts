import type { Message } from 'discord.js';
import { isServerOwner } from '../../permissions/permissionService.js';
import { updateBotData } from '../../storage/jsonStore.js';
import type { PrefixCommand } from './types.js';

const DEFAULT_PREFIX = '.';

export const prefixConfigurationCommand: PrefixCommand = {
  name: 'prefix',
  async execute(message: Message, args: string[]): Promise<void> {
    const guild = message.guild;
    if (!guild) return;

    if (args.length === 0) {
      await message.reply(`The current prefix is \\`${(await import('../../storage/jsonStore.js')).loadBotData().then((data) => data.guildConfigurations?.[guild.id]?.prefix ?? DEFAULT_PREFIX)}\\`.`);
      return;
    }

    if (!isServerOwner(guild, message.author.id)) {
      await message.reply('Only the actual server owner can change the prefix.');
      return;
    }

    const newPrefix = args[0];
    if (args.length !== 1 || !newPrefix || /\\s/.test(newPrefix) || newPrefix.length > 5) {
      await message.reply('The prefix must be 1–5 characters and cannot contain whitespace.');
      return;
    }

    await updateBotData((data) => {
      data.guildConfigurations ??= {};
      const configuration = (data.guildConfigurations[guild.id] ??= {});
      configuration.prefix = newPrefix;
    });

    await message.reply(`The prefix is now \\`${newPrefix}\\`.`);
  },
};
