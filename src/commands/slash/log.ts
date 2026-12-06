import { ChannelType, PermissionFlagsBits, SlashCommandBuilder, WebhookClient, type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type GuildMember, type PermissionOverwriteOptions, type TextChannel } from 'discord.js';
import { isServerOwner } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import type { SlashCommand } from './types.js';
import { LOG_CATEGORIES, LOG_CHANNEL_NAMES, type GuildLoggingConfig, type LogCategory, type StoredLoggingWebhook } from '../../logging/types.js';

const CATEGORY_NAME = 'authority-logs';
const CATEGORY_MARKER = 'Managed GOD\'S AUTHORITY private logging category';
const CHANNEL_MARKER_PREFIX = 'GODS_AUTHORITY_LOG_CHANNEL:';
const WEBHOOK_NAME_PREFIX = "God's Authority Logs • ";
const TEMPORARY_REPLY_MS = 5_000;

interface SetupResult {
  created: string[];
  reused: string[];
  failed: string[];
  complete: boolean;
}

function privateOverwrites(guild: Guild, owner: GuildMember, bot: GuildMember): PermissionOverwriteOptions[] {
  const denied = [PermissionFlagsBits.ViewChannel];
  return [
    { id: guild.roles.everyone.id, deny: denied },
    ...guild.roles.cache
      .filter((role) => role.id !== guild.roles.everyone.id)
      .map((role) => ({ id: role.id, deny: denied })),
    { id: owner.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
    { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageWebhooks] },
  ];
}

async function persistLogging(guildId: string, update: (logging: GuildLoggingConfig) => void): Promise<void> {
  await updateBotData((data) => {
    data.logging ??= {};
    const logging = (data.logging[guildId] ??= { channels: {}, enabled: {} });
    logging.channels ??= {};
    logging.enabled ??= {};
    update(logging);
  });
}

async function persistWebhook(guildId: string, category: LogCategory, credential: StoredLoggingWebhook): Promise<void> {
  await updateBotData((data) => {
    data.loggingWebhooks ??= {};
    (data.loggingWebhooks[guildId] ??= {})[category] = credential;
  });
}

async function findCategory(guild: Guild, storedId?: string) {
  const stored = storedId ? await guild.channels.fetch(storedId).catch(() => null) : null;
  if (stored?.type === ChannelType.GuildCategory) return stored;
  const channels = await guild.channels.fetch().catch(() => null);
  return channels?.find((channel) => channel.type === ChannelType.GuildCategory && channel.name === CATEGORY_NAME) ?? null;
}

async function findLogChannel(guild: Guild, categoryId: string, category: LogCategory, storedId?: string): Promise<TextChannel | null> {
  const stored = storedId ? await guild.channels.fetch(storedId).catch(() => null) : null;
  if (stored?.type === ChannelType.GuildText && stored.parentId === categoryId) return stored;
  const channels = await guild.channels.fetch().catch(() => null);
  const marker = `${CHANNEL_MARKER_PREFIX}${category}`;
  const found = channels?.find((channel) => channel.type === ChannelType.GuildText
    && channel.parentId === categoryId && channel.topic === marker);
  return found?.type === ChannelType.GuildText ? found : null;
}

