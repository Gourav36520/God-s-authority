import {
  AuditLogEvent,
  EmbedBuilder,
  WebhookClient,
  type AuditLogEvent as AuditLogEntry,
  type Channel,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildMember,
  type Message,
  type Role,
} from 'discord.js';
import { loadBotData } from '../storage/jsonStore.js';
import type { LogCategory, StoredLoggingWebhook } from './types.js';

const registeredClients = new WeakSet<Client>();
const webhookClients = new Map<string, { credential: StoredLoggingWebhook; client: WebhookClient }>();
const MAX_FIELD_LENGTH = 1_000;

function truncate(value: string, maximum = MAX_FIELD_LENGTH): string {
  return value.length > maximum ? `${value.slice(0, maximum - 1)}…` : value;
}

function display(value: unknown): string {
  if (typeof value === 'string') return value || '(empty)';
  if (value === null || value === undefined) return '(unavailable)';
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function logEmbed(title: string, description: string, fields: Array<{ name: string; value: string }> = []): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0xd4af37)
    .setTitle(truncate(title, 256))
    .setDescription(truncate(description, 4_000))
    .setTimestamp();
  for (const field of fields.slice(0, 20)) {
    embed.addFields({ name: truncate(field.name, 256), value: truncate(field.value || '(none)'), inline: true });
  }
  return embed;
}

async function sendLog(guild: Guild, category: LogCategory, embed: EmbedBuilder): Promise<void> {
  try {
    const data = await loadBotData();
    const logging = data.logging?.[guild.id];
    const credential = data.loggingWebhooks?.[guild.id]?.[category];
    if (!logging?.enabled[category] || !logging.channels[category] || !credential?.id || !credential.token) return;

    const cacheKey = `${guild.id}:${category}`;
    let cached = webhookClients.get(cacheKey);
    if (!cached || cached.credential.id !== credential.id || cached.credential.token !== credential.token) {
      cached?.client.destroy();
      cached = { credential, client: new WebhookClient({ id: credential.id, token: credential.token }) };
      webhookClients.set(cacheKey, cached);
    }
    await cached.client.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`[logging] Could not forward ${category} event for guild ${guild.id}:`, error);
  }
}

function memberField(member: GuildMember): string {
  return `${member.user.tag} (${member.id})`;
}

async function messageLog(message: Message, title: string, description: string): Promise<void> {
  const guild = message.guild;
  if (!guild) return;
  await sendLog(guild, 'messages', logEmbed(title, description, [
    { name: 'Author', value: message.author ? `${message.author.tag} (${message.author.id})` : '(unknown)' },
    { name: 'Channel', value: `<#${message.channelId}>` },
    { name: 'Message ID', value: message.id },
  ]));
}

async function handleMessageUpdate(oldMessage: Message, newMessage: Message): Promise<void> {
  const message = newMessage.partial ? await newMessage.fetch().catch(() => newMessage) : newMessage;
  const old = oldMessage.partial ? await oldMessage.fetch().catch(() => oldMessage) : oldMessage;
  if (old.content === message.content && old.attachments.size === message.attachments.size) return;
  await messageLog(message, 'Message edited', `Before: ${truncate(old.content || '(content unavailable)', 1_500)}\nAfter: ${truncate(message.content || '(content unavailable)', 1_500)}`);
}

async function handleMessageDelete(message: Message): Promise<void> {
  const resolved = message.partial ? await message.fetch().catch(() => message) : message;
  await messageLog(resolved, 'Message deleted', truncate(resolved.content || '(content unavailable)', 1_500));
}

function auditCategory(action: AuditLogEvent): LogCategory[] {
  const routes = new Set<AuditLogEvent>([
    AuditLogEvent.MemberKick,
    AuditLogEvent.MemberBanAdd,
    AuditLogEvent.MemberPrune,
    AuditLogEvent.MemberUpdate,
  ]);
  const security = new Set<AuditLogEvent>([
    AuditLogEvent.BotAdd,
    AuditLogEvent.GuildUpdate,
    AuditLogEvent.WebhookCreate,
    AuditLogEvent.WebhookUpdate,
    AuditLogEvent.WebhookDelete,
    AuditLogEvent.InviteCreate,
    AuditLogEvent.InviteDelete,
    AuditLogEvent.IntegrationCreate,
    AuditLogEvent.IntegrationUpdate,
    AuditLogEvent.IntegrationDelete,
  ]);
  const antinuke = new Set<AuditLogEvent>([
    AuditLogEvent.MemberKick,
    AuditLogEvent.MemberBanAdd,
    AuditLogEvent.RoleCreate,
    AuditLogEvent.RoleUpdate,
    AuditLogEvent.RoleDelete,
    AuditLogEvent.ChannelCreate,
    AuditLogEvent.ChannelUpdate,
    AuditLogEvent.ChannelDelete,
    AuditLogEvent.WebhookCreate,
    AuditLogEvent.WebhookUpdate,
    AuditLogEvent.WebhookDelete,
    AuditLogEvent.BotAdd,
    AuditLogEvent.GuildUpdate,
  ]);
  const categories: LogCategory[] = [];
  if (routes.has(action)) categories.push('moderation');
  if (security.has(action)) categories.push('security');
  if (antinuke.has(action)) categories.push('antinuke');
  return categories;
}

