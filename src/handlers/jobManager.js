// Per-server "jobs": the role buttons on a standard party (Paladin, Healer,
// ...) and the classes you can pick under each role (Guardian, Saint, ...).
//
// Out of the box every server uses FACTORY_ROLES below. The first time an
// admin changes anything with /job, that server gets its own copy (saved in
// data/jobs.json) which can then be edited freely without touching code.
// `/job reset` throws the copy away and goes back to the factory list.
//
// A role looks like:
//   { key: "healer", name: "Healer", emoji: "💉", code: "Healer", classes: [...] }
//   key   - internal id (letters/digits only; also used inside button ids)
//   name  - shown in menus and messages
//   emoji - shown on the button
//   code  - short text on the button and in the roster ("SM", "FLX", ...)

const { createStore } = require("./shared/jsonStore");

const FACTORY_ROLES = [
  { key: "tank", name: "Paladin", emoji: "🛡️", code: "Tank", classes: ["Guardian", "Destroyer", "Crusader"] },
  { key: "healer", name: "Healer", emoji: "💉", code: "Healer", classes: ["Saint", "Physician", "Inquisitor"] },
  { key: "swordmaster", name: "Swordmaster", emoji: "⚔️", code: "SM", classes: ["Moonlord", "Gladiator", "Dark Avenger"] },
  { key: "mercenary", name: "Mercenary", emoji: "🔨", code: "MC", classes: ["Destroyer", "Barbarian"] },
  { key: "sorceress", name: "Sorceress", emoji: "🔥", code: "SC", classes: ["Elestra", "Saleana", "Majesty", "Smasher"] },
  { key: "acrobat", name: "Acrobat", emoji: "🏹", code: "SB", classes: ["Tempest", "Wind Walker", "Saleana"] },
  {
    key: "flexible",
    name: "Flexible",
    emoji: "🎯",
    code: "FLX",
    classes: [
      "Moonlord", "Gladiator", "Destroyer", "Barbarian", "Dark Avenger", "Guardian", "Crusader", "Saint",
      "Inquisitor", "Elestra", "Saleana", "Majesty", "Smasher", "Wind Walker", "Tempest", "Artillery",
      "Sniper", "Adept", "Physician", "Shooting Star", "Gear Master", "Spirit Dancer", "Blade Dancer",
      "Dark Summoner", "Soul Eater", "Raven", "Ripper", "Abyss Walker", "Light Fury", "Silver Hunter",
    ],
  },
];

// Slots per role when a server hasn't set its own default composition.
const FACTORY_DEFAULT_ROLE_CAPS = {
  tank: 1,
  healer: 1,
  swordmaster: 1,
  mercenary: 1,
  sorceress: 1,
  acrobat: 1,
  flexible: 2,
};

// Public / voice-lobby parties use one plain slot type that isn't editable.
const MEMBER_ROLE = { key: "member", name: "Member", emoji: "🙋", labelEmoji: "👥", code: "Join" };

// Limits (Discord select menus hold 25 options each and a message holds 5
// rows, so these keep every menu/button layout valid).
const MAX_ROLES = 12;
const MAX_CLASSES_PER_ROLE = 100;
const MAX_NAME_LENGTH = 40;
const MAX_ROLE_NAME_LENGTH = 20;
const MAX_CODE_LENGTH = 8;
// A party shows its role buttons 3 per row and Discord allows 5 rows, two of
// which are the action buttons -> at most 9 different roles in one party.
const MAX_ROLES_PER_PARTY = 9;

const store = createStore("jobs.json");
const customJobs = new Map(Object.entries(store.load() ?? {})); // guildId -> { roles: [...] }

function persist() {
  store.save(() => Object.fromEntries(customJobs));
}

const clone = (value) => JSON.parse(JSON.stringify(value));
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function isCustomized(guildId) {
  return customJobs.has(guildId);
}

function getRoles(guildId) {
  return customJobs.get(guildId)?.roles ?? FACTORY_ROLES;
}

