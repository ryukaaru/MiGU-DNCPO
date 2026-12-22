// Strings for: party start time + reminders, per-holder loot channels,
// the default-party panel and the /setup wizard. Merged into the main tables
// by strings.js (keys here win if a key exists in both).

const en = {
  // ---- start time & reminders ----
  "party.create.badDate": "I couldn't read the date \"{raw}\". Try `20/12`, `20/12/2026` or `tomorrow`.",
  "party.create.badHour": "I couldn't read the hour \"{raw}\". Try `20:00` or `8pm`.",
  "party.create.needHour": "You gave a date but no hour — add `hour`, e.g. `20:00`.",
  "party.create.pastTime": "That moment has already passed in this server's time zone (`{tz}`). Check the date and hour.",
  "party.embed.reminders": "🔔 **Reminders:** {list}",
  "party.buttons.remind": "Reminders",
  "party.remind.message": "⏰ **{activity}** starts {relative} ({clock})!\n{mentions}",
  "party.remind.panel":
    "🔔 **Reminders — {activity}**\nStarts: {when}\nRead in time zone `{tz}` (change it with `/config timezone`).\nReminders now: **{list}**\n\nPick when I should ping the party, or add your own times.",
  "party.remind.placeholder": "Pick reminder times (none = no reminders)",
  "party.remind.preset.1440": "1 day before",
  "party.remind.preset.720": "12 hours before",
  "party.remind.preset.120": "2 hours before",
  "party.remind.preset.30": "30 minutes before",
  "party.remind.preset.5": "5 minutes before",
  "party.remind.custom": "Custom…",
  "party.remind.off": "Turn off",
  "party.remind.modalTitle": "Custom reminders",
  "party.remind.modalLabel": "Times before the start",
  "party.remind.modalPlaceholder": "e.g. 1d, 3h, 45m, 5m",
  "party.remind.invalid":
    "I couldn't read that. Use d, h and m separated by commas, e.g. `1d, 3h, 45m, 5m` (from 1 minute to 14 days, at most {max} times).",
  "party.remind.noStart": "This party has no start time yet. Use ✏️ Edit to set a date and hour first.",
  "party.remind.denied": "Only the party leader or a server admin can change reminders.",
  "party.remind.saved": "✅ Reminders updated: **{list}**",
  "party.edit.dateLabel": "Date (e.g. 20/12 or tomorrow)",
  "party.edit.datePlaceholder": "20/12/2026",
  "party.edit.hourLabel": "Hour (e.g. 20:00 or 8pm)",
  "party.edit.hourPlaceholder": "20:00",
  "party.edit.timeLabel": "Free-text time (only if no date/hour)",

  // ---- /config additions ----
  "config.timezone.confirm": "✅ This server's time zone is now **{tz}**. Party dates and hours are read in this zone.",
  "config.timezone.invalid": "I don't know the time zone \"{input}\". Try `WIB`, `WITA`, `WIT`, `SGT`, `UTC` or a name like `Asia/Jakarta`.",
  "config.reminders.set": "✅ New parties that have a start time will remind members: **{list}**.",
  "config.reminders.cleared": "✅ Back to the built-in reminders: **{list}**.",
  "config.reminders.invalid":
    "I couldn't read that. Use d, h and m separated by commas, e.g. `1d, 3h, 45m, 5m` (from 1 minute to 14 days, at most {max} times).",
  "config.setLootChannel.confirmHolder": "✅ Loot threads for <@{userId}> will be created in {channel}.",
  "config.clearLootChannel.confirmHolder": "✅ <@{userId}> no longer has their own loot channel.",
  "config.clearLootChannel.holderNone": "<@{userId}> didn't have their own loot channel.",
  "config.view.holdersNone": "_none_",
  "config.view.summary":
    "**Server settings:**\nLoot channel: {lootChannel}\nPer-person loot channels: {holders}\nDefault party: {comp}\nTime zone: `{timezone}`\nDefault reminders: {reminders}\nBot language: {language}",

  // ---- default party panel ----
  "cfg.comp.title": "⚙️ Default party composition",
  "cfg.comp.desc":
    "This is the roster a `/party create standard` party gets when you don't type any role slots. Pick a role, then use ➖ / ➕ to change its slots. Every change is saved right away.",
  "cfg.comp.line": "{emoji} **{name}** — {slots}",
  "cfg.comp.off": "off",
  "cfg.comp.total": "Total: **{total}** slots in **{roles}** roles",
  "cfg.comp.custom": "_Custom for this server_",
  "cfg.comp.builtIn": "_Using the built-in default_",
  "cfg.comp.pick": "Pick a role to change",
  "cfg.comp.reset": "Built-in default",
  "cfg.comp.lastRole": "At least one role must keep a slot.",
  "cfg.comp.tooManyRoles": "A party can show at most {max} different roles.",
  "cfg.comp.maxSlots": "A role can't have more than {max} slots.",
  "cfg.comp.maxTotal": "A party can't have more than {max} slots in total.",
  "cfg.comp.roleGone": "That role no longer exists on this server.",

  // ---- /setup wizard ----
  "setup.denied": "Only server admins can use the setup.",
  "setup.guildOnly": "Run /setup inside a server.",
  "setup.step": "Step {n} of {total}",
  "setup.back": "Back",
  "setup.next": "Next",
  "setup.finish": "Finish",
  "setup.welcome.title": "👋 Welcome to the Dragon Nest party bot!",
  "setup.welcome.desc":
    "Thanks for adding me! This quick setup takes about a minute and gets your server ready. Only server admins can see it.\n\n**What I do**\n• Party listings with role and class sign-ups\n• Automatic reminders before a party starts\n• Loot threads with sold items, STAMP and payout\n\nPress **Next** to begin. You can run `/setup` again any time.",
  "setup.lang.title": "🌐 Language",
  "setup.lang.desc": "Which language should I use on this server?\n\nCurrent: **{language}**",
  "setup.lang.placeholder": "Choose a language",
  "setup.tz.title": "🕒 Time zone",
  "setup.tz.desc":
    "Party dates and hours you type are read in this time zone, so reminders arrive on time. Members always see the party time in their own local time.\n\nCurrent: **{tz}**\nAnother zone? Use `/config timezone` (e.g. `WIB` or `Asia/Jakarta`).",
  "setup.tz.placeholder": "Choose your time zone",
  "setup.party.title": "⚔️ Default party",
  "setup.party.hint":
    "Pick a role, then ➖ / ➕ its slots. Skip this if the built-in default is fine — change it later with `/config set-default-party`.",
  "setup.salary.title": "💰 Salary / loot channel",
  "setup.salary.desc":
    "When a party is finished I create a loot thread (items, STAMP, payout) in the channel or forum you choose.\n\nCurrent: {channel}\n\nDoes each person have their own salary channel? Link them later with `/config set-loot-channel channel:<channel> user:<person>`. Leave this empty to use the party's own channel.",
  "setup.salary.placeholder": "Pick a text channel or forum",
  "setup.salary.clear": "Use the party's channel",
  "setup.salary.none": "_not set (uses the party's own channel)_",
  "setup.job.title": "🧩 Jobs & classes",
  "setup.job.desc":
    "The built-in roles and classes work out of the box. Changing them (new classes or role buttons) with `/job` is **locked by default** to keep servers tidy.\n\nStatus here: {status}\n\nWant it unlocked? Ask the bot owner — they can enable it for your server.",
  "setup.job.unlocked": "🔓 unlocked — admins can use `/job`",
  "setup.job.locked": "🔒 locked",
  "setup.howto.title": "📖 Quick start",
  "setup.howto.desc":
    "**Create a party**\n`/party create standard activity:Raid date:20/12 hour:20:00`\nMembers tap a role button to join, and I remind everyone before the start.\n\n**Finish a run**\nThe leader taps ✅ Finish and a loot thread appears. Mark items sold, set STAMP, then press PAYOUT.\n\n**Handy commands**\n`/party list` · `/party recall` · `/party restore` · `/config view`",
  "setup.summary.title": "✅ All set!",
  "setup.summary.desc":
    "**Language:** {language}\n**Time zone:** {tz}\n**Default party:** {comp}\n**Salary channel:** {channel}\n**Default reminders:** {reminders}\n**Job customization:** {jobs}\n\nChange anything later with `/config`, or run `/setup` again.",
  "setup.done": "✅ Setup finished. Have fun raiding!",
  // ---- loot & roster edit ----
  "loot.roster.addButton": "Add member",
  "loot.roster.removeButton": "Remove member",
  "loot.roster.full": "The roster can hold at most {max} members.",
  "loot.roster.empty": "The roster is empty.",
  "loot.roster.userPrompt": "Who should be added to the roster?",
  "loot.roster.userPlaceholder": "Pick a member",
  "loot.roster.isBot": "A bot can't be added to the roster.",
  "loot.roster.already": "<@{userId}> is already on the roster.",
  "loot.roster.rolePrompt": "Which role did <@{userId}> play?",
  "loot.roster.rolePlaceholder": "Pick a role",
  "loot.roster.noRole": "No role (just a number)",
  "loot.roster.roleGone": "That role no longer exists. Try again.",
  "loot.roster.added": "✅ Added <@{userId}> to the roster as **{code}**. They can now be marked paid and get a share.",
  "loot.roster.removePrompt": "Who should be removed from the roster? You can pick several.",
  "loot.roster.removePlaceholder": "Pick members to remove",
  "loot.roster.paidTag": "Already marked paid",
  "loot.roster.removed": "🚪 Removed from the roster: {names}",
  // ---- payout (mail) reminders ----
  "config.payoutReminder.badTime": "I couldn't read the time \"{raw}\". Use `HH:MM`, e.g. `00:00` or `05:00`.",
  "config.payoutReminder.on": "✅ Payout reminder is **on**. At every daily mail reset (**{time}**, `{zone}`) the loot holder is pinged in each open loot thread with up to **{mails}** unpaid members to mail. The first message comes at the next reset.",
  "config.payoutReminder.off": "🔕 Payout reminder is **off**. (Reset time **{time}** `{zone}`, **{mails}** mails per reset — change with `/config payout-reminder`.)",
  "payoutReminder.messageMore": "📬 <@{holder}> mail reset! Today you can send **{count}** payout mail(s):\n{list}\n\nStill unpaid after this: **{left}** (about {resets} more reset(s)). Mark them with the **Mark paid** button on the payout table.",
  "payoutReminder.messageLast": "📬 <@{holder}> mail reset! Today you can send the last **{count}** payout mail(s):\n{list}\n\nMark them with the **Mark paid** button on the payout table when done.",
  // ---- refresh buttons & pick-class safety ----
  "common.refreshButton": "Refresh",
  "party.pickclass.failed": "Couldn't join: that role is no longer part of this party. Press **Refresh** on the party message and try again.",
  "party.pickclass.tableStale": "⚠️ Your spot is saved, but I couldn't update the party table (check that I can view and edit messages in this channel). Press 🔄 **Refresh** on the party message.",
};

