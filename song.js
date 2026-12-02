import { cmd } from './command.js';
import yts from 'yt-search';
import ytdl from '@distube/ytdl-core';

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

        // Yahan humne YouTube ko bypass karne ke liye Browser ka User-Agent add kiya hai
        const audioStream = ytdl(video.url, { 
            filter: 'audioonly', 
            quality: 'highestaudio',
            highWaterMark: 1 << 25,
            requestOptions: {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            }
        });

        await conn.sendMessage(m.chat, { 
            audio: audioStream, 
            mimetype: 'audio/mp4',
            fileName: `${video.title}.mp3`
        }, { quoted: m });

    } catch (error) {
        console.error("Play command error:", error);
        await m.reply(`❌ *Error:* YouTube ne response block kar diya hai.`);
    }
});
