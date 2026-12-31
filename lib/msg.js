function sms(conn, mek) {
    const m = {};
    m.key = mek.key;
    m.message = mek.message;
    m.sender = mek.key.participant || mek.key.remoteJid;
    m.chat = mek.key.remoteJid;
    m.reply = (text) => conn.sendMessage(m.chat, { text }, { quoted: mek });
    m.react = (emoji) => conn.sendMessage(m.chat, { react: { text: emoji, key: mek.key } });
    return m;
}

module.exports = { sms };