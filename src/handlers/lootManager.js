// Persistent tracker for loot items on a finished party's recap message,
// keyed by that message's ID. Kept separate from partyManager because by
// the time someone marks an item "sold", the party itself has already
// been deleted — this only needs to live as long as the recap message
// does. Backed by a JSON file on disk (data/loot.json) so records survive
// a bot restart, same pattern as characterManager.js.

const fs = require("node:fs");
const path = require("node:path");
const { createStore, DATA_DIR } = require("./shared/jsonStore");

// Writes are batched + atomic + compact (see shared/jsonStore.js), so a busy
// loot thread no longer rewrites a big pretty-printed file on every click.
const store = createStore("loot.json");
const ARCHIVE_FILE = path.join(DATA_DIR, "loot-archive.jsonl");

const lootRecords = new Map();

// Loads loot.json into memory at startup. If the file doesn't exist yet
// (first run) or is unreadable, starts empty instead of crashing.
function loadFromDisk() {
  const parsed = store.load() ?? {};
  let stamped = false;
  for (const [messageId, record] of Object.entries(parsed)) {
    // Records from before createdAt existed start their age clock now.
    if (!record.createdAt) {
      record.createdAt = Date.now();
      stamped = true;
    }
    lootRecords.set(messageId, record);
  }
  if (stamped) saveToDisk();
}

// Schedules a write of the full in-memory loot record set. Called after
// every mutation.
function saveToDisk() {
  store.save(() => Object.fromEntries(lootRecords));
}

loadFromDisk();

// record shape: { activity, dateCleared, lootHolder, rosterText,
// leaderExtra, items: [{ name, sold, soldTo }] }
function createLoot(messageId, record) {
  if (!record.createdAt) record.createdAt = Date.now();
  lootRecords.set(messageId, record);
  saveToDisk();
}

function getLoot(messageId) {
  return lootRecords.get(messageId);
}

// Removes a loot record entirely — used when an admin deletes the
// recap thread, so the JSON file doesn't keep a record for a thread
// that no longer exists.
function deleteLoot(messageId) {
  const existed = lootRecords.delete(messageId);
  if (existed) saveToDisk();
  return existed;
}

// Marks one item sold by index into record.items, along with the price
// it sold for. Returns the updated record, or false if the
// message/index isn't tracked (already expired, bad index, etc).
function markSold(messageId, index, userId, price = null) {
  const record = lootRecords.get(messageId);
  if (!record || !record.items[index]) return false;
  record.items[index].sold = true;
  record.items[index].soldTo = userId;
  record.items[index].price = price;
  saveToDisk();
  return record;
}

// Marks one roster entry paid by index into record.roster. Returns the
// updated record, or false if the message/index isn't tracked.
function markPaid(messageId, index) {
  const record = lootRecords.get(messageId);
  if (!record || !record.roster || !record.roster[index]) return false;
  record.roster[index].paid = true;
  saveToDisk();
  return record;
}

// Sets the STAMP count for one roster entry by index into record.roster.
// Overwrites any previous value (re-picking the same member updates it
// rather than stacking). Returns the updated record, or false if the
// message/index isn't tracked.
function markStamp(messageId, index, amount) {
  const record = lootRecords.get(messageId);
  if (!record || !record.roster || !record.roster[index]) return false;
  record.roster[index].stamp = amount;
  saveToDisk();
  return record;
}

// Changes who's marked as the loot holder for a finished party's recap.
// Only meant to be called after the caller has already verified the
// requester is the party leader — this function itself just does the
// data update. Returns the updated record, or false if not tracked.
function setLootHolder(messageId, userId) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  record.lootHolder = userId;
  saveToDisk();
  return record;
}

// Gold value of one STAMP. Records created before this existed (or ones
// where nobody changed it) simply fall back to the default.
const DEFAULT_STAMP_PRICE = 3;

function getStampPrice(record) {
  return record?.stampPrice ?? DEFAULT_STAMP_PRICE;
}

// Changes the gold value of one STAMP for this recap (used for Total Gold
// Stamp and Payout). Returns the updated record, or false if not tracked.
function setStampPrice(messageId, price) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  record.stampPrice = price;
  saveToDisk();
  return record;
}

// Trade tax, in percent, taken off (total sold gold − total gold stamp) —
// covers the fee lost on every trade. 0.3 means 0.3%.
const DEFAULT_TAX_RATE = 0.3;

function getTaxRate(record) {
  return record?.taxRate ?? DEFAULT_TAX_RATE;
}

// Sets the tax rate (percent) for this recap. Returns the updated record,
// or false if not tracked.
function setTaxRate(messageId, rate) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  record.taxRate = rate;
  saveToDisk();
  return record;
}

// Edits one loot item by index: renames it and sets/clears its sold price in
// one go. A non-empty `price` marks the item sold (keeping who first marked
// it, or `userId` if it wasn't sold yet); an empty `price` marks it unsold
// again. Returns the updated record, or false if not tracked.
function updateItem(messageId, index, { name, price, userId }) {
  const record = lootRecords.get(messageId);
  if (!record || !record.items[index]) return false;
  const item = record.items[index];
  item.name = name;
  if (price) {
    item.sold = true;
    item.soldTo = item.soldTo ?? userId;
    item.price = price;
  } else {
    item.sold = false;
    item.soldTo = null;
    item.price = null;
  }
  saveToDisk();
  return record;
}

