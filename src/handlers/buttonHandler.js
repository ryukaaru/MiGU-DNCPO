// Routes every `party:`-prefixed interaction (buttons, select menus,
// modals) to its handler. This file intentionally stays thin — the actual
// logic lives in the domain-specific modules below.
const { MessageFlags } = require("discord.js");
const { getParty, joinRole, removeMember } = require("./partyManager");
const { buildPartyEmbed, buildPartyButtons } = require("./uiBuilders");
const { hasSubclasses } = require("./jobManager");
const { buildSubclassPrompt } = require("./shared/classPicker");
const { handlePartyRefresh, handleLootRefresh, handlePayoutRefresh } = require("./refreshActions");
const { t } = require("../i18n");

const {
  handlePing,
  handleAssign,
  handleKick,
  handleFinish,
  handleDisband,
  handleEdit,
  handleFinishConfirm,
} = require("./party/partyButtonActions");
const {
  handleAssignRole,
  handleAssignUser,
  handleAssignClass,
  handleKickSelect,
  handleFinishHolder,
  handlePickClass,
} = require("./party/partySelectActions");
const { handlePingModalSubmit, handleEditModalSubmit } = require("./party/partyModalActions");
const { handleSetup } = require("./setupWizard");
const { handleAnnounce } = require("./announce");
const { handleCompInteraction } = require("./compPanel");
const { handlePartyCreateButton, handlePartyCreateModal } = require("./partyCreateConfig");
const { handleRemoveClassSelect } = require("../commands/job");
const {
  handleRemindBtn,
  handleRemindSelect,
  handleRemindOffBtn,
  handleRemindCustomBtn,
  handleRemindModal,
} = require("./party/partyReminders");
const { handleFinishModalSubmit, buildFinishThreadName } = require("./party/partyFinishFlow");

const {
  handleSoldBtn,
  handleMarkPaidBtn,
  handleStampBtn,
  handleDeleteLootBtn,
  handleDeleteLootConfirm,
  handleChangeHolderBtn,
  handlePayoutPingBtn,
} = require("./loot/lootButtonActions");
const { handleCloseThreadBtn, handleCloseDurationSelect, handleCloseDurationModal } = require("./loot/lootClose");
const { handlePayoutBtn } = require("./loot/lootPayout");
const {
  handleLootEditBtn,
  handleLootAddBtn,
  handleLootChangeBtn,
  handleLootChangeSelect,
  handleLootChangeModal,
  handleLootRemoveBtn,
  handleLootRemoveSelect,
  handleLootAddModal,
  handleStampPriceBtn,
  handleStampPriceModal,
  handleTaxBtn,
  handleTaxModal,
  handleRosterAddBtn,
  handleRosterUserSelect,
  handleRosterRoleSelect,
  handleRosterRemoveBtn,
  handleRosterRemoveSelect,
} = require("./loot/lootEditActions");
const {
  handleSoldSelect,
  handleGajiSelect,
  handleStampSelect,
  handleChangeHolderSelect,
} = require("./loot/lootSelectActions");
const { handleSoldPrice, handleStampModal, handlePayoutPingModal } = require("./loot/lootModalActions");

// Button actions that key off a loot recap message (recapMessageId in
// parts[2]) rather than a live party.
const LOOT_BUTTON_ACTIONS = {
  soldbtn: handleSoldBtn,
  gajibtn: handlePayoutBtn,
  markpaidbtn: handleMarkPaidBtn,
  stampbtn: handleStampBtn,
  deletelootbtn: handleDeleteLootBtn,
  deletelootconfirm: handleDeleteLootConfirm,
  changeholderbtn: handleChangeHolderBtn,
  lootedit: handleLootEditBtn,
  lootrefresh: handleLootRefresh,
  payoutrefresh: handlePayoutRefresh,
  lootadd: handleLootAddBtn,
  lootchange: handleLootChangeBtn,
  lootremove: handleLootRemoveBtn,
  rosteradd: handleRosterAddBtn,
  rosterremove: handleRosterRemoveBtn,
  stamppricebtn: handleStampPriceBtn,
  taxbtn: handleTaxBtn,
  closethreadbtn: handleCloseThreadBtn,
  payoutpingbtn: handlePayoutPingBtn,
  donebtn: handlePayoutPingBtn, // buttons on payout messages posted before the rename
};

// Button actions that are fully self-contained once handed a resolved
// `party` object — each owns its own reply/update.
const PARTY_BUTTON_ACTIONS = {
  ping: handlePing,
  assign: handleAssign,
  kick: handleKick,
  finish: handleFinish,
  disband: handleDisband,
  edit: handleEdit,
  remind: handleRemindBtn,
  refresh: handlePartyRefresh,
};

