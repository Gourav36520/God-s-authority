import {
  AuditLogEvent,
  Channel,
  Collection,
  EmbedBuilder,
  GuildAuditLogsEntry,
  GuildChannel,
  GuildMember,
  Message,
  PartialGuildMember,
  PartialMessage,
  Role,
  User,
  WebhookClient,
  type Client,
} from 'discord.js';
import { config } from '../config.js';
import { loadBotData } from '../storage/jsonStore.js';
import { LOG_CATEGORIES, type LogCategory } from './types.js';

const brand = "GOD'S AUTHORITY";
const footer = 'Developed by: @gourav.s.';
const clients = new Map<string, WebhookClient>();
const seenIncidentKeys = new Map<string, number>();

function formatPermissions(perms: string[]): string {
  if (perms.length === 0) return 'None';
  const text = perms.map((p) => p.replace(/([A-Z])/g, ' $1').trim()).join(', ');
  return text.length > 950 ? `${text.slice(0, 947)}…` : text;
}

function clip(value: string, maximum: number): string {
  return value.length > maximum ? `${value.slice(0, maximum - 3)}...` : value;
}

export class LoggingService {
  private client: Client | null = null;

  init(client: Client): void {
    this.client = client;
  }

  private async send(guildId: string, category: LogCategory, embed: EmbedBuilder): Promise<void> {
    if (!this.client) return;
    try {
      const data = await loadBotData();
      const logging = data.logging?.[guildId];
      if (!logging?.enabled[category]) return;
      const channelId = logging.channels[category];
      const credential = data.loggingWebhooks?.[guildId]?.[category];
      if (!channelId || !credential?.id || !credential.token) {
        console.warn(`[logging] ${category} log skipped: setup or webhook credential unavailable (guild ${guildId}).`);
        return;
      }
      const channel = await this.client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        console.warn(`[logging] ${category} log skipped: destination channel unavailable (guild ${guildId}).`);
        return;
      }
      const key = `${guildId}:${category}`;
      let webhook = clients.get(key);
      if (!webhook) {
        try {
          webhook = new WebhookClient({ id: credential.id, token: credential.token });
        } catch {
          console.warn(`[logging] ${category} log skipped: stored webhook credential is invalid (guild ${guildId}).`);
          return;
        }
        clients.set(key, webhook);
      }
      await webhook.send({
        username: `${brand} • ${category}`,
        ...(config.logoUrl ? { avatarURL: config.logoUrl } : {}),
        embeds: [embed],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      // Do not retry an ambiguous delivery failure: Discord may already have accepted it.
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
      console.warn(`[logging] ${category} webhook delivery failed (guild ${guildId}, code ${code}); not retried.`);
    }
  }

  async logJudgment(options: { guildId: string; target: GuildMember; moderatorId: string; reason: string; savedRoles: string[] }): Promise<void> {
    const embed = new EmbedBuilder().setTitle('⚖️ God\'s Judgment — User Judged').setColor(0xfee75c)
      .setThumbnail(options.target.user.displayAvatarURL())
      .addFields(
        { name: 'User', value: `${options.target.user.tag}\n<@${options.target.id}>`, inline: true },
        { name: 'Moderator', value: `<@${options.moderatorId}>`, inline: true },
        { name: 'Reason', value: options.reason, inline: false },
        { name: `Saved Roles (${options.savedRoles.length})`, value: options.savedRoles.length ? options.savedRoles.map((id) => `<@&${id}>`).join(', ') : 'None', inline: false },
      ).setFooter({ text: `User ID: ${options.target.id}` }).setTimestamp();
    await this.send(options.guildId, 'moderation', embed);
  }

  async logRelease(options: { guildId: string; target: GuildMember; moderatorId: string; reason: string; restoredRoles: string[]; skippedRoles: number }): Promise<void> {
    const embed = new EmbedBuilder().setTitle('✅ God\'s Judgment — User Released').setColor(0x57f287)
      .setThumbnail(options.target.user.displayAvatarURL())
      .addFields(
        { name: 'User', value: `${options.target.user.tag}\n<@${options.target.id}>`, inline: true },
        { name: 'Released By', value: `<@${options.moderatorId}>`, inline: true },
        { name: 'Reason', value: options.reason, inline: false },
        { name: `Roles Restored (${options.restoredRoles.length})`, value: options.restoredRoles.length ? options.restoredRoles.map((id) => `<@&${id}>`).join(', ') : 'None', inline: false },
        ...(options.skippedRoles > 0 ? [{ name: 'Skipped', value: `${options.skippedRoles} deleted role(s) could not be restored.`, inline: false }] : []),
      ).setFooter({ text: `User ID: ${options.target.id}` }).setTimestamp();
    await this.send(options.guildId, 'moderation', embed);
  }

  async logAuditAction(guildId: string, entry: GuildAuditLogsEntry): Promise<void> {
    let embed: EmbedBuilder | null = null;
    const executor = entry.executor;
    const target = entry.target as User | GuildMember | null;
    const reason = entry.reason ?? 'No reason provided';
    const targetTag = target instanceof User ? target.tag : target instanceof GuildMember ? target.user.tag : 'Unknown';
    const targetId = target?.id ?? 'Unknown';
    const executorField = executor ? `${executor.tag}\n<@${executor.id}>` : 'Unknown';
    switch (entry.action) {
      case AuditLogEvent.MemberBanAdd:
        embed = new EmbedBuilder().setTitle('🔨 Member Banned').setColor(0xed4245).addFields(
          { name: 'User', value: `${targetTag}\n<@${targetId}>`, inline: true }, { name: 'Moderator', value: executorField, inline: true }, { name: 'Reason', value: reason, inline: false },
        ).setFooter({ text: `User ID: ${targetId}` }).setTimestamp(); break;
      case AuditLogEvent.MemberBanRemove:
        embed = new EmbedBuilder().setTitle('✅ Member Unbanned').setColor(0x57f287).addFields(
          { name: 'User', value: `${targetTag}\n<@${targetId}>`, inline: true }, { name: 'Moderator', value: executorField, inline: true }, { name: 'Reason', value: reason, inline: false },
        ).setFooter({ text: `User ID: ${targetId}` }).setTimestamp(); break;
      case AuditLogEvent.MemberKick:
        embed = new EmbedBuilder().setTitle('👢 Member Kicked').setColor(0xe67e22).addFields(
          { name: 'User', value: `${targetTag}\n<@${targetId}>`, inline: true }, { name: 'Moderator', value: executorField, inline: true }, { name: 'Reason', value: reason, inline: false },
        ).setFooter({ text: `User ID: ${targetId}` }).setTimestamp(); break;
      case AuditLogEvent.MemberUpdate: {
        const change = entry.changes.find((item) => item.key === 'communication_disabled_until');
        if (!change) break;
        const started = !change.old && change.new;
        const expires = change.new ? `<t:${Math.floor(new Date(change.new as string).getTime() / 1000)}:R>` : null;
        if (started && expires) embed = new EmbedBuilder().setTitle('⏱️ Member Timed Out').setColor(0xe67e22).addFields(
          { name: 'User', value: `${targetTag}\n<@${targetId}>`, inline: true }, { name: 'Moderator', value: executorField, inline: true }, { name: 'Expires', value: expires, inline: true }, { name: 'Reason', value: reason, inline: false },
        ).setFooter({ text: `User ID: ${targetId}` }).setTimestamp();
        else if (!started && !change.new) embed = new EmbedBuilder().setTitle('✅ Timeout Removed').setColor(0x57f287).addFields(
          { name: 'User', value: `${targetTag}\n<@${targetId}>`, inline: true }, { name: 'Moderator', value: executorField, inline: true },
        ).setFooter({ text: `User ID: ${targetId}` }).setTimestamp();
        break;
      }
    }
    if (embed) await this.send(guildId, 'moderation', embed);
  }

  async logMessageDelete(message: Message | PartialMessage): Promise<void> {
    if (!message.guildId) return;
    const content = message.partial || !message.content ? '*Message content unavailable (not cached)*' : clip(message.content, 1024);
    const embed = new EmbedBuilder().setTitle('🗑️ Message Deleted').setColor(0xed4245).addFields(
      { name: 'Author', value: message.author ? `${message.author.tag}\n<@${message.author.id}>` : 'Unknown', inline: true },
      { name: 'Channel', value: `<#${message.channelId}>`, inline: true }, { name: 'Content', value: content, inline: false },
    ).setFooter({ text: `Message ID: ${message.id}` }).setTimestamp();
    if (message.attachments?.size) embed.addFields({ name: 'Attachments', value: message.attachments.map((attachment) => attachment.url).join('\n'), inline: false });
    await this.send(message.guildId, 'messages', embed);
  }

  async logMessageEdit(oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage): Promise<void> {
    if (!newMessage.guildId || newMessage.author?.bot) return;
    const before = oldMessage.partial || !oldMessage.content ? '*Content unavailable*' : clip(oldMessage.content, 512);
    const after = newMessage.content ? clip(newMessage.content, 512) : '*Content unavailable*';
    if (before === after) return;
    const embed = new EmbedBuilder().setTitle('✏️ Message Edited').setColor(0x5865f2).setURL(newMessage.url).addFields(
      { name: 'Author', value: newMessage.author ? `${newMessage.author.tag}\n<@${newMessage.author.id}>` : 'Unknown', inline: true },
      { name: 'Channel', value: `<#${newMessage.channelId}>`, inline: true }, { name: 'Before', value: before, inline: false }, { name: 'After', value: after, inline: false },
    ).setFooter({ text: `Message ID: ${newMessage.id}` }).setTimestamp();
    await this.send(newMessage.guildId, 'messages', embed);
  }

  async logBulkDelete(messages: Collection<string, Message | PartialMessage>, channel: GuildChannel): Promise<void> {
    const embed = new EmbedBuilder().setTitle('🗑️ Bulk Message Delete').setColor(0xed4245).addFields(
      { name: 'Channel', value: `<#${channel.id}>`, inline: true }, { name: 'Messages Deleted', value: messages.size.toString(), inline: true },
    ).setFooter({ text: `Channel ID: ${channel.id}` }).setTimestamp();
    await this.send(channel.guildId, 'messages', embed);
  }

  async logMemberJoin(member: GuildMember): Promise<void> {
    const accountAge = `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`;
    const embed = new EmbedBuilder().setTitle('📥 Member Joined').setColor(0x57f287).setThumbnail(member.user.displayAvatarURL()).addFields(
      { name: 'User', value: `${member.user.tag}\n<@${member.id}>`, inline: true }, { name: 'Account Created', value: accountAge, inline: true }, { name: 'Member Count', value: member.guild.memberCount.toString(), inline: true },
    ).setFooter({ text: `User ID: ${member.id}` }).setTimestamp();
    await this.send(member.guild.id, 'members', embed);
  }

  async logMemberLeave(member: GuildMember | PartialGuildMember): Promise<void> {
    const roles = member.roles.cache.filter((role) => role.id !== member.guild.roles.everyone.id).map((role) => `<@&${role.id}>`);
    const embed = new EmbedBuilder().setTitle('📤 Member Left').setColor(0x99aab5).setThumbnail(member.user?.displayAvatarURL() ?? null).addFields(
      { name: 'User', value: `${member.user?.tag ?? 'Unknown'}\n<@${member.id}>`, inline: true }, { name: 'Roles', value: roles.length ? roles.join(', ') : 'None', inline: false },
    ).setFooter({ text: `User ID: ${member.id}` }).setTimestamp();
    await this.send(member.guild.id, 'members', embed);
  }

  async logMemberUpdate(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember): Promise<void> {
    const guildId = newMember.guild.id;
    const everyoneId = newMember.guild.roles.everyone.id;
    if (oldMember.nickname !== newMember.nickname) {
      const embed = new EmbedBuilder().setTitle('🏷️ Server Nickname Changed').setColor(0x5865f2).setThumbnail(newMember.user.displayAvatarURL()).addFields(
        { name: 'User', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true }, { name: 'Before', value: oldMember.nickname ?? '*None*', inline: true }, { name: 'After', value: newMember.nickname ?? '*Removed*', inline: true },
      ).setFooter({ text: `User ID: ${newMember.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
    const oldRoles = oldMember.roles.cache;
    const added = newMember.roles.cache.filter((role) => !oldRoles.has(role.id) && role.id !== everyoneId);
    const removed = oldRoles.filter((role) => !newMember.roles.cache.has(role.id) && role.id !== everyoneId);
    if (added.size) {
      const embed = new EmbedBuilder().setTitle('✅ Member Role Added').setColor(0x57f287).setThumbnail(newMember.user.displayAvatarURL()).addFields(
        { name: 'User', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true }, { name: `Role${added.size > 1 ? 's' : ''} Added (${added.size})`, value: added.map((role) => `<@&${role.id}> \`${role.name}\``).join('\n'), inline: false },
      ).setFooter({ text: `User ID: ${newMember.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
    if (removed.size) {
      const embed = new EmbedBuilder().setTitle('❌ Member Role Removed').setColor(0xed4245).setThumbnail(newMember.user.displayAvatarURL()).addFields(
        { name: 'User', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true }, { name: `Role${removed.size > 1 ? 's' : ''} Removed (${removed.size})`, value: removed.map((role) => `<@&${role.id}> \`${role.name}\``).join('\n'), inline: false },
      ).setFooter({ text: `User ID: ${newMember.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
  }

  async logUserUpdate(guildId: string, oldUser: User, newUser: User): Promise<void> {
    if (oldUser.username !== newUser.username) {
      const embed = new EmbedBuilder().setTitle('📝 Username Changed').setColor(0x5865f2).setThumbnail(newUser.displayAvatarURL()).addFields(
        { name: 'User', value: `${newUser.tag}\n<@${newUser.id}>`, inline: true }, { name: 'Before', value: `\`${oldUser.username}\``, inline: true }, { name: 'After', value: `\`${newUser.username}\``, inline: true },
      ).setFooter({ text: `User ID: ${newUser.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
    if (oldUser.globalName !== newUser.globalName) {
      const embed = new EmbedBuilder().setTitle('📝 Global Display Name Changed').setColor(0x5865f2).setThumbnail(newUser.displayAvatarURL()).addFields(
        { name: 'User', value: `${newUser.tag}\n<@${newUser.id}>`, inline: true }, { name: 'Before', value: oldUser.globalName ? `\`${oldUser.globalName}\`` : '*None*', inline: true }, { name: 'After', value: newUser.globalName ? `\`${newUser.globalName}\`` : '*Removed*', inline: true },
      ).setFooter({ text: `User ID: ${newUser.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
    if (oldUser.avatar !== newUser.avatar) {
      const embed = new EmbedBuilder().setTitle('🖼️ Avatar Changed').setColor(0x5865f2).setThumbnail(newUser.displayAvatarURL({ size: 256 })).addFields(
        { name: 'User', value: `${newUser.tag}\n<@${newUser.id}>`, inline: true }, { name: 'New Avatar', value: `[View full size](${newUser.displayAvatarURL({ size: 1024 })})`, inline: true },
      ).setFooter({ text: `User ID: ${newUser.id}` }).setTimestamp();
      await this.send(guildId, 'members', embed);
    }
  }

  async logChannelCreate(channel: Channel): Promise<void> {
    if (!channel.isTextBased() && !('name' in channel)) return;
    const gc = channel as GuildChannel;
    const embed = new EmbedBuilder().setTitle('➕ Channel Created').setColor(0x57f287).addFields(
      { name: 'Name', value: `<#${gc.id}> \`${gc.name}\``, inline: true }, { name: 'Type', value: gc.type.toString(), inline: true },
    ).setFooter({ text: `Channel ID: ${gc.id}` }).setTimestamp();
    await this.send(gc.guildId, 'channels', embed);
  }

  async logChannelDelete(channel: Channel): Promise<void> {
    if (!('name' in channel)) return;
    const gc = channel as GuildChannel;
    const embed = new EmbedBuilder().setTitle('🗑️ Channel Deleted').setColor(0xed4245).addFields(
      { name: 'Name', value: `\`${gc.name}\``, inline: true }, { name: 'Type', value: gc.type.toString(), inline: true },
    ).setFooter({ text: `Channel ID: ${gc.id}` }).setTimestamp();
    await this.send(gc.guildId, 'channels', embed);
  }

  async logChannelUpdate(oldChannel: Channel, newChannel: Channel): Promise<void> {
    if (!('name' in oldChannel) || !('name' in newChannel)) return;
    const oldGC = oldChannel as GuildChannel;
    const newGC = newChannel as GuildChannel;
    const changes: { name: string; value: string; inline: boolean }[] = [];
    if (oldGC.name !== newGC.name) changes.push({ name: 'Name', value: `\`${oldGC.name}\` → \`${newGC.name}\``, inline: false });
    if ('topic' in oldGC && 'topic' in newGC && oldGC.topic !== newGC.topic) changes.push({ name: 'Topic', value: `**Before:** ${oldGC.topic ?? '*None*'}\n**After:** ${newGC.topic ?? '*None*'}`, inline: false });
    if (!changes.length) return;
    const embed = new EmbedBuilder().setTitle('✏️ Channel Updated').setColor(0x5865f2).addFields(
      { name: 'Channel', value: `<#${newGC.id}>`, inline: true }, ...changes,
    ).setFooter({ text: `Channel ID: ${newGC.id}` }).setTimestamp();
    await this.send(newGC.guildId, 'channels', embed);
  }

  async logRoleCreate(role: Role): Promise<void> {
    let creator = '*Unknown — audit log unavailable*';
    try {
      const logs = await role.guild.fetchAuditLogs({ type: AuditLogEvent.RoleCreate, limit: 5 });
      const entry = logs.entries.find((item) => (item.target as { id?: string } | null)?.id === role.id);
      if (entry?.executor) creator = `${entry.executor.tag}\n<@${entry.executor.id}>`;
    } catch { /* Missing View Audit Log permission leaves creator unavailable. */ }
    const permissions = role.permissions.toArray();
    const embed = new EmbedBuilder().setTitle('➕ Role Created').setColor(role.color || 0x57f287).addFields(
      { name: 'Name', value: `<@&${role.id}> \`${role.name}\``, inline: true }, { name: 'Created By', value: creator, inline: true }, { name: 'Role ID', value: `\`${role.id}\``, inline: true }, { name: 'Color', value: role.hexColor, inline: true }, { name: 'Position', value: role.position.toString(), inline: true }, { name: 'Hoisted', value: role.hoist ? 'Yes' : 'No', inline: true }, { name: 'Mentionable', value: role.mentionable ? 'Yes' : 'No', inline: true }, { name: `Permissions (${permissions.length})`, value: formatPermissions(permissions), inline: false },
    ).setFooter({ text: `Role ID: ${role.id}` }).setTimestamp();
    await this.send(role.guild.id, 'roles', embed);
  }

  async logRoleDelete(role: Role): Promise<void> {
    const embed = new EmbedBuilder().setTitle('🗑️ Role Deleted').setColor(0xed4245).addFields(
      { name: 'Name', value: `\`${role.name}\``, inline: true }, { name: 'Color', value: role.hexColor, inline: true }, { name: 'Role ID', value: `\`${role.id}\``, inline: true },
    ).setFooter({ text: `Role ID: ${role.id}` }).setTimestamp();
    await this.send(role.guild.id, 'roles', embed);
  }

  async logRoleUpdate(oldRole: Role, newRole: Role): Promise<void> {
    const changes: { name: string; value: string; inline: boolean }[] = [];
    if (oldRole.name !== newRole.name) changes.push({ name: 'Name', value: `\`${oldRole.name}\` → \`${newRole.name}\``, inline: false });
    if (oldRole.color !== newRole.color) changes.push({ name: 'Color', value: `${oldRole.hexColor} → ${newRole.hexColor}`, inline: true });
    if (oldRole.position !== newRole.position) changes.push({ name: 'Position', value: `${oldRole.position} → ${newRole.position}`, inline: true });
    if (oldRole.hoist !== newRole.hoist) changes.push({ name: 'Hoisted', value: `${oldRole.hoist ? 'Yes' : 'No'} → ${newRole.hoist ? 'Yes' : 'No'}`, inline: true });
    if (oldRole.mentionable !== newRole.mentionable) changes.push({ name: 'Mentionable', value: `${oldRole.mentionable ? 'Yes' : 'No'} → ${newRole.mentionable ? 'Yes' : 'No'}`, inline: true });
    if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
      const oldPermissions = oldRole.permissions.toArray(); const newPermissions = newRole.permissions.toArray();
      const added = newPermissions.filter((permission) => !oldPermissions.includes(permission)); const removed = oldPermissions.filter((permission) => !newPermissions.includes(permission));
      if (added.length) changes.push({ name: `Permissions Added (${added.length})`, value: formatPermissions(added), inline: false });
      if (removed.length) changes.push({ name: `Permissions Removed (${removed.length})`, value: formatPermissions(removed), inline: false });
    }
    if (!changes.length) return;
    const embed = new EmbedBuilder().setTitle('✏️ Role Updated').setColor(newRole.color || 0x5865f2).addFields(
      { name: 'Role', value: `<@&${newRole.id}>`, inline: true }, ...changes,
    ).setFooter({ text: `Role ID: ${newRole.id}` }).setTimestamp();
    await this.send(newRole.guild.id, 'roles', embed);
  }

