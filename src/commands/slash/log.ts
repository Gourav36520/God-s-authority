import { ChannelType, PermissionFlagsBits, SlashCommandBuilder, WebhookClient, type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type GuildMember, type TextChannel } from 'discord.js';
import { isServerOwner } from '../permissions/permissionService.js';
import { updateBotData, loadBotData } from '../storage/jsonStore.js';
import type { SlashCommand } from './types.js';
import { LOG_CATEGORIES, LOG_CHANNEL_NAMES, type LogCategory, type StoredLoggingWebhook } from '../../logging/types.js';

const CATEGORY_NAME = 'authority-logs';
const CATEGORY_MARKER = 'Managed GOD\'S AUTHORITY private logging category';
const CHANNEL_MARKER_PREFIX = 'GODS_AUTHORITY_LOG_CHANNEL:';

async function getBotMember(guild: Guild): Promise<GuildMember | null> {
  return guild.members.me ?? await guild.members.fetchMe().catch(() => null);
}

async function setConfig(guildId: string, update: (data: NonNullable<Awaited<ReturnType<typeof loadBotData>>['logging']>[string]) => void): Promise<void> {
  await updateBotData((data) => {
    data.logging ??= {};
    const current = (data.logging[guildId] ??= { channels: {}, enabled: {} });
    current.channels ??= {};
    current.enabled ??= {};
    update(current);
  });
}

