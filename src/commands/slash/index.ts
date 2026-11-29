import type { SlashCommand } from './types.js';
import { authorityConfigurationCommands } from './authorityConfiguration.js';
import { moderationCommands } from './moderation.js';

export const slashCommands: SlashCommand[] = [
  ...authorityConfigurationCommands,
  ...moderationCommands,
];
