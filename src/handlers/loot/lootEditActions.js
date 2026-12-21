// Extra actions on the loot recap message:
//   - Loot & Roster Edit : add / change / remove loot items, and add / remove
//                          roster members, after the recap was created
//   - Stamp Price  : change the gold value of one STAMP (default 3)
//
// Who may use these: the loot holder, the party leader, or a server admin
// (see canManageLoot in lootUiBuilders.js).

const {
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} = require("discord.js");
const {
  getLoot,
  addItems,
  removeItems,
  setStampPrice,
  getStampPrice,
  setTaxRate,
  getTaxRate,
  updateItem,
  addRosterMember,
  removeRosterMembers,
} = require("../lootManager");
const { getRoles, getRole, getRoleCode } = require("../jobManager");
const {
  buildLootRecapEmbed,
  buildLootButtons,
  canManageLoot,
  allItemsSold,
  parseGoldAmount,
  formatPrice,
  formatRate,
  parsePercent,
} = require("./lootUiBuilders");
const { refreshPayoutIfExists } = require("./lootPayout");
const { t } = require("../../i18n");

// The roster dropdowns (mark paid, STAMP, remove member) hold 25 entries at most.
const MAX_ROSTER = 25;

// Discord select menus hold at most 25 options, and the SOLD / remove
// dropdowns list every item, so a recap is capped at 25 items.
const MAX_LOOT_ITEMS = 25;

// Loads the loot record and checks the caller may manage it. On failure it
// answers the interaction itself and returns null. `update: true` is for
// select-menu interactions that edit the ephemeral message in place.
async function loadForManage(interaction, recapMessageId, { update = false } = {}) {
  const respond = (content) =>
    update
      ? interaction.update({ content, components: [] })
      : interaction.reply({ content, flags: MessageFlags.Ephemeral });

  const record = getLoot(recapMessageId);
  if (!record) {
    await respond(t(interaction.guildId, "loot.edit.recordGone"));
    return null;
  }
  if (!canManageLoot(interaction, record)) {
    await respond(
      t(interaction.guildId, "loot.edit.noPermission", {
        lootHolder: record.lootHolder,
        leaderId: record.leaderId ?? record.lootHolder,
      })
    );
    return null;
  }
  return record;
}

// Re-renders the recap embed + buttons after a change. Best effort — the
// recap message may have been deleted, the data change still stands.
async function refreshRecap(interaction, recapMessageId, record) {
  try {
    const recapMessage = await interaction.channel.messages.fetch(recapMessageId);
    await recapMessage.edit({
      embeds: [buildLootRecapEmbed(record, interaction.guildId)],
      components: buildLootButtons(recapMessageId, record, interaction.guildId),
    });
  } catch (err) {
    // Not fatal.
  }
  // Keep the payout table (if one was posted) in sync with the change.
  await refreshPayoutIfExists(interaction, recapMessageId, record);
}

// ---------------------------------------------------------------------------
// Loot Edit
// ---------------------------------------------------------------------------

