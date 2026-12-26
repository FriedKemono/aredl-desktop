'use strict';
// The bot's connection to Discord's gateway, so slash commands can be answered while the app is open. No intents: only interactions arrive.
const WebSocket = require('ws');

function createBot({ token, onReady, onInteraction, onState }) {
  let ws = null, beat = null, first = null, retry = null, seq = null, acked = true, wait = 5000, stopped = false;
  const clear = () => { clearInterval(beat); clearTimeout(first); };
  const send = (op, d) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op, d })); };
  const heartbeat = () => { if (!acked) return ws.terminate(); acked = false; send(1, seq); };
  function connect() {
    if (stopped) return;
    onState('connecting');
    seq = null; acked = true;
    ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');
    ws.on('message', (data) => {
      let p; try { p = JSON.parse(data); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        clear();
        const every = p.d.heartbeat_interval;
        first = setTimeout(() => { heartbeat(); beat = setInterval(heartbeat, every); }, every * Math.random());
        send(2, { token, intents: 0, properties: { os: process.platform, browser: 'aredl-desktop', device: 'aredl-desktop' } });
      } else if (p.op === 11) acked = true;
      else if (p.op === 1) send(1, seq);
      else if (p.op === 7 || p.op === 9) ws.close(4900);
      else if (p.t === 'READY') { wait = 5000; onState('online'); onReady(p.d.application.id); }
      else if (p.t === 'INTERACTION_CREATE') onInteraction(p.d);
    });
    ws.on('error', () => { /* 'close' follows */ });
    ws.on('close', (code) => {
      clear();
      if (stopped) return;
      if (code === 4004 || (code >= 4010 && code <= 4014)) return onState('rejected'); // trying again can't help
      onState('offline');
      retry = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 300000);
    });
  }
  connect();
  return { stop() { stopped = true; clear(); clearTimeout(retry); if (ws) ws.terminate(); } };
}
module.exports = { createBot };
