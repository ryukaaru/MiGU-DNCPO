require("dotenv").config();
const { Client, GatewayIntentBits, Collection, MessageFlags, ActivityType } = require("discord.js");
const fs = require("fs");
const path = require("path");
const { handleButton, handleSelectMenu, handleModalSubmit } = require("./handlers/buttonHandler");
const { restoreCloseTimers } = require("./handlers/loot/lootClose");
const { pruneOldLoot } = require("./handlers/lootManager");
const { startReminderScheduler } = require("./handlers/reminderScheduler");
const { startBackupScheduler } = require("./handlers/backupManager");
const { startPayoutReminderScheduler } = require("./handlers/payoutReminderScheduler");
const { welcomeNewGuild } = require("./handlers/setupWizard");
const { t } = require("./i18n");
const { acquireInstanceLock } = require("./handlers/instanceLock");
const { DATA_DIR } = require("./handlers/shared/jsonStore");

// Refuse to run next to another copy of the bot on this computer (see instanceLock.js).
const lock = acquireInstanceLock(DATA_DIR);
if (!lock.ok) {
  console.error(
    `❌ Another copy of the bot is already running on this computer (process ${lock.pid}).\n` +
      `   Two copies answer every button twice and show outdated tables.\n` +
      `   Stop it first (kill ${lock.pid}), then start the bot again.`
  );
  process.exit(1);
}

// Status shown under the bot's name: "Playing Dragon Nest Classic Command ..."
const PRESENCE = {
  status: "online",
  activities: [{ name: "Dragon Nest Classic Command | use / for all list command", type: ActivityType.Playing }],
};

const client = new Client({
  // GuildVoiceStates lets /party create voice see who is in a voice channel.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  // Sent with every login to Discord, including automatic reconnects with a
  // fresh session — otherwise the status is lost whenever the connection is
  // rebuilt (e.g. after the phone/server was offline for a while).
  presence: PRESENCE,
});

// A dropped connection is normal on a phone or flaky network: log it and let
// discord.js reconnect instead of crashing the whole bot.
client.on("error", (err) => console.error("Discord client error:", err.message));
client.on("shardError", (err) => console.error("Discord connection error:", err.message));
process.on("unhandledRejection", (err) => console.error("Unhandled promise rejection:", err));

const applyPresence = () => {
  if (client.user) client.user.setPresence(PRESENCE);
};
// Set it again whenever the connection comes back, and every 15 minutes as a
// safety net in case Discord dropped it silently.
client.on("shardReady", applyPresence);
client.on("shardResume", applyPresence);
client.commands = new Collection();

const commandsPath = path.join(__dirname, "commands");
for (const file of fs.readdirSync(commandsPath).filter((f) => f.endsWith(".js"))) {
  const command = require(path.join(commandsPath, file));
  client.commands.set(command.data.name, command);
}

client.once("ready", () => {
  console.log(`✅ Logged in as ${client.user.tag} (process ${process.pid})`);
  applyPresence();
  setInterval(applyPresence, 15 * 60 * 1000).unref();
  // Re-arm any thread auto-close timers that were pending before a restart.
  restoreCloseTimers(client);
  // Party start reminders (sweeps the saved parties every 30 seconds).
  startReminderScheduler(client);
  // Automatic backup of data/ into data/backup/ (see handlers/backupManager.js).
  startBackupScheduler(client);
  // In-game mail reminders for unpaid loot members (opt-in per server).
  startPayoutReminderScheduler(client);

  // Keep data/loot.json small: archive old loot records now and every 6 hours.
  const prune = () => {
    const count = pruneOldLoot();
    if (count > 0) console.log(`🧹 Archived ${count} old loot record(s) to data/loot-archive.jsonl`);
  };
  prune();
  setInterval(prune, 6 * 60 * 60 * 1000).unref();
});

// A new server added the bot: point its owner to /setup.
client.on("guildCreate", (guild) => {
  welcomeNewGuild(guild).catch((err) => console.error("Welcome message failed:", err));
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction);
    } else if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (!command || !command.autocomplete) return;
      await command.autocomplete(interaction);
    } else if (interaction.isButton() && interaction.customId.startsWith("party:")) {
      await handleButton(interaction);
    } else if (
      (interaction.isStringSelectMenu() || interaction.isUserSelectMenu() || interaction.isChannelSelectMenu()) &&
      interaction.customId.startsWith("party:")
    ) {
      await handleSelectMenu(interaction);
    } else if (interaction.isModalSubmit() && interaction.customId.startsWith("party:")) {
      await handleModalSubmit(interaction);
    }
  } catch (err) {
    console.error(err);
    const payload = {
      content: t(interaction.guildId, "common.somethingWentWrong"),
      flags: MessageFlags.Ephemeral,
    };
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
