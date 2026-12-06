// index.js - Clean & Open Source Version for SHAHZAD-MD
import makeWASocket, { useMultiFileAuthState, DisconnectReason, getContentType } from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'fs';
import { Boom } from '@hapi/boom';
import yts from 'yt-search';
import ytdl from '@distube/ytdl-core';
import config from './config.js';
import { sms } from './lib/handler.js';
import { addConnectionFunctions } from './lib/connection.js';

const BOT_NAME = 'SHAHZAD-MD';
const CHANNEL_LINK = 'https://whatsapp.com/channel/0029Vb5tqOg11ulWou7nCZ0O';

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    
    const conn = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: state,
        browser: ["Ubuntu", "Chrome", "20.0.04"]
    });

    await addConnectionFunctions(conn);

    if (!conn.authState.creds.registered) {
        const phoneNumber = config.OWNER_NUMBER;
        setTimeout(async () => {
            try {
                let code = await conn.requestPairingCode(phoneNumber);
                code = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`\n🔑 YOUR PAIRING CODE: ${code}\n`);
            } catch (err) {
                console.log("Pair Code Error:", err);
            }
        }, 3000);
    }

    conn.ev.on('creds.update', saveCreds);

    conn.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log(`\n✅ ${BOT_NAME} Connected Successfully!\n`);
        }
    });

    // ==========================================
    // MESSAGE HANDLER & COMMANDS
    // ==========================================
    conn.ev.on('messages.upsert', async (m) => {
        try {
            const msg = m.messages[0];
            if (!msg.message) return;

            const mSms = sms(conn, msg, state);
            const text = (mSms.body || '').toLowerCase();
            const prefix = config.PREFIX || '.';

            if (!text.startsWith(prefix)) return;

            const command = text.slice(prefix.length).trim().split(/ +/).shift();
            const args = text.slice(prefix.length).trim().split(/ +/).slice(1);
            const q = args.join(' ');

            // ==========================================
            // .PLAY COMMAND
            // ==========================================
            if (command === 'play' || command === 'song') {
                if (!q) return mSms.reply(`*Please provide a song name!*\nExample: ${prefix}play shape of you`);
                
                mSms.reply('🔍 *Searching...*');
                try {
                    const search = await yts(q);
                    const video = search.videos[0];
                    if (!video) return mSms.reply('❌ *Song not found!*');

                    const audioUrl = video.url;
                    const caption = `*🎵 Title:* ${video.title}\n*⏱️ Duration:* ${video.timestamp}\n*👁️ Views:* ${video.views}\n\n*Powered by ${BOT_NAME}*\n\n*🔗 Join Channel:* ${CHANNEL_LINK}`;
                    
                    await conn.sendMessage(mSms.chat, { image: { url: video.thumbnail }, caption: caption }, { quoted: mSms });
                    
                    const stream = await ytdl(audioUrl, { filter: 'audioonly', quality: 'highestaudio' });
                    await conn.sendMessage(mSms.chat, { audio: stream, mimetype: 'audio/mp4', fileName: `${video.title}.mp3` }, { quoted: mSms });

                } catch (e) {
                    mSms.reply('❌ Error downloading song.');
                }
            }

            // ==========================================
            // .VV COMMAND (View Once)
            // ==========================================
            if (command === 'vv') {
                const quoted = mSms.quoted ? mSms.quoted : mSms;
                const mtype = quoted.mtype || Object.keys(quoted.message)[0];
                
                if (!/imageMessage|videoMessage/.test(mtype)) {
                    return mSms.reply(`*Please reply to a View Once image or video!*`);
                }

                try {
                    const buffer = await quoted.download();
                    const caption = `*Here is your media!*\n\n*Powered by ${BOT_NAME}*\n\n*🔗 Join Channel:* ${CHANNEL_LINK}`;
                    
                    if (mtype === 'imageMessage') {
                        await conn.sendMessage(mSms.chat, { image: buffer, caption: caption }, { quoted: mSms });
                    } else if (mtype === 'videoMessage') {
                        await conn.sendMessage(mSms.chat, { video: buffer, caption: caption }, { quoted: mSms });
                    }
                } catch (e) {
                    mSms.reply('❌ Failed to open View Once media.');
                }
            }

        } catch (err) {
            console.error("Message Error:", err);
        }
    });
}

startBot();
