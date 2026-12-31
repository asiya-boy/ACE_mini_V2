const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const P = require('pino');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, delay, DisconnectReason } = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.get(['/', '/connect'], connectPage);
app.use(express.static(path.join(__dirname, 'public')));

fs.mkdirSync(path.join(__dirname, 'sessions'), { recursive: true });
const SETTINGS_FILE = path.join(__dirname, 'sessions', 'settings.json');
const AUTH_DIR = path.join(__dirname, 'sessions', 'main');
const SITE = 'https://aceminiv2-production.up.railway.app';
const DEFAULT_LOGO = 'https://files.catbox.moe/sgmzfn.png';
let settings = {
  mode: 'private', botName: 'ACE MINI V2', ownerNumber: '', prefix: '.',
  autoStatusSeen: true, autoStatusReact: false, antiDelete: true,
  welcome: false, logo: '', aliveLogo: ''
};
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch {}
const saveSettings = () => fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
const logoUrl = () => settings.logo || DEFAULT_LOGO;
const aliveUrl = () => settings.aliveLogo || logoUrl();

// ---- plugin loader ----
const plugins = [];
try {
  for (const file of fs.readdirSync(path.join(__dirname, 'plugins')).filter(f => f.endsWith('.js'))) {
    const p = require(path.join(__dirname, 'plugins', file));
    (Array.isArray(p) ? p : [p]).forEach(x => x && x.cmd && plugins.push(x));
    console.log('plugin loaded:', file);
  }
} catch (e) { console.log('no plugins folder yet'); }

let sock = null;
let connected = false;
let pendingPair = '';
let currentQR = '';
let otp = { code: '', expires: 0 };
const msgStore = new Map();
const jid = n => (n || '').replace(/[^0-9]/g, '') + '@s.whatsapp.net';
const isOwner = sender => settings.ownerNumber && sender.startsWith(settings.ownerNumber.replace(/[^0-9]/g, ''));
const uptime = () => {
  const s = Math.floor(process.uptime());
  return Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm ' + (s % 60) + 's';
};

