'use strict';
// The Discord webhook window (Notifications tab): settings on the left, the message as Discord draws it on the right.
(() => {
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const SAMPLE_EXTRA = { old_position: 12, rank: 118, old_rank: 131, queue: 8, status: 'Accepted', reason: 'Missing click audio.' };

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

  // Settings › Discord bot. Built the first time Settings is opened, so starting the app loads nothing for it.
  let built = false;
  async function build() {
    appSettings.discordWebhook = (await window.aredl.getSettings()).discordWebhook;
    const cfg = Pure.cleanWebhook(appSettings.discordWebhook);
    let saveTimer = null, open = null, shot = {};
    const save = () => { clearTimeout(saveTimer); saveTimer = null; return setSetting('discordWebhook', cfg); };
    const later = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };
    const note = make('div', 'dh-status'); note.setAttribute('role', 'status');
    new MutationObserver(() => { if (note.textContent) note.scrollIntoView({ block: 'nearest' }); }).observe(note, { childList: true });
    const row = (...n) => { const r = make('div', 'dh-row'); r.append(...n); return r; };
    const section = (title, ...n) => { const s = make('section', 'dh-sec'); s.append(make('h4', '', title), ...n); return s; };
    const button = (label, ghost, fn) => { const b = make('button', `btn small-btn${ghost ? ' btn-ghost' : ''}`, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const chip = (label, on, fn) => { const b = make('button', `fx-listchip${on ? ' on' : ''}`, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const input = (value, label, fn, type = 'text') => {
      const i = make('input', 'fx-input'); i.type = type; i.value = value ?? ''; i.placeholder = label; i.setAttribute('aria-label', label); i.autocomplete = 'off';
      if (fn) i.addEventListener('input', () => fn(i.value));
      return i;
    };
    const check = (label, obj, key, after) => {
      const w = make('label', 'checkbox-wrap'), i = make('input'); i.type = 'checkbox'; i.checked = obj[key];
      i.addEventListener('change', () => { obj[key] = i.checked; later(); after?.(); });
      w.append(i, ` ${label}`); return w;
    };
    const select = (label, options, value, fn) => {
      const s = make('select', 'fx-select'); s.setAttribute('aria-label', label);
      for (const [v, t] of options) s.add(new Option(t, v));
      s.value = value; s.addEventListener('change', () => fn(s.value)); return s;
    };

    // ---- connection ----
    const secret = async (label, has, set) => {
      const box = input('', label, null, 'password');
      const show = (saved) => { box.placeholder = saved ? `${label} saved` : label; };
      show(await window.aredl[has]());
      const apply = async (value) => { const r = await window.aredl[set](value); note.textContent = r.ok ? (value ? 'Saved.' : 'Removed.') : r.error; if (r.ok) { box.value = ''; show(!!value); if (set === 'webhookSetToken') lookUp(); } };
      return row(box, button('Save', false, () => { if (box.value.trim()) apply(box.value); }), button('Remove', true, () => apply('')));
    };
    const urlRow = await secret('Webhook address', 'webhookHasUrl', 'webhookSetUrl');
    const tokenRow = await secret('Bot token', 'webhookHasToken', 'webhookSetToken');
    const who = make('div', 'dh-who');
    let whoTimer = 0, whoRun = 0;
    const lookUp = () => {
      clearTimeout(whoTimer);
      const run = ++whoRun, id = cfg.userId;
      who.replaceChildren();
      if (!id) return;
      whoTimer = setTimeout(async () => {
        const u = await window.aredl.webhookWho(id);
        if (run !== whoRun) return; // the box has changed since
        if (u.error) return who.replaceChildren(make('span', '', u.error));
        const pic = picture(u.avatar, ''), text = make('div');
        text.append(make('b', '', u.name), make('small', '', `@${u.username}${u.bot ? ' · this is a bot, enter your own ID' : ''}`));
        who.replaceChildren(pic, text);
      }, 500);
    };
    const userId = input(cfg.userId, 'Your Discord user ID', (v) => { cfg.userId = v.trim(); later(); lookUp(); });

    const hookBox = make('div', 'dh-stack'), dmBox = make('div', 'dh-stack'), methods = make('div', 'dh-row');
    const sender = make('div', 'dh-stack'); sender.hidden = true;
    sender.append(row(input(cfg.name, 'Sender name', (v) => { cfg.name = v; later(); }), input(cfg.avatar, 'Sender picture link', (v) => { cfg.avatar = v; later(); })), check('Allow pings', cfg, 'pings'));
    hookBox.append(urlRow, row(button('Sender options', true, () => { sender.hidden = !sender.hidden; })), sender);
    dmBox.append(tokenRow, userId, who);
    lookUp();
    const showMethod = () => {
      hookBox.hidden = cfg.method === 'dm'; dmBox.hidden = cfg.method !== 'dm';
      methods.replaceChildren(...[['webhook', 'Channel webhook'], ['dm', 'Direct message']].map(([k, l]) => chip(l, k === cfg.method, () => { cfg.method = k; later(); showMethod(); if (open) drawRules(); })));
    };

    // ---- setup guide ----
    const guide = make('div', 'hook-guide'); guide.hidden = true;
    const step = (title, lines) => { const ul = make('ul'); ul.append(...lines.map(l => make('li', '', l))); guide.append(make('h4', '', title), ul); };
    const portal = make('a', '', 'Open the Discord Developer Portal'); portal.href = 'https://discord.com/developers/applications'; portal.target = '_blank'; portal.rel = 'noopener';
    guide.append(portal);
    step('1. Create the bot', ['New Application, name it, Create.', 'Bot page: Reset Token, then Copy. Never share it.', 'Optional: Installation page, set Install Link to None; then turn off Public Bot.', 'Leave Interactions Endpoint URL empty.']);
    step('2. Save it here', ['Choose Direct message, paste the token and press Save.']);
    step('3. Invite it', ['Use a server you are in (or press + in Discord to make one), then press the button below.']);
    guide.append(button('Open invite link', false, async () => { const link = await window.aredl.webhookInvite(); if (link) window.open(link); else note.textContent = 'Save the bot token first.'; }));
    step('4. Allow messages', ['Right-click the server, Privacy Settings, turn on Direct Messages.']);
    step('5. Your user ID', ['Discord User Settings, Advanced, turn on Developer Mode.', 'Right-click your name, Copy User ID, and paste it here.']);
    step('6. Test', ['Open Advanced settings on a notification and press Send a test.']);

    // ---- hosting ----
    const state = make('span', 'dh-state');
    const showBot = async () => { const s = await window.aredl.webhookBotState(); state.textContent = { off: 'Off', connecting: 'Connecting…', online: 'Online', offline: 'Reconnecting…', rejected: 'Token rejected', elsewhere: 'Hosted elsewhere', unchecked: 'Waiting for Drive' }[s] || ''; state.dataset.state = s; };
    const hostBox = make('input'); hostBox.type = 'checkbox'; hostBox.checked = cfg.commands;
    const hostWrap = make('label', 'checkbox-wrap'); hostWrap.append(hostBox, ' Run slash commands on this computer');
    const takeOver = button('Take over', true, () => { if (takeOver.dataset.armed) return host(true, true); takeOver.dataset.armed = '1'; takeOver.textContent = 'Click again'; });
    takeOver.hidden = true;
    const host = async (on, force) => {
      hostBox.disabled = true; await save();
      const r = await window.aredl.webhookHost(on, force);
      cfg.commands = on && r.ok; appSettings.discordWebhook = cfg; hostBox.checked = cfg.commands; hostBox.disabled = false;
      takeOver.hidden = !r.taken; delete takeOver.dataset.armed; takeOver.textContent = 'Take over';
      note.textContent = r.ok ? '' : r.error; showBot();
    };
    hostBox.addEventListener('change', () => host(hostBox.checked));
    setInterval(async () => {
      if (!state.offsetParent || hostBox.disabled) return;
      cfg.commands = hostBox.checked = Pure.cleanWebhook((await window.aredl.getSettings()).discordWebhook).commands; // the app can turn hosting off by itself
      showBot();
    }, 3000);

    // ---- notification rules ----
    const rules = make('div', 'dh-rules'), adder = make('div', 'dh-add'); adder.hidden = true;
    const sample = (r) => {
      const level = r.kind === 'account' ? null : levelsOf('classic')[0] || { name: 'Example level', position: 3, level_id: 0, points: 5000 };
      return { id: r.id, mode: 'classic', change: r.kind === 'account' ? 'Your record was accepted.' : 'Moved up from #12 to #9', level, extra: SAMPLE_EXTRA };
    };
    const advanced = (r) => {
      const box = make('div', 'dh-adv'), form = make('div', 'dh-stack'), preview = make('div', 'dc');
      let focused = null;
      const redraw = () => {
        const s = sample(r), msg = Pure.buildWebhook(cfg, r, { ...Pure.webhookVars(r.kind, s.level, s.mode, s.change, s.extra), image: shot.url });
        if (r.autoColor && shot.colour != null && r.picture !== 'none' && s.level) msg.components.at(-1).accent_color = shot.colour;
        const who = make('div', 'dc-name', cfg.method === 'dm' ? 'Your bot' : msg.username || 'Webhook');
        preview.replaceChildren(who, ...msg.components.map(draw));
      };
      const changed = () => { redraw(); later(); };
      const field = (label, key, tag = 'input', max = 256) => {
        const w = make('label', 'hook-field', label), i = make(tag, tag === 'input' ? 'fx-input' : '');
        i.maxLength = max; i.value = r[key];
        i.addEventListener('input', () => { r[key] = i.value; changed(); });
        i.addEventListener('focus', () => { focused = i; });
        w.append(i); return w;
      };
      const vars = make('div', 'dh-row'); vars.hidden = true;
      vars.append(...Pure.HOOK_VARS.map(v => chip(`{${v}}`, false, () => {
        if (!focused) focused = form.querySelector('textarea');
        focused.setRangeText(`{${v}}`, focused.selectionStart, focused.selectionEnd, 'end'); focused.focus(); focused.dispatchEvent(new Event('input'));
      })));
      const color = make('input'); color.type = 'color'; color.value = r.color; color.setAttribute('aria-label', 'Side colour');
      color.addEventListener('input', () => { r.color = color.value; changed(); });
      form.append(
        field('Title', 'title'), field('Message', 'body', 'textarea', 2900), field('Footer', 'footer', 'input', 400), field('Text above (for a role ping)', 'above', 'input', 400),
        row(button('Insert variable', true, () => { vars.hidden = !vars.hidden; })), vars,
        row(color, check('Colour from picture', r, 'autoColor', redraw), select('Picture', [['large', 'With picture'], ['none', 'No picture']], r.picture, (v) => { r.picture = v; changed(); })),
        row(check('Divider', r, 'divider', redraw), check('Link button', r, 'button', redraw)),
        field('Button text', 'buttonLabel', 'input', 80),
        row(button('Send a test', false, async () => { note.textContent = 'Sending…'; await save(); const x = await window.aredl.webhookTest(sample(r)); note.textContent = x.ok ? 'Test sent.' : x.error || 'The test couldn’t be sent.'; }),
          button('Reset message', true, () => { Object.assign(r, Pure.hookRule(r.kind, { id: r.id, on: r.on, from: r.from, to: r.to, mode: r.mode })); later(); drawRules(); })),
      );
      box.append(form, preview); redraw(); return box;
    };
    const place = (r, key, label) => { const i = input(r[key], label, (v) => { r[key] = Number.parseInt(v, 10) > 0 ? Number.parseInt(v, 10) : null; later(); }, 'number'); i.min = 1; i.classList.add('dh-num'); return i; };
    function drawRules() {
      rules.replaceChildren(...cfg.rules.map((r) => {
        const kind = Pure.HOOK_KINDS[r.kind], card = make('div', 'dh-rule');
        const head = row(check(kind.label, r, 'on'));
        if (kind.range) head.append(make('span', '', 'from #'), place(r, 'from', 'any'), make('span', '', 'to #'), place(r, 'to', 'any'));
        if (kind.queueLimit) head.append(make('span', '', 'at #'), place(r, 'to', '10'), make('span', '', 'or better'));
        if (kind.hasMode) head.append(select('List', [['any', 'Both lists'], ['classic', 'Classic'], ['platformer', 'Platformer']], r.mode, (v) => { r.mode = v; later(); }));
        const more = button(open === r.id ? 'Hide settings' : 'Advanced settings', true, () => { open = open === r.id ? null : r.id; drawRules(); });
        const remove = button('✕', true, () => { cfg.rules = cfg.rules.filter(x => x !== r); later(); drawRules(); });
        more.classList.add('dh-push'); remove.setAttribute('aria-label', `Remove ${kind.label}`);
        head.append(more, remove); card.append(head);
        if (open === r.id) card.append(advanced(r));
        return card;
      }));
      if (!cfg.rules.length) rules.append(make('div', 'dh-empty', 'No notifications yet.'));
    }
    for (const group of new Set(Object.values(Pure.HOOK_KINDS).map(k => k.group))) {
      adder.append(make('b', '', group), row(...Object.entries(Pure.HOOK_KINDS).filter(([, k]) => k.group === group).map(([key, k]) => chip(k.label, false, () => {
        if (cfg.rules.length >= 30) { note.textContent = 'That’s the most notifications you can have.'; return; }
        cfg.rules.push(Pure.hookRule(key)); adder.hidden = true; later(); drawRules();
      }))));
    }

    document.getElementById('discordSettings').replaceChildren(
      section('Connection', methods, hookBox, dmBox, row(button('How to set up a bot', true, () => { guide.hidden = !guide.hidden; })), guide),
      section('Commands', row(hostWrap, state, takeOver)),
      section('Notifications', check('Send notifications to Discord', cfg, 'on'), rules, row(button('＋ Add notification', false, () => { adder.hidden = !adder.hidden; })), adder),
      note,
    );
    showMethod(); showBot(); drawRules();
    window.aredl.webhookPicture({ mode: 'classic', level_id: levelsOf('classic')[0]?.level_id }).then((x) => { shot = x || {}; if (open) drawRules(); }).catch(() => {});
  }
  const shown = () => {
    if (!window.appBooted) return setTimeout(shown, 200); // the app was opened straight onto Settings
    if (!built) { built = true; build(); }
  };
  new IntersectionObserver(([entry]) => { if (entry.isIntersecting) shown(); }).observe(document.getElementById('discordCard'));
  fx.openWebhook = () => { // from the command palette
    const card = document.getElementById('discordCard');
    showTab('settings'); window.unfoldSettingsFor(card); card.scrollIntoView({ block: 'start' });
  };
})();
