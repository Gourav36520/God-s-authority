import type { SlashCommand } from './types.js';
import { authorityConfigurationCommands } from './authorityConfiguration.js';
import { addRoleCommand, createRoleCommand, removeRoleCommand } from './roleManagement.js';
import { moderationCommands, untimeoutModerationCommand } from './moderation.js';
import { staffAppointmentCommand } from './staffAppointment.js';
import { authorityActionCommands } from './authorityActions.js';

export const slashCommands: SlashCommand[] = [
  ...authorityConfigurationCommands,
  staffAppointmentCommand,
  createRoleCommand,
  addRoleCommand,
  removeRoleCommand,
  ...moderationCommands,
  untimeoutModerationCommand,
  ...authorityActionCommands.filter((command) => command.data.name !== 'untimeout'),
];
