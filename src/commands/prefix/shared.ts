import { PermissionFlagsBits, type GuildMember, type Message } from 'discord.js';
import { hasCommandPermission, isServerOwner } from '../../permissions/permissionService.js';
import { loadBotData } from '../../storage/jsonStore.js';

export async function canUsePrefixPermission(
  message: Message,
  permission: string,
  authorityLevel?: 'manager' | 'admin' | 'mod',
  individualOnly = false,
): Promise<boolean> {
  const guild = message.guild;
  const member = message.member;
  if (!guild || !member) return false;
  if (isServerOwner(guild, member.id)) return true;

  const permitted = await hasCommandPermission(guild, member, permission, authorityLevel
    ? { authorityLevelOnly: authorityLevel }
    : individualOnly ? { individualRoleOnly: true } : {});
  if (permitted) return true;

  // Whole may use ordinary authority commands and individually configured commands
  // through prefix syntax, but never owner-only kick/ban operations.
  const data = await loadBotData();
  const wholeRoleId = data.guildConfigurations?.[guild.id]?.authorityRoles?.whole;
  return Boolean(wholeRoleId && member.roles.cache.has(wholeRoleId));
}

export async function hasBotPermission(message: Message, permission: bigint): Promise<boolean> {
  const guild = message.guild;
  if (!guild) return false;
  try {
    const botMember = guild.members.me ?? await guild.members.fetchMe();
    if (botMember.permissions.has(permission)) return true;
  } catch (error) {
    console.error('[prefix-command] Could not verify bot permissions:', error);
  }
  await message.reply('The bot lacks the required server permission.');
  return false;
}

export async function resolveTargetMember(message: Message, token?: string): Promise<GuildMember | null> {
  const guild = message.guild;
  if (!guild || !token) return null;
  const mentioned = message.mentions.members?.first();
  if (mentioned && (token === `<@${mentioned.id}>` || token === `<@!${mentioned.id}>` || token === mentioned.id)) return mentioned;
  const id = token.match(/^<@!?([0-9]{17,20})>$/)?.[1] ?? ( /^[0-9]{17,20}$/.test(token) ? token : undefined );
  if (!id) return null;
  try {
    return await guild.members.fetch(id);
  } catch {
    return null;
  }
}

export function normalizedRoleName(value: string): string {
  const withoutDecorationPrefix = value.normalize('NFKC').replace(/^.*[・·•|｜]+/u, '');
  return withoutDecorationPrefix
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export async function findRoleByName(message: Message, name: string) {
  const guild = message.guild;
  if (!guild) return { role: null, ambiguous: [] as string[] };
  const normalized = normalizedRoleName(name);
  if (!normalized) return { role: null, ambiguous: [] as string[] };
  const matches = guild.roles.cache.filter((role) => normalizedRoleName(role.name) === normalized);
  if (matches.size === 1) return { role: matches.first()!, ambiguous: [] as string[] };
  return { role: null, ambiguous: matches.map((role) => role.name) };
}

export async function getAssignablePrefixRole(message: Message, name: string) {
  const guild = message.guild;
  if (!guild) return null;
  const byId = name.match(/^<@&([0-9]{17,20})>$/)?.[1];
  const role = byId ? await guild.roles.fetch(byId).catch(() => null) : (await findRoleByName(message, name)).role;
  if (!role) {
    const { ambiguous } = await findRoleByName(message, name);
    if (ambiguous.length > 1) await message.reply(`That role name is ambiguous. Matches: ${ambiguous.join(', ')}. Please be more specific.`);
    else await message.reply('Could not find that role.');
    return null;
  }
  if (role.id === guild.id || role.managed) {
    await message.reply('That role cannot be assigned.');
    return null;
  }
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await message.reply('The bot needs the Manage Roles permission to do that.');
    return null;
  }
  if (!role.editable || botMember.roles.highest.comparePositionTo(role) <= 0) {
    await message.reply('That role is not below the bot’s highest role.');
    return null;
  }
  return role;
}

export async function getManageablePrefixMember(message: Message, target: GuildMember): Promise<boolean> {
  const guild = message.guild;
  if (!guild) return false;
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await message.reply('The bot needs the Manage Roles permission to do that.');
    return false;
  }
  if (target.id === guild.ownerId || botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    await message.reply('That member is not manageable because of server role hierarchy.');
    return false;
  }
  return true;
}