  async logSecurityTrigger(options: { guildId: string; module: string; member: GuildMember; action: string; reason: string; extra?: { name: string; value: string; inline?: boolean }[] }): Promise<void> {
    const embed = new EmbedBuilder().setTitle(`🛡️ Security Trigger — ${options.module}`).setColor(0xe67e22).setThumbnail(options.member.user.displayAvatarURL()).addFields(
      { name: 'User', value: `${options.member.user.tag}\n<@${options.member.id}>`, inline: true }, { name: 'Action Taken', value: options.action, inline: true }, { name: 'Reason', value: options.reason, inline: false }, ...(options.extra ?? []),
    ).setFooter({ text: `User ID: ${options.member.id} • ${options.module}` }).setTimestamp();
    await this.send(options.guildId, 'security', embed);
  }

  async logAntiNukeIncident(entry: GuildAuditLogsEntry, guildId: string): Promise<void> {
    const key = `${guildId}:${entry.id}`;
    const now = Date.now();
    for (const [seen, time] of seenIncidentKeys) if (now - time > 60_000) seenIncidentKeys.delete(seen);
    if (seenIncidentKeys.has(key)) return;
    seenIncidentKeys.set(key, now);
    const detector = mapAuditDetector(entry.action);
    if (!detector) return;
    const executor = entry.executor;
    const details = (entry.changes ?? []).slice(0, 8).map((change) => {
      const oldValue = change.old === undefined ? '' : ` ${clip(String(change.old), 100)} →`;
      const newValue = change.new === undefined ? '' : ` ${clip(String(change.new), 100)}`;
      return `${change.key}:${oldValue}${newValue}`.slice(0, 250);
    });
    const targetId = entry.targetId;
    const embed = new EmbedBuilder().setTitle(`Anti-Nuke · ${detector}`).setColor(0xfaa61a)
      .setDescription(`**Action:** ${detector}\n**Outcome:** Incident recorded; no automatic Anti-Nuke response is configured in GOD'S AUTHORITY.`)
      .addFields(
        { name: 'Executor', value: executor ? `ID \`${executor.id}\` · type ${executor.bot ? 'bot' : 'human'}` : 'Unknown executor; audit log did not identify one.', inline: true },
        { name: 'Target', value: targetId ? `ID \`${targetId}\`` : 'Unknown target', inline: true },
        { name: 'Threshold', value: '1 event(s)', inline: true },
        { name: 'Response', value: 'log', inline: true },
        { name: 'Incident ID', value: `\`${entry.id}\``, inline: true },
        { name: 'Details', value: clip(JSON.stringify({ auditEntryId: entry.id, auditAction: String(entry.action), changes: details }), 900), inline: false },
      ).setTimestamp(entry.createdAt);
    await this.send(guildId, 'antinuke', embed);
  }
}

