import { cmd } from './command.js';
import yts from 'yt-search';
import axios from 'axios';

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

        // YouTube ne IP block kiya hai, isliye hum API use kar rahe hain
        const apiUrl = `https://api.bk9.site/downloader/ytmp3?url=${encodeURIComponent(video.url)}`;
        const response = await axios.get(apiUrl);

        // Check karte hain ke API ne sahi response diya hai ya nahi
        if (!response.data || !response.data.status || !response.data.result || !response.data.result.download_url) {
            return m.reply('❌ *Download server is currently down. Try another song or later.*');
        }

        const audioUrl = response.data.result.download_url;
        
        // API se mile direct link ko send karein
        await conn.sendMessage(m.chat, { 
            audio: { url: audioUrl }, 
            mimetype: 'audio/mp4',
            fileName: `${video.title}.mp3`
        }, { quoted: m });

    } catch (error) {
        console.error("Play command error:", error);
        await m.reply(`❌ *Error:* Download server is busy or down.`);
    }
});
