// Owner announcements (/owner announce): one message per server, in one
// channel where the bot can actually write.
//
// Flow: the owner types the text -> a private preview with Send / Cancel ->
// on Send the bot posts to each target server, one by one with a short pause
// (to stay under Discord's rate limits), then reports who got it and who didn't.
// Nothing is sent before Send is pressed. @everyone / @here / role pings in the
// text are never triggered.
//
// customId format: party:announce:<send|cancel>:<token>

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const crypto = require("node:crypto");
const { isOwner } = require("./botAccess");
const { getLootChannel } = require("./guildConfigManager");
const { getAllParties } = require("./partyManager");

const DRAFT_TTL_MS = 15 * 60_000;
const SEND_PAUSE_MS = 1_000;
const MAX_TEXT = 1500;

// token -> { text, guildIds, scopeLabel, ownerId, createdAt }
const drafts = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isPlainTextChannel = (channel) =>
  channel && (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement);

async function botMember(guild) {
  return guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
}

async function canWrite(guild, channel) {
  const me = await botMember(guild);
  if (!me || !isPlainTextChannel(channel)) return false;
  const perms = channel.permissionsFor(me);
  return Boolean(perms?.has(PermissionFlagsBits.ViewChannel) && perms.has(PermissionFlagsBits.SendMessages));
}

// One channel per server, in this order:
//   1. the server's loot channel (/config set-loot-channel)
//   2. a channel where one of its parties is posted
//   3. the system channel
//   4. any text channel the bot can write in
// Returns null if there is none.
async function pickChannel(guild) {
  const candidates = [];
  const lootId = getLootChannel(guild.id);
  if (lootId) candidates.push(guild.channels.cache.get(lootId));
  for (const party of getAllParties()) {
    if (party.guildId === guild.id) candidates.push(guild.channels.cache.get(party.channelId));
  }
  candidates.push(guild.systemChannel);
  for (const channel of candidates) {
    if (await canWrite(guild, channel)) return channel;
  }
  for (const channel of guild.channels.cache.values()) {
    if (await canWrite(guild, channel)) return channel;
  }
  return null;
}

// Which servers get the message.
//   scope "all"    every server the bot is in
//   scope "active" only servers that currently have at least one active party
//   serverId       just that server (wins over scope)
function targetGuilds(client, { scope, serverId }) {
  if (serverId) {
    const guild = client.guilds.cache.get(serverId);
    return guild ? [guild] : [];
  }
  if (scope === "active") {
    const ids = new Set(getAllParties().map((p) => p.guildId).filter(Boolean));
    return [...client.guilds.cache.values()].filter((g) => ids.has(g.id));
  }
  return [...client.guilds.cache.values()];
}

function formatAnnouncement(text) {
  return `📢 **Bot announcement / Pengumuman bot**\n\n${text}`;
}

function pruneDrafts() {
  const now = Date.now();
  for (const [token, draft] of drafts) {
    if (now - draft.createdAt > DRAFT_TTL_MS) drafts.delete(token);
  }
}

// Called by /owner announce: shows the preview with Send / Cancel.
async function startAnnounce(interaction) {
  const text = interaction.options.getString("message").replace(/\\n/g, "\n").trim().slice(0, MAX_TEXT);
  const serverId = interaction.options.getString("server_id")?.trim() || null;
  const scope = interaction.options.getString("scope") ?? "all";

  const guilds = targetGuilds(interaction.client, { scope, serverId });
  if (guilds.length === 0) {
    return interaction.reply({
      content: serverId ? "Bot tidak ada di server itu." : "Tidak ada server yang cocok dengan target itu.",
      flags: MessageFlags.Ephemeral,
    });
  }

  pruneDrafts();
  const token = crypto.randomBytes(6).toString("hex");
  const scopeLabel = serverId
    ? `server ${guilds[0].name}`
    : scope === "active"
      ? "server yang punya party aktif"
      : "semua server";
  drafts.set(token, {
    text,
    guildIds: guilds.map((g) => g.id),
    scopeLabel,
    ownerId: interaction.user.id,
    createdAt: Date.now(),
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:announce:send:${token}`)
      .setLabel(`Kirim ke ${guilds.length} server`)
      .setEmoji("📣")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`party:announce:cancel:${token}`)
      .setLabel("Batal")
      .setStyle(ButtonStyle.Secondary)
  );

  return interaction.reply({
    content:
      `**Pratinjau pengumuman** — target: ${scopeLabel} (${guilds.length} server)\n` +
      "Satu pesan per server, di satu channel yang bisa dipakai bot. Tanpa @everyone/@here.\n\n" +
      `${formatAnnouncement(text)}`.slice(0, 1700),
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

// Send / Cancel buttons.
async function handleAnnounce(interaction, parts) {
  if (!(await isOwner(interaction.client, interaction.user.id))) {
    return interaction.reply({ content: "Perintah ini hanya untuk owner bot.", flags: MessageFlags.Ephemeral });
  }
  const [, , action, token] = parts;
  const draft = drafts.get(token);
  if (!draft || draft.ownerId !== interaction.user.id) {
    return interaction.update({ content: "Draf pengumuman ini sudah kedaluwarsa. Jalankan `/owner announce` lagi.", components: [] });
  }
  if (action === "cancel") {
    drafts.delete(token);
    return interaction.update({ content: "Pengumuman dibatalkan, tidak ada yang dikirim.", components: [] });
  }

  // Send. Remove the draft first so a double click can't send twice.
  drafts.delete(token);
  await interaction.update({ content: `📣 Mengirim ke ${draft.guildIds.length} server…`, components: [] });

  const sent = [];
  const skipped = [];
  const failed = [];
  const body = formatAnnouncement(draft.text);
  for (const guildId of draft.guildIds) {
    const guild = interaction.client.guilds.cache.get(guildId);
    if (!guild) continue;
    try {
      const channel = await pickChannel(guild);
      if (!channel) {
        skipped.push(guild.name);
        continue;
      }
      await channel.send({ content: body, allowedMentions: { parse: [] } });
      sent.push(guild.name);
    } catch (err) {
      failed.push(`${guild.name} (${err.message})`);
    }
    await sleep(SEND_PAUSE_MS);
  }

  console.log(`📢 Announcement: ${sent.length} sent, ${skipped.length} skipped, ${failed.length} failed`);
  const lines = [`✅ Terkirim ke **${sent.length}** server.`];
  if (skipped.length) lines.push(`⏭️ Dilewati (tidak ada channel yang bisa dipakai): ${skipped.join(", ")}`);
  if (failed.length) lines.push(`⚠️ Gagal: ${failed.join("; ")}`);
  return interaction.editReply({ content: lines.join("\n").slice(0, 1900), components: [] });
}

module.exports = { startAnnounce, handleAnnounce, pickChannel, targetGuilds };
