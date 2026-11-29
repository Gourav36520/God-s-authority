import type { Message } from 'discord.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';
import { loadBotData, type StaffAppointment } from '../../storage/jsonStore.js';
import type { PrefixCommand } from './types.js';

export const manageCommand: PrefixCommand = {
  name: 'manage',
  async execute(message: Message, args: string[]): Promise<void> {
    const guild = message.guild;
    const member = message.member;
    if (!guild || !member) return;

    const target = message.mentions.members?.first();
    if (args.length > 1 || (args.length === 1 && !target)) {
      await message.reply('Usage: .manage [@user]');
      return;
    }

    const isLookingUpAnotherMember = Boolean(target);
    const permitted = isLookingUpAnotherMember
      ? await hasCommandPermission(guild, member, 'manage', { authorityLevelOnly: 'manager' })
      : await hasCommandPermission(guild, member, 'manage');
    if (!permitted) {
      await message.reply(isLookingUpAnotherMember
        ? 'Only a Manager or the actual server owner can view another member’s appointments.'
        : 'You do not have permission to view staff appointment records.');
      return;
    }

    const viewedMember = target ?? member;
    const data = await loadBotData();
    const appointments = data.staffAppointments?.[guild.id]?.[viewedMember.id] ?? [];
    if (appointments.length === 0) {
      await message.reply(`${viewedMember.id === message.author.id ? 'You have' : `${viewedMember} has`} no staff appointment records.`);
      return;
    }

    const history = appointments.map((appointment: StaffAppointment, index: number) => {
      const timestamp = Math.floor(new Date(appointment.appointedAt).getTime() / 1000);
      return `${index + 1}. <@${viewedMember.id}> appointed by <@${appointment.appointedBy}> on <t:${timestamp}:F> (role <@&${appointment.roleId}>)`;
    });
    await message.reply(`Staff appointment history for ${viewedMember}:\n${history.join('\n')}`);
  },
};
