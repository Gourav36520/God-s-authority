import { AuditLogEvent, Client, Events, type Channel, type GuildChannel, type GuildMember, type GuildTextBasedChannel, type Message, type PartialGuildMember, type PartialMessage, type Role, type User, type ReadonlyCollection } from 'discord.js';
import { loggingService } from './service.js';

export function registerLoggingHandlers(client: Client): void {
  client.on(Events.MessageDelete, (message: Message | PartialMessage) => {
    if (!message.guildId || message.author?.bot) return;
    void loggingService.logMessageDelete(message);
  });
  client.on(Events.MessageUpdate, (oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage) => {
    if (!newMessage.guildId || newMessage.author?.bot) return;
    void loggingService.logMessageEdit(oldMessage, newMessage);
  });
  client.on(Events.MessageBulkDelete, (messages: ReadonlyCollection<string, Message | PartialMessage>, channel: GuildTextBasedChannel) => {
    if (!('guildId' in channel)) return;
    void loggingService.logBulkDelete(messages as never, channel as unknown as GuildChannel);
  });
  client.on(Events.GuildMemberAdd, (member: GuildMember) => void loggingService.logMemberJoin(member));
  client.on(Events.GuildMemberRemove, (member: GuildMember | PartialGuildMember) => void loggingService.logMemberLeave(member));
  client.on(Events.GuildMemberUpdate, (oldMember: GuildMember | PartialGuildMember, newMember: GuildMember) => void loggingService.logMemberUpdate(oldMember, newMember));
  client.on(Events.UserUpdate, async (oldUser: User, newUser: User) => {
    if (oldUser.username === newUser.username && oldUser.globalName === newUser.globalName && oldUser.avatar === newUser.avatar) return;
    for (const guild of client.guilds.cache.values()) {
      const member = guild.members.cache.get(newUser.id) ?? await guild.members.fetch(newUser.id).catch(() => null);
      if (member) await loggingService.logUserUpdate(guild.id, oldUser, newUser);
    }
  });
  client.on(Events.ChannelCreate, (channel) => void loggingService.logChannelCreate(channel as unknown as Channel));
  client.on(Events.ChannelDelete, (channel) => void loggingService.logChannelDelete(channel as Channel));
  client.on(Events.ChannelUpdate, (oldChannel, newChannel) => void loggingService.logChannelUpdate(oldChannel as Channel, newChannel as Channel));
  client.on(Events.GuildRoleCreate, (role: Role) => {
    const timer = setTimeout(() => void loggingService.logRoleCreate(role), 1_500);
    timer.unref?.();
  });
  client.on(Events.GuildRoleDelete, (role: Role) => void loggingService.logRoleDelete(role));
  client.on(Events.GuildRoleUpdate, (oldRole: Role, newRole: Role) => void loggingService.logRoleUpdate(oldRole, newRole));
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    if ([AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberBanRemove, AuditLogEvent.MemberKick, AuditLogEvent.MemberUpdate].includes(entry.action)) {
      void loggingService.logAuditAction(guild.id, entry);
    }
    void loggingService.logAntiNukeIncident(entry, guild.id);
  });
}
