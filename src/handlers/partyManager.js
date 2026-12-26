// Store of active party listings, keyed by the Discord message ID that hosts
// the party's embed. Saved to data/parties.json after every change, so a bot
// restart doesn't lose parties (their buttons keep working afterwards).
// When a party is disbanded/finished it is copied to the backup store first
// (see partyBackupManager.js) so it can be brought back with /party restore.

const { createStore } = require("./shared/jsonStore");
const { FACTORY_DEFAULT_ROLE_CAPS, getRoleLabel } = require("./jobManager");
const { archiveParty } = require("./partyBackupManager");
const { alreadyPastOffsets } = require("./shared/timeUtil");

const store = createStore("parties.json");
const parties = new Map(Object.entries(store.load() ?? {}));

function persist() {
  store.save(() => Object.fromEntries(parties));
}

// Public / voice parties: 8 slots unless changed (/config party-create or the
// `slots` option), up to 99 — the largest user limit of a voice channel.
// 99 is also the cap for the total slots of a standard party.
const PUBLIC_DEFAULT_SLOTS = 8;
const PARTY_MAX_SLOTS = 99;

// roleCaps: { tank: 1, healer: 1, ... } — any role with cap 0 is simply
// omitted from party.roles, so it never shows up as a joinable slot.
// type: "standard" (role-based), "public" (name only) or "voice" (public, filled
// from a voice channel).
//
// startAt: real start time (UTC ms) when the party was given a date + hour;
// reminders: minutes before startAt at which the bot pings the members.
function createParty({
  messageId,
  channelId,
  guildId = null,
  leaderId,
  activity,
  time,
  note,
  nestType,
  roleCaps,
  type = "standard",
  startAt = null,
  reminders = [],
}) {
  const roles = {};
  for (const [roleKey, cap] of Object.entries(roleCaps)) {
    if (cap > 0) {
      roles[roleKey] = { cap, members: [] };
    }
  }

  const party = {
    messageId,
    channelId,
    guildId,
    leaderId,
    activity,
    time: startAt ? null : time || null,
    startAt: startAt || null,
    reminders: startAt ? [...reminders] : [],
    // Reminder offsets that are already done (or skipped because their moment
    // had passed before the party was even created).
    remindersSent: startAt ? alreadyPastOffsets(startAt, reminders) : [],
    note: note || null,
    nestType: nestType || null,
    roles,
    type,
    createdAt: Date.now(),
  };
  parties.set(messageId, party);
  persist();
  return party;
}

function getParty(messageId) {
  return parties.get(messageId);
}

function getAllParties() {
  return Array.from(parties.values());
}

function deleteParty(messageId) {
  const existed = parties.delete(messageId);
  if (existed) persist();
  return existed;
}

// Removes a party but keeps a backup copy first, so it can be restored with
// /party restore. reason: "disband" | "finish". Returns the backup id, or
// null if the party didn't exist.
function disbandParty(messageId, { reason = "disband", userId = null } = {}) {
  const party = parties.get(messageId);
  if (!party) return null;
  const backupId = archiveParty(party, { reason, userId });
  parties.delete(messageId);
  persist();
  return backupId;
}

// Brings a backed-up party back to life under a new message (and channel).
// The roster is kept exactly as it was.
function restoreParty(partyData, { messageId, channelId, guildId }) {
  const party = JSON.parse(JSON.stringify(partyData));
  party.messageId = messageId;
  party.channelId = channelId;
  party.guildId = guildId;
  party.createdAt = Date.now();
  parties.set(messageId, party);
  persist();
  return party;
}

// Moves a party's data to a new message ID — used by /party recall, which
// deletes the old (buried) message and posts a fresh one so it's easy to
// find again, without losing the roster.
function rekeyParty(oldMessageId, newMessageId) {
  const party = parties.get(oldMessageId);
  if (!party) return null;
  parties.delete(oldMessageId);
  party.messageId = newMessageId;
  parties.set(newMessageId, party);
  persist();
  return party;
}

