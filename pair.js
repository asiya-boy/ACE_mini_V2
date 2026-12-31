const express = require('express');
const path = require('path');
const fs = require('fs');
const P = require('pino');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, delay, DisconnectReason } = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const AUTH_DIR = path.join(__dirname, 'sessions', 'main');
let settings = {
  mode: 'private', botName: 'ACE MINI V2', ownerNumber: '', prefix: '.',
  autoStatusSeen: true, autoStatusReact: false, antiDelete: true,
  welcome: false, logo: ''
};
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch {}
const saveSettings = () => fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));

let sock = null;
const msgStore = new Map();
const jid = n => (n || '').replace(/[^0-9]/g, '') + '@s.whatsapp.net';
const isOwner = sender => settings.ownerNumber && sender.startsWith(settings.ownerNumber.replace(/[^0-9]/g, ''));

async function connectBot(pairNumber, res) {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ logger: P({ level: 'silent' }), browser: ['Ubuntu', 'Chrome', '20.0.04'], auth: state, version });
  sock.ev.on('creds.update', saveCreds);

  if (pairNumber && !sock.authState.creds.registered) {
    await delay(3000);
    const code = await sock.requestPairingCode(pairNumber);
    if (res && !res.headersSent) res.json({ code: code?.match(/.{1,4}/g)?.join('-') || code });
  }

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log(settings.botName + ' connected');
      if (pairNumber) await sock.sendMessage(jid(pairNumber), { text: `✅ *${settings.botName}* connected!\nSettings: /settings` }).catch(() => {});
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) setTimeout(() => connectBot(), 3000);
      else fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    }
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (!settings.welcome || action !== 'add') return;
    for (const p of participants) {
      await sock.sendMessage(id, { text: `👋 Welcome @${p.split('@')[0]} to the group!\n> ${settings.botName}`, mentions: [p] }).catch(() => {});
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      try {
        if (!msg.message) continue;
        msgStore.set(msg.key.id, msg);
        if (msgStore.size > 500) msgStore.delete(msgStore.keys().next().value);

        const from = msg.key.remoteJid;
        const sender = msg.key.participant || from;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';

        // anti-delete
        const proto = msg.message.protocolMessage;
        if (settings.antiDelete && proto?.type === 0 && proto.key) {
          const old = msgStore.get(proto.key.id);
          const oldText = old?.message?.conversation || old?.message?.extendedTextMessage?.text;
          if (oldText && settings.ownerNumber) {
            await sock.sendMessage(jid(settings.ownerNumber), { text: `🗑️ *Anti-Delete*\nFrom: ${sender.split('@')[0]}\n\n${oldText}` });
          }
          continue;
        }

        // status seen / react
        if (from === 'status@broadcast') {
          if (settings.autoStatusSeen) await sock.readMessages([msg.key]).catch(() => {});
          if (settings.autoStatusReact) await sock.sendMessage(from, { react: { text: '❤️', key: msg.key } }, { statusJidList: [sender] }).catch(() => {});
          continue;
        }

        if (!text.startsWith(settings.prefix)) continue;
        const cmd = text.slice(settings.prefix.length).trim().split(/\s+/)[0].toLowerCase();
        const isGroup = from.endsWith('@g.us');
        const owner = isOwner(sender) || msg.key.fromMe;

        if (settings.mode === 'private' && !owner) continue;
        if (settings.mode === 'inbox' && isGroup && !owner) continue;
        if (settings.mode === 'group' && !isGroup && !owner) continue;

        if (cmd === 'ping') await sock.sendMessage(from, { text: '🏓 Pong!' }, { quoted: msg });
        if (cmd === 'alive') await sock.sendMessage(from, { text: `✅ *${settings.botName}* is alive!` }, { quoted: msg });
        if (cmd === 'menu') {
          const menu = `♠️ *${settings.botName}*\n\n${settings.prefix}menu\n${settings.prefix}ping\n${settings.prefix}alive\n\nMode: ${settings.mode}`;
          if (settings.logo) await sock.sendMessage(from, { image: { url: settings.logo }, caption: menu }, { quoted: msg });
          else await sock.sendMessage(from, { text: menu }, { quoted: msg });
        }
      } catch (e) { console.log('msg error', e.message); }
    }
  });
}

