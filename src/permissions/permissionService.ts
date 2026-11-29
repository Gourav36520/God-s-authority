import type { Guild, GuildMember } from 'discord.js';
import { loadBotData, type AuthorityLevel } from '../storage/jsonStore.js';

/** Configuration mutations are deliberately restricted to the real guild owner. */
export function isServerOwner(guild: Guild, userId: string): boolean {
  return guild.ownerId === userId;
}

/**
 * Check bot-managed command permissions. Owner-only operations must use
 * `isServerOwner` directly and must never pass through configured role grants.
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

  const normalizedPermission = permission.toLowerCase();
  // These owner-exclusive moderation commands must not be granted by Whole or
  // any configured command role. Their functionality is intentionally absent.
  if (normalizedPermission === 'kick' || normalizedPermission === 'ban') return false;

  const data = await loadBotData();
  const configuration = data.guildConfigurations?.[guild.id];
  const memberRoleIds = member.roles.cache;
  const authorityRoles = configuration?.authorityRoles;

  // Whole grants ordinary bot-managed command permissions only. It never grants
  // owner-only configuration, Kick, or Ban.
  if (authorityRoles?.whole && memberRoleIds.has(authorityRoles.whole)) return true;

  // Authority labels have no implicit inheritance. Each level receives only
  // permissions explicitly listed for that level.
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
