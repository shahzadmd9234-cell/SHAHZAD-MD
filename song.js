import { cmd } from './command.js';
import yts from 'yt-search';
import yt from '@denzy-official/youtube_scraper';

cmd({
    pattern: "song",
    desc: "Download audio from YouTube",
    category: "downloader",
    filename: __filename
}, async (conn, m, text) => {
    if (!text) return m.reply("⚠️ Please give me a song name. Example: .song najaa");

    try {
        await m.reply('🔍 *Searching YouTube...*');
        
        const search = await yts(text);
        const video = search.videos[0]; 

        if (!video) return m.reply('❌ *No results found.*');

        await m.reply(`🎶 *Found:* ${video.title}\n⏳ *Downloading audio, please wait...*`);

        // Naya tarika: Direct link library se lein
        const result = await yt.ytmp3(video.url);
        
        if (!result || !result.download || !result.download.url) {
            return m.reply('❌ *Failed to fetch audio link. Try again.*');
        }

        const audioUrl = result.download.url;

        await conn.sendMessage(m.chat, { 
            audio: { url: audioUrl }, 
            mimetype: 'audio/mp4',
            fileName: `${video.title}.mp3`
        }, { quoted: m });

    } catch (error) {
        console.error("Play command error:", error);
        await m.reply(`❌ *Error:* YouTube download is temporarily blocked.`);
    }
});
