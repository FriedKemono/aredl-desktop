'use strict';
// Which computer hosts the bot: a small file in the connected Google Drive folder, so only one computer answers.
const NAME = 'AREDL-Desktop-bot-host.json';
function createHost({ drive, me }) {
  const connected = () => { const d = drive.info(); return !!(d.signedIn && d.folder); };
  // { ok } when this computer may host; { ok: false, host } when another one already does. A Drive error is thrown.
  async function claim(force) {
    if (!connected()) return { ok: true, unchecked: true };
    const host = await drive.readNamed(NAME);
    if (!force && host && host.id && host.id !== me.id) return { ok: false, host };
    if (!host || host.id !== me.id) await drive.writeNamed(NAME, { ...me, since: new Date().toISOString() });
    return { ok: true };
  }
  async function release() {
    if (!connected()) return;
    const host = await drive.readNamed(NAME);
    if (host && host.id === me.id) await drive.writeNamed(NAME, {});
  }
  return { claim, release, connected };
}
module.exports = { createHost };
