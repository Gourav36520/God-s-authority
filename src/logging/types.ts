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