async function connectBot(pairNumber, res, method) {
  if (pairNumber) pendingPair = pairNumber;
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ logger: P({ level: 'silent' }), browser: ['Ubuntu', 'Chrome', '20.0.04'], auth: state, version });
  sock.ev.on('creds.update', saveCreds);

  if (pairNumber && method !== 'qr' && !sock.authState.creds.registered) {
    await delay(3000);
    const code = await sock.requestPairingCode(pairNumber);
    if (res && !res.headersSent) res.json({ code: code?.match(/.{1,4}/g)?.join('-') || code });
  }

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) currentQR = qr;
    if (connection === 'open') {
      connected = true;
      currentQR = '';
      console.log(settings.botName + ' connected');
      if (pendingPair) {
        const pairNumber = pendingPair;
        pendingPair = '';
        const time = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo' });
        const text =
`╭━━━〔 ♠️ *${settings.botName}* 〕━━━┈⊷
┃
┃ ✅ *BOT CONNECTED SUCCESSFULLY*
┃
┃ 👑 *Owner:* ${pairNumber}
┃ ⚙️ *Mode:* ${settings.mode}
┃ 🔣 *Prefix:* ${settings.prefix}
┃ 🧩 *Plugins:* ${plugins.length} commands
┃ 🕐 *Time:* ${time}
┃
┃ ━━━━━━━━━━━━━━━
┃ 📋 *${settings.prefix}menu* - commands balanna
┃ 🔐 *${settings.prefix}login* - settings OTP ganna
┃ 🏓 *${settings.prefix}ping* - bot alive da balanna
┃
┃ 🌐 *Settings Panel:*
┃ ${SITE}/settings
┃
╰━━━━━━━━━━━━━━━━━━┈⊷
> _Powered by ACE MINI V2_ ♠️`;
        await delay(2000);
        try {
          await sock.sendMessage(jid(pairNumber), { image: { url: logoUrl() }, caption: text });
          console.log('connected msg sent to', pairNumber);
        } catch (e) {
          console.log('connected msg image fail, text yawannam', e.message);
          await sock.sendMessage(jid(pairNumber), { text }).catch(err => console.log('connected msg fail', err.message));
        }
      }
    }
    if (connection === 'close') {
      connected = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log('connection closed, code:', code);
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
        let text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';

        const proto = msg.message.protocolMessage;
        if (settings.antiDelete && proto?.type === 0 && proto.key) {
          const old = msgStore.get(proto.key.id);
          const oldText = old?.message?.conversation || old?.message?.extendedTextMessage?.text;
          if (oldText && settings.ownerNumber) {
            await sock.sendMessage(jid(settings.ownerNumber), { text: `🗑️ *Anti-Delete*\nFrom: ${sender.split('@')[0]}\n\n${oldText}` });
          }
          continue;
        }

        if (from === 'status@broadcast') {
          if (settings.autoStatusSeen) await sock.readMessages([msg.key]).catch(() => {});
          if (settings.autoStatusReact) await sock.sendMessage(from, { react: { text: '❤️', key: msg.key } }, { statusJidList: [sender] }).catch(() => {});
          continue;
        }

        if (text.trim() === '1' || text.trim() === '01') text = settings.prefix + 'menu';
        if (text.trim() === '2' || text.trim() === '02') text = settings.prefix + 'ping';

        if (!text.startsWith(settings.prefix)) continue;
        const parts = text.slice(settings.prefix.length).trim().split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const args = parts.slice(1);
        const q = args.join(' ');
        const isGroup = from.endsWith('@g.us');
        const owner = isOwner(sender) || msg.key.fromMe;
        const reply = t => sock.sendMessage(from, { text: t }, { quoted: msg });

        if (cmd === 'login') {
          if (!owner) continue;
          otp = { code: String(crypto.randomInt(100000, 1000000)), expires: Date.now() + 10 * 60 * 1000 };
          await reply(`🔐 *${settings.botName} Login OTP*\n\n*${otp.code}*\n\nSettings page eke password box ekata meka danna.\nWinadi 10kin expire wenawa.`);
          continue;
        }

        if (settings.mode === 'private' && !owner) continue;
        if (settings.mode === 'inbox' && isGroup && !owner) continue;
        if (settings.mode === 'group' && !isGroup && !owner) continue;

        if (cmd === 'ping') { await reply('🏓 Pong!'); continue; }
        if (cmd === 'alive') {
          const now = new Date();
          const date = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' });
          const time = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' });
          const alive =
`乂  *${settings.botName.split('').join(' ')}*

┌  ◦  *User* : 𝒂𝒖𝒓𝒂_𝑨𝑪𝑬..⤇
│  ◦  *Mode* : ${settings.mode}
│  ◦  *Commands* : ${plugins.length + 4} Total
│  ◦  *Date* : ${date}
│  ◦  *Time* : ${time}
│  ◦  *Uptime* : ${uptime()}
│  ◦  *Prefix* : [ ${settings.prefix} ]
└  ◦  *Settings* : ${SITE}/settings

*Reply with a number:*
┌  ◦  *01.* Open Menu
└  ◦  *02.* Check Ping

© ꜱɪᴍᴘʟᴇ ᴡʜᴀᴛꜱᴀᴘᴘ ʙᴏᴛ
> ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴀᴄᴇ ᴍɪɴɪ ᴠ2`;
          try {
            await sock.sendMessage(from, { image: { url: aliveUrl() }, caption: alive }, { quoted: msg });
          } catch (e) { await reply(alive); }
          continue;
        }
        if (cmd === 'menu') {
          const list = plugins.map(p => `${settings.prefix}${p.cmd}${p.desc ? ' - ' + p.desc : ''}`).join('\n');
          const menu =
`╭━━━〔 ♠️ *${settings.botName}* 〕━━━┈⊷
┃ 👑 *Owner:* ${settings.ownerNumber || '-'}
┃ ⚙️ *Mode:* ${settings.mode} | *Prefix:* ${settings.prefix}
╰━━━━━━━━━━━━━━━━━━┈⊷

*📌 MAIN*
${settings.prefix}menu
${settings.prefix}ping
${settings.prefix}alive
${settings.prefix}login

*🧩 PLUGINS (${plugins.length})*
${list || 'thama plugins na'}

> _Powered by ACE MINI V2_ ♠️`;
          try {
            await sock.sendMessage(from, { image: { url: logoUrl() }, caption: menu }, { quoted: msg });
          } catch (e) { await reply(menu); }
          continue;
        }

        const plugin = plugins.find(p => p.cmd === cmd || (p.alias || []).includes(cmd));
        if (plugin) await plugin.run({ sock, msg, from, sender, args, q, reply, settings, isGroup, owner });
      } catch (e) { console.log('msg error', e.message); }
    }
  });
}

