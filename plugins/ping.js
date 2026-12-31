module.exports = {
  cmd: 'ping',
  alias: ['p'],
  desc: 'bot speed balanna',
  run: async ({ msg, reply, settings }) => {
    const speed = Date.now() - (msg.messageTimestamp * 1000);
    const up = process.uptime();
    const h = Math.floor(up / 3600), m = Math.floor(up % 3600 / 60), s = Math.floor(up % 60);
    const text =
`╭─❖ *${settings.botName}* ❖─╮
│
│ 🏓 *P O N G !*
│
│ ⚡ *Speed* : ${speed} ms
│ ⏱️ *Uptime* : ${h}h ${m}m ${s}s
│
╰───────────────❖
> _Powered by ACE MINI V2_ ♠️`;
    await reply(text);
  }
};
