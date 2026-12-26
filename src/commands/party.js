const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const {
  createParty,
  getAllParties,
  rekeyParty,
  joinRole,
  restoreParty,
  FACTORY_DEFAULT_ROLE_CAPS,
  PUBLIC_DEFAULT_SLOTS,
  PARTY_MAX_SLOTS,
} = require("../handlers/partyManager");
const { listBackups, getBackup, removeBackup } = require("../handlers/partyBackupManager");
const { getRole, getRoles, findRole, MAX_ROLES_PER_PARTY } = require("../handlers/jobManager");
const { buildPartyEmbed, buildPartyButtons } = require("../handlers/uiBuilders");
const { getDefaultPartyComp, getTimezone, getDefaultReminders, getPartyCreateDefaults } = require("../handlers/guildConfigManager");
const { resolveStart, displayTime, SCHEDULE_ERROR_KEYS } = require("../handlers/shared/timeUtil");
const { buildReminderPanel } = require("../handlers/party/partyReminders");
const { splitMessage } = require("../handlers/shared/discordLimits");
const { t } = require("../i18n");

// Reads the `date` and `hour` options (typed in this server's time zone) into
// a start timestamp. Returns { startAt } — null when neither was typed — or
// replies with what's wrong and returns null.
async function readSchedule(interaction) {
  const guildId = interaction.guildId;
  const tz = getTimezone(guildId);
  const dateRaw = interaction.options.getString("date");
  const hourRaw = interaction.options.getString("hour");
  const result = resolveStart({ dateRaw, hourRaw, tz });
  if (!result.ok) {
    await interaction.reply({
      content: t(guildId, SCHEDULE_ERROR_KEYS[result.error], {
        raw: result.error === "badDate" ? dateRaw : hourRaw,
        tz,
      }),
      flags: MessageFlags.Ephemeral,
    });
    return null;
  }
  return { startAt: result.startAt };
}

// Replies with a placeholder first (to get a message ID to key the party
// on), creates the party, optionally seats members, then swaps the
// placeholder for the real embed + buttons.
async function postParty(
  interaction,
  { activity, time, note, nestType = null, roleCaps, type, memberIds = [], startAt = null }
) {
  const reply = await interaction.reply({
    content: t(interaction.guildId, "party.create.creating"),
    fetchReply: true,
  });

  const party = createParty({
    messageId: reply.id,
    channelId: interaction.channelId,
    guildId: interaction.guildId,
    leaderId: interaction.user.id,
    activity,
    time,
    note,
    nestType,
    roleCaps,
    type,
    startAt,
    reminders: startAt ? getDefaultReminders(interaction.guildId) : [],
  });

  for (const userId of memberIds) {
    joinRole(party.messageId, userId, "member");
  }

  await interaction.editReply({
    content: null,
    embeds: [buildPartyEmbed(party, interaction.guildId)],
    components: buildPartyButtons(party, interaction.guildId),
  });

  // A party with a real start time: show the leader a private panel to pick
  // (or change) when the bot reminds the party. It also shows how their date
  // and hour were read, so a wrong time zone is noticed right away.
  if (startAt) {
    await interaction.followUp({
      ...buildReminderPanel(party, interaction.guildId),
      flags: MessageFlags.Ephemeral,
    });
  }
  return party;
}

// Dedicated slash options for the original roles -> their role keys.
const OPTION_TO_ROLE_KEY = {
  paladins: "tank",
  healers: "healer",
  swordmasters: "swordmaster",
  mercenaries: "mercenary",
  sorceresses: "sorceress",
  acrobats: "acrobat",
  flexible: "flexible",
};

