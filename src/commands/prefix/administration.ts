import { ChannelType, PermissionFlagsBits, type Message } from 'discord.js';
import type { PrefixCommand } from './types.js';
import { canUsePrefixPermission, getManageablePrefixMember, hasBotPermission, resolveTargetMember } from './shared.js';
import { purgeMessages } from '../shared/purge.js';

async function purge(message: Message, args: string[]) {
  const channel = message.channel;
  const count = Number(args[0]);
  if (!Number.isInteger(count) || count < 1 || count > 100) { await message.reply('Usage: .purge <1–100>'); return; }
  if (!await canUsePrefixPermission(message, 'purge', 'admin')) { await message.reply('You do not have permission to purge messages.'); return; }
  if (!('bulkDelete' in channel) || !('messages' in channel)) { await message.reply('Purge can only be used in a server text channel.'); return; }
  if (!await hasBotPermission(message, PermissionFlagsBits.ManageMessages)) return;
  const deleted = await purgeMessages(count,
    (limit, before) => channel.messages.fetch({ limit, ...(before ? { before } : {}) }),
    (messages, filterOld) => channel.bulkDelete(messages.map(({ id }) => id), filterOld), message.id);
  await message.reply(`Deleted ${deleted} message(s).`);
}

async function setLock(message: Message, locked: boolean) {
  const guild = message.guild;
  const channel = message.channel;
  if (!guild || !('permissionOverwrites' in channel)) { await message.reply('This command requires a server channel.'); return; }
  const permission = locked ? 'lock' : 'unlock';
  if (!await canUsePrefixPermission(message, permission, 'admin')) { await message.reply('You do not have permission to manage this channel.'); return; }
  if (!await hasBotPermission(message, PermissionFlagsBits.ManageChannels)) return;
  try {
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: locked ? false : null,
      SendMessagesInThreads: locked ? false : null,
      CreatePublicThreads: locked ? false : null,
      CreatePrivateThreads: locked ? false : null,
    });
    await message.reply(`${channel} has been ${locked ? 'locked' : 'unlocked'}.`);
  } catch (error) { console.error('[prefix-command] Channel lock update failed:', error); await message.reply('Discord could not update this channel.'); }
}

async function slowmode(message: Message, args: string[]) {
  const seconds = Number(args[0]);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21600) { await message.reply('Usage: .slowmode <0–21600 seconds>'); return; }
  if (!await canUsePrefixPermission(message, 'slowmode', 'admin')) { await message.reply('You do not have permission to configure slowmode.'); return; }
  const channel = message.channel;
  if (!('setRateLimitPerUser' in channel) || !await hasBotPermission(message, PermissionFlagsBits.ManageChannels)) return;
  try { await channel.setRateLimitPerUser(seconds, `Configured by ${message.author.tag}`); await message.reply(`Slowmode set to ${seconds} second(s).`); }
  catch (error) { console.error('[prefix-command] Slowmode update failed:', error); await message.reply('Discord could not configure slowmode.'); }
}

async function nick(message: Message, args: string[]) {
  const target = await resolveTargetMember(message, args[0]);
  const nickname = args.slice(1).join(' ').trim();
  if (!target || !nickname || nickname.length > 32) { await message.reply('Usage: .nick @user <new nickname (1–32 characters)>'); return; }
  if (!await canUsePrefixPermission(message, 'nick', 'mod')) { await message.reply('You do not have permission to change nicknames.'); return; }
  if (!await getManageablePrefixMember(message, target) || !await hasBotPermission(message, PermissionFlagsBits.ManageNicknames)) return;
  try { await target.setNickname(nickname, `Changed by ${message.author.tag}`); await message.reply(`Updated ${target}’s nickname.`); }
  catch (error) { console.error('[prefix-command] Nickname update failed:', error); await message.reply('Discord could not change this nickname.'); }
}

async function voiceKick(message: Message, args: string[]) {
  const target = await resolveTargetMember(message, args[0]);
  if (!target) { await message.reply('Usage: .voicekick @user'); return; }
  if (!await canUsePrefixPermission(message, 'voicekick', 'mod')) { await message.reply('You do not have permission to disconnect members from voice.'); return; }
  if (!await getManageablePrefixMember(message, target) || !await hasBotPermission(message, PermissionFlagsBits.MoveMembers)) return;
  if (!target.voice.channel) { await message.reply('That member is not connected to a voice channel.'); return; }
  try { await target.voice.disconnect(`Disconnected by ${message.author.tag}`); await message.reply(`Disconnected ${target} from voice.`); }
  catch (error) { console.error('[prefix-command] Voice disconnect failed:', error); await message.reply('Discord could not disconnect this member.'); }
}

async function vcMove(message: Message, args: string[]) {
  const guild = message.guild;
  const target = await resolveTargetMember(message, args[1]);
  if (args[0]?.toLowerCase() !== 'move' || !guild || !target || args.length !== 2) { await message.reply('Usage: .vc move @user (moves them to your current voice channel)'); return; }
  if (!await canUsePrefixPermission(message, 'vc move', 'mod')) { await message.reply('You do not have permission to move members between voice channels.'); return; }
  if (!await getManageablePrefixMember(message, target) || !await hasBotPermission(message, PermissionFlagsBits.MoveMembers)) return;
  const destination = message.member?.voice.channel;
  if (!destination || !target.voice.channel) { await message.reply('You and the target must be connected to voice; your channel is the destination.'); return; }
  if (![ChannelType.GuildVoice, ChannelType.GuildStageVoice].includes(destination.type)) { await message.reply('Your current channel is not a supported voice channel.'); return; }
  try { await target.voice.setChannel(destination, `Moved by ${message.author.tag}`); await message.reply(`Moved ${target} to ${destination}.`); }
  catch (error) { console.error('[prefix-command] Voice move failed:', error); await message.reply('Discord could not move this member.'); }
}

export const administrationPrefixCommands: PrefixCommand[] = [
  { name: 'purge', execute: purge },
  { name: 'lock', execute: (message) => setLock(message, true) },
  { name: 'unlock', execute: (message) => setLock(message, false) },
  { name: 'slowmode', execute: slowmode },
  { name: 'nick', execute: nick },
  { name: 'voicekick', execute: voiceKick },
  { name: 'vc', execute: vcMove },
];
