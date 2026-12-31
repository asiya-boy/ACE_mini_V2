const express = require('express');
const path = require('path');
const fs = require('fs');
const P = require('pino');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, delay } = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/pair', async (req, res) => {
    const number = (req.body.number || '').replace(/[^0-9]/g, '');
    if (number.length < 10) return res.json({ error: 'Invalid number' });

    const authDir = path.join(__dirname, 'sessions', number);
    fs.rmSync(authDir, { recursive: true, force: true });

    try {
        const { state, saveCreds } = await useMultiFileAuthState(authDir);
        const { version } = await fetchLatestBaileysVersion();
        const sock = makeWASocket({
            logger: P({ level: 'silent' }),
            browser: ['Ubuntu', 'Chrome', '20.0.04'],
            auth: state,
            version
        });
        sock.ev.on('creds.update', saveCreds);

        if (!sock.authState.creds.registered) {
            await delay(3000);
            const code = await sock.requestPairingCode(number);
            res.json({ code: code?.match(/.{1,4}/g)?.join('-') || code });
        }

        sock.ev.on('connection.update', async ({ connection }) => {
            if (connection === 'open') {
                await delay(2000);
                const creds = fs.readFileSync(path.join(authDir, 'creds.json'), 'utf8');
                const sessionId = 'ACE-MINI~' + Buffer.from(creds).toString('base64');
                await sock.sendMessage(number + '@s.whatsapp.net', {
                    text: `♠️ *ACE MINI V2*\n\n✅ Pairing successful!\n\n*SESSION_ID:*\n${sessionId}\n\n> Do not share this with anyone`
                });
                await delay(1000);
                sock.end();
                fs.rmSync(authDir, { recursive: true, force: true });
            }
        });
    } catch (e) {
        console.log('Pair error:', e.message);
        if (!res.headersSent) res.json({ error: 'Failed, try again' });
    }
});

const PORT = process.env.PORT || 9090;
app.listen(PORT, () => console.log('ACE MINI V2 pairing web running on port ' + PORT));