// Remembers which message in the thread holds the payout table, so
// pressing PAYOUT again (or any later change) updates that same message
// instead of posting a new one every time.
function setPayoutMessage(messageId, payoutMessageId) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  record.payoutMessageId = payoutMessageId;
  saveToDisk();
  return record;
}

// Appends new loot items (array of names) to the end of the list. Returns
// the updated record, or false if not tracked.
function addItems(messageId, names) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  for (const name of names) {
    record.items.push({ name, sold: false, soldTo: null });
  }
  saveToDisk();
  return record;
}

// Removes loot items by index into record.items (any order, duplicates
// ignored). Returns the updated record, or false if not tracked.
function removeItems(messageId, indices) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  const unique = Array.from(new Set(indices)).sort((a, b) => b - a);
  for (const i of unique) {
    if (record.items[i]) record.items.splice(i, 1);
  }
  saveToDisk();
  return record;
}

// Adds one member to the roster (Loot & Roster Edit). `entry` is
// { code, userId, subclass }. A new member is unpaid, so the "everyone has
// been paid" notice is re-armed. Returns the record, or false if unknown.
function addRosterMember(messageId, entry) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  if (!record.roster) record.roster = [];
  record.roster.push({ code: entry.code, userId: entry.userId, subclass: entry.subclass ?? null, paid: false, stamp: null });
  record.allPaidNotified = false;
  saveToDisk();
  return record;
}

// Removes roster entries by index. Returns { record, removed: [entries] } or false.
function removeRosterMembers(messageId, indices) {
  const record = lootRecords.get(messageId);
  if (!record || !record.roster) return false;
  const unique = Array.from(new Set(indices)).sort((a, b) => b - a);
  const removed = [];
  for (const i of unique) {
    if (record.roster[i]) removed.push(...record.roster.splice(i, 1));
  }
  saveToDisk();
  return { record, removed: removed.reverse() };
}

// Auto-close timer for the loot thread. `closeAt` is a unix-ms timestamp;
// it's stored on the record (not just in a setTimeout) so a bot restart can
// re-arm the timer. Pass null to clear it.
function setCloseSchedule(messageId, threadId, closeAt) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  if (closeAt == null) {
    delete record.closeAt;
  } else {
    record.closeAt = closeAt;
    record.threadId = threadId;
  }
  saveToDisk();
  return record;
}

// Remembers that the automatic "all paid" message was already posted, so
// it isn't repeated.
function setAllPaidNotified(messageId, value = true) {
  const record = lootRecords.get(messageId);
  if (!record) return false;
  record.allPaidNotified = value;
  saveToDisk();
  return record;
}

// Every [messageId, record] pair — used at startup to re-arm close timers.
function getAllLoot() {
  return Array.from(lootRecords.entries());
}

// ---------------------------------------------------------------------------
// Housekeeping: loot.json only needs the threads that are still in use.
//   - finished records (everything sold AND everyone paid) are archived after
//     LOOT_KEEP_DAYS_DONE days (default 7)
//   - any record is archived after LOOT_KEEP_DAYS_MAX days (default 60)
// Archived records are appended to data/loot-archive.jsonl (one JSON object
// per line, never loaded into memory) and removed from loot.json. Records with
// a pending auto-close timer are left alone.
// ---------------------------------------------------------------------------
const DAY_MS = 24 * 60 * 60 * 1000;

function envDays(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function isFinished(record) {
  const allSold = record.items.every((item) => item.sold);
  const allPaid = Boolean(record.roster?.length) && record.roster.every((entry) => entry.paid);
  return allSold && allPaid;
}

// Returns how many records were archived.
function pruneOldLoot() {
  const doneAfter = envDays("LOOT_KEEP_DAYS_DONE", 7) * DAY_MS;
  const maxAfter = envDays("LOOT_KEEP_DAYS_MAX", 60) * DAY_MS;
  const now = Date.now();

  const lines = [];
  for (const [messageId, record] of lootRecords) {
    if (record.closeAt) continue;
    const age = now - (record.createdAt ?? now);
    if (age >= maxAfter || (age >= doneAfter && isFinished(record))) {
      lines.push(JSON.stringify({ messageId, archivedAt: now, ...record }));
      lootRecords.delete(messageId);
    }
  }
  if (lines.length === 0) return 0;

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(ARCHIVE_FILE, lines.join("\n") + "\n");
  } catch (err) {
    console.error("Couldn't write loot-archive.jsonl:", err.message);
  }
  saveToDisk();
  return lines.length;
}

module.exports = {
  DEFAULT_STAMP_PRICE,
  pruneOldLoot,
  setCloseSchedule,
  setAllPaidNotified,
  getAllLoot,
  DEFAULT_TAX_RATE,
  createLoot,
  getLoot,
  deleteLoot,
  markSold,
  markPaid,
  markStamp,
  setLootHolder,
  getStampPrice,
  setStampPrice,
  getTaxRate,
  setTaxRate,
  updateItem,
  setPayoutMessage,
  addItems,
  removeItems,
  addRosterMember,
  removeRosterMembers,
};