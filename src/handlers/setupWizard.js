// First-time setup wizard (`/setup`) for server owners and admins.
//
// It runs as a private (ephemeral) message that only the admin who opened it
// can see, and moves through pages with Back / Next:
//   welcome -> language -> time zone -> default party -> salary channel
//   -> jobs info -> quick start -> summary
// Every choice is saved the moment it is made, so Next / Back never loses
// anything and the wizard can be left half-way or re-run any time.
//
// When the bot joins a new server, the server owner gets a DM telling them to
// run /setup (see welcomeNewGuild) — the wizard itself can't live in a DM
// because the channel picker needs the server's channels.
//
// customId format: party:setup:<action>[:<page>]

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const {
  getLocale,
  setLocale,
  getTimezone,
  setTimezone,
  getLootChannel,
  setLootChannel,
  clearLootChannel,
  getDefaultReminders,
  setSetupDone,
} = require("./guildConfigManager");
const { buildCompPanel, currentComp } = require("./compPanel");
const { getRoles, getRole } = require("./jobManager");
const { isJobAllowed } = require("./botAccess");
const { TIMEZONE_PRESETS, formatOffsets } = require("./shared/timeUtil");
const { t } = require("../i18n");

const PAGES = ["welcome", "lang", "tz", "party", "salary", "job", "howto", "summary"];

function languageName(guildId) {
  return t(guildId, getLocale(guildId) === "id" ? "config.language.indonesian" : "config.language.english");
}

function compText(guildId) {
  const parts = Object.entries(currentComp(guildId))
    .filter(([key, cap]) => cap > 0 && getRole(guildId, key))
    .map(([key, cap]) => `${getRole(guildId, key).name}: ${cap}`);
  return parts.length ? parts.join(", ") : "—";
}

function channelText(guildId) {
  const id = getLootChannel(guildId);
  return id ? `<#${id}>` : t(guildId, "setup.salary.none");
}

function jobStatus(guildId) {
  return t(guildId, isJobAllowed(guildId) ? "setup.job.unlocked" : "setup.job.locked");
}

function navRow(guildId, page) {
  const index = PAGES.indexOf(page);
  const last = index === PAGES.length - 1;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`party:setup:go:${PAGES[Math.max(0, index - 1)]}`)
      .setLabel(t(guildId, "setup.back"))
      .setEmoji("◀️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(index === 0),
    last
      ? new ButtonBuilder()
          .setCustomId("party:setup:done")
          .setLabel(t(guildId, "setup.finish"))
          .setEmoji("✅")
          .setStyle(ButtonStyle.Success)
      : new ButtonBuilder()
          .setCustomId(`party:setup:go:${PAGES[index + 1]}`)
          .setLabel(t(guildId, "setup.next"))
          .setEmoji("▶️")
          .setStyle(ButtonStyle.Primary)
  );
}

// One wizard page as an interaction payload ({ embeds, components }).
function renderWizardPage(guildId, page, { selectedKey = null } = {}) {
  const index = PAGES.indexOf(page);
  const footer = { text: t(guildId, "setup.step", { n: String(index + 1), total: String(PAGES.length) }) };

  // The default-party page is the shared panel plus wizard navigation.
  if (page === "party") {
    const panel = buildCompPanel(guildId, selectedKey, { wizard: true });
    panel.embeds[0].setFooter(footer);
    return { content: null, embeds: panel.embeds, components: [...panel.components, navRow(guildId, page)] };
  }

  const vars = {
    language: languageName(guildId),
    tz: getTimezone(guildId),
    channel: channelText(guildId),
    status: jobStatus(guildId),
    comp: compText(guildId),
    reminders: formatOffsets(getDefaultReminders(guildId)),
    jobs: jobStatus(guildId),
  };
  const embed = new EmbedBuilder()
    .setTitle(t(guildId, `setup.${page}.title`))
    .setDescription(t(guildId, `setup.${page}.desc`, vars))
    .setColor(page === "summary" ? 0x2ecc71 : 0x5865f2)
    .setFooter(footer);

  const components = [];

  if (page === "lang") {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("party:setup:lang")
          .setPlaceholder(t(guildId, "setup.lang.placeholder"))
          .addOptions(
            { label: "English", value: "en", emoji: "🇬🇧", default: getLocale(guildId) === "en" },
            { label: "Bahasa Indonesia", value: "id", emoji: "🇮🇩", default: getLocale(guildId) === "id" }
          )
      )
    );
  }

  if (page === "tz") {
    const current = getTimezone(guildId);
    const options = TIMEZONE_PRESETS.map((p) => ({ label: p.label, value: p.value, default: p.value === current }));
    // A zone set earlier with /config timezone that isn't one of the quick picks.
    if (!options.some((o) => o.value === current)) options.unshift({ label: current, value: current, default: true });
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("party:setup:tz")
          .setPlaceholder(t(guildId, "setup.tz.placeholder"))
          .addOptions(options.slice(0, 25))
      )
    );
  }

  if (page === "salary") {
    const picker = new ChannelSelectMenuBuilder()
      .setCustomId("party:setup:channel")
      .setPlaceholder(t(guildId, "setup.salary.placeholder"))
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum)
      .setMinValues(1)
      .setMaxValues(1);
    const current = getLootChannel(guildId);
    if (current) picker.setDefaultChannels(current);
    components.push(
      new ActionRowBuilder().addComponents(picker),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("party:setup:clearchannel")
          .setLabel(t(guildId, "setup.salary.clear"))
          .setEmoji("↩️")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(!current)
      )
    );
  }

  components.push(navRow(guildId, page));
  return { content: null, embeds: [embed], components };
}

