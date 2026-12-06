import {
  EmbedBuilder,
  WebhookClient,
  type APIEmbed,
  type ChatInputCommandInteraction,
  type InteractionReplyOptions,
  type JSONEncodable,
  type Message,
  type MessageReplyOptions,
  type User,
} from 'discord.js';
import { config } from '../config.js';

const BRAND = "GOD'S AUTHORITY";
const ACCENT = 0xd4af37;
const DIVIDER = '<a:divider:1578351795066114059>';
const LOGO_URL = config.logoUrl;
const DELETE_AFTER_MS = 5_000;
const FOOTER = 'Developed by: @gourav.s.';

type EmbedInput = APIEmbed | JSONEncodable<APIEmbed>;

let webhookClient: WebhookClient | undefined;
let webhookChecked = false;
const brandedMessages = new WeakSet<Message>();
const brandedInteractions = new WeakSet<ChatInputCommandInteraction>();

function getWebhook(): WebhookClient | undefined {
  if (webhookChecked) return webhookClient;
  webhookChecked = true;
  if (!config.webhookUrl) return undefined;
  try {
    webhookClient = new WebhookClient({ url: config.webhookUrl });
  } catch {
    // Never log a webhook URL or token. A normal branded bot message is the safe fallback.
    console.warn('[embeds] Webhook configuration is invalid; using the bot account.');
  }
  return webhookClient;
}

function responseKind(text: string): { emoji: string; kind: 'success' | 'failure' | 'warning' | 'information' } {
  const value = text.toLowerCase();
  if (/\b(warn|warning|caution|try again|review manually)\b/.test(value)) return { emoji: '⚠️', kind: 'warning' };
  if (/\b(could not|cannot|can't|invalid|failed|failure|error|lacks|no permission|not manageable|not available|not configured|only the|you do not have|does not have|already has|not connected|must be|cannot use|not found|not valid)\b/.test(value)) {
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

function embedData(source: EmbedInput): APIEmbed {
  if ('toJSON' in source && typeof source.toJSON === 'function') {
    return source.toJSON() as APIEmbed;
  }
  return source as APIEmbed;
}

function brandEmbeds(content?: string, embeds: readonly EmbedInput[] = []): EmbedBuilder[] {
  if (embeds.length > 0) {
    return embeds.map((source) => {
      const data = embedData(source);
      const embed = new EmbedBuilder(data).setColor(ACCENT).setAuthor({ name: BRAND, ...(LOGO_URL ? { iconURL: LOGO_URL } : {}) }).setFooter({ text: FOOTER });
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
      console.warn('[embeds] Could not delete a temporary response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
}

function scheduleWebhookDeletion(webhook: WebhookClient, messageId: string): void {
  const timer = setTimeout(() => {
    void webhook.deleteMessage(messageId).catch(() => {
      console.warn('[embeds] Could not delete a temporary response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
}

function scheduleInteractionDeletion(interaction: ChatInputCommandInteraction): void {
  const timer = setTimeout(() => {
    void interaction.deleteReply().catch(() => {
      console.warn('[embeds] Could not delete a temporary interaction response.');
    });
  }, DELETE_AFTER_MS);
  timer.unref?.();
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

  Object.defineProperty(message, 'reply', {
    configurable: true,
    value: async (input: string | MessageReplyOptions) => {
      const options: MessageReplyOptions = typeof input === 'string' ? { content: input } : input;
      const embeds = brandEmbeds(options.content, options.embeds);
      const persistent = hasPersistentComponents(options);
      if (!persistent) {
        const webhook = getWebhook();
        if (webhook) {
          try {
            const sent = await webhook.send({
              username: BRAND,
              ...(config.logoUrl ? { avatarURL: config.logoUrl } : {}),
              embeds,
              ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {}),
            });
            scheduleWebhookDeletion(webhook, sent.id);
            return sent;
          } catch {
            // Avoid logging errors that might contain the configured webhook URL.
            console.warn('[embeds] Webhook delivery failed; using the bot account.');
          }
        }
      }

      const sent = await originalReply({ embeds, ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {}), ...(persistent ? { components: options.components } : {}) });
      if (!persistent) scheduleMessageDeletion(sent);
      return sent;
    },
  });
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
}
