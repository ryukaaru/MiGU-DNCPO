// `/config party-create` — one panel for every default of /party create.
//
// customIds:
//   party:cfgcreate:<edit|roles|reset|resetyes|back>
//   party:cfgcreatemodal

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  PermissionFlagsBits,
} = require("discord.js");
const {
  getPartyCreateDefaults,
  setPartyCreateDefaults,
  getDefaultReminders,
  hasCustomReminders,
  setDefaultReminders,
  clearDefaultReminders,
  clearDefaultPartyComp,
} = require("./guildConfigManager");
const { getRole } = require("./jobManager");
const { buildCompPanel, currentComp } = require("./compPanel");
const { PUBLIC_DEFAULT_SLOTS, PARTY_MAX_SLOTS } = require("./partyManager");
const { parseReminderList, formatOffsets, MAX_REMINDERS } = require("./shared/timeUtil");
const { t } = require("../i18n");

function buildPartyCreatePanel(guildId, { confirmReset = false } = {}) {
  const defaults = getPartyCreateDefaults(guildId);
  const comp = Object.entries(currentComp(guildId))
    .filter(([key, cap]) => cap > 0 && getRole(guildId, key))
    .map(([key, cap]) => `${getRole(guildId, key).name} ${cap}`)
    .join(", ");
  const line = (key, value) => t(guildId, `cfgcreate.${key}`, { value: String(value ?? "—") });

  const embed = new EmbedBuilder()
    .setTitle(t(guildId, "cfgcreate.title"))
    .setColor(0x5865f2)
    .setDescription(
      [
        line("public", defaults.publicSlots ?? PUBLIC_DEFAULT_SLOTS),
        line("voice", defaults.voiceSlots ?? PUBLIC_DEFAULT_SLOTS),
        line("comp", comp),
        line("nest", defaults.nestType),
        line("note", defaults.note),
        line("reminders", formatOffsets(getDefaultReminders(guildId))),
        "",
        t(guildId, "cfgcreate.hint"),
      ].join("\n")
    );

  const button = (action, labelKey, style) =>
    new ButtonBuilder().setCustomId(`party:cfgcreate:${action}`).setLabel(t(guildId, `cfgcreate.${labelKey}`)).setStyle(style);

  const row = confirmReset
    ? new ActionRowBuilder().addComponents(
        button("resetyes", "resetConfirm", ButtonStyle.Danger),
        button("back", "cancel", ButtonStyle.Secondary)
      )
    : new ActionRowBuilder().addComponents(
        button("edit", "edit", ButtonStyle.Primary),
        button("roles", "roles", ButtonStyle.Secondary),
        button("reset", "reset", ButtonStyle.Secondary)
      );

  return { embeds: [embed], components: [row] };
}

function buildModal(guildId) {
  const defaults = getPartyCreateDefaults(guildId);
  const field = (id, value, maxLength) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId(id)
        .setLabel(t(guildId, `cfgcreate.field.${id}`).slice(0, 45))
        .setStyle(TextInputStyle.Short)
        .setValue(value == null ? "" : String(value).slice(0, maxLength))
        .setMaxLength(maxLength)
        .setRequired(false)
    );
  const reminders = hasCustomReminders(guildId) ? formatOffsets(getDefaultReminders(guildId)) : "";

  return new ModalBuilder()
    .setCustomId("party:cfgcreatemodal")
    .setTitle(t(guildId, "cfgcreate.modalTitle").slice(0, 45))
    .addComponents(
      field("publicSlots", defaults.publicSlots, 2),
      field("voiceSlots", defaults.voiceSlots, 2),
      field("nestType", defaults.nestType, 100),
      field("note", defaults.note, 200),
      field("reminders", reminders, 100)
    );
}

const isAdmin = (interaction) => interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false;
const say = (interaction, key, vars) =>
  interaction.reply({ content: t(interaction.guildId, key, vars), flags: MessageFlags.Ephemeral });

async function handlePartyCreateButton(interaction, parts) {
  const guildId = interaction.guildId;
  if (!isAdmin(interaction)) return say(interaction, "config.adminOnly");

  const action = parts[2];
  if (action === "edit") return interaction.showModal(buildModal(guildId));
  // The role composition has its own panel (same as /config set-default-party).
  if (action === "roles") return interaction.reply({ ...buildCompPanel(guildId), flags: MessageFlags.Ephemeral });
  if (action === "resetyes") {
    setPartyCreateDefaults(guildId, {});
    clearDefaultReminders(guildId);
    clearDefaultPartyComp(guildId);
  }
  return interaction.update(buildPartyCreatePanel(guildId, { confirmReset: action === "reset" }));
}

async function handlePartyCreateModal(interaction) {
  const guildId = interaction.guildId;
  if (!isAdmin(interaction)) return say(interaction, "config.adminOnly");
  const read = (id) => interaction.fields.getTextInputValue(id).trim();

  // Check everything first, so a typo doesn't save half of the form.
  const slots = {};
  for (const id of ["publicSlots", "voiceSlots"]) {
    const raw = read(id);
    const value = raw ? Number(raw) : null;
    if (raw && !(Number.isInteger(value) && value >= 1 && value <= PARTY_MAX_SLOTS)) {
      return say(interaction, "cfgcreate.badSlots", { raw, max: String(PARTY_MAX_SLOTS) });
    }
    slots[id] = value;
  }
  const rawReminders = read("reminders");
  const reminders = rawReminders ? parseReminderList(rawReminders) : null;
  if (rawReminders && !reminders?.length) {
    return say(interaction, "config.reminders.invalid", { max: String(MAX_REMINDERS) });
  }

  setPartyCreateDefaults(guildId, { ...slots, nestType: read("nestType"), note: read("note") });
  if (reminders) setDefaultReminders(guildId, reminders);
  else clearDefaultReminders(guildId);

  const panel = buildPartyCreatePanel(guildId);
  // Opened from the panel: update it in place.
  return interaction.isFromMessage()
    ? interaction.update(panel)
    : interaction.reply({ ...panel, flags: MessageFlags.Ephemeral });
}

module.exports = { buildPartyCreatePanel, handlePartyCreateButton, handlePartyCreateModal };