// Button: "Loot Edit" on the recap. Shows an ephemeral Add / Remove choice.
// customId: party:lootedit:<recapMessageId>
async function handleLootEditBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:lootadd:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.edit.addButton"))
      .setEmoji("➕")
      .setStyle(ButtonStyle.Success)
      .setDisabled(record.items.length >= MAX_LOOT_ITEMS),
    new ButtonBuilder()
      .setCustomId(`party:lootchange:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.edit.changeButton"))
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(record.items.length === 0),
    new ButtonBuilder()
      .setCustomId(`party:lootremove:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.edit.removeButton"))
      .setEmoji("➖")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(record.items.length === 0)
  );

  const rosterRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:rosteradd:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.roster.addButton"))
      .setEmoji("🧑‍🤝‍🧑")
      .setStyle(ButtonStyle.Success)
      .setDisabled((record.roster ?? []).length >= MAX_ROSTER),
    new ButtonBuilder()
      .setCustomId(`party:rosterremove:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.roster.removeButton"))
      .setEmoji("🚪")
      .setStyle(ButtonStyle.Danger)
      .setDisabled((record.roster ?? []).length === 0)
  );

  return interaction.reply({
    content: t(interaction.guildId, "loot.edit.prompt", { count: record.items.length, max: MAX_LOOT_ITEMS }),
    components: [row, rosterRow],
    flags: MessageFlags.Ephemeral,
  });
}

// Button (inside the ephemeral prompt): opens the "add loot" modal.
// customId: party:lootadd:<recapMessageId>
async function handleLootAddBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  if (record.items.length >= MAX_LOOT_ITEMS) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.tooMany", { max: MAX_LOOT_ITEMS, count: record.items.length }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const modal = new ModalBuilder()
    .setCustomId(`party:lootaddmodal:${recapMessageId}`)
    .setTitle(t(interaction.guildId, "loot.edit.addModalTitle"));

  const itemsInput = new TextInputBuilder()
    .setCustomId("items")
    .setLabel(t(interaction.guildId, "loot.edit.addLabel").slice(0, 45))
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder(t(interaction.guildId, "loot.edit.addPlaceholder").slice(0, 100))
    .setMaxLength(500)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(itemsInput));
  return interaction.showModal(modal);
}

// Modal submit: append the typed items (one per line) to the loot list.
// customId: party:lootaddmodal:<recapMessageId>
async function handleLootAddModal(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const names = interaction.fields
    .getTextInputValue("items")
    .split("\n")
    .map((line) => line.trim().slice(0, 100))
    .filter(Boolean);

  if (names.length === 0) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.empty"),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (record.items.length + names.length > MAX_LOOT_ITEMS) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.tooMany", { max: MAX_LOOT_ITEMS, count: record.items.length }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = addItems(recapMessageId, names);
  if (!updated) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.reply({
    content: t(interaction.guildId, "loot.edit.added", { count: names.length }),
    flags: MessageFlags.Ephemeral,
  });
}

// Button (inside the ephemeral prompt): pick ONE item to edit — fix its
// name or its sold price (or mark it as not sold again).
// customId: party:lootchange:<recapMessageId>
async function handleLootChangeBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  if (record.items.length === 0) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.nothingToEdit"),
      flags: MessageFlags.Ephemeral,
    });
  }

  const options = record.items.slice(0, MAX_LOOT_ITEMS).map((item, i) => ({
    label: `${i + 1}. ${item.name}`.slice(0, 100),
    value: String(i),
    description: (item.sold && item.price
      ? t(interaction.guildId, "loot.edit.stateSold", { price: item.price })
      : t(interaction.guildId, "loot.edit.stateUnsold")
    ).slice(0, 100),
  }));

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`party:lootchangeselect:${recapMessageId}`)
    .setPlaceholder(t(interaction.guildId, "loot.edit.changePlaceholder"))
    .addOptions(options);

  return interaction.reply({
    content: t(interaction.guildId, "loot.edit.changePrompt"),
    components: [new ActionRowBuilder().addComponents(menu)],
    flags: MessageFlags.Ephemeral,
  });
}

// Select submit: open the edit modal pre-filled with the item's current
// name and sold price.
// customId: party:lootchangeselect:<recapMessageId>
async function handleLootChangeSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const index = Number(interaction.values[0]);
  const item = record.items[index];
  if (!item) {
    return interaction.update({ content: t(interaction.guildId, "loot.edit.itemGone"), components: [] });
  }

  const modal = new ModalBuilder()
    .setCustomId(`party:lootchangemodal:${recapMessageId}:${index}`)
    .setTitle(t(interaction.guildId, "loot.edit.changeModalTitle"));

  const nameInput = new TextInputBuilder()
    .setCustomId("name")
    .setLabel(t(interaction.guildId, "loot.edit.changeNameLabel").slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setValue(item.name.slice(0, 100))
    .setMaxLength(100)
    .setRequired(true);

  const priceInput = new TextInputBuilder()
    .setCustomId("price")
    .setLabel(t(interaction.guildId, "loot.edit.changePriceLabel").slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(t(interaction.guildId, "loot.edit.changePricePlaceholder").slice(0, 100))
    .setMaxLength(30)
    .setRequired(false);
  if (item.sold && item.price) priceInput.setValue(String(item.price).slice(0, 30));

  modal.addComponents(new ActionRowBuilder().addComponents(nameInput), new ActionRowBuilder().addComponents(priceInput));
  return interaction.showModal(modal);
}

// Modal submit: save the new name / price. An empty price marks the item
// as not sold again; a non-empty one must be a readable amount.
// customId: party:lootchangemodal:<recapMessageId>:<index>
async function handleLootChangeModal(interaction, parts) {
  const recapMessageId = parts[2];
  const index = Number(parts[3]);
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  if (!record.items[index]) {
    return interaction.reply({ content: t(interaction.guildId, "loot.edit.itemGone"), flags: MessageFlags.Ephemeral });
  }

  const name = interaction.fields.getTextInputValue("name").trim().slice(0, 100);
  const priceRaw = interaction.fields.getTextInputValue("price").trim();

  if (!name) {
    return interaction.reply({ content: t(interaction.guildId, "loot.edit.changeNameEmpty"), flags: MessageFlags.Ephemeral });
  }
  if (priceRaw && parseGoldAmount(priceRaw) === null) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.changePriceInvalid", { raw: priceRaw }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = updateItem(recapMessageId, index, { name, price: priceRaw || null, userId: interaction.user.id });
  if (!updated) {
    return interaction.reply({ content: t(interaction.guildId, "loot.edit.recordGone"), flags: MessageFlags.Ephemeral });
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.reply({
    content: priceRaw
      ? t(interaction.guildId, "loot.edit.changedSold", { item: name, price: priceRaw })
      : t(interaction.guildId, "loot.edit.changedUnsold", { item: name }),
    flags: MessageFlags.Ephemeral,
  });
}

// Button (inside the ephemeral prompt): shows a multi-select of every item
// so one or more can be removed at once.
// customId: party:lootremove:<recapMessageId>
async function handleLootRemoveBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  if (record.items.length === 0) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.nothingToRemove"),
      flags: MessageFlags.Ephemeral,
    });
  }

  const options = record.items.slice(0, MAX_LOOT_ITEMS).map((item, i) => {
    const option = { label: `${i + 1}. ${item.name}`.slice(0, 100), value: String(i) };
    if (item.sold) option.description = t(interaction.guildId, "loot.edit.soldTag");
    return option;
  });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`party:lootremoveselect:${recapMessageId}`)
    .setPlaceholder(t(interaction.guildId, "loot.edit.removePlaceholder"))
    .setMinValues(1)
    .setMaxValues(options.length)
    .addOptions(options);

  return interaction.reply({
    content: t(interaction.guildId, "loot.edit.removePrompt"),
    components: [new ActionRowBuilder().addComponents(menu)],
    flags: MessageFlags.Ephemeral,
  });
}

// Select submit: delete the chosen items from the loot list.
// customId: party:lootremoveselect:<recapMessageId>
async function handleLootRemoveSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const indices = interaction.values.map(Number).filter((i) => record.items[i]);
  const removedNames = indices.map((i) => record.items[i].name);

  const updated = removeItems(recapMessageId, indices);
  if (!updated) {
    return interaction.update({
      content: t(interaction.guildId, "loot.edit.recordGone"),
      components: [],
    });
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.update({
    content: t(interaction.guildId, "loot.edit.removed", { names: removedNames.join(", ").slice(0, 1500) }),
    components: [],
  });
}


// ---------------------------------------------------------------------------
// Roster edit (add / remove members after the recap was created)
// ---------------------------------------------------------------------------

const NO_ROLE = "__none__";

// Roster code for a member added by hand: the role's short code (numbered
// when that role already appears), or the first free number for "no role".
function nextRosterCode(record, roleKey, guildId) {
  const codes = new Set((record.roster ?? []).map((e) => e.code));
  if (roleKey === NO_ROLE) {
    let n = 1;
    while (codes.has(String(n))) n += 1;
    return String(n);
  }
  const prefix = getRoleCode(guildId, roleKey);
  if (!codes.has(prefix) && ![...codes].some((c) => new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\d+$`).test(c))) {
    return prefix;
  }
  let n = 2;
  while (codes.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

// Button: "Add member". Step 1 — pick the person.
// customId: party:rosteradd:<recapMessageId>
async function handleRosterAddBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;
  if ((record.roster ?? []).length >= MAX_ROSTER) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.roster.full", { max: MAX_ROSTER }),
      flags: MessageFlags.Ephemeral,
    });
  }
  const row = new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId(`party:rosteruser:${recapMessageId}`)
      .setPlaceholder(t(interaction.guildId, "loot.roster.userPlaceholder"))
      .setMinValues(1)
      .setMaxValues(1)
  );
  return interaction.reply({
    content: t(interaction.guildId, "loot.roster.userPrompt"),
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

// Step 2 — pick the role. customId: party:rosteruser:<recapMessageId>
async function handleRosterUserSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const userId = interaction.values[0];
  if (interaction.users?.get(userId)?.bot) {
    return interaction.update({ content: t(interaction.guildId, "loot.roster.isBot"), components: [] });
  }
  if ((record.roster ?? []).some((e) => e.userId === userId)) {
    return interaction.update({ content: t(interaction.guildId, "loot.roster.already", { userId }), components: [] });
  }

  const options = [
    ...getRoles(interaction.guildId)
      .slice(0, 24)
      .map((role) => ({ label: role.name.slice(0, 100), value: role.key, ...(role.emoji ? { emoji: role.emoji } : {}) })),
    { label: t(interaction.guildId, "loot.roster.noRole"), value: NO_ROLE },
  ];
  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`party:rosterrole:${recapMessageId}:${userId}`)
      .setPlaceholder(t(interaction.guildId, "loot.roster.rolePlaceholder"))
      .addOptions(options)
  );
  return interaction.update({
    content: t(interaction.guildId, "loot.roster.rolePrompt", { userId }),
    components: [row],
  });
}

