const { MessageFlags } = require("discord.js");
const { getLoot, markSold, markStamp } = require("../lootManager");
const { buildLootRecapEmbed, buildLootButtons, isLootHolder } = require("./lootUiBuilders");
const { refreshPayoutIfExists } = require("./lootPayout");
const { loadForManage } = require("./lootEditActions");
const { splitMessage, mentionedIds } = require("../shared/discordLimits");
const { t } = require("../../i18n");

async function handleSoldPrice(interaction, parts) {
  const [, , recapMessageId, indexStr] = parts;
  const index = Number(indexStr);
  const harga = interaction.fields.getTextInputValue("harga").trim();

  const existingRecord = getLoot(recapMessageId);
  if (!existingRecord) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.sold.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isLootHolder(interaction, existingRecord)) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.sold.notHolder", { lootHolder: existingRecord.lootHolder }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const record = markSold(recapMessageId, index, interaction.user.id, harga);
  if (!record) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.sold.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  try {
    const recapMessage = await interaction.channel.messages.fetch(recapMessageId);
    await recapMessage.edit({
      embeds: [buildLootRecapEmbed(record, interaction.guildId)],
      components: buildLootButtons(recapMessageId, record, interaction.guildId),
    });
  } catch (err) {
    // Recap message may have been deleted — not fatal, the sale is still recorded.
  }
  await refreshPayoutIfExists(interaction, recapMessageId, record);

  return interaction.reply({
    content: t(interaction.guildId, "loot.sold.confirm", { item: record.items[index].name, price: harga }),
    flags: MessageFlags.Ephemeral,
  });
}

async function handleStampModal(interaction, parts) {
  const [, , recapMessageId, indexStr] = parts;
  const index = Number(indexStr);
  const stampRaw = interaction.fields.getTextInputValue("stamp").trim();
  const stampValue = Number(stampRaw);

  if (!Number.isFinite(stampValue)) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.stamp.notANumber", { raw: stampRaw }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const existingRecord = getLoot(recapMessageId);
  if (!existingRecord) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.stamp.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isLootHolder(interaction, existingRecord)) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.stamp.notHolder", { lootHolder: existingRecord.lootHolder }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const record = markStamp(recapMessageId, index, stampValue);
  if (!record) {
    return interaction.reply({
      content: t(interaction.guildId, "loot.stamp.recordGone"),
      flags: MessageFlags.Ephemeral,
    });
  }

  try {
    const recapMessage = await interaction.channel.messages.fetch(recapMessageId);
    await recapMessage.edit({ embeds: [buildLootRecapEmbed(record, interaction.guildId)] });
  } catch (err) {
    // Recap message may have been deleted — not fatal, the stamp is still recorded.
  }
  await refreshPayoutIfExists(interaction, recapMessageId, record);

  return interaction.reply({
    content: t(interaction.guildId, "loot.stamp.confirm", { userId: record.roster[index].userId, value: stampValue }),
    flags: MessageFlags.Ephemeral,
  });
}

// Custom message from the payout menu's Ping button -> posted in the thread
// with every roster member mentioned (and only users — never @everyone/roles).
// customId: party:payoutpingmodal:<recapMessageId>
async function handlePayoutPingModal(interaction, parts) {
  const recapMessageId = parts[2];
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const ids = (record.roster ?? []).map((entry) => entry.userId);
  if (ids.length === 0) {
    return interaction.reply({ content: t(interaction.guildId, "loot.payout.noRoster"), flags: MessageFlags.Ephemeral });
  }

  const message = interaction.fields.getTextInputValue("message").trim();
  const chunks = splitMessage(
    t(interaction.guildId, "loot.ping.broadcast", {
      username: interaction.user.username,
      activity: record.activity,
      message,
      mentions: ids.map((id) => `<@${id}>`).join(" "),
    })
  );
  for (const [i, content] of chunks.entries()) {
    const payload = { content, allowedMentions: { users: mentionedIds(content) } };
    await (i === 0 ? interaction.reply(payload) : interaction.followUp(payload));
  }
}

module.exports = { handleSoldPrice, handleStampModal, handlePayoutPingModal };
