// index.js - Final Working Code (Play API + VV Fixed)
import makeWASocket, { useMultiFileAuthState, DisconnectReason, downloadContentFromMessage, getContentType } from '@whiskeysockets/baileys';
import pino from 'pino';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import yts from 'yt-search';
import yt from '@denzy-official/youtube_scraper'; // Naya package import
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
            // PLAY COMMAND (Using local scraper package)
            // ==========================================
            if (command === 'play' || command === 'song') {
                if (!q) return sock.sendMessage(mSms.chat, { text: `*Please provide a song name!*\nExample: ${prefix}play najaa` }, { quoted: mSms });
                
                await sock.sendMessage(mSms.chat, { text: '🔍 *Searching...*' }, { quoted: mSms });
                try {
                    const search = await yts(q);
                    const video = search.videos[0];
                    if (!video) return sock.sendMessage(mSms.chat, { text: '❌ *Song not found!*' }, { quoted: mSms });

                    const caption = `*🎵 Title:* ${video.title}\n*⏱️ Duration:* ${video.timestamp}\n\n*Powered by ${BOT_NAME}*\n\n*🔗 Join Channel:* ${CHANNEL_LINK}`;
                    await sock.sendMessage(mSms.chat, { image: { url: video.thumbnail }, caption: caption }, { quoted: mSms });
                    
                    await sock.sendMessage(mSms.chat, { text: '⏳ *Downloading Audio...* (Please wait)' }, { quoted: mSms });
                    
                    // Naya package use kar rahe hain jo Heroku par kaam karta hai
                    const result = await yt.ytmp3(video.url);
                    
                    if (result.status && result.download && result.download.url) {
                        await sock.sendMessage(mSms.chat, { 
                            audio: { url: result.download.url }, 
                            mimetype: 'audio/mp4', 
                            fileName: `${video.title}.mp3` 
                        }, { quoted: mSms });
                    } else {
                        throw new Error("Download URL not found");
                    }

                } catch (e) {
                    console.error("Play Error:", e.message);
                    await sock.sendMessage(mSms.chat, { text: '❌ *Error:* Gaana download nahi ho saka. Shayad YouTube ne block kiya hai.' }, { quoted: mSms });
                }
            }

            // ==========================================
            // VV COMMAND (Handles Normal & View Once Media)
            // ==========================================
            if (command === 'vv') {
                if (!mSms.quoted) return sock.sendMessage(mSms.chat, { text: '❌ Please reply to a View Once, Photo, or Video message with .vv' }, { quoted: mSms });
                
                let quotedMsg = mSms.quoted.message;
                let mtype = getContentType(quotedMsg);
                
                // View Once unwrap logic
                if (mtype === 'viewOnceMessageV2') {
                    quotedMsg = quotedMsg.viewOnceMessageV2.message;
                    mtype = getContentType(quotedMsg);
                } else if (mtype === 'viewOnceMessage') {
                    quotedMsg = quotedMsg.viewOnceMessage.message;
                    mtype = getContentType(quotedMsg);
                }

                if (!/imageMessage|videoMessage/.test(mtype)) {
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