function auditFields(entry: GuildAuditLogsEntry): Array<{ name: string; value: string }> {
  const fields: Array<{ name: string; value: string }> = [
    { name: 'Action', value: String(entry.action) },
    { name: 'Target', value: entry.targetId ?? '(unknown)' },
    { name: 'Executor', value: entry.executor ? `${entry.executor.tag} (${entry.executor.id})` : entry.executorId ?? '(unknown)' },
    { name: 'Reason', value: entry.reason ?? '(no reason provided)' },
  ];
  if (entry.changes?.length) {
    fields.push({ name: 'Changes', value: entry.changes.map((change) => `${change.key}: ${display(change.old)} → ${display(change.new)}`).join('\n') });
  }
  return fields;
}

async function handleAuditEntry(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  const categories = auditCategory(entry.action);
  if (!categories.length) return;
  const embed = logEmbed('Guild audit event', `Audit entry ${entry.id}`, auditFields(entry));
  await Promise.all(categories.map((category) => sendLog(guild, category, embed)));
}

function handleSafely(name: string, handler: (...args: never[]) => Promise<void>): (...args: never[]) => void {
  return (...args) => {
    void handler(...args).catch((error: unknown) => console.error(`[logging] ${name} listener failed:`, error));
  };
}

export function registerLoggingEventListeners(client: Client): void {
  if (registeredClients.has(client)) return;
  registeredClients.add(client);

  client.on('messageUpdate', handleSafely('messageUpdate', handleMessageUpdate as (...args: never[]) => Promise<void>));
  client.on('messageDelete', handleSafely('messageDelete', handleMessageDelete as (...args: never[]) => Promise<void>));
  client.on('guildMemberAdd', handleSafely('guildMemberAdd', async (member: GuildMember) => {
    await sendLog(member.guild, 'members', logEmbed('Member joined', memberField(member)));
  }) as (...args: never[]) => void);
  client.on('guildMemberRemove', handleSafely('guildMemberRemove', async (member: GuildMember) => {
    await sendLog(member.guild, 'members', logEmbed('Member left', memberField(member)));
  }) as (...args: never[]) => void);
  client.on('guildMemberUpdate', handleSafely('guildMemberUpdate', async (oldMember: GuildMember, newMember: GuildMember) => {
    const before = oldMember.roles.cache.map((role) => role.id).sort().join(', ') || '(none)';
    const after = newMember.roles.cache.map((role) => role.id).sort().join(', ') || '(none)';
    await sendLog(newMember.guild, 'members', logEmbed('Member updated', memberField(newMember), [
      { name: 'Nickname before', value: oldMember.nickname ?? '(none)' },
      { name: 'Nickname after', value: newMember.nickname ?? '(none)' },
      { name: 'Roles before', value: before },
      { name: 'Roles after', value: after },
    ]));
  }) as (...args: never[]) => void);
  client.on('channelCreate', handleSafely('channelCreate', async (channel: Channel) => {
    if (channel.guild) await sendLog(channel.guild, 'channels', logEmbed('Channel created', `${channel.name} (${channel.id})`));
  }) as (...args: never[]) => void);
  client.on('channelDelete', handleSafely('channelDelete', async (channel: Channel) => {
    if (channel.guild) await sendLog(channel.guild, 'channels', logEmbed('Channel deleted', `${channel.name} (${channel.id})`));
  }) as (...args: never[]) => void);
  client.on('channelUpdate', handleSafely('channelUpdate', async (oldChannel: Channel, newChannel: Channel) => {
    if (newChannel.guild) await sendLog(newChannel.guild, 'channels', logEmbed('Channel updated', `${oldChannel.name} (${newChannel.id})`, [
      { name: 'Name before', value: oldChannel.name },
      { name: 'Name after', value: newChannel.name },
      { name: 'Type', value: String(newChannel.type) },
    ]));
  }) as (...args: never[]) => void);
  client.on('roleCreate', handleSafely('roleCreate', async (role: Role) => {
    await sendLog(role.guild, 'roles', logEmbed('Role created', `${role.name} (${role.id})`));
  }) as (...args: never[]) => void);
  client.on('roleDelete', handleSafely('roleDelete', async (role: Role) => {
    await sendLog(role.guild, 'roles', logEmbed('Role deleted', `${role.name} (${role.id})`));
  }) as (...args: never[]) => void);
  client.on('roleUpdate', handleSafely('roleUpdate', async (oldRole: Role, newRole: Role) => {
    await sendLog(newRole.guild, 'roles', logEmbed('Role updated', `${newRole.name} (${newRole.id})`, [
      { name: 'Name before', value: oldRole.name },
      { name: 'Name after', value: newRole.name },
      { name: 'Permissions before', value: oldRole.permissions.bitfield.toString() },
      { name: 'Permissions after', value: newRole.permissions.bitfield.toString() },
    ]));
  }) as (...args: never[]) => void);
  client.on('guildAuditLogEntryCreate', handleSafely('guildAuditLogEntryCreate', handleAuditEntry as (...args: never[]) => Promise<void>));

  console.info('[logging] Registered message, member, channel, role, moderation, security, and antinuke event listeners.');
}

void (0 as unknown as AuditLogEntry);
