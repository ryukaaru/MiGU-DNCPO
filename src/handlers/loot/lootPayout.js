// The PAYOUT button: posts (or refreshes) a table in the thread showing, for
// every member, their STAMP, their equal share and what they actually get.
//
//   member payout = equal share of (sold gold − stamp gold − tax)
//                   + gold value of their own STAMP
//
// The table message is remembered on the loot record (payoutMessageId), so
// pressing PAYOUT again — or changing anything on the recap afterwards —
// updates that same message instead of piling up new ones.

const { MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { getLoot, setPayoutMessage } = require("../lootManager");
const {
  computeLootSummary,
  memberPayout,
  buildSummaryLines,
  canManageLoot,
  allItemsSold,
  formatPrice,
} = require("./lootUiBuilders");
const { pack, FIELD_LIMIT } = require("../shared/discordLimits");
const { t } = require("../../i18n");

const NAME_WIDTH = 12;

// Best-effort display name for a user ID: server nickname, else username,
// else the raw ID. Cleaned up so it can't break the monospace code block.
async function resolveName(interaction, userId) {
  let name = null;
  try {
    if (interaction.guild) {
      const member = await interaction.guild.members.fetch(userId);
      name = member.displayName;
    }
  } catch (err) {
    // Left the server, or the fetch failed — try the plain user lookup.
  }
  if (!name) {
    try {
      const user = await interaction.client.users.fetch(userId);
      name = user.globalName ?? user.username;
    } catch (err) {
      // Fall through to the raw ID.
    }
  }
  name = (name ?? userId).replace(/`/g, "'").replace(/\s+/g, " ").trim();
  return name.length > NAME_WIDTH ? `${name.slice(0, NAME_WIDTH - 1)}…` : name;
}

// Lays the table out as aligned monospace text (to go inside a code block).
// `compact` (big rosters) leaves out the Share column — it is the same for
// everyone and already in the summary — and keeps only the STAMP count.
function buildTable(rows, guildId, compact = false) {
  const header = {
    name: t(guildId, "loot.payout.colName"),
    stamp: t(guildId, "loot.payout.colStamp"),
    share: t(guildId, "loot.payout.colShare"),
    total: t(guildId, "loot.payout.colTotal"),
  };
  const width = (key) => Math.max(header[key].length, ...rows.map((r) => r[key].length));
  const w = { name: width("name"), stamp: width("stamp"), share: width("share"), total: width("total") };
  const numW = String(rows.length).length;

  const countW = compact ? Math.max(1, ...rows.map((r) => r.count.length)) : 0;
  const line = (num, r, paid) => {
    const middle = compact
      ? r.count.padStart(countW)
      : `${r.stamp.padStart(w.stamp)}  ${r.share.padStart(w.share)}`;
    return `${num.padStart(numW)}  ${r.name.padEnd(w.name)}  ${middle}  ${r.total.padStart(w.total)}${paid ? `  ${paid}` : ""}`;
  };

  const lines = [line("#", { ...header, count: "🎟" }, "")];
  rows.forEach((r, i) => lines.push(line(String(i + 1), r, r.paid ? "✅" : "")));
  return lines.join("\n");
}

// Builds the message payload (embed + Mark paid button) for a loot record.
async function buildPayoutPayload(interaction, record, recapMessageId) {
  const guildId = interaction.guildId;
  const summary = computeLootSummary(record);
  const roster = record.roster ?? [];

  const names = await Promise.all(roster.map((entry) => resolveName(interaction, entry.userId)));
  const rows = roster.map((entry, i) => {
    const { stampGold, total } = memberPayout(entry, summary);
    const stampCount = entry.stamp || 0;
    return {
      name: names[i],
      // "<gold value> gold (<stamp count>)", e.g. 2 stamp @ 6 -> "12 gold (2)"
      stamp:
        stampCount > 0
          ? t(guildId, "loot.payout.stampCell", { gold: formatPrice(stampGold), count: formatPrice(stampCount) })
          : "0",
      count: formatPrice(stampCount),
      share: formatPrice(summary.perMember),
      total: formatPrice(total),
      paid: entry.paid,
    };
  });

  const description = [...buildSummaryLines(summary, guildId), "", t(guildId, "loot.payout.membersHeading")].join("\n");

  // The table is cut into code blocks of at most one embed field each.
  const [first, ...others] = pack(buildTable(rows, guildId, rows.length > 40).split("\n"), FIELD_LIMIT - 8);
  const block = (text) => `\`\`\`\n${text}\n\`\`\``;

  const embed = new EmbedBuilder()
    .setTitle(t(guildId, "loot.payout.title", { activity: record.activity }))
    .setDescription(`${description}\n${block(first)}`)
    .setColor(0x2ecc71)
    .setFooter({ text: t(guildId, "loot.payout.footer") });
  if (others.length > 0) embed.addFields(...others.map((text) => ({ name: "\u200b", value: block(text) })));

  const allPaid = roster.length > 0 && roster.every((entry) => entry.paid);
  // Close/Open Thread is one stacked button: while an auto-close timer is
  // pending it becomes OPEN THREAD (press = cancel the timer).
  const closePending = Boolean(record.closeAt);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:markpaidbtn:${recapMessageId}`)
      .setLabel(t(guildId, "loot.payout.markPaidButton"))
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
      .setDisabled(allPaid),
    new ButtonBuilder()
      .setCustomId(`party:payoutpingbtn:${recapMessageId}`)
      .setLabel(t(guildId, "loot.payout.pingButton"))
      .setEmoji("📣")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`party:closethreadbtn:${recapMessageId}`)
      .setLabel(t(guildId, closePending ? "loot.buttons.openThread" : "loot.buttons.closeThread"))
      .setEmoji(closePending ? "🔓" : "🔒")
      .setStyle(closePending ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`party:payoutrefresh:${recapMessageId}`)
      .setLabel(t(guildId, "common.refreshButton"))
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`party:deletelootbtn:${recapMessageId}`)
      .setLabel(t(guildId, "loot.buttons.delete"))
      .setEmoji("🗑️")
      .setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// Button: PAYOUT on the recap. Posts the payout table in the thread, or
// refreshes the one that's already there.
// customId: party:gajibtn:<recapMessageId>
async function handlePayoutBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const guildId = interaction.guildId;
  const record = getLoot(recapMessageId);

  if (!record) {
    return interaction.reply({ content: t(guildId, "loot.gaji.recordGone"), flags: MessageFlags.Ephemeral });
  }
  if (!canManageLoot(interaction, record)) {
    return interaction.reply({
      content: t(guildId, "loot.edit.noPermission", {
        lootHolder: record.lootHolder,
        leaderId: record.leaderId ?? record.lootHolder,
      }),
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!allItemsSold(record)) {
    return interaction.reply({ content: t(guildId, "loot.payout.notAllSold"), flags: MessageFlags.Ephemeral });
  }
  if (!record.roster || record.roster.length === 0) {
    return interaction.reply({ content: t(guildId, "loot.payout.noRoster"), flags: MessageFlags.Ephemeral });
  }

  // Looking up names can take a moment — acknowledge first.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const payload = await buildPayoutPayload(interaction, record, recapMessageId);

  if (record.payoutMessageId) {
    try {
      const existing = await interaction.channel.messages.fetch(record.payoutMessageId);
      await existing.edit(payload);
      return interaction.editReply({ content: t(guildId, "loot.payout.updated") });
    } catch (err) {
      // The old table was deleted — post a fresh one below.
    }
  }

  try {
    const sent = await interaction.channel.send(payload);
    setPayoutMessage(recapMessageId, sent.id);
  } catch (err) {
    return interaction.editReply({ content: t(guildId, "loot.payout.failed") });
  }
  return interaction.editReply({ content: t(guildId, "loot.payout.posted") });
}

// Called after anything that changes the numbers (sold price, stamp, tax,
// loot edit, marking someone paid): if a payout table was already posted,
// bring it up to date. Best effort — never throws.
async function refreshPayoutIfExists(interaction, recapMessageId, record) {
  if (!record?.payoutMessageId) return;
  try {
    const existing = await interaction.channel.messages.fetch(record.payoutMessageId);
    await existing.edit(await buildPayoutPayload(interaction, record, recapMessageId));
  } catch (err) {
    // Table message was deleted — nothing to refresh.
  }
}

module.exports = { handlePayoutBtn, refreshPayoutIfExists, buildPayoutPayload };
