import type { Interaction } from 'discord.js';
import type { SlashCommand } from '../commands/slash/types.js';
import { installInteractionResponseBranding } from '../embeds/response.js';

export async function handleInteraction(
  interaction: Interaction,
  commands: readonly SlashCommand[],
): Promise<void> {
  if (!interaction.isChatInputCommand()) return;
  installInteractionResponseBranding(interaction);

  const command = commands.find(({ data }) => data.name === interaction.commandName);
  if (!command) {
    await interaction.reply({ content: 'That command is not available.', ephemeral: true });
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(`[slash-command] Failed to execute /${interaction.commandName}:`, error);
    const response = { content: 'There was an error while running this command.', ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(response);
    } else {
      await interaction.reply(response);
    }
  }
}
