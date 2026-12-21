// /owner — controls for the bot owner only (see handlers/botAccess.js).
//
//   /owner jobs-allow   server_id   let that server's admins use /job
//   /owner jobs-deny    server_id   lock /job there again (reset: also wipe their custom jobs)
//   /owner jobs-list                servers where /job is unlocked / customized
//   /owner jobs-reset   server_id   wipe a server's custom jobs (back to built-in list)
//   /owner announce     message     post an announcement (preview first, one channel per server)
//   /owner status                   health check: uptime, ping, servers, parties, backups, machine
//   /owner backup-now               back up data/ right now
//   /owner backup-dm    enabled     also DM the owner a copy of each backup (on/off)
//
// Anyone else who somehow runs it is turned away. Replies are always private.

const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const { isOwner, isJobAllowed, listAllowedGuilds, allowJobs, denyJobs } = require("../handlers/botAccess");
const { isCustomized, resetJobs, getRoles } = require("../handlers/jobManager");
const { startAnnounce } = require("../handlers/announce");
const { buildStatus } = require("../handlers/botStatus");
const { runBackup, setBackupDm, isBackupDmOn } = require("../handlers/backupManager");

const serverIdOption = (opt) =>
  opt.setName("server_id").setDescription("Server ID (start typing to pick from servers the bot is in)").setRequired(true).setAutocomplete(true);

function guildLabel(client, id) {
  const g = client.guilds.cache.get(id);
  return g ? `${g.name} (\`${id}\`)` : `\`${id}\` (bot is not in this server)`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("owner")
    .setDescription("Bot owner controls")
    // Hidden from regular members; the real check is isOwner() below.
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub.setName("jobs-allow").setDescription("Let a server's admins use /job").addStringOption(serverIdOption)
    )
    .addSubcommand((sub) =>
      sub
        .setName("jobs-deny")
        .setDescription("Lock /job again for a server")
        .addStringOption(serverIdOption)
        .addBooleanOption((opt) =>
          opt.setName("reset").setDescription("Also wipe that server's custom jobs (default: keep them)")
        )
    )
    .addSubcommand((sub) => sub.setName("jobs-list").setDescription("Servers with /job unlocked or custom jobs"))
    .addSubcommand((sub) =>
      sub.setName("jobs-reset").setDescription("Wipe a server's custom jobs").addStringOption(serverIdOption)
    )
    .addSubcommand((sub) => sub.setName("status").setDescription("Bot health: uptime, ping, servers, parties, backups"))
    .addSubcommand((sub) => sub.setName("backup-now").setDescription("Back up the data folder right now"))
    .addSubcommand((sub) =>
      sub
        .setName("backup-dm")
        .setDescription("Turn DM copies of each backup on or off (the local backup always runs)")
        .addBooleanOption((opt) => opt.setName("enabled").setDescription("Send a copy to the owner's DM").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("announce")
        .setDescription("Send an announcement to servers (you get a preview first)")
        .addStringOption((opt) =>
          opt
            .setName("message")
            .setDescription("The announcement text (write \\n for a new line)")
            .setRequired(true)
            .setMaxLength(1500)
        )
        .addStringOption((opt) =>
          opt
            .setName("scope")
            .setDescription("Who gets it (default: all servers)")
            .addChoices(
              { name: "All servers", value: "all" },
              { name: "Only servers with an active party", value: "active" }
            )
        )
        .addStringOption((opt) =>
          opt
            .setName("server_id")
            .setDescription("Send to just this one server instead")
            .setAutocomplete(true)
        )
    ),

  async autocomplete(interaction) {
    if (!(await isOwner(interaction.client, interaction.user.id))) return interaction.respond([]);
    const query = interaction.options.getFocused().toLowerCase();
    const choices = interaction.client.guilds.cache
      .filter((g) => g.name.toLowerCase().includes(query) || g.id.includes(query))
      .first(25)
      .map((g) => ({ name: `${g.name} (${g.id})`.slice(0, 100), value: g.id }));
    return interaction.respond(choices);
  },

  async execute(interaction) {
    const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (!(await isOwner(interaction.client, interaction.user.id))) {
      return reply("Perintah ini hanya untuk owner bot.");
    }

    const client = interaction.client;
    const sub = interaction.options.getSubcommand();

    if (sub === "announce") return startAnnounce(interaction);

    if (sub === "status") return reply(buildStatus(client));

    if (sub === "backup-dm") {
      const on = interaction.options.getBoolean("enabled");
      setBackupDm(on);
      return reply(
        on
          ? "🔔 Salinan backup sekarang juga dikirim ke DM owner. Backup ke folder `data/backup/` tetap selalu jalan."
          : "🔕 Kiriman ke DM dimatikan. Backup ke folder `data/backup/` tetap selalu jalan."
      );
    }

    if (sub === "backup-now") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await runBackup(client, { reason: "manual" });
      if (!result.ok) return interaction.editReply(`❌ Backup gagal: ${result.error}`);
      const dm = !isBackupDmOn()
        ? "DM: mati"
        : result.dm?.sent
          ? `DM: terkirim ke ${result.dm.sent} owner`
          : `DM: tidak terkirim (${result.dm?.skipped ?? "alasan tidak diketahui"})`;
      return interaction.editReply(`✅ Backup selesai: ${result.files} file → \`data/backup/${result.name}\`\n${dm}`);
    }

    if (sub === "jobs-list") {
      const ids = new Set([...listAllowedGuilds(), ...client.guilds.cache.filter((g) => isCustomized(g.id)).keys()]);
      if (ids.size === 0) return reply("Belum ada server yang diizinkan atau memakai job kustom.");
      const lines = [...ids].map((id) => {
        const flags = [
          isJobAllowed(id) ? "🔓 /job diizinkan" : "🔒 /job terkunci",
          isCustomized(id) ? `🛠️ job kustom (${getRoles(id).length} role)` : "bawaan",
        ];
        return `• ${guildLabel(client, id)} — ${flags.join(", ")}`;
      });
      return reply(lines.join("\n").slice(0, 1900));
    }

    const guildId = interaction.options.getString("server_id").trim();
    if (!/^\d{15,25}$/.test(guildId)) return reply("ID server tidak valid.");
    const label = guildLabel(client, guildId);

    if (sub === "jobs-allow") {
      return reply(allowJobs(guildId) ? `🔓 Admin ${label} sekarang bisa memakai /job.` : `${label} sudah diizinkan.`);
    }

    if (sub === "jobs-deny") {
      const wasAllowed = denyJobs(guildId);
      const wiped = interaction.options.getBoolean("reset") ? resetJobs(guildId) : false;
      return reply(
        `🔒 /job dikunci untuk ${label}${wasAllowed ? "" : " (sebelumnya memang belum diizinkan)"}.` +
          (wiped ? " Job kustom server itu dihapus." : isCustomized(guildId) ? " Job kustom yang sudah ada tetap berlaku." : "")
      );
    }

    if (sub === "jobs-reset") {
      return reply(resetJobs(guildId) ? `♻️ Job kustom ${label} dihapus, kembali ke daftar bawaan.` : `${label} memang belum punya job kustom.`);
    }
  },
};
