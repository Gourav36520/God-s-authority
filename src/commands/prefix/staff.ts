import type { Message } from 'discord.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import type { PrefixCommand } from './types.js';

export const staffCommand: PrefixCommand = {
  name: 'staff',
  async execute(message: Message, args: string[]): Promise<void> {
    const guild = message.guild;
    if (!guild) return;

    const member = message.mentions.members?.first();
    if (args.length !== 1 || !member) {
      await message.reply('Usage: .staff @user');
      return;
    }

    if (!await hasCommandPermission(guild, message.member!, 'staff', { individualRoleOnly: true })) {
      await message.reply('You do not have permission to appoint staff.');
      return;
    }

    const data = await loadBotData();
    const staffRoleId = data.guildConfigurations?.[guild.id]?.authorityRoles?.staff;
    if (!staffRoleId) {
      await message.reply('No Staff authority role is configured for this server.');
      return;
    }

    try {
      const [fetchedMember, staffRole] = await Promise.all([
        guild.members.fetch(member.id),
        guild.roles.fetch(staffRoleId),
      ]);
      if (!staffRole || staffRole.guild.id !== guild.id || fetchedMember.guild.id !== guild.id) {
        await message.reply('The mentioned member or configured Staff role is invalid.');
        return;
      }
      if (fetchedMember.roles.cache.has(staffRole.id)) {
        await message.reply(`${fetchedMember} already has the Staff role.`);
        return;
      }

      await fetchedMember.roles.add(staffRole);
      await updateBotData((botData) => {
        botData.staffAppointments ??= {};
        const guildAppointments = (botData.staffAppointments[guild.id] ??= {});
        const appointments = (guildAppointments[fetchedMember.id] ??= []);
        appointments.push({
          appointedBy: message.author.id,
          appointedAt: new Date().toISOString(),
          roleId: staffRole.id,
        });
      });

      await message.reply(`Appointed ${fetchedMember} as Staff.`);
    } catch (error) {
      console.error('[prefix-command] Failed to appoint staff:', error);
      await message.reply('Could not validate the member or Staff role, or assign the role.');
    }
  },
};
