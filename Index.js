require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { Telegraf, Markup } = require('telegraf');

// ==========================================
// 🌐 1. SYSTEM CORE & DATABASE INITIALIZATION
// ==========================================
const app = express();
app.get('/', (req, res) => res.send('TNNR Tournament Engine Active!'));
app.listen(process.env.PORT || 3000, () => console.log('TNNR Engine Online.'));

process.on('unhandledRejection', (error) => {
    console.log('⚠️ Ignored Global Error:', error.message || error);
});

// MongoDB Connection with your credentials
const MONGO_URI = 'mongodb+srv://tabuboygabion0526_db_user:56kv6vxEYoJUVfHh@cluster0.mongodb.net/tnnr_tournament?retryWrites=true&w=majority';
mongoose.connect(MONGO_URI)
    .then(() => console.log('✅ TNNR Vault Connected!'))
    .catch(err => console.log('❌ Vault Error:', err));

const accountSchema = new mongoose.Schema({ id: String, pass: String, prizeName: { type: String, default: 'Premium Account' } });
const RewardAccount = mongoose.model('RewardAccount', accountSchema);

const statsSchema = new mongoose.Schema({ id: String, username: String, wins: { type: Number, default: 0 }, streak: { type: Number, default: 0 } });
const UserStats = mongoose.model('UserStats', statsSchema);

const configSchema = new mongoose.Schema({ key: String, value: String });
const BotConfig = mongoose.model('BotConfig', configSchema);

// Bot Configuration
const BOT_TOKEN = '8846588118:AAGO9pt55I665UjsF9VRwZPqd37ABLuOYZM';
const GROUP_CHAT_ID = -1003994249946;
const OWNER_ID = 6531314640;
const EXTRA_ADMIN = 8650959684;
const ADMINS = [OWNER_ID, EXTRA_ADMIN];

const bot = new Telegraf(BOT_TOKEN); 
bot.catch((err, ctx) => { console.log(`⚠️ Telegraf Error:`, err.message); });

let currentPrize = "TNNR Premium Account"; 
let currentPrizeImage = null; 

BotConfig.findOne({ key: 'prizeImage' }).then(config => {
    if (config && config.value) { currentPrizeImage = config.value; console.log('🖼️ Saved Image loaded.'); }
}).catch(e => console.log(e));

// ==========================================
// 👑 2. DYNASTY TITLES & STATE MANAGEMENT
// ==========================================
const getDynastyTitle = (streak) => {
    if (streak >= 5) return '♛ Prime Champion';
    if (streak >= 3) return '♜ Elite Player';
    if (streak >= 2) return '⚜️ Rising Star';
    return '';
};

const getDefaultGameState = () => ({
    isActive: false, isJoining: false, gameType: null, currentRound: 1, tieLevel: 0, mainGameFunc: null, 
    joinedPlayers: {}, alivePlayers: {}, currentMatchups: [], qualifiedPlayers: {},      
    clicks: {}, tapCounts: {}, lobbyMsgId: null, lobbyInterval: null, roundStartTime: null,  
    roundInterval: null, messagesToDelete: [], bombHolders: {}, matchupPairs: {}, tttBoards: {} 
});
let gameState = getDefaultGameState();
let dropState = { isActive: false, joinedUsers: {}, msgId: null, dropInterval: null, winnerCount: 1, endTime: null, getText: null };

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const cleanHTML = (name) => name ? String(name).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : 'Player';

async function clearOldMessages() {
    for (let id of gameState.messagesToDelete) { try { await bot.telegram.deleteMessage(GROUP_CHAT_ID, id); } catch(e) {} }
    gameState.messagesToDelete = []; 
}

function getSniperTimer(timeLeft, totalTime) {
    const remaining = Math.max(0, Math.round((timeLeft / totalTime) * 12));
    const elapsed = Math.max(0, 12 - remaining);
    return `[ ⌖ ` + '━'.repeat(remaining) + '┈┈'.repeat(elapsed) + ' ]';
}

function getMatchupText() {
    return gameState.currentMatchups.map(pair => pair.length === 2 ? `⟡ <b>@${cleanHTML(pair[0].username)}</b>  ⨯  <b>@${cleanHTML(pair[1].username)}</b>` : `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto-Advanced)`).join('\n');
}

function generateMatchups() {
    let p = Object.values(gameState.alivePlayers);
    for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    let m = []; for (let i = 0; i < p.length; i += 2) m.push(i + 1 < p.length ? [p[i], p[i+1]] : [p[i]]); return m;
}

function getPremiumLayout(title, round, matchupsText, taskEmoji, taskTitle, taskDesc, timeLeft, footerText = "Victory awaits the swift.", maxTime = 15) {
    let modeText = gameState.tieLevel === 1 ? "🔄 REMATCH INITIATED" : gameState.tieLevel === 2 ? "⚡ SUDDEN DEATH" : `ROUND ${round}`;
    return `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐓 𝐎 𝐔 𝐑 𝐍 𝐀 𝐌 𝐄 𝐍 𝐓</b>\n──────────────────────\n⚜️ <b>${title} — ${modeText}</b>\n──────────────────────\n${matchupsText}\n\n${taskEmoji} <b>${taskTitle}:</b>\n<i>${taskDesc}</i>\n\n⏳ <b>${timeLeft}s</b> Remaining\n${getSniperTimer(timeLeft, maxTime)}\n\n<i>${footerText}</i></blockquote>`;
}

// ==========================================
// 🚀 3. ADMIN COMMANDS (WITH BULK ADD)
// ==========================================
bot.command('start', async (ctx) => {
    let menuText = `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐓 𝐎 𝐔 𝐑 𝐍 𝐀 𝐌 𝐄 𝐍 𝐓</b>\n──────────────────────\n🎮 <b>Tournament Engine Ready</b>\n\n⟡ <b>System Status</b>: Standby\n⟡ <b>Current Prize</b>: ${currentPrize}\n\n<i>Select a game protocol to engage.</i></blockquote>`;
    if ([OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) {
        let buttons = [
            [Markup.button.callback('🧮 Math Prodigy', 'start_math_game'), Markup.button.callback('♜ RPS', 'start_rps_game')],
            [Markup.button.callback('⚡ Reaction Test', 'start_reaction_game'), Markup.button.callback('⛃ Coin Toss', 'start_coin_game')],
            [Markup.button.callback('📚 KBC', 'start_kbc_game'), Markup.button.callback('♱ Bomb Tag', 'start_bombtag_game')],
            [Markup.button.callback('⌘ Speed Typer', 'start_typer_game'), Markup.button.callback('⎈ Roulette', 'start_spin_game')],
            [Markup.button.callback('🚪 Minefield', 'start_minefield_game'), Markup.button.callback('✕◯ Tic-Tac-Toe', 'start_ttt_game')],
            [Markup.button.callback('⌘ APM Test', 'start_tap_game')]
        ];
        if(currentPrizeImage) {
            try { await ctx.replyWithPhoto(currentPrizeImage, { caption: menuText, parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) }); } 
            catch(e) { await ctx.reply(menuText, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) }); }
        } else await ctx.reply(menuText, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
    } else { 
        if(currentPrizeImage) {
            try { await ctx.replyWithPhoto(currentPrizeImage, { caption: menuText, parse_mode: 'HTML' }); }
            catch(e) { await ctx.reply(menuText, { parse_mode: 'HTML' }); }
        } else await ctx.reply(menuText, { parse_mode: 'HTML' }); 
    }
});

bot.command('set_image', async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    if (!ctx.message.reply_to_message || !ctx.message.reply_to_message.photo) return ctx.reply('⚠️ Reply to an image with /set_image');
    currentPrizeImage = ctx.message.reply_to_message.photo[ctx.message.reply_to_message.photo.length - 1].file_id;
    await BotConfig.findOneAndUpdate({ key: 'prizeImage' }, { value: currentPrizeImage }, { upsert: true });
    await ctx.reply(`<blockquote><b>🖼️ Lobby Image Saved!</b></blockquote>`, { parse_mode: 'HTML' });
});

bot.command('remove_image', async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    currentPrizeImage = null; 
    await BotConfig.findOneAndDelete({ key: 'prizeImage' });
    await ctx.reply(`<blockquote><b>🗑️ Lobby Image Removed.</b></blockquote>`, { parse_mode: 'HTML' });
});