async function setupGuildLogging(guild: Guild): Promise<SetupResult> {
  const result: SetupResult = { created: [], reused: [], failed: [], complete: false };
  const bot = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!bot || !bot.permissions.has(PermissionFlagsBits.ManageChannels) || !bot.permissions.has(PermissionFlagsBits.ManageWebhooks)) {
    result.failed.push('The bot needs Manage Channels and Manage Webhooks permissions.');
    return result;
  }
  await guild.roles.fetch();
  const owner = await guild.members.fetch(guild.ownerId).catch(() => null);
  if (!owner) {
    result.failed.push('Could not verify the server owner for private-channel access.');
    return result;
  }

  const existing = await loadBotData();
  let category = await findCategory(guild, existing.logging?.[guild.id]?.categoryId);
  const overwrites = privateOverwrites(guild, owner, bot);
  if (!category) {
    try {
      category = await guild.channels.create({
        name: CATEGORY_NAME,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites,
        reason: CATEGORY_MARKER,
      });
      result.created.push(`category ${CATEGORY_NAME}`);
    } catch {
      result.failed.push(`Could not create private category ${CATEGORY_NAME}.`);
      return result;
    }
  } else {
    result.reused.push(`category ${CATEGORY_NAME}`);
    try {
      await category.permissionOverwrites.set(overwrites, CATEGORY_MARKER);
    } catch {
      result.failed.push(`Could not verify privacy permissions for category ${CATEGORY_NAME}.`);
    }
  }
  await persistLogging(guild.id, (logging) => { logging.categoryId = category!.id; });

  let guildWebhooks;
  try {
    guildWebhooks = await guild.fetchWebhooks();
  } catch {
    result.failed.push('Could not inspect guild webhooks; check Manage Webhooks and retry.');
    return result;
  }

  for (const logCategory of LOG_CATEGORIES) {
    const channelName = LOG_CHANNEL_NAMES[logCategory];
    let channel = await findLogChannel(guild, category.id, logCategory, existing.logging?.[guild.id]?.channels[logCategory]);
    if (!channel) {
      try {
        channel = await guild.channels.create({
          name: channelName,
          type: ChannelType.GuildText,
          parent: category.id,
          topic: `${CHANNEL_MARKER_PREFIX}${logCategory}`,
          permissionOverwrites: overwrites,
          reason: 'Create a private GOD\'S AUTHORITY logging destination',
        });
        result.created.push(`channel #${channelName}`);
      } catch {
        result.failed.push(`Could not create #${channelName}.`);
        continue;
      }
    } else {
      result.reused.push(`channel #${channelName}`);
      try {
        await channel.permissionOverwrites.set(overwrites, 'Verify private logging-channel permissions');
      } catch {
        result.failed.push(`Could not verify privacy permissions for #${channelName}.`);
      }
    }
    await persistLogging(guild.id, (logging) => { logging.channels[logCategory] = channel!.id; });

    const latest = await loadBotData();
    const stored = latest.loggingWebhooks?.[guild.id]?.[logCategory];
    let credential: StoredLoggingWebhook | undefined;
    if (stored) {
      try {
        const client = new WebhookClient({ id: stored.id, token: stored.token });
        const webhook = await client.fetch();
        if (webhook.channelId === channel.id && webhook.guildId === guild.id) credential = stored;
        else client.destroy();
      } catch {
        credential = undefined;
      }
    }

    if (!credential) {
      const existingHook = guildWebhooks.find((hook) => hook.channelId === channel!.id && hook.name === `${WEBHOOK_NAME_PREFIX}${logCategory}`);
      if (existingHook) {
        result.failed.push(`A logging webhook already exists for #${channelName}, but its saved credential is unavailable; no duplicate was created.`);
        continue;
      }
      try {
        const webhook = await channel.createWebhook({
          name: `${WEBHOOK_NAME_PREFIX}${logCategory}`,
          reason: 'Create a dedicated GOD\'S AUTHORITY logging webhook',
        });
        if (!webhook.token) {
          result.failed.push(`Discord did not return credentials for the #${channelName} webhook.`);
          continue;
        }
        credential = { id: webhook.id, token: webhook.token };
        result.created.push(`webhook for #${channelName}`);
      } catch {
        result.failed.push(`Could not create the webhook for #${channelName}.`);
        continue;
      }
    } else {
      result.reused.push(`webhook for #${channelName}`);
    }
    await persistWebhook(guild.id, logCategory, credential);
  }

  const finalData = await loadBotData();
  const logging = finalData.logging?.[guild.id];
  const allReady = LOG_CATEGORIES.every((name) => logging?.channels[name]
    && finalData.loggingWebhooks?.[guild.id]?.[name]?.id
    && finalData.loggingWebhooks[guild.id]?.[name]?.token);
  if (allReady && result.failed.length === 0) {
    await persistLogging(guild.id, (current) => {
      for (const name of LOG_CATEGORIES) current.enabled[name] = true;
    });
    result.complete = true;
  }
  return result;
}

async function sendTemporaryResult(interaction: ChatInputCommandInteraction, content: string): Promise<void> {
  if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ ephemeral: true });
  await interaction.editReply(content);
  const timer = setTimeout(() => {
    void interaction.deleteReply().catch(() => console.warn('[responses] Could not delete a temporary interaction response.'));
  }, TEMPORARY_REPLY_MS);
  timer.unref?.();
}

export const logCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('log')
    .setDescription('Configure private GOD\'S AUTHORITY logging')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('setup')
      .setDescription('Create or reuse the private logging category, channels, and webhooks')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    if (!isServerOwner(guild, interaction.user.id)) {
      await interaction.reply({ content: 'Only the actual server owner can set up logging.', ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await setupGuildLogging(guild);
      const lines = [result.complete
        ? 'Logging setup completed. All seven logging channels and webhooks are configured.'
        : 'Logging setup is incomplete. Logging remains disabled until all channels and webhooks are ready.'];
      if (result.created.length) lines.push(`Created: ${result.created.join(', ')}`);
      if (result.reused.length) lines.push(`Reused: ${result.reused.join(', ')}`);
      if (result.failed.length) lines.push(`Could not complete: ${result.failed.join(' ')}`);
      lines.push('Webhook credentials are stored in the private, gitignored .data/bot-data.json file.');
      await sendTemporaryResult(interaction, lines.join('\n'));
    } catch (error) {
      console.error('[log-command] Logging setup failed:', error);
      await sendTemporaryResult(interaction, 'Logging setup failed. Check the bot permissions and try again.');
    }
  },
};
