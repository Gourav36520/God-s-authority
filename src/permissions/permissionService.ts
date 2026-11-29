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
  options: { ownerOnly?: boolean } = {},
): Promise<boolean> {
  // The actual owner always retains access. Configuration commands should also
  // explicitly call isServerOwner rather than this general command gate.
  if (isServerOwner(guild, member.id)) return true;
  if (options.ownerOnly) return false;

  const normalizedPermission = normalizePermission(permission);
  // These owner-exclusive moderation commands must not be granted by Whole or
  // any configured command role. Their functionality is intentionally absent.
  if (normalizedPermission === 'kick' || normalizedPermission === 'ban') return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;
  const authorityRoles = configuration?.authorityRoles;

  // Whole grants ordinary bot-managed command permissions only. It never grants
  // owner-only operations, Kick, or Ban.
  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  // Authority levels have fixed, non-inheriting allowlists; legacy/custom JSON
  // authorityPermissions are intentionally not used to expand these mappings.
  const authorityLevels: AuthorityLevel[] = ['manager', 'admin', 'mod'];
  for (const level of authorityLevels) {
    const roleId = authorityRoles?.[level];
    if (roleId && memberRoleIds.has(roleId) && AUTHORITY_PERMISSIONS[level].has(normalizedPermission)) return true;
  }

  // Normalize stored keys too, so existing guild-specific permission role data
  // continues to work if its key used a slash, dot prefix, or different casing.
  return Object.entries(configuration?.permissionRoles ?? {}).some(([configuredPermission, roleIds]) =>
    normalizePermission(configuredPermission) === normalizedPermission
      && roleIds.some((roleId) => memberRoleIds.has(roleId)),
  );
}
