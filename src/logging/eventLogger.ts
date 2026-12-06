import {
  AuditLogEvent,
  EmbedBuilder,
  WebhookClient,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildBasedChannel,
  type GuildMember,
  type Message,
  type PartialMessage,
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

function safely<Args extends unknown[]>(eventName: string, handler: (...args: Args) => Promise<void>): (...args: Args) => void {
  return (...args) => {
    void handler(...args).catch((error: unknown) => console.error(`[logging] ${eventName} listener failed:`, error));
  };
}

function memberDescription(member: GuildMember): string {
  return `${member.user.tag} (${member.id})`;
}

async function logMessage(message: Message | PartialMessage, title: string, description: string): Promise<void> {
  const guild = message.guild;
  if (!guild) return;
  await sendLog(guild, 'messages', logEmbed(title, description, [
    { name: 'Author', value: message.author ? `${message.author.tag} (${message.author.id})` : '(unknown)' },
    { name: 'Channel', value: `<#${message.channelId}>` },
    { name: 'Message ID', value: message.id },
  ]));
}

async function onMessageUpdate(oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage): Promise<void> {
  const oldResolved = oldMessage.partial ? await oldMessage.fetch().catch(() => oldMessage) : oldMessage;
  const newResolved = newMessage.partial ? await newMessage.fetch().catch(() => newMessage) : newMessage;
  if (oldResolved.content === newResolved.content
    && oldResolved.attachments.size === newResolved.attachments.size) return;
  await logMessage(newResolved, 'Message edited',
    `Before: ${truncate(oldResolved.content || '(content unavailable)', 1_500)}\nAfter: ${truncate(newResolved.content || '(content unavailable)', 1_500)}`);
}

async function onMessageDelete(message: Message | PartialMessage): Promise<void> {
  const resolved = message.partial ? await message.fetch().catch(() => message) : message;
  await logMessage(resolved, 'Message deleted', truncate(resolved.content || '(content unavailable)', 1_500));
}

function auditCategories(action: AuditLogEvent): LogCategory[] {
  const categories: LogCategory[] = [];
  if ([AuditLogEvent.MemberKick, AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberPrune, AuditLogEvent.MemberUpdate].includes(action)) {
    categories.push('moderation');
  }
  if ([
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
  ].includes(action)) categories.push('security');
  if ([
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
  ].includes(action)) categories.push('antinuke');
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

async function onAuditLogEntry(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  const categories = auditCategories(entry.action);
  if (!categories.length) return;
  const embed = logEmbed('Guild audit event', `Audit entry ${entry.id}`, auditFields(entry));
  await Promise.all(categories.map((category) => sendLog(guild, category, embed)));
}

export function registerLoggingEventListeners(client: Client): void {
  if (registeredClients.has(client)) return;
  registeredClients.add(client);

  client.on('messageUpdate', safely('messageUpdate', onMessageUpdate));
  client.on('messageDelete', safely('messageDelete', onMessageDelete));
  client.on('guildMemberAdd', safely('guildMemberAdd', async (member: GuildMember) => {
    await sendLog(member.guild, 'members', logEmbed('Member joined', memberDescription(member)));
  }));
  client.on('guildMemberRemove', safely('guildMemberRemove', async (member: GuildMember) => {
    await sendLog(member.guild, 'members', logEmbed('Member left', memberDescription(member)));
  }));
  client.on('guildMemberUpdate', safely('guildMemberUpdate', async (oldMember: GuildMember, newMember: GuildMember) => {
    await sendLog(newMember.guild, 'members', logEmbed('Member updated', memberDescription(newMember), [
      { name: 'Nickname before', value: oldMember.nickname ?? '(none)' },
      { name: 'Nickname after', value: newMember.nickname ?? '(none)' },
      { name: 'Roles before', value: oldMember.roles.cache.map((role) => role.id).sort().join(', ') || '(none)' },
      { name: 'Roles after', value: newMember.roles.cache.map((role) => role.id).sort().join(', ') || '(none)' },
    ]));
  }));
  client.on('channelCreate', safely('channelCreate', async (channel: GuildBasedChannel) => {
    await sendLog(channel.guild, 'channels', logEmbed('Channel created', `${channel.name} (${channel.id})`));
  }));
  client.on('channelDelete', safely('channelDelete', async (channel: GuildBasedChannel) => {
    await sendLog(channel.guild, 'channels', logEmbed('Channel deleted', `${channel.name} (${channel.id})`));
  }));
  client.on('channelUpdate', safely('channelUpdate', async (oldChannel: GuildBasedChannel, newChannel: GuildBasedChannel) => {
    await sendLog(newChannel.guild, 'channels', logEmbed('Channel updated', `${oldChannel.name} (${newChannel.id})`, [
      { name: 'Name before', value: oldChannel.name },
      { name: 'Name after', value: newChannel.name },
      { name: 'Type', value: String(newChannel.type) },
    ]));
  }));
  client.on('roleCreate', safely('roleCreate', async (role: Role) => {
    await sendLog(role.guild, 'roles', logEmbed('Role created', `${role.name} (${role.id})`));
  }));
  client.on('roleDelete', safely('roleDelete', async (role: Role) => {
    await sendLog(role.guild, 'roles', logEmbed('Role deleted', `${role.name} (${role.id})`));
  }));
  client.on('roleUpdate', safely('roleUpdate', async (oldRole: Role, newRole: Role) => {
    await sendLog(newRole.guild, 'roles', logEmbed('Role updated', `${newRole.name} (${newRole.id})`, [
      { name: 'Name before', value: oldRole.name },
      { name: 'Name after', value: newRole.name },
      { name: 'Permissions before', value: oldRole.permissions.bitfield.toString() },
      { name: 'Permissions after', value: newRole.permissions.bitfield.toString() },
    ]));
  }));
  client.on('guildAuditLogEntryCreate', safely('guildAuditLogEntryCreate', onAuditLogEntry));

  console.info('[logging] Registered message, member, channel, role, moderation, security, and antinuke listeners.');
}
