
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadContentFromMessage,
  getContentType,
  normalizeMessageContent
} from '@whiskeysockets/baileys';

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
const PREFIX = 'shazi';
const CHANNEL_LINK =
  'https://whatsapp.com/channel/0029Vb5tqOg11ulWou7nCZ0O';

const app = express();
let sock = null;
let reconnecting = false;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'lib', 'main.html'));
});

app.get('/code', async (req, res) => {
  const number = req.query.number;

  if (!number) {
    return res.json({ code: 'Number required' });
  }

  if (!sock) {
    return res.json({ code: 'Bot is starting...' });
  }

  try {
    let code = await sock.requestPairingCode(number);
    code = code?.match(/.{1,4}/g)?.join('-') || code;
    res.json({ code });
  } catch (error) {
    console.error('Pair code error:', error);
    res.json({ code: 'Failed to generate code' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Website running on port ${PORT}`);
});

async function downloadOpenverseAudio(query) {
  try {
    const response = await axios.get(
      'https://api.openverse.org/v1/audio/',
      {
        params: {
          q: query,
          page_size: 8,
          license: 'by,by-sa,by-nd,cc0,pdm',
          filter_dead: true,
          mature: false
        },
        timeout: 15000
      }
    );

    for (const track of response.data?.results || []) {
      const allowed = ['by', 'by-sa', 'by-nd', 'cc0', 'pdm'];

      if (
        !allowed.includes(String(track.license).toLowerCase()) ||
        !track.url ||
        !/^https:\/\//i.test(track.url)
      ) continue;

      try {
        const file = await axios.get(track.url, {
          responseType: 'arraybuffer',
          timeout: 25000,
          maxContentLength: 16 * 1024 * 1024
        });

        const buffer = Buffer.from(file.data);
        if (!buffer.length || buffer.length > 16 * 1024 * 1024) continue;

        const type = String(track.filetype || '').toLowerCase();

        let mimetype = '';
        let ext = '';

        if (type.includes('mpeg') || type === 'mp3') {
          mimetype = 'audio/mpeg';
          ext = 'mp3';
        } else if (type.includes('ogg')) {
          mimetype = 'audio/ogg';
          ext = 'ogg';
        } else if (type.includes('wav')) {
          mimetype = 'audio/wav';
          ext = 'wav';
        } else if (type.includes('mp4') || type.includes('m4a')) {
          mimetype = 'audio/mp4';
          ext = 'm4a';
        }

        if (!mimetype) continue;

        return {
          buffer,
          mimetype,
          ext,
          title: track.title || query,
          creator: track.creator || 'Unknown',
          license: track.license,
          source: track.foreign_landing_url || track.url
        };
      } catch (error) {
        console.log('Openverse download error:', error.message);
      }
    }
  } catch (error) {
    console.log('Openverse search error:', error.message);
  }

  return null;
}

async function playSong(chat, query, quoted) {
  if (!query) {
    return sock.sendMessage(
      chat,
      { text: 'Song ka naam likhein.\nExample: shazi play song name' },
      { quoted }
    );
  }

  await sock.sendMessage(
    chat,
    { text: '🔍 Song search ho raha hai...' },
    { quoted }
  );

  try {
    const search = await yts(query);
    const video = search?.videos?.[0];

    if (!video?.url || !ytdl.validateURL(video.url)) {
      throw new Error('YouTube result nahi mila.');
    }

    if (video.seconds && video.seconds > 900) {
      throw new Error('Song 15 minutes se lamba hai.');
    }

    const info = await ytdl.getInfo(video.url);

    const format = ytdl.chooseFormat(info.formats, {
      quality: 'highestaudio',
      filter: format =>
        format.hasAudio &&
        !format.hasVideo &&
        format.container === 'mp4'
    });

    if (!format?.url) {
      throw new Error('Audio format unavailable.');
    }

    if (
      format.contentLength &&
      Number(format.contentLength) > 16 * 1024 * 1024
    ) {
      throw new Error('Audio file bohat bari hai.');
    }

    const stream = ytdl.downloadFromInfo(info, {
      format,
      highWaterMark: 1 << 20,
      dlChunkSize: 0
    });

    const chunks = [];
    let total = 0;

    for await (const chunk of stream) {
      total += chunk.length;

      if (total > 16 * 1024 * 1024) {
        stream.destroy();
        throw new Error('Audio 16 MB limit se bari hai.');
      }

      chunks.push(chunk);
    }

    const buffer = Buffer.concat(chunks);

    if (!buffer.length) {
      throw new Error('Empty audio received.');
    }

    await sock.sendMessage(
      chat,
      {
        audio: buffer,
        mimetype: 'audio/mp4',
        fileName: 'shazi-song.m4a',
        ptt: false
      },
      { quoted }
    );

    return;
  } catch (error) {
    console.log('YouTube play error:', error.message);
  }

  await sock.sendMessage(
    chat,
    { text: 'YouTube unavailable. Authorized backup search ho raha hai...' },
    { quoted }
  );

  try {
    const backup = await downloadOpenverseAudio(query);

    if (!backup) {
      throw new Error('Authorized audio nahi mila.');
    }

    await sock.sendMessage(
      chat,
      {
        audio: backup.buffer,
        mimetype: backup.mimetype,
        fileName: `shazi-song.${backup.ext}`,
        ptt: false
      },
      { quoted }
    );

    await sock.sendMessage(
      chat,
      {
        text:
          `✅ Backup audio source: Openverse\n` +
          `Title: ${backup.title}\n` +
          `Creator: ${backup.creator}\n` +
          `License: ${backup.license}\n` +
          `Source: ${backup.source}`
      },
      { quoted }
    );
  } catch (error) {
    console.log('Backup audio error:', error.message);

    await sock.sendMessage(
      chat,
      {
        text: '❌ Song nahi mil saka. Doosra song try karein.'
      },
      { quoted }
    );
  }
}

async function handleVV(msg, mSms) {
  try {
    const normalized = normalizeMessageContent(msg.message);
    const context = normalized?.extendedTextMessage?.contextInfo;
    let quotedMessage = context?.quotedMessage;

    if (!quotedMessage) {
      throw new Error('Normal photo ya video par reply karein.');
    }

    // Sirf normal/ephemeral media; View Once wrappers ko open nahi karta.
    for (let i = 0; i < 4; i++) {
      const type = getContentType(quotedMessage);

      if (type === 'ephemeralMessage') {
        quotedMessage = quotedMessage.ephemeralMessage?.message;
      } else {
        break;
      }

      if (!quotedMessage) {
        throw new Error('Media unavailable.');
      }
    }

    const mediaType = getContentType(quotedMessage);

    if (!['imageMessage', 'videoMessage'].includes(mediaType)) {
      throw new Error('Sirf normal photo/video supported hai.');
    }

    const media = quotedMessage[mediaType];

    if (!media?.mediaKey || (!media.url && !media.directPath)) {
      throw new Error('Media expired ya unavailable hai.');
    }

    await sock.sendMessage(
      mSms.chat,
      { text: '⏳ Media download ho raha hai...' },
      { quoted: mSms }
    );

    const kind = mediaType === 'imageMessage' ? 'image' : 'video';
    const stream = await downloadContentFromMessage(media, kind);

    const chunks = [];
    let total = 0;
    const max = kind === 'video'
      ? 64 * 1024 * 1024
      : 16 * 1024 * 1024;

    for await (const chunk of stream) {
      total += chunk.length;

      if (total > max) {
        throw new Error('Media upload size limit se bari hai.');
      }

      chunks.push(chunk);
    }

    const buffer = Buffer.concat(chunks);

    if (!buffer.length) {
      throw new Error('Empty media received.');
    }

    if (kind === 'image') {
      await sock.sendMessage(
        mSms.chat,
        {
          image: buffer,
          mimetype: media.mimetype || 'image/jpeg',
          caption: `Powered by ${BOT_NAME}`
        },
        { quoted: mSms }
      );
    } else {
      await sock.sendMessage(
        mSms.chat,
        {
          video: buffer,
          mimetype: media.mimetype || 'video/mp4',
          caption: `Powered by ${BOT_NAME}`
        },
        { quoted: mSms }
      );
    }
  } catch (error) {
    await sock.sendMessage(
      mSms.chat,
      { text: `❌ VV Error: ${error.message}` },
      { quoted: mSms }
    );
  }
}

async function startBot() {
  const { state, saveCreds } =
    await useMultiFileAuthState('session');

  sock = makeWASocket({
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });

  await addConnectionFunctions(sock);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async update => {
    const { connection, lastDisconnect } = update;

    if (connection === 'close') {
      const loggedOut =
        lastDisconnect?.error?.output?.statusCode ===
        DisconnectReason.loggedOut;

      if (!loggedOut && !reconnecting) {
        reconnecting = true;
        setTimeout(() => {
          reconnecting = false;
          startBot().catch(console.error);
        }, 3000);
      }
    }

    if (connection === 'open') {
      console.log(`${BOT_NAME} Connected Successfully!`);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    const msg = messages?.[0];
    if (!msg?.message) return;

    try {
      const mSms = sms(sock, msg, state);
      const body = String(mSms.body || '').trim();

      if (!body.toLowerCase().startsWith(PREFIX)) return;

      const parts = body.slice(PREFIX.length).trim().split(/\s+/);
      const command = (parts.shift() || '').toLowerCase();
      const query = parts.join(' ');

      if (command === 'menu') {
        const menu =
          `╭━━━『 ${BOT_NAME} 』━━━╮\n\n` +
          `👤 Owner: ${config.OWNER_NAME || 'Owner'}\n` +
          `⚙️ Mode: ${config.MODE || 'Public'}\n` +
          `🔑 Prefix: ${PREFIX}\n\n` +
          `📌 COMMANDS\n\n` +
          `▢ ${PREFIX}menu\n` +
          `▢ ${PREFIX}play song name\n` +
          `▢ ${PREFIX}play2 song name\n` +
          `▢ ${PREFIX}play3 song name\n` +
          `▢ ${PREFIX}vv (reply to normal media)\n\n` +
          `🔗 Channel:\n${CHANNEL_LINK}\n\n` +
          `╰━━━━━━━━━━━━━━━━╯`;

        if (config.BOT_IMAGE) {
          await sock.sendMessage(
            mSms.chat,
            { image: { url: config.BOT_IMAGE }, caption: menu },
            { quoted: mSms }
          );
        } else {
          await sock.sendMessage(
            mSms.chat,
            { text: menu },
            { quoted: mSms }
          );
        }
      }

      else if (
        ['play', 'song', 'play2', 'play3'].includes(command)
      ) {
        await playSong(mSms.chat, query, mSms);
      }

      else if (command === 'vv') {
        await handleVV(msg, mSms);
      }

    } catch (error) {
      console.error('Message handler error:', error);
    }
  });
}

startBot().catch(error => {
  console.error('Startup error:', error);
  process.exit(1);
});