app.post('/pair', async (req, res) => {
  const number = (req.body.number || '').replace(/[^0-9]/g, '');
  const method = req.body.method === 'qr' ? 'qr' : 'code';
  if (number.length < 10) return res.json({ error: 'Invalid number' });
  settings.ownerNumber = number;
  saveSettings();
  currentQR = '';
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  try {
    if (method === 'qr') { connectBot(number, null, 'qr'); return res.json({ ok: true, method }); }
    await connectBot(number, res, 'code');
  } catch (e) { if (!res.headersSent) res.json({ error: 'Failed, try again' }); }
});
app.get('/api/qr', (req, res) => res.json({ qr: currentQR, connected }));

function connectPage(req, res) {
  res.send(`<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ACE MINI V2 | Connect</title>
<style>
*{box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}
body{margin:0;min-height:100vh;color:#fff;padding:24px 16px 40px;
background:radial-gradient(600px 300px at 20% 0%,rgba(124,58,237,.45),transparent),
radial-gradient(600px 300px at 90% 20%,rgba(6,182,212,.35),transparent),#05050d}
.wrap{max-width:460px;margin:auto}
.logo{text-align:center;font-size:54px;filter:drop-shadow(0 0 18px #7c3aed)}
h1{text-align:center;margin:4px 0 2px;letter-spacing:3px;font-size:28px;
background:linear-gradient(90deg,#a78bfa,#22d3ee);-webkit-background-clip:text;color:transparent}
.sub{text-align:center;opacity:.6;font-size:12px;letter-spacing:4px;margin-bottom:18px}
.card{background:rgba(255,255,255,.05);border:1px solid rgba(167,139,250,.35);border-radius:20px;
padding:20px;backdrop-filter:blur(14px);box-shadow:0 0 35px rgba(124,58,237,.25)}
label{display:block;font-size:12px;letter-spacing:2px;opacity:.7;margin:14px 0 6px;text-transform:uppercase}
input{width:100%;padding:13px;border-radius:12px;border:1px solid rgba(255,255,255,.15);
background:rgba(0,0,0,.4);color:#fff;font-size:16px;outline:none}
.go{width:100%;padding:15px;margin-top:18px;border:0;border-radius:12px;cursor:pointer;
font-weight:900;letter-spacing:2px;color:#fff;font-size:16px;
background:linear-gradient(90deg,#7c3aed,#06b6d4);box-shadow:0 6px 24px rgba(124,58,237,.45)}
#choose{display:none;margin-top:18px}
#choose p{text-align:center;opacity:.8;margin:0 0 12px}
.opt{width:100%;padding:16px;margin-top:10px;border-radius:14px;cursor:pointer;color:#fff;
border:1px solid rgba(167,139,250,.5);background:rgba(0,0,0,.4);font-size:16px;font-weight:800}
.opt small{display:block;font-weight:400;opacity:.6;margin-top:4px;font-size:12px}
.opt:active{background:linear-gradient(90deg,#7c3aed,#06b6d4)}
#out{text-align:center;min-height:24px;color:#22d3ee;margin-top:16px}
#code{text-align:center;font-size:34px;font-weight:900;letter-spacing:4px;margin:10px 0}
#qrbox{text-align:center;display:none}
#qrbox img{width:270px;height:270px;background:#fff;padding:10px;border-radius:16px}
.hint{opacity:.6;font-size:13px;text-align:center;line-height:1.6}
.foot{text-align:center;opacity:.4;font-size:11px;letter-spacing:2px;margin-top:18px}
a{color:#22d3ee}
</style></head><body><div class="wrap">
<div class="logo">♠️</div><h1>ACE MINI V2</h1><div class="sub">CONNECT BOT</div>
<div class="card">
<label>WhatsApp Number</label>
<input id="number" inputmode="numeric" placeholder="9477xxxxxxx">
<button class="go" id="pairBtn" onclick="showChoose()">🔗 PAIR</button>
<div id="choose">
<p>Kohomada connect karanne?</p>
<button class="opt" onclick="start('code')">🔢 PAIR CODE<small>Code ekak WhatsApp eke gahanna</small></button>
<button class="opt" onclick="start('qr')">📷 QR CODE<small>QR eka scan karanna</small></button>
</div>
<p id="out"></p><div id="code"></div>
<div id="qrbox"><img id="qrimg"><p class="hint">WhatsApp &gt; Settings &gt; Linked Devices &gt; Link a Device<br>QR eka scan karanna. expire unoth auto aluth ekak ei.</p></div>
<p class="hint"><a href="/settings">⚙️ Settings Panel</a></p>
</div><div class="foot">POWERED BY ACE MINI V2</div></div>
<script>
let timer=null;
function showChoose(){
let n=number.value.replace(/[^0-9]/g,'');
if(n.length<10)return out.textContent='❌ Number eka hariyata danna, 9477xxxxxxx wage';
out.textContent='';choose.style.display='block'}
async function start(method){
let n=number.value.replace(/[^0-9]/g,'');
choose.style.display='none';
out.textContent='⏳ Poddak inna...';code.textContent='';qrbox.style.display='none';
let r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify({number:n,method})});
let d=await r.json();
if(d.error)return out.textContent='❌ '+d.error;
if(method==='code'){out.textContent='✅ Me code eka WhatsApp eke danna:';code.textContent=d.code}
else{out.textContent='⏳ QR eka hadenawa...';
clearInterval(timer);
timer=setInterval(async()=>{
let q=await (await fetch('/api/qr')).json();
if(q.connected){clearInterval(timer);qrbox.style.display='none';
out.textContent='🟢 CONNECTED! WhatsApp eke connected msg eka balanna'}
else if(q.qr){qrbox.style.display='block';out.textContent='📷 QR eka scan karanna';
qrimg.src='https://api.qrserver.com/v1/create-qr-code/?size=300x300&data='+encodeURIComponent(q.qr)}
},2000)}}
</script></body></html>`);
}

