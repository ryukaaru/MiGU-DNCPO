This enchanted version of dragon-nest-party-bot
The original version of this bot on this repository : https://github.com/raneysha/dragon-nest-party-bot

# Dragon Nest Party Bot

A Discord bot for organizing Dragon Nest parties and raids. Post a listing
with role slots, let people join with one click, track loot after the run,
and configure defaults per server — all through slash commands and buttons,
no typing required to sign up.

## Features

### Party organizing
- `/party create standard` — post a role-based party listing with activity
  name, date and hour, note, Nest type, and how many of each role you need. Any role
  left blank uses this server's default composition (see `/config` below).
  *(This used to be plain `/party create`.)*
- `/party create public` — a public party: just a **name** (plus optional
  time, note and number of slots: 1–99, default 8). No roles or classes — one
  **Join** button, slots are numbered, and the creator is seated
  automatically.
- `/party create voice` — like public, but the roster is filled from the
  **voice channel you're currently in** (bots are skipped, you always get
  the first seat, and the name defaults to the voice channel's name). It is a
  snapshot taken when you run the command; anyone else can still press
  **Join** while slots remain. If more people are in the channel than
  slots, the extras are listed privately to you.
- **Start time & auto reminders** — all three `/party create` commands take
  `date` (`20/12`, `20/12/2026`, `tomorrow`/`besok`) and `hour` (`20:00`, `8pm`),
  read in the server's time zone (`/config timezone`, default WIB). The party
  shows the time as a Discord timestamp, so every member sees it in their own
  local time plus "in 2 hours". The leader gets a private panel to choose when
  the bot pings the party: any mix of **1 day, 12 hours, 2 hours, 30 minutes,
  5 minutes** before the start, **Custom…** (`45m`, `3h`, `1d 12h`) or **Turn
  off** (one single reminder is fine too). The default is 30m and 5m, changeable
  with `/config default-reminders`. Reminders ping the leader and joined members
  in the party's channel; the 🔔 **Reminders** button on the party changes them
  later, and ✏️ **Edit** changes date/hour. A `time` typed as free text still
  works, it just has no reminders. If the bot was offline, the next check
  (every 30 seconds) sends the closest missed reminder instead of losing it
- Click-to-join buttons for every role: **Paladin, Healer, Swordmaster,
  Mercenary, Sorceress, Acrobat, Flexible (DPS)**. Clicking a different
  role moves you there.
- Several roles open a class picker (a dropdown) after you click the role
  button, so you can specify exactly which class you're bringing (e.g.
  Paladin → Guardian/Destroyer/Crusader). The roster shows your class next
  to your name.
- **Ping** — tag every current party member with a custom message you type.
- **Leave** — drop your own slot.
- **Kick** — party leader (or a server admin) can remove another member.
- **Finish** — wraps up a completed run (see below).
- **Disband** — cancel the listing outright (leader or admin).
- Roles auto-disable once full; the embed turns green when the party is
  completely filled.
- `/party list` — see all active parties in the current channel.
- `/party recall` — repost a party's listing if it's gotten buried in chat
  (deletes the old message, keeps the same roster).

**🔄 Refresh** — the party message, the loot recap and the payout table each
have a Refresh button. It redraws the table from the saved data, for the rare
case where Discord shows an old version. Anyone can press it and it changes
nothing. If the bot can't edit the party message (e.g. missing "View Channel" /
"Read Message History" / "Send Messages" permission in that channel), the
person who picked a class is warned and the reason is written to the console.

### Finishing a run & loot tracking
Clicking **Finish** (leader or admin only) walks through:
1. Pick who's holding the loot
2. Fill in what dropped and the clear date
3. The bot creates a thread named `[Party name] [Date] [Loot holder]`,
   adds every party member to it, and posts a loot recap embed —
   broken down by role, with each member's class shown
   (the recap and the payout split count only people who joined a role — a
   leader who just created the listing is added to the thread and keeps full
   control, but is not counted as a member unless they took a slot)
4. You're asked whether to also disband the original party listing, or
   keep it open for another run

