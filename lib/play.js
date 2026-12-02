const yts = require('yt-search');
const ytdl = require('@distube/ytdl-core');

// Note: Agar aapke bot mein commands ka structure alag hai, 
// toh aapko sirf is code ke andar ka logic copy karna hoga.

async function playCommand(conn, m, query, command) {
    if (!query) {
        return conn.sendMessage(m.chat, { text: `⚠️ *Usage:* ${command} <song name>\n\nExample: ${command} najaa` }, { quoted: m });
    }

    try {
        // 1. YouTube par search karein
        await conn.sendMessage(m.chat, { text: '🔍 *Searching YouTube...*' }, { quoted: m });
        
        const search = await yts(query);
        const video = search.videos[0]; 

        if (!video) {
            return conn.sendMessage(m.chat, { text: '❌ *No results found.*' }, { quoted: m });
        }

        await conn.sendMessage(m.chat, { text: `🎶 *Found:* ${video.title}\n⏳ *Downloading audio, please wait...*` }, { quoted: m });

        // 2. Audio download karein (Header overflow fix ke sath)
        const audioStream = ytdl(video.url, { 
            filter: 'audioonly', 
            quality: 'highestaudio',
            highWaterMark: 1 << 25 // Yeh line Header overflow error ko rokegi
        });

        // 3. Audio send karein
        await conn.sendMessage(m.chat, { 
            audio: audioStream, 
            mimetype: 'audio/mp4',
            fileName: `${video.title}.mp3`
        }, { quoted: m });

    } catch (error) {
        console.error("Play command error:", error);
        await conn.sendMessage(m.chat, { text: `❌ *Error:* YouTube ne response block kar diya hai ya link invalid hai.` }, { quoted: m });
    }
}

module.exports = playCommand;
