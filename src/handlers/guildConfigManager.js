const fs = require("fs");
const path = require("path");

const { DEFAULT_TIMEZONE, FALLBACK_REMINDERS, isValidTimeZone } = require("./shared/timeUtil");

const CONFIG_PATH = path.join(__dirname, "..", "..", "data", "guildConfig.json");

// Shape per guild:
//   lootChannelId      default channel/forum for loot (salary) threads
//   lootChannels       { <loot holder user id>: <channel id> } — a loot holder's own channel
//   defaultPartyComp   { roleKey: slots }
//   partyCreate        { publicSlots, voiceSlots, nestType, note } — /config party-create
//   locale             "en" | "id"
//   timezone           IANA zone used to read party dates/hours (default Asia/Jakarta)
//   defaultReminders   [minutes before start] for new parties
//   payoutReminder     { enabled, hour, minute, zone, mailsPerDay, lastReset } — see payoutReminderScheduler.js
//   setupDone          true once the /setup wizard was finished
let configs = new Map();

function loadFromDisk() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    configs = new Map(Object.entries(parsed));
  } catch (err) {
    // File doesn't exist yet or is invalid — start with an empty config set.
    configs = new Map();
  }
}

function saveToDisk() {
  const obj = Object.fromEntries(configs);
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(obj, null, 2));
}

loadFromDisk();

function setLootChannel(guildId, channelId) {
  const config = configs.get(guildId) || {};
  config.lootChannelId = channelId;
  configs.set(guildId, config);
  saveToDisk();
}

function clearLootChannel(guildId) {
  const config = configs.get(guildId);
  if (config) {
    delete config.lootChannelId;
    configs.set(guildId, config);
    saveToDisk();
  }
}

function getLootChannel(guildId) {
  return configs.get(guildId)?.lootChannelId ?? null;
}

function setDefaultPartyComp(guildId, roleCaps) {
  const config = configs.get(guildId) || {};
  config.defaultPartyComp = roleCaps;
  configs.set(guildId, config);
  saveToDisk();
}

function clearDefaultPartyComp(guildId) {
  const config = configs.get(guildId);
  if (config) {
    delete config.defaultPartyComp;
    configs.set(guildId, config);
    saveToDisk();
  }
}

// Returns the guild's custom default party composition, or null if this
// server hasn't set one (meaning callers should fall back to the
// built-in FACTORY_DEFAULT_ROLE_CAPS from partyManager.js).
function getDefaultPartyComp(guildId) {
  return configs.get(guildId)?.defaultPartyComp ?? null;
}

// --- /party create defaults ---------------------------------------------------

function getPartyCreateDefaults(guildId) {
  const saved = configs.get(guildId)?.partyCreate ?? {};
  return {
    publicSlots: saved.publicSlots ?? null,
    voiceSlots: saved.voiceSlots ?? null,
    nestType: saved.nestType ?? null,
    note: saved.note ?? null,
  };
}

// null / empty values are not stored (= use the built-in behaviour).
function setPartyCreateDefaults(guildId, values) {
  const config = configs.get(guildId) || {};
  const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== ""));
  if (Object.keys(clean).length > 0) config.partyCreate = clean;
  else delete config.partyCreate;
  configs.set(guildId, config);
  saveToDisk();
}

const SUPPORTED_LOCALES = ["en", "id"];
const DEFAULT_LOCALE = "en";

function setLocale(guildId, locale) {
  const config = configs.get(guildId) || {};
  config.locale = locale;
  configs.set(guildId, config);
  saveToDisk();
}

// Returns the guild's configured bot language ("en" or "id"), defaulting
// to English if the server hasn't set one via /config language.
function getLocale(guildId) {
  return configs.get(guildId)?.locale ?? DEFAULT_LOCALE;
}

// --- loot channels per loot holder ------------------------------------------

// Loot threads for a finished party go to the loot holder's own channel when
// the server linked one to them, else the server's default loot channel, else
// null (callers then use the party's own channel).
function getLootChannelFor(guildId, userId) {
  const config = configs.get(guildId);
  return config?.lootChannels?.[userId] ?? config?.lootChannelId ?? null;
}

