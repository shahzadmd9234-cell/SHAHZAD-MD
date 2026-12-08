// index.js - SHAZI-XMD
import makeWASocket, { useMultiFileAuthState, DisconnectReason, downloadContentFromMessage, getContentType, normalizeMessageContent } from '@whiskeysockets/baileys';
import ytdl from '@distube/ytdl-core';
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

// Empty store to prevent undefined errors in connection.js
const store = {}; 

// INTERNET ARCHIVE FALLBACK
async function downloadAuthorizedArchiveAudio(query) {
    const cleanQuery = String(query || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanQuery) return null;

    const allowedLicense = (value) => {
        const license = String(value || '').toLowerCase();
        return license.includes('creativecommons.org/licenses/by/') ||
            license.includes('creativecommons.org/licenses/by-sa/') ||
            license.includes('creativecommons.org/licenses/by-nd/') ||
            license.includes('creativecommons.org/publicdomain/zero/') ||
            license.includes('creativecommons.org/publicdomain/mark/');
    };

    try {
        const searchResponse = await axios.get('https://archive.org/advancedsearch.php', {
            params: {
                q: `${cleanQuery} AND mediatype:audio`,
                fl: ['identifier', 'title'],
                rows: 8,
                page: 1,
                output: 'json'
            },
            timeout: 12000
        });

        const docs = searchResponse.data?.response?.docs || [];

        for (const item of docs) {
            if (!item?.identifier) continue;

            try {
                const metadataResponse = await axios.get(
                    `https://archive.org/metadata/${encodeURIComponent(item.identifier)}`,
                    { timeout: 12000 }
                );

                const metadata = metadataResponse.data?.metadata || {};
                if (!allowedLicense(metadata.licenseurl)) continue;

                const files = Object.values(metadataResponse.data?.files || {});
                const audioFile = files.find(file => {
                    const name = String(file?.name || '').toLowerCase();
                    const size = Number(file?.size || 0);

                    return /\.(mp3|m4a|ogg|wav)$/.test(name) &&
                        size > 0 && size <= 16 * 1024 * 1024 &&
                        !name.includes('__ia_thumb') && !name.includes('sample');
                });

                if (!audioFile) continue;

                const downloadUrl = `https://archive.org/download/${encodeURIComponent(item.identifier)}/${encodeURIComponent(audioFile.name)}`;

                const audioResponse = await axios.get(downloadUrl, {
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    maxContentLength: 16 * 1024 * 1024,
                    maxBodyLength: 16 * 1024 * 1024
                });

                const buffer = Buffer.from(audioResponse.data);
                if (!buffer.length || buffer.length > 16 * 1024 * 1024) continue;

                const ext = audioFile.name.toLowerCase().split('.').pop();
                const mimetype = ext === 'mp3' ? 'audio/mpeg' :
                    ext === 'm4a' ? 'audio/mp4' :
                    ext === 'ogg' ? 'audio/ogg' : 'audio/wav';

                const title = String(metadata.title || item.title || cleanQuery).slice(0, 120);

                return {
                    buffer,
                    mimetype,
                    title,
                    license: metadata.licenseurl,
                    source: 'Internet Archive'
                };
            } catch (itemError) {
                console.warn('[PLAY FALLBACK ITEM]', item?.identifier, itemError?.message || itemError);
            }
        }
    } catch (fallbackError) {
        console.warn('[PLAY FALLBACK SEARCH]', fallbackError?.message || fallbackError);
    }

    return null;
}