Inside the loot thread, the recap embed has its own buttons:
- **SOLD** — mark an item sold and log the price. Prices keep their silver
  (1 gold = 100 silver) and can be typed as `1000,52`, `1000.52`, `1.000,52`,
  `1000g 52s` or `1000 gold 52 silver`; `500k`, `1.2m`, `750rb` and `2jt` still
  work. A price the bot can't read is flagged as approximate in the summary.
  Each member's share is rounded down to the silver
- **STAMP** — record a member's STAMP count
- **Stamp Price** — change the gold value of one STAMP (default 3);
  Total Gold Stamp and Payout are recalculated
- **Loot & Roster Edit** — after the recap was created: add loot (one per
  line), remove items, or **edit an item** (fix its name or sold price;
  clearing the price marks it as not sold again). Max 25 items. It also edits
  the roster: **Add member** (pick the person, then their role — or "no role")
  puts them on the roster, adds them to the thread and counts them in the
  payout split; **Remove member** takes people off the roster. A member added
  later is unpaid, so the "everyone is paid" notice can fire again. Max 25
  members.
- **PAYOUT** — posts a table in the thread with every member's STAMP, equal
  share and total (`total = share + gold value of their own STAMP`). Pressing
  it again, or changing anything on the recap, updates that same table. The
  table has a **Mark paid** button to tick members off (✅).
- **Ubah Pembawa Loot** — change who's holding the loot after the fact
- **Close Thread** — locks and archives the loot thread (after a
  confirmation that warns about unsold items / unpaid members), so you
  don't have to wait for an admin
- **Delete** *(server admins only)* — deletes the thread and its saved
  record, after a confirmation prompt

Stamp Price, Loot & Roster Edit and Close Thread can be used by the loot holder, the
party leader, or a server admin.

### Character registry
- `/character add` — register one of your characters (in-game name + class,
  picked from a dropdown of every class in the game)
- `/character list` — view your own characters, or someone else's by
  tagging them
- `/character search` — pick a class and see which players in this server
  have a character of that class (with their in-game names)
- `/character remove` — remove a character you registered

### First-time setup
When the bot joins a server, the server owner gets a DM pointing to `/setup`
(if their DMs are closed, one short line is posted in the system channel).
`/setup` is a private wizard only server admins can open: welcome → language →
time zone → default party → salary channel → jobs info → quick start → summary.
Every choice is saved immediately, so it can be left half-way or run again.

### Per-server configuration
`/config` (admin-only):

- `party-create` — one panel with every `/party create` default: public and voice
  slots (1–99), standard role composition, nest type, note and reminders
