import type { Guild, GuildMember } from 'discord.js';
import { loadBotData, type AuthorityLevel } from '../storage/jsonStore.js';

const AUTHORITY_PERMISSIONS: Record<AuthorityLevel, ReadonlySet<string>> = {
  manager: new Set(['create role', 'add role', 'remove role', 'manage']),
  admin: new Set(['purge', 'lock', 'unlock', 'slowmode']),
  mod: new Set(['nick', 'untimeout', 'voicekick', 'vc move']),
};

function normalizePermission(permission: string): string {
  return permission.trim().toLowerCase().replace(/^[/.]+/, '').replace(/\s+/g, ' ');
}

/** Configuration mutations are deliberately restricted to the real guild owner. */
export function isServerOwner(guild: Guild, userId: string): boolean {
  return guild.ownerId === userId;
}

/** Check bot-managed command permissions; owner-only actions must use ownerOnly. */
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
  if (normalizedPermission === 'kick' || normalizedPermission === 'ban') return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;
  const configuredPermissionRoleGrants = Object.entries(configuration?.permissionRoles ?? {});

  if (options.individualRoleOnly) {
    return configuredPermissionRoleGrants.some(([configuredPermission, roleIds]) =>
      normalizePermission(configuredPermission) === normalizedPermission
        && roleIds.some((roleId) => memberRoleIds.has(roleId)),
    );
  }

  const authorityRoles = configuration?.authorityRoles;
  if (options.authorityLevelOnly) {
    const roleId = authorityRoles?.[options.authorityLevelOnly];
    return AUTHORITY_PERMISSIONS[options.authorityLevelOnly].has(normalizedPermission)
      && Boolean(roleId && memberRoleIds.has(roleId));
  }

  // Whole grants ordinary bot-managed commands only; owner-only commands have
  // already been rejected above and Kick/Ban are explicitly excluded.
  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  for (const level of ['manager', 'admin', 'mod'] as const) {
    const roleId = authorityRoles?.[level];
    if (roleId && memberRoleIds.has(roleId) && AUTHORITY_PERMISSIONS[level].has(normalizedPermission)) return true;
  }

  return configuredPermissionRoleGrants.some(([configuredPermission, roleIds]) =>
    normalizePermission(configuredPermission) === normalizedPermission
      && roleIds.some((roleId) => memberRoleIds.has(roleId)),
  );
}