async function setupGuildLogging(guild: Guild): Promise<{ created: string[]; reused: string[]; failed: string[]; complete: boolean }> {
  const created: string[] = []; const reused: string[] = []; const failed: string[] = [];
  const bot = await getBotMember(guild);
  const required = [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageWebhooks];
  if (!bot || required.some((permission) => !bot.permissions.has(permission))) {
    return { created, reused, failed: ['Bot requires Manage Channels, Manage Roles, and Manage Webhooks.'], complete: false };
  }
  const owner = await guild.members.fetch(guild.ownerId).catch(() => null);
  if (!owner) return { created, reused, failed: ['Could not verify the server owner for private-channel access.'], complete: false };

  const existingData = await loadBotData();
  let category = existingData.logging?.[guild.id]?.categoryId
    ? await guild.channels.fetch(existingData.logging[guild.id]!.categoryId!).catch(() => null)
    : null;
  if (!category || category.type !== ChannelType.GuildCategory) {
    try {
      category = await guild.channels.create({
        name: CATEGORY_NAME,
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: owner.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
          { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.ReadMessageHistory] },
        ],
        reason: CATEGORY_MARKER,
      });
      created.push(`category #${CATEGORY_NAME}`);
      await setConfig(guild.id, (logging) => { logging.categoryId = category!.id; });
    } catch {
      failed.push(`Could not create private category #${CATEGORY_NAME}.`);
      return { created, reused, failed, complete: false };
    }
  } else {
    reused.push(`category #${CATEGORY_NAME}`);
    try {
      await category.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false }, { reason: CATEGORY_MARKER });
      await category.permissionOverwrites.edit(owner, { ViewChannel: true, ReadMessageHistory: true }, { reason: CATEGORY_MARKER });
      await category.permissionOverwrites.edit(bot, { ViewChannel: true, SendMessages: true, EmbedLinks: true, ManageWebhooks: true, ReadMessageHistory: true }, { reason: CATEGORY_MARKER });
    } catch {
      failed.push(`Could not verify privacy permissions for #${CATEGORY_NAME}.`);
    }
  }
  if (category.type !== ChannelType.GuildCategory) return { created, reused, failed, complete: false };
  await setConfig(guild.id, (logging) => { logging.categoryId = category!.id; });

  let guildWebhooks;
  try { guildWebhooks = await guild.fetchWebhooks(); }
  catch { failed.push('Could not inspect guild webhooks; grant Manage Webhooks and retry.'); return { created, reused, failed, complete: false }; }

  for (const name of LOG_CATEGORIES) {
    const channelName = LOG_CHANNEL_NAMES[name];
    const marker = `${CHANNEL_MARKER_PREFIX}${name}`;
    const configData = await loadBotData();
    const storedId = configData.logging?.[guild.id]?.channels[name];
    let channel: GuildBasedChannel | null = storedId ? await guild.channels.fetch(storedId).catch(() => null) : null;
    if (!channel || !('parentId' in channel) || channel.parentId !== category.id) {
      const channels = await guild.channels.fetch().catch(() => null);
      channel = channels?.find((candidate) => candidate && candidate.parentId === category.id && candidate.topic === marker) ?? null;
    }
    if (!channel || channel.type !== ChannelType.GuildText || !('topic' in channel) || channel.topic !== marker) {
      try {
        channel = await guild.channels.create({ name: channelName, type: ChannelType.GuildText, parent: category.id, topic: marker, reason: 'Create a GOD\'S AUTHORITY logging destination' });
        created.push(`channel #${channelName}`);
      } catch {
        failed.push(`Could not create #${channelName}.`);
        continue;
      }
    } else reused.push(`channel #${channelName}`);
    const textChannel = channel as TextChannel;
    await setConfig(guild.id, (logging) => { logging.channels[name] = textChannel.id; });

    const latest = await loadBotData();
    const stored = latest.loggingWebhooks?.[guild.id]?.[name];
    let credential: StoredLoggingWebhook | undefined = stored;
    if (stored) {
      try {
        const candidate = new WebhookClient({ id: stored.id, token: stored.token });
        await candidate.fetch();
        credential = stored;
      } catch {
        credential = undefined;
      }
    }
    if (!credential) {
      const marked = guildWebhooks.find((hook) => hook.channelId === textChannel.id && hook.name === `God's Authority Logs • ${name}`);
      if (marked && !marked.token) {
        failed.push(`Webhook for #${channelName} exists but its credential is unavailable; no duplicate was created.`);
        continue;
      }
      try {
        const avatar = config.logoUrl ? await fetch(config.logoUrl).then(async (response) => response.ok ? Buffer.from(await response.arrayBuffer()) : undefined).catch(() => undefined) : undefined;
        const hook = await textChannel.createWebhook({ name: `God's Authority Logs • ${name}`, ...(avatar ? { avatar } : {}), reason: 'Create the dedicated GOD\'S AUTHORITY log webhook' });
        if (!hook.token) { failed.push(`Webhook created for #${channelName}, but Discord did not return its credential.`); continue; }
        credential = { id: hook.id, token: hook.token };
        created.push(`webhook for #${channelName}`);
        await updateBotData((data) => { data.loggingWebhooks ??= {}; (data.loggingWebhooks[guild.id] ??= {})[name] = credential!; });
      } catch {
        failed.push(`Could not create or store the webhook for #${channelName}.`);
        continue;
      }
    } else reused.push(`webhook for #${channelName}`);
    await updateBotData((data) => { data.loggingWebhooks ??= {}; (data.loggingWebhooks[guild.id] ??= {})[name] = credential!; });
  }

  const finalData = await loadBotData();
  const logging = finalData.logging?.[guild.id];
  const allReady = LOG_CATEGORIES.every((name) => logging?.channels[name] && finalData.loggingWebhooks?.[guild.id]?.[name]?.id && finalData.loggingWebhooks[guild.id]?.[name]?.token);
  if (allReady && failed.length === 0) {
    await setConfig(guild.id, (current) => { for (const name of LOG_CATEGORIES) current.enabled[name] = true; });
  }
  return { created, reused, failed, complete: Boolean(allReady && failed.length === 0) };
}

export const logCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('log').setDescription('Configure private GOD\'S AUTHORITY logging')
    .addSubcommand((subcommand) => subcommand.setName('setup').setDescription('Create or reuse private logging channels and webhooks')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const guild = interaction.guild;
    if (!guild) { await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true }); return; }
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member || (!isServerOwner(guild, member.id) && !member.permissions.has(PermissionFlagsBits.Administrator))) {
      await interaction.reply({ content: 'Only the server owner or an authorized administrator can set up logging.', ephemeral: true }); return;
    }
    await interaction.deferReply({ ephemeral: true });
    const result = await setupGuildLogging(guild);
    const lines = [result.complete ? 'Logging setup completed. All configured logging categories are enabled.' : 'Logging setup is incomplete. Categories remain disabled until all resources are ready.',
      ...(result.created.length ? [`Created: ${result.created.join(', ')}`] : []),
      ...(result.reused.length ? [`Reused: ${result.reused.join(', ')}`] : []),
      ...(result.failed.length ? [`Could not complete: ${result.failed.join(' ')}`] : []),
      'Webhook credentials are stored in the private, gitignored .data/bot-data.json file.'];
    await interaction.editReply(lines.join('\n'));
  },
};
