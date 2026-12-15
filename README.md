# Dragon Nest Party Bot

A Discord bot for organizing Dragon Nest parties and raids. Post a listing
with role slots, let people join with one click, track loot after the run,
and configure defaults per server — all through slash commands and buttons,
no typing required to sign up.

## Features

### Party organizing
- `/party create standard` — post a role-based party listing with activity
  name, time, note, Nest type, and how many of each role you need. Any role
  left blank uses this server's default composition (see `/config` below).
  *(This used to be plain `/party create`.)*
- `/party create public` — a public party: just a **name** (plus optional
  time, note and number of slots, default 8). No roles or classes — one
  **Join** button, slots are numbered 1–8, and the creator is seated
  automatically.
- `/party create voice` — like public, but the roster is filled from the
  **voice channel you're currently in** (bots are skipped, you always get
  the first seat, and the name defaults to the voice channel's name). It is a
  snapshot taken when you run the command; anyone else can still press
  **Join** while slots remain. If more people are in the channel than
  slots, the extras are listed privately to you.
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

### Finishing a run & loot tracking
Clicking **Finish** (leader or admin only) walks through:
1. Pick who's holding the loot
2. Fill in what dropped and the clear date
3. The bot creates a thread named `[Party name] [Date] [Loot holder]`,
   adds every party member to it, and posts a loot recap embed —
   broken down by role, with each member's class shown
4. You're asked whether to also disband the original party listing, or
   keep it open for another run

Inside the loot thread, the recap embed has its own buttons:
- **SOLD** — mark an item sold and log the price
- **STAMP** — record a member's STAMP count
- **Stamp Price** — change the gold value of one STAMP (default 3);
  Total Gold Stamp and Payout are recalculated
- **Loot Edit** — after the recap was created: add loot (one per line),
  remove items, or **edit an item** (fix its name or sold price; clearing the
  price marks it as not sold again). Max 25 items.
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

Stamp Price, Loot Edit and Close Thread can be used by the loot holder, the
party leader, or a server admin.

### Character registry
- `/character add` — register one of your characters (in-game name + class,
  picked from a dropdown of every class in the game)
- `/character list` — view your own characters, or someone else's by
  tagging them
- `/character search` — pick a class and see which players in this server
  have a character of that class (with their in-game names)
- `/character remove` — remove a character you registered

### Per-server configuration
`/config` (admin-only):
- `set-loot-channel` / `clear-loot-channel` — choose a specific channel
  (text or forum) where Finish always creates its loot thread, instead of
  wherever the party happened to be posted
- `set-default-party` / `clear-default-party` — set this server's own
  default party composition. Leave any role blank when setting it and that
  role falls back to the bot's built-in default (1 of each core role,
  2 Flexible — 8 total)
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

Roles added with `add-role` have no slash option of their own, so use the
`extra` option of `/party create standard`, e.g. `extra: Archer:1, Healer:2`.
A party can show at most 9 different role buttons.

### Restoring parties
Parties are saved to disk and survive a restart. When a party is disbanded
(or finished and then disbanded) a backup is kept for 30 days (max 25 per
server). `/party restore` brings one back — roster included — in the channel
you run it in. Only the party's original leader or an admin can restore it.

## Data persistence

Everything that should survive a bot restart is saved to JSON files in a
`data/` folder, created automatically the first time it's needed:
- `data/characters.json` — registered characters
- `data/parties.json` — active party listings
- `data/party-backups.json` — disbanded/finished parties (for `/party restore`)
- `data/jobs.json` — per-server role/class changes from `/job`
- `data/jobAccess.json` — servers the owner has unlocked `/job` for
- `data/loot.json` — loot recap records (items, roster, sold/STAMP status)
- `data/loot-archive.jsonl` — old loot records moved out of `loot.json`
- `data/guildConfig.json` — per-server settings from `/config`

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
/party create standard activity: Molten Core Raid paladins: 2 healers: 2 flexible: 5 time: Tonight 8pm EST note: Min item level 400
/party create public name: Farming santai slots: 8
/party create voice
```
Any role left out uses this server's default (or the bot's built-in default if none is set). This posts an embed with join buttons — anyone can click a role to sign up, or pick a specific class if that role has one.

When the run wraps up, the leader (or an admin) clicks **Finish** to log loot and spin up a recap thread automatically.

## Troubleshooting

- **Seeing duplicate slash commands?** This usually means commands got registered both globally and to a specific `GUILD_ID` server at different points. Clear the guild-specific ones and redeploy with `GUILD_ID` blank in `.env` for global-only commands.
- **"Missing Access" or permission errors on Finish/Kick/thread creation?** Double-check the bot's role has the right permissions in that specific channel — Discord channel-level overrides can restrict a bot even if it has the permission server-wide.

## Notes & next steps

- Want auto-expiring parties, DM notifications when a party fills, or more granular per-role permissions? Those are natural next additions.