const id = {
  // ---- start time & reminders ----
  "party.create.badDate": "Tanggal \"{raw}\" tidak terbaca. Coba `20/12`, `20/12/2026` atau `besok`.",
  "party.create.badHour": "Jam \"{raw}\" tidak terbaca. Coba `20:00` atau `8pm`.",
  "party.create.needHour": "Kamu mengisi tanggal tapi belum jam — tambahkan `hour`, misal `20:00`.",
  "party.create.pastTime": "Waktu itu sudah lewat di zona waktu server ini (`{tz}`). Cek lagi tanggal dan jamnya.",
  "party.embed.reminders": "🔔 **Pengingat:** {list}",
  "party.buttons.remind": "Pengingat",
  "party.remind.message": "⏰ **{activity}** dimulai {relative} ({clock})!\n{mentions}",
  "party.remind.panel":
    "🔔 **Pengingat — {activity}**\nMulai: {when}\nDibaca dalam zona waktu `{tz}` (ubah dengan `/config timezone`).\nPengingat sekarang: **{list}**\n\nPilih kapan bot harus mengingatkan party, atau tambahkan waktumu sendiri.",
  "party.remind.placeholder": "Pilih waktu pengingat (kosong = tanpa pengingat)",
  "party.remind.preset.1440": "1 hari sebelumnya",
  "party.remind.preset.720": "12 jam sebelumnya",
  "party.remind.preset.120": "2 jam sebelumnya",
  "party.remind.preset.30": "30 menit sebelumnya",
  "party.remind.preset.5": "5 menit sebelumnya",
  "party.remind.custom": "Atur sendiri…",
  "party.remind.off": "Matikan",
  "party.remind.modalTitle": "Pengingat kustom",
  "party.remind.modalLabel": "Waktu sebelum mulai",
  "party.remind.modalPlaceholder": "misal 1d, 3h, 45m, 5m (atau 1 hari, 3 jam)",
  "party.remind.invalid":
    "Tidak terbaca. Pakai d (hari), h/jam dan m/menit, dipisah koma, misal `1d, 3h, 45m, 5m` (1 menit sampai 14 hari, maksimal {max} waktu).",
  "party.remind.noStart": "Party ini belum punya waktu mulai. Pakai ✏️ Edit untuk mengisi tanggal dan jam dulu.",
  "party.remind.denied": "Hanya leader party atau admin server yang bisa mengubah pengingat.",
  "party.remind.saved": "✅ Pengingat diperbarui: **{list}**",
  "party.edit.dateLabel": "Tanggal (misal 20/12 atau besok)",
  "party.edit.datePlaceholder": "20/12/2026",
  "party.edit.hourLabel": "Jam (misal 20:00 atau 8pm)",
  "party.edit.hourPlaceholder": "20:00",
  "party.edit.timeLabel": "Waktu teks bebas (jika tanpa tanggal/jam)",

  // ---- /config additions ----
  "config.timezone.confirm": "✅ Zona waktu server ini sekarang **{tz}**. Tanggal dan jam party dibaca dalam zona ini.",
  "config.timezone.invalid": "Zona waktu \"{input}\" tidak dikenal. Coba `WIB`, `WITA`, `WIT`, `SGT`, `UTC` atau nama seperti `Asia/Jakarta`.",
  "config.reminders.set": "✅ Party baru yang punya waktu mulai akan mengingatkan member: **{list}**.",
  "config.reminders.cleared": "✅ Kembali ke pengingat bawaan: **{list}**.",
  "config.reminders.invalid":
    "Tidak terbaca. Pakai d (hari), h/jam dan m/menit, dipisah koma, misal `1d, 3h, 45m, 5m` (1 menit sampai 14 hari, maksimal {max} waktu).",
  "config.setLootChannel.confirmHolder": "✅ Thread loot untuk <@{userId}> akan dibuat di {channel}.",
  "config.clearLootChannel.confirmHolder": "✅ <@{userId}> tidak lagi punya channel loot sendiri.",
  "config.clearLootChannel.holderNone": "<@{userId}> memang belum punya channel loot sendiri.",
  "config.view.holdersNone": "_belum ada_",
  "config.view.summary":
    "**Pengaturan server:**\nChannel loot: {lootChannel}\nChannel loot per orang: {holders}\nParty default: {comp}\nZona waktu: `{timezone}`\nPengingat default: {reminders}\nBahasa bot: {language}",

  // ---- default party panel ----
  "cfg.comp.title": "⚙️ Komposisi party default",
  "cfg.comp.desc":
    "Ini susunan party yang didapat `/party create standard` kalau kamu tidak mengetik slot role. Pilih role, lalu pakai ➖ / ➕ untuk mengubah slotnya. Setiap perubahan langsung tersimpan.",
  "cfg.comp.line": "{emoji} **{name}** — {slots}",
  "cfg.comp.off": "mati",
  "cfg.comp.total": "Total: **{total}** slot di **{roles}** role",
  "cfg.comp.custom": "_Kustom untuk server ini_",
  "cfg.comp.builtIn": "_Memakai default bawaan_",
  "cfg.comp.pick": "Pilih role yang mau diubah",
  "cfg.comp.reset": "Default bawaan",
  "cfg.comp.lastRole": "Minimal satu role harus punya slot.",
  "cfg.comp.tooManyRoles": "Satu party maksimal menampilkan {max} role berbeda.",
  "cfg.comp.maxSlots": "Satu role maksimal {max} slot.",
  "cfg.comp.maxTotal": "Satu party maksimal {max} slot secara total.",
  "cfg.comp.roleGone": "Role itu sudah tidak ada di server ini.",

  // ---- /setup wizard ----
  "setup.denied": "Hanya admin server yang bisa memakai setup.",
  "setup.guildOnly": "Jalankan /setup di dalam server.",
  "setup.step": "Langkah {n} dari {total}",
  "setup.back": "Kembali",
  "setup.next": "Lanjut",
  "setup.finish": "Selesai",
  "setup.welcome.title": "👋 Selamat datang di bot party Dragon Nest!",
  "setup.welcome.desc":
    "Terima kasih sudah menambahkan saya! Setup singkat ini sekitar satu menit dan menyiapkan servermu. Hanya admin server yang bisa melihatnya.\n\n**Yang bisa saya lakukan**\n• Daftar party dengan pendaftaran role dan class\n• Pengingat otomatis sebelum party dimulai\n• Thread loot dengan item terjual, STAMP dan payout\n\nTekan **Lanjut** untuk mulai. Kamu bisa menjalankan `/setup` lagi kapan saja.",
  "setup.lang.title": "🌐 Bahasa",
  "setup.lang.desc": "Bahasa apa yang dipakai bot di server ini?\n\nSekarang: **{language}**",
  "setup.lang.placeholder": "Pilih bahasa",
  "setup.tz.title": "🕒 Zona waktu",
  "setup.tz.desc":
    "Tanggal dan jam party yang kamu ketik dibaca dalam zona waktu ini, supaya pengingat datang tepat waktu. Member selalu melihat waktu party dalam jam lokal mereka sendiri.\n\nSekarang: **{tz}**\nZona lain? Pakai `/config timezone` (misal `WIB` atau `Asia/Jakarta`).",
  "setup.tz.placeholder": "Pilih zona waktumu",
  "setup.party.title": "⚔️ Party default",
  "setup.party.hint":
    "Pilih role, lalu ➖ / ➕ slotnya. Lewati saja kalau default bawaan sudah cukup — bisa diubah nanti dengan `/config set-default-party`.",
  "setup.salary.title": "💰 Channel gaji / loot",
  "setup.salary.desc":
    "Saat party selesai, saya membuat thread loot (item, STAMP, payout) di channel atau forum yang kamu pilih.\n\nSekarang: {channel}\n\nSetiap orang punya channel gaji sendiri? Hubungkan nanti dengan `/config set-loot-channel channel:<channel> user:<orang>`. Kosongkan untuk memakai channel party itu sendiri.",
  "setup.salary.placeholder": "Pilih text channel atau forum",
  "setup.salary.clear": "Pakai channel party",
  "setup.salary.none": "_belum diset (pakai channel party itu sendiri)_",
  "setup.job.title": "🧩 Job & class",
  "setup.job.desc":
    "Role dan class bawaan langsung bisa dipakai. Mengubahnya (class baru atau tombol role baru) lewat `/job` **terkunci secara default** supaya server tetap rapi.\n\nStatus di sini: {status}\n\nIngin dibuka? Minta ke owner bot — mereka bisa mengaktifkannya untuk servermu.",
  "setup.job.unlocked": "🔓 terbuka — admin bisa memakai `/job`",
  "setup.job.locked": "🔒 terkunci",
  "setup.howto.title": "📖 Cara pakai singkat",
  "setup.howto.desc":
    "**Membuat party**\n`/party create standard activity:Raid date:20/12 hour:20:00`\nMember menekan tombol role untuk bergabung, dan saya mengingatkan semua sebelum mulai.\n\n**Menyelesaikan run**\nLeader menekan ✅ Finish lalu thread loot muncul. Tandai item terjual, atur STAMP, lalu tekan PAYOUT.\n\n**Command berguna**\n`/party list` · `/party recall` · `/party restore` · `/config view`",
  "setup.summary.title": "✅ Siap!",
  "setup.summary.desc":
    "**Bahasa:** {language}\n**Zona waktu:** {tz}\n**Party default:** {comp}\n**Channel gaji:** {channel}\n**Pengingat default:** {reminders}\n**Kustomisasi job:** {jobs}\n\nUbah apa pun nanti lewat `/config`, atau jalankan `/setup` lagi.",
  "setup.done": "✅ Setup selesai. Selamat raid!",
  // ---- loot & roster edit ----
  "loot.roster.addButton": "Tambah member",
  "loot.roster.removeButton": "Hapus member",
  "loot.roster.full": "Roster maksimal berisi {max} member.",
  "loot.roster.empty": "Roster masih kosong.",
  "loot.roster.userPrompt": "Siapa yang mau ditambahkan ke roster?",
  "loot.roster.userPlaceholder": "Pilih member",
  "loot.roster.isBot": "Bot tidak bisa ditambahkan ke roster.",
  "loot.roster.already": "<@{userId}> sudah ada di roster.",
  "loot.roster.rolePrompt": "<@{userId}> bermain sebagai role apa?",
  "loot.roster.rolePlaceholder": "Pilih role",
  "loot.roster.noRole": "Tanpa role (nomor saja)",
  "loot.roster.roleGone": "Role itu sudah tidak ada. Coba lagi.",
  "loot.roster.added": "✅ <@{userId}> ditambahkan ke roster sebagai **{code}**. Dia sekarang bisa ditandai lunas dan ikut dihitung dalam pembagian.",
  "loot.roster.removePrompt": "Siapa yang mau dihapus dari roster? Boleh pilih beberapa.",
  "loot.roster.removePlaceholder": "Pilih member yang dihapus",
  "loot.roster.paidTag": "Sudah ditandai lunas",
  "loot.roster.removed": "🚪 Dihapus dari roster: {names}",
  // ---- payout (mail) reminders ----
  "config.payoutReminder.badTime": "Jam \"{raw}\" tidak terbaca. Pakai format `HH:MM`, misalnya `00:00` atau `05:00`.",
  "config.payoutReminder.on": "✅ Pengingat payout **aktif**. Setiap reset mail harian (**{time}**, `{zone}`) loot holder di-ping di tiap thread loot yang masih terbuka, berisi maksimal **{mails}** member yang belum dibayar untuk dikirimi mail. Pesan pertama muncul di reset berikutnya.",
  "config.payoutReminder.off": "🔕 Pengingat payout **mati**. (Reset mail **{time}** `{zone}`, **{mails}** mail per reset — ubah lewat `/config payout-reminder`.)",
  "payoutReminder.messageMore": "📬 <@{holder}> mail sudah reset! Hari ini kamu bisa mengirim **{count}** mail payout:\n{list}\n\nMasih belum dibayar setelah ini: **{left}** (sekitar {resets} reset lagi). Tandai yang sudah dikirim dengan tombol **Tandai dibayar** di tabel payout.",
  "payoutReminder.messageLast": "📬 <@{holder}> mail sudah reset! Hari ini kamu bisa mengirim **{count}** mail payout terakhir:\n{list}\n\nTandai dengan tombol **Tandai dibayar** di tabel payout setelah dikirim.",
  // ---- refresh buttons & pick-class safety ----
  "common.refreshButton": "Segarkan",
  "party.pickclass.failed": "Gagal bergabung: role itu sudah tidak ada di party ini. Tekan **Segarkan** di pesan party lalu coba lagi.",
  "party.pickclass.tableStale": "⚠️ Slotmu sudah tersimpan, tapi tabel party tidak bisa diperbarui (pastikan bot bisa melihat dan mengedit pesan di channel ini). Tekan 🔄 **Segarkan** di pesan party.",
};

module.exports = { en, id };