// Updates a party's editable metadata (currently activity/title and time).
// Pass only the fields you want changed — omitted (undefined) fields are
// left as-is. An empty string for `time` clears it back to "not set"
// (shown as no time line in the embed), matching how /party create treats
// a blank time option. `activity` is never cleared this way since a party
// always needs a name; validate that before calling if needed.
// Returns the updated party, or null if it no longer exists.
function updateParty(messageId, { activity, time } = {}) {
  const party = parties.get(messageId);
  if (!party) return null;
  if (activity !== undefined) party.activity = activity;
  if (time !== undefined) party.time = time || null;
  persist();
  return party;
}


// Sets (or clears) the party's real start time. A new start time resets the
// reminder bookkeeping: offsets already in the past are skipped, the rest
// fire when their moment comes. startAt = null clears it (and `time` text,
// if given, becomes the plain "when" line again).
function setPartySchedule(messageId, { startAt = null, time = null } = {}) {
  const party = parties.get(messageId);
  if (!party) return null;
  party.startAt = startAt || null;
  party.time = startAt ? null : time || null;
  if (!party.startAt) {
    party.remindersSent = [];
  } else {
    party.remindersSent = alreadyPastOffsets(party.startAt, party.reminders ?? []);
  }
  persist();
  return party;
}

// Replaces the reminder list (minutes before the start, any order).
function setPartyReminders(messageId, minutes) {
  const party = parties.get(messageId);
  if (!party) return null;
  party.reminders = [...minutes].sort((a, b) => b - a);
  party.remindersSent = party.startAt ? alreadyPastOffsets(party.startAt, party.reminders) : [];
  persist();
  return party;
}

// Records that these reminder offsets were handled.
function markRemindersSent(messageId, offsets) {
  const party = parties.get(messageId);
  if (!party) return null;
  const sent = new Set(party.remindersSent ?? []);
  for (const o of offsets) sent.add(o);
  party.remindersSent = [...sent];
  persist();
  return party;
}

// Returns "full" if the role is already at capacity, "joined" if the
// join succeeded. If the user is already in a different role, they're
// moved (removed from the old one first) rather than duplicated.
function joinRole(messageId, userId, roleKey, subclass = null) {
  const party = parties.get(messageId);
  if (!party) return "no-such-party";
  const role = party.roles[roleKey];
  if (!role) return "no-such-role";
  // Public/voice parties have one plain slot type — clicking Join twice
  // shouldn't shuffle you to the bottom of the list.
  if (roleKey === "member" && role.members.some((m) => m.userId === userId)) return "already";
  if (role.members.length >= role.cap) return "full";

  removeMember(messageId, userId);
  role.members.push({ userId, subclass });
  persist();
  return "joined";
}

// Removes a user from whichever role they're currently in (if any).
// Returns true if they were found and removed.
function removeMember(messageId, userId) {
  const party = parties.get(messageId);
  if (!party) return false;
  for (const role of Object.values(party.roles)) {
    const idx = role.members.findIndex((m) => m.userId === userId);
    if (idx !== -1) {
      role.members.splice(idx, 1);
      persist();
      return true;
    }
  }
  return false;
}

function isFull(party) {
  return Object.values(party.roles).every((role) => role.members.length >= role.cap);
}

function isMember(party, userId) {
  return Object.values(party.roles).some((role) => role.members.some((m) => m.userId === userId));
}

function getAllMemberIds(party) {
  const ids = [];
  for (const role of Object.values(party.roles)) {
    for (const member of role.members) ids.push(member.userId);
  }
  return ids;
}

module.exports = {
  getRoleLabel,
  FACTORY_DEFAULT_ROLE_CAPS,
  PUBLIC_DEFAULT_SLOTS,
  PARTY_MAX_SLOTS,
  createParty,
  getParty,
  getAllParties,
  deleteParty,
  disbandParty,
  restoreParty,
  rekeyParty,
  updateParty,
  setPartySchedule,
  setPartyReminders,
  markRemindersSent,
  joinRole,
  removeMember,
  isFull,
  isMember,
  getAllMemberIds,
};
