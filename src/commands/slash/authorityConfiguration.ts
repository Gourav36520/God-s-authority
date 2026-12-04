import { SlashCommandBuilder, type ChatInputCommandInteraction, type Role } from 'discord.js';
import type { SlashCommand } from './types.js';
import {
  updateBotData,
  type AuthorityRoleName,
} from '../../storage/jsonStore.js';
import { isServerOwner } from '../../permissions/permissionService.js';

type ConfigurationAction =
  | {
      kind: 'authority';
      roleName: AuthorityRoleName;
      subcommand: string;
      description: string;
      set: boolean;
    }
  | {
      kind: 'permission';
      permission: string;
      subcommand: string;
      description: string;
      set: boolean;
      optionalRole?: boolean;
      fallbackAuthorityRole?: AuthorityRoleName;
    };

async function configureRole(
  interaction: ChatInputCommandInteraction,
  action: ConfigurationAction,
): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    return;
  }

  // Deliberately check the actual guild owner, never a configured bot role.
  if (!isServerOwner(guild, interaction.user.id)) {
    await interaction.reply({ content: 'Only the actual server owner can change role configurations.', ephemeral: true });
    return;
  }

  const roleOptionRequired = action.set || (action.kind === 'permission' && !action.optionalRole);
  const selectedRole = roleOptionRequired
    ? interaction.options.getRole('role', true)
    : action.kind === 'permission' && action.optionalRole
      ? interaction.options.getRole('role', false)
      : null;

  let role: Role | null = null;
  if (selectedRole) {
    try {
      const existingRole = await guild.roles.fetch(selectedRole.id);
      if (!existingRole || existingRole.guild.id !== guild.id) throw new Error('Role unavailable');
      role = existingRole;
    } catch {
      await interaction.reply({ content: 'That role is invalid or no longer exists in this server.', ephemeral: true });
      return;
    }
  }

  await updateBotData((data) => {
    data.guildConfigurations ??= {};
    const configuration = (data.guildConfigurations[guild.id] ??= {});

    if (action.kind === 'authority') {
      configuration.authorityRoles ??= {};
      if (action.set && role) configuration.authorityRoles[action.roleName] = role.id;
      else delete configuration.authorityRoles[action.roleName];
      if (Object.keys(configuration.authorityRoles).length === 0) delete configuration.authorityRoles;
    } else if (role) {
      configuration.permissionRoles ??= {};
      const roleIds = configuration.permissionRoles[action.permission] ?? [];
      if (action.set) {
        if (!roleIds.includes(role.id)) roleIds.push(role.id);
        configuration.permissionRoles[action.permission] = roleIds;
      } else {
        const remainingRoleIds = roleIds.filter((roleId) => roleId !== role.id);
        if (remainingRoleIds.length > 0) {
          configuration.permissionRoles[action.permission] = remainingRoleIds;
        } else {
          delete configuration.permissionRoles[action.permission];
        }
      }
      if (Object.keys(configuration.permissionRoles).length === 0) delete configuration.permissionRoles;
    } else if (action.fallbackAuthorityRole) {
      configuration.authorityRoles ??= {};
      delete configuration.authorityRoles[action.fallbackAuthorityRole];
      if (Object.keys(configuration.authorityRoles).length === 0) delete configuration.authorityRoles;
    }

    if (Object.keys(configuration).length === 0) delete data.guildConfigurations[guild.id];
    if (Object.keys(data.guildConfigurations).length === 0) delete data.guildConfigurations;
  });

  const confirmation = action.set && role
    ? `Configured ${role} for this server.`
    : action.kind === 'permission' && role
      ? `Removed ${role} from the configured roles for /${action.permission}.`
      : `Removed the ${action.kind === 'authority' ? `${action.roleName} authority` : `${action.fallbackAuthorityRole ?? ''} role`} configuration.`;
  await interaction.reply({ content: confirmation, ephemeral: true });
}

function createRoleConfigurationCommand(
  commandName: string,
  description: string,
  actions: ConfigurationAction[],
): SlashCommand {
  const data = new SlashCommandBuilder().setName(commandName).setDescription(description);
  for (const action of actions) {
    data.addSubcommand((subcommand) => {
      subcommand.setName(action.subcommand).setDescription(action.description);
      const needsRoleOption = action.set || action.kind === 'permission';
      if (needsRoleOption) {
        subcommand.addRoleOption((option) => {
          option.setName('role').setDescription('Role to configure');
          if (action.set || (action.kind === 'permission' && !action.optionalRole)) {
            option.setRequired(true);
          }
          return option;
        });
      }
      return subcommand;
    });
  }

  return {
    data,
    async execute(interaction) {
      const selectedSubcommand = interaction.options.getSubcommand();
      let action = actions.find(({ subcommand }) => subcommand === selectedSubcommand);
      // /staff-permissions remove clears Staff authority without a role, or removes only the
      // selected command-access role when a role is supplied.
      if (commandName === 'staff-permissions' && selectedSubcommand === 'remove') {
        action = actions.find((candidate) => candidate.kind === 'permission' && candidate.optionalRole);
      }
      if (!action) {
        await interaction.reply({ content: 'Unknown configuration action.', ephemeral: true });
        return;
      }
      await configureRole(interaction, action);
    },
  };
}

const authorityCommand = (
  commandName: string,
  description: string,
  roleName: AuthorityRoleName,
): SlashCommand => createRoleConfigurationCommand(commandName, description, [
  { kind: 'authority', roleName, subcommand: 'set', description: `Set the ${roleName} role`, set: true },
  { kind: 'authority', roleName, subcommand: 'remove', description: `Remove the ${roleName} role`, set: false },
]);

const permissionCommand = (commandName: string, permissionName: string): SlashCommand => createRoleConfigurationCommand(
  commandName,
  `Configure roles allowed to use /${permissionName} commands`,
  [
    { kind: 'permission', permission: permissionName, subcommand: 'add', description: `Add a role for /${permissionName}`, set: true },
    { kind: 'permission', permission: permissionName, subcommand: 'remove', description: `Remove a role for /${permissionName}`, set: false },
  ],
);

export const authorityConfigurationCommands: SlashCommand[] = [
  authorityCommand('manager', 'Configure the Manager authority role', 'manager'),
  authorityCommand('admin', 'Configure the Admin authority role', 'admin'),
  authorityCommand('mod', 'Configure the Mod authority role', 'mod'),
  createRoleConfigurationCommand('staff-permissions', 'Configure the Staff role and /staff command access', [
    { kind: 'authority', roleName: 'staff', subcommand: 'set', description: 'Set the Staff role', set: true },
    {
      kind: 'permission',
      permission: 'staff',
      subcommand: 'remove',
      description: 'Remove the Staff role, or remove a selected /staff access role',
      set: false,
      optionalRole: true,
      fallbackAuthorityRole: 'staff',
    },
    { kind: 'permission', permission: 'staff', subcommand: 'add', description: 'Add a role for /staff commands', set: true },
  ]),
  createRoleConfigurationCommand('manage', 'Configure the master Whole permission role', [
    { kind: 'authority', roleName: 'whole', subcommand: 'whole', description: 'Set the Whole role', set: true },
    { kind: 'authority', roleName: 'whole', subcommand: 'remove', description: 'Remove the Whole role', set: false },
  ]),
  permissionCommand('timeout-permissions', 'timeout'),
  permissionCommand('warn-permissions', 'warn'),
];
