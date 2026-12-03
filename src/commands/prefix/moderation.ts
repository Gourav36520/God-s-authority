import { PermissionFlagsBits, type Message } from 'discord.js';
import { isServerOwner } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import type { PrefixCommand } from './types.js';
import { canUsePrefixPermission, getManageablePrefixMember, hasBotPermission, resolveTargetMember } from './shared.js';
import { notifyModeratedUser, replyWithModerationEmbed } from '../shared/moderationConfirmation.js';

const DEFAULT_REASON = 'No reason provided';
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;

function reasonFrom(args: string[], from: number): string {
  return args.slice(from).join(' ').trim() || DEFAULT_REASON;
}

async function getTarget(message: Message, args: string[], usage: string) {
  const target = await resolveTargetMember(message, args[0]);
  if (!target) await message.reply(`Usage: ${usage} (mention a valid server member).`);
  return target;
}

async function runWarn(message: Message, args: string[]): Promise<void> {
  const guild = message.guild;
  const target = await getTarget(message, args, '.warn @user [reason]');
  if (!guild || !target) return;
  if (!await canUsePrefixPermission(message, 'warn', undefined, true)) {
    await message.reply('Only the server owner, Whole, or a role configured for /warn can use this command.');
    return;
  }
  if (!await getManageablePrefixMember(message, target)) return;

  const reason = reasonFrom(args, 1);
  let count = 0;
  try {
    await updateBotData((data) => {
      data.warnings ??= {};
      const guildWarnings = (data.warnings[guild.id] ??= {});
      const memberWarnings = (guildWarnings[target.id] ??= []);
      memberWarnings.push({ issuedBy: message.author.id, issuedAt: new Date().toISOString(), reason, active: true });
      count = memberWarnings.filter((warning) => warning.active).length;
    });
  } catch (error) {
    console.error('[prefix-command] Could not persist warning:', error);
    await message.reply('The warning could not be saved.');
    return;
  }

  let action = 'Warn';
  let notificationAction = 'Warn';
  if (count === 3) {
    try {
      const botMember = guild.members.me ?? await guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
        action = 'Warn (automatic timeout failed)';
        notificationAction = action;
      } else {
        await target.timeout(10 * 60_000, 'Automatic timeout after exactly 3 active warnings');
        action = 'Warn (automatic timeout 10m)';
        notificationAction = action;
      }
    } catch (error) {
      console.error('[prefix-command] Automatic warning timeout failed:', error);
      action = 'Warn (automatic timeout failed)';
      notificationAction = action;
    }
  }

  const dmSent = await notifyModeratedUser(target.user, notificationAction, reason);
  await replyWithModerationEmbed(message, {
    member: `<@${target.id}>`, moderator: `<@${message.author.id}>`, action, reason, dmSent,
  });
}

function timeoutMinutes(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.match(/^(\d+)(m|h|d)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const factor = match[2]?.toLowerCase() === 'h' ? 60 : match[2]?.toLowerCase() === 'd' ? 1440 : 1;
  const minutes = amount * factor;
  return Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= MAX_TIMEOUT_MINUTES ? minutes : null;
}

function formatDuration(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

async function runTimeout(message: Message, args: string[], remove = false): Promise<void> {
  const target = await getTarget(message, args, remove ? '.untimeout @user' : '.timeout @user 10m [reason]');
  if (!target) return;
  if (!await canUsePrefixPermission(message, remove ? 'untimeout' : 'timeout', remove ? 'mod' : undefined, !remove)) {
    await message.reply(`You do not have permission to ${remove ? 'remove timeouts' : 'use /timeout'}.`);
    return;
  }
  if (!await getManageablePrefixMember(message, target)) return;
  if (!await hasBotPermission(message, PermissionFlagsBits.ModerateMembers)) return;

  if (remove) {
    try {
      await target.timeout(null, `Timeout removed by ${message.author.tag}`);
      const dmSent = await notifyModeratedUser(target.user, 'Untimeout');
      await replyWithModerationEmbed(message, {
        member: `<@${target.id}>`, moderator: `<@${message.author.id}>`, action: 'Untimeout', dmSent,
      });
    } catch (error) {
      console.error('[prefix-command] Untimeout failed:', error);
      await message.reply('Discord could not remove this timeout.');
    }
    return;
  }

  const minutes = timeoutMinutes(args[1]);
  if (!minutes) {
    await message.reply('Usage: .timeout @user <duration, e.g. 10m, 2h, 1d> [reason] (maximum 28 days).');
    return;
  }
  const reason = reasonFrom(args, 2);
  try {
    await target.timeout(minutes * 60_000, reason);
    const action = `Timeout ${formatDuration(minutes)}`;
    const dmSent = await notifyModeratedUser(target.user, action, reason);
    await replyWithModerationEmbed(message, {
      member: `<@${target.id}>`, moderator: `<@${message.author.id}>`, action, reason, dmSent,
    });
  } catch (error) {
    console.error('[prefix-command] Timeout failed:', error);
    await message.reply('Discord could not timeout this member. Check the bot’s permissions and role hierarchy.');
  }
}

async function runOwnerModeration(message: Message, args: string[], action: 'kick' | 'ban'): Promise<void> {
  const guild = message.guild;
  const target = await getTarget(message, args, `.${action} @user [reason]`);
  if (!guild || !target) return;
  if (!isServerOwner(guild, message.author.id)) {
    await message.reply('Only the actual server owner can use this command.');
    return;
  }
  if (!await getManageablePrefixMember(message, target)) return;
  const permission = action === 'kick' ? PermissionFlagsBits.KickMembers : PermissionFlagsBits.BanMembers;
  if (!await hasBotPermission(message, permission)) return;
  const reason = reasonFrom(args, 1);
  try {
    if (action === 'kick') await target.kick(reason);
    else await target.ban({ reason });
    const label = action === 'kick' ? 'Kick' : 'Ban';
    const dmSent = await notifyModeratedUser(target.user, label, reason);
    await replyWithModerationEmbed(message, {
      member: `<@${target.id}>`, moderator: `<@${message.author.id}>`, action: label, reason, dmSent,
    });
  } catch (error) {
    console.error(`[prefix-command] ${action} failed:`, error);
    await message.reply(`Discord could not ${action} this member. Check bot permissions and role hierarchy.`);
  }
}

export const moderationPrefixCommands: PrefixCommand[] = [
  { name: 'warn', execute: runWarn },
  { name: 'timeout', execute: (message, args) => runTimeout(message, args) },
  { name: 'untimeout', execute: (message, args) => runTimeout(message, args, true) },
  { name: 'kick', execute: (message, args) => runOwnerModeration(message, args, 'kick') },
  { name: 'ban', execute: (message, args) => runOwnerModeration(message, args, 'ban') },
];
