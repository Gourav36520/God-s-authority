import type { SlashCommand } from './types.js';
import { authorityConfigurationCommands } from './authorityConfiguration.js';

// Register future slash command modules in this array.
export const slashCommands: SlashCommand[] = [...authorityConfigurationCommands];
