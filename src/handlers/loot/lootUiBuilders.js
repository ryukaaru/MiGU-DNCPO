const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require("discord.js");
const { getStampPrice, getTaxRate } = require("../lootManager");
const { rosterFields } = require("../shared/discordLimits");
const { t } = require("../../i18n");

// Gold has two decimals: 1 gold = 100 silver, so "1000 gold 52 silver" is
// 1000.52. Everything is rounded to the silver (2 decimals) so floating-point
// noise never leaks into a total.
const toSilver = (num) => Math.round(num * 100) / 100;

// Reads one number that may use "." or "," as the decimal mark and/or as a
// thousands separator: 1000,52  1000.52  1.000,52  1,000.52  1.000  1,000
// Rules:
//   - both marks present            -> the LAST one is the decimal mark
//   - one mark, used 2+ times       -> thousands separator (1.000.000)
//   - one mark, once, 3 digits after-> thousands separator (1.000 = 1000);
//                                      gold only has 2 decimals, so 3 digits
//                                      can't be silver
//   - one mark, once, other lengths -> decimal mark (1000,52  2,5)
// With a k/m suffix a single mark is always the decimal mark (1.5k, 1,2m).
// Returns null if it isn't a number.
function parseNumberText(text, hasSuffix) {
  if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) return null;
  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let decimalMark = null;
  if (lastDot !== -1 && lastComma !== -1) {
    decimalMark = lastDot > lastComma ? "." : ",";
  } else {
    const mark = lastDot !== -1 ? "." : lastComma !== -1 ? "," : null;
    if (mark) {
      const count = text.split(mark).length - 1;
      const digitsAfter = text.length - text.lastIndexOf(mark) - 1;
      if (count === 1 && (hasSuffix || digitsAfter !== 3)) decimalMark = mark;
    }
  }
  let intPart = text;
  let fracPart = "";
  if (decimalMark) {
    const at = text.lastIndexOf(decimalMark);
    intPart = text.slice(0, at);
    fracPart = text.slice(at + 1);
  }
  // Thousands separators must group by exactly 3 digits (1.000.000), so a
  // typo like "1.2.3" or "1000,525" is flagged instead of guessed at.
  if (/[.,]/.test(intPart) && !/^\d{1,3}(?:[.,]\d{3})+$/.test(intPart)) return null;
  intPart = intPart.replace(/[.,]/g, "");
  if (/[.,]/.test(fracPart)) return null;
  if (intPart === "" && fracPart === "") return null;
  const num = parseFloat(`${intPart || "0"}.${fracPart || "0"}`);
  return Number.isFinite(num) ? num : null;
}

// Parses a free-typed price into a plain gold number (with silver as the two
// decimals). Accepts, for example:
//   500k  1.2m  750rb  2jt        k/rb/ribu = thousand, m/jt/juta = million
//   1000,52  1000.52  1.000,52    gold with silver as decimals
//   1000g 52s  1000 gold 52 silver  gold and silver written out
//   52s                            silver only (0.52)
// Returns null if it can't be parsed, so unparseable entries can be flagged
// instead of silently corrupting the total.
function parseGoldAmount(raw) {
  if (!raw) return null;
  const str = raw.toString().trim().toLowerCase().replace(/\s+/g, "");
  if (!str) return null;

  // "1000g52s", "1000gold52silver", "52s"
  const gs = str.match(/^(?:([\d.,]+)(?:g|gold|emas))?(?:(\d{1,2})(?:s|sil|silver|perak))?$/);
  if (gs && (gs[1] || gs[2])) {
    const gold = gs[1] ? parseNumberText(gs[1], false) : 0;
    if (gold === null) return null;
    return toSilver(gold + (gs[2] ? parseInt(gs[2], 10) / 100 : 0));
  }

  const match = str.match(/^([\d.,]+?)(k|rb|ribu|m|jt|juta)?$/);
  if (!match) return null;
  const num = parseNumberText(match[1], Boolean(match[2]));
  if (num === null) return null;
  const suffix = match[2];
  if (suffix === "k" || suffix === "rb" || suffix === "ribu") return toSilver(num * 1_000);
  if (suffix === "m" || suffix === "jt" || suffix === "juta") return toSilver(num * 1_000_000);
  return toSilver(num);
}

// Gold amounts keep their silver: 1000.52 -> "1.000,52", whole amounts stay
// whole ("1.000"). Rounded to the silver (2 decimals), never to a whole gold.
function formatGold(num) {
  return new Intl.NumberFormat("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(toSilver(num));
}

// Like formatGold but keeps up to 2 decimals — used for the per-STAMP price,
// which can be a small/fractional number (e.g. 2.5).
function formatPrice(num) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(num);
}

