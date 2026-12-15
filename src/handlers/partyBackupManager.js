// Backups of parties that were disbanded or finished, so a "permanent"
// party's roster isn't lost for good. Stored in data/party-backups.json and
// brought back with /party restore.
//
// Old backups are pruned automatically: at most MAX_PER_GUILD per server,
// and nothing older than MAX_AGE_DAYS.

const { createStore } = require("./shared/jsonStore");

const MAX_PER_GUILD = 25;
const MAX_AGE_DAYS = 30;

const store = createStore("party-backups.json");
const loaded = store.load();
let backups = Array.isArray(loaded) ? loaded : []; // [{ backupId, guildId, reason, at, by, party }]

function persist() {
  store.save(() => backups);
}

function prune() {
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  backups = backups.filter((b) => b.at >= cutoff);

  const perGuild = new Map();
  const kept = [];
  // Newest first, so the oldest entries are the ones dropped.
  for (const b of [...backups].sort((a, c) => c.at - a.at)) {
    const count = perGuild.get(b.guildId) ?? 0;
    if (count < MAX_PER_GUILD) {
      kept.push(b);
      perGuild.set(b.guildId, count + 1);
    }
  }
  backups = kept;
}

prune();

// reason: "disband" | "finish"
function archiveParty(party, { reason, userId = null }) {
  const backupId = `${party.messageId}-${Date.now().toString(36)}`;
  backups.push({
    backupId,
    guildId: party.guildId ?? null,
    reason,
    at: Date.now(),
    by: userId,
    party: JSON.parse(JSON.stringify(party)),
  });
  prune();
  persist();
  return backupId;
}

// Newest first.
function listBackups(guildId) {
  return backups.filter((b) => b.guildId === guildId).sort((a, b) => b.at - a.at);
}

function getBackup(backupId) {
  return backups.find((b) => b.backupId === backupId) ?? null;
}

function removeBackup(backupId) {
  const before = backups.length;
  backups = backups.filter((b) => b.backupId !== backupId);
  if (backups.length !== before) persist();
}

module.exports = { archiveParty, listBackups, getBackup, removeBackup, MAX_PER_GUILD, MAX_AGE_DAYS };