app.post('/pair', async (req, res) => {
  const number = (req.body.number || '').replace(/[^0-9]/g, '');
  if (number.length < 10) return res.json({ error: 'Invalid number' });
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  try { await connectBot(number, res); }
  catch (e) { if (!res.headersSent) res.json({ error: 'Failed, try again' }); }
});

const auth = (req, res, next) => {
  if (req.headers['x-admin-password'] !== (process.env.ADMIN_PASSWORD || 'ace123'))
    return res.status(401).json({ error: 'Wrong password' });
  next();
};
app.get('/api/settings', auth, (req, res) => res.json(settings));
app.post('/api/settings', auth, (req, res) => {
  const b = req.body || {};
  if (['private', 'inbox', 'group'].includes(b.mode)) settings.mode = b.mode;
  if (['.', '*', '/', '-', '+'].includes(b.prefix)) settings.prefix = b.prefix;
  settings.botName = String(b.botName || settings.botName).slice(0, 40);
  settings.ownerNumber = String(b.ownerNumber || '').replace(/[^0-9]/g, '');
  settings.logo = String(b.logo || '');
  for (const k of ['autoStatusSeen', 'autoStatusReact', 'antiDelete', 'welcome']) settings[k] = !!b[k];
  saveSettings();
  res.json({ ok: true, settings });
});
app.post('/api/restart', auth, (req, res) => { res.json({ ok: true }); setTimeout(() => process.exit(0), 500); });

app.get('/settings', (req, res) => res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bot Settings</title><style>body{font-family:sans-serif;background:#0b0b12;color:#fff;padding:20px;max-width:480px;margin:auto}
input,select,button{width:100%;padding:12px;margin:6px 0 14px;border-radius:10px;border:1px solid #333;background:#171724;color:#fff;box-sizing:border-box}
button{background:#7c3aed;font-weight:bold}label{font-size:14px;opacity:.85}.row{display:flex;justify-content:space-between;align-items:center}
.row input{width:auto;transform:scale(1.4)}</style>
<h2>♠️ Bot Settings</h2>
<label>Password</label><input id="pw" type="password">
<button onclick="load()">Login / Load</button>
<div id="form" style="display:none">
<label>Mode</label><select id="mode"><option>private</option><option>inbox</option><option>group</option></select>
<label>Bot Name</label><input id="botName">
<label>Owner Number (9477...)</label><input id="ownerNumber">
<label>Prefix</label><select id="prefix"><option>.</option><option>*</option><option>/</option><option>-</option><option>+</option></select>
<label>Bot Logo URL</label><input id="logo" placeholder="https://...jpg">
<div class="row"><span>Auto Status Seen</span><input type="checkbox" id="autoStatusSeen"></div>
<div class="row"><span>Auto Status React</span><input type="checkbox" id="autoStatusReact"></div>
<div class="row"><span>Anti-Delete</span><input type="checkbox" id="antiDelete"></div>
<div class="row"><span>Welcome</span><input type="checkbox" id="welcome"></div>
<button onclick="save()">💾 Save Settings</button>
<button style="background:#dc2626" onclick="restart()">🔄 Restart Bot</button>
</div><p id="out"></p>
<script>
const H=()=>({'Content-Type':'application/json','x-admin-password':pw.value});
async function load(){let r=await fetch('/api/settings',{headers:H()});let s=await r.json();
if(!r.ok)return out.textContent=s.error;form.style.display='block';
for(let k of['mode','botName','ownerNumber','prefix','logo'])document.getElementById(k).value=s[k]||'';
for(let k of['autoStatusSeen','autoStatusReact','antiDelete','welcome'])document.getElementById(k).checked=!!s[k];
out.textContent='Loaded ✅'}
async function save(){let b={};for(let k of['mode','botName','ownerNumber','prefix','logo'])b[k]=document.getElementById(k).value;
for(let k of['autoStatusSeen','autoStatusReact','antiDelete','welcome'])b[k]=document.getElementById(k).checked;
let r=await fetch('/api/settings',{method:'POST',headers:H(),body:JSON.stringify(b)});
out.textContent=r.ok?'Saved ✅':'Error ❌'}
async function restart(){if(!confirm('Restart bot?'))return;
await fetch('/api/restart',{method:'POST',headers:H()});out.textContent='Restarting... 30s inna'}
</script>`));

const PORT = process.env.PORT || 9090;
app.listen(PORT, () => console.log('ACE MINI V2 running on port ' + PORT));
if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) connectBot().catch(() => {});
