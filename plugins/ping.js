module.exports = {
  cmd: 'ping',
  alias: ['p'],
  desc: 'bot wada da balanna',
  run: async ({ reply }) => {
    const start = Date.now();
    await reply('🏓 Pong!');
    await reply(`⚡ Speed: ${Date.now() - start}ms`);
  }
};