bot.command('stats', async (ctx) => { 
    try { 
        await ctx.reply(`<blockquote><b>📊 𝐓 𝐍 𝐍 𝐑   𝐒 𝐓 𝐀 𝐓 𝐒</b>\n──────────────────────\n🤖 <b>Status:</b> 🟢 ACTIVE\n👥 <b>Registered Players:</b> ${await UserStats.countDocuments()}\n📦 <b>Vault Assets:</b> ${await RewardAccount.countDocuments()}</blockquote>`, { parse_mode: 'HTML' }); 
    } catch (e) {} 
});

bot.command('top', async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    const topPlayers = await UserStats.find().sort({ wins: -1 }).limit(15);
    let text = `<blockquote><b>🏆 𝐓 𝐎 𝐏   𝟏 𝟓   𝐂 𝐇 𝐀 𝐌 𝐏 𝐈 𝐎 𝐍 𝐒</b>\n──────────────────────\n\n`;
    if (topPlayers.length === 0) text += `<i>No champions yet. Start playing!</i>\n`;
    else { topPlayers.forEach((p, i) => { let title = getDynastyTitle(p.streak); let dTitle = title ? ` [${title}]` : ""; text += `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1 + '.'} <b>@${cleanHTML(p.username)}</b> — 🏆 ${p.wins}${dTitle}\n`; }); }
    text += `</blockquote>`;
    try { await bot.telegram.sendMessage(GROUP_CHAT_ID, text, { parse_mode: 'HTML' }); await ctx.reply('✅ Leaderboard sent!'); } catch(e) {}
});

bot.command('cancel', async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    if (dropState.isActive) { clearInterval(dropState.dropInterval); dropState.isActive = false; bot.telegram.sendMessage(GROUP_CHAT_ID, "<blockquote><b>🛑 Drop Terminated.</b></blockquote>", { parse_mode: 'HTML' }); }
    if (gameState.isActive) { clearInterval(gameState.lobbyInterval); clearInterval(gameState.roundInterval); clearOldMessages(); try { bot.telegram.setChatPermissions(GROUP_CHAT_ID, { can_send_messages: true }); } catch (e) {} gameState = getDefaultGameState(); bot.telegram.sendMessage(GROUP_CHAT_ID, "<blockquote><b>🛑 Tournament Aborted.</b></blockquote>", { parse_mode: 'HTML' }); }
    await ctx.reply("✅ Action Complete.");
});

bot.command('set_reward', async (ctx) => { 
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return; 
    currentPrize = ctx.message.text.split(' ').slice(1).join(' '); 
    await ctx.reply(`<blockquote><b>🎁 Prize Updated:</b> ${currentPrize}</blockquote>`, { parse_mode: 'HTML' }); 
});

// SINGLE ADD
bot.command('add', async (ctx) => { 
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return; 
    const p = ctx.message.text.split(' '); 
    if (p.length < 3) return ctx.reply('⚠️ Format: /add ID PASS PRIZE_NAME');
    await new RewardAccount({ id: p[1], pass: p[2], prizeName: p.slice(3).join(' ') || 'Premium Account' }).save(); 
    ctx.reply(`<blockquote><b>✅ Account added to vault!</b></blockquote>`, { parse_mode: 'HTML' }); 
});

// 🔥 BULK ADD
bot.command('bulkadd', async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    
    const lines = ctx.message.text.split('\n').filter(line => line.trim() !== '');
    
    if (lines.length <= 1) {
        return ctx.reply(`<blockquote><b>⚠️ Format Error</b>\n\n/bulkadd\nID1 PASS1 Prize Name\nID2 PASS2 Prize Name</blockquote>`, { parse_mode: 'HTML' });
    }

    const accountsToAdd = [];
    for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].trim().split(' ');
        if (parts.length >= 2) {
            const id = parts[0];
            const pass = parts[1];
            const prizeName = parts.slice(2).join(' ') || 'Premium Account';
            accountsToAdd.push({ id, pass, prizeName });
        }
    }

    if (accountsToAdd.length > 0) {
        try {
            await RewardAccount.insertMany(accountsToAdd);
            await ctx.reply(`<blockquote><b>📦 BULK ADDED!</b>\n──────────────────────\n✅ Successfully added <b>${accountsToAdd.length}</b> accounts to vault.</blockquote>`, { parse_mode: 'HTML' });
        } catch (error) {
            await ctx.reply(`<blockquote><b>❌ Bulk Add Failed:</b> Database error.</blockquote>`, { parse_mode: 'HTML' });
        }
    } else {
        await ctx.reply(`<blockquote><b>⚠️ No valid accounts found.</b></blockquote>`, { parse_mode: 'HTML' });
    }
});

bot.command('check', async (ctx) => { 
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return; 
    const accounts = await RewardAccount.find(); 
    if (accounts.length === 0) return ctx.reply('📦 Vault is empty.'); 
    let msg = `<blockquote><b>🎁 Vault Stock (${accounts.length} Accounts):</b>\n`; 
    for (let i = 0; i < accounts.length; i++) { 
        msg += `${i + 1}. [${accounts[i].prizeName}] ${accounts[i].id}\n`; 
        if ((i + 1) % 20 === 0 || i === accounts.length - 1) { 
            ctx.reply(msg + `</blockquote>`, {parse_mode:'HTML'}).catch(()=>{}); 
            msg = "<blockquote>"; 
        } 
    } 
});

bot.command('clear_vault', async (ctx) => { 
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return; 
    await RewardAccount.deleteMany({}); 
    await ctx.reply(`<blockquote><b>🗑️ Vault Cleared.</b></blockquote>`, { parse_mode: 'HTML' }); 
});

// ==========================================
// 🎁 4. MEGA DROP ENGINE
// ==========================================
async function executeDrop(minutes, winnerCount) {
    dropState.isActive = true; 
    dropState.winnerCount = winnerCount; 
    dropState.joinedUsers = {};
    dropState.endTime = Date.now() + (minutes * 60000); 

    dropState.getText = () => {
        let tLeft = Math.max(0, Math.ceil((dropState.endTime - Date.now()) / 60000));
        let c = Object.keys(dropState.joinedUsers).length;
        return `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐌 𝐄 𝐆 𝐀   𝐃 𝐑 𝐎 𝐏</b>\n──────────────────────\n⟡ <b>Prize:</b> ${currentPrize}\n⟡ <b>Slots:</b> ${winnerCount} Winners\n⟡ <b>Registered:</b> ${c} Players\n\n⏳ <b>${tLeft} Minutes</b> remaining\n👇 Click below to join!</blockquote>`;
    };
    
    try {
        let opts = { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⟡ JOIN DROP ⟡', 'action_join_drop')]]) };
        let msg = currentPrizeImage ? await bot.telegram.sendPhoto(GROUP_CHAT_ID, currentPrizeImage, { caption: dropState.getText(), ...opts }) : await bot.telegram.sendMessage(GROUP_CHAT_ID, dropState.getText(), opts);
        dropState.msgId = msg.message_id;
        try { await bot.telegram.pinChatMessage(GROUP_CHAT_ID, dropState.msgId, { disable_notification: true }); } catch(e) {}
        
        dropState.dropInterval = setInterval(async () => {
            if (!dropState.isActive) return clearInterval(dropState.dropInterval);
            if (Date.now() >= dropState.endTime) { clearInterval(dropState.dropInterval); endAutoDrop(); } 
            else {
                try { 
                    let opts = { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⟡ JOIN DROP ⟡', 'action_join_drop')]]) };
                    if (currentPrizeImage) await bot.telegram.editMessageCaption(GROUP_CHAT_ID, dropState.msgId, null, dropState.getText(), opts);
                    else await bot.telegram.editMessageText(GROUP_CHAT_ID, dropState.msgId, null, dropState.getText(), opts); 
                } catch(e){}
            }
        }, 15000); 
        return true;
    } catch (error) { dropState.isActive = false; return false; }
}

bot.command('drop', async (ctx) => { 
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id) || dropState.isActive) return; 
    const a = ctx.message.text.split(' '); 
    await executeDrop(parseInt(a[1]) || 5, parseInt(a[2]) || 1); 
});

