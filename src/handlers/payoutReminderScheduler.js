// Reminds the loot holder to send the in-game mails for unpaid members.
//
// In Dragon Nest one character can send only a few mails (default 3) per
// daily reset (00:00 GMT+8, adjustable), so paying a full roster can take
// several resets. When this is switched on for a server (/config
// payout-reminder), then once per reset the bot posts in each open loot
// thread: "@holder, today you can mail A, B, C — N more left for later".
//
// How it picks:
//  - each loot holder gets at most `mailsPerDay` members per reset, spread
//    over their open recaps, oldest recap first;
//  - the holder's own roster line is never listed (nobody mails themselves);
//  - only recaps that already have a payout table, and that still have
//    unpaid members, are included; closed (archived) or deleted threads and
//    recaps saved before v13 (no thread id stored) are skipped.
//
// Resilience: like the party reminders, this is a sweep (every minute) over
// saved data, not a timer — after the bot was off it catches up once, with
// one message per recap, never one per missed day. The last handled reset
// is saved per server, so a restart never sends it twice. Switching the
// feature on does not fire immediately; the first message comes at the next reset.

const { getAllLoot } = require("./lootManager");
const { getPayoutReminder, setPayoutReminder, guildsWithPayoutReminder } = require("./guildConfigManager");
const { partsInZone, zonedToUtcMs } = require("./shared/timeUtil");
const { t } = require("../i18n");

const SWEEP_MS = 60_000;
const PERMANENT_ERRORS = new Set([10003, 10008, 50001, 50013]);

// The most recent reset moment (UTC ms) that is not in the future.
function lastResetBefore(now, { hour, minute, zone }) {
  const p = partsInZone(now, zone);
  let reset = zonedToUtcMs({ year: p.year, month: p.month, day: p.day, hour, minute }, zone);
  if (reset > now) {
    const yesterday = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
    reset = zonedToUtcMs(
      { year: yesterday.getUTCFullYear(), month: yesterday.getUTCMonth() + 1, day: yesterday.getUTCDate(), hour, minute },
      zone
    );
  }
  return reset;
}

// Unpaid roster entries the holder still has to mail (never the holder's own line).
function unpaidFor(record) {
  return (record.roster ?? []).filter((e) => !e.paid && e.userId !== record.lootHolder);
}

// Splits today's mail quota over a guild's open recaps. Returns
// [{ messageId, record, batch: [entries], left }] — only recaps that got a share.
function planBatches(guildId, mailsPerDay) {
  const used = new Map(); // holderId -> mails planned so far
  const plan = [];
  const records = getAllLoot()
    .filter(([, r]) => r.guildId === guildId && r.threadId && r.payoutMessageId && r.lootHolder)
    .sort((a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0));
  for (const [messageId, record] of records) {
    const unpaid = unpaidFor(record);
    if (unpaid.length === 0) continue;
    const taken = used.get(record.lootHolder) ?? 0;
    const room = mailsPerDay - taken;
    if (room <= 0) continue;
    const batch = unpaid.slice(0, room);
    used.set(record.lootHolder, taken + batch.length);
    plan.push({ messageId, record, batch, left: unpaid.length - batch.length });
  }
  return plan;
}

// Returns "sent", "skip" (can never be sent: thread gone/closed) or throws on a temporary failure.
async function postReminder(client, guildId, item, config) {
  let thread;
  try {
    thread = await client.channels.fetch(item.record.threadId);
  } catch (err) {
    if (PERMANENT_ERRORS.has(err?.code)) return "skip";
    throw err;
  }
  if (!thread || thread.archived) return "skip";
  const { record, batch, left } = item;
  const list = batch.map((e) => `• **${e.code}** <@${e.userId}>`).join("\n");
  await thread.send({
    content: t(guildId, left > 0 ? "payoutReminder.messageMore" : "payoutReminder.messageLast", {
      holder: record.lootHolder,
      count: String(batch.length),
      list,
      left: String(left),
      resets: String(Math.ceil(left / config.mailsPerDay)),
    }),
    allowedMentions: { users: [record.lootHolder] }, // only the holder gets pinged
  });
  return "sent";
}

// Recaps already messaged for a given reset, so a retry after a network
// hiccup doesn't post the same reminder twice. guildId -> { reset, ids:Set }
const sentThisReset = new Map();

async function processGuild(client, guildId, now) {
  const config = getPayoutReminder(guildId);
  if (!config.enabled) return;
  const reset = lastResetBefore(now, config);

  // First time seen (or switched on just now): start counting from this reset.
  if (config.lastReset == null) {
    setPayoutReminder(guildId, { lastReset: reset });
    return;
  }
  if (reset <= config.lastReset) return;

  let done = sentThisReset.get(guildId);
  if (!done || done.reset !== reset) {
    done = { reset, ids: new Set() };
    sentThisReset.set(guildId, done);
  }

  let temporaryFailure = false;
  for (const item of planBatches(guildId, config.mailsPerDay)) {
    if (done.ids.has(item.messageId)) continue;
    try {
      await postReminder(client, guildId, item, config);
      done.ids.add(item.messageId);
    } catch (err) {
      temporaryFailure = true;
      console.error("Payout reminder failed, will retry:", err.message);
    }
  }
  // Mark the reset as handled only when nothing needs a retry.
  if (!temporaryFailure) setPayoutReminder(guildId, { lastReset: reset });
}

let running = false;
async function sweep(client) {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    for (const guildId of guildsWithPayoutReminder()) {
      await processGuild(client, guildId, now);
    }
  } finally {
    running = false;
  }
}

function startPayoutReminderScheduler(client) {
  const run = () => sweep(client).catch((err) => console.error("Payout reminder sweep failed:", err));
  setTimeout(run, 15_000).unref?.();
  const timer = setInterval(run, SWEEP_MS);
  timer.unref?.();
}

module.exports = { startPayoutReminderScheduler, lastResetBefore, planBatches, processGuild, sweep };
