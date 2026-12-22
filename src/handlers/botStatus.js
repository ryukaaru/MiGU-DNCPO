// Builds the text for /owner status: a quick health check of the bot and the
// machine it runs on.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DATA_DIR } = require("./shared/jsonStore");
const { getAllParties } = require("./partyManager");
const { getAllLoot } = require("./lootManager");
const { getBackupSettings, listBackups } = require("./backupManager");

const pkg = (() => {
  try {
    return require("../../package.json");
  } catch {
    return {};
  }
})();

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [d ? `${d}h` : null, h || d ? `${h}j` : null, `${m}m`].filter(Boolean).join(" ");
}

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    try {
      total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
    } catch {
      /* file vanished mid-scan; ignore */
    }
  }
  return total;
}

// Discord timestamp that shows "x minutes ago" in the viewer's own language.
const ago = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;

function buildStatus(client) {
  const now = Date.now();
  const parties = getAllParties();
  const loot = getAllLoot();
  const upcoming = parties.filter((p) => p.startAt && p.startAt > now);
  const pendingReminders = upcoming.filter((p) => (p.reminderMinutes ?? []).length > 0).length;
  const openPayouts = loot.filter((r) => r.payoutMessageId && r.roster?.some((m) => !m.paid)).length;
  const backup = getBackupSettings();
  const mem = process.memoryUsage();
  const load = os.loadavg()[0].toFixed(2);
  const ping = client.ws.ping;

  const lines = [
    `**🟢 Status bot** — ${client.user?.tag ?? "bot"}${pkg.version ? ` v${pkg.version}` : ""}`,
    "",
    `**Bot**`,
    `• Uptime: ${formatDuration(process.uptime() * 1000)} (process ${process.pid})`,
    `• Ping Discord: ${ping >= 0 ? `${ping} ms` : "belum tersedia"}`,
    `• Server: ${client.guilds.cache.size}`,
    `• Memori bot: ${mb(mem.rss)} (heap ${mb(mem.heapUsed)})`,
    `• Node ${process.version}`,
    "",
    `**Data**`,
    `• Party aktif: ${parties.length} (terjadwal: ${upcoming.length}, dengan pengingat: ${pendingReminders})`,
    `• Loot tersimpan: ${loot.length} (payout belum lunas: ${openPayouts})`,
    `• Ukuran folder data: ${mb(dirSize(DATA_DIR))}`,
    "",
    `**Backup**`,
    `• Terakhir: ${backup.lastBackupAt ? `${ago(backup.lastBackupAt)} (${backup.lastBackupName})` : "belum pernah"}`,
    `• Salinan tersimpan: ${listBackups().length} (maks ${backup.keep}), otomatis tiap ${backup.everyHours} jam`,
    `• Kirim ke DM owner: ${backup.backupDm ? "🔔 aktif" : "mati"}`,
    ...(backup.lastBackupError ? [`• ⚠️ Error terakhir: ${backup.lastBackupError}`] : []),
    "",
    `**Mesin**`,
    `• ${os.type()} ${os.release()} (${os.arch()})`,
    `• Beban CPU (1 mnt): ${load} dari ${os.cpus().length} core`,
    `• RAM bebas: ${mb(os.freemem())} / ${mb(os.totalmem())}`,
    `• Uptime mesin: ${formatDuration(os.uptime() * 1000)}`,
  ];
  return lines.join("\n");
}

module.exports = { buildStatus, formatDuration };