async function endAutoDrop() {
    dropState.isActive = false; 
    let players = Object.keys(dropState.joinedUsers);
    try { await bot.telegram.deleteMessage(GROUP_CHAT_ID, dropState.msgId); } catch(e) {}
    if (players.length === 0) return bot.telegram.sendMessage(GROUP_CHAT_ID, "<blockquote><b>⚠️ Drop Terminated:</b> No participants.</blockquote>", { parse_mode: 'HTML' });

    let actualWins = Math.min(dropState.winnerCount, players.length);
    let winnerIds = players.sort(() => 0.5 - Math.random()).slice(0, actualWins); 
    let winnerText = `<blockquote><b>🎉 𝐃 𝐑 𝐎 𝐏   𝐂 𝐎 𝐍 𝐂 𝐋 𝐔 𝐃 𝐄 𝐃</b>\n──────────────────────\n🏆 <b>Winners:</b> ${actualWins}\n\n`;

    for (let i = 0; i < winnerIds.length; i++) {
        let wId = winnerIds[i], wName = dropState.joinedUsers[wId];
        try { await UserStats.findOneAndUpdate({ id: wId }, { $set: { username: wName }, $inc: { wins: 1, streak: 1 } }, { upsert: true }); } catch(e){}
        
        const acc = await RewardAccount.findOneAndDelete(); 
        
        if (acc) {
            try {
                let comboText = `ID: <code>${acc.id}</code>\nPass: <code>${acc.pass}</code>`;
                await bot.telegram.sendMessage(wId, `<blockquote><b>🎉 𝐀𝐖𝐀𝐑𝐃 𝐑𝐄𝐂𝐄𝐈𝐕𝐄𝐃</b>\n──────────────────────\n⟡ <b>Player:</b> @${cleanHTML(wName)}\n⟡ <b>Prize:</b> ${acc.prizeName}\n\n[ 🔑 𝐃𝐞𝐜𝐫𝐲𝐩𝐭𝐞𝐝 𝐀𝐜𝐜𝐞𝐬𝐬 ]\n${comboText}\n\n🎮 Enjoy your reward!</blockquote>`, { parse_mode: 'HTML' });
                winnerText += `${i + 1}. ♛ <b>@${cleanHTML(wName)}</b> — [${acc.prizeName}]\n`;
            } catch (error) { 
                winnerText += `${i + 1}. ♛ <b>@${cleanHTML(wName)}</b> ⚠️ DM Failed!\n`; 
                await new RewardAccount({ id: acc.id, pass: acc.pass, prizeName: acc.prizeName }).save();
            }
        } else { winnerText += `${i + 1}. ♛ <b>@${cleanHTML(wName)}</b> ⚠️ Vault Empty!\n`; }
    }
    
    let winMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, winnerText + `</blockquote>`, { parse_mode: 'HTML' });
    try { await bot.telegram.pinChatMessage(GROUP_CHAT_ID, winMsg.message_id, { disable_notification: true }); } catch(e) {}
}

// ==========================================
// ⏳ 5. LIVE LOBBY SYSTEM
// ==========================================
bot.action(/^start_(.+)_game$/, async (ctx) => {
    if (![OWNER_ID, EXTRA_ADMIN].includes(ctx.from.id)) return;
    if (gameState.isActive) return ctx.answerCbQuery('⚠️ Game already running!').catch(()=>{});
    try { await ctx.answerCbQuery(`Starting ${ctx.match[1].toUpperCase()}...`); } catch(e){}
    startJoinPhase(ctx.match[1]);
});

async function startJoinPhase(type) {
    if (gameState.lobbyInterval) clearInterval(gameState.lobbyInterval);
    if (gameState.roundInterval) clearInterval(gameState.roundInterval);
    
    gameState = getDefaultGameState();
    gameState.isActive = true; 
    gameState.isJoining = true; 
    gameState.gameType = type;
    try { await bot.telegram.setChatPermissions(GROUP_CHAT_ID, { can_send_messages: false }); } catch(e) {}

    let timeLeft = 120;
    let getTxt = (c, t) => `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐓 𝐎 𝐔 𝐑 𝐍 𝐀 𝐌 𝐄 𝐍 𝐓</b>\n──────────────────────\n⟡ <b>Game:</b> ${type.toUpperCase()}\n⟡ <b>Prize:</b> ${currentPrize}\n⟡ <b>Players:</b> ${c} Registered\n\n⏳ <b>${t}s</b> to join\n${getSniperTimer(t, 120)}</blockquote>`;
    
    try {
        let opts = { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('🎮 JOIN BRACKET 🎮', 'join_game')]]) };
        let msg = currentPrizeImage ? await bot.telegram.sendPhoto(GROUP_CHAT_ID, currentPrizeImage, { caption: getTxt(0, timeLeft), ...opts }) : await bot.telegram.sendMessage(GROUP_CHAT_ID, getTxt(0, timeLeft), opts);
        gameState.lobbyMsgId = msg.message_id;
        try { await bot.telegram.pinChatMessage(GROUP_CHAT_ID, gameState.lobbyMsgId, { disable_notification: true }); } catch(e) {}
    } catch(err) { gameState.isActive = false; return; }

    gameState.lobbyInterval = setInterval(async () => {
        timeLeft -= 3;
        if (!gameState.isActive) return clearInterval(gameState.lobbyInterval);
        
        if (timeLeft <= 0) {
            clearInterval(gameState.lobbyInterval); 
            gameState.isJoining = false;
            try { await bot.telegram.deleteMessage(GROUP_CHAT_ID, gameState.lobbyMsgId); } catch(e) {}
            
            if (Object.keys(gameState.joinedPlayers).length === 0) {
                gameState.isActive = false; 
                try { await bot.telegram.setChatPermissions(GROUP_CHAT_ID, { can_send_messages: true }); } catch(e){}
                return bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>⚠️ Tournament Cancelled:</b> No players joined.</blockquote>`, { parse_mode: 'HTML' });
            }

            let startMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>✅ Lobby Locked!\nGenerating Matchups...</blockquote>`, { parse_mode: 'HTML' });
            gameState.messagesToDelete.push(startMsg.message_id);

            for (let uid in gameState.joinedPlayers) gameState.alivePlayers[uid] = { id: uid, username: gameState.joinedPlayers[uid].username };
            
            setTimeout(() => {
                if (!gameState.isActive) return;
                let t = gameState.gameType;
                if (t === 'minefield') { gameState.mainGameFunc = runMinefieldRound; runMinefieldRound(); }
                else if (t === 'bombtag') { gameState.mainGameFunc = runBombTagRound; runBombTagRound(); }
                else if (t === 'ttt') { gameState.mainGameFunc = runTTTRound; runTTTRound(); }
                else if (t === 'spin') { gameState.mainGameFunc = runSpinRound; runSpinRound(); }
                else if (t === 'typer') { gameState.mainGameFunc = runTyperRound; runTyperRound(); }
                else if (t === 'math' || t === 'kbc') { gameState.mainGameFunc = () => runTriviaRound(t); runTriviaRound(t); }
                else if (t === 'tap') { gameState.mainGameFunc = runTapRound; runTapRound(); }
                else if (t === 'coin') { gameState.mainGameFunc = runCoinRound; runCoinRound(); }
                else if (t === 'reaction') { gameState.mainGameFunc = runReactionRound; runReactionRound(); }
                else { gameState.mainGameFunc = runRPSRound; runRPSRound(); }
            }, 3000);
        } else {
            let c = Object.keys(gameState.joinedPlayers).length;
            try {
                if (currentPrizeImage) await bot.telegram.editMessageCaption(GROUP_CHAT_ID, gameState.lobbyMsgId, null, getTxt(c, timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('🎮 JOIN BRACKET 🎮', 'join_game')]]) });
                else await bot.telegram.editMessageText(GROUP_CHAT_ID, gameState.lobbyMsgId, null, getTxt(c, timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('🎮 JOIN BRACKET 🎮', 'join_game')]]) });
            } catch(e) {} 
        }
    }, 3000); 
}

// ==========================================
// 🛡️ 6. TIE BREAKER PROTOCOLS
// ==========================================
function getDynamicMathQuestion() {
    const type = Math.floor(Math.random() * 3) + 1;
    let correctAns, qText;
    if (type === 1) { 
        let a = Math.floor(Math.random() * 10) + 2; let b = Math.floor(Math.random() * 5) + 2; let c = Math.floor(Math.random() * 15) + 1;
        correctAns = (a * b) - c; qText = `${a} × ${b} - ${c} = ?`;
    } else if (type === 2) { 
        let a = Math.floor(Math.random() * 20) + 10; let b = Math.floor(Math.random() * 5) + 2; let c = Math.floor(Math.random() * 5) + 2;
        correctAns = a + (b * c); qText = `${a} + ${b} × ${c} = ?`;
    } else { 
        let b = Math.floor(Math.random() * 5) + 2; let a = b * (Math.floor(Math.random() * 10) + 2); let c = Math.floor(Math.random() * 20) + 5;
        correctAns = (a / b) + c; qText = `${a} ÷ ${b} + ${c} = ?`;
    }
    let options = [[String(correctAns), `correct`], [String(correctAns+2), `wrong1`], [String(correctAns-3), `wrong2`], [String(correctAns+5), `wrong3`]];
    return { q: qText, opts: options.sort(() => Math.random() - 0.5) };
}

