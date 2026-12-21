// Small helper for JSON files in data/ that change often.
//
//  - Writes are batched (debounced): many quick changes -> one disk write.
//  - Writes are atomic: data goes to a temp file first and is then renamed,
//    so a crash / kill (common on Termux) can't leave a half-written file.
//  - JSON is written compact (no indentation) — smaller file, faster write.
//  - Pending writes are flushed when the bot exits normally (Ctrl+C, kill).
//  - A file that can't be parsed is copied aside (*.corrupt-<time>) instead
//    of being silently overwritten.

const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.join(__dirname, "..", "..", "..", "data");
const SAVE_DELAY_MS = 300;

const allStores = new Set();
let exitHooked = false;

function hookExit() {
  if (exitHooked) return;
  exitHooked = true;
  const flushAll = () => {
    for (const store of allStores) store.flush();
  };
  process.on("exit", flushAll);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      flushAll();
      process.exit(0);
    });
  }
}

// createStore("parties.json") -> { load, save, flush, file }
//   load()           parsed JSON, or null if the file doesn't exist / is broken
//   save(serialize)  schedule a write; `serialize` returns the object to store
//   flush()          write right now if something is pending
function createStore(fileName) {
  const file = path.join(DATA_DIR, fileName);
  let pending = null; // serialize function waiting to be written
  let timer = null;

  function load() {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      if (err.code !== "ENOENT") {
        console.error(`Couldn't read ${fileName}, starting empty:`, err.message);
        try {
          fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`);
        } catch (copyErr) {
          // ignore
        }
      }
      return null;
    }
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return;
    const serialize = pending;
    pending = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(serialize()));
      fs.renameSync(tmp, file);
    } catch (err) {
      console.error(`Couldn't save ${fileName}:`, err.message);
    }
  }

  function save(serialize) {
    pending = serialize;
    if (!timer) {
      timer = setTimeout(flush, SAVE_DELAY_MS);
      if (timer.unref) timer.unref();
    }
  }

  const store = { load, save, flush, file };
  allStores.add(store);
  hookExit();
  return store;
}

// Writes every pending change to disk right now (used before taking a backup,
// so the copy matches what's in memory).
function flushAll() {
  for (const store of allStores) store.flush();
}

module.exports = { createStore, flushAll, DATA_DIR };
