// -------------------------------------------------
// =============== IMPORTS & CONFIG =================
// -------------------------------------------------
import {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    ChannelType,
    AttachmentBuilder
} from "discord.js";

import fs from "fs";
import dotenv from "dotenv";
import Canvas from "@napi-rs/canvas";

dotenv.config();

const PREFIX = "?";
const BOT_OWNER = "1438381425584771244"; // your ID
const LEVEL_UP_CHANNEL = "1454045023711789228"; // your level-up channel

const dbPath = "./levelData.json";

// -------------------------------------------------
// =============== DATABASE INIT ====================
// -------------------------------------------------
if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(
        dbPath,
        JSON.stringify(
            {
                users: {},
                roleBoosts: {},
                xpChannels: {},
                categoryBoosts: {},
                vcRate: 10
            },
            null,
            2
        )
    );
}

function loadDB() {
    const db = JSON.parse(fs.readFileSync(dbPath));

    if (!db.users) db.users = {};
    if (!db.roleBoosts) db.roleBoosts = {};
    if (!db.xpChannels) db.xpChannels = {};
    if (!db.categoryBoosts) db.categoryBoosts = {};
    if (!db.vcRate) db.vcRate = 10;

    return db;
}

function saveDB(data) {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
}

// -------------------------------------------------
// =============== BOOST CALCULATOR =================
// -------------------------------------------------
function calculateBoost(member, roleBoosts) {
    let totalBoost = 0;
    for (const role of member.roles.cache.values()) {
        if (roleBoosts[role.id]) totalBoost += roleBoosts[role.id];
    }
    return totalBoost;
}

// -------------------------------------------------
// =============== LEVEL REWARD ROLES ===============
// -------------------------------------------------
const levelRewards = {
    1: "1454047520765251624",
    5: "1454047570161696869",
    10: "1454047603640766494",
    15: "1454047690248945794",
    20: "1454047750697259008",
    30: "1454047800869261364",
    40: "1454047845844783154",
    50: "1454047893722890410",
    60: "1454047938631307306",
    70: "1397060816750121032",
    80:"1454048036111122572",
    90:"1454048087705255948",
    100:"1454048141014728734",
    120:"1454048203996532850",
    140:"1454048256198836278",
    160:"1454048301887393843",
    180:"1454048353863208960",
    200:"1454048405738487879",
    250:"1454048471626813462",
    300:"1454048568406179840",
    400:"1454064138769662105",
    500:"1454064283682865233"
};

// -------------------------------------------------
// =============== VC XP TRACKING ===================
// -------------------------------------------------
const activeVC = new Map();

