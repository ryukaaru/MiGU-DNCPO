const { buildPartyEmbed, buildPartyButtons } = require("../uiBuilders");

// Refreshes the live party embed/buttons on the original party message.
// Needed when the update comes from an ephemeral message (the subclass
// picker, assign flow, kick flow, etc.) rather than a direct interaction
// on the party message itself.
async function refreshPartyMessage(client, party, guildId) {
  try {
    const channel = await client.channels.fetch(party.channelId);
    const message = await channel.messages.fetch(party.messageId);
    await message.edit({
      embeds: [buildPartyEmbed(party, guildId)],
      components: buildPartyButtons(party, guildId),
    });
  } catch (err) {
    // Say why in the log (missing permission, deleted message, network ...), then let the caller decide.
    console.error(`Couldn't update the party message ${party.messageId} in channel ${party.channelId}:`, err.message);
    throw err;
  }
}

module.exports = { refreshPartyMessage };
