import type { PrefixCommand } from './types.js';
import { administrationPrefixCommands } from './administration.js';
import { manageCommand } from './manage.js';
import { moderationPrefixCommands } from './moderation.js';
import { prefixConfigurationCommand } from './prefix.js';
import { rolePrefixCommands } from './roles.js';
import { staffCommand } from './staff.js';

export const prefixCommands: PrefixCommand[] = [
  prefixConfigurationCommand,
  ...moderationPrefixCommands,
  ...administrationPrefixCommands,
  ...rolePrefixCommands,
  staffCommand,
  manageCommand,
];
