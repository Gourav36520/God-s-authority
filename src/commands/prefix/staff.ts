import { PermissionFlagsBits } from 'discord.js';
import type { Message } from 'discord.js';
import type { PrefixCommand } from './types.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import { notifyModeratedUser, replyWithModerationEmbed } from '../shared/moderationConfirmation.js';

export const staffCommand: PrefixCommand = {
  name: 'staff',
  async execute(message: Message, args: string[]): Promise<void> {
    const guild = message.guild;
    const actor = message.member;
    if (!guild || !actor) return;

    // Appointment access is independent of the Staff authority role being assigned.
    if (!await hasCommandPermission(guild, actor, 'staff', { individualRoleOnly: true })) {
      await message.reply('Only the server owner or a role configured for Staff appointments can use this command.');
      return;
    }

    const member = message.mentions.members?.first();
    if (args.length !== 1 || !member) {
      await message.reply('Usage: .staff @user');
      return;
    }

    const data = await loadBotData();
    const staffRoleId = data.guildConfigurations?.[guild.id]?.authorityRoles?.staff;
    if (!staffRoleId) {
      await message.reply('No Staff authority role is configured for this server.');
      return;
    }

    try {
      const botMember = guild.members.me ?? await guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await message.reply('The bot needs the Manage Roles permission to appoint Staff.');
        return;
      }
      const [fetchedMember, staffRole] = await Promise.all([
        guild.members.fetch(member.id),
        guild.roles.fetch(staffRoleId),
      ]);
      if (!staffRole || staffRole.guild.id !== guild.id || fetchedMember.guild.id !== guild.id) {
        await message.reply('The mentioned member or configured Staff role is invalid.');
        return;
      }
      if (fetchedMember.id === guild.ownerId
        || botMember.roles.highest.comparePositionTo(fetchedMember.roles.highest) <= 0
        || botMember.roles.highest.comparePositionTo(staffRole) <= 0
        || staffRole.managed
        || !staffRole.editable) {
        await message.reply('The Staff role or target member is not manageable because of server role hierarchy.');
        return;
      }
      if (fetchedMember.roles.cache.has(staffRole.id)) {
        await message.reply(`${fetchedMember} already has the Staff role.`);
        return;
      }

      await fetchedMember.roles.add(staffRole, `Appointed by ${message.author.tag}`);
      await updateBotData((botData) => {
        botData.staffAppointments ??= {};
        const guildAppointments = (botData.staffAppointments[guild.id] ??= {});
        const appointments = (guildAppointments[fetchedMember.id] ??= []);
        appointments.push({ appointedBy: message.author.id, appointedAt: new Date().toISOString(), roleId: staffRole.id });
      });

      const action = 'Staff appointment';
      const dmSent = await notifyModeratedUser(fetchedMember.user, action);
      await replyWithModerationEmbed(message, {
        member: `<@${fetchedMember.id}>`, moderator: `<@${message.author.id}>`, action, dmSent,
      });
    } catch (error) {
      console.error('[prefix-command] Failed to appoint staff:', error);
      await message.reply('Could not validate the member or Staff role, or assign the role.');
    }
  },
};