function mapAuditDetector(action: AuditLogEvent): string | null {
  switch (action) {
    case AuditLogEvent.ChannelCreate: return 'channel-create';
    case AuditLogEvent.ChannelDelete: return 'channel-delete';
    case AuditLogEvent.ChannelUpdate: return 'channel-update';
    case AuditLogEvent.MemberKick: return 'member-kick';
    case AuditLogEvent.MemberBanAdd: return 'member-ban';
    case AuditLogEvent.RoleCreate: return 'role-create';
    case AuditLogEvent.RoleDelete: return 'role-delete';
    case AuditLogEvent.RoleUpdate: return 'role-update';
    case AuditLogEvent.MemberRoleUpdate: return 'mass-role-change';
    case AuditLogEvent.WebhookCreate: return 'webhook-create';
    case AuditLogEvent.WebhookDelete: return 'webhook-delete';
    case AuditLogEvent.WebhookUpdate: return 'webhook-update';
    case AuditLogEvent.IntegrationCreate:
    case AuditLogEvent.IntegrationUpdate:
    case AuditLogEvent.IntegrationDelete: return 'integration-change';
    case AuditLogEvent.GuildUpdate: return 'guild-update';
    case AuditLogEvent.EmojiCreate:
    case AuditLogEvent.EmojiDelete:
    case AuditLogEvent.EmojiUpdate:
    case AuditLogEvent.StickerCreate:
    case AuditLogEvent.StickerDelete:
    case AuditLogEvent.StickerUpdate: return 'emoji-sticker-change';
    case AuditLogEvent.InviteCreate: return 'invite-create';
    case AuditLogEvent.InviteDelete: return 'invite-delete';
    case AuditLogEvent.BotAdd: return 'bot-add';
    default: return null;
  }
}

export const loggingService = new LoggingService();
export { LOG_CATEGORIES };