// Step 3 — save. customId: party:rosterrole:<recapMessageId>:<userId>
async function handleRosterRoleSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const userId = parts[3];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const roleKey = interaction.values[0];
  if ((record.roster ?? []).some((e) => e.userId === userId)) {
    return interaction.update({ content: t(interaction.guildId, "loot.roster.already", { userId }), components: [] });
  }
  if ((record.roster ?? []).length >= MAX_ROSTER) {
    return interaction.update({ content: t(interaction.guildId, "loot.roster.full", { max: MAX_ROSTER }), components: [] });
  }
  if (roleKey !== NO_ROLE && !getRole(interaction.guildId, roleKey)) {
    return interaction.update({ content: t(interaction.guildId, "loot.roster.roleGone"), components: [] });
  }

  const code = nextRosterCode(record, roleKey, interaction.guildId);
  const updated = addRosterMember(recapMessageId, { code, userId, subclass: null });
  if (!updated) {
    return interaction.update({ content: t(interaction.guildId, "loot.edit.recordGone"), components: [] });
  }

  // Let them see the thread. Best effort — they may already be in it.
  try {
    if (interaction.channel?.isThread?.()) await interaction.channel.members.add(userId);
  } catch (err) {
    // Not fatal.
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.update({
    content: t(interaction.guildId, "loot.roster.added", { userId, code }),
    components: [],
  });
}

