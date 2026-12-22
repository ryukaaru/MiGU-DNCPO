// Stops a second copy of the bot from starting on the same computer.
//
// Two copies with the same token both receive every button press and both
// answer it, each with its own memory of the parties, so tables go stale and
// messages contradict each other. This happens easily after a freeze or when a
// terminal is closed but the old node process keeps running.
//
// On start the bot writes its process ID to data/.bot.lock. If that file names
// a process that is still alive, the new copy refuses to start and says which
// one to stop. A lock left behind by a crash (process gone) is ignored.
// This can only see copies on the same computer — a copy on another device
// (e.g. an old phone) has to be stopped there.

const fs = require("node:fs");
const path = require("node:path");

function defaultIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM"; // exists but belongs to someone else
  }
}

// Returns { ok: true } and takes the lock, or { ok: false, pid } when another live copy holds it.
function acquireInstanceLock(dataDir, { pid = process.pid, isAlive = defaultIsAlive } = {}) {
  const file = path.join(dataDir, ".bot.lock");
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    const other = Number(fs.readFileSync(file, "utf8").trim());
    if (Number.isInteger(other) && other > 0 && other !== pid && isAlive(other)) {
      return { ok: false, pid: other };
    }
  } catch (err) {
    // No lock file yet.
  }
  fs.writeFileSync(file, String(pid));
  const release = () => {
    try {
      if (Number(fs.readFileSync(file, "utf8").trim()) === pid) fs.unlinkSync(file);
    } catch (err) {
      // Already gone.
    }
  };
  process.once("exit", release);
  return { ok: true, release };
}

module.exports = { acquireInstanceLock };
