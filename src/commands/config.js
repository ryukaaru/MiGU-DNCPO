const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const {
  setLootChannel,
  clearLootChannel,
  getLootChannel,
  setHolderLootChannel,
  clearHolderLootChannel,
  getHolderLootChannels,
  getTimezone,
  setTimezone,
  getDefaultReminders,
  hasCustomReminders,
  setDefaultReminders,
  clearDefaultReminders,
  setDefaultPartyComp,
  clearDefaultPartyComp,
  getDefaultPartyComp,
  setLocale,
  getLocale,
  getPayoutReminder,
  setPayoutReminder,
} = require("../handlers/guildConfigManager");
const { FACTORY_DEFAULT_ROLE_CAPS } = require("../handlers/partyManager");
const { buildCompPanel } = require("../handlers/compPanel");
const { buildPartyCreatePanel } = require("../handlers/partyCreateConfig");
const {
  TIMEZONE_PRESETS,
  MAX_REMINDERS,
  resolveTimeZone,
  allTimeZones,
  parseReminderList,
  formatOffsets,
  parseTimeInput,
} = require("../handlers/shared/timeUtil");
const { lastResetBefore } = require("../handlers/payoutReminderScheduler");
const { t } = require("../i18n");

function formatComp(roleCaps) {
  return Object.entries(roleCaps)
    .filter(([, cap]) => cap > 0)
    .map(([roleKey, cap]) => `${roleKey}: ${cap}`)
    .join(", ");
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("config")
    .setDescription("Server settings for this bot")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("set-loot-channel")
        .setDescription("Set the channel where loot threads from /party finish are created")
        .addChannelOption((opt) =>
          opt.setName("channel").setDescription("The channel or forum to create loot threads in").setRequired(true)
        )
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("Only for this person's loot (their own salary channel). Leave empty for the server default")
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("clear-loot-channel")
        .setDescription("Reset loot threads to use the party's own channel")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("Remove only this person's own loot channel (leave empty for the server default)")
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("party-create")
        .setDescription("All defaults for /party create: slots, roles, nest type, note, reminders")
    )
    .addSubcommand((sub) =>
      sub
        .setName("set-default-party")
        .setDescription("Open the panel to set this server's default party composition")
    )
    .addSubcommand((sub) =>
      sub.setName("clear-default-party").setDescription("Reset to the bot's built-in default composition")
    )
    .addSubcommand((sub) =>
      sub.setName("view").setDescription("Show the current server settings")
    )
    .addSubcommand((sub) =>
      sub
        .setName("language")
        .setDescription("Set the language the bot replies in on this server")
        .addStringOption((opt) =>
          opt
            .setName("language")
            .setDescription("English or Indonesian")
            .setRequired(true)
            .addChoices(
              { name: "English", value: "en" },
              { name: "Indonesian (Bahasa Indonesia)", value: "id" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("timezone")
        .setDescription("Set the time zone used to read party dates and hours")
        .addStringOption((opt) =>
          opt
            .setName("zone")
            .setDescription("e.g. WIB, WITA, WIT, SGT, UTC or Asia/Jakarta")
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("default-reminders")
        .setDescription("Set when new parties remind their members before the start")
        .addStringOption((opt) =>
          opt.setName("times").setDescription("e.g. 1d, 2h, 30m, 5m — leave empty to go back to the built-in reminders")
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("payout-reminder")
        .setDescription("Remind loot holders to send the in-game mails for unpaid members (once per daily reset)")
        .addBooleanOption((opt) => opt.setName("enabled").setDescription("Turn the reminder on or off"))
        .addStringOption((opt) => opt.setName("time").setDescription("Daily mail reset time as HH:MM, e.g. 00:00 (default)"))
        .addStringOption((opt) =>
          opt.setName("timezone").setDescription("Zone of that reset time, e.g. GMT+8, SGT or Asia/Singapore (default)").setAutocomplete(true)
        )
        .addIntegerOption((opt) =>
          opt.setName("mails").setDescription("Mails one character can send per reset (default 3)").setMinValue(1).setMaxValue(20)
        )
    ),

  // Suggestions for /config timezone.
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().toLowerCase();
    const seen = new Set();
    const choices = [];
    const add = (name, value) => {
      if (seen.has(value) || choices.length >= 25) return;
      seen.add(value);
      choices.push({ name: name.slice(0, 100), value });
    };
    for (const p of TIMEZONE_PRESETS) {
      if (!query || p.label.toLowerCase().includes(query) || p.value.toLowerCase().includes(query)) add(p.label, p.value);
    }
    for (const zone of allTimeZones()) {
      if (!query || zone.toLowerCase().includes(query)) add(zone, zone);
    }
    return interaction.respond(choices);
  },

  async execute(interaction) {
    // Defense in depth — setDefaultMemberPermissions hides the command from
    // non-admins by default, but a server owner could change that, so we
    // check again here.
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content: t(interaction.guildId, "config.adminOnly"),
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "set-loot-channel") {
      const channel = interaction.options.getChannel("channel");
      const user = interaction.options.getUser("user");
      if (user) {
        setHolderLootChannel(interaction.guildId, user.id, channel.id);
        return interaction.reply({
          content: t(interaction.guildId, "config.setLootChannel.confirmHolder", { userId: user.id, channel }),
          flags: MessageFlags.Ephemeral,
        });
      }
      setLootChannel(interaction.guildId, channel.id);
      return interaction.reply({
        content: t(interaction.guildId, "config.setLootChannel.confirm", { channel }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "clear-loot-channel") {
      const user = interaction.options.getUser("user");
      if (user) {
        const had = clearHolderLootChannel(interaction.guildId, user.id);
        return interaction.reply({
          content: t(interaction.guildId, had ? "config.clearLootChannel.confirmHolder" : "config.clearLootChannel.holderNone", {
            userId: user.id,
          }),
          flags: MessageFlags.Ephemeral,
        });
      }
      clearLootChannel(interaction.guildId);
      return interaction.reply({
        content: t(interaction.guildId, "config.clearLootChannel.confirm"),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "party-create") {
      return interaction.reply({ ...buildPartyCreatePanel(interaction.guildId), flags: MessageFlags.Ephemeral });
    }

    if (sub === "set-default-party") {
      // An interactive panel built from this server's CURRENT roles, so roles
      // added or renamed with /job are included (see handlers/compPanel.js).
      return interaction.reply({
        ...buildCompPanel(interaction.guildId),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "clear-default-party") {
      clearDefaultPartyComp(interaction.guildId);
      return interaction.reply({
        content: t(interaction.guildId, "config.clearDefaultParty.confirm", {
          comp: formatComp(FACTORY_DEFAULT_ROLE_CAPS),
        }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "view") {
      const guildId = interaction.guildId;
      const lootChannelId = getLootChannel(guildId);
      const lootChannelText = lootChannelId ? `<#${lootChannelId}>` : t(guildId, "config.view.lootChannelUnset");

      const holders = Object.entries(getHolderLootChannels(guildId));
      const holdersText = holders.length
        ? holders.map(([userId, channelId]) => `\n• <@${userId}> → <#${channelId}>`).join("").slice(0, 900)
        : t(guildId, "config.view.holdersNone");

      const customComp = getDefaultPartyComp(guildId);
      const compText = customComp
        ? t(guildId, "config.view.compCustom", { comp: formatComp(customComp) })
        : t(guildId, "config.view.compBuiltIn", { comp: formatComp(FACTORY_DEFAULT_ROLE_CAPS) });

      const locale = getLocale(guildId);
      const languageText = t(guildId, locale === "id" ? "config.language.indonesian" : "config.language.english");

      return interaction.reply({
        content: t(guildId, "config.view.summary", {
          lootChannel: lootChannelText,
          holders: holdersText,
          comp: compText,
          timezone: getTimezone(guildId),
          reminders: formatOffsets(getDefaultReminders(guildId)),
          language: languageText,
        }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "timezone") {
      const input = interaction.options.getString("zone");
      const zone = resolveTimeZone(input);
      if (!zone) {
        return interaction.reply({
          content: t(interaction.guildId, "config.timezone.invalid", { input }),
          flags: MessageFlags.Ephemeral,
        });
      }
      setTimezone(interaction.guildId, zone);
      return interaction.reply({
        content: t(interaction.guildId, "config.timezone.confirm", { tz: zone }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "default-reminders") {
      const raw = interaction.options.getString("times");
      if (!raw || !raw.trim()) {
        clearDefaultReminders(interaction.guildId);
        return interaction.reply({
          content: t(interaction.guildId, "config.reminders.cleared", { list: formatOffsets(getDefaultReminders(interaction.guildId)) }),
          flags: MessageFlags.Ephemeral,
        });
      }
      const minutes = parseReminderList(raw);
      if (!minutes || minutes.length === 0) {
        return interaction.reply({
          content: t(interaction.guildId, "config.reminders.invalid", { max: String(MAX_REMINDERS) }),
          flags: MessageFlags.Ephemeral,
        });
      }
      setDefaultReminders(interaction.guildId, minutes);
      return interaction.reply({
        content: t(interaction.guildId, "config.reminders.set", { list: formatOffsets(minutes) }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "payout-reminder") {
      const guildId = interaction.guildId;
      const patch = {};
      const enabled = interaction.options.getBoolean("enabled");
      const timeRaw = interaction.options.getString("time");
      const zoneRaw = interaction.options.getString("timezone");
      const mails = interaction.options.getInteger("mails");
      const fail = (key, vars) => interaction.reply({ content: t(guildId, key, vars), flags: MessageFlags.Ephemeral });

      if (timeRaw) {
        const parsed = parseTimeInput(timeRaw);
        if (!parsed) return fail("config.payoutReminder.badTime", { raw: timeRaw });
        patch.hour = parsed.hour;
        patch.minute = parsed.minute;
      }
      if (zoneRaw) {
        const zone = resolveTimeZone(zoneRaw);
        if (!zone) return fail("config.timezone.invalid", { input: zoneRaw });
        patch.zone = zone;
      }
      if (mails != null) patch.mailsPerDay = mails;
      if (enabled != null) patch.enabled = enabled;
      // Changing when the reset happens (or switching on) restarts the count from the
      // current reset, so nothing fires right away.
      if (Object.keys(patch).length > 0) {
        const before = getPayoutReminder(guildId);
        const next = { ...before, ...patch };
        if (patch.enabled || patch.hour != null || patch.minute != null || patch.zone) {
          patch.lastReset = lastResetBefore(Date.now(), next);
        }
        setPayoutReminder(guildId, patch);
      }
      const cfg = getPayoutReminder(guildId);
      const pad = (n) => String(n).padStart(2, "0");
      return interaction.reply({
        content: t(guildId, cfg.enabled ? "config.payoutReminder.on" : "config.payoutReminder.off", {
          time: `${pad(cfg.hour)}:${pad(cfg.minute)}`,
          zone: cfg.zone,
          mails: String(cfg.mailsPerDay),
        }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "language") {
      const locale = interaction.options.getString("language");
      setLocale(interaction.guildId, locale);
      const languageText = t(
        interaction.guildId,
        locale === "id" ? "config.language.indonesian" : "config.language.english"
      );
      return interaction.reply({
        content: t(interaction.guildId, "config.language.confirm", { language: languageText }),
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
