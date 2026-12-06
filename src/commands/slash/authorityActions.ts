import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type VoiceBasedChannel,
} from 'discord.js';
import type { SlashCommand } from './types.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';
import { purgeMessages } from '../shared/purge.js';

async function getGuild(interaction: ChatInputCommandInteraction): Promise<Guild | null> {
  if (interaction.guild) return interaction.guild;
  await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
  return null;
}

async function requireAuthority(
  interaction: ChatInputCommandInteraction,
  level: 'admin' | 'mod',
  permission: string,
): Promise<Guild | null> {
  const guild = await getGuild(interaction);
  if (!guild) return null;
  try {
    const member = await guild.members.fetch(interaction.user.id);
    if (await hasCommandPermission(guild, member, permission, { authorityLevelOnly: level })) return guild;
  } catch (error) {
    console.error(`[${level}-command] Permission check failed:`, error);
  }
  await interaction.reply({ content: `Only the server owner, Whole, or ${level === 'admin' ? 'Admin' : 'Mod'} authority can use this command.`, ephemeral: true });
  return null;
}

async function getBotMember(interaction: ChatInputCommandInteraction, guild: Guild): Promise<GuildMember | null> {
  try {
    return guild.members.me ?? await guild.members.fetchMe();
  } catch (error) {
    console.error('[authority-command] Could not fetch bot member:', error);
    await interaction.reply({ content: 'Could not verify the bot’s permissions. Please try again.', ephemeral: true });
    return null;
  }
}

async function getManageableMember(
  interaction: ChatInputCommandInteraction,
  guild: Guild,
  botMember: GuildMember,
): Promise<GuildMember | null> {
  const user = interaction.options.getUser('member', true);
  try {
    const member = await guild.members.fetch(user.id);
    if (member.id === guild.ownerId || botMember.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      await interaction.reply({ content: 'That member is not manageable because they are the server owner or their highest role is equal to or above the bot’s highest role.', ephemeral: true });
      return null;
    }
    return member;
  } catch (error) {
    console.error('[authority-command] Could not fetch target member:', error);
    await interaction.reply({ content: 'That user is not a valid member of this server.', ephemeral: true });
    return null;
  }
}

async function requireBotPermission(
  interaction: ChatInputCommandInteraction,
  botMember: GuildMember,
  permission: bigint,
): Promise<boolean> {
  if (botMember.permissions.has(permission)) return true;
  await interaction.reply({ content: 'The bot lacks the required server permission.', ephemeral: true });
  return false;
}

function apiError(error: unknown, action: string): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return code === 50013 || code === 50001
    ? `The bot lacks permission to ${action}.`
    : `Discord could not ${action}. Check the bot’s permissions and try again.`;
}

function guildTextChannel(interaction: ChatInputCommandInteraction): GuildTextBasedChannel | null {
  const channel = interaction.channel;
  if (!channel || !channel.isTextBased() || channel.isDMBased() || !('bulkDelete' in channel)) return null;
  return channel as GuildTextBasedChannel;
}

const purgeCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('purge').setDescription('Bulk-delete recent messages').setDMPermission(false)
    .addIntegerOption((option) => option.setName('amount').setDescription('Number of messages to delete (1–100)').setMinValue(1).setMaxValue(100).setRequired(true)),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'admin', 'purge');
    if (!guild) return;
    const channel = guildTextChannel(interaction);
    if (!channel) {
      await interaction.reply({ content: 'Purge can only be used in a server text channel.', ephemeral: true });
      return;
    }
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ManageMessages)) return;
    const amount = interaction.options.getInteger('amount', true);
    try {
      const deleted = await purgeMessages(
        amount,
        (limit, before) => channel.messages.fetch({ limit, ...(before ? { before } : {}) }),
        (messages, filterOld) => channel.bulkDelete(messages, filterOld),
      );
      await interaction.reply({ content: `Deleted ${deleted} message(s).`, ephemeral: true });
    } catch (error) {
      console.error('[admin-command] Purge failed:', error);
      await interaction.reply({ content: apiError(error, 'bulk-delete messages'), ephemeral: true });
    }
  },
};

async function setChannelLock(interaction: ChatInputCommandInteraction, lock: boolean): Promise<void> {
  const guild = await requireAuthority(interaction, 'admin', lock ? 'lock' : 'unlock');
  if (!guild) return;
  const channel = interaction.channel;
  if (!channel || channel.isDMBased() || !('permissionOverwrites' in channel)) {
    await interaction.reply({ content: 'This command requires a guild channel with permission overwrites.', ephemeral: true });
    return;
  }
  const botMember = await getBotMember(interaction, guild);
  if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ManageChannels)) return;
  try {
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: lock ? false : null,
      SendMessagesInThreads: lock ? false : null,
      CreatePublicThreads: lock ? false : null,
      CreatePrivateThreads: lock ? false : null,
    });
    await interaction.reply({ content: `${channel} has been ${lock ? 'locked' : 'unlocked'}.`, ephemeral: true });
  } catch (error) {
    console.error(`[admin-command] ${lock ? 'Lock' : 'Unlock'} failed:`, error);
    await interaction.reply({ content: apiError(error, `${lock ? 'lock' : 'unlock'} this channel`), ephemeral: true });
  }
}

const lockCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('lock').setDescription('Lock the current channel').setDMPermission(false),
  execute(interaction) { return setChannelLock(interaction, true); },
};
const unlockCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('unlock').setDescription('Unlock the current channel').setDMPermission(false),
  execute(interaction) { return setChannelLock(interaction, false); },
};
const slowmodeCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('slowmode').setDescription('Configure the current channel slowmode').setDMPermission(false)
    .addIntegerOption((option) => option.setName('seconds').setDescription('Slowmode delay in seconds (0–21600)').setMinValue(0).setMaxValue(21600).setRequired(true)),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'admin', 'slowmode');
    if (!guild) return;
    const channel = interaction.channel;
    if (!channel || channel.isDMBased() || !('setRateLimitPerUser' in channel)) {
      await interaction.reply({ content: 'Slowmode can only be configured in a compatible server text channel.', ephemeral: true });
      return;
    }
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ManageChannels)) return;
    try {
      const seconds = interaction.options.getInteger('seconds', true);
      await channel.setRateLimitPerUser(seconds, `Configured by ${interaction.user.tag}`);
      await interaction.reply({ content: `Slowmode set to ${seconds} second(s).`, ephemeral: true });
    } catch (error) {
      console.error('[admin-command] Slowmode update failed:', error);
      await interaction.reply({ content: apiError(error, 'configure channel slowmode'), ephemeral: true });
    }
  },
};

const nickCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('nick').setDescription('Change a member nickname').setDMPermission(false)
    .addUserOption((option) => option.setName('member').setDescription('Member to update').setRequired(true))
    .addStringOption((option) => option.setName('nickname').setDescription('New nickname').setMaxLength(32).setRequired(true)),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'mod', 'nick');
    if (!guild) return;
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ManageNicknames)) return;
    const member = await getManageableMember(interaction, guild, botMember);
    if (!member) return;
    try {
      const nickname = interaction.options.getString('nickname', true);
      await member.setNickname(nickname || null, `Changed by ${interaction.user.tag}`);
      await interaction.reply({ content: `Updated ${member}’s nickname.`, ephemeral: true });
    } catch (error) {
      console.error('[mod-command] Nickname update failed:', error);
      await interaction.reply({ content: apiError(error, 'change this member’s nickname'), ephemeral: true });
    }
  },
};

const untimeoutCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('untimeout').setDescription('Remove a member timeout').setDMPermission(false)
    .addUserOption((option) => option.setName('member').setDescription('Member to untimeout').setRequired(true)),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'mod', 'untimeout');
    if (!guild) return;
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.ModerateMembers)) return;
    const member = await getManageableMember(interaction, guild, botMember);
    if (!member) return;
    try {
      await member.timeout(null, `Timeout removed by ${interaction.user.tag}`);
      await interaction.reply({ content: `Removed the timeout for ${member}.`, ephemeral: true });
    } catch (error) {
      console.error('[mod-command] Untimeout failed:', error);
      await interaction.reply({ content: apiError(error, 'remove this member’s timeout'), ephemeral: true });
    }
  },
};

const voicekickCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('voicekick').setDescription('Disconnect a member from voice').setDMPermission(false)
    .addUserOption((option) => option.setName('member').setDescription('Member to disconnect').setRequired(true)),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'mod', 'voicekick');
    if (!guild) return;
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.MoveMembers)) return;
    const member = await getManageableMember(interaction, guild, botMember);
    if (!member) return;
    if (!member.voice.channel) {
      await interaction.reply({ content: 'That member is not connected to a voice channel.', ephemeral: true });
      return;
    }
    try {
      await member.voice.disconnect(`Disconnected by ${interaction.user.tag}`);
      await interaction.reply({ content: `Disconnected ${member} from voice.`, ephemeral: true });
    } catch (error) {
      console.error('[mod-command] Voice disconnect failed:', error);
      await interaction.reply({ content: apiError(error, 'disconnect this member'), ephemeral: true });
    }
  },
};

const vcCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('vc').setDescription('Voice channel management').setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName('move').setDescription('Move a member to another voice channel')
      .addUserOption((option) => option.setName('member').setDescription('Member to move').setRequired(true))
      .addChannelOption((option) => option.setName('channel').setDescription('Destination voice channel').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))),
  async execute(interaction) {
    const guild = await requireAuthority(interaction, 'mod', 'vc move');
    if (!guild) return;
    const botMember = await getBotMember(interaction, guild);
    if (!botMember || !await requireBotPermission(interaction, botMember, PermissionFlagsBits.MoveMembers)) return;
    const member = await getManageableMember(interaction, guild, botMember);
    if (!member) return;
    const destination = interaction.options.getChannel('channel', true);
    if (!destination.isVoiceBased()) {
      await interaction.reply({ content: 'The destination must be a voice channel in this server.', ephemeral: true });
      return;
    }
    if (destination.guild.id !== guild.id || !member.voice.channel) {
      await interaction.reply({ content: !member.voice.channel ? 'That member is not connected to voice.' : 'The destination must be a voice channel in this server.', ephemeral: true });
      return;
    }
    try {
      await member.voice.setChannel(destination as VoiceBasedChannel, `Moved by ${interaction.user.tag}`);
      await interaction.reply({ content: `Moved ${member} to ${destination}.`, ephemeral: true });
    } catch (error) {
      console.error('[mod-command] Voice move failed:', error);
      await interaction.reply({ content: apiError(error, 'move this member'), ephemeral: true });
    }
  },
};

export const authorityActionCommands: SlashCommand[] = [purgeCommand, lockCommand, unlockCommand, slowmodeCommand, nickCommand, untimeoutCommand, voicekickCommand, vcCommand];
