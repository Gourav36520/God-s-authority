import { EmbedBuilder, type ChatInputCommandInteraction, type Message, type User } from 'discord.js';

export interface ModerationConfirmation {
  member: string;
  moderator: string;
  action: string;
  reason?: string;
  dmSent: boolean;
}

export function createModerationEmbed(details: ModerationConfirmation): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('GOD')
    .setDescription('━━━━━━━━━━━━━━━━━━━━')
    .addFields(
      { name: 'Member', value: details.member, inline: true },
      { name: 'Moderator', value: details.moderator, inline: true },
      { name: 'Action', value: details.action, inline: false },
      { name: 'Reason', value: details.reason?.trim() || 'Not provided', inline: false },
      { name: 'DM User', value: details.dmSent ? 'Yes' : 'No', inline: true },
      { name: '━━━━━━━━━━━━━━━━━━━━', value: '━━━━━━━━━━━━━━━━━━━━', inline: false },
    )
    .setFooter({ text: 'Developed by: @gourav.s.' });
}

/** Attempt the user notification only after the moderation action has succeeded. */
export async function notifyModeratedUser(user: User, action: string, reason?: string): Promise<boolean> {
  try {
    await user.send(`You have received a moderation action: ${action}. Reason: ${reason?.trim() || 'Not provided'}`);
    return true;
  } catch {
    return false;
  }
}

export async function replyWithModerationEmbed(
  message: Message,
  details: ModerationConfirmation,
): Promise<void> {
  const confirmation = await message.reply({ embeds: [createModerationEmbed(details)] });
  const timer = setTimeout(() => {
    void confirmation.delete().catch((error: unknown) => {
      console.warn('[moderation] Could not delete confirmation embed:', error);
    });
  }, 5_000);
  timer.unref?.();
}

export async function respondWithModerationEmbed(
  interaction: ChatInputCommandInteraction,
  details: ModerationConfirmation,
): Promise<void> {
  await interaction.reply({ embeds: [createModerationEmbed(details)] });
  const timer = setTimeout(() => {
    void interaction.deleteReply().catch((error: unknown) => {
      console.warn('[moderation] Could not delete confirmation embed:', error);
    });
  }, 5_000);
  timer.unref?.();
}
