const { buildPartyEmbed, buildPartyButtons } = require("../uiBuilders");

// Refreshes the live party embed/buttons on the original party message.
// Needed when the update comes from an ephemeral message (the subclass
// picker, assign flow, kick flow, etc.) rather than a direct interaction
// on the party message itself.
async function refreshPartyMessage(client, party, guildId) {
  try {
    const channel = await client.channels.fetch(party.channelId);
    const message = await channel.messages.fetch(party.messageId);
    const embed = buildPartyEmbed(party, guildId);
    const edited = await message.edit({ embeds: [embed], components: buildPartyButtons(party, guildId) });

    // One log line per update, including what Discord says it stored, so a
    // "table didn't change" report can be checked against the console.
    const sent = embed.toJSON?.()?.fields?.[0]?.value;
    const stored = edited?.embeds?.[0]?.fields?.[0]?.value;
    const filled = Object.values(party.roles).reduce((n, r) => n + r.members.length, 0);
    console.log(`🔄 Party table updated: message ${party.messageId} (${filled} joined, pid ${process.pid})`);
    if (typeof sent === "string" && typeof stored === "string" && sent !== stored) {
      console.warn(`⚠️ Discord stored a different table than the one sent for message ${party.messageId}`);
    }
  } catch (err) {
    // Say why in the log (missing permission, deleted message, network ...), then let the caller decide.
    console.error(`Couldn't update the party message ${party.messageId} in channel ${party.channelId}:`, err.message);
    throw err;
  }
}

module.exports = { refreshPartyMessage };
