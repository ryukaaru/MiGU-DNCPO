// Close / Open Thread for the loot thread (button lives on the payout message).
//
//   CLOSE THREAD  -> pick when: now, a preset delay, or a custom number of minutes
//   OPEN THREAD   -> shown while an auto-close timer is pending; pressing it
//                    cancels the timer so the thread stays open
//
// The scheduled time is saved on the loot record (closeAt), so timers survive a
// bot restart (see restoreCloseTimers, called from index.js on ready).
//
// Note: once a thread is archived, Discord doesn't let anyone press buttons
// inside it, so "open" here means "cancel the scheduled close". Reopening an
// already-closed thread has to be done from Discord's own thread menu.

const {
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  StringSelectMenuBuilder,
} = require("discord.js");
const { getLoot, setCloseSchedule, getAllLoot } = require("../lootManager");
const { allItemsSold } = require("./lootUiBuilders");
const { refreshPayoutIfExists } = require("./lootPayout");
const { loadForManage } = require("./lootEditActions");
const { t } = require("../../i18n");

// Longest delay a custom timer may have (7 days).
const MAX_MINUTES = 7 * 24 * 60;
// Presets shown in the dropdown, in minutes.
const PRESET_MINUTES = [5, 15, 30, 60, 180, 360, 1440];

// recapMessageId -> active setTimeout handle
const timers = new Map();

function clearTimer(recapMessageId) {
  const handle = timers.get(recapMessageId);
  if (handle) clearTimeout(handle);
  timers.delete(recapMessageId);
}

// Posts a notice, locks and archives the thread. `userId` null = automatic.
// The notice goes out BEFORE archiving (sending into an archived thread would
// reopen it). Locking needs Manage Threads; without it the thread is still
// archived. Returns { ok, locked }.
async function closeThreadNow(thread, guildId, userId) {
  const notice = userId
    ? t(guildId, "loot.close.notice", { userId })
    : t(guildId, "loot.close.autoNotice");
  try {
    await thread.send(notice);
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
    return { ok: false, locked };
  }
  return { ok: true, locked };
}

// Runs when a scheduled close comes due.
async function fireScheduledClose(client, recapMessageId) {
  timers.delete(recapMessageId);
  const record = getLoot(recapMessageId);
  if (!record || !record.closeAt) return;

  const threadId = record.threadId;
  const updated = setCloseSchedule(recapMessageId, null, null) || record;

  let thread;
  try {
    thread = await client.channels.fetch(threadId);
  } catch (err) {
    return; // Thread was deleted — nothing to close.
  }
  if (!thread || !thread.isThread()) return;

  // Put the payout button back to "CLOSE THREAD" before the thread locks.
  await refreshPayoutIfExists(
    { channel: thread, guild: thread.guild, guildId: thread.guildId, client },
    recapMessageId,
    updated,
    { wait: true }
  );
  await closeThreadNow(thread, thread.guildId, null);
}

// Saves + arms a timer. Returns the close time in unix ms.
function scheduleClose(client, recapMessageId, threadId, minutes) {
  clearTimer(recapMessageId);
  const closeAt = Date.now() + minutes * 60_000;
  setCloseSchedule(recapMessageId, threadId, closeAt);
  timers.set(
    recapMessageId,
    setTimeout(() => {
      fireScheduledClose(client, recapMessageId).catch((err) => console.error("Auto-close failed:", err));
    }, minutes * 60_000)
  );
  return closeAt;
}

// Safety net for phones/servers that suspend: setTimeout counts time on a
// clock that can stand still while the device sleeps (Android/Termux), so a
// 12-hour timer could fire hours late. Once a minute this compares the real
// wall-clock time against every saved closeAt and fires whatever is overdue.
// It never closes anything early and can't double-fire (fireScheduledClose
// clears closeAt before doing anything else).
const SWEEP_INTERVAL_MS = 60 * 1000;
let sweepStarted = false;

function startOverdueSweep(client) {
  if (sweepStarted) return;
  sweepStarted = true;
  setInterval(() => {
    const now = Date.now();
    for (const [recapMessageId, record] of getAllLoot()) {
      if (!record.closeAt || record.closeAt > now) continue;
      clearTimer(recapMessageId);
      fireScheduledClose(client, recapMessageId).catch((err) => console.error("Auto-close failed:", err));
    }
  }, SWEEP_INTERVAL_MS);
}

// Called once at startup: re-arms timers that were pending before a restart.
// Ones already overdue fire right away.
function restoreCloseTimers(client) {
  startOverdueSweep(client);
  for (const [recapMessageId, record] of getAllLoot()) {
    if (!record.closeAt) continue;
    clearTimer(recapMessageId);
    const delay = Math.max(0, record.closeAt - Date.now());
    timers.set(
      recapMessageId,
      setTimeout(() => {
        fireScheduledClose(client, recapMessageId).catch((err) => console.error("Auto-close failed:", err));
      }, delay)
    );
  }
}

function presetLabel(guildId, minutes) {
  return minutes >= 60
    ? t(guildId, "loot.close.optHours", { n: String(minutes / 60) })
    : t(guildId, "loot.close.optMinutes", { n: String(minutes) });
}

const toDiscordTs = (ms) => String(Math.floor(ms / 1000));