// -------------------------------------------------
// =============== CLIENT INIT =====================
// -------------------------------------------------
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers
    ]
});
// -------------------------------------------------
// =============== FORMAT HELPERS ===================
// -------------------------------------------------
function formatXP(value) {
    if (value >= 1_000_000) return (value / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
    if (value >= 1_000) return (value / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
    return String(value);
}

// -------------------------------------------------
// =============== LEVEL CARD GENERATOR =============
// -------------------------------------------------
async function generateLevelCard({ username, rank, level, boostPercent, currentXP, requiredXP, avatarURL }) {
  const width = 900;
  const height = 240;
  const canvas = Canvas.createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#1e1f22";
  ctx.fillRect(0, 0, width, height);

  // Avatar
  const avatarSize = 140;
  const avatarX = 50;
  const avatarY = (height - avatarSize) / 2;

  try {
    const avatar = await Canvas.loadImage(avatarURL);
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, avatarX, avatarY, avatarSize, avatarSize);
    ctx.restore();
  } catch (err) {
    console.error("Avatar load failed:", err);
  }

  // Rank (top-right)
  ctx.font = "24px Sans-serif";
  ctx.fillStyle = "#aaaaaa";
  ctx.textAlign = "right";
  ctx.fillText(`Rank #${rank}`, width - 30, 40);

  // Text block
  ctx.textAlign = "left";
  const textX = 220;
  let y = 70;

  // Username
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 40px Sans-serif";
  ctx.fillText(username, textX, y);

  // Level + Boost (clean horizontal alignment)
  y += 40;

  const levelText = `Level ${level}`;
  const boostText = `+${boostPercent}% XP Boost`;

  ctx.font = "bold 28px Sans-serif";
  ctx.fillStyle = "#00aaff";
  ctx.fillText(levelText, textX, y);

  if (boostPercent > 0) {
    const levelWidth = ctx.measureText(levelText).width;
    const boostX = textX + levelWidth + 20;

    ctx.font = "22px Sans-serif";
    ctx.fillStyle = "#00aaff";
    ctx.fillText(boostText, boostX, y);
  }

  // XP Text
  y += 40;
  ctx.font = "26px Sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${formatXP(currentXP)} / ${formatXP(requiredXP)} XP`, textX, y);

  // XP Bar (tight under XP text)
  const barX = textX;
  const barY = y + 10;
  const barWidth = 500;
  const barHeight = 26;

  const progress = Math.max(0, Math.min(1, currentXP / requiredXP));
  const fillWidth = barWidth * progress;

  ctx.fillStyle = "#2f3136";
  ctx.fillRect(barX, barY, barWidth, barHeight);

  ctx.fillStyle = "#00aaff";
  ctx.fillRect(barX, barY, fillWidth, barHeight);

  // Percent text
  ctx.fillStyle = "#ffffff";
  ctx.font = "22px Sans-serif";
  ctx.fillText(`${Math.round(progress * 100)}%`, barX + barWidth + 15, barY + 20);

  return canvas.toBuffer("image/png");
}


// -------------------------------------------------
// =============== VC XP HANDLING ===================
// -------------------------------------------------
client.on("voiceStateUpdate", (oldState, newState) => {
    const db = loadDB();
    const userId = newState.id;

    // Joined VC
    if (!oldState.channelId && newState.channelId) {
        activeVC.set(userId, Date.now());
    }

    // Left VC
    if (oldState.channelId && !newState.channelId) {
        if (activeVC.has(userId)) {
            const joinedAt = activeVC.get(userId);
            const minutes = Math.floor((Date.now() - joinedAt) / 60000);

            if (!db.users[userId]) db.users[userId] = { xp: 0, level: 1 };

            db.users[userId].xp += minutes * db.vcRate;

            activeVC.delete(userId);
            saveDB(db);
        }
    }
});

// Add XP every minute for users still in VC
setInterval(() => {
    const db = loadDB();

    for (const [userId] of activeVC.entries()) {
        if (!db.users[userId]) db.users[userId] = { xp: 0, level: 1 };
        db.users[userId].xp += db.vcRate;
    }

    saveDB(db);
}, 60000);

// -------------------------------------------------
// =============== MESSAGE XP SYSTEM ================
// -------------------------------------------------
client.on("messageCreate", async message => {
    if (!message.guild || message.author.bot) return;

    const db = loadDB();
    const id = message.author.id;

    if (id !== BOT_OWNER && db.xpChannels[message.channel.id] === false) return;
    if (!db.users[id]) db.users[id] = { xp: 0, level: 1 };

    const member = await message.guild.members.fetch(id);
    let boost = calculateBoost(member, db.roleBoosts);

    if (message.channel.parentId && db.categoryBoosts[message.channel.parentId]) {
        boost += db.categoryBoosts[message.channel.parentId] / 100;
    }

    const xpGain = Math.floor(10 * (1 + boost));
    db.users[id].xp += xpGain;

    let leveledUp = false;

    while (db.users[id].xp >= Math.floor(100 * Math.pow(db.users[id].level, 2))) {
        const xpNeeded = Math.floor(100 * Math.pow(db.users[id].level, 2));
        db.users[id].xp -= xpNeeded;
        db.users[id].level++;
        leveledUp = true;

        const newLevel = db.users[id].level;
        const levelChannel = message.guild.channels.cache.get(LEVEL_UP_CHANNEL);
        const msg = `${message.author} leveled up to **Level ${newLevel}**!`;

        if (levelChannel) levelChannel.send(msg);
        else message.channel.send(msg);

        if (levelRewards[newLevel]) {
            const newRoleId = levelRewards[newLevel];
            const newRole = message.guild.roles.cache.get(newRoleId);

            if (newRole) {
                for (const [lvl, roleId] of Object.entries(levelRewards)) {
                    if (parseInt(lvl) !== newLevel) {
                        const oldRole = message.guild.roles.cache.get(roleId);
                        if (oldRole && member.roles.cache.has(roleId)) {
                            await member.roles.remove(roleId).catch(() => {});
                        }
                    }
                }

                await member.roles.add(newRoleId).catch(() => {});
                const rewardMsg = `${message.author} earned the role **${newRole.name}** for reaching Level ${newLevel}!`;

                if (levelChannel) levelChannel.send(rewardMsg);
                else message.channel.send(rewardMsg);
            }
        }
    }

    if (leveledUp) saveDB(db);

    if (!message.content.startsWith(PREFIX)) {
        saveDB(db);
        return;
    }

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const cmd = args.shift().toLowerCase();

// Set XP boost for a role
if (cmd === "setlevelboost") {
    if (message.guild.ownerId !== id && id !== BOT_OWNER)
        return message.reply("Only the server owner can use this.");

    const role = message.mentions.roles.first();
    const percent = parseFloat(args[1]);

    if (!role) return message.reply("Mention a role.");
    if (isNaN(percent)) return message.reply("Provide a valid percent.");

    db.roleBoosts[role.id] = percent;
    saveDB(db);

    return message.reply(`Boost set: ${role.name} now gives +${percent}% XP.`);
}

// Set a level reward role
if (cmd === "setreward") {
    if (message.guild.ownerId !== id && id !== BOT_OWNER)
        return message.reply("Only the server owner can use this.");

    const level = parseInt(args[0]);
    const role = message.mentions.roles.first();

    if (!level || level < 1 || level > 1000)
        return message.reply("Level must be between 1 and 1000.");
    if (!role) return message.reply("Mention a role.");

    levelRewards[level] = role.id;

    return message.reply(`Reward set: Level ${level} → Role ${role.name}`);
}

// Enable/disable XP in a specific channel
if (cmd === "setxpchannel") {
    if (message.guild.ownerId !== id && id !== BOT_OWNER)
        return message.reply("Only the server owner can use this.");

    const channel = message.mentions.channels.first();
    const state = args[1]?.toLowerCase();

    if (!channel) return message.reply("Mention a channel.");
    if (!["on", "off"].includes(state))
        return message.reply("Use on or off.");

    db.xpChannels[channel.id] = state === "on";
    saveDB(db);

    return message.reply(`XP for ${channel} is now ${state.toUpperCase()}.`);
}

// Enable/disable XP for an entire category
if (cmd === "setxpcategory") {
    if (message.guild.ownerId !== id && id !== BOT_OWNER)
        return message.reply("Only the server owner can use this.");

    const categoryName = args[0]?.toLowerCase();
    const state = args[1]?.toLowerCase();

    if (!categoryName) return message.reply("Provide a category name.");
    if (!["on", "off"].includes(state))
        return message.reply("Use on or off.");

    const category = message.guild.channels.cache.find(
        c => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === categoryName
    );

    if (!category) return message.reply("Category not found.");

    const affected = [];

    for (const channel of message.guild.channels.cache.values()) {
        if (channel.parentId === category.id && channel.type === ChannelType.GuildText) {
            db.xpChannels[channel.id] = state === "on";
            affected.push(channel.name);
        }
    }

    saveDB(db);

    return message.reply(
        `XP ${state.toUpperCase()} for category **${category.name}**. Affected channels: ${
            affected.length ? affected.join(", ") : "none"
        }.`
    );
}
if (cmd === "lb") {
    const db = loadDB();

    // Convert users into sortable array
    const sorted = Object.entries(db.users)
        .map(([id, data]) => ({
            id,
            level: data.level,
            xp: data.xp,
            score: data.level * 1_000_000 + data.xp
        }))
        .sort((a, b) => b.score - a.score);

    if (sorted.length === 0)
        return message.reply("No users have XP yet.");

    // Pagination
    let page = 0;
    const perPage = 5;
    const totalPages = Math.ceil(sorted.length / perPage);

    function generatePageEmbed(pageIndex) {
        const start = pageIndex * perPage;
        const pageUsers = sorted.slice(start, start + perPage);

        let desc = "";
        pageUsers.forEach((u, i) => {
            const rank = start + i + 1;
            const member = message.guild.members.cache.get(u.id);
            const name = member ? member.user.username : "Unknown User";

            desc += `**#${rank}** — ${name} • Level **${u.level}** (${formatXP(u.xp)} XP)\n`;
        });

        return new EmbedBuilder()
            .setTitle("🏆 Leaderboard")
            .setColor("#00aaff")
            .setDescription(desc)
            .setFooter({ text: `Page ${pageIndex + 1} / ${totalPages}` });
    }

    // Buttons
    const getButtons = (pageIndex) => {
        return {
            components: [
                {
                    type: 1,
                    components: [
                        {
                            type: 2,
                            style: 2,
                            label: "⬅ Back",
                            custom_id: "lb_back",
                            disabled: pageIndex === 0
                        },
                        {
                            type: 2,
                            style: 2,
                            label: "Next ➡",
                            custom_id: "lb_next",
                            disabled: pageIndex === totalPages - 1
                        }
                    ]
                }
            ]
        };
    };

    // Send initial leaderboard
    const msg = await message.reply({
        embeds: [generatePageEmbed(page)],
        ...getButtons(page)
    });

    // Collector for button interactions
    const collector = msg.createMessageComponentCollector({
        time: 120000 // 2 minutes
    });

    collector.on("collect", async (interaction) => {
        if (interaction.user.id !== message.author.id)
            return interaction.reply({ content: "This isn't your leaderboard.", ephemeral: true });

        if (interaction.customId === "lb_back" && page > 0) page--;
        if (interaction.customId === "lb_next" && page < totalPages - 1) page++;

        await interaction.update({
            embeds: [generatePageEmbed(page)],
            ...getButtons(page)
        });
    });

    collector.on("end", () => {
        msg.edit({
            components: []
        }).catch(() => {});
    });
}

// View XP channel settings
if (cmd === "xpchannels") {
    const enabled = [];
    const disabled = [];

    for (const [cid, state] of Object.entries(db.xpChannels)) {
        if (state === false) disabled.push(`<#${cid}>`);
        else enabled.push(`<#${cid}>`);
    }

    const embed = new EmbedBuilder()
        .setTitle("XP Channel Settings")
        .setColor("#00bfff")
        .addFields(
            {
                name: "Enabled (default)",
                value: enabled.length ? enabled.join("\n") : "All channels"
            },
            {
                name: "Disabled",
                value: disabled.length ? disabled.join("\n") : "None"
            }
        );

    saveDB(db);
    return message.reply({ embeds: [embed] });
}
if (cmd === "l") {
    const userId = message.author.id;
    const db = loadDB();

    if (!db.users[userId]) {
        db.users[userId] = { xp: 0, level: 1 };
        saveDB(db);
    }

    const userData = db.users[userId];
    const level = userData.level;
    const currentXP = userData.xp;
    const requiredXP = Math.floor(100 * Math.pow(level, 2));

    // Rank calculation
    const sorted = Object.entries(db.users)
        .sort((a, b) => (b[1].level * 1_000_000 + b[1].xp) - (a[1].level * 1_000_000 + a[1].xp));

    const rank = sorted.findIndex(([id]) => id === userId) + 1;

    // Boost %
    const member = await message.guild.members.fetch(userId);
    let boostPercent = calculateBoost(member, db.roleBoosts) * 1;

    const buffer = await generateLevelCard({
        username: message.author.username,
        rank,
        level,
        boostPercent,
        currentXP,
        requiredXP,
        avatarURL: message.author.displayAvatarURL({ extension: "png" })
    });

    return message.reply({
        files: [new AttachmentBuilder(buffer, { name: "level.png" })]
    });
}

// Help menu
if (cmd === "help") {
    const isOwner = message.guild.ownerId === id || id === BOT_OWNER;

    const embed = new EmbedBuilder()
        .setTitle("Help Menu")
        .setColor("#00bfff")
        .addFields({
            name: "Member Commands",
            value: "**?l** — Show your level\n**?help** — Show this help menu"
        });

    if (isOwner) {
        embed.addFields({
            name: "Owner Commands",
            value:
                "**?setlevelboost @role <percent>** — Set XP boost for a role\n" +
                "**?setreward <level> @role** — Set a level reward role\n" +
                "**?setxpchannel #channel on/off** — Enable or disable XP in a channel\n" +
                "**?setxpcategory <category> on/off** — Enable or disable XP for a whole category\n" +
                "**?xpchannels** — View XP channel settings"
        });
    }

    
    saveDB(db);
    return message.reply({ embeds: [embed] });
}


saveDB(db); });


    

// -------------------------------------------------
// =============== BOT LOGIN =======================
// -------------------------------------------------



client.login(process.env.TOKEN);


