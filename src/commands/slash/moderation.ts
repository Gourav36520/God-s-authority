import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import type { SlashCommand } from './types.js';
import { hasCommandPermission, isServerOwner } from '../../permissions/permissionService.js';
import { updateBotData } from '../../storage/jsonStore.js';
import { notifyModeratedUser, respondWithModerationEmbed } from '../shared/moderationConfirmation.js';

const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;
const AUTO_TIMEOUT_MINUTES = 10;
const AUTO_TIMEOUT_WARNING_THRESHOLD = 3;
type ModerationAction = 'timeout' | 'warn' | 'kick' | 'ban';

async function getGuild(interaction: ChatInputCommandInteraction): Promise<Guild | null> {
  if (interaction.guild) return interaction.guild;
  await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
  return null;
}

async function getBotMember(interaction: ChatInputCommandInteraction, guild: Guild): Promise<GuildMember | null> {
  try {
    return guild.members.me ?? await guild.members.fetchMe();
  } catch (error) {
    console.error('[moderation] Could not fetch bot member:', error);
    await interaction.reply({ content: 'Could not verify the bot’s server role. Please try again.', ephemeral: true });
    return null;
  }
}

async function requireBotPermission(interaction: ChatInputCommandInteraction, botMember: GuildMember, permission: bigint): Promise<boolean> {
  if (botMember.permissions.has(permission)) return true;
  await interaction.reply({ content: 'The bot lacks the required server permission to do that.', ephemeral: true });
  return false;
}

async function getTargetMember(interaction: ChatInputCommandInteraction, guild: Guild, botMember: GuildMember): Promise<GuildMember | null> {
  const user = interaction.options.getUser('member', true);
  try {
    const member = await guild.members.fetch(user.id);
    if (member.id === guild.ownerId || botMember.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      await interaction.reply({ content: 'That member is not manageable because they are the server owner or their highest role is equal to or above the bot’s highest role.', ephemeral: true });
      return null;
    }
    return member;
  } catch (error) {
    console.error('[moderation] Could not fetch target member:', error);
    await interaction.reply({ content: 'That user is not a valid member of this server.', ephemeral: true });
    return null;
  }
}

async function isAuthorized(interaction: ChatInputCommandInteraction, guild: Guild, action: ModerationAction): Promise<boolean> {
  if (action === 'kick' || action === 'ban') {
    if (isServerOwner(guild, interaction.user.id)) return true;
    await interaction.reply({ content: 'Only the actual server owner can use this command.', ephemeral: true });
    return false;
  }
  try {
    const member = await guild.members.fetch(interaction.user.id);
    if (await hasCommandPermission(guild, member, action, { individualRoleOnly: true })) return true;
  } catch (error) {
    console.error(`[moderation] Could not verify /${action} permission:`, error);
  }
  await interaction.reply({ content: `Only the server owner or a role individually configured for /${action} can use this command.`, ephemeral: true });
  return false;
}

function getReason(interaction: ChatInputCommandInteraction): string | undefined {
  return interaction.options.getString('reason')?.trim() || undefined;
}

function getDurationLabel(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

async function executeTimeout(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = await getGuild(interaction);
  if (!guild || !await isAuthorized(interaction, guild, 'timeout')) return;
  const durationMinutes = interaction.options.getInteger('duration', true);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > MAX_TIMEOUT_MINUTES) {
    await interaction.reply({ content: `Duration must be between 1 and ${MAX_TIMEOUT_MINUTES} minutes (28 days).`, ephemeral: true }); return;
  }
  const botMember = await getBotMember(interaction, guild);
  if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ModerateMembers)) return;
  const target = await getTargetMember(interaction, guild, botMember);
  if (!target) return;
  const reason = getReason(interaction);
  try {
    await target.timeout(durationMinutes * 60_000, reason);
    const action = `Timeout ${getDurationLabel(durationMinutes)}`;
    const dmSent = await notifyModeratedUser(target.user, action, reason);
    await respondWithModerationEmbed(interaction, { member: `<@${target.id}>`, moderator: `<@${interaction.user.id}>`, action, reason, dmSent });
  } catch (error) {
    console.error('[moderation] Timeout failed:', error);
    await interaction.reply({ content: getApiErrorMessage(error, 'timeout this member'), ephemeral: true });
  }
}