const kbcList = [ 
    { q: "What is the fastest speed a hypercar can reach?", opts: [["330 mph", "correct"], ["300 mph", "w1"], ["250 mph", "w2"], ["350 mph", "w3"]] },
    { q: "How many cylinders does a W16 engine have?", opts: [["16", "correct"], ["12", "w1"], ["8", "w2"], ["20", "w3"]] }
];

function getKBCQuestion() { 
    let qObj = kbcList[Math.floor(Math.random() * kbcList.length)]; 
    return { q: qObj.q, opts: [...qObj.opts].sort(() => Math.random() - 0.5) }; 
}

function getReactionQuestion() {
    const sets = [ 
        ["⎈", ["♜", "▤", "✁", "⎈", "◈", "⛃"]], 
        ["⌬", ["✧", "⨯", "⌬", "♛", "⚜️", "♱"]] 
    ];
    let picked = sets[Math.floor(Math.random() * sets.length)]; 
    let opts = [...picked[1]].sort(() => Math.random() - 0.5);
    return { q: `Find and tap this: ${picked[0]}`, opts: opts.map((emoji, i) => [emoji, emoji === picked[0] ? 'correct' : `w${i}`]) };
}

async function processTieBreakerFlow(winnersList, tiedPairsList, originalGameFunc, gameName) {
    winnersList.forEach(p => gameState.qualifiedPlayers[p.id] = p);
    if (tiedPairsList.length > 0) {
        gameState.currentMatchups = tiedPairsList;
        if (gameState.tieLevel === 0) {
            gameState.tieLevel = 1;
            let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>🔄 STALEMATE DETECTED</b>\nInitiating REMATCH...</blockquote>`, {parse_mode:'HTML'});
            gameState.messagesToDelete.push(msg.message_id); 
            setTimeout(originalGameFunc, 3000);
        } else if (gameState.tieLevel === 1) {
            gameState.tieLevel = 2;
            let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>⚡ SUDDEN DEATH</b>\nStalemate persists!</blockquote>`, {parse_mode:'HTML'});
            gameState.messagesToDelete.push(msg.message_id); 
            setTimeout(runSuddenDeathMath, 3000);
        } else {
            let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>⨯ MUTUAL ELIMINATION</b>\nTied players eliminated.</blockquote>`, {parse_mode:'HTML'});
            gameState.messagesToDelete.push(msg.message_id); 
            gameState.tieLevel = 0;
            gameState.alivePlayers = { ...gameState.qualifiedPlayers }; 
            gameState.qualifiedPlayers = {};
            checkRoundEnd(Object.keys(gameState.alivePlayers).length, null, gameState.mainGameFunc); 
        }
    } else {
        let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>✅ Round Complete!</b> Next round loading...</blockquote>`, {parse_mode:'HTML'});
        gameState.tieLevel = 0; 
        gameState.alivePlayers = { ...gameState.qualifiedPlayers }; 
        gameState.qualifiedPlayers = {};
        checkRoundEnd(Object.keys(gameState.alivePlayers).length, msg, gameState.mainGameFunc);
    }
}

async function runSuddenDeathMath() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    let currentQ = getDynamicMathQuestion(); 
    let timeLeft = 10; 
    gameState.roundStartTime = Date.now();
    let getMsg = (t) => getPremiumLayout('SUDDEN DEATH', gameState.currentRound, getMatchupText(), '⚡', 'Math Duel', currentQ.q, t, "Fastest correct answer wins!", 10);
    let kbOpts = [ [Markup.button.callback(currentQ.opts[0][0], `trivia_${currentQ.opts[0][1]}`), Markup.button.callback(currentQ.opts[1][0], `trivia_${currentQ.opts[1][1]}`)], [Markup.button.callback(currentQ.opts[2][0], `trivia_${currentQ.opts[2][1]}`), Markup.button.callback(currentQ.opts[3][0], `trivia_${currentQ.opts[3][1]}`)] ];
    let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) });
    gameState.messagesToDelete.push(msg.message_id);
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 2; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processSDMathResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); } catch(e){} }
    }, 2000);
}

async function processSDMathResults() {
    let resultText = `<blockquote><b>⚡ 𝐒𝐔𝐃𝐃𝐄𝐍 𝐃𝐄𝐀𝐓𝐇</b>\n──────────────────────\n`;
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, m1 = gameState.clicks[p1.id], m2 = gameState.clicks[p2.id];
        let p1C = m1 && m1.move === 'correct', p2C = m2 && m2.move === 'correct', t1 = m1 ? m1.timestamp : Infinity, t2 = m2 ? m2.timestamp : Infinity;
        if (!p1C && !p2C) { tiedPairs.push(pair); resultText += `⨯ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b>\n`; }
        else if (p1C && !p2C) { winners.push(p1); resultText += `✓ <b>@${cleanHTML(p1.username)}</b> survives\n`; }
        else if (!p1C && p2C) { winners.push(p2); resultText += `✓ <b>@${cleanHTML(p2.username)}</b> survives\n`; }
        else { if (t1 < t2) { winners.push(p1); resultText += `⚡ <b>@${cleanHTML(p1.username)}</b> faster\n`; } else { winners.push(p2); resultText += `⚡ <b>@${cleanHTML(p2.username)}</b> faster\n`; } }
    }
    let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' });
    gameState.messagesToDelete.push(resMsg.message_id); 
    await processTieBreakerFlow(winners, tiedPairs, null, 'MATH'); 
}

// ==========================================
// 🕹️ 7. MASS MULTIPLAYER GAMES 
// ==========================================

async function runTriviaRound(type) {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let currentQ = type === 'math' ? getDynamicMathQuestion() : getKBCQuestion(), 
        timeLeft = gameState.tieLevel > 0 ? 10 : 25; 
    gameState.roundStartTime = Date.now();
    let titleText = type === 'math' ? 'MATH PRODIGY' : 'KBC - KNOWLEDGE TEST', 
        emojiIcon = type === 'math' ? '🧮' : '📚';
    let getMsg = (t) => getPremiumLayout(titleText, gameState.currentRound, getMatchupText(), emojiIcon, 'Question', currentQ.q, t, "Fastest correct answer wins!", timeLeft);
    let kbOpts = [ [Markup.button.callback(currentQ.opts[0][0], `trivia_${currentQ.opts[0][1]}`), Markup.button.callback(currentQ.opts[1][0], `trivia_${currentQ.opts[1][1]}`)], [Markup.button.callback(currentQ.opts[2][0], `trivia_${currentQ.opts[2][1]}`), Markup.button.callback(currentQ.opts[3][0], `trivia_${currentQ.opts[3][1]}`)] ];
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); gameState.messagesToDelete.push(msg.message_id); } catch(e) { return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); process1v1SpeedResults(titleText, () => runTriviaRound(type)); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); } catch(e){} }
    }, 3000);
}

async function runReactionRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let currentQ = getReactionQuestion(), 
        timeLeft = gameState.tieLevel > 0 ? 10 : 25; 
    gameState.roundStartTime = Date.now();
    let getMsg = (t) => getPremiumLayout('REACTION TEST', gameState.currentRound, getMatchupText(), '⚡', 'Find Target', currentQ.q, t, "Quickest fingers win!", timeLeft);
    let kbOpts = [ [Markup.button.callback(currentQ.opts[0][0], `reaction_${currentQ.opts[0][1]}`), Markup.button.callback(currentQ.opts[1][0], `reaction_${currentQ.opts[1][1]}`), Markup.button.callback(currentQ.opts[2][0], `reaction_${currentQ.opts[2][1]}`)], [Markup.button.callback(currentQ.opts[3][0], `reaction_${currentQ.opts[3][1]}`), Markup.button.callback(currentQ.opts[4][0], `reaction_${currentQ.opts[4][1]}`), Markup.button.callback(currentQ.opts[5][0], `reaction_${currentQ.opts[5][1]}`)] ];
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); gameState.messagesToDelete.push(msg.message_id); } catch(e) { return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); process1v1SpeedResults('REACTION', runReactionRound); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); } catch(e){} }
    }, 3000);
}

