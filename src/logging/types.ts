export const LOG_CATEGORIES = [
  'moderation',
  'messages',
  'members',
  'channels',
  'roles',
  'security',
  'antinuke',
] as const;

export type LogCategory = (typeof LOG_CATEGORIES)[number];

export const LOG_CHANNEL_NAMES: Record<LogCategory, string> = {
  moderation: 'mod-logs',
  messages: 'message-logs',
  members: 'member-logs',
  channels: 'channel-logs',
  roles: 'role-logs',
  security: 'security-logs',
  antinuke: 'antinuke-logs',
};

export interface GuildLoggingConfig {
  categoryId?: string;
  channels: Partial<Record<LogCategory, string>>;
  enabled: Partial<Record<LogCategory, boolean>>;
}

export interface StoredLoggingWebhook {
  id: string;
  token: string;
}

export const ANTINUKE_DETECTORS = [
  'channel-create', 'channel-delete', 'channel-update', 'member-kick',
  'member-ban', 'role-create', 'role-delete', 'role-update', 'role-permissions',
  'mass-role-add', 'mass-role-remove', 'webhook-create', 'webhook-delete',
  'webhook-update', 'integration-change', 'bot-add', 'guild-update',
  'emoji-sticker-change', 'invite-create', 'invite-delete',
] as const;
export type AntiNukeDetector = (typeof ANTINUKE_DETECTORS)[number];