// Button: "Remove member". customId: party:rosterremove:<recapMessageId>
async function handleRosterRemoveBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;
  const roster = record.roster ?? [];
  if (roster.length === 0) {
    return interaction.reply({ content: t(interaction.guildId, "loot.roster.empty"), flags: MessageFlags.Ephemeral });
  }
  const options = roster.slice(0, MAX_ROSTER).map((e, i) => ({
    label: `${e.code} — ${interaction.client.users.cache.get(e.userId)?.username ?? e.userId}`.slice(0, 100),
    description: e.paid ? t(interaction.guildId, "loot.roster.paidTag") : undefined,
    value: String(i),
  }));
  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`party:rosterremoveselect:${recapMessageId}`)
      .setPlaceholder(t(interaction.guildId, "loot.roster.removePlaceholder"))
      .setMinValues(1)
      .setMaxValues(options.length)
      .addOptions(options)
  );
  return interaction.reply({
    content: t(interaction.guildId, "loot.roster.removePrompt"),
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleRosterRemoveSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const indices = interaction.values.map(Number).filter((i) => record.roster?.[i]);
  const result = removeRosterMembers(recapMessageId, indices);
  if (!result) {
    return interaction.update({ content: t(interaction.guildId, "loot.edit.recordGone"), components: [] });
  }
  await refreshRecap(interaction, recapMessageId, result.record);
  return interaction.update({
    content: t(interaction.guildId, "loot.roster.removed", {
      names: result.removed.map((e) => `${e.code} (<@${e.userId}>)`).join(", ").slice(0, 1500),
    }),
    components: [],
  });
}

// ---------------------------------------------------------------------------
// Stamp Price
// ---------------------------------------------------------------------------

// Button: "Stamp Price" on the recap. Opens a modal pre-filled with the
// current price.
// customId: party:stamppricebtn:<recapMessageId>
async function handleStampPriceBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const modal = new ModalBuilder()
    .setCustomId(`party:stamppricemodal:${recapMessageId}`)
    .setTitle(t(interaction.guildId, "loot.stampPrice.modalTitle"));

  const priceInput = new TextInputBuilder()
    .setCustomId("price")
    .setLabel(t(interaction.guildId, "loot.stampPrice.label").slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(t(interaction.guildId, "loot.stampPrice.placeholder"))
    .setValue(String(getStampPrice(record)))
    .setMaxLength(15)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(priceInput));
  return interaction.showModal(modal);
}

