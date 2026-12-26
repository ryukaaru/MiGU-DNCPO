const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { isFull, getAllMemberIds } = require("./partyManager");
const { getRoleCode, getRoleEmoji } = require("./jobManager");
const { displayTime, formatOffsets } = require("./shared/timeUtil");
const { rosterFields } = require("./shared/discordLimits");
const { t } = require("../i18n");

// Builds a roster-line code like "Tank", "FLX2" — the role's short code, with
// a number suffix only when that role has more than one slot (a single-slot
// role like Healer just shows "Healer", not "Healer1").
function getSlotCode(roleKey, index, cap, guildId) {
  // Public/voice parties have no roles — slots are just numbered 1..N.
  if (roleKey === "member") return String(index + 1);
  const prefix = getRoleCode(guildId, roleKey);
  return cap > 1 ? `${prefix}${index + 1}` : prefix;
}

function buildPartyEmbed(party, guildId) {
  const embed = new EmbedBuilder()
    .setTitle(`🗡️ ${party.activity}`)
    .setColor(isFull(party) ? 0x2ecc71 : 0x5865f2)
    .setFooter({
      text: t(
        guildId,
        isFull(party)
          ? "party.embed.full"
          : party.type === "standard" || !party.type
            ? "party.embed.tapToJoin"
            : "party.embed.tapToJoinPublic"
      ),
    })
    .setTimestamp(party.createdAt);

  const details = [];
  // A real start time shows as a Discord timestamp (each person sees their own
  // local time, plus "in 2 hours"); otherwise the typed free-text time.
  const when = displayTime(party);
  if (when) details.push(t(guildId, "party.embed.when", { time: when }));
  if (party.startAt && party.reminders?.length) {
    details.push(t(guildId, "party.embed.reminders", { list: formatOffsets(party.reminders) }));
  }
  details.push(t(guildId, "party.embed.leader", { leaderId: party.leaderId }));
  if (party.note) details.push(t(guildId, "party.embed.note", { note: party.note }));

  const totalCap = Object.values(party.roles).reduce((sum, r) => sum + r.cap, 0);
  const totalJoined = getAllMemberIds(party).length;
  details.push(
    `\n${t(guildId, "party.embed.status", {
      status: t(guildId, isFull(party) ? "party.embed.statusFull" : "party.embed.statusOpen"),
    })}`
  );
  details.push(t(guildId, "party.embed.members", { joined: totalJoined, total: totalCap }));
  if (party.nestType) details.push(t(guildId, "party.embed.raidNest", { nestType: party.nestType }));

  embed.setDescription(details.join("\n"));

  const rosterEntries = [];
  for (const [roleKey, role] of Object.entries(party.roles)) {
    for (let i = 0; i < role.cap; i++) {
      const code = getSlotCode(roleKey, i, role.cap, guildId);
      const member = role.members[i];
      const value = member
        ? `${member.subclass ? `${member.subclass} ` : ""}<@${member.userId}>`
        : t(guildId, "party.embed.openSlot");
      rosterEntries.push({ code, value });
    }
  }
  const maxCodeLength = Math.max(...rosterEntries.map((e) => e.code.length));
  const rosterLines = rosterEntries.map((e) => `\`${e.code.padEnd(maxCodeLength)}\` : ${e.value}`);
  // Big parties need several fields (1024 characters each).
  embed.addFields(...rosterFields(rosterLines));

  return embed;
}

function buildPartyButtons(party, guildId) {
  const rows = [];
  let row = new ActionRowBuilder();

  const roleKeys = Object.keys(party.roles);
  roleKeys.forEach((roleKey, i) => {
    const role = party.roles[roleKey];
    const full = role.members.length >= role.cap;
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`party:join:${roleKey}`)
        .setLabel(getRoleCode(guildId, roleKey))
        .setEmoji(getRoleEmoji(guildId, roleKey))
        .setStyle(full ? ButtonStyle.Secondary : ButtonStyle.Primary)
        .setDisabled(full)
    );
    // Wrap after 3 role buttons per row (Discord's actual max is 5, but 3
    // keeps rows balanced/neat instead of one packed row + a lonely leftover).
    if ((i + 1) % 3 === 0) {
      rows.push(row);
      row = new ActionRowBuilder();
    }
  });

  // Always push whatever's left in the role-buttons row (even a partial
  // one) before starting a fresh row for the action buttons — otherwise
  // role buttons and these can overflow past the 5-per-row limit together.
  if (row.components.length > 0) {
    rows.push(row);
  }

  // Row 1: Ping / Leave / Assign / Edit (4 buttons — still under Discord's
  // 5-per-row cap). Row 2: Kick / Finish / Disband (3 buttons). Keeping
  // this at 2 extra rows total matters: with up to 7 distinct roles
  // wrapping into up to 3 role-button rows, 2 more action rows lands
  // exactly at Discord's hard 5-row-per-message limit.
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("party:ping")
        .setLabel(t(guildId, "party.buttons.ping"))
        .setEmoji("📣")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("party:leave")
        .setLabel(t(guildId, "party.buttons.leave"))
        .setEmoji("🚪")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("party:assign")
        .setLabel(t(guildId, "party.buttons.assign"))
        .setEmoji("👑")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("party:edit")
        .setLabel(t(guildId, "party.buttons.edit"))
        .setEmoji("✏️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("party:refresh")
        .setLabel(t(guildId, "common.refreshButton"))
        .setEmoji("🔄")
        .setStyle(ButtonStyle.Secondary)
    )
  );
  const lastRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("party:kick")
        .setLabel(t(guildId, "party.buttons.kick"))
        .setEmoji("👢")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("party:finish")
        .setLabel(t(guildId, "party.buttons.finish"))
        .setEmoji("✅")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("party:disband")
        .setLabel(t(guildId, "party.buttons.disband"))
        .setEmoji("💥")
        .setStyle(ButtonStyle.Danger)
  );
  // Only parties with a real start time have reminders to manage.
  if (party.startAt) {
    lastRow.addComponents(
      new ButtonBuilder()
        .setCustomId("party:remind")
        .setLabel(t(guildId, "party.buttons.remind"))
        .setEmoji("🔔")
        .setStyle(ButtonStyle.Secondary)
    );
  }
  rows.push(lastRow);

  return rows;
}

module.exports = { buildPartyEmbed, buildPartyButtons, getSlotCode };