function setHolderLootChannel(guildId, userId, channelId) {
  const config = configs.get(guildId) || {};
  config.lootChannels = { ...(config.lootChannels ?? {}), [userId]: channelId };
  configs.set(guildId, config);
  saveToDisk();
}

// Returns true if there was a link to remove.
function clearHolderLootChannel(guildId, userId) {
  const config = configs.get(guildId);
  if (!config?.lootChannels || !(userId in config.lootChannels)) return false;
  delete config.lootChannels[userId];
  if (Object.keys(config.lootChannels).length === 0) delete config.lootChannels;
  saveToDisk();
  return true;
}

function getHolderLootChannels(guildId) {
  return { ...(configs.get(guildId)?.lootChannels ?? {}) };
}

// --- time zone & reminders ----------------------------------------------------

function getTimezone(guildId) {
  const tz = configs.get(guildId)?.timezone;
  return isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

function hasCustomTimezone(guildId) {
  return Boolean(configs.get(guildId)?.timezone);
}

function setTimezone(guildId, timezone) {
  const config = configs.get(guildId) || {};
  config.timezone = timezone;
  configs.set(guildId, config);
  saveToDisk();
}

// Minutes before the start at which a new party reminds its members.
function getDefaultReminders(guildId) {
  const list = configs.get(guildId)?.defaultReminders;
  return Array.isArray(list) ? [...list] : [...FALLBACK_REMINDERS];
}

function hasCustomReminders(guildId) {
  return Array.isArray(configs.get(guildId)?.defaultReminders);
}

function setDefaultReminders(guildId, minutes) {
  const config = configs.get(guildId) || {};
  config.defaultReminders = minutes;
  configs.set(guildId, config);
  saveToDisk();
}

function clearDefaultReminders(guildId) {
  const config = configs.get(guildId);
  if (config && "defaultReminders" in config) {
    delete config.defaultReminders;
    saveToDisk();
  }
}

// --- payout (in-game mail) reminders ------------------------------------------

const PAYOUT_DEFAULTS = { enabled: false, hour: 0, minute: 0, zone: "Asia/Singapore", mailsPerDay: 3, lastReset: null };

function getPayoutReminder(guildId) {
  const saved = configs.get(guildId)?.payoutReminder ?? {};
  const zone = isValidTimeZone(saved.zone) ? saved.zone : PAYOUT_DEFAULTS.zone;
  return { ...PAYOUT_DEFAULTS, ...saved, zone };
}

function setPayoutReminder(guildId, patch) {
  const config = configs.get(guildId) || {};
  config.payoutReminder = { ...getPayoutReminder(guildId), ...patch };
  configs.set(guildId, config);
  saveToDisk();
  return config.payoutReminder;
}

// Guild IDs that have the payout reminder switched on.
function guildsWithPayoutReminder() {
  return [...configs.entries()].filter(([, c]) => c.payoutReminder?.enabled).map(([id]) => id);
}

// --- first-time setup ---------------------------------------------------------

function isSetupDone(guildId) {
  return Boolean(configs.get(guildId)?.setupDone);
}

function setSetupDone(guildId, done = true) {
  const config = configs.get(guildId) || {};
  config.setupDone = done;
  configs.set(guildId, config);
  saveToDisk();
}

module.exports = {
  getPartyCreateDefaults,
  setPartyCreateDefaults,
  setLootChannel,
  clearLootChannel,
  getLootChannel,
  getLootChannelFor,
  setHolderLootChannel,
  clearHolderLootChannel,
  getHolderLootChannels,
  getTimezone,
  hasCustomTimezone,
  setTimezone,
  getDefaultReminders,
  hasCustomReminders,
  setDefaultReminders,
  clearDefaultReminders,
  getPayoutReminder,
  setPayoutReminder,
  guildsWithPayoutReminder,
  isSetupDone,
  setSetupDone,
  setDefaultPartyComp,
  clearDefaultPartyComp,
  getDefaultPartyComp,
  setLocale,
  getLocale,
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
};