// Formats a tax percentage, keeping up to 3 decimals (0.3 -> "0,3").
function formatRate(num) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 }).format(num);
}

// Parses a typed percentage like "0.3", "0,3" or "0.3%". Returns a number
// from 0 to 100, or null if it can't be read.
function parsePercent(raw) {
  if (raw == null) return null;
  const str = raw.toString().trim().replace(/%/g, "").replace(/\s+/g, "").replace(/,/g, ".");
  if (!/^\d+(?:\.\d+)?$/.test(str)) return null;
  const num = parseFloat(str);
  if (!Number.isFinite(num) || num > 100) return null;
  return num;
}

// All the numbers behind the recap / payout, in one place:
//   total gold (sold items) − total gold stamp = subtotal
//   subtotal − tax (subtotal × tax rate) = total after tax
//   total after tax ÷ members = equal share per member
// Tax is only taken from a positive subtotal. Each member's own payout is
// their equal share PLUS the gold value of their own STAMP (see
// memberPayout below) — stamps are deducted from the pool first, then
// handed back to whoever holds them.
function computeLootSummary(record) {
  const soldPrices = record.items
    .filter((item) => item.sold && item.price)
    .map((item) => parseGoldAmount(item.price));
  const parsedPrices = soldPrices.filter((p) => p !== null);
  const totalGold = parsedPrices.reduce((sum, p) => sum + p, 0);
  // If a sold item's price couldn't be parsed, the total is flagged as
  // approximate rather than silently dropping it.
  const hasUnparsedPrice = parsedPrices.length !== soldPrices.length;

  const roster = record.roster ?? [];
  const totalStamp = roster.reduce((sum, e) => sum + (e.stamp || 0), 0);
  const stampPrice = getStampPrice(record);
  const totalGoldStamp = totalStamp * stampPrice;
  const subtotal = totalGold - totalGoldStamp;
  const taxRate = getTaxRate(record);
  const taxAmount = subtotal > 0 ? (subtotal * taxRate) / 100 : 0;
  const totalAfterTax = subtotal - taxAmount;
  const members = roster.length;
  // Nobody can be paid a fraction of a silver, so the share is rounded DOWN
  // to the silver (the bot never promises more than the pool holds).
  const perMember = members > 0 ? Math.floor((totalAfterTax / members) * 100 + 1e-6) / 100 : 0;

  return {
    totalGold,
    hasUnparsedPrice,
    totalStamp,
    stampPrice,
    totalGoldStamp,
    subtotal,
    taxRate,
    taxAmount,
    totalAfterTax,
    members,
    perMember,
  };
}

// One member's payout: equal share + gold value of their own STAMP.
function memberPayout(entry, summary) {
  const stampGold = (entry.stamp || 0) * summary.stampPrice;
  return { stampGold, total: summary.perMember + stampGold };
}

// The text lines of the Summary block (shared by the recap and the payout
// table so they always agree).
function buildSummaryLines(sum, guildId) {
  const lines = [
    t(guildId, "loot.embed.sumGold", {
      total: formatGold(sum.totalGold),
      approx: sum.hasUnparsedPrice ? t(guildId, "loot.embed.totalGoldApprox") : "",
    }),
    t(guildId, "loot.embed.totalGoldStamp", { total: formatGold(sum.totalGoldStamp), price: formatPrice(sum.stampPrice) }),
    t(guildId, "loot.embed.sumSubtotal", { total: formatGold(sum.subtotal) }),
    t(guildId, "loot.embed.sumTax", { rate: formatRate(sum.taxRate), total: formatGold(sum.taxAmount) }),
    t(guildId, "loot.embed.sumNet", { total: formatGold(sum.totalAfterTax) }),
  ];
  if (sum.members > 0) {
    lines.push(t(guildId, "loot.embed.totalGaji", { total: formatPrice(sum.perMember), members: sum.members }));
  }
  return lines;
}

