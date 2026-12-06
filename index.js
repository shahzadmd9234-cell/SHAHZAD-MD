// index.js - Ultimate Bulletproof Code (Play Multi-API + VV Fixed)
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
            // PLAY COMMAND (MULTI-API FALLBACK)
            // ==========================================
            if (command === 'play' || command === 'song') {
                if (!q) return sock.sendMessage(mSms.chat, { text: `*Please provide a song name!*\nExample: ${prefix}play pasoori` }, { quoted: mSms });
                
                await sock.sendMessage(mSms.chat, { text: '🔍 *Searching...*' }, { quoted: mSms });
                try {
                    const search = await yts(q);
                    const video = search.videos[0];
                    if (!video) return sock.sendMessage(mSms.chat, { text: '❌ *Song not found!*' }, { quoted: mSms });

                    const caption = `*🎵 Title:* ${video.title}\n*⏱️ Duration:* ${video.timestamp}\n\n*Powered by ${BOT_NAME}*\n\n*🔗 Join Channel:* ${CHANNEL_LINK}`;
                    await sock.sendMessage(mSms.chat, { image: { url: video.thumbnail }, caption: caption }, { quoted: mSms });
                    
                    await sock.sendMessage(mSms.chat, { text: '⏳ *Downloading Audio...* (Please wait)' }, { quoted: mSms });
                    
                    // Multi-API Try Logic
                    let audioUrl = null;
                    const apis = [
                        `https://api.vreden.my.id/api/ytmp3?url=${encodeURIComponent(video.url)}`,
                        `https://api.rifza.my.id/downloader/ytmp3?url=${encodeURIComponent(video.url)}`,
                        `https://api.zenkey.my.id/download/ytmp3?url=${encodeURIComponent(video.url)}`
                    ];

                    for (const api of apis) {
                        try {
                            const res = await axios.get(api, { timeout: 10000 });
                            if (res.data?.result?.download?.url) { audioUrl = res.data.result.download.url; break; }
                            else if (res.data?.result?.url) { audioUrl = res.data.result.url; break; }
                            else if (res.data?.data?.url) { audioUrl = res.data.data.url; break; }
                        } catch (err) { continue; } // Agar API fail ho toh agli try karo
                    }
                    
                    if (audioUrl) {
                        await sock.sendMessage(mSms.chat, { 
                            audio: { url: audioUrl }, 
                            mimetype: 'audio/mp4', 
                            fileName: `${video.title}.mp3` 
                        }, { quoted: mSms });
                    } else {
                        throw new Error("All APIs failed");
                    }

                } catch (e) {
                    console.error("Play Error:", e.message);
                    await sock.sendMessage(mSms.chat, { text: '❌ *Error:* YouTube ne sab APIs block kar di hain. Thori der baad try karein.' }, { quoted: mSms });
                }
            }

            // ==========================================
            // VV COMMAND (Fixed for normal & view-once)
            // ==========================================
            if (command === 'vv') {
                let quotedMsg = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
                
                if (!quotedMsg) {
                    return sock.sendMessage(mSms.chat, { text: '❌ Please reply to a View Once, Photo, or Video message with .vv' }, { quoted: mSms });
                }

                // View Once / Ephemeral unwrap
                if (quotedMsg.ephemeralMessage) quotedMsg = quotedMsg.ephemeralMessage.message;
                if (quotedMsg.viewOnceMessageV2) quotedMsg = quotedMsg.viewOnceMessageV2.message;
                if (quotedMsg.viewOnceMessage) quotedMsg = quotedMsg.viewOnceMessage.message;

                const mtype = getContentType(quotedMsg);

                if (!['imageMessage', 'videoMessage'].includes(mtype)) {
                    return sock.sendMessage(mSms.chat, { text: `❌ Aapne jo message reply kiya hai woh photo ya video nahi hai.` }, { quoted: mSms });
                }

                try {
                    await sock.sendMessage(mSms.chat, { text: '⏳ *Downloading media...*' }, { quoted: mSms });
                    
                    const stream = await downloadContentFromMessage(quotedMsg[mtype], mtype.replace('Message', ''));
                    let buffer = Buffer.from([]);
                    for await(const chunk of stream) {
                        buffer = Buffer.concat([buffer, chunk]);
                    }
                    
                    const caption = `*Here is your media!*\n\n*Powered by ${BOT_NAME}*\n\n*🔗 Join Channel:* ${CHANNEL_LINK}`;
                    
                    if (mtype === 'imageMessage') {
                        await sock.sendMessage(mSms.chat, { image: buffer, caption: caption }, { quoted: mSms });
                    } else if (mtype === 'videoMessage') {
                        await sock.sendMessage(mSms.chat, { video: buffer, caption: caption }, { quoted: mSms });
                    }
                } catch (e) {
                    console.error("VV Error:", e.message);
                    await sock.sendMessage(mSms.chat, { text: `❌ *Error:* Media download nahi ho saki.` }, { quoted: mSms });
                }
            }

        } catch (err) {
            console.error("Message Handler Error:", err);
        }
    });
}

startBot();
