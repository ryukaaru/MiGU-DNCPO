// Helpers for staying inside Discord's size limits, so parties of up to 99
// people work: 2000 characters per message, 1024 per embed field, 25 options
// per select menu and 5 rows per message.
const { ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");

const MESSAGE_LIMIT = 2000;
const FIELD_LIMIT = 1024;

// Packs `parts` into as few strings as possible, each at most `limit` long.
function pack(parts, limit, separator = "\n") {
  const chunks = [];
  let current = "";
  for (const raw of parts) {
    const part = raw.slice(0, limit);
    if (current && current.length + separator.length + part.length > limit) {
      chunks.push(current);
      current = part;
    } else {
      current = current ? `${current}${separator}${part}` : part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

// Splits a message at line breaks / spaces (never inside a mention).
function splitMessage(content, limit = MESSAGE_LIMIT) {
  if (content.length <= limit) return [content];
  const lines = content.split("\n").flatMap((line) => (line.length > limit ? pack(line.split(" "), limit, " ") : [line]));
  return pack(lines, limit);
}

// User ids mentioned in a piece of text (for allowedMentions, max 100).
const mentionedIds = (text) => [...new Set([...text.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]))].slice(0, 100);

// Splits roster-style lines into embed fields. Only the first one gets `name`.
function rosterFields(lines, name = "\u200b") {
  return pack(lines, FIELD_LIMIT).map((value, i) => ({ name: i === 0 ? name : "\u200b", value, inline: false }));
}

// Spreads options over as many select menus as needed (25 each, up to 5 menus).
// The page number is appended to the customId; handlers can ignore it.
function menuRows(customId, options, placeholder, { multi = false } = {}) {
  const pages = Math.min(5, Math.ceil(options.length / 25));
  return Array.from({ length: pages }, (_, i) => {
    const chunk = options.slice(i * 25, i * 25 + 25);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`${customId}:${i}`)
      .setPlaceholder((pages > 1 ? `${placeholder} (${i + 1}/${pages})` : placeholder).slice(0, 150))
      .addOptions(chunk);
    if (multi) menu.setMinValues(1).setMaxValues(chunk.length);
    return new ActionRowBuilder().addComponents(menu);
  });
}

// Display names for many users at once; falls back to the raw id.
async function fetchUsernames(client, ids) {
  const names = await Promise.all(
    ids.map((id) => client.users.fetch(id).then((u) => u.username).catch(() => id))
  );
  return new Map(ids.map((id, i) => [id, names[i]]));
}

module.exports = { MESSAGE_LIMIT, FIELD_LIMIT, pack, splitMessage, mentionedIds, rosterFields, menuRows, fetchUsernames };