function openWizard(guildId) {
  return renderWizardPage(guildId, "welcome");
}

// Buttons and menus of the wizard.
async function handleSetup(interaction, parts) {
  const guildId = interaction.guildId;
  if (!guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({ content: t(guildId, "setup.denied"), flags: MessageFlags.Ephemeral });
  }

  const action = parts[2];

  if (action === "go") {
    const page = PAGES.includes(parts[3]) ? parts[3] : "welcome";
    return interaction.update(renderWizardPage(guildId, page));
  }
  if (action === "lang") {
    setLocale(guildId, interaction.values[0] === "id" ? "id" : "en");
    return interaction.update(renderWizardPage(guildId, "lang"));
  }
  if (action === "tz") {
    setTimezone(guildId, interaction.values[0]);
    return interaction.update(renderWizardPage(guildId, "tz"));
  }
  if (action === "channel") {
    setLootChannel(guildId, interaction.values[0]);
    return interaction.update(renderWizardPage(guildId, "salary"));
  }
  if (action === "clearchannel") {
    clearLootChannel(guildId);
    return interaction.update(renderWizardPage(guildId, "salary"));
  }
  if (action === "done") {
    setSetupDone(guildId, true);
    const summary = renderWizardPage(guildId, "summary");
    return interaction.update({ content: t(guildId, "setup.done"), embeds: summary.embeds, components: [] });
  }
}

// ---------------------------------------------------------------------------
// Welcome when the bot joins a server
// ---------------------------------------------------------------------------

// Both languages, because the server hasn't picked one yet.
function welcomeText(guildName) {
  return (
    `👋 Thanks for adding me to **${guildName}**!\n` +
    "To get started, open your server and run **/setup** — it takes about a minute. " +
    "Only server admins can use it, and only you will see it.\n\n" +
    `👋 Terima kasih sudah menambahkan saya ke **${guildName}**!\n` +
    "Untuk mulai, buka servermu dan jalankan **/setup** — sekitar satu menit. " +
    "Hanya admin server yang bisa memakainya, dan hanya kamu yang melihatnya."
  );
}

// DMs the server owner. If their DMs are closed, falls back to one short
// message in the server's system channel that only says to run /setup.
async function welcomeNewGuild(guild) {
  // guildCreate can also fire for servers the bot was already in; only greet
  // servers it joined in the last few minutes.
  if (guild.joinedTimestamp && Date.now() - guild.joinedTimestamp > 5 * 60_000) return;

  try {
    const owner = await guild.fetchOwner();
    await owner.send(welcomeText(guild.name));
    return;
  } catch (err) {
    // DMs closed or owner not found — try the system channel.
  }
  try {
    const channel = guild.systemChannel;
    if (channel && guild.members.me && channel.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.SendMessages)) {
      await channel.send(
        "👋 Admins: run **/setup** to set me up. / Admin: jalankan **/setup** untuk menyiapkan bot ini."
      );
    }
  } catch (err) {
    // Nothing more we can do.
  }
}

module.exports = { PAGES, renderWizardPage, openWizard, handleSetup, welcomeNewGuild };
