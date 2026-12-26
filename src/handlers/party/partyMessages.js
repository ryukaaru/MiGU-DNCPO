const { buildPartyEmbed, buildPartyButtons } = require("../uiBuilders");

const RECHECK_MS = 1500;

// Compares the table we sent with the one Discord says it stored. Returns
// null when they match (ignoring whitespace differences Discord may apply),
// otherwise the first differing line, for the console.
function describeTableDiff(sent, stored) {
  if (typeof sent !== "string" || typeof stored !== "string") return null;
  const lines = (v) => v.trim().split("\n").map((l) => l.trim());
  const a = lines(sent);
  const b = lines(stored);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) {
      return { line: i + 1, sent: a[i] ?? "(missing)", stored: b[i] ?? "(missing)", sentLines: a.length, storedLines: b.length };
    }
  }
  return null;
}

// The whole roster (a big party spreads it over several fields).
const rosterOf = (embed) => embed?.fields?.map((field) => field.value).join("\n");
const storedRosterOf = (message) => rosterOf(message?.embeds?.[0]);

// Refreshes the live party embed/buttons on the original party message.
// Needed when the update comes from an ephemeral message (the subclass
// picker, assign flow, kick flow, etc.) rather than a direct interaction
// on the party message itself.
//
// After editing it checks what Discord stored. If that isn't the table we
// sent, the difference is printed and the message is checked again a moment
// later (and re-sent once if it is still wrong).
async function refreshPartyMessage(client, party, guildId) {
  try {
    const channel = await client.channels.fetch(party.channelId);
    const message = await channel.messages.fetch(party.messageId);
    const embed = buildPartyEmbed(party, guildId);
    const edited = await message.edit({ embeds: [embed], components: buildPartyButtons(party, guildId) });

    const filled = Object.values(party.roles).reduce((n, r) => n + r.members.length, 0);
    console.log(`🔄 Party table updated: message ${party.messageId} (${filled} joined, pid ${process.pid})`);

    const sent = rosterOf(embed.toJSON?.());
    const diff = describeTableDiff(sent, storedRosterOf(edited));
    if (diff) {
      console.warn(
        `⚠️ Discord stored a different table than the one sent for message ${party.messageId}\n` +
          `   first difference at line ${diff.line} (sent ${diff.sentLines} lines, stored ${diff.storedLines})\n` +
          `   sent:   ${diff.sent}\n   stored: ${diff.stored}`
      );
      recheck(channel, party, guildId, sent);
    }
  } catch (err) {
    // Say why in the log (missing permission, deleted message, network ...), then let the caller decide.
    console.error(`Couldn't update the party message ${party.messageId} in channel ${party.channelId}:`, err.message);
    throw err;
  }
}

// Looks at the message again after a short wait. If it still isn't the table
// we sent, re-sends the party's CURRENT state once.
function recheck(channel, party, guildId, sent) {
  const timer = setTimeout(async () => {
    try {
      const fresh = await channel.messages.fetch(party.messageId, { force: true });
      const diff = describeTableDiff(sent, storedRosterOf(fresh));
      if (!diff) {
        console.log(`✅ Message ${party.messageId} shows the right table when checked again.`);
        return;
      }
      console.warn(`⚠️ Message ${party.messageId} still differs after ${RECHECK_MS} ms (line ${diff.line}); re-sending once.`);
      const embed = buildPartyEmbed(party, guildId);
      const again = await fresh.edit({ embeds: [embed], components: buildPartyButtons(party, guildId) });
      const diff2 = describeTableDiff(rosterOf(embed.toJSON?.()), storedRosterOf(again));
      console.log(diff2 ? `❌ Still different after re-sending (line ${diff2.line}).` : `✅ Right table after re-sending.`);
    } catch (err) {
      console.error(`Re-check of message ${party.messageId} failed:`, err.message);
    }
  }, RECHECK_MS);
  timer.unref?.();
}

module.exports = { refreshPartyMessage, describeTableDiff };