async function executeWarning(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = await getGuild(interaction);
  if (!guild || !await isAuthorized(interaction, guild, 'warn')) return;
  const botMember = await getBotMember(interaction, guild);
  if (!botMember) return;
  const target = await getTargetMember(interaction, guild, botMember);
  if (!target) return;
  const reason = getReason(interaction) ?? 'No reason provided';
  let activeWarningCount = 0;
  try {
    await updateBotData((data) => {
      data.warnings ??= {};
      const guildWarnings = (data.warnings[guild.id] ??= {});
      const memberWarnings = (guildWarnings[target.id] ??= []);
      memberWarnings.push({ issuedBy: interaction.user.id, issuedAt: new Date().toISOString(), reason, active: true });
      activeWarningCount = memberWarnings.filter((warning) => warning.active).length;
    });
  } catch (error) {
    console.error('[moderation] Could not persist warning:', error);
    await interaction.reply({ content: 'The warning could not be saved, so no warning or timeout was issued.', ephemeral: true }); return;
  }

  let action = 'Warn';
  let notificationAction = 'Warn';
  if (activeWarningCount === AUTO_TIMEOUT_WARNING_THRESHOLD) {
    if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ content: `Warning saved. ${target} now has exactly 3 active warnings, but the bot lacks Moderate Members permission for the automatic 10-minute timeout.`, ephemeral: true }); return;
    }
    try {
      await target.timeout(AUTO_TIMEOUT_MINUTES * 60_000, 'Automatic timeout after exactly 3 active warnings');
      action = 'Warn (automatic timeout 10m)';
      notificationAction = action;
    } catch (error) {
      console.error('[moderation] Warning saved but automatic timeout failed:', error);
      await interaction.reply({ content: `Warning saved for ${target} (exactly 3 active warnings), but the automatic 10-minute timeout failed: ${getApiErrorMessage(error, 'apply the automatic timeout')}`, ephemeral: true }); return;
    }
  }
  const dmSent = await notifyModeratedUser(target.user, notificationAction, reason);
  await respondWithModerationEmbed(interaction, { member: `<@${target.id}>`, moderator: `<@${interaction.user.id}>`, action, reason, dmSent });
}

function getApiErrorMessage(error: unknown, action: string): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === 50013 || code === 50001) return `The bot lacks permission or role hierarchy to ${action}.`;
  return `Discord could not ${action}. Check the bot’s permissions and try again.`;
}

async function executeOwnerModeration(interaction: ChatInputCommandInteraction, action: 'kick' | 'ban'): Promise<void> {
  const guild = await getGuild(interaction);
  if (!guild || !await isAuthorized(interaction, guild, action)) return;
  const botMember = await getBotMember(interaction, guild);
  if (!botMember) return;
  const permission = action === 'kick' ? PermissionFlagsBits.KickMembers : PermissionFlagsBits.BanMembers;
  if (!await requireBotPermission(interaction, botMember, permission)) return;
  const target = await getTargetMember(interaction, guild, botMember);
  if (!target) return;
  const reason = getReason(interaction);
  try {
    if (action === 'kick') await target.kick(reason);
    else await target.ban({ reason });
    const label = action === 'kick' ? 'Kick' : 'Ban';
    const dmSent = await notifyModeratedUser(target.user, label, reason);
    await respondWithModerationEmbed(interaction, { member: `<@${target.id}>`, moderator: `<@${interaction.user.id}>`, action: label, reason, dmSent });
  } catch (error) {
    console.error(`[moderation] ${action} failed:`, error);
    await interaction.reply({ content: getApiErrorMessage(error, action === 'kick' ? 'kick this member' : 'ban this member'), ephemeral: true });
  }
}

function moderationCommand(action: ModerationAction): SlashCommand {
  const data = new SlashCommandBuilder()
    .setName(action)
    .setDescription(`${action.charAt(0).toUpperCase()}${action.slice(1)} a server member`)
    .setDMPermission(false)
    .addUserOption((option) => option.setName('member').setDescription('Member to moderate').setRequired(true));
  if (action === 'timeout') {
    data.addIntegerOption((option) => option.setName('duration').setDescription('Timeout duration in minutes (1–28 days)').setMinValue(1).setMaxValue(MAX_TIMEOUT_MINUTES).setRequired(true));
  }
  data.addStringOption((option) => option.setName('reason').setDescription('Reason (optional)').setMaxLength(512));
  return {
    data,
    async execute(interaction) {
      if (action === 'timeout') await executeTimeout(interaction);
      else if (action === 'warn') await executeWarning(interaction);
      else await executeOwnerModeration(interaction, action);
    },
  };
}

export const untimeoutModerationCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('untimeout').setDescription('Remove a member timeout').setDMPermission(false)
    .addUserOption((option) => option.setName('member').setDescription('Member to untimeout').setRequired(true)),
  async execute(interaction) {
    const guild = await getGuild(interaction);
    if (!guild || !await hasCommandPermission(guild, await guild.members.fetch(interaction.user.id), 'untimeout', { authorityLevelOnly: 'mod' })) {
      if (interaction.replied || interaction.deferred) return;
      await interaction.reply({ content: 'Only the server owner or Mod authority can use this command.', ephemeral: true }); return;
    }
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ModerateMembers)) return;
    const target = await getTargetMember(interaction, guild, botMember);
    if (!target) return;
    try {
      await target.timeout(null, `Timeout removed by ${interaction.user.tag}`);
      const dmSent = await notifyModeratedUser(target.user, 'Untimeout');
      await respondWithModerationEmbed(interaction, { member: `<@${target.id}>`, moderator: `<@${interaction.user.id}>`, action: 'Untimeout', dmSent });
    } catch (error) {
      console.error('[moderation] Untimeout failed:', error);
      await interaction.reply({ content: getApiErrorMessage(error, 'remove this member’s timeout'), ephemeral: true });
    }
  },
};

export const moderationCommands: SlashCommand[] = [
  moderationCommand('timeout'),
  moderationCommand('warn'),
  moderationCommand('kick'),
  moderationCommand('ban'),
];