// Button on the payout message.
//  - timer pending  -> cancels it (the OPEN THREAD state)
//  - otherwise      -> shows the "close when?" dropdown
// customId: party:closethreadbtn:<recapMessageId>
async function handleCloseThreadBtn(interaction, parts) {
  const recapMessageId = parts[2];
  const guildId = interaction.guildId;
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  if (record.closeAt) {
    clearTimer(recapMessageId);
    const updated = setCloseSchedule(recapMessageId, null, null);
    refreshPayoutIfExists(interaction, recapMessageId, updated);
    // Answer first (3-second limit); the public notice can follow.
    await interaction.reply({ content: t(guildId, "loot.close.timerCancelled"), flags: MessageFlags.Ephemeral });
    if (interaction.channel) {
      await interaction.channel
        .send({
          content: t(guildId, "loot.close.timerCancelledNotice", { userId: interaction.user.id }),
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
    }
    return;
  }

  let content = t(guildId, "loot.close.prompt");
  const unsold = record.items.filter((item) => !item.sold).length;
  if (unsold > 0) {
    content += t(guildId, "loot.close.warnUnsold", { count: unsold });
  } else if (allItemsSold(record)) {
    const unpaid = (record.roster ?? []).filter((entry) => !entry.paid).length;
    if (unpaid > 0) content += t(guildId, "loot.close.warnUnpaid", { count: unpaid });
  }

  const options = [
    { label: t(guildId, "loot.close.optNow"), value: "now", emoji: "🔒" },
    ...PRESET_MINUTES.map((m) => ({ label: presetLabel(guildId, m), value: String(m), emoji: "⏳" })),
    { label: t(guildId, "loot.close.optCustom"), value: "custom", emoji: "✏️" },
  ];

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`party:closedurselect:${recapMessageId}`)
    .setPlaceholder(t(guildId, "loot.close.durationPlaceholder"))
    .addOptions(options);

  return interaction.reply({
    content,
    components: [new ActionRowBuilder().addComponents(menu)],
    flags: MessageFlags.Ephemeral,
  });
}

// Dropdown choice: now / preset minutes / custom (opens a modal).
// customId: party:closedurselect:<recapMessageId>
async function handleCloseDurationSelect(interaction, parts) {
  const recapMessageId = parts[2];
  const guildId = interaction.guildId;
  const record = await loadForManage(interaction, recapMessageId, { update: true });
  if (!record) return;

  const thread = interaction.channel;
  if (!thread || !thread.isThread()) {
    return interaction.update({ content: t(guildId, "loot.close.notThread"), components: [] });
  }

  const choice = interaction.values[0];

  if (choice === "custom") {
    const modal = new ModalBuilder()
      .setCustomId(`party:closedurmodal:${recapMessageId}`)
      .setTitle(t(guildId, "loot.close.modalTitle"));
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("minutes")
          .setLabel(t(guildId, "loot.close.modalLabel").slice(0, 45))
          .setStyle(TextInputStyle.Short)
          .setPlaceholder(t(guildId, "loot.close.modalPlaceholder"))
          .setMaxLength(5)
          .setRequired(true)
      )
    );
    return interaction.showModal(modal);
  }

  if (choice === "now") {
    clearTimer(recapMessageId);
    setCloseSchedule(recapMessageId, null, null);
    // Answer first: once the thread is archived there's nothing to respond in.
    await interaction.update({ content: t(guildId, "loot.close.closing"), components: [] });
    const result = await closeThreadNow(thread, guildId, interaction.user.id);
    if (!result.ok) {
      return interaction.followUp({ content: t(guildId, "loot.close.failed"), flags: MessageFlags.Ephemeral });
    }
    if (!result.locked) {
      await interaction
        .followUp({ content: t(guildId, "loot.close.noLock"), flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
    return;
  }

  const minutes = Number(choice);
  const closeAt = applySchedule(interaction, recapMessageId, thread, minutes);
  return interaction.update({
    content: t(guildId, "loot.close.scheduled", { ts: toDiscordTs(closeAt) }),
    components: [],
  });
}

// Custom minutes from the modal.
// customId: party:closedurmodal:<recapMessageId>
async function handleCloseDurationModal(interaction, parts) {
  const recapMessageId = parts[2];
  const guildId = interaction.guildId;
  const record = await loadForManage(interaction, recapMessageId);
  if (!record) return;

  const thread = interaction.channel;
  if (!thread || !thread.isThread()) {
    return interaction.reply({ content: t(guildId, "loot.close.notThread"), flags: MessageFlags.Ephemeral });
  }

  const raw = interaction.fields.getTextInputValue("minutes").trim();
  const minutes = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
    return interaction.reply({
      content: t(guildId, "loot.close.invalidMinutes", { max: String(MAX_MINUTES) }),
      flags: MessageFlags.Ephemeral,
    });
  }

  const closeAt = applySchedule(interaction, recapMessageId, thread, minutes);
  return interaction.reply({
    content: t(guildId, "loot.close.scheduled", { ts: toDiscordTs(closeAt) }),
    flags: MessageFlags.Ephemeral,
  });
}

// Arms the timer, flips the payout button to OPEN THREAD and tells the thread.
function applySchedule(interaction, recapMessageId, thread, minutes) {
  const guildId = interaction.guildId;
  const closeAt = scheduleClose(interaction.client, recapMessageId, thread.id, minutes);
  // Both of these are Discord calls the caller must not wait for: it still
  // has to answer the interaction within 3 seconds.
  refreshPayoutIfExists(interaction, recapMessageId, getLoot(recapMessageId));
  thread
    .send({
      content: t(guildId, "loot.close.scheduledNotice", { userId: interaction.user.id, ts: toDiscordTs(closeAt) }),
      allowedMentions: { parse: [] },
    })
    .catch(() => {});
  return closeAt;
}

module.exports = {
  handleCloseThreadBtn,
  handleCloseDurationSelect,
  handleCloseDurationModal,
  restoreCloseTimers,
};
