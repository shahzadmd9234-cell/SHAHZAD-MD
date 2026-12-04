import { cmd } from './command.js';
import yts from 'yt-search';
import ytdl from 'ytdl-core'; // Naya import

cmd({
    pattern: "song",
    desc: "Download audio from YouTube",
    category: "downloader",
    filename: __filename
}, async (conn, m, text) => {
    if (!text) return m.reply("⚠️ Please give me a song name.");

    try {
        await m.reply('🔍 *Searching YouTube...*');

        const search = await yts(text);
        const video = search.videos[0];

        if (!video) return m.reply('❌ *No results found.*');

        await m.reply(`🎵 *Found:* ${video.title}\n⏳ *Downloading audio...*`);

        // ytdl-core se direct audio stream download karein
        const stream = ytdl(video.url, { filter: 'audioonly', quality: 'highestaudio' });

        // Stream ko WhatsApp par send karein
        await conn.sendMessage(m.chat, {
            audio: stream,
            mimetype: 'audio/mp4',
            fileName: `${video.title}.mp3`
        }, { quoted: m });

    } catch (error) {
        console.error("Song command error:", error);
        await m.reply('❌ *Error:* YouTube download is temporarily unavailable.');
    }
});
