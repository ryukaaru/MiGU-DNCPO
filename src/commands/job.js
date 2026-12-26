// /job — manage the role buttons and classes used by standard parties,
// straight from Discord (no code editing needed). Locked by default: only the
// bot owner, or admins of servers the owner unlocked with /owner jobs-allow.
//
//   /job list                         show every role and its classes
//   /job add-class                    add a class to an existing role (and optionally a 2nd role)
//   /job remove-class                 take a class out of a role
//   /job add-role                     create a brand-new role button
//   /job edit-role                    rename a role / change its emoji or button text
//   /job remove-role                  delete a role button
//   /job slots                        default number of slots for a role
//   /job reset                        back to the bot's built-in list
//
// Changes only affect this server and are saved in data/jobs.json.

const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const {
  FACTORY_DEFAULT_ROLE_CAPS,
  MAX_ROLES,
  MAX_CLASSES_PER_ROLE,
  MAX_NAME_LENGTH,
  isCustomized,
  getRoles,
  getRole,
  findRole,
  getRoleLabel,
  parseNameList,
  addClass,
  removeClass,
  addRole,
  editRole,
  removeRole,
  resetJobs,
  newestFirst,
} = require("../handlers/jobManager");
const { getDefaultPartyComp, setDefaultPartyComp } = require("../handlers/guildConfigManager");
const { menuRows } = require("../handlers/shared/discordLimits");
const { t } = require("../i18n");
const { isOwner, isJobAllowed } = require("../handlers/botAccess");

const FLEXIBLE_KEY = "flexible";

function currentComp(guildId) {
  return { ...(getDefaultPartyComp(guildId) ?? FACTORY_DEFAULT_ROLE_CAPS) };
}

function formatComp(guildId, comp) {
  const parts = Object.entries(comp)
    .filter(([key, cap]) => cap > 0 && getRole(guildId, key))
    .map(([key, cap]) => `${getRole(guildId, key).name}: ${cap}`);
  return parts.length > 0 ? parts.join(", ") : "—";
}

// Same rule for the command and its menus: the bot owner, or an admin of a
// server the owner unlocked. Returns the refusal message key, or null.
async function refusalKey(interaction) {
  const guildId = interaction.guildId;
  if (!guildId) return "job.adminOnly";
  if (await isOwner(interaction.client, interaction.user.id)) return null;
  if (!isJobAllowed(guildId)) return "job.locked";
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)) return "job.adminOnly";
  return null;
}

// The menus of `/job remove-class` without a name. They are built from the
// saved list every time, so a class added a second ago is always there.
function buildRemoveClassMenu(guildId, roleKey) {
  const role = getRole(guildId, roleKey);
  const classes = role?.classes ?? [];
  const label = getRoleLabel(guildId, roleKey);
  if (classes.length === 0) return { content: t(guildId, "job.removeClass.empty", { role: label }), components: [] };
  return {
    content: t(guildId, "job.removeClass.pick", { role: label }),
    components: menuRows(
      `party:jobrm:${roleKey}`,
      classes.map((c) => ({ label: c, value: c })),
      t(guildId, "job.removeClass.placeholder"),
      { multi: true }
    ),
  };
}

// customId: party:jobrm:<roleKey>:<page>
async function handleRemoveClassSelect(interaction, parts) {
  const guildId = interaction.guildId;
  const roleKey = parts[2];
  const refused = await refusalKey(interaction);
  if (refused) return interaction.update({ content: t(guildId, refused), components: [] });

  const label = getRoleLabel(guildId, roleKey);
  const removed = interaction.values.map((name) => removeClass(guildId, roleKey, name)).filter(Boolean);
  const done = removed.length
    ? t(guildId, "job.removeClass.removed", { name: removed.join(", "), role: label })
    : t(guildId, "job.removeClass.notFound", { name: interaction.values.join(", "), role: label });
  const menu = buildRemoveClassMenu(guildId, roleKey);
  // Keep the refreshed menu open so more classes can be removed.
  return interaction.update({ content: `${done.slice(0, 1500)}\n\n${menu.content}`, components: menu.components });
}

