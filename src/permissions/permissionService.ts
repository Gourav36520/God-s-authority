import type { Guild, GuildMember } from 'discord.js';
import { loadBotData, type AuthorityLevel } from '../storage/jsonStore.js';

const AUTHORITY_PERMISSIONS: Record<AuthorityLevel, ReadonlySet<string>> = {
  manager: new Set(['create role', 'add role', 'remove role', 'manage']),
  admin: new Set(['purge', 'lock', 'unlock', 'slowmode']),
  mod: new Set(['nick', 'untimeout', 'voicekick', 'vc move']),
};

/** Normalize slash paths and dot-prefix names to one permission key. */
function normalizePermission(permission: string): string {
  return permission
    .trim()
    .toLowerCase()
    .replace(/^[/.]+/, '')
    .replace(/\s+/g, ' ');
}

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
  options: {
    ownerOnly?: boolean;
    individualRoleOnly?: boolean;
    authorityLevelOnly?: AuthorityLevel;
  } = {},
): Promise<boolean> {
  if (isServerOwner(guild, member.id)) return true;
  if (options.ownerOnly) return false;

  const normalizedPermission = normalizePermission(permission);
  // These owner-exclusive moderation commands must not be granted by configured roles.
  if (normalizedPermission === 'kick' || normalizedPermission === 'ban') return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;
  const authorityRoles = configuration?.authorityRoles;

  if (options.individualRoleOnly) {
    return Object.entries(configuration?.permissionRoles ?? {}).some(([configuredPermission, roleIds]) =>
      normalizePermission(configuredPermission) === normalizedPermission
        && roleIds.some((roleId) => memberRoleIds.has(roleId)),
    );
  }

  if (options.authorityLevelOnly) {
    const roleId = authorityRoles?.[options.authorityLevelOnly];
    return Boolean(roleId && memberRoleIds.has(roleId));
  }

  // Whole grants ordinary bot-managed command permissions only.
  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  // Authority levels have fixed, non-inheriting allowlists.
  const authorityLevels: AuthorityLevel[] = ['manager', 'admin', 'mod'];
  for (const level of authorityLevels) {
    const roleId = authorityRoles?.[level];
    if (roleId && memberRoleIds.has(roleId) && AUTHORITY_PERMISSIONS[level].has(normalizedPermission)) return true;
  }

  return Object.entries(configuration?.permissionRoles ?? {}).some(([configuredPermission, roleIds]) =>
    normalizePermission(configuredPermission) === normalizedPermission
      && roleIds.some((roleId) => memberRoleIds.has(roleId)),
  );
}
