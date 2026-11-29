import type { Guild, GuildMember } from 'discord.js';
import { loadBotData, type AuthorityLevel } from '../storage/jsonStore.js';

/** Configuration mutations are deliberately restricted to the real guild owner. */
export function isServerOwner(guild: Guild, userId: string): boolean {
  return guild.ownerId === userId;
}

/**
 * Check bot-managed command permissions. Owner-only operations must use
 * `isServerOwner` directly and must never pass through the Whole-role grant.
 */
export async function hasCommandPermission(
  guild: Guild,
  member: GuildMember,
  permission: string,
  options: { ownerOnly?: boolean } = {},
): Promise<boolean> {
  if (isServerOwner(guild, member.id)) return true;
  if (options.ownerOnly) return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;
  const authorityRoles = configuration?.authorityRoles;

  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  const authorityLevels: AuthorityLevel[] = ['manager', 'admin', 'mod'];
  for (const level of authorityLevels) {
    const roleId = authorityRoles?.[level];
    const permissions = configuration?.authorityPermissions?.[level] ?? [];
    if (roleId && memberRoleIds.has(roleId) && permissions.includes(permission)) return true;
  }

  return (configuration?.permissionRoles?.[permission] ?? []).some((roleId) =>
    memberRoleIds.has(roleId),
  );
}