module.exports = {
  handleRemoveClassSelect,
  data: new SlashCommandBuilder()
    .setName("job")
    .setDescription("Manage the roles and classes used by parties on this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) => sub.setName("list").setDescription("Show every role button and its classes"))
    .addSubcommand((sub) =>
      sub
        .setName("add-class")
        .setDescription("Add a class (e.g. Light Fury) to an existing role button")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Class name").setRequired(true).setMaxLength(MAX_NAME_LENGTH)
        )
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Which role button it goes under").setRequired(true).setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt.setName("also_in").setDescription("Put it under a second role as well").setAutocomplete(true)
        )
        .addBooleanOption((opt) =>
          opt
            .setName("also_flexible")
            .setDescription("Also add it to the Flexible role (default: yes)")
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove-class")
        .setDescription("Remove a class from a role button")
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Which role").setRequired(true).setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Class to remove (leave empty to pick from a menu)").setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("add-role")
        .setDescription("Create a brand-new role button")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Role name, e.g. Archer").setRequired(true).setMaxLength(20)
        )
        .addStringOption((opt) => opt.setName("emoji").setDescription("Button emoji, e.g. 🏹"))
        .addStringOption((opt) =>
          opt.setName("code").setDescription("Short button text, e.g. ARC (default: the name)").setMaxLength(8)
        )
        .addStringOption((opt) =>
          opt.setName("classes").setDescription("Classes under it, separated by commas (optional)")
        )
        .addIntegerOption((opt) =>
          opt
            .setName("slots")
            .setDescription("Slots in this server's default party (optional)")
            .setMinValue(0)
            .setMaxValue(8)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("edit-role")
        .setDescription("Rename a role or change its emoji / button text")
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Which role").setRequired(true).setAutocomplete(true)
        )
        .addStringOption((opt) => opt.setName("name").setDescription("New name").setMaxLength(20))
        .addStringOption((opt) => opt.setName("emoji").setDescription("New emoji"))
        .addStringOption((opt) => opt.setName("code").setDescription("New short button text").setMaxLength(8))
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove-role")
        .setDescription("Delete a role button")
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Which role").setRequired(true).setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("slots")
        .setDescription("Set how many slots a role gets in this server's default party")
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Which role").setRequired(true).setAutocomplete(true)
        )
        .addIntegerOption((opt) =>
          opt.setName("slots").setDescription("Number of slots (0 = not in the default party)").setRequired(true).setMinValue(0).setMaxValue(8)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("reset")
        .setDescription("Throw away all job changes and go back to the built-in list")
        .addBooleanOption((opt) => opt.setName("confirm").setDescription("Set to true to confirm").setRequired(true))
    ),

  async autocomplete(interaction) {
    const guildId = interaction.guildId;
    if (!guildId) return interaction.respond([]);
    const focused = interaction.options.getFocused(true);
    const query = focused.value.toLowerCase();

    if (focused.name === "role" || focused.name === "also_in") {
      const choices = getRoles(guildId)
        .filter((r) => r.name.toLowerCase().includes(query) || r.key.includes(query))
        .slice(0, 25)
        .map((r) => ({ name: `${r.emoji} ${r.name}`.slice(0, 100), value: r.key }));
      return interaction.respond(choices);
    }

    // remove-class -> "name": suggest the classes of the role picked above.
    if (focused.name === "name") {
      const role = findRole(guildId, interaction.options.getString("role"));
      const choices = newestFirst(role?.classes ?? [])
        .filter((c) => c.toLowerCase().includes(query))
        .slice(0, 25)
        .map((c) => ({ name: c, value: c }));
      return interaction.respond(choices);
    }

    return interaction.respond([]);
  },

  async execute(interaction) {
    const guildId = interaction.guildId;
    const reply = (key, vars) =>
      interaction.reply({ content: t(guildId, key, vars), flags: MessageFlags.Ephemeral });

    // The bot owner can always manage jobs. Everyone else needs BOTH:
    // the owner has unlocked this server (/owner jobs-allow) AND they are a
    // server admin (defense in depth — see the same check in /config).
    const refused = await refusalKey(interaction);
    if (refused) return reply(refused);

    const sub = interaction.options.getSubcommand();

    // Resolves the "role" option (key or name) or answers "not found".
    const needRole = async (optionName = "role") => {
      const typedValue = interaction.options.getString(optionName);
      const role = findRole(guildId, typedValue);
      if (!role) await reply("job.role.notFound", { role: typedValue });
      return role;
    };

    if (sub === "list") {
      const comp = currentComp(guildId);
      const embed = new EmbedBuilder()
        .setTitle(t(guildId, "job.list.title"))
        .setColor(0x5865f2)
        .setFooter({ text: t(guildId, isCustomized(guildId) ? "job.list.footerCustom" : "job.list.footerFactory") });
      for (const role of getRoles(guildId)) {
        const slots = comp[role.key] ?? 0;
        embed.addFields({
          name: t(guildId, "job.list.fieldName", { label: `${role.emoji} ${role.name}`, code: role.code, slots: String(slots) }).slice(0, 256),
          value: (role.classes.length > 0 ? role.classes.join(", ") : t(guildId, "job.list.noClasses")).slice(0, 1024),
        });
      }
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === "add-class") {
      const name = interaction.options.getString("name").trim();
      const first = await needRole("role");
      if (!first) return;

      const targets = [first];
      const alsoIn = interaction.options.getString("also_in");
      if (alsoIn) {
        const second = findRole(guildId, alsoIn);
        if (!second) return reply("job.role.notFound", { role: alsoIn });
        targets.push(second);
      }
      const alsoFlexible = interaction.options.getBoolean("also_flexible") ?? true;
      const flexible = getRole(guildId, FLEXIBLE_KEY);
      if (alsoFlexible && flexible) targets.push(flexible);

      const seen = new Set();
      const lines = [];
      for (const role of targets) {
        if (seen.has(role.key)) continue;
        seen.add(role.key);
        const label = getRoleLabel(guildId, role.key);
        const result = addClass(guildId, role.key, name);
        if (result === "added") lines.push(t(guildId, "job.addClass.added", { name, role: label }));
        else if (result === "duplicate") lines.push(t(guildId, "job.addClass.duplicate", { name, role: label }));
        else if (result === "limit") lines.push(t(guildId, "job.addClass.limit", { role: label, max: String(MAX_CLASSES_PER_ROLE) }));
      }
      return interaction.reply({ content: lines.join("\n"), flags: MessageFlags.Ephemeral });
    }

    if (sub === "remove-class") {
      const role = await needRole("role");
      if (!role) return;
      const name = interaction.options.getString("name")?.trim();
      if (!name) {
        return interaction.reply({ ...buildRemoveClassMenu(guildId, role.key), flags: MessageFlags.Ephemeral });
      }
      const label = getRoleLabel(guildId, role.key);
      const removed = removeClass(guildId, role.key, name);
      return removed
        ? reply("job.removeClass.removed", { name: removed, role: label })
        : reply("job.removeClass.notFound", { name, role: label });
    }

    if (sub === "add-role") {
      const name = interaction.options.getString("name");
      const emoji = interaction.options.getString("emoji")?.trim() || null;
      const code = interaction.options.getString("code");
      const classes = parseNameList(interaction.options.getString("classes"));
      const slots = interaction.options.getInteger("slots");

      const result = addRole(guildId, { name, emoji, code, classes });
      if (result.status === "duplicate") return reply("job.addRole.duplicate", { name: name.trim() });
      if (result.status === "limit") return reply("job.addRole.limit", { max: String(MAX_ROLES) });
      if (result.status === "bad-name") return reply("job.addRole.badName");
      if (result.status === "bad-emoji") return reply("job.addRole.badEmoji");

      const role = result.role;
      let note;
      if (slots && slots > 0) {
        const comp = currentComp(guildId);
        comp[role.key] = slots;
        setDefaultPartyComp(guildId, comp);
        note = t(guildId, "job.addRole.slotsNote", { slots: String(slots) });
      } else {
        note = t(guildId, "job.addRole.noSlotsNote", { name: role.name });
      }
      return interaction.reply({
        content: t(guildId, "job.addRole.created", {
          label: `${role.emoji} ${role.name}`,
          code: role.code,
          count: String(role.classes.length),
          note,
        }),
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "edit-role") {
      const role = await needRole("role");
      if (!role) return;
      const name = interaction.options.getString("name");
      const emoji = interaction.options.getString("emoji")?.trim();
      const code = interaction.options.getString("code");
      if (!name && !emoji && !code) return reply("job.editRole.nothing");

      const result = editRole(guildId, role.key, { name, emoji, code });
      if (result.status === "bad-emoji") return reply("job.addRole.badEmoji");
      if (result.status === "bad-name") return reply("job.addRole.badName");
      if (result.status === "duplicate") return reply("job.addRole.duplicate", { name: name.trim() });
      return reply("job.editRole.updated", {
        label: `${result.role.emoji} ${result.role.name}`,
        code: result.role.code,
      });
    }

    if (sub === "remove-role") {
      const role = await needRole("role");
      if (!role) return;
      const result = removeRole(guildId, role.key);
      if (result.status === "last") return reply("job.removeRole.last");

      // Drop it from the default party composition too, if it was in there.
      const comp = getDefaultPartyComp(guildId);
      if (comp && role.key in comp) {
        const { [role.key]: _removed, ...rest } = comp;
        if (Object.values(rest).some((c) => c > 0)) setDefaultPartyComp(guildId, rest);
      }
      return reply("job.removeRole.removed", { label: `${role.emoji} ${role.name}` });
    }

    if (sub === "slots") {
      const role = await needRole("role");
      if (!role) return;
      const slots = interaction.options.getInteger("slots");
      const comp = currentComp(guildId);
      if (slots === 0) delete comp[role.key];
      else comp[role.key] = slots;

      const activeInComp = Object.entries(comp).filter(([key, cap]) => cap > 0 && getRole(guildId, key));
      if (activeInComp.length === 0) return reply("config.setDefaultParty.needsRole");

      setDefaultPartyComp(guildId, comp);
      return reply("job.slots.set", {
        label: `${role.emoji} ${role.name}`,
        slots: String(slots),
        comp: formatComp(guildId, comp),
      });
    }

    if (sub === "reset") {
      if (!interaction.options.getBoolean("confirm")) return reply("job.reset.needConfirm");
      resetJobs(guildId);
      return reply("job.reset.done");
    }
  },
};
