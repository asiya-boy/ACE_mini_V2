const axios = require('axios');
const yts = require('yt-search');

module.exports = {
  cmd: 'song',
  alias: ['play', 'mp3'],
  desc: 'song download karanna',
  run: async ({ sock, msg, from, q, reply, settings }) => {
    if (!q) return reply('🎵 *Usage:* .song <name / youtube link>\nExample: .song shape of you');
    try {
      await reply('🔎 *Searching...*');
      let url = q.trim();
      if (!/youtu\.?be/.test(url)) {
        const res = await yts(url);
        if (!res.videos.length) return reply('❌ Song eka hoyaganna ba bn.');
        url = res.videos[0].url;
      }
      const { data } = await axios.get('https://cloud-dev-api-v1-ofc.vercel.app/api/download/ytmp3', {
        params: { url, quality: 128 },
        timeout: 60000
      });
      const r = data.result;
      if (!data.status || !r?.downloadUrl) return reply('❌ Download link eka ganna ba, passe try karanna.');
      const caption =
`╭─❖ *${settings.botName}* ❖─╮
│
│ 🎵 *${r.title}*
│ ⏱️ *Duration* : ${r.duration}
│ 🎧 *Quality* : ${r.quality}kbps
│
╰───────────────❖
> _Powered by ACE MINI V2_ ♠️`;
      await sock.sendMessage(from, { image: { url: r.thumbnail }, caption }, { quoted: msg });
      await sock.sendMessage(from, {
        audio: { url: r.downloadUrl },
        mimetype: 'audio/mpeg',
        fileName: `${r.title}.mp3`
      }, { quoted: msg });
    } catch (e) {
      console.error(e);
      await reply('❌ Error ekak awa bn, passe try karanna.');
    }
  }
};
