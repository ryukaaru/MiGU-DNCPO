// Extra actions on the loot recap message:
//   - Loot Edit    : add / remove loot items after the recap was created
//   - Stamp Price  : change the gold value of one STAMP (default 3)
//   - Close Thread : lock + archive the loot thread once everything is done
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
} = require("../lootManager");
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

  return interaction.reply({
    content: t(interaction.guildId, "loot.edit.prompt", { count: record.items.length, max: MAX_LOOT_ITEMS }),
    components: [row],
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

// ---------------------------------------------------------------------------
// Close Thread
// ---------------------------------------------------------------------------

// Button: "Close Thread" on the recap. Asks for confirmation first (and
// warns if items are unsold / members unpaid).
// customId: party:closethreadbtn:<recapMessageId>
async function handleCloseThreadBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  let content = t(interaction.guildId, "loot.close.prompt");
  const unsold = record.items.filter((item) => !item.sold).length;
  if (unsold > 0) {
    content += t(interaction.guildId, "loot.close.warnUnsold", { count: unsold });
  } else if (allItemsSold(record)) {
    const unpaid = (record.roster ?? []).filter((entry) => !entry.paid).length;
    if (unpaid > 0) content += t(interaction.guildId, "loot.close.warnUnpaid", { count: unpaid });
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:closethreadconfirm:yes:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.close.confirmYes"))
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`party:closethreadconfirm:no:${recapMessageId}`)
      .setLabel(t(interaction.guildId, "loot.close.confirmNo"))
      .setStyle(ButtonStyle.Secondary)
  );

  return interaction.reply({ content, components: [row], flags: MessageFlags.Ephemeral });
}

// Confirmation step: locks (so nobody reopens it by accident) and archives
// the thread. Locking needs the bot's Manage Threads permission; if that's
// missing the thread is still archived, it just isn't locked.
// customId: party:closethreadconfirm:<yes|no>:<recapMessageId>
async function handleCloseThreadConfirm(interaction, parts) {
  const choice = parts[2];
  const recapMessageId = parts[3];
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  if (choice === "no") {
    return interaction.update({
      content: t(interaction.guildId, "loot.close.cancelled"),
      components: [],
    });
  }

  const thread = interaction.channel;
  if (!thread || !thread.isThread()) {
    return interaction.update({
      content: t(interaction.guildId, "loot.close.notThread"),
      components: [],
    });
  }

  // Answer first: once the thread is archived there's nothing to respond in.
  await interaction.update({
    content: t(interaction.guildId, "loot.close.closing"),
    components: [],
  });

  // Post the notice BEFORE archiving — sending a message into an archived
  // thread would reopen it.
  try {
    await thread.send(t(interaction.guildId, "loot.close.notice", { userId: interaction.user.id }));
  } catch (err) {
    // Not fatal.
  }

  let locked = false;
  try {
    await thread.setLocked(true);
    locked = true;
  } catch (err) {
    // Missing Manage Threads — fall through and just archive.
  }

  try {
    await thread.setArchived(true);
  } catch (err) {
    return interaction.followUp({
      content: t(interaction.guildId, "loot.close.failed"),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!locked) {
    // The thread is archived but the ephemeral message can't be edited in
    // an archived thread reliably, so this is best effort.
    await interaction
      .followUp({ content: t(interaction.guildId, "loot.close.noLock"), flags: MessageFlags.Ephemeral })
      .catch(() => {});
  }
}

module.exports = {
  MAX_LOOT_ITEMS,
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
  handleCloseThreadBtn,
  handleCloseThreadConfirm,
};