// OPENVERSE FALLBACK
async function downloadOpenverseAudio(query) {
    const cleanQuery = String(query || '').trim().slice(0, 180);
    if (!cleanQuery) return null;

    try {
        const response = await axios.get('https://api.openverse.org/v1/audio/', {
            params: {
                q: cleanQuery,
                page_size: 10,
                license: 'by,by-sa,by-nd,cc0,pdm',
                filter_dead: true,
                mature: false
            },
            timeout: 15000
        });

        const results = response.data?.results || [];
        const allowedLicenses = ['by', 'by-sa', 'by-nd', 'cc0', 'pdm'];

        for (const track of results) {
            const license = String(track.license || '').toLowerCase();

            if (!allowedLicenses.includes(license)) continue;
            if (!track.url || !/^https:\/\//i.test(track.url)) continue;

            try {
                const audioResponse = await axios.get(track.url, {
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    maxContentLength: 16 * 1024 * 1024,
                    maxBodyLength: 16 * 1024 * 1024
                });

                const buffer = Buffer.from(audioResponse.data);
                if (!buffer.length || buffer.length > 16 * 1024 * 1024) continue;

                const filetype = String(track.filetype || '').toLowerCase();

                const mimetype =
                    filetype.includes('mpeg') || filetype === 'mp3' ? 'audio/mpeg' :
                    filetype.includes('ogg') ? 'audio/ogg' :
                    filetype.includes('wav') ? 'audio/wav' :
                    filetype.includes('mp4') || filetype.includes('m4a') ? 'audio/mp4' : '';

                if (!mimetype) continue;

                return {
                    buffer,
                    mimetype,
                    title: String(track.title || cleanQuery).slice(0, 120),
                    creator: String(track.creator || 'Unknown creator'),
                    license,
                    licenseUrl: track.license_url || '',
                    sourceUrl: track.foreign_landing_url || track.url,
                    source: 'Openverse'
                };
            } catch (downloadError) {
                console.warn('[OPENVERSE DOWNLOAD]', downloadError?.message || downloadError);
            }
        }
    } catch (searchError) {
        console.warn('[OPENVERSE SEARCH]', searchError?.message || searchError);
    }

    return null;
}

const app = express();
let sock = null;

// WEB SERVER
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

// WHATSAPP BOT CONNECTION
async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');

    sock = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: state,
        browser: ["Ubuntu", "Chrome", "20.0.04"]
    });

    // Yahan store pass kiya gaya hai
    await addConnectionFunctions(sock, store);

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'close') {
            const shouldReconnect =
                (lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;

            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log(`\n✅ ${BOT_NAME} Connected Successfully!\n`);
        }
    });

    // MESSAGE HANDLER & COMMANDS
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

            // MENU
            if (command === 'menu') {
                const menuText = `*╭────⬡ ${BOT_NAME} ⬡────*\n\n` +
                    `*╰▢ 👤 Owner:* ${config.OWNER_NAME}\n` +
                    `*╰▢ 🚀 Mode:* ${config.MODE}\n` +
                    `*╰▢ 🔑 Prefix:* ${prefix}\n\n` +
                    `*📌 COMMANDS:*\n` +
                    `*├▢ ${prefix}play [song]*\n` +
                    `*├▢ ${prefix}vv [media]*\n` +
                    `*╰▢ ${prefix}menu*\n\n` +
                    `*🔗 Channel:* ${CHANNEL_LINK}`;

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

            // PLAY COMMAND
            if (command === 'play' || command === 'song') {
                if (!q) {
                    await sock.sendMessage(mSms.chat, {
                        text: '*Please provide a song name!*'
                    }, { quoted: mSms });
                } else {
                    await sock.sendMessage(mSms.chat, {
                        text: '🔍 *Searching...*'
                    }, { quoted: mSms });

                    try {
                        const search = await yts(q);
                        const video = search?.videos?.[0];

                        if (!video?.url || !ytdl.validateURL(video.url)) {
                            throw new Error('No playable YouTube result found.');
                        }

                        if (video.seconds && video.seconds > 15 * 60) {
                            throw new Error('Song is longer than the 15-minute safety limit.');
                        }

                        await sock.sendMessage(mSms.chat, {
                            image: { url: video.thumbnail },
                            caption: `*🎵 Title:* ${video.title}\n*⏱️ Duration:* ${video.timestamp}\n\n*Powered by ${BOT_NAME}*`
                        }, { quoted: mSms });

                        await sock.sendMessage(mSms.chat, {
                            text: '⏳ *Preparing audio...*'
                        }, { quoted: mSms });

                        const info = await ytdl.getInfo(video.url);

                        const format = ytdl.chooseFormat(info.formats, {
                            quality: 'highestaudio',
                            filter: f => f.hasAudio && !f.hasVideo && f.container === 'mp4'
                        });

                        if (!format || !format.url) {
                            throw new Error('No compatible audio format was returned by YouTube.');
                        }

                        if (format.contentLength && Number(format.contentLength) > 16 * 1024 * 1024) {
                            throw new Error('Audio is larger than WhatsApp audio upload limit.');
                        }

                        const audioStream = ytdl.downloadFromInfo(info, {
                            format,
                            highWaterMark: 1 << 20,
                            dlChunkSize: 0
                        });

                        const chunks = [];
                        let totalBytes = 0;

                        for await (const chunk of audioStream) {
                            totalBytes += chunk.length;

                            if (totalBytes > 16 * 1024 * 1024) {
                                audioStream.destroy(new Error('Audio exceeded the 16 MB upload limit.'));
                                throw new Error('Audio is larger than WhatsApp audio upload limit.');
                            }

                            chunks.push(chunk);
                        }

                        const audioBuffer = Buffer.concat(chunks);

                        if (!audioBuffer.length) {
                            throw new Error('YouTube returned an empty audio file.');
                        }

                        await sock.sendMessage(mSms.chat, {
                            audio: audioBuffer,
                            mimetype: 'audio/mp4',
                            fileName: `${video.title.replace(/[\\/:*?"<>|]/g, '').slice(0, 80)}.m4a`,
                            ptt: false
                        }, { quoted: mSms });

                    } catch (e) {
                        console.error('[PLAY YOUTUBE ERROR]', e?.stack || e);

                        await sock.sendMessage(mSms.chat, {
                            text: '⚠️ *YouTube se audio nahi mil saka. Authorized backup source try ho raha hai...*'
                        }, { quoted: mSms });

                        try {
                            // FIRST: OPENVERSE
                            let backup = await downloadOpenverseAudio(q);

                            // SECOND: INTERNET ARCHIVE
                            if (!backup) {
                                backup = await downloadAuthorizedArchiveAudio(q);
                            }

                            if (backup?.buffer?.length) {
                                const extension = backup.mimetype === 'audio/mpeg' ? 'mp3' :
                                    backup.mimetype === 'audio/mp4' ? 'm4a' :
                                    backup.mimetype === 'audio/ogg' ? 'ogg' : 'wav';

                                const safeTitle = String(backup.title || 'audio')
                                    .replace(/[\\/:*?"<>|]/g, '')
                                    .slice(0, 80) || 'audio';

                                await sock.sendMessage(mSms.chat, {
                                    audio: backup.buffer,
                                    mimetype: backup.mimetype,
                                    fileName: `${safeTitle}.${extension}`,
                                    ptt: false
                                }, { quoted: mSms });

                                const sourceName = backup.source || 'Internet Archive';
                                const attribution = backup.creator ? `\n*Creator:* ${backup.creator}` : '';
                                const licenseUrl = backup.licenseUrl || backup.license || 'Not provided';

                                await sock.sendMessage(mSms.chat, {
                                    text: `✅ *Backup audio source:* ${sourceName}\n*Title:* ${backup.title}${attribution}\n*Licence:* ${backup.license || 'Not provided'}\n*Licence URL:* ${licenseUrl}\n*Source URL:* ${backup.sourceUrl || 'Not provided'}`
                                }, { quoted: mSms });

                            } else {
                                throw new Error('Is search ke liye openly licensed/public-domain audio nahi mila.');
                            }

                        } catch (backupError) {
                            console.error('[PLAY FALLBACK ERROR]', backupError?.stack || backupError);

                            const reason = /po.?token|sign in|bot|429|403|410|unavailable/i.test(e?.message || '')
                                ? 'YouTube ne server request ko block kiya, aur authorized backup par is song ka licensed audio nahi mila.'
                                : (backupError?.message || 'YouTube aur backup dono se audio nahi mil saka.');

                            await sock.sendMessage(mSms.chat, {
                                text: `❌ *Song download failed:* ${reason}\n\nKisi doosre song ka naam try karein.`
                            }, { quoted: mSms });
                        }
                    }
                }
            }

            // VV COMMAND
            if (command === 'vv') {
                try {
                    const normalizedMessage = normalizeMessageContent(msg.message);
                    const contextInfo = normalizedMessage?.extendedTextMessage?.contextInfo;
                    let quotedContent = contextInfo?.quotedMessage;

                    if (!quotedContent) {
                        throw new Error('Photo/video par reply karke .vv bhejein.');
                    }

                    for (let i = 0; i < 4; i++) {
                        const wrapperType = getContentType(quotedContent);

                        if (wrapperType === 'ephemeralMessage') {
                            quotedContent = quotedContent.ephemeralMessage?.message;
                        } else if (wrapperType === 'viewOnceMessage' || wrapperType === 'viewOnceMessageV2') {
                            quotedContent = quotedContent[wrapperType]?.message;
                        } else {
                            break;
                        }

                        if (!quotedContent) {
                            throw new Error('Quoted message content is unavailable.');
                        }
                    }

                    const mediaType = getContentType(quotedContent);

                    if (!['imageMessage', 'videoMessage'].includes(mediaType)) {
                        throw new Error('Reply kiya gaya message photo ya video nahi hai.');
                    }

                    const mediaMessage = quotedContent[mediaType];

                    if (!mediaMessage?.mediaKey || (!mediaMessage?.url && !mediaMessage?.directPath)) {
                        throw new Error('WhatsApp media data incomplete/expired hai. Sender se media dobara bhejne ko kahein.');
                    }

                    await sock.sendMessage(mSms.chat, {
                        text: '⏳ *Downloading media...*'
                    }, { quoted: mSms });

                    const mediaKind = mediaType === 'imageMessage' ? 'image' : 'video';
                    const stream = await downloadContentFromMessage(mediaMessage, mediaKind);

                    const chunks = [];
                    let totalBytes = 0;
                    const maxBytes = mediaKind === 'video' ? 64 * 1024 * 1024 : 16 * 1024 * 1024;

                    for await (const chunk of stream) {
                        totalBytes += chunk.length;

                        if (totalBytes > maxBytes) {
                            throw new Error(`Media WhatsApp upload limit se bari hai (${Math.round(maxBytes / 1024 / 1024)} MB limit).`);
                        }

                        chunks.push(chunk);
                    }

                    const buffer = Buffer.concat(chunks);

                    if (!buffer.length) {
                        throw new Error('WhatsApp ne empty media return ki.');
                    }

                    const caption = `*Here is your media!*\n\n*Powered by ${BOT_NAME}*`;

                    if (mediaKind === 'image') {
                        await sock.sendMessage(mSms.chat, {
                            image: buffer,
                            mimetype: mediaMessage.mimetype || 'image/jpeg',
                            caption
                        }, { quoted: mSms });
                    } else {
                        await sock.sendMessage(mSms.chat, {
                            video: buffer,
                            mimetype: mediaMessage.mimetype || 'video/mp4',
                            caption
                        }, { quoted: mSms });
                    }

                } catch (e) {
                    console.error('[VV ERROR]', e?.stack || e);

                    await sock.sendMessage(mSms.chat, {
                        text: `❌ *Media download failed:* ${e?.message || 'Unknown error'}`
                    }, { quoted: mSms });
                }
            }

        } catch (err) {
            console.error("Message Handler Error:", err);
        }
    });
}

// GLOBAL ERROR HANDLING
startBot().catch(err => {
    console.error("CRITICAL STARTUP ERROR:", err);
    process.exit(1);
});