async function process1v1SpeedResults(title, originalGameFunc) {
    let resultText = `<blockquote><b>𝐑𝐎𝐔𝐍𝐃 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, m1 = gameState.clicks[p1.id], m2 = gameState.clicks[p2.id];
        let p1C = m1 && m1.move === 'correct', p2C = m2 && m2.move === 'correct', t1 = m1 ? m1.timestamp : Infinity, t2 = m2 ? m2.timestamp : Infinity;
        if (!p1C && !p2C) { tiedPairs.push(pair); resultText += `⨯ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b> failed\n`; }
        else if (p1C && !p2C) { winners.push(p1); resultText += `✓ <b>@${cleanHTML(p1.username)}</b> advance\n`; }
        else if (!p1C && p2C) { winners.push(p2); resultText += `✓ <b>@${cleanHTML(p2.username)}</b> advance\n`; }
        else { if (t1 < t2) { winners.push(p1); resultText += `⚡ <b>@${cleanHTML(p1.username)}</b> faster\n`; } else { winners.push(p2); resultText += `⚡ <b>@${cleanHTML(p2.username)}</b> faster\n`; } }
    }
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(resMsg.message_id); await processTieBreakerFlow(winners, tiedPairs, originalGameFunc, title); } catch(e) { endGame(); }
}

async function runSpinRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let timeLeft = gameState.tieLevel > 0 ? 10 : 25;
    let getMsg = (t) => getPremiumLayout('ROULETTE', gameState.currentRound, getMatchupText(), '⎈', 'Lucky Spin', 'Spin to get highest number!', t, "Highest value wins!", timeLeft);
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⎈ SPIN ⎈', 'action_spin')]]) }); gameState.messagesToDelete.push(msg.message_id); } catch(e) { return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processSpinResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⎈ SPIN ⎈', 'action_spin')]]) }); } catch(e){} }
    }, 3000);
}

async function processSpinResults() {
    let resultText = `<blockquote><b>𝐒𝐏𝐈𝐍 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, s1 = gameState.clicks[p1.id]?.roll || 0, s2 = gameState.clicks[p2.id]?.roll || 0;
        if(s1===0 && s2===0) { tiedPairs.push(pair); resultText += `⨯ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b> timeout\n`; }
        else if (s1 > s2) { winners.push(p1); resultText += `✓ <b>@${cleanHTML(p1.username)}</b> [${s1}] > [${s2}]\n`; }
        else if (s2 > s1) { winners.push(p2); resultText += `✓ <b>@${cleanHTML(p2.username)}</b> [${s2}] > [${s1}]\n`; }
        else { tiedPairs.push(pair); resultText += `✧ TIE [${s1}]! <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b>\n`; }
    }
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(resMsg.message_id); await processTieBreakerFlow(winners, tiedPairs, runSpinRound, 'SPIN'); } catch(e) { endGame(); }
}

async function runCoinRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let timeLeft = gameState.tieLevel > 0 ? 10 : 25; 
    gameState.roundStartTime = Date.now();
    let getMsg = (t) => getPremiumLayout('COIN TOSS', gameState.currentRound, getMatchupText(), '⛃', 'Predict Flip', 'Choose Heads or Tails!', t, "Correct prediction wins!", timeLeft);
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⛃ Heads', 'coin_heads'), Markup.button.callback('⛃ Tails', 'coin_tails')]]) }); gameState.messagesToDelete.push(msg.message_id); } catch(e){ return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processCoinResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⛃ Heads', 'coin_heads'), Markup.button.callback('⛃ Tails', 'coin_tails')]]) }); } catch(e){} }
    }, 3000);
}

async function processCoinResults() {
    let flip = Math.random() < 0.5 ? 'heads' : 'tails';
    let resultText = `<blockquote><b>𝐂𝐎𝐈𝐍 𝐅𝐋𝐈𝐏</b>\n──────────────────────\n🎲 Result: <b>${flip.toUpperCase()}</b>\n\n`; 
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, m1 = gameState.clicks[p1.id], m2 = gameState.clicks[p2.id], p1C = m1 && m1.move === flip, p2C = m2 && m2.move === flip, t1 = m1 ? m1.timestamp : Infinity, t2 = m2 ? m2.timestamp : Infinity;
        if (!m1 && !m2) { tiedPairs.push(pair); resultText += `⨯ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b> timeout\n`; }
        else if (p1C && !p2C) { winners.push(p1); resultText += `✓ <b>@${cleanHTML(p1.username)}</b> correct!\n`; }
        else if (!p1C && p2C) { winners.push(p2); resultText += `✓ <b>@${cleanHTML(p2.username)}</b> correct!\n`; }
        else if (p1C && p2C) { if (t1 < t2) { winners.push(p1); resultText += `⚡ <b>@${cleanHTML(p1.username)}</b> faster\n`; } else { winners.push(p2); resultText += `⚡ <b>@${cleanHTML(p2.username)}</b> faster\n`; } } 
        else { tiedPairs.push(pair); resultText += `✧ Both wrong!\n`; }
    }
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(resMsg.message_id); await processTieBreakerFlow(winners, tiedPairs, runCoinRound, 'COIN'); } catch(e) { endGame(); }
}

async function runRPSRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let timeLeft = gameState.tieLevel > 0 ? 10 : 600;  // 10min in seconds
    let getMsg = (t) => getPremiumLayout('ROCK PAPER SCISSORS', gameState.currentRound, getMatchupText(), '♜', 'Choose Your Move', 'Lock in your strategy!', t, "Classic RPS duel!", timeLeft);
    let kbOpts = [[Markup.button.callback('♜ Rock', 'rps_rock'), Markup.button.callback('▤ Paper', 'rps_paper'), Markup.button.callback('✁ Scissors', 'rps_scissors')]];
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); gameState.messagesToDelete.push(msg.message_id); } catch(e){ return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processRPSResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); } catch(e){} }
    }, 3000);
}

async function processRPSResults() {
    let resultText = `<blockquote><b>𝐑𝐏𝐒 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, m1 = gameState.clicks[p1.id]?.move, m2 = gameState.clicks[p2.id]?.move;
        let getE = (m) => m==='rock'?'♜':m==='paper'?'▤':'✁';
        if (!m1 && !m2) { tiedPairs.push(pair); resultText += `⏳ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b> timeout\n`; }
        else if (m1 && !m2) { winners.push(p1); resultText += `✓ <b>@${cleanHTML(p1.username)}</b> wins (timeout)\n`; }
        else if (!m1 && m2) { winners.push(p2); resultText += `✓ <b>@${cleanHTML(p2.username)}</b> wins (timeout)\n`; }
        else {
            if (m1 === m2) { tiedPairs.push(pair); resultText += `✧ TIE: <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b>\n`; } 
            else if ((m1==='rock'&&m2==='scissors')||(m1==='paper'&&m2==='rock')||(m1==='scissors'&&m2==='paper')) { winners.push(p1); resultText += `✓ ${getE(m1)} beats ${getE(m2)} -> <b>@${cleanHTML(p1.username)}</b>\n`; } 
            else { winners.push(p2); resultText += `✓ ${getE(m2)} beats ${getE(m1)} -> <b>@${cleanHTML(p2.username)}</b>\n`; }
        }
    }
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(resMsg.message_id); await processTieBreakerFlow(winners, tiedPairs, runRPSRound, 'RPS'); } catch(e){ endGame(); }
}

async function runMinefieldRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages();
    let pList = Object.values(gameState.alivePlayers), mText = pList.map(p => `⟡ <b>@${cleanHTML(p.username)}</b>`).join('\n');
    let bombs = []; 
    while(bombs.length < 3) { let r = Math.floor(Math.random()*9); if(!bombs.includes(r)) bombs.push(r); }
    let timeLeft = 25; 
    let kbOpts = [];
    for(let i=0; i<9; i+=3) kbOpts.push([Markup.button.callback('◈', `mine_${bombs.includes(i)?'bomb':'safe'}`), Markup.button.callback('◈', `mine_${bombs.includes(i+1)?'bomb':'safe'}`), Markup.button.callback('◈', `mine_${bombs.includes(i+2)?'bomb':'safe'}`)]);
    let getMsg = (t) => getPremiumLayout('MINEFIELD', gameState.currentRound, mText, '🚪', 'Avoid Bombs', '3 hidden threats in 9 tiles. Choose wisely!', t, "Safe tiles advance!", 25);
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); gameState.messagesToDelete.push(msg.message_id); } catch(e){ return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processMinefieldResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard(kbOpts) }); } catch(e){} }
    }, 3000);
}

async function processMinefieldResults() {
    let resultText = `<blockquote><b>𝐌𝐈𝐍𝐄𝐅𝐈𝐄𝐋𝐃 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let nextRoundPlayers = {};
    for (let uid in gameState.alivePlayers) {
        let p = gameState.alivePlayers[uid], act = gameState.clicks[uid];
        if(!act) resultText += `⏳ <b>@${cleanHTML(p.username)}</b>: Timeout (Eliminated)\n`;
        else if(act.move === 'bomb') resultText += `⨯ <b>@${cleanHTML(p.username)}</b>: Hit!!\n`;
        else { nextRoundPlayers[uid] = p; resultText += `✓ <b>@${cleanHTML(p.username)}</b>: Safe!\n`; }
    }
    gameState.alivePlayers = nextRoundPlayers; 
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); checkRoundEnd(Object.keys(gameState.alivePlayers).length, resMsg, runMinefieldRound); } catch(e){ endGame(); }
}

