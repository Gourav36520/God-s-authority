import { SlashCommandBuilder, type ChatInputCommandInteraction, type Role } from 'discord.js';
import type { SlashCommand } from './types.js';
import {
  updateBotData,
  type AuthorityRoleName,
} from '../../storage/jsonStore.js';
import { isServerOwner } from '../../permissions/permissionService.js';

type ConfigurationAction =
  | { kind: 'authority'; roleName: AuthorityRoleName; subcommand: string; description: string; set: boolean }
  | { kind: 'permission'; permission: string; subcommand: string; description: string; set: boolean };

async function configureRole(
  interaction: ChatInputCommandInteraction,
  action: ConfigurationAction,
): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    return;
  }

  if (!isServerOwner(guild, interaction.user.id)) {
    await interaction.reply({ content: 'Only the actual server owner can change role configurations.', ephemeral: true });
    return;
  }

  const role: Role | null = action.set ? interaction.options.getRole('role', true) : null;
  if (role) {
    try {
      const existingRole = await guild.roles.fetch(role.id);
      if (!existingRole || existingRole.guild.id !== guild.id) throw new Error('Role unavailable');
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
    } else {
      configuration.permissionRoles ??= {};
      const roleIds = configuration.permissionRoles[action.permission] ?? [];
      if (action.set && role && !roleIds.includes(role.id)) roleIds.push(role.id);
      if (!action.set && roleIds.length > 0) {
        // remove is intentionally a complete reset for this command's configured roles.
        delete configuration.permissionRoles[action.permission];
      } else if (action.set) {
        configuration.permissionRoles[action.permission] = roleIds;
      }
      if (Object.keys(configuration.permissionRoles).length === 0) delete configuration.permissionRoles;
    }

    if (Object.keys(configuration).length === 0) delete data.guildConfigurations[guild.id];
    if (Object.keys(data.guildConfigurations).length === 0) delete data.guildConfigurations;
  });

  const confirmation = action.set && role
    ? `Configured ${role} for this server.`
    : `Removed the ${action.kind === 'authority' ? `${action.roleName} authority` : `command permission role for ${action.permission}`} configuration.`;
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
      if (action.set) {
        subcommand.addRoleOption((option) =>
          option.setName('role').setDescription('Role to configure').setRequired(true),
        );
      }
      return subcommand;
    });
  }

  return {
    data,
    async execute(interaction) {
      const action = actions.find(({ subcommand }) => subcommand === interaction.options.getSubcommand());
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

const permissionCommand = (commandName: string): SlashCommand => createRoleConfigurationCommand(
  commandName,
  `Configure roles allowed to use /${commandName} commands`,
  [
    { kind: 'permission', permission: commandName, subcommand: 'add', description: `Add a role for /${commandName}`, set: true },
    { kind: 'permission', permission: commandName, subcommand: 'remove', description: `Remove configured roles for /${commandName}`, set: false },
  ],
);

export const authorityConfigurationCommands: SlashCommand[] = [
  authorityCommand('manager', 'Configure the Manager authority role', 'manager'),
  authorityCommand('admin', 'Configure the Admin authority role', 'admin'),
  authorityCommand('mod', 'Configure the Mod authority role', 'mod'),
  createRoleConfigurationCommand('staff', 'Configure the Staff role and /staff command access', [
    { kind: 'authority', roleName: 'staff', subcommand: 'set', description: 'Set the Staff role', set: true },
    { kind: 'authority', roleName: 'staff', subcommand: 'remove', description: 'Remove the Staff role', set: false },
    { kind: 'permission', permission: 'staff', subcommand: 'add', description: 'Add a role for /staff commands', set: true },
    { kind: 'permission', permission: 'staff', subcommand: 'remove-access', description: 'Remove configured /staff command roles', set: false },
  ]),
  createRoleConfigurationCommand('manage', 'Configure the master Whole permission role', [
    { kind: 'authority', roleName: 'whole', subcommand: 'whole', description: 'Set the Whole role', set: true },
    { kind: 'authority', roleName: 'whole', subcommand: 'remove', description: 'Remove the Whole role', set: false },
  ]),
  permissionCommand('timeout'),
  permissionCommand('warn'),
];
