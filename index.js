// index.js - Final Fixed Version for Heroku
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import pino from 'pino';
import http from 'http'; // ہیروکو کے پورٹ کے لیے
import config from './config.js';

const PORT = process.env.PORT || 3000;
const BOT_NAME = 'SHAZI-XMD';
const CHANNEL_LINK = 'https://whatsapp.com/channel/0029Vb5tqOg11ulWou7nCZ0O';

// ہیروکو کو خوش رکھنے کے لیے ایک سادہ سرور
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('SHAZI-XMD is running!\n');
}).listen(PORT, '0.0.0.0', () => {
    console.log(`Server is listening on port ${PORT}`);
});

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    
    const conn = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: state,
        browser: ["Ubuntu", "Chrome", "20.0.04"]
    });

    if (!conn.authState.creds.registered) {
        const phoneNumber = config.OWNER_NUMBER;
        setTimeout(async () => {
            try {
                let code = await conn.requestPairingCode(phoneNumber);
                code = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`\n🔑 ${BOT_NAME} PAIRING CODE: ${code}\n`);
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

    // یہاں آپ کے .play اور .vv کے کمانڈز آئیں گے...
    conn.ev.on('messages.upsert', async (m) => {
        // آپ کا موجودہ میسج ہینڈلر
    });
}

startBot().catch(err => {
    console.error('CRITICAL ERROR:', err);
    process.exit(1); // تاکہ ہیروکو کو پتہ چلے کہ کریش ہوا ہے
});
