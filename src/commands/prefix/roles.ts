import { PermissionFlagsBits } from 'discord.js';
import type { Message } from 'discord.js';
import type { PrefixCommand } from './types.js';
import { canUsePrefixPermission, getAssignablePrefixRole, getManageablePrefixMember, hasBotPermission, resolveTargetMember } from './shared.js';

async function createRole(message: Message, args: string[]) {
  const guild = message.guild;
  const name = args.slice(1).join(' ').trim();
  if (args[0]?.toLowerCase() !== 'role' || !guild || !name || name.length > 100) { await message.reply('Usage: .create role <name (1–100 characters)>'); return; }
  if (!await canUsePrefixPermission(message, 'create role', 'manager')) { await message.reply('Only a Manager, Whole, or the server owner can create roles.'); return; }
  if (!await hasBotPermission(message, PermissionFlagsBits.ManageRoles)) return;
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember || botMember.roles.highest.id === guild.id) { await message.reply('The bot needs a role above @everyone to safely manage newly created roles.'); return; }
  try {
    const role = await guild.roles.create({ name, reason: `Created by ${message.author.tag} using the prefix command` });
    if (!role.editable || botMember.roles.highest.comparePositionTo(role) <= 0) {
      await role.delete('New role failed bot hierarchy safety check').catch((error: unknown) => console.error('[prefix-command] Could not remove unsafe role:', error));
      await message.reply('The role was not retained because it is not below the bot’s highest role.'); return;
    }
    await message.reply(`Created ${role}.`);
  } catch (error) { console.error('[prefix-command] Role creation failed:', error); await message.reply('Discord could not create that role.'); }
}

async function assignRole(message: Message, args: string[], action: 'add' | 'remove') {
  const guild = message.guild;
  if (!guild || args[0]?.toLowerCase() !== 'role') { await message.reply(`Usage: .${action} role [@user] <role name>`); return; }
  let target = message.member;
  let roleNameParts = args.slice(1);
  const first = await resolveTargetMember(message, roleNameParts[0]);
  if (first) { target = first; roleNameParts = roleNameParts.slice(1); }
  const roleName = roleNameParts.join(' ').trim();
  if (!target || !roleName) { await message.reply(`Usage: .${action} role [@user] <role name>`); return; }
  const permission = `${action} role`;
  if (!await canUsePrefixPermission(message, permission, 'manager')) { await message.reply('Only a Manager, Whole, or the server owner can manage member roles.'); return; }
  const role = await getAssignablePrefixRole(message, roleName);
  if (!role || !await getManageablePrefixMember(message, target)) return;
  if (action === 'add' && target.roles.cache.has(role.id)) { await message.reply(`${target} already has ${role}.`); return; }
  if (action === 'remove' && !target.roles.cache.has(role.id)) { await message.reply(`${target} does not have ${role}.`); return; }
  try {
    if (action === 'add') await target.roles.add(role, `Assigned by ${message.author.tag}`);
    else await target.roles.remove(role, `Removed by ${message.author.tag}`);
    await message.reply(`${action === 'add' ? 'Added' : 'Removed'} ${role} ${action === 'add' ? 'to' : 'from'} ${target}.`);
  } catch (error) { console.error(`[prefix-command] Could not ${action} role:`, error); await message.reply('Discord could not update that member’s roles.'); }
}

export const rolePrefixCommands: PrefixCommand[] = [
  { name: 'create', execute: createRole },
  { name: 'add', execute: (message, args) => assignRole(message, args, 'add') },
  { name: 'remove', execute: (message, args) => assignRole(message, args, 'remove') },
];
