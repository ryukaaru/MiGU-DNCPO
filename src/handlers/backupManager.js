// Automatic backups of the data/ folder.
//
//  - ALWAYS ON: every BACKUP_EVERY_HOURS (default 24) the JSON files in data/
//    are copied into data/backup/<date>_<time>/. Only the newest BACKUP_KEEP
//    (default 14) copies are kept, older ones are deleted.
//  - OPTIONAL (owner switch, /owner backup-dm): also DM the owner a single
//    compressed file with the same data — a copy that survives the computer
//    itself dying. Off by default.
//  - /owner backup-now runs a backup immediately.
//
// The time of the last backup is saved (data/botSettings.json), so restarting
// the bot often doesn't trigger a new backup each time.
//
// Restoring: copy the files from a data/backup/<folder>/ back into data/ while
// the bot is stopped. For the DM file: node scripts/restore-bundle.js <file>.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { createStore, flushAll, DATA_DIR } = require("./shared/jsonStore");
const { getOwnerIds } = require("./botAccess");

const BACKUP_DIR = path.join(DATA_DIR, "backup");
const CHECK_EVERY_MS = 10 * 60_000;
// Discord's upload limit for DMs is a few MB; stay safely under it.
const MAX_DM_BYTES = 7 * 1024 * 1024;

const store = createStore("botSettings.json");
const settings = { backupDm: false, lastBackupAt: null, lastBackupName: null, lastBackupError: null, ...(store.load() ?? {}) };

function persist() {
  store.save(() => settings);
}

function envNumber(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const everyMs = () => envNumber("BACKUP_EVERY_HOURS", 24) * 3_600_000;
const keepCount = () => Math.max(1, Math.floor(envNumber("BACKUP_KEEP", 14)));

const getBackupSettings = () => ({ ...settings, keep: keepCount(), everyHours: everyMs() / 3_600_000 });
const isBackupDmOn = () => settings.backupDm;

function setBackupDm(on) {
  settings.backupDm = Boolean(on);
  persist();
}

// "2026-12-21_15-04-05" (UTC, sorts correctly as text)
function stamp(date = new Date()) {
  return date.toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
}

// Data files worth saving: everything directly inside data/ except the
// backup folder itself and half-written temp files.
function listDataFiles() {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs
    .readdirSync(DATA_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.endsWith(".tmp"))
    .map((e) => e.name);
}

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function pruneBackups() {
  const names = listBackups();
  const excess = names.slice(0, Math.max(0, names.length - keepCount()));
  for (const name of excess) {
    fs.rmSync(path.join(BACKUP_DIR, name), { recursive: true, force: true });
  }
  return excess.length;
}

// Copies data/ into a new folder under data/backup/. Returns { name, files, pruned }.
function backupToFolder() {
  flushAll(); // make sure the files on disk are current
  const files = listDataFiles();
  const name = stamp();
  const target = path.join(BACKUP_DIR, name);
  fs.mkdirSync(target, { recursive: true });
  for (const file of files) fs.copyFileSync(path.join(DATA_DIR, file), path.join(target, file));
  const pruned = pruneBackups();
  return { name, files: files.length, pruned };
}

// All data files in one gzip-compressed JSON file: { createdAt, files: { name: text } }.
function buildBundle() {
  const files = {};
  for (const file of listDataFiles()) files[file] = fs.readFileSync(path.join(DATA_DIR, file), "utf8");
  return zlib.gzipSync(Buffer.from(JSON.stringify({ createdAt: new Date().toISOString(), files })));
}

async function sendBundleToOwners(client, name) {
  const bundle = buildBundle();
  if (bundle.length > MAX_DM_BYTES) {
    return { sent: 0, skipped: `terlalu besar untuk DM (${(bundle.length / 1048576).toFixed(1)} MB)` };
  }
  let sent = 0;
  for (const id of await getOwnerIds(client)) {
    try {
      const user = await client.users.fetch(id);
      await user.send({
        content: `🗄️ Backup data bot — ${name}\nPulihkan dengan: \`node scripts/restore-bundle.js <file>\``,
        files: [{ attachment: bundle, name: `bot-backup-${name}.json.gz` }],
      });
      sent += 1;
    } catch (err) {
      console.error("Couldn't DM the backup to", id, "-", err.message);
    }
  }
  return { sent, skipped: sent === 0 ? "DM ke owner gagal (DM tertutup?)" : null };
}

// Runs one backup now. Never throws; returns a result object.
async function runBackup(client, { reason = "auto" } = {}) {
  try {
    const result = backupToFolder();
    settings.lastBackupAt = Date.now();
    settings.lastBackupName = result.name;
    settings.lastBackupError = null;
    let dm = null;
    if (settings.backupDm) dm = await sendBundleToOwners(client, result.name);
    persist();
    console.log(`🗄️ Backup (${reason}): ${result.files} file → data/backup/${result.name}` + (result.pruned ? `, ${result.pruned} old removed` : ""));
    return { ok: true, ...result, dm };
  } catch (err) {
    settings.lastBackupError = err.message;
    persist();
    console.error("Backup failed:", err.message);
    return { ok: false, error: err.message };
  }
}

function startBackupScheduler(client) {
  const check = () => {
    if (!settings.lastBackupAt || Date.now() - settings.lastBackupAt >= everyMs()) {
      runBackup(client, { reason: "scheduled" });
    }
  };
  // A moment after startup (so the first run sees fully loaded data), then every 10 minutes.
  const first = setTimeout(check, 60_000);
  if (first.unref) first.unref();
  const timer = setInterval(check, CHECK_EVERY_MS);
  if (timer.unref) timer.unref();
}

module.exports = {
  BACKUP_DIR,
  getBackupSettings,
  isBackupDmOn,
  setBackupDm,
  listBackups,
  runBackup,
  startBackupScheduler,
};