async function runBombTagRound() {
    if (!gameState.isActive) return; 
    gameState.clicks = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    gameState.bombHolders = {}; 
    gameState.matchupPairs = {}; 
    let holdersText = ``;
    gameState.currentMatchups.forEach((pair, idx) => {
        if(pair.length === 2) {
            let startBomb = Math.random() < 0.5 ? pair[0].id : pair[1].id;
            gameState.bombHolders[idx] = startBomb; 
            gameState.matchupPairs[pair[0].id] = { opp: pair[1].id, mId: idx }; 
            gameState.matchupPairs[pair[1].id] = { opp: pair[0].id, mId: idx };
            holdersText += `⟡ ♱ Threat on: <b>@${cleanHTML(startBomb === pair[0].id ? pair[0].username : pair[1].username)}</b>\n`;
        }
    });
    let timeLeft = gameState.tieLevel > 0 ? 10 : 25;
    let getMsg = (t) => getPremiumLayout('BOMB TAG', gameState.currentRound, getMatchupText(), '♱', 'Pass The Bomb', `Transfer threat to survive.\n\n${holdersText}`, t, "One survivor per match!", timeLeft);
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('♱ PASS ♱', 'action_pass_bomb')]]) }); gameState.messagesToDelete.push(msg.message_id); } catch(e){ return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processBombTagResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('♱ PASS ♱', 'action_pass_bomb')]]) }); } catch(e){} }
    }, 3000);
}

async function processBombTagResults() {
    let resultText = `<blockquote><b>𝐁𝐎𝐌𝐁 𝐓𝐀𝐆 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let nextRoundPlayers = {};
    for (let i=0; i<gameState.currentMatchups.length; i++) {
        let pair = gameState.currentMatchups[i]; 
        if (pair.length === 1) { nextRoundPlayers[pair[0].id] = pair[0]; resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let loserId = gameState.bombHolders[i], winner = pair[0].id === loserId ? pair[1] : pair[0], loser = pair[0].id === loserId ? pair[0] : pair[1];
        nextRoundPlayers[winner.id] = winner; 
        resultText += `⨯ <b>@${cleanHTML(loser.username)}</b> eliminated ➜ ✓ <b>@${cleanHTML(winner.username)}</b> survives\n`;
    }
    gameState.alivePlayers = nextRoundPlayers; 
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); checkRoundEnd(Object.keys(gameState.alivePlayers).length, resMsg, runBombTagRound); } catch(e){ endGame(); }
}

async function runTapRound() {
    if (!gameState.isActive) return; 
    gameState.tapCounts = {}; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    let timeLeft = gameState.tieLevel > 0 ? 10 : 25; 
    gameState.roundStartTime = Date.now();
    let getMsg = (t) => getPremiumLayout('APM TEST', gameState.currentRound, getMatchupText(), '⌘', 'Spam Clicks', 'Tap as fast as you can!', t, 'Highest APM dominates!', timeLeft);
    
    let msg;
    try { msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⌘ TAP ⌘', 'tap_action')]]) }); gameState.messagesToDelete.push(msg.message_id); } catch(e) { return endGame(); }
    
    gameState.roundInterval = setInterval(async () => {
        timeLeft -= 3; 
        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        if (timeLeft <= 0) { clearInterval(gameState.roundInterval); await clearOldMessages(); processTapResults(); } 
        else { try { await bot.telegram.editMessageText(GROUP_CHAT_ID, msg.message_id, null, getMsg(timeLeft), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⌘ TAP ⌘', 'tap_action')]]) }); } catch(e){} }
    }, 3000);
}

async function processTapResults() {
    let resultText = `<blockquote><b>𝐀𝐏𝐌 𝐓𝐄𝐒𝐓 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let winners = [], tiedPairs = [];
    for (let pair of gameState.currentMatchups) {
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        let [p1, p2] = pair, t1 = gameState.tapCounts[p1.id] || 0, t2 = gameState.tapCounts[p2.id] || 0;
        if (t1 === 0 && t2 === 0) { tiedPairs.push(pair); resultText += `⨯ <b>@${cleanHTML(p1.username)}  ⨯  @${cleanHTML(p2.username)}</b>: No input\n`; }
        else if (t1 > t2) { winners.push(p1); resultText += `⚡ <b>@${cleanHTML(p1.username)}</b> [${t1} taps] > [${t2}]\n`; }
        else if (t2 > t1) { winners.push(p2); resultText += `⚡ <b>@${cleanHTML(p2.username)}</b> [${t2} taps] > [${t1}]\n`; }
        else { tiedPairs.push(pair); resultText += `✧ TIE [${t1} taps]!\n`; }
    }
    try { let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(resMsg.message_id); await processTieBreakerFlow(winners, tiedPairs, runTapRound, 'TAP'); } catch(e){ endGame(); }
}

// ==========================================
// 🕹️ 8. THE BULLETPROOF TTT ENGINE
// ==========================================
function buildGhostGrid(board, mId) {
    let getC = (i) => board[i] === null ? '⠀' : board[i]; 
    return Markup.inlineKeyboard([ [Markup.button.callback(getC(0), `ttt_${mId}_0`), Markup.button.callback(getC(1), `ttt_${mId}_1`), Markup.button.callback(getC(2), `ttt_${mId}_2`)], [Markup.button.callback(getC(3), `ttt_${mId}_3`), Markup.button.callback(getC(4), `ttt_${mId}_4`), Markup.button.callback(getC(5), `ttt_${mId}_5`)], [Markup.button.callback(getC(6), `ttt_${mId}_6`), Markup.button.callback(getC(7), `ttt_${mId}_7`), Markup.button.callback(getC(8), `ttt_${mId}_8`)] ]);
}

const checkTTTWin = (b, p) => [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].some(l => b[l[0]]===p && b[l[1]]===p && b[l[2]]===p);