// Buttons inside the ephemeral reminder panel: they carry the party's message
// ID (parts[2]) because the panel is not the party message itself.
const REMINDER_BUTTON_ACTIONS = {
  remindcustom: handleRemindCustomBtn,
  remindoff: handleRemindOffBtn,
  // Wizard / default-party panel buttons (private messages, not a party).
  setup: handleSetup,
  cfgcomp: handleCompInteraction,
  announce: handleAnnounce,
  cfgcreate: handlePartyCreateButton,
};

async function handleButton(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (LOOT_BUTTON_ACTIONS[action]) {
    return LOOT_BUTTON_ACTIONS[action](interaction, parts);
  }

  if (action === "finishconfirm") {
    return handleFinishConfirm(interaction, parts);
  }

  if (REMINDER_BUTTON_ACTIONS[action]) {
    return REMINDER_BUTTON_ACTIONS[action](interaction, parts);
  }

  const roleKey = parts[2];
  const party = getParty(interaction.message.id);

  if (!party) {
    return interaction.reply({
      content: t(interaction.guildId, "common.partyGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (PARTY_BUTTON_ACTIONS[action]) {
    return PARTY_BUTTON_ACTIONS[action](interaction, party);
  }

  // Join and Leave are the only two actions that fall through to a shared
  // "refresh the party embed" step below instead of fully owning their
  // own response.
  if (action === "join") {
    if (hasSubclasses(interaction.guildId, roleKey)) {
      return interaction.reply(buildSubclassPrompt(party.messageId, roleKey, interaction.guildId));
    }
    const result = joinRole(party.messageId, interaction.user.id, roleKey);
    if (result === "full") {
      return interaction.reply({
        content: t(interaction.guildId, "party.join.roleFull"),
        flags: MessageFlags.Ephemeral,
      });
    }
    if (result === "already") {
      return interaction.reply({
        content: t(interaction.guildId, "party.join.alreadyIn"),
        flags: MessageFlags.Ephemeral,
      });
    }
  } else if (action === "leave") {
    const removed = removeMember(party.messageId, interaction.user.id);
    if (!removed) {
      return interaction.reply({
        content: t(interaction.guildId, "party.leave.notSignedUp"),
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  return interaction.update({
    embeds: [buildPartyEmbed(party, interaction.guildId)],
    components: buildPartyButtons(party, interaction.guildId),
  });
}

const PARTY_SELECT_ACTIONS = {
  assignrole: handleAssignRole,
  assignuser: handleAssignUser,
  assignclass: handleAssignClass,
  kickselect: handleKickSelect,
  finishholder: handleFinishHolder,
  pickclass: handlePickClass,
  remindsel: handleRemindSelect,
  setup: handleSetup,
  cfgcomp: handleCompInteraction,
  jobrm: handleRemoveClassSelect,
};

const LOOT_SELECT_ACTIONS = {
  soldselect: handleSoldSelect,
  gajiselect: handleGajiSelect,
  stampselect: handleStampSelect,
  changeholderselect: handleChangeHolderSelect,
  lootremoveselect: handleLootRemoveSelect,
  lootchangeselect: handleLootChangeSelect,
  rosteruser: handleRosterUserSelect,
  rosterrole: handleRosterRoleSelect,
  rosterremoveselect: handleRosterRemoveSelect,
  closedurselect: handleCloseDurationSelect,
};

async function handleSelectMenu(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (PARTY_SELECT_ACTIONS[action]) {
    return PARTY_SELECT_ACTIONS[action](interaction, parts);
  }
  if (LOOT_SELECT_ACTIONS[action]) {
    return LOOT_SELECT_ACTIONS[action](interaction, parts);
  }
}

const PARTY_MODAL_ACTIONS = {
  finishmodal: handleFinishModalSubmit,
  pingmodal: handlePingModalSubmit,
  editmodal: handleEditModalSubmit,
  remindmodal: handleRemindModal,
  cfgcreatemodal: handlePartyCreateModal,
};

const LOOT_MODAL_ACTIONS = {
  soldprice: handleSoldPrice,
  stampmodal: handleStampModal,
  lootaddmodal: handleLootAddModal,
  lootchangemodal: handleLootChangeModal,
  stamppricemodal: handleStampPriceModal,
  taxmodal: handleTaxModal,
  closedurmodal: handleCloseDurationModal,
  payoutpingmodal: handlePayoutPingModal,
};

async function handleModalSubmit(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (PARTY_MODAL_ACTIONS[action]) {
    return PARTY_MODAL_ACTIONS[action](interaction, parts);
  }
  if (LOOT_MODAL_ACTIONS[action]) {
    return LOOT_MODAL_ACTIONS[action](interaction, parts);
  }
}

module.exports = { handleButton, handleSelectMenu, handleModalSubmit, buildFinishThreadName };
