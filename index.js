// index.js - ESM Version for SHAHZAD-MD
import makeWASocket, { useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import pino from 'pino';
import { Boom } from '@hapi/boom';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import readline from 'readline';

// Aapki custom files ka import
import config from './config.js';
import { sms } from './lib/handler.js';
import { addConnectionFunctions } from './lib/connection.js';
import { commands } from './command.js';
import { saveMessage } from './lib/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ==========================================
// 1. PLUGINS LOADER (Commands ko load karne ke liye)
// ==========================================
const pluginsDir = path.join(__dirname, 'plugins');
const loadPlugins = async () => {
    if (!fs.existsSync(pluginsDir)) {
        console.log("⚠️ Plugins folder nahi mila, khud bana raha hoon...");
        fs.mkdirSync(pluginsDir);
        return;
    }
    
    const files = fs.readdirSync(pluginsDir).filter(file => file.endsWith('.js'));
    for (const file of files) {
        try {
            await import(`./plugins/${file}`);
            console.log(`✅ Loaded Plugin: ${file}`);
        } catch (e) {
            console.error(`❌ Plugin load error (${file}):`, e.message);
        }
    }
};

// ==========================================
// 2. WHATSAPP CONNECTION FUNCTION
// ==========================================
async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    const { version } = await fetchLatestBaileysVersion();

    const conn = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false, // Pair code use kar rahe hain toh false
        auth: state,
        browser: ["Ubuntu", "Chrome", "20.0.04"],
        generateHighQualityLinkPreview: true,
    });

    // Connection functions (sendFile, download waghera) add karein
    await addConnectionFunctions(conn);

    // ==========================================
    // 3. PAIRING CODE LOGIC
    // ==========================================
    if (!conn.authState.creds.registered) {
        const phoneNumber = config.OWNER_NUMBER; // Aapka number config.js se
        setTimeout(async () => {
            try {
                let code = await conn.requestPairingCode(phoneNumber);
                code = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`\n🔑 YOUR PAIRING CODE: \x1b[32m${code}\x1b[0m\n`);
            } catch (err) {
                console.log("Pair Code Error:", err);
            }
        }, 3000);
    }

    // Save Credentials
    conn.ev.on('creds.update', saveCreds);

    // ==========================================
    // 4. CONNECTION UPDATE (Reconnect Logic)
    // ==========================================
    conn.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect?.error instanceof Boom)
                ? lastDisconnect.error.output.statusCode !== DisconnectReason.loggedOut
                : true;
            console.log('Connection closed due to ', lastDisconnect?.error, ', reconnecting: ', shouldReconnect);
            if (shouldReconnect) {
                startBot();
            }
        } else if (connection === 'open') {
            console.log(`\n✅ Bot Connected Successfully as ${conn.user.name}\n`);
        }
    });

    // ==========================================
    // 5. MESSAGE HANDLER (Yahan se .play, .vv chalte hain)
    // ==========================================
    conn.ev.on('messages.upsert', async (m) => {
        try {
            const msg = m.messages[0];
            if (!msg.message) return;
            
            // Store message (Anti-delete ke liye)
            await saveMessage(msg);
            
            // Message process karne ke liye handler ko bhejein
            sms(conn, msg, state);
            
        } catch (err) {
            console.error("Message Upsert Error:", err);
        }
    });

    return conn;
}

// ==========================================
// 6. START THE BOT
// ==========================================
(async () => {
    console.log("🚀 Starting SHAHZAD-MD Bot...");
    await loadPlugins(); // Pehle saare commands load karein
    await startBot();    // Phir bot start karein
})();
