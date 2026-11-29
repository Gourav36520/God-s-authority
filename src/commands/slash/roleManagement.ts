import { PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Guild, type GuildMember, type Role } from 'discord.js';
import type { SlashCommand } from './types.js';
import { hasCommandPermission } from '../../permissions/permissionService.js';

async function getAuthorizedGuild(
  interaction: ChatInputCommandInteraction,
  permission: 'create role' | 'add role' | 'remove role',
): Promise<Guild | null> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    return null;
  }

  try {
    const member = await guild.members.fetch(interaction.user.id);
    if (!await hasCommandPermission(guild, member, permission, { authorityLevelOnly: 'manager' })) {
      await interaction.reply({ content: 'Only a Manager or the actual server owner can use this command.', ephemeral: true });
      return null;
    }
  } catch (error) {
    console.error(`[slash-command] Could not verify permission for /${permission}:`, error);
    await interaction.reply({ content: 'Could not verify your server permissions. Please try again.', ephemeral: true });
    return null;
  }

  return guild;
}

async function getBotMember(interaction: ChatInputCommandInteraction, guild: Guild): Promise<GuildMember | null> {
  try {
    const botMember = guild.members.me ?? await guild.members.fetchMe();
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({ content: 'The bot needs the Manage Roles permission to do that.', ephemeral: true });
      return null;
    }
    return botMember;
  } catch (error) {
    console.error('[slash-command] Could not verify bot role permissions:', error);
    await interaction.reply({ content: 'Could not verify the bot’s role permissions. Please try again.', ephemeral: true });
    return null;
  }
}

async function getAssignableRole(
  interaction: ChatInputCommandInteraction,
  guild: Guild,
  botMember: GuildMember,
): Promise<Role | null> {
  const selectedRole = interaction.options.getRole('role', true);
  try {
    const role = await guild.roles.fetch(selectedRole.id);
    if (!role || role.guild.id !== guild.id || role.id === guild.id || role.managed || !role.editable
      || botMember.roles.highest.comparePositionTo(role) <= 0) {
      await interaction.reply({ content: 'That role is invalid, managed, @everyone, or above the bot’s highest role.', ephemeral: true });
      return null;
    }
    return role;
  } catch (error) {
    console.error('[slash-command] Could not validate selected role:', error);
    await interaction.reply({ content: 'That role could not be validated or is no longer available.', ephemeral: true });
    return null;
  }
}

async function getTargetMember(
  interaction: ChatInputCommandInteraction,
  guild: Guild,
  botMember: GuildMember,
): Promise<GuildMember | null> {
  const user = interaction.options.getUser('member', true);
  try {
    const member = await guild.members.fetch(user.id);
    if (member.guild.id !== guild.id || member.id === guild.ownerId
      || botMember.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      await interaction.reply({ content: 'That member is not manageable by the bot due to server role hierarchy.', ephemeral: true });
      return null;
    }
    return member;
  } catch (error) {
    console.error('[slash-command] Could not validate target member:', error);
    await interaction.reply({ content: 'That user is not a valid member of this server.', ephemeral: true });
    return null;
  }
}

async function handleRoleAssignment(
  interaction: ChatInputCommandInteraction,
  action: 'add' | 'remove',
): Promise<void> {
  const permission = `${action} role` as const;
  const guild = await getAuthorizedGuild(interaction, permission);
  if (!guild) return;

  const botMember = await getBotMember(interaction, guild);
  if (!botMember) return;
  const [member, role] = await Promise.all([
    getTargetMember(interaction, guild, botMember),
    getAssignableRole(interaction, guild, botMember),
  ]);
  if (!member || !role) return;

  if (action === 'add' && member.roles.cache.has(role.id)) {
    await interaction.reply({ content: `${member} already has ${role}.`, ephemeral: true });
    return;
  }
  if (action === 'remove' && !member.roles.cache.has(role.id)) {
    await interaction.reply({ content: `${member} does not have ${role}.`, ephemeral: true });
    return;
  }

  try {
    if (action === 'add') await member.roles.add(role);
    else await member.roles.remove(role);
    await interaction.reply({ content: `${action === 'add' ? 'Added' : 'Removed'} ${role} ${action === 'add' ? 'to' : 'from'} ${member}.`, ephemeral: true });
  } catch (error) {
    console.error(`[slash-command] Failed to ${action} role:`, error);
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    await interaction.reply({
      content: code === 50013 || code === 50001
        ? 'The bot lacks permission or role hierarchy to change that member’s roles.'
        : 'Discord could not update that member’s roles. Please check the bot’s permissions and try again.',
      ephemeral: true,
    });
  }
}

export const createRoleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('create')
    .setDescription('Create a server role')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('role')
      .setDescription('Create a new role')
      .addStringOption((option) => option.setName('name').setDescription('Name for the new role').setRequired(true))),
  async execute(interaction) {
    const guild = await getAuthorizedGuild(interaction, 'create role');
    if (!guild) return;
    const botMember = await getBotMember(interaction, guild);
    if (!botMember) return;

    if (botMember.roles.highest.id === guild.id) {
      await interaction.reply({ content: 'The bot needs a role above @everyone to safely manage newly created roles.', ephemeral: true });
      return;
    }

    const name = interaction.options.getString('name', true).trim();
    if (!name || name.length > 100) {
      await interaction.reply({ content: 'Role names must be between 1 and 100 characters.', ephemeral: true });
      return;
    }

    try {
      const role = await guild.roles.create({ name, reason: `Created by ${interaction.user.tag} using /create role` });
      if (!role.editable || botMember.roles.highest.comparePositionTo(role) <= 0) {
        try {
          await role.delete('New role failed bot hierarchy safety check');
        } catch (cleanupError) {
          console.error('[slash-command] Could not remove newly created role after hierarchy check:', cleanupError);
          await interaction.reply({ content: `Created ${role}, but the bot cannot safely manage it. Please review or remove the role manually.`, ephemeral: true });
          return;
        }
        await interaction.reply({ content: 'The role was not retained because it is not below the bot’s highest role.', ephemeral: true });
        return;
      }
      await interaction.reply({ content: `Created ${role}.`, ephemeral: true });
    } catch (error) {
      console.error('[slash-command] Failed to create role:', error);
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      await interaction.reply({
        content: code === 50013 || code === 50001
          ? 'The bot lacks permission to create or manage roles.'
          : 'Discord could not create that role. Please check the bot’s permissions and try again.',
        ephemeral: true,
      });
    }
  },
};

export const addRoleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('add')
    .setDescription('Add a role to a server member')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('role')
      .setDescription('Add an existing role to a member')
      .addUserOption((option) => option.setName('member').setDescription('Member to update').setRequired(true))
      .addRoleOption((option) => option.setName('role').setDescription('Role to add').setRequired(true))),
  execute(interaction) {
    return handleRoleAssignment(interaction, 'add');
  },
};

export const removeRoleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Remove a role from a server member')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('role')
      .setDescription('Remove a role from a member')
      .addUserOption((option) => option.setName('member').setDescription('Member to update').setRequired(true))
      .addRoleOption((option) => option.setName('role').setDescription('Role to remove').setRequired(true))),
  execute(interaction) {
    return handleRoleAssignment(interaction, 'remove');
  },
};
