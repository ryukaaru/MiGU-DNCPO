// Bot-owner controls.
//
//  - Owner: whoever is listed in OWNER_ID (.env, several IDs may be separated
//    by commas). If OWNER_ID is empty, the owner of the Discord application
//    (the Developer Portal) is used instead.
//  - /job is LOCKED by default. The owner can always use it, on any server.
//    Server admins can use it only on servers the owner has unlocked with
//    /owner jobs-allow (saved in data/jobAccess.json).

const { createStore } = require("./shared/jsonStore");

const store = createStore("jobAccess.json");
const allowedGuilds = new Set(store.load()?.guilds ?? []);

function persist() {
  store.save(() => ({ guilds: [...allowedGuilds] }));
}

// --- who is the owner ------------------------------------------------------

const envOwners = new Set(
  (process.env.OWNER_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);
let appOwners = null; // Set of IDs fetched from Discord, cached after first use

async function loadAppOwners(client) {
  if (appOwners) return appOwners;
  appOwners = new Set();
  try {
    const app = await client.application.fetch();
    const owner = app.owner;
    if (owner?.members) {
      // Team-owned application: every team member counts as owner.
      for (const id of owner.members.keys()) appOwners.add(id);
      if (owner.ownerId) appOwners.add(owner.ownerId);
    } else if (owner?.id) {
      appOwners.add(owner.id);
    }
  } catch (err) {
    console.error("Couldn't look up the application owner:", err.message);
    appOwners = null; // try again next time
    return new Set();
  }
  return appOwners;
}

// Every owner's user ID (OWNER_ID, else the application owner / team).
async function getOwnerIds(client) {
  if (envOwners.size > 0) return [...envOwners];
  return [...(await loadAppOwners(client))];
}

async function isOwner(client, userId) {
  if (envOwners.size > 0) return envOwners.has(userId);
  return (await loadAppOwners(client)).has(userId);
}

// --- per-server /job permission -------------------------------------------

const isJobAllowed = (guildId) => allowedGuilds.has(guildId);
const listAllowedGuilds = () => [...allowedGuilds];

function allowJobs(guildId) {
  if (allowedGuilds.has(guildId)) return false;
  allowedGuilds.add(guildId);
  persist();
  return true;
}

function denyJobs(guildId) {
  const had = allowedGuilds.delete(guildId);
  if (had) persist();
  return had;
}

module.exports = { isOwner, getOwnerIds, isJobAllowed, listAllowedGuilds, allowJobs, denyJobs };