// Builds the loot recap embed from a lootManager record. Sold items get
// a ✅ marker; unsold ones stay numbered so the Sold dropdown's options
// line up with what's shown here.
function buildLootRecapEmbed(record, guildId) {
  const embed = new EmbedBuilder()
    .setTitle(t(guildId, "loot.embed.title", { activity: record.activity }))
    .setColor(0xf1c40f);

  const lootLines = record.items.length
    ? record.items
        .map((item, i) =>
          item.sold
            ? t(guildId, "loot.embed.itemSold", { name: item.name, price: item.price ? ` — ${item.price}` : "" })
            : t(guildId, "loot.embed.itemUnsold", { index: i + 1, name: item.name })
        )
        .join("\n")
    : t(guildId, "loot.embed.itemsNone");


  // The total now lives in the Summary field below, so the description
  // only lists date, holder and items.
  embed.setDescription(
    t(guildId, "loot.embed.description", {
      dateCleared: record.dateCleared,
      lootHolder: record.lootHolder,
      items: lootLines,
      total: "",
    })
  );

  const roster = record.roster ?? [];
  const summaryLines = buildSummaryLines(computeLootSummary(record), guildId);
  const summaryField = { name: t(guildId, "loot.embed.summaryFieldName"), value: summaryLines.join("\n"), inline: false };

  if (roster.length > 0) {
    const maxCodeLength = Math.max(...roster.map((e) => e.code.length));
    const buildFields = (withClass) =>
      rosterFields(
        roster.map((e) => {
          const value = withClass && e.subclass ? `${e.subclass} <@${e.userId}>` : `<@${e.userId}>`;
          const stampText = e.stamp != null ? ` — 🎟️ ${e.stamp}` : "";
          return `${e.code.padEnd(maxCodeLength)} : ${value}${e.paid ? " ✅" : ""}${stampText}`;
        }),
        t(guildId, "loot.embed.stampFieldName")
      );
    // A whole embed holds 6000 characters: a very big roster drops class names.
    const rest = (embed.data.title?.length ?? 0) + (embed.data.description?.length ?? 0) + summaryField.value.length + 200;
    let fields = buildFields(true);
    if (rest + fields.reduce((n, f) => n + f.value.length, 0) > 6000) fields = buildFields(false);
    // Still too big (many long item names): shorten the item list on screen.
    const over = rest + fields.reduce((n, f) => n + f.value.length, 0) - 6000;
    if (over > 0) embed.setDescription(`${embed.data.description.slice(0, -(over + 1))}…`);
    embed.addFields(...fields);
  }

  embed.addFields(summaryField);

  return embed;
}

// The "loot holder" field is a real Discord user ID (picked from a
// dropdown of party members), so this is an exact match — no fuzzy
// username/nickname guessing needed.
function isLootHolder(interaction, record) {
  return interaction.user.id === record.lootHolder;
}

// Wider permission check for editing the recap itself (loot list, STAMP
// price, closing the thread): the loot holder, the party leader, or a
// server admin. Marking items sold / paid stays holder-only.
function canManageLoot(interaction, record) {
  if (interaction.user.id === record.lootHolder) return true;
  if (record.leaderId && interaction.user.id === record.leaderId) return true;
  return interaction.member?.permissions?.has(PermissionFlagsBits.Administrator) ?? false;
}

// Whether every loot item has been marked sold. Also true if there are no
// items at all — nothing to sell means the Payout button should be usable
// right away.
function allItemsSold(record) {
  return record.items.every((item) => item.sold);
}

// Builds the button rows for the loot recap message. GAJI (payout) stays
// disabled until every item is marked sold.
//   Row 1: SOLD · PAYOUT · STAMP · STAMP PRICE · TAX %
//   Row 2: LOOT EDIT · CHANGE LOOT HOLDER
// (Close / Open Thread and Delete now live on the payout message.)
// Every label is forced to UPPERCASE here, whatever language the server uses.
function buildLootButtons(recapMessageId, record, guildId) {
  const L = (key) => t(guildId, key).toUpperCase();
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`party:soldbtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.sold"))
        .setEmoji("💰")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`party:gajibtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.gaji"))
        .setEmoji("💵")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(!allItemsSold(record)),
      new ButtonBuilder()
        .setCustomId(`party:stampbtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.stamp"))
        .setEmoji("🎟️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`party:stamppricebtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.stampPrice"))
        .setEmoji("🏷️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`party:taxbtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.tax"))
        .setEmoji("💸")
        .setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`party:lootedit:${recapMessageId}`)
        .setLabel(L("loot.buttons.lootEdit"))
        .setEmoji("✏️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`party:changeholderbtn:${recapMessageId}`)
        .setLabel(L("loot.buttons.changeHolder"))
        .setEmoji("👑")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`party:lootrefresh:${recapMessageId}`)
        .setLabel(L("common.refreshButton"))
        .setEmoji("🔄")
        .setStyle(ButtonStyle.Secondary)
    ),
  ];
}

module.exports = {
  parseGoldAmount,
  formatGold,
  formatPrice,
  formatRate,
  parsePercent,
  computeLootSummary,
  memberPayout,
  buildSummaryLines,
  isLootHolder,
  canManageLoot,
  allItemsSold,
  buildLootRecapEmbed,
  buildLootButtons,
};