const auth = (req, res, next) => {
  const given = req.headers['x-admin-password'] || '';
  const otpOk = otp.code && given === otp.code && Date.now() < otp.expires;
  if (given !== (process.env.ADMIN_PASSWORD || 'ace123') && !otpOk)
    return res.status(401).json({ error: 'Wrong / expired OTP' });
  next();
};
app.get('/api/settings', auth, (req, res) => res.json({ ...settings, connected }));
app.post('/api/settings', auth, (req, res) => {
  const b = req.body || {};
  if (['private', 'inbox', 'group'].includes(b.mode)) settings.mode = b.mode;
  if (['.', '*', '/', '-', '+'].includes(b.prefix)) settings.prefix = b.prefix;
  settings.botName = String(b.botName || settings.botName).slice(0, 40);
  settings.ownerNumber = String(b.ownerNumber || '').replace(/[^0-9]/g, '');
  settings.logo = String(b.logo || '');
  settings.aliveLogo = String(b.aliveLogo || '');
  for (const k of ['autoStatusSeen', 'autoStatusReact', 'antiDelete', 'welcome']) settings[k] = !!b[k];
  saveSettings();
  res.json({ ok: true, settings });
});
app.post('/api/restart', auth, (req, res) => { res.json({ ok: true }); setTimeout(() => process.exit(0), 500); });

