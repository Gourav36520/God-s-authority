import { PermissionFlagsBits, type Message } from 'discord.js';
import { hasCommandPermission, isServerOwner } from '../../permissions/permissionService.js';
import { loadBotData, updateBotData } from '../../storage/jsonStore.js';
import type { PrefixCommand } from './types.js';
import { canUsePrefixPermission, getManageablePrefixMember, hasBotPermission, resolveTargetMember } from './shared.js';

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
    await message.reply('Only the server owner, Whole, or a role configured for /warn can use this command.'); return;
  }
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
    await message.reply('The warning could not be saved.'); return;
  }
  await message.reply(`Warned ${target}. They now have ${count} active warning(s). Reason: ${reason}`);
  if (count === 3) {
    if (!await hasBotPermission(message, PermissionFlagsBits.ModerateMembers)) return;
    try { await target.timeout(10 * 60_000, 'Automatic timeout after exactly 3 active warnings'); }
    catch (error) { console.error('[prefix-command] Automatic warning timeout failed:', error); await message.reply('Warning saved, but the automatic timeout failed.'); }
  }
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

async function runTimeout(message: Message, args: string[], remove = false): Promise<void> {
  const target = await getTarget(message, args, remove ? '.untimeout @user' : '.timeout @user 10m [reason]');
  if (!target) return;
  if (!await canUsePrefixPermission(message, remove ? 'untimeout' : 'timeout', remove ? 'mod' : undefined, !remove)) {
    await message.reply(`You do not have permission to ${remove ? 'remove timeouts' : 'use /timeout'}.`); return;
  }
  if (!await getManageablePrefixMember(message, target)) return;
  if (!await hasBotPermission(message, PermissionFlagsBits.ModerateMembers)) return;
  if (remove) {
    try { await target.timeout(null, `Timeout removed by ${message.author.tag}`); await message.reply(`Removed the timeout for ${target}.`); }
    catch (error) { console.error('[prefix-command] Untimeout failed:', error); await message.reply('Discord could not remove this timeout.'); }
    return;
  }
  const minutes = timeoutMinutes(args[1]);
  if (!minutes) { await message.reply('Usage: .timeout @user <duration, e.g. 10m, 2h, 1d> [reason] (maximum 28 days).'); return; }
  const reason = reasonFrom(args, 2);
  try { await target.timeout(minutes * 60_000, reason); await message.reply(`Timed out ${target} for ${minutes} minute(s). Reason: ${reason}`); }
  catch (error) { console.error('[prefix-command] Timeout failed:', error); await message.reply('Discord could not timeout this member. Check the bot’s permissions and role hierarchy.'); }
}

async function runOwnerModeration(message: Message, args: string[], action: 'kick' | 'ban'): Promise<void> {
  const guild = message.guild;
  const target = await getTarget(message, args, `.${action} @user [reason]`);
  if (!guild || !target) return;
  if (!isServerOwner(guild, message.author.id)) { await message.reply('Only the actual server owner can use this command.'); return; }
  if (!await getManageablePrefixMember(message, target)) return;
  const permission = action === 'kick' ? PermissionFlagsBits.KickMembers : PermissionFlagsBits.BanMembers;
  if (!await hasBotPermission(message, permission)) return;
  const reason = reasonFrom(args, 1);
  try {
    if (action === 'kick') await target.kick(reason);
    else await target.ban({ reason });
    await message.reply(`${action === 'kick' ? 'Kicked' : 'Banned'} ${target}. Reason: ${reason}`);
  } catch (error) { console.error(`[prefix-command] ${action} failed:`, error); await message.reply(`Discord could not ${action} this member. Check bot permissions and role hierarchy.`); }
}

export const moderationPrefixCommands: PrefixCommand[] = [
  { name: 'warn', execute: runWarn },
  { name: 'timeout', execute: (message, args) => runTimeout(message, args) },
  { name: 'untimeout', execute: (message, args) => runTimeout(message, args, true) },
  { name: 'kick', execute: (message, args) => runOwnerModeration(message, args, 'kick') },
  { name: 'ban', execute: (message, args) => runOwnerModeration(message, args, 'ban') },
];
