const commands = [];

function cmd(info, func) {
    const data = { ...info, function: func };
    if (!data.pattern && !data.on) return;
    commands.push(data);
    return data;
}

module.exports = { cmd, commands };