- `set-loot-channel` / `clear-loot-channel` — choose a specific channel
  (text or forum) where Finish creates its loot thread, instead of wherever
  the party happened to be posted. Add `user:<person>` to give one person their
  **own** salary channel: loot threads of parties where they are the loot
  holder go there (person → server default → the party's channel). Handy for
  servers with one salary channel per person
- `set-default-party` — opens a private panel listing this server's current
  roles (including ones added with `/job`): pick a role, then ➖ / ➕ its
  default slots. Changes save instantly. `clear-default-party` goes back to
  the built-in default (1 of each core role, 2 Flexible — 8 total)
- `timezone` — the zone used to read party dates and hours (`WIB`, `WITA`,
  `WIT`, `SGT`, `UTC` or a name like `Asia/Jakarta`)
- `default-reminders` — when new parties remind their members (`1d, 2h, 30m,
  5m`); leave empty to go back to 30m and 5m
- `payout-reminder` — in-game mail reminders (off by default). One character
  can only send a few mails per daily reset, so paying a big roster takes
  several days. With `enabled: true`, at every reset the bot pings the loot
  holder in each open loot thread with the next members to mail, e.g. 3 of 8
  today and "5 left, about 2 more resets". `time` is the reset time (default
  `00:00`), `timezone` its zone (default GMT+8 = `Asia/Singapore`) and `mails`
  the mails per character per reset (default 3). If a game server moves to
  another zone, just change `time`/`timezone`. Only recaps with a payout table
  and unpaid members are included (the holder's own line never is); recaps
  made before this feature, and closed threads, are skipped. Turning it on
  doesn't send anything right away — the first message comes at the next reset.
- `language` — English or Indonesian
- `view` — see the server's current settings

### Jobs (roles & classes)
`/job` lets you reorganize the role buttons and their classes without touching
code. Changes apply to that server only. It is **locked by default**: the bot
owner (`OWNER_ID`) can always use it, and admins of other servers can use it
only after the owner runs `/owner jobs-allow server_id:<id>`.
- `list` — every role button, its classes and default slots
- `add-class` — add a class to an existing role (e.g. Light Fury → Healer);
  `also_in` adds it to a second role, and it goes into Flexible too unless you
  set `also_flexible` to false
- `remove-class` — take a class out of a role
- `add-role` — create a new role button (name, emoji, button text, optional
  classes and default slots)
- `edit-role` — rename a role or change its emoji / button text
- `remove-role` — delete a role button
- `slots` — set how many slots a role gets in the default party
- `reset` — go back to the bot's built-in list

Owner-only `/owner` commands: `jobs-allow`, `jobs-deny` (`reset: true` also wipes
that server's custom jobs), `jobs-list`, `jobs-reset`.
`/owner status` shows the bot's health at a glance: uptime, Discord ping,
servers, active parties, saved loot, data size, last backup, and the
machine's load and memory.
`/owner backup-now` backs up `data/` immediately; `/owner backup-dm enabled:true`
also DMs you a copy of every backup (see Backups below).
`/owner announce message:<text>` sends an announcement (e.g. before maintenance
or a VPS move): you get a private preview with **Send / Cancel**, nothing goes
out until you press Send. It posts **one message per server**, in one channel
the bot can write in (the server's loot channel, else a channel with an active
party, else the system channel, else any text channel), with no @everyone/@here.
`scope` is all servers (default) or only servers with an active party;
`server_id` targets a single server. Afterwards you get a report of servers that
got it, were skipped (no usable channel) or failed. Write `\n` for a new line.

**Moving the bot to a new server:** stop the old bot first (two instances with
the same token answer every command twice), copy the whole `data/` folder and
`.env`, then start the new one. Reminders and auto-close don't run while the bot
is off; on restart it catches up with parties that haven't started yet.

Roles added with `add-role` have no slash option of their own, so use the
`extra` option of `/party create standard`, e.g. `extra: Archer:1, Healer:2`.
A party can show at most 9 different role buttons.

### Restoring parties
Parties are saved to disk and survive a restart. When a party is disbanded
(or finished and then disbanded) a backup is kept for 30 days (max 25 per
server). `/party restore` brings one back — roster included — in the channel
you run it in. Only the party's original leader or an admin can restore it.

## Backups

The bot always backs up the `data/` folder by itself: about a minute after
start and then every 24 hours (`BACKUP_EVERY_HOURS`) it copies all data files
into `data/backup/<date>_<time>/` and keeps the newest 14 (`BACKUP_KEEP`). The
time of the last backup is saved, so restarting the bot doesn't create a new
one each time.

Optionally the owner can switch on **DM copies** with `/owner backup-dm
enabled:true`: each backup is then also sent to your DMs as one compressed file
(`bot-backup-<time>.json.gz`), so a copy survives even if the computer dies.
It is off by default; if the data grows too big for a DM it is skipped and only
the folder copy is made.

**Restore:** stop the bot, copy the files from the backup folder you want back
into `data/`, start the bot. For a DM file, unpack it first:
`node scripts/restore-bundle.js bot-backup-<time>.json.gz restored-data`, then
copy what you need from `restored-data/` into `data/`.

## Data persistence

Everything that should survive a bot restart is saved to JSON files in a
`data/` folder, created automatically the first time it's needed:
- `data/characters.json` — registered characters
- `data/parties.json` — active party listings (start time and reminder progress included)
- `data/party-backups.json` — disbanded/finished parties (for `/party restore`)
- `data/jobs.json` — per-server role/class changes from `/job`
- `data/jobAccess.json` — servers the owner has unlocked `/job` for
- `data/loot.json` — loot recap records (items, roster, sold/STAMP status)
- `data/loot-archive.jsonl` — old loot records moved out of `loot.json`
- `data/botSettings.json` — bot-wide settings (DM backups on/off, last backup)
- `data/backup/` — automatic copies of the data folder (see Backups)
- `data/guildConfig.json` — per-server settings from `/config` and `/setup` (time zone, reminders, loot channels, ...)

Files that change often are written in batches, atomically and without
indentation, so they stay small and a crash can't leave a half-written file.
Old loot records are archived automatically (finished + paid after 7 days,
anything after 60 days). Change this with `LOOT_KEEP_DAYS_DONE` and
`LOOT_KEEP_DAYS_MAX` in `.env`. Archived loot threads stop responding to their
buttons.

## Setup

### 1. Create a Discord Application & Bot
1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. Go to the **Bot** tab, click **Reset Token** to get your bot token (save it — you won't see it again).
3. No *privileged* gateway intents are needed. The bot does use the standard (non-privileged) **Guild Voice States** intent for `/party create voice`; nothing to toggle in the portal for it.
4. Go to **OAuth2 → URL Generator**, check scopes `bot` and `applications.commands`, and under Bot Permissions check `Send Messages`, `Embed Links`, `Use Slash Commands`, `Create Public Threads`, `Send Messages in Threads`, and `Manage Threads` (needed for the loot thread Delete button and to lock threads on Close Thread). For `/party create voice` the bot also needs **View Channel** on the voice channels it should read. Copy the generated URL and open it to invite the bot to your server.

### 2. Configure the project
```
cp .env.example .env
```
Fill in `.env`:
- `DISCORD_TOKEN` — the bot token from step 1
- `CLIENT_ID` — your application's **Application ID** (General Information tab)
- `BACKUP_EVERY_HOURS` / `BACKUP_KEEP` — optional: how often the automatic backup runs (default 24) and how many copies are kept (default 14)
- `OWNER_ID` — your own Discord user ID (Developer Mode → right-click your name → Copy User ID). Needed for `/owner` and `/job`
- `GUILD_ID` — (optional but recommended while testing) your Discord server's ID, so commands register instantly instead of taking up to an hour. Right-click your server icon → Copy Server ID (needs Developer Mode on in Discord settings). Leave blank to register commands globally across every server the bot is in.

### 3. Install & run
```
npm install
npm run deploy   # registers all slash commands with Discord (re-run after updating — /party create changed shape)
npm start        # starts the bot
```
If it worked, you'll see `✅ Logged in as YourBot#1234` in the console.

## Usage

```
/party create standard activity: Molten Core Raid paladins: 2 healers: 2 flexible: 5 date: 20/12 hour: 20:00 note: Min item level 400
/party create public name: Farming santai slots: 8
/party create voice
```
Any role left out uses this server's default (or the bot's built-in default if none is set). This posts an embed with join buttons — anyone can click a role to sign up, or pick a specific class if that role has one.

When the run wraps up, the leader (or an admin) clicks **Finish** to log loot and spin up a recap thread automatically.

## Troubleshooting

**Tables don't update, buttons answer twice, or messages contradict each other:**
two copies of the bot are probably running with the same token (e.g. after a
freeze, or an old copy on a phone or another computer). On this computer the
bot now refuses to start next to another copy and names the process to stop
(`pgrep -af node` lists them, `kill <pid>` stops one). A copy on a *different*
device must be stopped there. `/owner status` and the console show the process
ID of the running copy; every party-table update also prints a line in the
console (`🔄 Party table updated ...`). If Discord stores a different table than the one sent, the console shows the first differing line and the bot re-sends it once.


- **Seeing duplicate slash commands?** This usually means commands got registered both globally and to a specific `GUILD_ID` server at different points. Clear the guild-specific ones and redeploy with `GUILD_ID` blank in `.env` for global-only commands.
- **"Missing Access" or permission errors on Finish/Kick/thread creation?** Double-check the bot's role has the right permissions in that specific channel — Discord channel-level overrides can restrict a bot even if it has the permission server-wide.

## Notes & next steps

- Want auto-expiring parties, DM notifications when a party fills, or more granular per-role permissions? Those are natural next additions.