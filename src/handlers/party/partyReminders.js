// The "🔔 Reminders" panel: the party leader (or an admin) picks when the bot
// pings the party before it starts — any mix of quick picks (1 day, 12 hours,
// 2 hours, 30 minutes, 5 minutes) and their own times ("45m", "3h").
//
// customIds:
//   party:remind                       button on the party message
//   party:remindsel:<messageId>        quick-pick menu (multi-select)
//   party:remindcustom:<messageId>     "Custom…" button -> modal
//   party:remindoff:<messageId>        "Turn off" button
//   party:remindmodal:<messageId>      the custom-times modal

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require("discord.js");
const { getParty, setPartyReminders } = require("../partyManager");
const { isLeaderOrAdmin } = require("../shared/permissions");
const { refreshPartyMessage } = require("./partyMessages");
const { getTimezone } = require("../guildConfigManager");
const {
  REMINDER_PRESETS,
  MAX_REMINDERS,
  parseReminderList,
  formatOffsets,
  displayTime,
} = require("../shared/timeUtil");
const { t } = require("../../i18n");

const ephemeral = MessageFlags.Ephemeral;

function buildReminderPanel(party, guildId) {
  const current = party.reminders ?? [];
  const content = t(guildId, "party.remind.panel", {
    activity: party.activity,
    when: displayTime(party) ?? "—",
    tz: getTimezone(guildId),
    list: formatOffsets(current),
  });

  const select = new StringSelectMenuBuilder()
    .setCustomId(`party:remindsel:${party.messageId}`)
    .setPlaceholder(t(guildId, "party.remind.placeholder"))
    .setMinValues(0)
    .setMaxValues(REMINDER_PRESETS.length)
    .addOptions(
      REMINDER_PRESETS.map((minutes) => ({
        label: t(guildId, `party.remind.preset.${minutes}`),
        value: String(minutes),
        default: current.includes(minutes),
      }))
    );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:remindcustom:${party.messageId}`)
      .setLabel(t(guildId, "party.remind.custom"))
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`party:remindoff:${party.messageId}`)
      .setLabel(t(guildId, "party.remind.off"))
      .setEmoji("🔕")
      .setStyle(ButtonStyle.Secondary)
  );

  return { content, components: [new ActionRowBuilder().addComponents(select), buttons] };
}

// Loads the party and checks the clicker may change its reminders; answers the
// interaction itself (and returns null) when they can't.
async function loadForReminders(interaction, messageId) {
  const guildId = interaction.guildId;
  const party = getParty(messageId);
  if (!party) {
    await interaction.reply({ content: t(guildId, "common.partyGone"), flags: ephemeral });
    return null;
  }
  if (!isLeaderOrAdmin(interaction, party)) {
    await interaction.reply({ content: t(guildId, "party.remind.denied"), flags: ephemeral });
    return null;
  }
  if (!party.startAt) {
    await interaction.reply({ content: t(guildId, "party.remind.noStart"), flags: ephemeral });
    return null;
  }
  return party;
}

// Stores a new list and refreshes the "🔔 Reminders:" line on the party embed.
async function applyReminders(interaction, party, minutes) {
  const updated = setPartyReminders(party.messageId, minutes.slice(0, MAX_REMINDERS));
  await refreshPartyMessage(interaction.client, updated, interaction.guildId).catch(() => {});
  return updated;
}

// Button on the party message.
async function handleRemindBtn(interaction, party) {
  const guildId = interaction.guildId;
  if (!isLeaderOrAdmin(interaction, party)) {
    return interaction.reply({ content: t(guildId, "party.remind.denied"), flags: ephemeral });
  }
  if (!party.startAt) {
    return interaction.reply({ content: t(guildId, "party.remind.noStart"), flags: ephemeral });
  }
  return interaction.reply({ ...buildReminderPanel(party, guildId), flags: ephemeral });
}

// Quick-pick menu. Times typed with "Custom…" (not one of the quick picks) are kept.
async function handleRemindSelect(interaction, parts) {
  const party = await loadForReminders(interaction, parts[2]);
  if (!party) return;
  const picked = interaction.values.map(Number);
  const custom = (party.reminders ?? []).filter((m) => !REMINDER_PRESETS.includes(m));
  const updated = await applyReminders(interaction, party, [...picked, ...custom]);
  return interaction.update(buildReminderPanel(updated, interaction.guildId));
}

async function handleRemindOffBtn(interaction, parts) {
  const party = await loadForReminders(interaction, parts[2]);
  if (!party) return;
  const updated = await applyReminders(interaction, party, []);
  return interaction.update(buildReminderPanel(updated, interaction.guildId));
}

async function handleRemindCustomBtn(interaction, parts) {
  const party = await loadForReminders(interaction, parts[2]);
  if (!party) return;
  const guildId = interaction.guildId;

  const input = new TextInputBuilder()
    .setCustomId("times")
    .setLabel(t(guildId, "party.remind.modalLabel"))
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(t(guildId, "party.remind.modalPlaceholder"))
    .setRequired(false)
    .setMaxLength(100);
  const existing = (party.reminders ?? []).length ? formatOffsets(party.reminders) : "";
  if (existing) input.setValue(existing);

  const modal = new ModalBuilder()
    .setCustomId(`party:remindmodal:${party.messageId}`)
    .setTitle(t(guildId, "party.remind.modalTitle"))
    .addComponents(new ActionRowBuilder().addComponents(input));
  return interaction.showModal(modal);
}

async function handleRemindModal(interaction, parts) {
  const party = await loadForReminders(interaction, parts[2]);
  if (!party) return;
  const guildId = interaction.guildId;

  const minutes = parseReminderList(interaction.fields.getTextInputValue("times"));
  if (minutes === null) {
    return interaction.reply({
      content: t(guildId, "party.remind.invalid", { max: String(MAX_REMINDERS) }),
      flags: ephemeral,
    });
  }

  const updated = await applyReminders(interaction, party, minutes);
  // Submitted from the ephemeral panel -> refresh that panel in place.
  if (interaction.isFromMessage?.()) return interaction.update(buildReminderPanel(updated, guildId));
  return interaction.reply({
    content: t(guildId, "party.remind.saved", { list: formatOffsets(updated.reminders) }),
    flags: ephemeral,
  });
}

module.exports = {
  buildReminderPanel,
  handleRemindBtn,
  handleRemindSelect,
  handleRemindOffBtn,
  handleRemindCustomBtn,
  handleRemindModal,
};
