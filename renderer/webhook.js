'use strict';
// The Discord webhook window (Notifications tab): settings on the left, the message as Discord draws it on the right.
(() => {
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const SAMPLE_CHANGE = { newLevel: 'Added to the list', follow: 'Moved up from #12 to #9', account: 'Your record was accepted.' };

  // Discord's text formatting, on escaped text
  function markdown(src) {
    const kept = [];
    const keep = (s) => `\u0000${kept.push(s) - 1}\u0000`;
    let h = escapeHtml(src.replace(/\u200b/g, '')).replace(/\\([\\*_~`|[\]])/g, (m, c) => keep(c));
    h = h.replace(/`([^`\n]+)`/g, (m, c) => keep(`<code>${c}</code>`))
      .replace(/&lt;t:(\d+):(\w)&gt;/g, (m, t, style) => (style === 'd' ? new Date(t * 1000).toLocaleDateString('en-GB') : 'just now'))
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => keep(`<a href="${u}" target="_blank" rel="noopener">${t}</a>`))
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(/^-# (.*)$/gm, '<small>$1</small>').replace(/^#{1,3} (.*)$/gm, '<h4>$1</h4>').replace(/<\/h4>\n/g, '</h4>').replace(/\n/g, '<br>');
    return h.replace(/\u0000(\d+)\u0000/g, (m, i) => kept[i]);
  }
  const picture = (url, cls) => {
    const img = make('img', cls); img.alt = '';
    img.onload = () => logPic(url, true); img.onerror = () => { logPic(url, false); img.remove(); };
    img.src = url; return img;
  };
  function draw(c) {
    if (c.type === 10) { const d = make('div'); d.innerHTML = markdown(c.content); return d; }
    if (c.type === 14) return make('hr');
    if (c.type === 12) return picture(c.items[0].media.url, 'dc-large');
    if (c.type === 1) return make('span', 'dc-btn', c.components[0].label);
    if (c.type === 9) { const s = make('div', 'dc-section'), t = make('div'); t.append(...c.components.map(draw)); s.append(t, picture(c.accessory.media.url)); return s; }
    const box = make('div', 'dc-box'); box.style.borderLeftColor = `#${c.accent_color.toString(16).padStart(6, '0')}`; box.append(...c.components.map(draw)); return box;
  }

  fx.openWebhook = async function openWebhook() {
    const cfg = Pure.cleanWebhook(appSettings.discordWebhook);
    let type = 'newLevel', saveTimer = null, focused = null;
    const save = () => { clearTimeout(saveTimer); saveTimer = null; return setSetting('discordWebhook', cfg); };
    const m = fx.openModal({ title: 'Discord messages', wide: true, persistent: true, onClose: () => { if (saveTimer) save(); } });
    m.box.classList.add('hook');
    const grid = make('div', 'hook-grid'), edit = make('div', 'hook-edit'), side = make('div', 'hook-side'), preview = make('div', 'dc');
    const note = make('div', 'fx-note small');
    note.setAttribute('role', 'status');
    const sample = () => ({ type, mode: 'classic', change: SAMPLE_CHANGE[type], level: type === 'account' ? null : levelsOf('classic')[0] || { name: 'Example level', position: 1, level_id: 0, points: 5000 } });
    let shot = {}; // the sample level's picture and colour, as a real message would have them
    const redraw = () => {
      const s = sample(), msg = Pure.buildWebhook(cfg, type, { ...Pure.webhookVars(type, s.level, s.mode, s.change), image: shot.url });
      if (cfg.types[type].autoColor && shot.colour != null && s.level) msg.components.at(-1).accent_color = shot.colour;
      const who = make('div', 'dc-name');
      if (msg.avatar_url && cfg.method !== 'dm') { const a = make('img'); a.alt = ''; a.src = msg.avatar_url; who.append(a); }
      who.append(cfg.method === 'dm' ? 'Your bot’s name' : msg.username || 'Webhook’s own name');
      preview.replaceChildren(who, ...msg.components.map(draw));
    };
    const changed = () => { redraw(); clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };

    const field = (label, obj, key, tag = 'input', max = 256) => {
      const wrap = make('label', 'hook-field', label), i = make(tag, tag === 'input' ? 'fx-input' : '');
      if (tag === 'input') i.type = 'text';
      i.maxLength = max; i.value = obj[key];
      i.addEventListener('input', () => { obj[key] = i.value; changed(); });
      i.addEventListener('focus', () => { focused = i; });
      wrap.append(i); return wrap;
    };
    const toggle = (label, obj, key) => {
      const wrap = make('label', 'checkbox-wrap'), i = make('input'); i.type = 'checkbox'; i.checked = obj[key];
      i.addEventListener('change', () => { obj[key] = i.checked; changed(); });
      wrap.append(i, ` ${label}`); return wrap;
    };
    const button = (label, ghost, onClick) => { const b = make('button', `btn small-btn${ghost ? ' btn-ghost' : ''}`, label); b.type = 'button'; b.addEventListener('click', onClick); return b; };
    const row = (...nodes) => { const r = make('div', 'fx-row'); r.append(...nodes); return r; };

    const url = make('input', 'fx-input'); url.type = 'password'; url.autocomplete = 'off'; url.setAttribute('aria-label', 'Webhook address');
    const showSaved = (has) => { url.placeholder = has ? 'An address is saved. Paste a new one to replace it.' : 'Paste the webhook address from Discord'; };
    showSaved(await window.aredl.webhookHasUrl());
    const setUrl = async (value) => {
      const r = await window.aredl.webhookSetUrl(value);
      note.textContent = r.ok ? (value ? 'Address saved.' : 'Address removed.') : r.error;
      if (r.ok) { url.value = ''; showSaved(!!value); }
    };

    const token = make('input', 'fx-input'); token.type = 'password'; token.autocomplete = 'off'; token.setAttribute('aria-label', 'Bot token');
    const showToken = (has) => { token.placeholder = has ? 'A token is saved. Paste a new one to replace it.' : 'Paste the bot token'; };
    showToken(await window.aredl.webhookHasToken());
    const setToken = async (value) => {
      const r = await window.aredl.webhookSetToken(value);
      note.textContent = r.ok ? (value ? 'Token saved.' : 'Token removed.') : r.error;
      if (r.ok) { token.value = ''; showToken(!!value); }
    };
    const userId = field('User ID of the person to message', cfg, 'userId', 'input', 20);
    userId.querySelector('input').addEventListener('focus', () => { focused = null; }); // variables don’t belong here

    const hookBox = make('div', 'hook-edit'), dmBox = make('div', 'hook-edit'), methods = make('div', 'fx-listbar');
    const showMethod = () => {
      hookBox.hidden = cfg.method === 'dm'; dmBox.hidden = cfg.method !== 'dm';
      methods.replaceChildren(...[['webhook', 'Channel webhook'], ['dm', 'Direct message']].map(([k, label]) => {
        const b = make('button', `fx-listchip${k === cfg.method ? ' on' : ''}`, label); b.type = 'button';
        b.addEventListener('click', () => { cfg.method = k; note.textContent = ''; showMethod(); changed(); });
        return b;
      }));
    };

    const chips = make('div', 'fx-listbar'), form = make('div', 'hook-edit');
    const buildForm = () => {
      const t = cfg.types[type];
      focused = null;
      chips.replaceChildren(...Object.entries(Pure.HOOK_TYPES).map(([k, label]) => {
        const b = make('button', `fx-listchip${k === type ? ' on' : ''}`, label); b.type = 'button';
        b.addEventListener('click', () => { type = k; buildForm(); redraw(); });
        return b;
      }));
      const pic = make('select', 'fx-select'); pic.setAttribute('aria-label', 'Picture');
      for (const [v, label] of [['none', 'No picture'], ['large', 'With picture']]) pic.add(new Option(label, v));
      pic.value = t.picture;
      pic.addEventListener('change', () => { t.picture = pic.value; changed(); });
      const color = make('input'); color.type = 'color'; color.value = t.color; color.setAttribute('aria-label', 'Colour of the side line');
      color.addEventListener('input', () => { t.color = color.value; changed(); });
      const vars = row(...Pure.HOOK_VARS.map((v) => {
        const b = make('button', 'fx-listchip', `{${v}}`); b.type = 'button';
        b.addEventListener('click', () => {
          if (!focused) focused = form.querySelector('textarea');
          focused.setRangeText(`{${v}}`, focused.selectionStart, focused.selectionEnd, 'end');
          focused.focus(); focused.dispatchEvent(new Event('input'));
        });
        return b;
      }));
      form.replaceChildren(
        toggle('Send this type', t, 'on'),
        field('Text above the card (a role ping goes here)', t, 'above', 'input', 400),
        field('Title', t, 'title'), field('Message', t, 'body', 'textarea', 2900), field('Footer', t, 'footer', 'input', 400),
        make('div', 'fx-note small', 'Variables are added where the cursor is. Discord formatting such as **bold** works.'), vars,
        row(pic, color, toggle('Colour from picture', t, 'autoColor'), toggle('Divider', t, 'divider'), toggle('Link button', t, 'button')),
        field('Button text', t, 'buttonLabel', 'input', 80),
        row(button('Reset this message', true, () => { cfg.types[type] = { ...Pure.HOOK_DEFAULTS[type] }; buildForm(); changed(); })),
      );
    };

    edit.append(
      toggle('Send notifications to Discord', cfg, 'on'),
      methods, hookBox, dmBox,
      chips, form,
    );
    side.append(preview, row(button('Send a test', false, async () => {
      note.textContent = 'Sending…';
      await save();
      const r = await window.aredl.webhookTest(sample());
      note.textContent = r.ok ? 'Test sent.' : r.error || 'The test couldn’t be sent.';
    })), note, make('div', 'fx-note small', 'Messages are sent while the app is running. Followed levels follow the changes chosen on the Followed tab. AREDL notifications need sign-in and can hold private details.'));
    hookBox.append(
      url, row(button('Save address', false, () => { if (url.value.trim()) setUrl(url.value); }), button('Remove', true, () => setUrl(''))),
      field('Sender name', cfg, 'name', 'input', 80), field('Sender picture (https link)', cfg, 'avatar', 'input', 500),
      toggle('Allow pings', cfg, 'pings'),
    );
    dmBox.append(
      token, row(button('Save token', false, () => { if (token.value.trim()) setToken(token.value); }), button('Remove', true, () => setToken(''))),
      userId,
      make('div', 'fx-note small', 'The bot has to share a server with that person. To copy a user ID, turn on Developer Mode in Discord, then right-click the person and choose Copy User ID.'),
    );
    const botNote = make('div', 'fx-note small');
    const showBot = async () => {
      const s = await window.aredl.webhookBotState();
      botNote.textContent = { off: 'Commands are off. They need a saved token and a user ID.', connecting: 'Connecting to Discord…', online: 'Bot online: commands work while the app is running.', offline: 'Not connected. Trying again shortly.', rejected: 'Discord rejected the bot token.', elsewhere: 'Another computer is hosting the bot.', unchecked: 'Google Drive couldn’t be checked, so the bot is waiting.' }[s] || '';
    };
    const botTimer = setInterval(() => { if (botNote.isConnected) showBot(); else clearInterval(botTimer); }, 2000);
    const hostWrap = make('label', 'checkbox-wrap'), hostBox = make('input'); hostBox.type = 'checkbox'; hostBox.checked = cfg.commands;
    const takeOver = button('Take over from the other computer', true, () => {
      if (takeOver.dataset.armed) return host(true, true);
      takeOver.dataset.armed = '1'; takeOver.textContent = 'Click again to take over';
    });
    takeOver.hidden = true;
    const host = async (on, force) => {
      hostBox.disabled = true; note.textContent = 'Checking Google Drive…';
      await save();
      const r = await window.aredl.webhookHost(on, force);
      cfg.commands = on && r.ok; appSettings.discordWebhook = cfg; hostBox.checked = cfg.commands; hostBox.disabled = false;
      takeOver.hidden = !r.taken; delete takeOver.dataset.armed; takeOver.textContent = 'Take over from the other computer';
      note.textContent = r.ok ? (r.unchecked ? 'Google Drive isn’t connected, so other computers weren’t checked.' : on ? 'This computer is now hosting the bot.' : 'Hosting is off.') : r.error;
      showBot();
    };
    hostBox.addEventListener('change', () => host(hostBox.checked));
    hostWrap.append(hostBox, ' Host the bot’s commands on this computer');
    dmBox.append(hostWrap, takeOver, botNote);
    showBot();
    showMethod();
    grid.append(edit, side);
    m.body.append(grid);
    buildForm(); redraw();
    window.aredl.webhookPicture({ mode: 'classic', level_id: levelsOf('classic')[0]?.level_id }).then(r => { shot = r || {}; redraw(); }).catch(() => {});
  };
  document.getElementById('notifHookBtn').addEventListener('click', () => fx.openWebhook());
})();