app.get('/settings', (req, res) => res.send(`<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ACE MINI V2 | Control Panel</title>
<style>
*{box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}
body{margin:0;min-height:100vh;color:#fff;padding:24px 16px 40px;
background:radial-gradient(600px 300px at 20% 0%,rgba(124,58,237,.45),transparent),
radial-gradient(600px 300px at 90% 20%,rgba(6,182,212,.35),transparent),#05050d}
.wrap{max-width:480px;margin:auto}
.logo{text-align:center;font-size:54px;filter:drop-shadow(0 0 18px #7c3aed)}
h1{text-align:center;margin:4px 0 2px;letter-spacing:3px;font-size:28px;
background:linear-gradient(90deg,#a78bfa,#22d3ee);-webkit-background-clip:text;color:transparent}
.sub{text-align:center;opacity:.6;font-size:12px;letter-spacing:4px;margin-bottom:18px}
.card{background:rgba(255,255,255,.05);border:1px solid rgba(167,139,250,.35);border-radius:20px;
padding:20px;backdrop-filter:blur(14px);box-shadow:0 0 35px rgba(124,58,237,.25)}
.status{display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.35);
border:1px solid rgba(255,255,255,.1);padding:12px 14px;border-radius:14px;margin-bottom:18px;font-size:14px}
.dot{width:11px;height:11px;border-radius:50%;background:#ef4444;box-shadow:0 0 12px #ef4444}
.dot.on{background:#22c55e;box-shadow:0 0 12px #22c55e}
label{display:block;font-size:12px;letter-spacing:2px;opacity:.7;margin:14px 0 6px;text-transform:uppercase}
input,select{width:100%;padding:13px;border-radius:12px;border:1px solid rgba(255,255,255,.15);
background:rgba(0,0,0,.4);color:#fff;font-size:15px;outline:none}
button{width:100%;padding:14px;margin-top:18px;border:0;border-radius:12px;cursor:pointer;
font-weight:800;letter-spacing:1px;color:#fff;background:linear-gradient(90deg,#7c3aed,#06b6d4)}
.danger{background:linear-gradient(90deg,#dc2626,#f97316)}
.row{display:flex;justify-content:space-between;align-items:center;padding:13px 2px;
border-bottom:1px solid rgba(255,255,255,.07);font-size:15px}
.switch{position:relative;width:52px;height:28px;flex:none}
.switch input{display:none}
.track{position:absolute;inset:0;background:#2a2a3d;border-radius:99px;transition:.25s;cursor:pointer}
.track:before{content:'';position:absolute;width:22px;height:22px;left:3px;top:3px;
background:#fff;border-radius:50%;transition:.25s}
.switch input:checked + .track{background:linear-gradient(90deg,#7c3aed,#06b6d4)}
.switch input:checked + .track:before{transform:translateX(24px)}
#out{text-align:center;min-height:20px;color:#22d3ee;font-size:14px}
.foot{text-align:center;opacity:.4;font-size:11px;letter-spacing:2px;margin-top:18px}
a{color:#22d3ee}
</style></head><body><div class="wrap">
<div class="logo">♠️</div><h1>ACE MINI V2</h1><div class="sub">CONTROL PANEL</div>
<div class="card">
<div class="status"><span class="dot" id="dot"></span><span id="st">Bot status: login to check</span></div>
<label>Login OTP</label><input id="pw" inputmode="numeric" placeholder="Bot ta .login yawala OTP eka ganna">
<button onclick="load()">⚡ LOGIN / LOAD</button>
<div id="form" style="display:none">
<label>Bot Mode</label><select id="mode"><option>private</option><option>inbox</option><option>group</option></select>
<label>Bot Name</label><input id="botName">
<label>Owner Number</label><input id="ownerNumber" placeholder="9477xxxxxxx">
<label>Prefix</label><select id="prefix"><option>.</option><option>*</option><option>/</option><option>-</option><option>+</option></select>
<label>Bot Logo URL (Connected / Menu)</label><input id="logo" placeholder="https://...png">
<label>Alive Photo URL</label><input id="aliveLogo" placeholder="https://...png">
<div class="row"><span>👁️ Auto Status Seen</span><label class="switch"><input type="checkbox" id="autoStatusSeen"><span class="track"></span></label></div>
<div class="row"><span>❤️ Auto Status React</span><label class="switch"><input type="checkbox" id="autoStatusReact"><span class="track"></span></label></div>
<div class="row"><span>🗑️ Anti-Delete</span><label class="switch"><input type="checkbox" id="antiDelete"><span class="track"></span></label></div>
<div class="row"><span>👋 Welcome Message</span><label class="switch"><input type="checkbox" id="welcome"><span class="track"></span></label></div>
<button onclick="save()">💾 SAVE SETTINGS</button>
<button class="danger" onclick="restart()">🔄 RESTART BOT</button>
</div><p id="out"></p>
<p style="text-align:center"><a href="/">🔗 Pair Page</a></p>
</div><div class="foot">POWERED BY ACE MINI V2</div></div>
<script>
const H=()=>({'Content-Type':'application/json','x-admin-password':pw.value});
async function load(){let r=await fetch('/api/settings',{headers:H()});let s=await r.json();
if(!r.ok)return out.textContent='❌ '+s.error;form.style.display='block';
dot.className='dot'+(s.connected?' on':'');
st.textContent='Bot status: '+(s.connected?'🟢 ONLINE':'🔴 OFFLINE - pair karanna');
for(let k of['mode','botName','ownerNumber','prefix','logo','aliveLogo'])document.getElementById(k).value=s[k]||'';
for(let k of['autoStatusSeen','autoStatusReact','antiDelete','welcome'])document.getElementById(k).checked=!!s[k];
out.textContent='Loaded ✅'}
async function save(){let b={};for(let k of['mode','botName','ownerNumber','prefix','logo','aliveLogo'])b[k]=document.getElementById(k).value;
for(let k of['autoStatusSeen','autoStatusReact','antiDelete','welcome'])b[k]=document.getElementById(k).checked;
let r=await fetch('/api/settings',{method:'POST',headers:H(),body:JSON.stringify(b)});
out.textContent=r.ok?'Saved ✅':'Error ❌'}
async function restart(){if(!confirm('Restart bot?'))return;
await fetch('/api/restart',{method:'POST',headers:H()});out.textContent='Restarting... 30s inna'}
</script></body></html>`));

const PORT = process.env.PORT || 9090;
app.listen(PORT, () => console.log('ACE MINI V2 running on port ' + PORT));
if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) connectBot().catch(() => {});
