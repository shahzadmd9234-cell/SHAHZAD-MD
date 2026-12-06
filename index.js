// index.js - Final Absolute Fix (Custom VV + Fast API for Play)
import makeWASocket, { useMultiFileAuthState, DisconnectReason, downloadContentFromMessage, getContentType } from '@whiskeysockets/baileys';
import pino from 'pino';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import yts from 'yt-search';
import config from './config.js';
import { sms } from './lib/handler.js';
import { addConnectionFunctions } from './lib/connection.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const BOT_NAME = 'SHAZI-XMD';
const CHANNEL_LINK = 'https://whatsapp.com/channel/0029Vb5tqOg11ulWou7nCZ0O';

const app = express();
let sock = null;

// ==========================================
// 1. WEB SERVER (Website aur Pairing Code)
// ==========================================
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'lib', 'main.html'));
});

app.get('/code', async (req, res) => {
    const number = req.query.number;
    if (!number) return res.json({ code: 'Number required' });
    if (!sock) return res.json({ code: 'Bot is starting, please wait...' });

    try {
        let code = await sock.requestPairingCode(number);
        code = code?.match(/.{1,4}/g)?.join("-") || code;
        res.json({ code: code });
    } catch (err) {
        console.log("Pair Code Error:", err);
        res.json({ code: 'Failed to generate code' });
    }
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Website is running on port ${PORT}`);
});

// ==========================================
// 2. WHATSAPP BOT CONNECTION
// ==========================================
async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    
    sock = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: state,
        browser: ["Ubuntu", "Chrome", "20.0.04"]
    });

    await addConnectionFunctions(sock);

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log(`\n✅ ${BOT_NAME} Connected Successfully!\n`);
        }
    });

    // ==========================================
    // 3. MESSAGE HANDLER & COMMANDS
    // ==========================================
    sock.ev.on('messages.upsert', async (m) => {
        try {
            const msg = m.messages[0];
            if (!msg.message) return;

            const mSms = sms(sock, msg, state);
            const text = (mSms.body || '').toLowerCase();
            const prefix = config.PREFIX || '.';

            if (!text.startsWith(prefix)) return;

            const command = text.slice(prefix.length).trim().split(/ +/).shift();
            const args = text.slice(prefix.length).trim().split(/ +/).slice(1);
            const q = args.join(' ');

            // ==========================================
            // MENU COMMAND
            // ==========================================
            if (command === 'menu') {
                const menuText = `*╭────⬡ ${BOT_NAME} ⬡────*\n\n` +
                                 `*╰▢ 👤 Owner:* ${config.OWNER_NAME}\n` +
                                 `*╰▢ 🚀 Mode:* ${config.MODE}\n` +
                                 `*╰▢ 🔑 Prefix:* ${prefix}\n\n` +
                                 `*📌 AVAILABLE COMMANDS:*\n` +
                                 `*├▢ ${prefix}play [song name]*\n` +
                                 `*├▢ ${prefix}vv [reply to view-once]*\n` +
                                 `*╰▢ ${prefix}menu*\n\n` +
                                 `*🔗 Join Channel:* ${CHANNEL_LINK}`;
                
                await sock.sendMessage(mSms.chat, { 
                    image: { url: config.BOT_IMAGE }, 
                    caption: menuText,
                    contextInfo: {
                        forwardingScore: 999,
                        isForwarded: true,
                        forwardedNewsletterMessageInfo: {
                            newsletterJid: config.NEWSLETTER_JID,
                            newsletterName: config.NEWSLETTER_NAME || 'SHAHZAD MD',
                            serverMessageId: 143
                        }
                    }
                }, { quoted: mSms });
            }

            // ==========================================
            // PLAY COMMAND (New API)
            // ==========================================
            if (command === 'play' || command === 'song') {
                if (!q) return sock.sendMessage(mSms.chat, { text: `*Please provide a song name!*` }, { quoted: mSms });
                
                await sock.sendMessage(mSms.chat, { text: '🔍 *Searching...*' }, { quoted: mSms });
                try {
                    const search = await yts(q);
                    const video = search.videos[0];
                    if (!video) return sock.sendMessage(mSms.chat, { text: '❌ *Song not found!*' }, { quoted: mSms });

                    const caption = `*🎵 Title:* ${video.title}\n*⏱️ Duration:* ${video.timestamp}\n\n*Powered by ${BOT_NAME}*`;
                    await sock.sendMessage(mSms.chat, { image: { url: video.thumbnail }, caption: caption }, { quoted: mSms });
                    
                    await sock.sendMessage(mSms.chat, { text: '⏳ *Downloading...*' }, { quoted: mSms });
                    
                    // Nayi API (Yeh Heroku par kaam karti hai)
                    const apiUrl = `https://api.ryzendesu.vip/api/downloader/ytmp3?url=${encodeURIComponent(video.url)}`;
                    const response = await axios.get(apiUrl);
                    
                    if (response.data && response.data.url) {
                        await sock.sendMessage(mSms.chat, { 
                            audio: { url: response.data.url }, 
                            mimetype: 'audio/mp4', 
                            fileName: `${video.title}.mp3` 
                        }, { quoted: mSms });
                    } else {
                        throw new Error("API Error");
                    }

                } catch (e) {
                    console.error(e);
                    await sock.sendMessage(mSms.chat, { text: '❌ *YouTube Block:* Heroku par YouTube block hai. Koyeb par shift karein.' }, { quoted: mSms });
                }
            }

            // ==========================================
            // VV COMMAND (100% Custom Reliable Logic)
            // ==========================================
            if (command === 'vv') {
                let quotedMsg = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                
                if (!quotedMsg) {
                    return sock.sendMessage(mSms.chat, { text: '❌ Please reply to a Photo, Video, or View-Once message.' }, { quoted: mSms });
                }

                // Media Type Detect karein (View once handle karta hai)
                let mtype = getContentType(quotedMsg);
                
                if (mtype === 'viewOnceMessageV2') {
                    quotedMsg = quotedMsg.viewOnceMessageV2.message;
                    mtype = getContentType(quotedMsg);
                } else if (mtype === 'viewOnceMessage') {
                    quotedMsg = quotedMsg.viewOnceMessage.message;
                    mtype = getContentType(quotedMsg);
                }

                if (mtype !== 'imageMessage' && mtype !== 'videoMessage') {
                    return sock.sendMessage(mSms.chat, { text: `❌ Yeh photo ya video nahi hai. (Type: ${mtype})` }, { quoted: mSms });
                }

                try {
                    await sock.sendMessage(mSms.chat, { text: '⏳ *Downloading media...*' }, { quoted: mSms });
                    
                    // Direct Baileys Downloader
                    const stream = await downloadContentFromMessage(quotedMsg[mtype], mtype.replace('Message', ''));
                    let buffer = Buffer.from([]);
                    for await(const chunk of stream) {
                        buffer = Buffer.concat([buffer, chunk]);
                    }
                    
                    const caption = `*Here is your media!*\n\n*Powered by ${BOT_NAME}*`;
                    
                    if (mtype === 'imageMessage') {
                        await sock.sendMessage(mSms.chat, { image: buffer, caption: caption }, { quoted: mSms });
                    } else if (mtype === 'videoMessage') {
                        await sock.sendMessage(mSms.chat, { video: buffer, caption: caption }, { quoted: mSms });
                    }
                } catch (e) {
                    console.error("VV Download Error:", e);
                    await sock.sendMessage(mSms.chat, { text: `❌ *Download Failed:* Media expire ho chuki hai ya delete ho gayi hai.` }, { quoted: mSms });
                }
            }

        } catch (err) {
            console.error("Message Handler Error:", err);
        }
    });
}

startBot();
