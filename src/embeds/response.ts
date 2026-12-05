import {
  EmbedBuilder,
  type APIEmbed,
  type ChatInputCommandInteraction,
  type InteractionReplyOptions,
  type Message,
  type MessageCreateOptions,
  type MessageReplyOptions,
  type User,
} from 'discord.js';
import { config } from '../config.js';

const BRAND = "GOD'S AUTHORITY";
const ACCENT = 0xd4af37;
const LOGO_URL = config.logoUrl;
const DELETE_AFTER_MS = 5_000;
const FOOTER = 'Developed by: @gourav.s.';
const brandedMessages = new WeakSet<Message>();
const brandedInteractions = new WeakSet<ChatInputCommandInteraction>();

function responseKind(text: string): string {
  const value = text.toLowerCase();
  if (/\b(warn|warning|caution|try again|review manually)\b/.test(value)) return '⚠️';
  if (/\b(could not|cannot|can\x27t|invalid|failed|failure|error|lacks|no permission|not manageable|not available|not configured|only the|you do not have|does not have|already has|not connected|must be|unavailable)\b/.test(value)) return '☒';
  if (/\b(configured|added|removed|created|deleted|appointed|updated|moved|disconnected|locked|unlocked|set to|is now|has been)\b/.test(value)) return '☑️';
  return '▣';
}
function normalizedDescription(value: string): string {
  return value.split('\n').filter((line) => !/^\s*[━─═—-]{3,}\s*$/.test(line)).join('\n').replaceAll('<a:divider:1578351795066114059>', '').trim();
}
function brandEmbeds(content?: string, embeds: readonly (APIEmbed | EmbedBuilder)[] = []): EmbedBuilder[] {
  if (embeds.length) return embeds.map((source) => {
    const data = source instanceof EmbedBuilder ? source.toJSON() : source;
    const embed = new EmbedBuilder(data).setColor(ACCENT).setAuthor({ name: BRAND, ...(LOGO_URL ? { iconURL: LOGO_URL } : {}) }).setFooter({ text: FOOTER });
    const description = normalizedDescription(data.description ?? content ?? '');
    if (description) {
      const indicator = description.match(/☑️|☒|⚠️|▣/u)?.[0] ?? responseKind(description);
      embed.setDescription(`${indicator} ${description.replace(/☑️|☒|⚠️|▣/gu, '').trim()}`.trim());
    }
    return embed;
  });
  const text = normalizedDescription(content ?? '');
  return [new EmbedBuilder().setColor(ACCENT).setTitle(BRAND).setAuthor({ name: BRAND, ...(LOGO_URL ? { iconURL: LOGO_URL } : {}) }).setDescription(`${responseKind(text)} ${text}`.trim()).setFooter({ text: FOOTER })];
}
function persistent(options: { components?: readonly unknown[] }): boolean { return Boolean(options.components?.length); }
function scheduleDelete(message: Message): void {
  const timer = setTimeout(() => void message.delete().catch(() => console.warn('[responses] Could not delete a temporary response.')), DELETE_AFTER_MS);
  timer.unref?.();
}
function scheduleInteractionDelete(interaction: ChatInputCommandInteraction): void {
  const timer = setTimeout(() => void interaction.deleteReply().catch(() => console.warn('[responses] Could not delete a temporary interaction response.')), DELETE_AFTER_MS);
  timer.unref?.();
}
export async function sendBrandedDirectMessage(user: User, content: string): Promise<Message> {
  const [embed] = brandEmbeds(content);
  const sent = await user.send({ embeds: [embed!] }); scheduleDelete(sent); return sent;
}
export function installMessageResponseBranding(message: Message): void {
  if (brandedMessages.has(message) || message.author.bot || !message.guild) return;
  brandedMessages.add(message);
  const originalReply = message.reply.bind(message);
  Object.defineProperty(message, 'reply', { configurable: true, value: async (input: string | MessageReplyOptions): Promise<Message> => {
    const options: MessageReplyOptions = typeof input === 'string' ? { content: input } : input;
    const branded = { ...options, content: undefined, embeds: brandEmbeds(options.content, options.embeds) };
    const sent = await originalReply(branded);
    if (!persistent(options)) scheduleDelete(sent);
    return sent;
  }});
}
function brandedOptions(input: string | InteractionReplyOptions): InteractionReplyOptions {
  const options = typeof input === 'string' ? { content: input } : input;
  return { ...options, content: undefined, embeds: brandEmbeds(options.content, options.embeds) };
}
export function installInteractionResponseBranding(interaction: ChatInputCommandInteraction): void {
  if (brandedInteractions.has(interaction)) return;
  brandedInteractions.add(interaction);
  const reply = interaction.reply.bind(interaction);
  Object.defineProperty(interaction, 'reply', { configurable: true, value: async (input: string | InteractionReplyOptions) => {
    const options = brandedOptions(input); const response = await reply(options); if (!persistent(options)) scheduleInteractionDelete(interaction); return response;
  }});
  const followUp = interaction.followUp.bind(interaction);
  Object.defineProperty(interaction, 'followUp', { configurable: true, value: async (input: string | InteractionReplyOptions) => {
    const options = brandedOptions(input); const sent = await followUp(options); if (!persistent(options)) scheduleDelete(sent); return sent;
  }});
  const editReply = interaction.editReply.bind(interaction);
  Object.defineProperty(interaction, 'editReply', { configurable: true, value: async (input: string | InteractionReplyOptions) => {
    const options = brandedOptions(input); const sent = await editReply(options); if (!persistent(options)) scheduleInteractionDelete(interaction); return sent;
  }});
}
