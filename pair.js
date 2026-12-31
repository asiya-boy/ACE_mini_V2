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
 
const movie = plugins.find(p => p.cmd === 'movie');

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
  try { sock?.end(undefined); } catch {}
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
     if (code === 440) setTimeout(() => connectBot(), 20000);
else if (code !== DisconnectReason.loggedOut) setTimeout(() => connectBot(), 3000);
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

        const quotedId = msg.message?.extendedTextMessage?.contextInfo?.stanzaId;
        if (!quotedId && (text.trim() === '1' || text.trim() === '01')) text = settings.prefix + 'menu';
        if (!quotedId && (text.trim() === '2' || text.trim() === '02')) text = settings.prefix + 'ping';

        const reply = t => sock.sendMessage(from, { text: t }, { quoted: msg });

        if (!text.startsWith(settings.prefix)) {
          if (movie) await movie.handleReply(sock, msg, { text, reply, sender });
          continue;
        }

        const parts = text.slice(settings.prefix.length).trim().split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const args = parts.slice(1);
        const q = args.join(' ');
        const isGroup = from.endsWith('@g.us');
        const owner = isOwner(sender) || msg.key.fromMe;

        if (cmd === 'login') {
          if (!owner) continue;
          otp = { code: String(crypto.randomInt(100000, 1000000)), expires: Date.now() + 10 * 60 * 1000 };
          await reply(`🔐 *${settings.botName} Login OTP*\n\n*${otp.code}*\n\nSettings page eke password box ekata meka danna.\nWinadi 10kin expire wenawa.`);
          continue;
        }

        if (settings.mode === 'private' && !owner) continue;
        if (settings.mode === 'inbox' && isGroup && !owner) continue;
        if (settings.mode === 'group' && !isGroup && !owner) continue;

        if (cmd === 'alive') {
          const now = new Date();
          const date = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' });
          const time = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' });
          const alive =
`乂  *${settings.botName.split('').join(' ')}*

┌  ❦  *User* : 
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
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ACE MINI V2</title>
<style>
*{box-sizing:border-box;font-family:'Courier New',monospace}
body{margin:0;min-height:100vh;color:#0ff;background:#000;overflow-x:hidden;padding:20px 14px 40px}
#matrix{position:fixed;inset:0;z-index:0;opacity:.55}
.wrap{max-width:470px;margin:auto;position:relative;z-index:2}
/* ---- INTRO ---- */
#intro{position:fixed;inset:0;z-index:99;background:#000;display:flex;flex-direction:column;
align-items:center;justify-content:center;transition:opacity .7s,visibility .7s}
#intro.hide{opacity:0;visibility:hidden}
#intro .spade{font-size:44px;animation:spinIn 1.1s ease both;filter:drop-shadow(0 0 16px #0ff)}
@keyframes spinIn{from{transform:rotateY(360deg) scale(0);opacity:0}to{transform:none;opacity:1}}
.ace{display:flex;gap:6px;margin-top:8px}
.ace span{font-size:88px;font-weight:900;color:#fff;line-height:1;
text-shadow:0 0 14px #0ff,0 0 42px #7c3aed,0 0 80px #06b6d4;
animation:letterIn .8s cubic-bezier(.2,1.6,.4,1) both}
.ace span:nth-child(1){animation-delay:.25s}
.ace span:nth-child(2){animation-delay:.55s}
.ace span:nth-child(3){animation-delay:.85s}
@keyframes letterIn{0%{opacity:0;transform:translateY(70px) rotateX(90deg) scale(.4)}
60%{opacity:1;transform:translateY(-10px) rotateX(0) scale(1.15)}
100%{opacity:1;transform:none}}
.mini{letter-spacing:12px;font-size:17px;color:#a78bfa;margin-top:10px;
animation:fadeUp .8s 1.25s both}
@keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.loadbar{width:210px;height:5px;background:#122;border-radius:99px;margin-top:26px;overflow:hidden;
animation:fadeUp .6s 1.35s both}
.loadbar i{display:block;height:100%;width:0;border-radius:99px;
background:linear-gradient(90deg,#7c3aed,#0ff);box-shadow:0 0 14px #0ff;
animation:load 1.7s 1.4s ease forwards}
@keyframes load{to{width:100%}}
.loadtxt{font-size:11px;letter-spacing:3px;color:#22ff88;margin-top:11px;animation:fadeUp .6s 1.45s both}
/* ---- PAGE ---- */
.logoWrap{text-align:center;margin-top:4px}
.logoWrap img{width:132px;height:132px;object-fit:contain;background:#000;padding:7px;
border-radius:50%;border:3px solid #0ff;
animation:pulse 2s infinite,floaty 3s ease-in-out infinite}
@keyframes pulse{0%,100%{box-shadow:0 0 16px #0ff,0 0 40px #7c3aed}50%{box-shadow:0 0 34px #0ff,0 0 80px #7c3aed}}
@keyframes floaty{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
h1{text-align:center;font-size:32px;letter-spacing:5px;margin:12px 0 2px;color:#fff;
text-shadow:0 0 12px #0ff,0 0 32px #7c3aed;animation:glitch 2.4s infinite}
@keyframes glitch{0%,92%,100%{transform:none}94%{transform:translateX(-3px)}96%{transform:translateX(3px)}}
.sub{text-align:center;letter-spacing:6px;font-size:11px;color:#a78bfa;margin-bottom:16px}
.term{background:rgba(0,10,10,.82);border:1px solid #0ff;border-radius:12px;padding:13px 15px;
min-height:118px;font-size:13px;line-height:1.75;color:#22ff88;box-shadow:0 0 22px rgba(0,255,255,.35);
white-space:pre-wrap;margin-bottom:16px}
.term .cur{animation:blink .7s infinite}
@keyframes blink{50%{opacity:0}}
.card{background:rgba(5,5,20,.86);border:1px solid rgba(0,255,255,.55);border-radius:18px;
padding:20px;backdrop-filter:blur(10px);box-shadow:0 0 32px rgba(124,58,237,.55)}
label{display:block;font-size:11px;letter-spacing:3px;color:#a78bfa;margin:0 0 7px}
input{width:100%;padding:14px;border-radius:10px;border:1px solid #0ff;background:#000;
color:#0ff;font-size:17px;outline:none;font-family:inherit}
input:focus{box-shadow:0 0 16px #0ff}
.go{width:100%;padding:16px;margin-top:16px;border:0;border-radius:12px;cursor:pointer;color:#fff;
font-weight:900;letter-spacing:3px;font-size:16px;font-family:inherit;position:relative;overflow:hidden;
background:linear-gradient(90deg,#7c3aed,#06b6d4,#7c3aed);background-size:200% 100%;
animation:slide 2s linear infinite;box-shadow:0 0 26px rgba(6,182,212,.7)}
@keyframes slide{to{background-position:200% 0}}
.go:active{transform:scale(.97)}
#choose{display:none;margin-top:18px;animation:pop .35s ease}
@keyframes pop{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
#choose p{text-align:center;color:#fff;margin:0 0 6px;letter-spacing:1px}
.opt{width:100%;padding:17px;margin-top:11px;border-radius:14px;cursor:pointer;color:#0ff;
border:1px solid #0ff;background:rgba(0,20,30,.75);font-size:16px;font-weight:900;
font-family:inherit;letter-spacing:2px;transition:.2s;box-shadow:inset 0 0 18px rgba(0,255,255,.15)}
.opt small{display:block;font-weight:400;opacity:.65;margin-top:5px;font-size:11px;letter-spacing:1px}
.opt:active{background:linear-gradient(90deg,#7c3aed,#06b6d4);color:#fff;transform:scale(.98)}
#out{text-align:center;min-height:24px;color:#22ff88;margin-top:16px}
#code{text-align:center;font-size:35px;font-weight:900;letter-spacing:5px;color:#fff;
text-shadow:0 0 18px #0ff;margin:8px 0}
#qrbox{text-align:center;display:none}
#qrbox img{width:270px;height:270px;background:#fff;padding:10px;border-radius:16px;
box-shadow:0 0 30px #0ff}
.hint{opacity:.65;font-size:12px;text-align:center;line-height:1.7;color:#c4b5fd}
.foot{text-align:center;opacity:.45;font-size:10px;letter-spacing:3px;margin-top:18px}
a{color:#0ff}
.scan{height:3px;background:linear-gradient(90deg,transparent,#0ff,transparent);
animation:scan 2.2s ease-in-out infinite;margin:12px 0}
@keyframes scan{0%,100%{opacity:.15;transform:scaleX(.4)}50%{opacity:1;transform:scaleX(1)}}
</style></head><body>
<div id="intro">
<div class="spade">♠️</div>
<div class="ace"><span>A</span><span>C</span><span>E</span></div>
<div class="mini">MINI V2</div>
<div class="loadbar"><i></i></div>
<div class="loadtxt">LOADING SYSTEM_</div>
</div>
<canvas id="matrix"></canvas>
<div class="wrap">
<div class="logoWrap"><img src="https://files.catbox.moe/sgmzfn.png" alt="ACE MINI V2"></div>
<h1>ACE MINI V2</h1><div class="sub">♠ WHATSAPP BOT SYSTEM ♠</div>
<div class="scan"></div>
<div class="term" id="term"></div>
<div class="card">
<label>&gt; WHATSAPP_NUMBER</label>
<input id="number" inputmode="numeric" placeholder="9477xxxxxxx">
<button class="go" onclick="showChoose()">⚡ PAIR ⚡</button>
<div id="choose">
<p>SELECT CONNECTION METHOD_</p>
<button class="opt" onclick="start('code')">🔢 PAIR CODE<small>ENTER CODE IN WHATSAPP</small></button>
<button class="opt" onclick="start('qr')">📷 QR CODE<small>SCAN QR TO CONNECT</small></button>
</div>
<p id="out"></p><div id="code"></div>
<div id="qrbox"><img id="qrimg"><p class="hint">WhatsApp &gt; Settings &gt; Linked Devices &gt; Link a Device<br>QR eka scan karanna. expire unoth auto aluth ekak ei.</p></div>
<p class="hint"><a href="/settings">[ ⚙ SETTINGS PANEL ]</a></p>
</div><div class="foot">POWERED BY ACE MINI V2 ♠ AURA_ACE</div></div>
<script>
setTimeout(()=>document.getElementById('intro').classList.add('hide'),3400);
// matrix rain
const cv=document.getElementById('matrix'),ctx=cv.getContext('2d');
let cols,drops;const chars='ACE01♠<>/{}#$%&*';
function resize(){cv.width=innerWidth;cv.height=innerHeight;cols=Math.floor(cv.width/16);
drops=Array(cols).fill(0).map(()=>Math.random()*40)}
resize();addEventListener('resize',resize);
setInterval(()=>{ctx.fillStyle='rgba(0,0,0,.08)';ctx.fillRect(0,0,cv.width,cv.height);
ctx.font='15px monospace';
for(let i=0;i<cols;i++){ctx.fillStyle=Math.random()>.92?'#a78bfa':'#00ff88';
ctx.fillText(chars[Math.floor(Math.random()*chars.length)],i*16,drops[i]*16);
if(drops[i]*16>cv.height&&Math.random()>.976)drops[i]=0;drops[i]++}},55);
// terminal typing
const lines=['> boot ACE_MINI_V2.sys ........ OK','> loading plugins ............ OK',
'> matrix core ................ ONLINE','> secure connection .......... READY',
'> enter number & press PAIR_'];
let li=0,ci=0,txt='';
function type(){const term=document.getElementById('term');
if(li<lines.length){if(ci<=lines[li].length){term.innerHTML=txt+lines[li].slice(0,ci)+'<span class="cur">█</span>';ci++;setTimeout(type,26)}
else{txt+=lines[li]+'\\n';li++;ci=0;setTimeout(type,240)}}
else term.innerHTML=txt+'<span class="cur">█</span>'}
setTimeout(type,3500);
let timer=null;
function showChoose(){
let n=number.value.replace(/[^0-9]/g,'');
if(n.length<10)return out.textContent='[ERROR] Number eka hariyata danna, 9477xxxxxxx wage';
out.textContent='';choose.style.display='block';
choose.scrollIntoView({behavior:'smooth'})}
async function start(method){
let n=number.value.replace(/[^0-9]/g,'');
choose.style.display='none';
out.textContent='[....] Poddak inna...';code.textContent='';qrbox.style.display='none';
let r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify({number:n,method})});
let d=await r.json();
if(d.error)return out.textContent='[ERROR] '+d.error;
if(method==='code'){out.textContent='[OK] Me code eka WhatsApp eke danna:';code.textContent=d.code}
else{out.textContent='[....] QR eka hadenawa...';
clearInterval(timer);
timer=setInterval(async()=>{
let q=await (await fetch('/api/qr')).json();
if(q.connected){clearInterval(timer);qrbox.style.display='none';
out.textContent='[ONLINE] CONNECTED! WhatsApp eke connected msg eka balanna'}
else if(q.qr){qrbox.style.display='block';out.textContent='[SCAN] QR eka scan karanna';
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
