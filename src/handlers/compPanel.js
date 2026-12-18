// The "default party composition" panel — used by `/config set-default-party`
// and by page 4 of the /setup wizard.
//
// It lists this server's CURRENT roles (so roles added or renamed with /job
// show up), lets an admin pick one from a menu and change its slots with ➖ / ➕.
// Every change is saved right away.
//
// customId format: party:cfgcomp:<pick|inc|dec|reset>:<c|w>:<roleKey>
//   c = opened from /config, w = shown inside the /setup wizard

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const { FACTORY_DEFAULT_ROLE_CAPS, MAX_ROLES_PER_PARTY, getRoles, getRole } = require("./jobManager");
const { getDefaultPartyComp, setDefaultPartyComp, clearDefaultPartyComp } = require("./guildConfigManager");
const { t } = require("../i18n");

const MAX_SLOTS_PER_ROLE = 8;
const MAX_TOTAL_SLOTS = 25;

// The composition in effect for a server: its own, or the built-in default.
function currentComp(guildId) {
  return { ...(getDefaultPartyComp(guildId) ?? FACTORY_DEFAULT_ROLE_CAPS) };
}

// Only roles that still exist on the server count.
function activeEntries(guildId, comp) {
  return Object.entries(comp).filter(([key, cap]) => cap > 0 && getRole(guildId, key));
}

function buildCompPanel(guildId, selectedKey, { wizard = false } = {}) {
  const roles = getRoles(guildId);
  const comp = currentComp(guildId);
  const selected = roles.find((r) => r.key === selectedKey) ?? roles[0];
  const ctx = wizard ? "w" : "c";

  const lines = roles.map((role) =>
    t(guildId, "cfg.comp.line", {
      emoji: role.emoji,
      name: role.name,
      slots: comp[role.key] > 0 ? String(comp[role.key]) : t(guildId, "cfg.comp.off"),
    })
  );
  const active = activeEntries(guildId, comp);
  const total = active.reduce((sum, [, cap]) => sum + cap, 0);

  const embed = new EmbedBuilder()
    .setTitle(t(guildId, "cfg.comp.title"))
    .setColor(0x5865f2)
    .setDescription(
      [
        t(guildId, wizard ? "setup.party.hint" : "cfg.comp.desc"),
        "",
        lines.join("\n"),
        "",
        t(guildId, "cfg.comp.total", { total: String(total), roles: String(active.length) }),
        t(guildId, getDefaultPartyComp(guildId) ? "cfg.comp.custom" : "cfg.comp.builtIn"),
      ].join("\n")
    );

  const select = new StringSelectMenuBuilder()
    .setCustomId(`party:cfgcomp:pick:${ctx}`)
    .setPlaceholder(t(guildId, "cfg.comp.pick"))
    .addOptions(
      roles.slice(0, 25).map((role) => ({
        label: role.name.slice(0, 100),
        value: role.key,
        emoji: role.emoji,
        description: (comp[role.key] > 0 ? String(comp[role.key]) : t(guildId, "cfg.comp.off")).slice(0, 100),
        default: role.key === selected?.key,
      }))
    );

  const slots = selected ? comp[selected.key] ?? 0 : 0;
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:cfgcomp:dec:${ctx}:${selected?.key ?? "-"}`)
      .setEmoji("➖")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!selected || slots <= 0),
    new ButtonBuilder()
      .setCustomId(`party:cfgcomp:inc:${ctx}:${selected?.key ?? "-"}`)
      .setEmoji("➕")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!selected || slots >= MAX_SLOTS_PER_ROLE),
    new ButtonBuilder()
      .setCustomId(`party:cfgcomp:reset:${ctx}:-`)
      .setLabel(t(guildId, "cfg.comp.reset"))
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(select), buttons],
  };
}

// Handles the select menu and the ➖ / ➕ / reset buttons.
async function handleCompInteraction(interaction, parts) {
  const guildId = interaction.guildId;
  const [, , action, ctx, rawKey] = parts;
  const say = (key, vars) => interaction.reply({ content: t(guildId, key, vars), flags: MessageFlags.Ephemeral });

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return say(ctx === "w" ? "setup.denied" : "config.adminOnly");
  }

  let selectedKey = rawKey;
  if (action === "pick") {
    selectedKey = interaction.values[0];
  } else if (action === "reset") {
    clearDefaultPartyComp(guildId);
  } else {
    const role = getRole(guildId, rawKey);
    if (!role) return say("cfg.comp.roleGone");

    const comp = currentComp(guildId);
    const before = comp[rawKey] ?? 0;
    const after = before + (action === "inc" ? 1 : -1);
    const active = activeEntries(guildId, comp);
    const total = active.reduce((sum, [, cap]) => sum + cap, 0);

    if (after > MAX_SLOTS_PER_ROLE) return say("cfg.comp.maxSlots", { max: String(MAX_SLOTS_PER_ROLE) });
    if (action === "inc" && total + 1 > MAX_TOTAL_SLOTS) return say("cfg.comp.maxTotal", { max: String(MAX_TOTAL_SLOTS) });
    if (action === "inc" && before === 0 && active.length >= MAX_ROLES_PER_PARTY) {
      return say("cfg.comp.tooManyRoles", { max: String(MAX_ROLES_PER_PARTY) });
    }
    if (after === 0 && active.length <= 1) return say("cfg.comp.lastRole");

    if (after <= 0) delete comp[rawKey];
    else comp[rawKey] = after;
    setDefaultPartyComp(guildId, comp);
  }

  if (ctx === "w") {
    // Inside the wizard the panel sits on its own page with Back / Next buttons.
    const { renderWizardPage } = require("./setupWizard");
    return interaction.update(renderWizardPage(guildId, "party", { selectedKey }));
  }
  return interaction.update(buildCompPanel(guildId, selectedKey));
}

module.exports = { buildCompPanel, handleCompInteraction, currentComp, MAX_SLOTS_PER_ROLE, MAX_TOTAL_SLOTS };
