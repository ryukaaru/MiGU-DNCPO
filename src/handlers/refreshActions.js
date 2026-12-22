// 🔄 Refresh buttons: redraw a table from the saved data when it looks stale
// (a missed Discord edit, a client that didn't redraw, ...). Anyone may press
// them — they only re-display what is already saved and change nothing.
// The press is answered by editing the message itself, so the redraw
// doesn't depend on a separate fetch or a long-lived cached copy.

const { MessageFlags } = require("discord.js");
const { buildPartyEmbed, buildPartyButtons } = require("./uiBuilders");
const { getLoot } = require("./lootManager");
const { buildLootRecapEmbed, buildLootButtons } = require("./loot/lootUiBuilders");
const { buildPayoutPayload } = require("./loot/lootPayout");
const { t } = require("../i18n");

// customId: party:refresh (on the party message; `party` is resolved by the caller)
async function handlePartyRefresh(interaction, party) {
  return interaction.update({
    embeds: [buildPartyEmbed(party, interaction.guildId)],
    components: buildPartyButtons(party, interaction.guildId),
  });
}

const gone = (interaction) =>
  interaction.reply({ content: t(interaction.guildId, "loot.edit.recordGone"), flags: MessageFlags.Ephemeral });

// customId: party:lootrefresh:<recapMessageId>
async function handleLootRefresh(interaction, parts) {
  const recapMessageId = parts[2];
  const record = getLoot(recapMessageId);
  if (!record) return gone(interaction);
  return interaction.update({
    embeds: [buildLootRecapEmbed(record, interaction.guildId)],
    components: buildLootButtons(recapMessageId, record, interaction.guildId),
  });
}

// customId: party:payoutrefresh:<recapMessageId>
async function handlePayoutRefresh(interaction, parts) {
  const recapMessageId = parts[2];
  const record = getLoot(recapMessageId);
  if (!record) return gone(interaction);
  return interaction.update(await buildPayoutPayload(interaction, record, recapMessageId));
}

module.exports = { handlePartyRefresh, handleLootRefresh, handlePayoutRefresh };