async function runTTTRound() {
    if (!gameState.isActive) return; 
    await clearOldMessages(); 
    if (gameState.tieLevel === 0) gameState.currentMatchups = generateMatchups();
    gameState.tttBoards = {}; 
    let modeText = gameState.tieLevel === 1 ? "🔄 REMATCH" : `ROUND ${gameState.currentRound}`;
    
    let headMsg;
    try { headMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄</b>\n──────────────────────\n⚔️ <b>1v1 Battle — ${modeText}</b>\n\n⏳ <b>1800 Seconds</b> per match. Move within time or lose!</blockquote>`, { parse_mode: 'HTML' }); gameState.messagesToDelete.push(headMsg.message_id); } catch(e) { return endGame(); }

    for (let i = 0; i < gameState.currentMatchups.length; i++) {
        let pair = gameState.currentMatchups[i]; 
        if(pair.length === 1) continue; 
        gameState.tttBoards[i] = { board: Array(9).fill(null), turn: pair[0].id, p1: pair[0], p2: pair[1], msgId: null, winner: null, draw: false, afk: false, lastMoveTime: Date.now() };
        try { 
            let textMsg = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐀𝐂𝐓𝐈𝐕𝐄</b>\n──────────────────────\n✕   <b>@${cleanHTML(pair[0].username)}</b>\n◯   <b>@${cleanHTML(pair[1].username)}</b>\n\n⚡ Waiting for @${cleanHTML(pair[0].username)}\n⏱️ <i>1800 seconds remaining</i></blockquote>`; 
            let msg = await bot.telegram.sendMessage(GROUP_CHAT_ID, textMsg, { parse_mode: 'HTML', ...buildGhostGrid(gameState.tttBoards[i].board, i) }); 
            gameState.tttBoards[i].msgId = msg.message_id; 
            gameState.messagesToDelete.push(msg.message_id); 
            await delay(300); 
        } catch(e) {}
    }

    gameState.roundInterval = setInterval(async () => {
        let allMatchesResolved = true;
        let now = Date.now();
        
        for(let i in gameState.tttBoards) {
            let b = gameState.tttBoards[i];
            if(!b.winner && !b.draw) {
                if(now - b.lastMoveTime > 1800000) { 
                    b.afk = true;
                    b.winner = (b.turn === b.p1.id) ? b.p2 : b.p1;
                    let loseUname = (b.turn === b.p1.id) ? b.p1.username : b.p2.username;
                    let winText = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐂𝐎𝐍𝐂𝐋𝐔𝐃𝐄𝐃</b>\n──────────────────────\n⏳ @${cleanHTML(loseUname)} AFK!\n✓ <b>Victor:</b> @${cleanHTML(b.winner.username)}</blockquote>`;
                    try { await bot.telegram.editMessageText(GROUP_CHAT_ID, b.msgId, null, winText, { parse_mode: 'HTML', ...buildGhostGrid(b.board, i) }); } catch(e) {}
                } else {
                    allMatchesResolved = false;
                }
            }
        }

        if (!gameState.isActive) return clearInterval(gameState.roundInterval);
        
        if (allMatchesResolved) { 
            clearInterval(gameState.roundInterval); 
            await delay(4000); 
            await clearOldMessages(); 
            processTTTResults(); 
        }
    }, 2000); 
}

async function processTTTResults() {
    let resultText = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐑𝐄𝐒𝐔𝐋𝐓𝐒</b>\n──────────────────────\n`; 
    let winners = [], tiedPairs = [];
    for (let i=0; i<gameState.currentMatchups.length; i++) {
        let pair = gameState.currentMatchups[i]; 
        if (pair.length === 1) { winners.push(pair[0]); resultText += `⟡ <b>@${cleanHTML(pair[0].username)}</b> (Auto)\n`; continue; }
        
        let bInfo = gameState.tttBoards[i];
        if (bInfo && bInfo.winner) { 
            winners.push(bInfo.winner); 
            if(bInfo.afk) {
                let loser = (bInfo.winner.id === pair[0].id) ? pair[1] : pair[0];
                resultText += `⏳ <b>@${cleanHTML(loser.username)}</b> AFK -> ✓ <b>@${cleanHTML(bInfo.winner.username)}</b>\n`; 
            } else {
                resultText += `✓ <b>@${cleanHTML(bInfo.winner.username)}</b> Victory!\n`; 
            }
        } else if (bInfo && bInfo.draw) { 
            tiedPairs.push(pair); 
            resultText += `✧ <b>@${cleanHTML(pair[0].username)}  ⨯  @${cleanHTML(pair[1].username)}</b> Draw!\n`; 
        }
    }
    try {
        let resMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, resultText + `</blockquote>`, { parse_mode: 'HTML' });
        gameState.messagesToDelete.push(resMsg.message_id); 
        await processTieBreakerFlow(winners, tiedPairs, runTTTRound, 'TTT');
    } catch (e) { endGame(); }
}

bot.action(/^ttt_(\d+)_(\d+)$/, async (ctx) => {
    try {
        if (!gameState.isActive || gameState.gameType !== 'ttt') return ctx.answerCbQuery().catch(()=>{});
        let mId = ctx.match[1], idx = parseInt(ctx.match[2]), uid = String(ctx.from.id); 
        let boardObj = gameState.tttBoards[mId];
        
        if (!boardObj || boardObj.winner || boardObj.draw) return ctx.answerCbQuery().catch(()=>{});
        if (boardObj.turn !== uid) return ctx.answerCbQuery('⚡ Not your turn!', { show_alert: true }).catch(()=>{});
        if (boardObj.board[idx] !== null) return ctx.answerCbQuery('⚠️ Cell taken!', { show_alert: true }).catch(()=>{});
        
        let symbol = (uid === boardObj.p1.id) ? '✕' : '◯'; 
        let testBoard = [...boardObj.board];
        testBoard[idx] = symbol;
        
        let isWin = checkTTTWin(testBoard, symbol);
        let isDraw = !isWin && !testBoard.includes(null);
        let newTurn = (uid === boardObj.p1.id) ? boardObj.p2.id : boardObj.p1.id;
        let nextUname = (uid === boardObj.p1.id) ? boardObj.p2.username : boardObj.p1.username;
        
        let textMsg = "";
        if (isWin) {
            textMsg = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐂𝐎𝐍𝐂𝐋𝐔𝐃𝐄𝐃</b>\n──────────────────────\n✓ <b>Victor:</b> @${cleanHTML(ctx.from.username || ctx.from.first_name)}</blockquote>`;
        } else if (isDraw) {
            textMsg = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐃𝐑𝐀𝐖</b>\n──────────────────────\n✧ Match locked in draw.</blockquote>`;
        } else {
            textMsg = `<blockquote><b>𝐓𝐈𝐂 𝐓𝐀𝐂 𝐓𝐎𝐄 𝐀𝐂𝐓𝐈𝐕𝐄</b>\n──────────────────────\n✕   <b>@${cleanHTML(boardObj.p1.username)}</b>\n◯   <b>@${cleanHTML(boardObj.p2.username)}</b>\n\n⚡ Awaiting @${cleanHTML(nextUname)}\n⏱️ <i>1800 seconds remaining</i></blockquote>`;
        }
        
        try {
            await bot.telegram.editMessageText(GROUP_CHAT_ID, boardObj.msgId, null, textMsg, { parse_mode: 'HTML', ...buildGhostGrid(testBoard, mId) });
            boardObj.board[idx] = symbol;
            boardObj.lastMoveTime = Date.now();
            
            if (isWin) {
                boardObj.winner = (uid === boardObj.p1.id) ? boardObj.p1 : boardObj.p2;
                ctx.answerCbQuery('👑 Victory!').catch(()=>{});
            } else if (isDraw) {
                boardObj.draw = true;
                ctx.answerCbQuery('Grid full. Draw.').catch(()=>{});
            } else {
                boardObj.turn = newTurn;
                ctx.answerCbQuery('Move accepted.').catch(()=>{});
            }
        } catch (editError) {
            ctx.answerCbQuery('⚠️ Error. Try again.', { show_alert: true }).catch(()=>{});
        }
    } catch(e) {}
});

// ==========================================
// 👑 9. CHAMPION PROTOCOL (DM & PIN)
// ==========================================
function checkRoundEnd(activeCount, resMsg, nextFunc) {
    if (activeCount === 1) announceWinner(Object.keys(gameState.alivePlayers)[0], gameState.alivePlayers[Object.keys(gameState.alivePlayers)[0]].username, resMsg);
    else if (activeCount === 0) { 
        bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote>⚠️ <b>No Survivors!</b> Tournament ended.</blockquote>`, { parse_mode: 'HTML' }).catch(()=>{}); 
        endGame(); 
    }
    else { gameState.currentRound++; if (resMsg) gameState.messagesToDelete.push(resMsg.message_id); setTimeout(nextFunc, 3000); }
}

async function announceWinner(userId, username, oldResMsg) {
    await clearOldMessages(); 
    if(oldResMsg) try { await bot.telegram.deleteMessage(GROUP_CHAT_ID, oldResMsg.message_id); } catch(e){}
    let hackMsg;
    try { hackMsg = await bot.telegram.sendMessage(GROUP_CHAT_ID, `<blockquote>[ ▓▓▓░░░ ] ⏳ <b>Decrypting Champion...</b></blockquote>`, { parse_mode: 'HTML' }); } catch(e){ return endGame(); }
    
    await delay(2000);
    try { await UserStats.updateMany({ id: { $in: Object.keys(gameState.joinedPlayers).filter(id => id !== userId) } }, { $set: { streak: 0 } }); } catch(e) {}
    
    let stats = { streak: 1 };
    try { stats = await UserStats.findOneAndUpdate({ id: userId }, { $set: { username: username }, $inc: { wins: 1, streak: 1 } }, { upsert: true, new: true }); } catch(e){}
    
    const dynastyTitle = getDynastyTitle(stats.streak); 
    let titleString = dynastyTitle ? `\n🏅 <b>Title:</b> ${dynastyTitle}` : "";

    const acc = await RewardAccount.findOneAndDelete(); 
    let winnerText = "";
    if (acc) {
        try {
            let comboText = `ID: <code>${acc.id}</code>\nPass: <code>${acc.pass}</code>`;
            let dmReceipt = `<blockquote><b>🎉 𝐓𝐎𝐔𝐑𝐍𝐀𝐌𝐄𝐍𝐓 𝐖𝐈𝐍𝐍𝐄𝐑</b>\n──────────────────────\n⟡ <b>Player:</b> @${cleanHTML(username)}\n⟡ <b>Prize:</b> ${acc.prizeName}\n\n[ 🔑 𝐀𝐜𝐜𝐞𝐬𝐬 𝐃𝐞𝐭𝐚𝐢𝐥𝐬 ]\n${comboText}\n\n🎮 Enjoy your victory reward!</blockquote>`;
            await bot.telegram.sendMessage(userId, dmReceipt, { parse_mode: 'HTML' });
            winnerText = `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐓𝐎𝐔𝐑𝐍𝐀𝐌𝐄𝐍𝐓 𝐂𝐎𝐍𝐂𝐋𝐔𝐃𝐄𝐃</b>\n──────────────────────\n♛ <b>@${cleanHTML(username)}</b>${titleString}\n\n✅ <b>Status:</b> Prize sent via DM.\n<i>Championship Secured!</i></blockquote>`;
        } catch (error) { 
            winnerText = `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐂𝐇𝐀𝐌𝐏𝐈𝐎𝐍!</b>\n──────────────────────\n♛ <b>@${cleanHTML(username)}</b>${titleString}\n\n⚠️ <b>Note:</b> Send /start in bot DM to claim prize.</blockquote>`; 
            await new RewardAccount({ id: acc.id, pass: acc.pass, prizeName: acc.prizeName }).save();
        }
    } else { winnerText = `<blockquote><b>𝐓 𝐍 𝐍 𝐑   •   𝐂𝐇𝐀𝐌𝐏𝐈𝐎𝐍!</b>\n──────────────────────\n♛ <b>@${cleanHTML(username)}</b>${titleString}\n\n⚠️ <b>Alert:</b> Vault depleted. Admin restock needed.</blockquote>`; }

    try { let finalWinMsg = await bot.telegram.editMessageText(GROUP_CHAT_ID, hackMsg.message_id, null, winnerText, { parse_mode: 'HTML' }); await bot.telegram.pinChatMessage(GROUP_CHAT_ID, finalWinMsg.message_id, { disable_notification: true }); } catch(e){} 
    endGame();
}

function endGame() {
    gameState.isActive = false; 
    if (gameState.roundInterval) clearInterval(gameState.roundInterval);
    try { bot.telegram.setChatPermissions(GROUP_CHAT_ID, { can_send_messages: true }); } catch (e) {}
}

// ==========================================
// 👆 10. ACTION HANDLERS (CLICKS)
// ==========================================
bot.action('join_game', async (ctx) => {
    try {
        if (!gameState.isJoining) return ctx.answerCbQuery('Lobby locked!', { show_alert: true }).catch(()=>{});
        let uid = String(ctx.from.id), uname = ctx.from.username || ctx.from.first_name;
        await UserStats.findOneAndUpdate({ id: uid }, { $set: { username: uname } }, { upsert: true }).catch(()=>{});
        if (!gameState.joinedPlayers[uid]) { gameState.joinedPlayers[uid] = { username: uname }; await ctx.answerCbQuery('✅ Joined!').catch(()=>{}); } 
        else { await ctx.answerCbQuery('⚠️ Already joined!', { show_alert: true }).catch(()=>{}); }
    } catch(e) {}
});

bot.action('action_join_drop', async (ctx) => {
    try {
        if (!dropState.isActive) return ctx.answerCbQuery('⚠️ Drop closed!', { show_alert: true }).catch(()=>{});
        let uid = String(ctx.from.id);
        
        if (!dropState.joinedUsers[uid]) { 
            dropState.joinedUsers[uid] = ctx.from.username || ctx.from.first_name; 
            await ctx.answerCbQuery('✅ Registered!').catch(()=>{}); 
            
            try {
                let opts = { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⟡ JOIN DROP ⟡', 'action_join_drop')]]) };
                if (currentPrizeImage) await bot.telegram.editMessageCaption(GROUP_CHAT_ID, dropState.msgId, null, dropState.getText(), opts);
                else await bot.telegram.editMessageText(GROUP_CHAT_ID, dropState.msgId, null, dropState.getText(), opts);
            } catch(e) {} 
        } 
        else { await ctx.answerCbQuery('⚠️ Already registered!', { show_alert: true }).catch(()=>{}); }
    } catch(e) {}
});

bot.action(/^(trivia|reaction|rps|coin|mine)_(.+)/, async (ctx) => {
    try {
        if (!gameState.isActive || gameState.isJoining) return ctx.answerCbQuery('Stand by.').catch(()=>{});
        let uid = String(ctx.from.id); 
        let isAlive = !!gameState.alivePlayers[uid];
        let isInMatchup = Array.isArray(gameState.currentMatchups) && gameState.currentMatchups.some(m => m.some(p => p.id === uid));
        if (!isAlive && !isInMatchup) return ctx.answerCbQuery('❌ Access Denied.', { show_alert: true }).catch(()=>{});
        if (!gameState.clicks[uid]) { gameState.clicks[uid] = { username: ctx.from.username || ctx.from.first_name, move: ctx.match[2], timestamp: Date.now() }; await ctx.answerCbQuery('✅ Locked!').catch(()=>{}); } 
        else { await ctx.answerCbQuery('Already submitted!', { show_alert: true }).catch(()=>{}); }
    } catch(e) {}
});

bot.action('tap_action', async (ctx) => {
    try {
        if (!gameState.isActive || gameState.gameType !== 'tap') return ctx.answerCbQuery().catch(()=>{});
        let uid = String(ctx.from.id); 
        let isAlive = !!gameState.alivePlayers[uid]; 
        let isInMatchup = Array.isArray(gameState.currentMatchups) && gameState.currentMatchups.some(m => m.some(p => p.id === uid));
        if (!isAlive && !isInMatchup) return ctx.answerCbQuery('❌ Access Denied.', { show_alert: true }).catch(()=>{});
        if (!gameState.tapCounts) gameState.tapCounts = {}; 
        if (!gameState.tapCounts[uid]) gameState.tapCounts[uid] = 0; 
        gameState.tapCounts[uid]++;
        let elapsed = Math.max(1, (Date.now() - gameState.roundStartTime) / 1000); 
        await ctx.answerCbQuery(`⚡ ${(gameState.tapCounts[uid] / elapsed).toFixed(1)} taps/sec`).catch(()=>{}); 
    } catch (e) {}
});

bot.action('action_spin', async (ctx) => {
    try {
        if (!gameState.isActive || gameState.gameType !== 'spin') return ctx.answerCbQuery().catch(()=>{});
        let uid = String(ctx.from.id); 
        let isAlive = !!gameState.alivePlayers[uid]; 
        let isInMatchup = Array.isArray(gameState.currentMatchups) && gameState.currentMatchups.some(m => m.some(p => p.id === uid));
        if (!isAlive && !isInMatchup) return ctx.answerCbQuery('❌ Access Denied.', { show_alert: true }).catch(()=>{});
        if (!gameState.clicks[uid]) { let roll = Math.floor(Math.random() * 1000) + 1; gameState.clicks[uid] = { roll: roll }; await ctx.answerCbQuery(`⎈ Result: ${roll}!`, { show_alert: true }).catch(()=>{}); } 
        else { await ctx.answerCbQuery('Already spun!', { show_alert: true }).catch(()=>{}); }
    } catch(e) {}
});

bot.action('action_pass_bomb', async (ctx) => {
    try {
        if (!gameState.isActive || gameState.gameType !== 'bombtag') return ctx.answerCbQuery().catch(()=>{});
        let uid = String(ctx.from.id), matchInfo = gameState.matchupPairs[uid];
        if (!matchInfo) return ctx.answerCbQuery('❌ Access Denied.').catch(()=>{});
        if (gameState.bombHolders[matchInfo.mId] === uid) { gameState.bombHolders[matchInfo.mId] = matchInfo.opp; await ctx.answerCbQuery('♱ Passed!', { show_alert: true }).catch(()=>{}); } 
        else { await ctx.answerCbQuery('🛡️ You don\'t hold the bomb!', { show_alert: true }).catch(()=>{}); }
    } catch(e) {}
});

bot.telegram.setMyCommands([
    { command: 'start', description: '🎮 Admin Panel' }, 
    { command: 'drop', description: '🎁 Mega Drop' },
    { command: 'top', description: '🏆 Leaderboard' },
    { command: 'stats', description: '📊 Stats' }, 
    { command: 'check', description: '📦 Vault' },
    { command: 'add', description: '➕ Add Account' }, 
    { command: 'bulkadd', description: '📦 Bulk Add' }, 
    { command: 'clear_vault', description: '🚨 Clear Vault' }, 
    { command: 'set_reward', description: '🎁 Set Prize' }, 
    { command: 'set_image', description: '🖼️ Set Image' }, 
    { command: 'remove_image', description: '🗑️ Remove Image' }, 
    { command: 'cancel', description: '🛑 Abort Game' }
]);

bot.launch();
console.log('🤖 TNNR TOURNAMENT ENGINE V1.0 ACTIVE! 🚀');