function getRole(guildId, roleKey) {
  return getRoles(guildId).find((r) => r.key === roleKey) ?? null;
}

// Finds a role from what a person typed: its key or its name (any case).
function findRole(guildId, input) {
  if (!input) return null;
  const wanted = String(input).trim().toLowerCase();
  return getRoles(guildId).find((r) => r.key === wanted || r.name.toLowerCase() === wanted) ?? null;
}

// "🛡️ Paladin" — used in messages and menus.
function getRoleLabel(guildId, roleKey) {
  if (roleKey === MEMBER_ROLE.key) return `${MEMBER_ROLE.labelEmoji} ${MEMBER_ROLE.name}`;
  const role = getRole(guildId, roleKey);
  return role ? `${role.emoji} ${role.name}` : `🔹 ${roleKey}`;
}

function getRoleCode(guildId, roleKey) {
  if (roleKey === MEMBER_ROLE.key) return MEMBER_ROLE.code;
  return getRole(guildId, roleKey)?.code ?? roleKey.slice(0, 3).toUpperCase();
}

function getRoleEmoji(guildId, roleKey) {
  if (roleKey === MEMBER_ROLE.key) return MEMBER_ROLE.emoji;
  return getRole(guildId, roleKey)?.emoji ?? "🔹";
}

// An empty list means "no class picker — clicking the button joins at once".
function getSubclasses(guildId, roleKey) {
  return getRole(guildId, roleKey)?.classes ?? [];
}

function hasSubclasses(guildId, roleKey) {
  return getSubclasses(guildId, roleKey).length > 0;
}

// Every distinct class across all roles (used by /character). Union rather
// than "the flexible list", so a class still counts if it was removed from
// Flexible but lives in another role.
function getAllClassNames(guildId) {
  const seen = new Set();
  const result = [];
  for (const role of getRoles(guildId)) {
    for (const name of role.classes) {
      const lower = name.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        result.push(name);
      }
    }
  }
  return result;
}

// Autocomplete shows 25 names at most, so classes added with /job come first
// (newest on top); otherwise they'd be cut off the end of a long list.
function newestFirst(names) {
  const builtIn = new Set(FACTORY_ROLES.flatMap((r) => r.classes.map((c) => c.toLowerCase())));
  const added = names.filter((n) => !builtIn.has(n.toLowerCase())).reverse();
  return [...added, ...names.filter((n) => builtIn.has(n.toLowerCase()))];
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

// Unicode emoji (with optional variation selector / skin tone / ZWJ joins)
// or a custom server emoji like <:name:123456789012345678>.
const UNICODE_EMOJI = /^[\p{Extended_Pictographic}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}]+$/u;
const CUSTOM_EMOJI = /^<a?:\w{2,32}:\d{17,20}>$/;

function isValidEmoji(value) {
  return UNICODE_EMOJI.test(value) || CUSTOM_EMOJI.test(value);
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
}

