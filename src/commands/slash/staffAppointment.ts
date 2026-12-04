import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import type { ChatInputCommandInteraction, Guild, GuildMember } from 'discord.js';
import type { SlashCommand } from './types.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import { notifyModeratedUser, respondWithModerationEmbed } from '../shared/moderationConfirmation.js';

async function getGuild(interaction: ChatInputCommandInteraction): Promise<Guild | null> {
  if (interaction.guild) return interaction.guild;
  await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
  return null;
}

async function getBotMember(interaction: ChatInputCommandInteraction, guild: Guild): Promise<GuildMember | null> {
  try {
    return guild.members.me ?? await guild.members.fetchMe();
  } catch (error) {
    console.error('[staff] Could not fetch bot member:', error);
    await interaction.reply({ content: 'Could not verify the bot’s server role. Please try again.', ephemeral: true });
    return null;
  }
}

export const staffAppointmentCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Staff appointment commands')
    .setDMPermission(false)
    .addSubcommandGroup((group) => group
      .setName('req')
      .setDescription('Staff appointment requests')
      .addSubcommand((subcommand) => subcommand
        .setName('add')
        .setDescription('Appoint a member as Staff')
        .addUserOption((option) => option.setName('member').setDescription('Member to appoint').setRequired(true)))),
  async execute(interaction) {
    const guild = await getGuild(interaction);
    if (!guild) return;

    let actor: GuildMember;
    try {
      actor = await guild.members.fetch(interaction.user.id);
    } catch (error) {
      console.error('[staff] Could not verify appointment permission:', error);
      await interaction.reply({ content: 'Could not verify your server permissions. Please try again.', ephemeral: true });
      return;
    }
    if (!await hasCommandPermission(guild, actor, 'staff', { individualRoleOnly: true })) {
      await interaction.reply({ content: 'Only the server owner or a role configured for Staff appointments can use this command.', ephemeral: true });
      return;
    }

    const targetUser = interaction.options.getUser('member', true);
    const data = await loadBotData();
    const staffRoleId = data.guildConfigurations?.[guild.id]?.authorityRoles?.staff;
    if (!staffRoleId) {
      await interaction.reply({ content: 'No Staff authority role is configured for this server.', ephemeral: true });
      return;
    }

    const botMember = await getBotMember(interaction, guild);
    if (!botMember) return;
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({ content: 'The bot needs the Manage Roles permission to appoint Staff.', ephemeral: true });
      return;
    }

    try {
      const [target, staffRole] = await Promise.all([
        guild.members.fetch(targetUser.id),
        guild.roles.fetch(staffRoleId),
      ]);
      if (!staffRole || staffRole.guild.id !== guild.id || target.guild.id !== guild.id) {
        await interaction.reply({ content: 'The selected member or configured Staff role is invalid.', ephemeral: true });
        return;
      }
      if (target.id === guild.ownerId
        || botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0
        || botMember.roles.highest.comparePositionTo(staffRole) <= 0
        || staffRole.managed
        || !staffRole.editable) {
        await interaction.reply({ content: 'The Staff role or target member is not manageable because of server role hierarchy.', ephemeral: true });
        return;
      }
      if (target.roles.cache.has(staffRole.id)) {
        await interaction.reply({ content: `${target} already has the Staff role.`, ephemeral: true });
        return;
      }

      await target.roles.add(staffRole, `Appointed by ${interaction.user.tag}`);
      await updateBotData((botData) => {
        botData.staffAppointments ??= {};
        const guildAppointments = (botData.staffAppointments[guild.id] ??= {});
        const appointments = (guildAppointments[target.id] ??= []);
        appointments.push({ appointedBy: interaction.user.id, appointedAt: new Date().toISOString(), roleId: staffRole.id });
      });

      const action = 'Staff appointment';
      const dmSent = await notifyModeratedUser(target.user, action);
      await respondWithModerationEmbed(interaction, {
        member: `<@${target.id}>`, moderator: `<@${interaction.user.id}>`, action, dmSent,
      });
    } catch (error) {
      console.error('[staff] Appointment failed:', error);
      await interaction.reply({ content: 'Could not validate the member or Staff role, or assign the role.', ephemeral: true });
    }
  },
};
