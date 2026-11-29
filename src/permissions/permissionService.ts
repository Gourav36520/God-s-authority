import type { Guild, GuildMember } from 'discord.js';
import { loadBotData, type AuthorityLevel } from '../storage/jsonStore.js';

/** Configuration mutations are deliberately restricted to the real guild owner. */
export function isServerOwner(guild: Guild, userId: string): boolean {
  return guild.ownerId === userId;
}

/**
 * Check bot-managed command permissions. Owner-only operations must use
 * `isServerOwner` directly or pass `ownerOnly`; configured roles never grant them.
 */
export async function hasCommandPermission(
  guild: Guild,
  member: GuildMember,
  permission: string,
  options: { ownerOnly?: boolean; individualRoleOnly?: boolean } = {},
): Promise<boolean> {
  if (isServerOwner(guild, member.id)) return true;
  if (options.ownerOnly) return false;

  const normalizedPermission = permission.toLowerCase();
  // These owner-exclusive moderation commands must not be granted by configured roles.
  if (normalizedPermission === 'kick' || normalizedPermission === 'ban') return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;

  // Timeout and warning access is exclusively controlled by their individually
  // configured command roles, not authority-role grants (including Whole).
  if (options.individualRoleOnly) {
    return (configuration?.permissionRoles?.[normalizedPermission] ?? []).some((roleId) =>
      memberRoleIds.has(roleId),
    );
  }

  const authorityRoles = configuration?.authorityRoles;
  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  const authorityLevels: AuthorityLevel[] = ['manager', 'admin', 'mod'];
  for (const level of authorityLevels) {
    const roleId = authorityRoles?.[level];
    const permissions = configuration?.authorityPermissions?.[level] ?? [];
    if (roleId && memberRoleIds.has(roleId) && permissions.includes(normalizedPermission)) return true;
  }

  return (configuration?.permissionRoles?.[normalizedPermission] ?? []).some((roleId) =>
    memberRoleIds.has(roleId),
  );
}
