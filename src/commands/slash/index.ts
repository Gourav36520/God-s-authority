import type { SlashCommand } from './types.js';
import { authorityConfigurationCommands } from './authorityConfiguration.js';
import { addRoleCommand, createRoleCommand, removeRoleCommand } from './roleManagement.js';
import { moderationCommands, untimeoutModerationCommand } from './moderation.js';
import { staffAppointmentCommand } from './staffAppointment.js';
import { authorityActionCommands } from './authorityActions.js';
import { logCommand } from './log.js';

export const slashCommands: SlashCommand[] = [
  logCommand,
  ...authorityConfigurationCommands,
  staffAppointmentCommand,
  createRoleCommand,
  addRoleCommand,
  removeRoleCommand,
  ...moderationCommands,
  untimeoutModerationCommand,
  ...authorityActionCommands.filter((command) => command.data.name !== 'untimeout'),
];
