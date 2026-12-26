// Sends the "party starts soon" pings.
//
// Instead of one setTimeout per reminder (which a sleeping phone delays or
// loses), a single sweep runs every 30 seconds over the saved parties and
// fires whatever has become due. So after the bot was offline or asleep it
// simply catches up on the next sweep, and the saved state in
// data/parties.json is the only source of truth.
//
// Rules:
//  - a reminder is due once (startAt - offset) has passed and the party hasn't started
//  - if several are due at the same time (e.g. the bot was asleep), only the
//    closest one is sent — the others are marked done, so nobody gets 3 pings at once
//  - a reminder is marked done only after it was really sent; if the send
//    fails because of the network it is retried on the next sweep
//  - if the channel is gone / the bot lost access, the reminder is dropped

const { getAllParties, markRemindersSent, getAllMemberIds } = require("./partyManager");
const { formatOffset } = require("./shared/timeUtil");
const { splitMessage, mentionedIds } = require("./shared/discordLimits");
const { t } = require("../i18n");

const SWEEP_MS = 30_000;
// Discord errors that will never succeed on retry: unknown channel/message,
// missing access, missing permissions.
const PERMANENT_ERRORS = new Set([10003, 10008, 50001, 50013]);

const busy = new Set();

function dueOffsets(party, now) {
  if (!party.startAt || party.startAt <= now) return [];
  const sent = new Set(party.remindersSent ?? []);
  return (party.reminders ?? []).filter((minutes) => !sent.has(minutes) && party.startAt - minutes * 60_000 <= now);
}

async function sendReminder(client, party, guildId) {
  const channel = await client.channels.fetch(party.channelId);
  const ids = [...new Set([party.leaderId, ...getAllMemberIds(party)])];
  const ts = Math.floor(party.startAt / 1000);
  const parts = splitMessage(
    t(guildId, "party.remind.message", {
      activity: party.activity,
      relative: `<t:${ts}:R>`,
      clock: `<t:${ts}:t>`,
      mentions: ids.map((id) => `<@${id}>`).join(" "),
    })
  );
  for (const [i, content] of parts.entries()) {
    await channel.send({
      content,
      // Ping only the party's people — never @everyone or roles.
      allowedMentions: { users: mentionedIds(content) },
      ...(i === 0 ? { reply: { messageReference: party.messageId, failIfNotExists: false } } : {}),
    });
  }
}

async function processParty(client, party, now) {
  const due = dueOffsets(party, now);
  if (due.length === 0 || busy.has(party.messageId)) return;
  busy.add(party.messageId);
  try {
    await sendReminder(client, party, party.guildId);
    markRemindersSent(party.messageId, due);
    console.log(`⏰ Reminder sent for "${party.activity}" (${formatOffset(Math.min(...due))} before start)`);
  } catch (err) {
    if (PERMANENT_ERRORS.has(err?.code)) {
      markRemindersSent(party.messageId, due);
      console.error(`Reminder for "${party.activity}" dropped:`, err.message);
    } else {
      console.error(`Reminder for "${party.activity}" failed, will retry:`, err.message);
    }
  } finally {
    busy.delete(party.messageId);
  }
}

async function sweep(client) {
  const now = Date.now();
  for (const party of getAllParties()) {
    await processParty(client, party, now);
  }
}

function startReminderScheduler(client) {
  const run = () => sweep(client).catch((err) => console.error("Reminder sweep failed:", err));
  run();
  setInterval(run, SWEEP_MS);
}

module.exports = { startReminderScheduler, dueOffsets, sweep };
