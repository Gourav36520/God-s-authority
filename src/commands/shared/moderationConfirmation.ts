import { EmbedBuilder, type ChatInputCommandInteraction, type Message, type User } from 'discord.js';
import { sendBrandedDirectMessage } from '../../embeds/response.js';

export interface ModerationConfirmation {
  member: string;
  moderator: string;
  action: string;
  reason?: string;
  dmSent: boolean;
}

const DIVIDER = '<a:divider:1578351795066114059>';
const FOOTER = 'Developed by: @gourav.s.';
const ACCENT = 0xd4af37;

function moderationStatusIndicator(action: string): string {
  const normalizedAction = action.toLowerCase();
  if (/\b(failed|failure|could not|cannot|error)\b/.test(normalizedAction)) return '☒';
  if (/\b(warn|warning|caution)\b/.test(normalizedAction)) return '⚠️';
  return '☑️';
}

export function createModerationEmbed(details: ModerationConfirmation): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(`GOD'S AUTHORITY • ${details.action}`)
    .setDescription(`${DIVIDER}\n${moderationStatusIndicator(details.action)}\n${DIVIDER}`)
    .addFields(
      { name: 'Member', value: details.member, inline: true },
      { name: 'Moderator', value: details.moderator, inline: true },
      { name: 'Action', value: details.action, inline: false },
      { name: 'Reason', value: details.reason?.trim() || 'Not provided', inline: false },
      { name: 'DM User', value: details.dmSent ? 'Yes' : 'No', inline: true },
    )
    .setFooter({ text: FOOTER });
}

/** Attempt the user notification only after the moderation action has succeeded. */
export async function notifyModeratedUser(user: User, action: string, reason?: string): Promise<boolean> {
  try {
    await sendBrandedDirectMessage(
      user,
      `You have received a moderation action: ${action}. Reason: ${reason?.trim() || 'Not provided'}`,
    );
    return true;
  } catch {
    return false;
  }
}

export async function replyWithModerationEmbed(
  message: Message,
  details: ModerationConfirmation,
): Promise<void> {
  // The shared response layer brands and schedules deletion of this temporary message.
  await message.reply({ embeds: [createModerationEmbed(details)] });
}

export async function respondWithModerationEmbed(
  interaction: ChatInputCommandInteraction,
  details: ModerationConfirmation,
): Promise<void> {
  // Keep the Discord interaction response path; the shared layer handles branding and cleanup.
  await interaction.reply({ embeds: [createModerationEmbed(details)] });
}