// Splits "A, B; C" into cleaned unique names (max length applied).
function parseNameList(text) {
  if (!text) return [];
  const seen = new Set();
  const out = [];
  for (const raw of text.split(/[,;\n]/)) {
    const name = raw.trim().slice(0, MAX_NAME_LENGTH);
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      out.push(name);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Editing — the first edit copies the factory list for that server.
// ---------------------------------------------------------------------------

function editableRoles(guildId) {
  if (!customJobs.has(guildId)) customJobs.set(guildId, { roles: clone(FACTORY_ROLES) });
  return customJobs.get(guildId).roles;
}

// Returns "added" | "duplicate" | "limit" | "no-role"
function addClass(guildId, roleKey, className) {
  if (!getRole(guildId, roleKey)) return "no-role";
  const roles = editableRoles(guildId);
  const role = roles.find((r) => r.key === roleKey);
  const name = className.trim().slice(0, MAX_NAME_LENGTH);
  if (role.classes.some((c) => same(c, name))) return "duplicate";
  if (role.classes.length >= MAX_CLASSES_PER_ROLE) return "limit";
  role.classes.push(name);
  persist();
  return "added";
}

// Returns the removed class name, or null if it wasn't there.
function removeClass(guildId, roleKey, className) {
  if (!getRole(guildId, roleKey)) return null;
  const roles = editableRoles(guildId);
  const role = roles.find((r) => r.key === roleKey);
  const idx = role.classes.findIndex((c) => same(c, className.trim()));
  if (idx === -1) return null;
  const [removed] = role.classes.splice(idx, 1);
  persist();
  return removed;
}

// Returns { status: "created", role } or { status: "duplicate" | "limit" | "bad-name" | "bad-emoji" }
function addRole(guildId, { name, emoji, code, classes = [] }) {
  const cleanName = name.trim().slice(0, MAX_ROLE_NAME_LENGTH);
  const baseKey = slugify(cleanName);
  if (!baseKey) return { status: "bad-name" };
  if (emoji && !isValidEmoji(emoji)) return { status: "bad-emoji" };

  const existing = getRoles(guildId);
  if (existing.length >= MAX_ROLES) return { status: "limit" };
  if (existing.some((r) => r.key === baseKey || same(r.name, cleanName)) || baseKey === MEMBER_ROLE.key) {
    return { status: "duplicate" };
  }

  const role = {
    key: baseKey,
    name: cleanName,
    emoji: emoji || "🔹",
    code: (code?.trim() || cleanName).slice(0, MAX_CODE_LENGTH),
    classes: classes.slice(0, MAX_CLASSES_PER_ROLE),
  };
  editableRoles(guildId).push(role);
  persist();
  return { status: "created", role };
}

// Any of name / emoji / code may be omitted. Returns { status, role }.
function editRole(guildId, roleKey, { name, emoji, code }) {
  if (!getRole(guildId, roleKey)) return { status: "no-role" };
  if (emoji && !isValidEmoji(emoji)) return { status: "bad-emoji" };
  if (name && same(name.trim(), "member")) return { status: "duplicate" };

  const roles = editableRoles(guildId);
  const role = roles.find((r) => r.key === roleKey);
  if (name) {
    const cleanName = name.trim().slice(0, MAX_ROLE_NAME_LENGTH);
    if (!slugify(cleanName)) return { status: "bad-name" };
    if (roles.some((r) => r !== role && same(r.name, cleanName))) return { status: "duplicate" };
    role.name = cleanName;
  }
  if (emoji) role.emoji = emoji;
  if (code) role.code = code.trim().slice(0, MAX_CODE_LENGTH);
  persist();
  return { status: "updated", role };
}

// Returns { status: "removed", role } | "no-role" | "last"
function removeRole(guildId, roleKey) {
  if (!getRole(guildId, roleKey)) return { status: "no-role" };
  const roles = editableRoles(guildId);
  if (roles.length <= 1) return { status: "last" };
  const idx = roles.findIndex((r) => r.key === roleKey);
  const [role] = roles.splice(idx, 1);
  persist();
  return { status: "removed", role };
}

function resetJobs(guildId) {
  const had = customJobs.delete(guildId);
  if (had) persist();
  return had;
}

module.exports = {
  FACTORY_ROLES,
  FACTORY_DEFAULT_ROLE_CAPS,
  MAX_ROLES,
  MAX_ROLES_PER_PARTY,
  MAX_CLASSES_PER_ROLE,
  MAX_NAME_LENGTH,
  isCustomized,
  getRoles,
  getRole,
  findRole,
  getRoleLabel,
  getRoleCode,
  getRoleEmoji,
  getSubclasses,
  hasSubclasses,
  getAllClassNames,
  newestFirst,
  parseNameList,
  isValidEmoji,
  addClass,
  removeClass,
  addRole,
  editRole,
  removeRole,
  resetJobs,
};
