import type { PrefixCommand } from './types.js';
import { manageCommand } from './manage.js';
import { prefixConfigurationCommand } from './prefix.js';
import { staffCommand } from './staff.js';

export const prefixCommands: PrefixCommand[] = [prefixConfigurationCommand, staffCommand, manageCommand];
