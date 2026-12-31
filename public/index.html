<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ACE_MINI_V2 | Pairing Terminal</title>
<style>
*{box-sizing:border-box;font-family:'Courier New',monospace}
body{margin:0;min-height:100vh;background:#020604;color:#00ff9d;overflow-x:hidden;padding:28px 16px 40px}
#matrix{position:fixed;inset:0;opacity:.28;z-index:0}
body:after{content:'';position:fixed;inset:0;pointer-events:none;z-index:2;
background:repeating-linear-gradient(0deg,rgba(0,0,0,.22) 0 1px,transparent 1px 3px)}
.wrap{max-width:520px;margin:auto;position:relative;z-index:3;text-align:center}
.logo{font-size:64px;filter:drop-shadow(0 0 22px #00ff9d)}
h1{margin:6px 0 0;font-size:34px;letter-spacing:4px;color:#eafff5;
text-shadow:2px 0 #ff004c,-2px 0 #00e5ff,0 0 24px #00ff9d;animation:glitch 2.4s infinite}
@keyframes glitch{0%,92%{transform:none}94%{transform:translateX(2px) skewX(4deg)}96%{transform:translateX(-2px)}98%{transform:none}}
.sub{letter-spacing:5px;font-size:11px;opacity:.75;margin:8px 0 20px}
.term{text-align:left;background:rgba(0,10,5,.82);border:1px solid rgba(0,255,157,.45);
border-radius:14px;padding:14px 16px;font-size:13px;line-height:1.7;min-height:96px;
box-shadow:0 0 28px rgba(0,255,157,.18),inset 0 0 24px rgba(0,255,157,.06)}
.term .dim{opacity:.55}.cursor{display:inline-block;width:8px;height:15px;background:#00ff9d;vertical-align:-2px;animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.btn{display:block;width:100%;margin-top:16px;padding:19px;border-radius:14px;cursor:pointer;
text-decoration:none;font-weight:900;letter-spacing:2px;font-size:16px;transition:.2s;position:relative}
.btn:active{transform:scale(.98)}
.pair{color:#00150b;background:linear-gradient(90deg,#00ff9d,#00e5ff);border:0;
box-shadow:0 0 30px rgba(0,255,157,.45)}
.set{color:#e9d5ff;background:rgba(124,58,237,.14);border:1px solid #a855f7;
box-shadow:0 0 26px rgba(168,85,247,.35)}
.btn small{display:block;font-size:10px;letter-spacing:3px;opacity:.75;margin-top:4px;font-weight:400}
.panel{display:none;margin-top:16px;background:rgba(0,10,5,.88);border:1px solid rgba(0,229,255,.5);
border-radius:16px;padding:20px;box-shadow:0 0 30px rgba(0,229,255,.2)}
label{display:block;text-align:left;font-size:11px;letter-spacing:3px;opacity:.8;margin-bottom:8px}
input{width:100%;padding:15px;border-radius:10px;border:1px solid rgba(0,255,157,.5);
background:#000;color:#00ff9d;font-size:17px;letter-spacing:2px;outline:none;font-family:inherit}
input:focus{box-shadow:0 0 0 3px rgba(0,255,157,.2)}
.go{width:100%;margin-top:14px;padding:15px;border:0;border-radius:10px;cursor:pointer;
background:linear-gradient(90deg,#00ff9d,#00e5ff);color:#00150b;font-weight:900;letter-spacing:2px;font-family:inherit}
#code{display:none;margin-top:16px;padding:18px;border:1px dashed #00ff9d;border-radius:12px;
font-size:30px;font-weight:900;letter-spacing:5px;color:#fff;text-shadow:0 0 18px #00ff9d;cursor:pointer}
#msg{font-size:13px;min-height:18px;color:#00e5ff}
.foot{margin-top:24px;font-size:10px;letter-spacing:3px;opacity:.45}
</style></head><body>
<canvas id="matrix"></canvas>
<div class="wrap">
<div class="logo">♠️</div>
<h1>ACE_MINI_V2</h1>
<div class="sub">// WHATSAPP BOT TERMINAL //</div>

<div class="term" id="term"></div>

<button class="btn pair" onclick="showPair()">⚡ 1. PAIR ACE_MINI_V2<small>CONNECT YOUR WHATSAPP NUMBER</small></button>
<a class="btn set" href="/settings">⚙️ 2. SETTINGS<small>BOT CONTROL PANEL</small></a>

<div class="panel" id="panel">
<label>&gt; ENTER WHATSAPP NUMBER</label>
<input id="num" inputmode="numeric" placeholder="9477xxxxxxx">
<button class="go" onclick="pair()">[ GENERATE PAIR CODE ]</button>
<div id="code" onclick="copyCode()"></div>
<p id="msg"></p>
</div>

<div class="foot">ACE_MINI_V2 © 2026 | SYSTEM ONLINE</div>
</div>
<script>
// matrix rain
const c=document.getElementById('matrix'),x=c.getContext('2d');
function rs(){c.width=innerWidth;c.height=innerHeight}rs();addEventListener('resize',rs);
const chars='01ACE♠<>/\\#$@';let drops=Array(90).fill(0).map(()=>Math.random()*50);
setInterval(()=>{x.fillStyle='rgba(2,6,4,.12)';x.fillRect(0,0,c.width,c.height);
x.fillStyle='#00ff9d';x.font='14px monospace';
drops.forEach((y,i)=>{x.fillText(chars[Math.random()*chars.length|0],i*16,y*16);
drops[i]=y*16>c.height&&Math.random()>.976?0:y+1})},55);

// terminal typing
const lines=['> initializing ACE_MINI_V2 ...','> secure connection [OK]','> pairing module loaded [OK]','> awaiting user command_'];
let li=0,ci=0,html='';
(function type(){const t=document.getElementById('term');
if(li>=lines.length){t.innerHTML=html+'<span class="cursor"></span>';return}
ci++;t.innerHTML=html+lines[li].slice(0,ci)+'<span class="cursor"></span>';
if(ci>=lines[li].length){html+=lines[li]+'<br>';li++;ci=0;setTimeout(type,260)}
else setTimeout(type,26)})();

function showPair(){panel.style.display='block';panel.scrollIntoView({behavior:'smooth'});num.focus()}
async function pair(){
  const n=num.value.replace(/[^0-9]/g,'');
  if(n.length<10)return msg.textContent='❌ hari number ekak danna (94...)';
  msg.textContent='> generating code...';code.style.display='none';
  try{
    const r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:n})});
    const d=await r.json();
    if(d.code){code.textContent=d.code;code.style.display='block';
      msg.textContent='WhatsApp > Linked Devices > Link with phone number > me code eka danna. code eka obuwama copy wenawa.'}
    else msg.textContent='❌ '+(d.error||'failed, aye try karanna');
  }catch(e){msg.textContent='❌ server error, tikak inna aye try karanna'}
}
function copyCode(){navigator.clipboard.writeText(code.textContent.replace(/-/g,''));
msg.textContent='✅ code copied!'}
</script></body></html>