// Modal submit: save the new price and recalculate Total Gold Stamp / Payout.
// customId: party:stamppricemodal:<recapMessageId>
async function handleStampPriceModal(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const raw = interaction.fields.getTextInputValue("price").trim();
  const price = parseGoldAmount(raw);
  if (price === null) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.stampPrice.invalid", { raw }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = setStampPrice(recapMessageId, price);
  if (!updated) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.reply({
    content: t(interaction.guildId, "loot.stampPrice.confirm", { price: formatPrice(price) }),
    flags: MessageFlags.Ephemeral,
  });
}

// ---------------------------------------------------------------------------
// Tax %
// ---------------------------------------------------------------------------

// Button: "Tax %" on the recap. Opens a modal pre-filled with the current
// rate (default 0.3).
// customId: party:taxbtn:<recapMessageId>
async function handleTaxBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const modal = new ModalBuilder()
    .setCustomId(`party:taxmodal:${recapMessageId}`)
    .setTitle(t(interaction.guildId, "loot.tax.modalTitle"));

  const rateInput = new TextInputBuilder()
    .setCustomId("rate")
    .setLabel(t(interaction.guildId, "loot.tax.label").slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(t(interaction.guildId, "loot.tax.placeholder"))
    .setValue(String(getTaxRate(record)))
    .setMaxLength(10)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(rateInput));
  return interaction.showModal(modal);
}

// Modal submit: save the new tax rate and recalculate the payout.
// customId: party:taxmodal:<recapMessageId>
async function handleTaxModal(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const raw = interaction.fields.getTextInputValue("rate").trim();
  const rate = parsePercent(raw);
  if (rate === null) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.tax.invalid", { raw }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = setTaxRate(recapMessageId, rate);
  if (!updated) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.edit.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  await refreshRecap(interaction, recapMessageId, updated);
  return interaction.reply({
    content: t(interaction.guildId, "loot.tax.confirm", { rate: formatRate(rate) }),
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = {
  MAX_LOOT_ITEMS,
  handleRosterAddBtn,
  handleRosterUserSelect,
  handleRosterRoleSelect,
  handleRosterRemoveBtn,
  handleRosterRemoveSelect,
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
  loadForManage,
};
