import type { SlashCommand } from './types.js';
import { authorityConfigurationCommands } from './authorityConfiguration.js';
import { addRoleCommand, createRoleCommand, removeRoleCommand } from './roleManagement.js';

export const slashCommands: SlashCommand[] = [
  ...authorityConfigurationCommands,
  createRoleCommand,
  addRoleCommand,
  removeRoleCommand,
];
