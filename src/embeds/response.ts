import {
  EmbedBuilder,
  PermissionFlagsBits,
  WebhookClient,
  type APIEmbed,
  type ChatInputCommandInteraction,
  type GuildTextBasedChannel,
  type InteractionReplyOptions,
  type Message,
  type MessageCreateOptions,
  type MessageReplyOptions,
  type User,
} from 'discord.js';
import { config } from '../config.js';
import { loadBotData, updateBotData } from '../storage/jsonStore.js';

const BRAND = "GOD'S AUTHORITY";
const ACCENT = 0xd4af37;
const DIVIDER = '<a:divider:1578351795066114059>';
const LOGO_URL = config.logoUrl;
const DELETE_AFTER_MS = 5_000;
const FOOTER = 'Developed by: @gourav.s.';
const WEBHOOK_NAME = BRAND;

type StoredWebhook = { id: string; token: string };
let logoBufferPromise: Promise<Buffer | undefined> | undefined;
const webhookClients = new Map<string, WebhookClient>();
const webhookSetup = new Map<string, Promise<WebhookClient | undefined>>();
const brandedMessages = new WeakSet<Message>();
const brandedInteractions = new WeakSet<ChatInputCommandInteraction>();
const brandedChannels = new WeakSet<object>();

function responseKind(text: string): { emoji: string; kind: 'success' | 'failure' | 'warning' | 'information' } {
  const value = text.toLowerCase();
  if (/\b(warn|warning|caution|try again|review manually)\b/.test(value)) return { emoji: '⚠️', kind: 'warning' };
  if (/\b(could not|cannot|can't|invalid|failed|failure|error|lacks|no permission|not manageable|not available|not configured|only the|you do not have|does not have|already has|not connected|must be)\b/.test(value)) {
    return { emoji: '☒', kind: 'failure' };
  }
  if (/\b(configured|added|removed|created|deleted|appointed|updated|moved|disconnected|locked|unlocked|set to|is now|has been)\b/.test(value)) {
    return { emoji: '☑️', kind: 'success' };
  }
  return { emoji: '▣', kind: 'information' };
}

function normalizedDescription(value: string): string {
  return value
    .split('\n')
    .filter((line) => !/^\s*[━─═—-]{3,}\s*$/.test(line))
    .join('\n')
    .replaceAll(DIVIDER, '')
    .trim();
}

function responseIndicator(text: string): string | undefined {
  return text.match(/☑️|☒|⚠️|▣/u)?.[0];
}

function brandEmbeds(content?: string, embeds: readonly (APIEmbed | EmbedBuilder)[] = []): EmbedBuilder[] {
  if (embeds.length > 0) {
    return embeds.map((source) => {
      const data = source instanceof EmbedBuilder ? source.toJSON() : source;
      const embed = new EmbedBuilder(data)
        .setColor(ACCENT)
        .setAuthor({ name: BRAND, ...(LOGO_URL ? { iconURL: LOGO_URL } : {}) })
        .setFooter({ text: FOOTER });
      const description = normalizedDescription(data.description ?? content ?? '');
      if (description) {
        const existingIndicator = responseIndicator(description);
        const body = description.replace(/☑️|☒|⚠️|▣/gu, '').trim();
        const emoji = existingIndicator ?? responseKind(body || description).emoji;
        embed.setDescription(`${DIVIDER}\n${emoji}${body ? ` ${body}` : ''}\n${DIVIDER}`);
      }
      return embed;
    });
  }

  const text = normalizedDescription(content ?? '');
  const { emoji } = responseKind(text);
  return [new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(BRAND)
    .setAuthor({ name: BRAND, ...(LOGO_URL ? { iconURL: LOGO_URL } : {}) })
    .setDescription(`${DIVIDER}\n${emoji}${text ? ` ${text}` : ''}\n${DIVIDER}`)
    .setFooter({ text: FOOTER })];
}

function hasPersistentComponents(options: { components?: readonly unknown[] }): boolean {
  return Boolean(options.components?.length);
}

function scheduleMessageDeletion(message: Message): void {
  const timer = setTimeout(() => {
    void message.delete().catch(() => {
      console.warn('[responses] Could not delete a temporary response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
}

function scheduleWebhookMessageDeletion(webhook: WebhookClient, messageId: string): void {
  const timer = setTimeout(() => {
    void webhook.deleteMessage(messageId).catch(() => {
      console.warn('[responses] Could not delete a temporary webhook response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
}

function scheduleInteractionDeletion(interaction: ChatInputCommandInteraction): void {
  const timer = setTimeout(() => {
    void interaction.deleteReply().catch(() => {
      console.warn('[responses] Could not delete a temporary interaction response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
}

async function getLogoBuffer(): Promise<Buffer | undefined> {
  if (!LOGO_URL) return undefined;
  logoBufferPromise ??= fetch(LOGO_URL)
    .then(async (response) => response.ok ? Buffer.from(await response.arrayBuffer()) : undefined)
    .catch(() => undefined);
  return logoBufferPromise;
}

function webhookKey(guildId: string, channelId: string): string {
  return `${guildId}:${channelId}`;
}

async function setupWebhook(channel: GuildTextBasedChannel): Promise<WebhookClient | undefined> {
  const guild = channel.guild;
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissionsIn(channel).has(PermissionFlagsBits.ManageWebhooks)) return undefined;

  const key = webhookKey(guild.id, channel.id);
  const storedData = await loadBotData();
  const stored = storedData.webhooks?.[guild.id]?.[channel.id];
  if (stored) {
    try {
      const client = new WebhookClient({ id: stored.id, token: stored.token });
      webhookClients.set(key, client);
      return client;
    } catch {
      // A stale local credential is refreshed from Discord below; never log webhook secrets.
    }
  }

  let available;
  try {
    available = await guild.fetchWebhooks();
  } catch {
    return undefined;
  }

  // Prefer the previously stored webhook ID; only then fall back to a named channel webhook.
  const existing = available.find((candidate) => candidate.id === stored?.id)
    ?? available.find((candidate) => candidate.name === WEBHOOK_NAME && candidate.channelId === channel.id);
  let webhook = existing;
  if (!webhook) {
    const avatar = await getLogoBuffer();
    try {
      webhook = await channel.createWebhook({
        name: WEBHOOK_NAME,
        ...(avatar ? { avatar } : {}),
        reason: 'Create the shared GOD\'S AUTHORITY response webhook',
      });
    } catch {
      return undefined;
    }
  } else {
    const avatar = await getLogoBuffer();
    if (avatar && webhook.token) {
      try {
        webhook = await webhook.edit({ name: WEBHOOK_NAME, avatar });
      } catch {
        // Message delivery still applies the configured logo as the webhook avatar.
      }
    }
  }

  // Do not create a duplicate if an existing webhook's token is unavailable to this bot.
  if (!webhook.token) return undefined;
  const credential: StoredWebhook = { id: webhook.id, token: webhook.token };
  await updateBotData((data) => {
    data.webhooks ??= {};
    (data.webhooks[guild.id] ??= {})[channel.id] = credential;
  });

  const client = new WebhookClient({ id: credential.id, token: credential.token });
  webhookClients.set(key, client);
  return client;
}

async function getWebhook(channel: GuildTextBasedChannel, forceRefresh = false): Promise<WebhookClient | undefined> {
  const key = webhookKey(channel.guild.id, channel.id);
  if (forceRefresh) webhookClients.delete(key);
  const cached = webhookClients.get(key);
  if (cached) return cached;

  let setup = webhookSetup.get(key);
  if (!setup) {
    setup = setupWebhook(channel).catch(() => undefined);
    webhookSetup.set(key, setup);
  }
  try {
    return await setup;
  } finally {
    webhookSetup.delete(key);
  }
}

async function invalidateStoredWebhook(channel: GuildTextBasedChannel): Promise<void> {
  const key = webhookKey(channel.guild.id, channel.id);
  webhookClients.delete(key);
  webhookSetup.delete(key);
  await updateBotData((data) => {
    const guildWebhooks = data.webhooks?.[channel.guild.id];
    if (!guildWebhooks) return;
    delete guildWebhooks[channel.id];
    if (Object.keys(guildWebhooks).length === 0) delete data.webhooks![channel.guild.id];
    if (Object.keys(data.webhooks ?? {}).length === 0) delete data.webhooks;
  });
}

function isDefinitiveInvalidWebhook(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const status = 'status' in error ? error.status : undefined;
  // Discord's Unknown Webhook (10015) and Invalid Webhook Token (50027) are
  // rejected before delivery, so refreshing and retrying cannot duplicate a message.
  return code === 10015 || code === 50027 || status === 401;
}

function webhookPayload(
  embeds: EmbedBuilder[],
  options: { allowedMentions?: MessageCreateOptions['allowedMentions']; files?: MessageCreateOptions['files'] },
) {
  return {
    username: WEBHOOK_NAME,
    ...(LOGO_URL ? { avatarURL: LOGO_URL } : {}),
    embeds,
    ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {}),
    ...(options.files ? { files: options.files } : {}),
  };
}

async function sendPublicResponse(
  channel: GuildTextBasedChannel,
  embeds: EmbedBuilder[],
  options: { allowedMentions?: MessageCreateOptions['allowedMentions']; files?: MessageCreateOptions['files'] },
  fallback: () => Promise<Message>,
): Promise<Message> {
  let webhook = await getWebhook(channel);
  if (!webhook) return fallback();

  try {
    const sent = await webhook.send(webhookPayload(embeds, options));
    scheduleWebhookMessageDeletion(webhook, sent.id);
    return sent;
  } catch (error) {
    if (isDefinitiveInvalidWebhook(error)) {
      await invalidateStoredWebhook(channel);
      webhook = await getWebhook(channel, true);
      if (!webhook) return fallback();
      try {
        // Retry only after Discord explicitly rejected the old credential before sending.
        const sent = await webhook.send(webhookPayload(embeds, options));
        scheduleWebhookMessageDeletion(webhook, sent.id);
        return sent;
      } catch (refreshError) {
        console.warn('[responses] Refreshed webhook delivery failed; response was not retried to avoid duplicates.');
        throw new Error('Branded webhook delivery failed.', { cause: refreshError });
      }
    }

    // Never retry an ambiguous webhook failure through another transport: Discord may already have accepted it.
    console.warn('[responses] Webhook delivery failed; response was not retried to avoid duplicates.');
    throw new Error('Branded webhook delivery failed.', { cause: error });
  }
}

export async function sendBrandedDirectMessage(user: User, content: string): Promise<Message> {
  const [embed] = brandEmbeds(content);
  const sent = await user.send({ embeds: [embed!] });
  scheduleMessageDeletion(sent);
  return sent;
}

export function installMessageResponseBranding(message: Message): void {
  if (brandedMessages.has(message) || message.author.bot || !message.guild) return;
  brandedMessages.add(message);
  const originalReply = message.reply.bind(message);
  const channel = message.channel;

  Object.defineProperty(message, 'reply', {
    configurable: true,
    value: async (input: string | MessageReplyOptions): Promise<Message> => {
      const options: MessageReplyOptions = typeof input === 'string' ? { content: input } : input;
      const embeds = brandEmbeds(options.content, options.embeds);
      const persistent = hasPersistentComponents(options);

      if (!persistent && 'createWebhook' in channel && typeof channel.createWebhook === 'function') {
        return sendPublicResponse(channel as GuildTextBasedChannel, embeds, options, () => originalReply({ ...options, content: undefined, embeds }));
      }

      // Preserve all reply options and components for persistent interactive panels.
      const sent = await originalReply({ ...options, content: undefined, embeds });
      if (!persistent) scheduleMessageDeletion(sent);
      return sent;
    },
  });

  // Prefix commands may call channel.send() directly rather than message.reply().
  // Intercept it for this command channel so public responses share branding and cleanup.
  if (!brandedChannels.has(channel)) {
    brandedChannels.add(channel);
    const originalSend = channel.send.bind(channel);
    Object.defineProperty(channel, 'send', {
      configurable: true,
      value: async (input: string | MessageCreateOptions): Promise<Message> => {
        const options: MessageCreateOptions = typeof input === 'string' ? { content: input } : input;
        const embeds = brandEmbeds(options.content, options.embeds);
        const persistent = hasPersistentComponents(options);
        if (!persistent && 'createWebhook' in channel && typeof channel.createWebhook === 'function') {
          return sendPublicResponse(channel as GuildTextBasedChannel, embeds, options, () => originalSend({ ...options, content: undefined, embeds }));
        }
        const sent = await originalSend({ ...options, content: undefined, embeds });
        if (!persistent) scheduleMessageDeletion(sent);
        return sent;
      },
    });
  }
}

function brandedInteractionOptions(input: string | InteractionReplyOptions): InteractionReplyOptions {
  const options: InteractionReplyOptions = typeof input === 'string' ? { content: input } : input;
  return {
    ...options,
    content: undefined,
    embeds: brandEmbeds(options.content, options.embeds),
  };
}

export function installInteractionResponseBranding(interaction: ChatInputCommandInteraction): void {
  if (brandedInteractions.has(interaction)) return;
  brandedInteractions.add(interaction);

  const originalReply = interaction.reply.bind(interaction);
  Object.defineProperty(interaction, 'reply', {
    configurable: true,
    value: async (input: string | InteractionReplyOptions): Promise<Awaited<ReturnType<ChatInputCommandInteraction['reply']>>> => {
      const options = brandedInteractionOptions(input);
      const response = await originalReply(options);
      if (!hasPersistentComponents(options)) scheduleInteractionDeletion(interaction);
      return response;
    },
  });

  const originalFollowUp = interaction.followUp.bind(interaction);
  Object.defineProperty(interaction, 'followUp', {
    configurable: true,
    value: async (input: string | InteractionReplyOptions): Promise<Message> => {
      const options = brandedInteractionOptions(input);
      const sent = await originalFollowUp(options);
      if (!hasPersistentComponents(options)) scheduleMessageDeletion(sent);
      return sent;
    },
  });

  const originalEditReply = interaction.editReply.bind(interaction);
  Object.defineProperty(interaction, 'editReply', {
    configurable: true,
    value: async (input: string | InteractionReplyOptions): Promise<Message> => {
      const options = brandedInteractionOptions(input);
      const sent = await originalEditReply(options);
      if (!hasPersistentComponents(options)) scheduleInteractionDeletion(interaction);
      return sent;
    },
  });
}
