// /setup — the first-time setup wizard (see handlers/setupWizard.js).
// Admins only; the wizard is a private message only the admin sees.

const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const { openWizard } = require("../handlers/setupWizard");
const { t } = require("../i18n");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Guided first-time setup for this server (admins only)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.guildId) {
      return interaction.reply({ content: t(null, "setup.guildOnly"), flags: MessageFlags.Ephemeral });
    }
    // Defense in depth — see the same check in /config.
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: t(interaction.guildId, "setup.denied"), flags: MessageFlags.Ephemeral });
    }
    return interaction.reply({ ...openWizard(interaction.guildId), flags: MessageFlags.Ephemeral });
  },
};