// "5m" / "3h" / "2d" — used in the /party restore suggestions.
function shortAgo(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

// /party restore — brings a disbanded/finished party back with its roster.
async function restoreFromBackup(interaction) {
  const guildId = interaction.guildId;
  const backup = getBackup(interaction.options.getString("party"));
  if (!backup || backup.guildId !== guildId) {
    return interaction.reply({ content: t(guildId, "party.restore.notFound"), flags: MessageFlags.Ephemeral });
  }

  const isOriginalLeader = backup.party.leaderId === interaction.user.id;
  const isAdmin = interaction.member?.permissions?.has(PermissionFlagsBits.Administrator) ?? false;
  if (!isOriginalLeader && !isAdmin) {
    return interaction.reply({ content: t(guildId, "party.restore.denied"), flags: MessageFlags.Ephemeral });
  }

  const reply = await interaction.reply({ content: t(guildId, "party.restore.restoring"), fetchReply: true });
  const party = restoreParty(backup.party, {
    messageId: reply.id,
    channelId: interaction.channelId,
    guildId,
  });
  removeBackup(backup.backupId);

  await interaction.editReply({
    content: null,
    embeds: [buildPartyEmbed(party, guildId)],
    components: buildPartyButtons(party, guildId),
  });
}

// /party create standard — the original role-based party.
async function createStandard(interaction) {
  const activity = interaction.options.getString("activity").trim();
  const time = interaction.options.getString("time");
  const guildId = interaction.guildId;
  const defaults = getPartyCreateDefaults(guildId);
  const note = interaction.options.getString("note") ?? defaults.note;
  const nestType = interaction.options.getString("nest_type") ?? defaults.nestType;
  const reply = (key, vars) =>
    interaction.reply({ content: t(guildId, key, vars), flags: MessageFlags.Ephemeral });

  // If the admin typed ANY role option, treat this as a fully custom
  // composition for this one party — every role not explicitly typed
  // is treated as 0, not "use the server default." Otherwise (nothing
  // typed at all), fall back to this server's configured default, or
  // the bot's built-in default if the server hasn't set one.
  const typed = {};
  for (const [optionName, roleKey] of Object.entries(OPTION_TO_ROLE_KEY)) {
    const value = interaction.options.getInteger(optionName);
    if (value !== null) typed[roleKey] = value;
  }

  // `extra` covers roles that have no dedicated option, e.g. ones added with
  // /job add-role: "Archer:1, Healer:2".
  const extra = interaction.options.getString("extra");
  if (extra) {
    for (const rawPart of extra.split(/[,;\n]/)) {
      const part = rawPart.trim();
      if (!part) continue;
      const match = part.match(/^(.+?)\s*[:=]\s*(\d+)$/) ?? part.match(/^(.+?)\s+(\d+)$/);
      if (!match) return reply("party.create.badExtra", { part });
      const role = findRole(guildId, match[1]);
      if (!role) {
        const roles = getRoles(guildId).map((r) => r.name).join(", ");
        return reply("party.create.unknownRole", { name: match[1].trim(), roles });
      }
      typed[role.key] = Number(match[2]);
    }
  }

  // A role typed via its own option may have been removed from this server.
  for (const roleKey of Object.keys(typed)) {
    if (!getRole(guildId, roleKey)) {
      const roles = getRoles(guildId).map((r) => r.name).join(", ");
      return reply("party.create.unknownRole", { name: roleKey, roles });
    }
  }

  const roleCaps =
    Object.keys(typed).length > 0
      ? typed
      : Object.fromEntries(
          Object.entries(getDefaultPartyComp(guildId) ?? FACTORY_DEFAULT_ROLE_CAPS).filter(([roleKey]) =>
            getRole(guildId, roleKey)
          )
        );

  const activeRoles = Object.values(roleCaps).filter((c) => c > 0).length;
  if (activeRoles === 0) return reply("party.create.needsRole");
  if (activeRoles > MAX_ROLES_PER_PARTY) {
    return reply("party.create.tooManyRoles", { max: String(MAX_ROLES_PER_PARTY), count: String(activeRoles) });
  }

  const totalSlots = Object.values(roleCaps).reduce((sum, cap) => sum + cap, 0);
  if (totalSlots > PARTY_MAX_SLOTS) {
    return reply("party.create.tooManySlots", { max: String(PARTY_MAX_SLOTS), count: String(totalSlots) });
  }

  const schedule = await readSchedule(interaction);
  if (!schedule) return;

  await postParty(interaction, { activity, time, note, nestType, roleCaps, type: "standard", startAt: schedule.startAt });
}

// /party create public — name only, no roles/classes. One plain "Join"
// button; the creator is seated automatically.
async function createPublic(interaction) {
  const activity = interaction.options.getString("name").trim();
  const time = interaction.options.getString("time");
  const defaults = getPartyCreateDefaults(interaction.guildId);
  const note = interaction.options.getString("note") ?? defaults.note;
  const slots = interaction.options.getInteger("slots") ?? defaults.publicSlots ?? PUBLIC_DEFAULT_SLOTS;

  const schedule = await readSchedule(interaction);
  if (!schedule) return;

  await postParty(interaction, {
    activity,
    time,
    note,
    roleCaps: { member: slots },
    type: "public",
    memberIds: [interaction.user.id],
    startAt: schedule.startAt,
  });
}

// /party create voice — same as public, but the roster is filled from the
// voice channel the creator is currently in (a snapshot at creation time).
async function createVoice(interaction) {
  const voiceChannel = interaction.member?.voice?.channel;
  if (!voiceChannel) {
    return interaction.reply({
      content: t(interaction.guildId, "party.create.voiceNeeded"),
      flags: MessageFlags.Ephemeral,
    });
  }

  const activity = (interaction.options.getString("name") ?? voiceChannel.name).trim();
  const time = interaction.options.getString("time");
  const defaults = getPartyCreateDefaults(interaction.guildId);
  const note = interaction.options.getString("note") ?? defaults.note;
  const slots = interaction.options.getInteger("slots") ?? defaults.voiceSlots ?? PUBLIC_DEFAULT_SLOTS;

  // Humans only; the creator goes first so they always get a seat even if
  // the channel has more people than slots.
  const inVoice = voiceChannel.members.filter((m) => !m.user.bot).map((m) => m.id);
  const ordered = [interaction.user.id, ...inVoice.filter((id) => id !== interaction.user.id)];
  const memberIds = ordered.slice(0, slots);
  const skipped = ordered.slice(slots);

  const schedule = await readSchedule(interaction);
  if (!schedule) return;

  await postParty(interaction, {
    activity,
    time,
    note,
    roleCaps: { member: slots },
    type: "voice",
    memberIds,
    startAt: schedule.startAt,
  });

  if (skipped.length > 0) {
    const text = t(interaction.guildId, "party.create.voiceOverflow", {
      count: skipped.length,
      slots,
      mentions: skipped.map((id) => `<@${id}>`).join(" "),
    });
    for (const content of splitMessage(text)) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    }
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("party")
    .setDescription("Organize a party/raid")
    .addSubcommandGroup((group) =>
      group
        .setName("create")
        .setDescription("Create a new party listing")
        .addSubcommand((sub) =>
          sub
            .setName("standard")
            .setDescription("Role-based party (Paladin, Healer, SM, ...)")
            .addStringOption((opt) => opt.setName("activity").setDescription("What you're running").setRequired(true))
            .addStringOption((opt) =>
              opt.setName("date").setDescription("Date, e.g. 20/12, 20/12/2026 or tomorrow (turns on auto reminders)")
            )
            .addStringOption((opt) =>
              opt.setName("hour").setDescription("Hour in the server's time zone, e.g. 20:00 or 8pm")
            )
            .addStringOption((opt) =>
              opt.setName("time").setDescription("Free-text time instead of date + hour (no auto reminders)")
            )
            .addStringOption((opt) => opt.setName("note").setDescription("Any extra info, e.g. min item level"))
            .addStringOption((opt) =>
              opt.setName("nest_type").setDescription("Nest type, e.g. 'Elite' or 'Hard Mode'")
            )
            .addIntegerOption((opt) => opt.setName("paladins").setDescription("Paladin slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("healers").setDescription("Healer slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("swordmasters").setDescription("Swordmaster slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("mercenaries").setDescription("Mercenary slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("sorceresses").setDescription("Sorceress slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("acrobats").setDescription("Acrobat slots (defaults to server config)").setMinValue(0))
            .addIntegerOption((opt) => opt.setName("flexible").setDescription("Flexible slots (defaults to server config)").setMinValue(0))
            .addStringOption((opt) =>
              opt.setName("extra").setDescription("Other roles from /job list, e.g. 'Archer:1, Healer:2'")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("public")
            .setDescription("Public party — just a name, no classes or roles")
            .addStringOption((opt) => opt.setName("name").setDescription("Party name").setRequired(true).setMaxLength(100))
            .addStringOption((opt) =>
              opt.setName("date").setDescription("Date, e.g. 20/12, 20/12/2026 or tomorrow (turns on auto reminders)")
            )
            .addStringOption((opt) =>
              opt.setName("hour").setDescription("Hour in the server's time zone, e.g. 20:00 or 8pm")
            )
            .addStringOption((opt) =>
              opt.setName("time").setDescription("Free-text time instead of date + hour (no auto reminders)")
            )
            .addStringOption((opt) => opt.setName("note").setDescription("Any extra info"))
            .addIntegerOption((opt) =>
              opt
                .setName("slots")
                .setDescription(`Number of slots, 1-${PARTY_MAX_SLOTS} (default: see /config party-create)`)
                .setMinValue(1)
                .setMaxValue(PARTY_MAX_SLOTS)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("voice")
            .setDescription("Public party filled from the voice channel you're in")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Party name (defaults to the voice channel's name)").setMaxLength(100)
            )
            .addStringOption((opt) =>
              opt.setName("date").setDescription("Date, e.g. 20/12, 20/12/2026 or tomorrow (turns on auto reminders)")
            )
            .addStringOption((opt) =>
              opt.setName("hour").setDescription("Hour in the server's time zone, e.g. 20:00 or 8pm")
            )
            .addStringOption((opt) =>
              opt.setName("time").setDescription("Free-text time instead of date + hour (no auto reminders)")
            )
            .addStringOption((opt) => opt.setName("note").setDescription("Any extra info"))
            .addIntegerOption((opt) =>
              opt
                .setName("slots")
                .setDescription(`Number of slots, 1-${PARTY_MAX_SLOTS} (default: see /config party-create)`)
                .setMinValue(1)
                .setMaxValue(PARTY_MAX_SLOTS)
            )
        )
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List active parties in this channel"))
    .addSubcommand((sub) =>
      sub
        .setName("recall")
        .setDescription("Repost a party listing at the bottom of the channel")
        .addStringOption((opt) => opt.setName("activity").setDescription("Which party (matches by name)"))
    )
    .addSubcommand((sub) =>
      sub
        .setName("restore")
        .setDescription("Bring back a disbanded or finished party, roster included")
        .addStringOption((opt) =>
          opt.setName("party").setDescription("Which backed-up party").setRequired(true).setAutocomplete(true)
        )
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "party" || !interaction.guildId) return interaction.respond([]);

    const guildId = interaction.guildId;
    const query = focused.value.toLowerCase();
    const choices = listBackups(guildId)
      .filter((b) => b.party.activity.toLowerCase().includes(query))
      .slice(0, 25)
      .map((b) => {
        const total = Object.values(b.party.roles).reduce((sum, r) => sum + r.cap, 0);
        const joined = Object.values(b.party.roles).reduce((sum, r) => sum + r.members.length, 0);
        const name = t(guildId, "party.restore.option", {
          activity: b.party.activity,
          joined: String(joined),
          total: String(total),
          reason: t(guildId, b.reason === "finish" ? "party.restore.reasonFinish" : "party.restore.reasonDisband"),
          ago: shortAgo(Date.now() - b.at),
        });
        return { name: name.slice(0, 100), value: b.backupId };
      });
    await interaction.respond(choices);
  },

  async execute(interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (group === "create") {
      if (sub === "standard") return createStandard(interaction);
      if (sub === "public") return createPublic(interaction);
      if (sub === "voice") return createVoice(interaction);
      return;
    }

    if (sub === "restore") return restoreFromBackup(interaction);

    if (sub === "list") {
      const active = getAllParties().filter((p) => p.channelId === interaction.channelId);
      if (active.length === 0) {
        return interaction.reply({
          content: t(interaction.guildId, "party.list.empty"),
          flags: MessageFlags.Ephemeral,
        });
      }
      const lines = active.map((p) =>
        t(interaction.guildId, "party.list.line", {
          activity: p.activity,
          time: displayTime(p) ? ` — ${displayTime(p)}` : "",
          leaderId: p.leaderId,
        })
      );
      return interaction.reply({
        content: t(interaction.guildId, "party.list.header", { lines: lines.join("\n") }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "recall") {
      const query = interaction.options.getString("activity");
      const activeInChannel = getAllParties().filter((p) => p.channelId === interaction.channelId);

      if (activeInChannel.length === 0) {
        return interaction.reply({
          content: t(interaction.guildId, "party.recall.empty"),
          flags: MessageFlags.Ephemeral,
        });
      }

      let target;
      if (query) {
        const matches = activeInChannel.filter((p) =>
          p.activity.toLowerCase().includes(query.toLowerCase())
        );
        if (matches.length === 0) {
          const names = activeInChannel.map((p) => `• ${p.activity}`).join("\n");
          return interaction.reply({
            content: t(interaction.guildId, "party.recall.noMatch", { query, names }),
            flags: MessageFlags.Ephemeral,
          });
        }
        if (matches.length > 1) {
          const names = matches.map((p) => `• ${p.activity}`).join("\n");
          return interaction.reply({
            content: t(interaction.guildId, "party.recall.multiMatch", { query, names }),
            flags: MessageFlags.Ephemeral,
          });
        }
        target = matches[0];
      } else {
        if (activeInChannel.length > 1) {
          const names = activeInChannel.map((p) => `• ${p.activity}`).join("\n");
          return interaction.reply({
            content: t(interaction.guildId, "party.recall.needsQuery", { names }),
            flags: MessageFlags.Ephemeral,
          });
        }
        target = activeInChannel[0];
      }

      // Best-effort delete of the old (buried) message — if it's already
      // gone or we can't fetch it for some reason, we still recreate below.
      try {
        const oldMessage = await interaction.channel.messages.fetch(target.messageId);
        await oldMessage.delete();
      } catch (err) {
        // ignore — old message may already be deleted
      }

      const reply = await interaction.reply({
        content: t(interaction.guildId, "party.recall.recalling"),
        fetchReply: true,
      });
      const party = rekeyParty(target.messageId, reply.id);

      await interaction.editReply({
        content: null,
        embeds: [buildPartyEmbed(party, interaction.guildId)],
        components: buildPartyButtons(party, interaction.guildId),
      });
      return;
    }
  },
};
