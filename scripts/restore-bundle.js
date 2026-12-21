#!/usr/bin/env node
// Unpacks a backup file the bot sent by DM (bot-backup-*.json.gz).
//
//   node scripts/restore-bundle.js bot-backup-2026-12-21_15-04-05.json.gz [folder]
//
// The files are written into <folder> (default: ./restored-data). Nothing in
// data/ is touched. To restore: STOP the bot, then copy the files you want
// from that folder into data/, and start the bot again.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const [input, outArg] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node scripts/restore-bundle.js <bot-backup-file.json.gz> [output-folder]");
  process.exit(1);
}

const out = path.resolve(outArg || "restored-data");
const bundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(input)).toString("utf8"));
fs.mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries(bundle.files)) {
  // Only plain file names — never let a bundle write outside the folder.
  if (name !== path.basename(name)) continue;
  fs.writeFileSync(path.join(out, name), text);
  console.log("wrote", path.join(out, name));
}
console.log(`\nBackup made at ${bundle.createdAt}. Stop the bot, copy what you need into data/, then start it again.`);
