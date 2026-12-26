const { MessageFlags } = require("discord.js");
const {
  getParty,
  isMember,
  getAllMemberIds,
  updateParty,
  setPartySchedule,
  setPartyReminders,
} = require("../partyManager");
const { isLeaderOrAdmin } = require("../shared/permissions");
const { refreshPartyMessage } = require("./partyMessages");
const { buildReminderPanel } = require("./partyReminders");
const { getTimezone, getDefaultReminders } = require("../guildConfigManager");
const {
  resolveStart,
  dateInputValue,
  hourInputValue,
  SCHEDULE_ERROR_KEYS,
} = require("../shared/timeUtil");
const { splitMessage } = require("../shared/discordLimits");
const { t } = require("../../i18n");

// customId format: party:pingmodal:<messageId>
async function handlePingModalSubmit(interaction, parts) {
  const [, , messageId] = parts;
  const party = getParty(messageId);
  if (!party) {
    return interaction.reply({
      content: t(interaction.guildId, "common.partyGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  // Double-check membership at submit time too — someone could leave the
  // party in the time between opening the modal and submitting it.
  if (!isMember(party, interaction.user.id) && !isLeaderOrAdmin(interaction, party)) {
    return interaction.reply({
      content: t(interaction.guildId, "party.ping.needToJoin"),
      flags: MessageFlags.Ephemeral,
    });
  }

  const message = interaction.fields.getTextInputValue("message");
  const memberIds = getAllMemberIds(party);
  const mentions = memberIds.map((id) => `<@${id}>`).join(" ");

  const [first, ...rest] = splitMessage(
    t(interaction.guildId, "party.ping.broadcast", {
      username: interaction.user.username,
      activity: party.activity,
      message,
      mentions,
    })
  );
  await interaction.reply({ content: first });
  for (const content of rest) await interaction.followUp({ content });
}

// customId format: party:editmodal:<messageId>
async function handleEditModalSubmit(interaction, parts) {
  const [, , messageId] = parts;
  const party = getParty(messageId);
  if (!party) {
    return interaction.reply({
      content: t(interaction.guildId, "common.partyGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  // Re-check permission at submit time too — someone could lose
  // leader/admin status (or the party could change leader) between
  // opening the modal and submitting it.
  if (!isLeaderOrAdmin(interaction, party)) {
    return interaction.reply({
      content: t(interaction.guildId, "party.edit.denied"),
      flags: MessageFlags.Ephemeral,
    });
  }

  const guildId = interaction.guildId;
  const activity = interaction.fields.getTextInputValue("activity").trim();
  const dateRaw = interaction.fields.getTextInputValue("date").trim();
  const hourRaw = interaction.fields.getTextInputValue("hour").trim();
  const timeText = interaction.fields.getTextInputValue("time").trim();
  const tz = getTimezone(guildId);
  const hadStart = Boolean(party.startAt);

  // Date and hour left exactly as they were pre-filled: keep the existing start
  // time as it is (it may already be in the past — that must not block
  // renaming a party that's already running).
  const unchanged =
    hadStart && dateRaw === dateInputValue(party.startAt, tz) && hourRaw === hourInputValue(party.startAt, tz);

  if (unchanged) {
    updateParty(messageId, { activity });
  } else if (dateRaw || hourRaw) {
    const result = resolveStart({ dateRaw, hourRaw, tz });
    if (!result.ok) {
      return interaction.reply({
        content: t(guildId, SCHEDULE_ERROR_KEYS[result.error], {
          raw: result.error === "badDate" ? dateRaw : hourRaw,
          tz,
        }),
        flags: MessageFlags.Ephemeral,
      });
    }
    updateParty(messageId, { activity });
    setPartySchedule(messageId, { startAt: result.startAt });
    // First time this party gets a start time: start from the server's default reminders.
    if (!hadStart) setPartyReminders(messageId, getDefaultReminders(guildId));
  } else {
    // No date/hour: plain free-text time (or none), and no auto reminders.
    updateParty(messageId, { activity });
    setPartySchedule(messageId, { startAt: null, time: timeText });
  }

  await refreshPartyMessage(interaction.client, party, guildId);

  // Newly scheduled -> show the reminder panel (it also confirms how the time was read).
  if (!hadStart && party.startAt) {
    return interaction.reply({ ...buildReminderPanel(party, guildId), flags: MessageFlags.Ephemeral });
  }
  return interaction.reply({
    content: t(guildId, "party.edit.confirm"),
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = { handlePingModalSubmit, handleEditModalSubmit };
