/* GRLHOOD Pipeline — interface core: shell, navigation, Home, Settings */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine;
  const UI = (G.ui = {});
  const S = (UI.S = {
    tab: 'home', online: false, authFail: false, status: null, cloud: null, err: '',
    templates: [], T: null,
    vocab: {
      styles: ['Animal Print', 'Bows', 'Floral', 'Glitter', 'Gradient', 'Graphic', 'Hearts', 'Lace', 'Lips', 'Marble', 'Solid', 'Stars', 'Typography'],
      groups: ['Amore', 'Clear', 'Coquette', 'Dead Pretty', 'Stranger Things', 'Wild'],
      colors: ['White', 'Black', 'Pink', 'Red', 'Blue', 'Green', 'Purple', 'Brown', 'Beige', 'Gray', 'Multicolor']
    }
  });
  const views = (UI.views = {});

  // -------------------------------------------------------------- dom
  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) {
      for (const k in props) {
        const v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v;
        else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach((k) => add(el, k));
    else el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  const $ = (s, r) => (r || document).querySelector(s);
  const ICON = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    create: 'M12 5v14M5 12h14',
    designer: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9.5 14.5l2-2 1.5 1.5 2.5-3M10 6.5h1',
    products: 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5 12 12l8-4.5M12 12v9',
    mockups: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 7h3v3H9z',
    models: 'M4 6h16M4 12h16M4 18h10',
    designs: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h4l1.5 2h7.5A1.5 1.5 0 0 1 20 7.5v11A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5z',
    activity: 'M3 12h4l3-7 4 14 3-7h4',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.200L14.200 3h-4l-.4 2.700a7 7 0 0 0-2 1.200l-2.300-1-2 3.400 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.400 2.300-1a7 7 0 0 0 2 1.200l.4 2.700h4l.4-2.700a7 7 0 0 0 2-1.200l2.300 1 2-3.400-2-1.500c.1-.4.1-.8.1-1.200z',
    eye: 'M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    eyeoff: 'M3 3l18 18M10.500 6.200A9 9 0 0 1 12 6c6.500 0 10 6 10 6a17 17 0 0 1-3 3.700M6.300 7.700A17 17 0 0 0 2 12s3.500 6 10 6a9 9 0 0 0 3.300-.6',
    up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M5 12l7 7 7-7', check: 'M5 12.500l4.500 4.500L19 7.500', x: 'M6 6l12 12M18 6 6 18',
    cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.500 4.300 4.300 0 0 1 17.500 18zM12 12v6M9.500 14.500 12 12l2.500 2.500',
    link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
    trash: 'M4 7h16M10 7V5h4v2M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.4h7a1.5 1.5 0 0 0 1.5-1.4L18 7M10 11v6M14 11v6'
  };
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.45'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICON[name] || ''); s.appendChild(p);
    return s;
  }
  function toast(msg, kind) {
    const t = h('div', { class: 'toast ' + (kind || '') }, msg);
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), kind === 'bad' ? 7000 : 3600);
  }
  /* copies an engine canvas (offscreen) into a visible <canvas> */
  function paint(el, src) {
    if (!src) return el;
    el.width = src.width; el.height = src.height;
    el.getContext('2d').drawImage(src, 0, 0);
    return el;
  }
  function field(label, control, hint) { return h('label', { class: 'field' }, h('span', null, label), control, hint ? h('small', null, hint) : null); }
  function seg(options, value, onPick) {
    const el = h('div', { class: 'seg' });
    options.forEach((o) => {
      const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      el.appendChild(h('button', { type: 'button', class: v === value ? 'on' : '', onclick: (e) => { [...el.children].forEach((c) => c.classList.remove('on')); e.currentTarget.classList.add('on'); onPick(v); } }, l));
    });
    return el;
  }
  function chipSet(all, selected, onChange, single) {
    const el = h('div', { class: 'chips' });
    all.forEach((name) => {
      const b = h('button', { type: 'button', class: 'chip' + (selected.indexOf(name) > -1 ? ' on' : '') }, name);
      b.onclick = () => {
        const i = selected.indexOf(name);
        if (single) { selected.length = 0; if (i < 0) selected.push(name); [...el.children].forEach((c) => c.classList.remove('on')); if (i < 0) b.classList.add('on'); }
        else { if (i > -1) selected.splice(i, 1); else selected.push(name); b.classList.toggle('on'); }
        onChange && onChange(selected);
      };
      el.appendChild(b);
    });
    return el;
  }
  function modal(build) {
    const wrap = h('div', { class: 'modal' });
    const close = () => wrap.remove();
    const box = h('div', null);
    wrap.appendChild(box);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    add(box, build(close));
    document.body.appendChild(wrap);
    return close;
  }
  function download(blob, name) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  /* files of a dropped folder / a folder input -> Map(relative path -> File) */
  async function readDrop(dt) {
    const out = new Map();
    const walk = (entry, base) => new Promise((res) => {
      if (entry.isFile) entry.file((f) => { out.set(base + entry.name, f); res(); }, () => res());
      else if (entry.isDirectory) {
        const rd = entry.createReader(), all = [];
        const more = () => rd.readEntries(async (list) => {
          if (!list.length) { for (const e of all) await walk(e, base + entry.name + '/'); res(); return; }
          all.push(...list); more();
        }, () => res());
        more();
      } else res();
    });
    const entries = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    for (const e of entries) await walk(e, '');
    if (!entries.length) [...(dt.files || [])].forEach((f) => out.set(f.name, f));
    return out;
  }
  /* what is on the clipboard, as files: an image copied from a page or an app,
     a copied image link, a copied data: URI, or copied HTML holding an <img>. */
  async function readPaste(dt) {
    const out = new Map();
    if (!dt) return out;
    let n = 0;
    [...(dt.files || [])].forEach((f) => { if (/^image\//.test(f.type)) out.set(f.name || ('pasted-' + (++n) + '.png'), f); });
    if (!out.size) {
      for (const it of [...(dt.items || [])]) {
        if (it.kind !== 'file' || !/^image\//.test(it.type)) continue;
        const f = it.getAsFile();
        if (f) out.set(f.name || ('pasted-' + (++n) + '.' + (it.type.split('/')[1] || 'png')), f);
      }
    }
    if (out.size) return out;

    /* nothing but text on the clipboard — look for a link to an image */
    const text = (dt.getData ? (dt.getData('text/plain') || '') : '').trim();
    const html = dt.getData ? (dt.getData('text/html') || '') : '';
    let url = '';
    if (/^data:image\//i.test(text)) url = text;
    else if (/^https?:\/\//i.test(text) && !/\s/.test(text)) url = text;
    else if (html) {
      const m = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
      if (m) url = m[1].replace(/&amp;/g, '&');
    }
    if (!url) return out;

    if (/^data:image\//i.test(url)) {
      const r = await fetch(url);
      const b = await r.blob();
      out.set('pasted.' + ((b.type.split('/')[1] || 'png').split('+')[0]), new File([b], 'pasted.' + ((b.type.split('/')[1] || 'png').split('+')[0]), { type: b.type }));
      return out;
    }
    /* try the browser first — it works for sites that allow it — then the server */
    try {
      const r = await fetch(url, { mode: 'cors' });
      if (r.ok) {
        const b = await r.blob();
        if (/^image\//.test(b.type)) {
          const name = (decodeURIComponent(url.split('?')[0].split('/').pop()) || 'pasted.png');
          out.set(name, new File([b], name, { type: b.type }));
          return out;
        }
      }
    } catch (e) { /* cross-origin, as most sites are — the server fetches it instead */ }
    const f = await G.api.imageFromUrl(url);
    out.set(f.name, f);
    return out;
  }
  function fromInput(fileList) {
    const out = new Map();
    [...fileList].forEach((f) => out.set(f.webkitRelativePath || f.name, f));
    return out;
  }
  /* strips the folder(s) above manifest.json */
  function rootAtManifest(map) {
    let prefix = null;
    for (const k of map.keys()) if (/(^|\/)manifest\.json$/.test(k) && (prefix === null || k.length < prefix.length + 13)) prefix = k.slice(0, k.length - 13);
    if (prefix === null) return map;
    const out = new Map();
    for (const [k, v] of map) if (k.indexOf(prefix) === 0) out.set(k.slice(prefix.length), v);
    return out;
  }
  const ago = (t) => {
    const s = (Date.now() - t) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };

  // ------------------------------------------------------------ shell
  const TABS = [['home', 'Home'], ['create', 'Create'], ['designer', 'Designer'], ['designs', 'Designs'], ['activity', 'Activity'], ['products', 'Products'], ['mockups', 'Mockups'], ['models', 'Models'], ['settings', 'Settings']];
  function paintNav() {
    const nav = $('#nav');
    nav.replaceChildren();
    TABS.forEach(([id, label]) => {
      const n = UI.navBadge ? UI.navBadge(id) : 0;
      nav.appendChild(h('button', { type: 'button', class: S.tab === id ? 'on' : '', onclick: () => go(id) }, icon(id), label, n ? h('i', { class: 'nb' }, String(n)) : null));
    });
  }
  function paintConn() {
    const c = $('#conn');
    c.className = 'conn ' + (S.online ? 'ok' : 'bad');
    c.querySelector('b').textContent = S.online ? S.status.shop : (S.authFail ? 'Passcode needed' : 'Local mode');
    c.querySelector('small').textContent = S.online ? 'Connected to Shopify' : (S.authFail ? 'Open Settings to connect' : 'Server not connected');
  }
  function go(tab) {
    S.tab = tab;
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    if (UI.onTab) UI.onTab(tab);
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    paintNav();
    const main = $('#main');
    let node;
    try { node = (views[S.tab] || views.home)(); }
    catch (e) { console.error(e); node = h('div', { class: 'note bad' }, 'This screen hit an error: ' + e.message); }
    main.replaceChildren(node);
  }
  function page(title, desc, actions) {
    const el = h('div', null, h('div', { class: 'head' }, h('div', null, h('h1', null, title), desc ? h('p', null, desc) : null), actions ? h('div', { class: 'actions' }, actions) : null));
    for (let i = 3; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  async function connect() {
    try {
      S.status = await G.api.get('/status');
      S.cloud = await G.api.get('/state');
      S.online = true; S.authFail = false; S.err = '';
      ['styles', 'groups', 'colors'].forEach((k) => { if (Array.isArray(S.cloud[k]) && S.cloud[k].length) S.vocab[k] = S.cloud[k]; });
      const cfg = S.cloud.config;
      if (cfg && cfg.settings) G.settings.set(Object.assign({}, cfg.settings, { apiBase: G.settings.get().apiBase, passcode: G.settings.get().passcode }));
    } catch (e) { S.online = false; S.authFail = e.status === 401; S.err = e.message; }
    paintConn();
  }
  async function refreshTemplates() {
    S.templates = await G.lib.list();
    const want = localStorage.getItem('grl_pipe_active');
    const pick = S.templates.filter((t) => t.id === want)[0] || S.templates[0];
    if (pick && (!S.T || S.T.rec.id !== pick.id)) await useTemplate(pick.id, true);
    if (!pick) S.T = null;
  }
  async function useTemplate(id, quiet) {
    S.T = await G.lib.open(id);
    try { localStorage.setItem('grl_pipe_active', id); } catch (e) { }
    UI.onTemplateChange && UI.onTemplateChange();
    if (!quiet) render();
  }
  async function saveRig() {
    if (!S.T) return;
    S.T.rec.rig = S.T.rig;
    if (S.T.rec.cloud) S.T.rec.cloud.dirty = true;
    await G.lib.save(S.T.rec);
  }

  // -------------------------------------------------------------- home
  views.home = function () {
    const T = S.T, rig = T && T.rig;
    const onViews = rig ? rig.views.filter((v) => v.on).length : 0;
    const slots = rig ? G.slotKeys(rig).length : 0;
    const mcfg = (S.cloud && S.cloud.models) || null;
    const mcount = mcfg ? (mcfg.remove || []).length + (mcfg.new || []).length + (mcfg.low || []).length + Object.keys(mcfg.add || {}).reduce((a, k) => a + (mcfg.add[k] || []).length, 0) : 0;
    const stepBtn = (n, cls, title, desc, tab) => h('button', { type: 'button', class: 'st ' + cls, onclick: () => go(tab) }, h('span', { class: 'd' }, 'Step ' + n), h('b', null, title), h('span', null, desc));
    const flow = h('div', { class: 'flow' },
      stepBtn(1, T ? 'done' : 'todo', 'Mockup', T ? T.rec.name + ' · ' + onViews + ' views' : 'Extract your PSD and import it', 'mockups'),
      stepBtn(2, T ? 'todo' : '', 'Design', 'Drop an artwork, place it on the case', 'create'),
      stepBtn(3, S.online ? '' : '', 'Publish', S.online ? 'Draft product, images, SKU, print file' : 'Connect the server to publish', S.online ? 'create' : 'settings'),
      stepBtn(4, mcount ? 'done' : '', 'Storefront', mcount ? mcount + ' model changes live' : 'Phone models and tags on grlhood.in', 'models'));
    const stat = (n, label) => h('div', { class: 'card stat' }, h('b', null, n), h('span', null, label));
    const feed = h('div', { class: 'feed' });
    const items = G.log.list().slice(0, 8);
    items.forEach((i) => feed.appendChild(h('div', { class: 'ln' }, i.text, h('span', null, ago(i.t)))));
    if (!items.length) feed.appendChild(h('div', { class: 'ln mute' }, 'Nothing yet. Imports, publishes and model changes show up here.'));
    return page('Pipeline', T ? T.rec.name + ' is loaded. Design a case, or send the next drop to the storefront.' : 'Start by importing a mockup exported from Photoshop.',
      h('button', { class: 'btn pri', onclick: () => go(T ? 'create' : 'mockups') }, icon('create'), T ? 'New product' : 'Import a mockup'),
      h('div', { class: 'stack big' },
        !S.online ? h('div', { class: 'note' }, S.authFail ? 'Passcode needed. Open Settings.' : 'Local mode. Publishing is off.') : null,
        flow,
        h('div', { class: 'grid g4' }, stat(S.templates.length, 'Mockups on this device'), stat(onViews, 'Views in the active mockup'), stat(slots, 'Design slots'), stat(mcount, 'Storefront model changes')),
        h('div', { class: 'split' },
          h('div', { class: 'card' }, h('h2', null, 'Recent activity'), h('p', { class: 'sub' }, 'The last few things this device did.'), feed),
          h('div', { class: 'rail' },
            h('div', { class: 'card flat stack s' },
              h('h3', null, 'Where things live'),
              h('div', { class: 'kv' },
                h('div', { class: 'ln' }, h('span', null, 'Mockups'), h('b', null, 'This device + Shopify Files')),
                h('div', { class: 'ln' }, h('span', null, 'Print files'), h('b', null, 'Dropbox')),
                h('div', { class: 'ln' }, h('span', null, 'Model changes'), h('b', null, 'Shop metafield'))))))));
  };

  // ---------------------------------------------------------- settings
  views.settings = function () {
    const s = G.settings.get();
    const inp = (key, type, extra) => h('input', Object.assign({ class: 'in', type: type || 'text', value: s[key] === undefined ? '' : s[key], onchange: (e) => { G.settings.set({ [key]: type === 'number' ? Number(e.target.value) : e.target.value.trim() }); } }, extra));
    const state = h('span', { class: 'badge ' + (S.online ? 'ok' : 'warn') }, S.online ? 'Connected · ' + S.status.shop : (S.authFail ? 'Wrong passcode' : 'Not connected'));
    const test = h('button', { class: 'btn', onclick: async () => { test.disabled = true; await connect(); await pushSettings(true); render(); toast(S.online ? 'Connected to ' + S.status.shop : (S.err || 'Not connected'), S.online ? 'ok' : 'bad'); } }, 'Connect');
    const conn = h('div', { class: 'card stack s' },
      h('div', { class: 'row between' }, h('h2', null, 'Connection'), state),
      h('div', { class: 'stack s' },
        field('Server address', inp('apiBase', 'text', { placeholder: 'Leave empty to use this site' }), ''),
        field('Passcode', inp('passcode', 'password', { placeholder: 'Pipeline passcode', autocomplete: 'off' }), '')),
      h('div', { class: 'row wrap' }, test,
        S.online ? h('span', { class: 'badge ' + (S.status.dropbox ? 'ok' : '') }, 'Dropbox ' + (S.status.dropbox ? 'ready' : S.status.dropboxLocked ? 'locked' : 'not set up')) : null,
        S.online ? h('span', { class: 'badge ' + (S.status.nbe ? 'ok' : '') }, 'NBE ' + (S.status.nbe ? 'ready' : 'not set up')) : null),
      S.online && S.status.defaultPasscode ? h('div', { class: 'note' }, 'Default passcode in use. Dropbox is off until PIPELINE_KEY is set.') : null);

    const defaults = h('div', { class: 'card stack s' },
      h('h2', null, 'Pipeline defaults'),
      h('p', { class: 'sub' }, 'What every new product starts from.'),
      h('div', { class: 'grid g2' },
        field('Template product handle', inp('templateHandle'), ''),
        field('Background layer name', inp('bgLayer'), ''),
        field('Main design slot contains', inp('slotPrimary'), ''),
        field('Second design slot contains', inp('slotSecondary')),
        field('Device colour group', inp('deviceGroup')),
        field('Image width (px)', inp('maxWidth', 'number')),
        field('Smallest file size (KB)', inp('minKB', 'number')),
        field('Largest file size (KB)', inp('maxKB', 'number'))),
      h('div', { class: 'row' }, h('button', { class: 'btn', disabled: !S.online, onclick: async () => { await pushSettings(); toast('Defaults saved for every device', 'ok'); } }, 'Save for every device'),
        null));

    /* the GRL mark every case is printed with: its default size, place and colour */
    const markCard = (function () {
      const m = Object.assign({}, G.settings.get().mark);
      const cv = h('canvas', { class: 'markpv' });
      const save = (patch) => { Object.assign(m, patch); G.settings.set({ mark: m }); draw(); };
      let busy = 0;
      async function draw() {
        const T = S.T;
        if (!T) { const x = cv.getContext('2d'); cv.width = 320; cv.height = 400; x.fillStyle = '#1b1b1f'; x.fillRect(0, 0, 320, 400); return; }
        const me = ++busy;
        try {
          const img = G.tintMark(await G.markImage(), m.color);
          if (me !== busy) return;
          const key = G.slotKeys(T.rig, 'primary')[0] || G.slotKeys(T.rig)[0];
          const size = T.tpl.slotSize(key);
          const L = { id: 'grlmark', img, on: m.on, opacity: m.opacity, blend: m.blend };
          const d = { layers: [L], place: { [key]: { grlmark: G.markPlace(size, img, m) } }, slotBg: {}, bg: '#ffffff', device: '', rev: Date.now() };
          const v = G.previewOrder(G.sortedViews(T.rig, true))[0];
          if (!v) return;
          const out = E.render(T.tpl, G.viewState(T, v, { slots: G.slotCanvases(T, d, 1), bg: '#ffffff', device: '' }), { scale: G.pvScale(T, 420) });
          paint(cv, out);
        } catch (e) { /* the mark file or the mockup is not there yet */ }
      }
      const sl = (label, key, min, max, step, scale) => {
        const out = h('output', null, String(Math.round(m[key] * (scale || 1))));
        return h('div', { class: 'slider' }, h('label', null, label),
          h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(m[key] * (scale || 1)),
            oninput: (e) => { out.textContent = e.target.value; save({ [key]: Number(e.target.value) / (scale || 1) }); } }), out);
      };
      setTimeout(draw, 60);
      return h('div', { class: 'card stack s' },
        h('div', { class: 'row between' }, h('h2', null, 'GRL mark'),
          h('button', { class: 'btn sm', onclick: (e) => { save({ on: !m.on }); e.currentTarget.textContent = m.on ? 'On' : 'Off'; } }, m.on ? 'On' : 'Off')),
        h('p', { class: 'sub' }, 'Printed on top of every design. New products start from this.'),
        h('div', { class: 'grid g2' },
          h('div', { class: 'stack s' },
            sl('Size', 'w', 4, 60, 1, 100),
            sl('Across', 'dx', -45, 45, 1, 100),
            sl('Down', 'dy', -45, 45, 1, 100),
            sl('Opacity', 'opacity', 10, 100, 1, 100),
            field('Colour', h('div', { class: 'row wrap' },
              h('input', { type: 'color', value: m.color, oninput: (e) => save({ color: e.target.value }) }),
              ...['#ffffff', '#111111', '#f3c6d5', '#c9a6b6'].map((hex) => h('button', { class: 'sw', style: 'background:' + hex, title: hex, onclick: () => save({ color: hex }) })))),
            field('Blend', UI.select(Object.keys(E.BLEND).map((b2) => [b2, b2[0].toUpperCase() + b2.slice(1).replace(/-/g, ' ')]), m.blend, (b2) => save({ blend: b2 }), 'in sm')),
            h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => save({ dx: 0 }) }, 'Centre across'),
              h('button', { class: 'btn sm ghost', onclick: () => { Object.assign(m, { on: true, w: 0.20, dx: 0, dy: 0.345, color: '#ffffff', blend: 'normal', opacity: 1 }); G.settings.set({ mark: m }); render(); } }, 'Reset'))),
          h('div', { class: 'stack s' }, cv, h('p', { class: 'sub' }, S.T ? 'On a blank case' : 'Open a mockup to see it'))));
    })();

    /* one picked colour becomes the three-stop swatch the storefront draws */
    const mix = (hex, to, f) => {
      const n = parseInt((hex || '#888888').slice(1), 16), m = parseInt(to.slice(1), 16);
      const ch = (sh) => Math.round(((n >> sh) & 255) + (((m >> sh) & 255) - ((n >> sh) & 255)) * f);
      return '#' + [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('');
    };
    const triple = (hex) => [mix(hex, '#ffffff', 0.55), hex, mix(hex, '#000000', 0.45)].join(',');
    const midOf = (sw) => { const p = String(sw || '').split(','); return (p[1] || p[0] || '#888888').trim(); };

    const vocabCard = (key, title, hint) => {
      const list = S.vocab[key].slice();
      const links = (S.cloud && S.cloud.links) || {};
      const swatches = Object.assign({}, (S.cloud && S.cloud.swatches) || {});
      const chips = h('div', { class: 'chips' });
      const draw = () => {
        chips.replaceChildren();
        list.forEach((n, i) => {
          const bits = [];
          if (key === 'colors') {
            const pick = h('input', { type: 'color', class: 'sw tiny', value: midOf(swatches[n]),
              title: 'Swatch for ' + n, oninput: (e) => { swatches[n] = triple(e.target.value); } });
            bits.push(pick);
          }
          bits.push(n);
          if (key === 'groups' && links[n]) bits.push(h('i', { class: 'chip-note', title: 'Its page: /collections/' + links[n] }, 'page'));
          bits.push(h('button', { class: 'ibtn xbtn', title: 'Remove', onclick: () => { list.splice(i, 1); draw(); } }, icon('x')));
          chips.appendChild(h('span', { class: 'chip sm' + (key === 'colors' ? ' chip-sw' : '') }, bits));
        });
      };
      draw();
      const addIn = h('input', { class: 'in sm', placeholder: 'Add…', onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { list.push(e.target.value.trim()); e.target.value = ''; draw(); } } });
      const save = h('button', { class: 'btn sm', disabled: !S.online, onclick: async () => {
        try {
          await G.api.put('/state/' + key, { value: list });
          if (key === 'colors') { await G.api.put('/state/swatches', { value: swatches }); }
          S.vocab[key] = list.slice();
          if (key === 'colors') S.cloud.swatches = swatches;
          toast(title + ' saved', 'ok');
          if (key === 'groups') {
            /* a collection the storefront has never seen gets its own page, so it
               shows up in the filters, both scrollers and at its own address */
            const fresh = list.filter((n) => !links[n]);
            for (const n of fresh) {
              try {
                const r = await G.api.post('/collection', { group: n });
                links[n] = r.handle;
                toast(r.made ? '“' + n + '” now has its page' : '“' + n + '” linked to its page', 'ok');
              } catch (e) { toast('“' + n + '”: ' + e.message, 'bad'); }
            }
            if (fresh.length) { S.cloud.links = links; draw(); }
          }
        } catch (e) { toast(e.message, 'bad'); }
      } }, 'Save');
      return h('div', { class: 'card stack s' }, h('h3', null, title), hint ? h('p', { class: 'sub' }, hint) : null, chips,
        h('div', { class: 'row' }, addIn, save));
    };

    const tools = h('div', { class: 'card stack s' },
      h('h2', null, 'Tools'),
      h('div', { class: 'stack s', style: { alignItems: 'stretch' } },
        h('a', { class: 'btn', href: 'extract/grlhood-extract.jsx', download: 'grlhood-extract.jsx' }, icon('down'), 'Photoshop extract script'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!confirm('Remove every mockup stored on this device? Mockups saved to the cloud stay there.')) return;
          for (const t of await G.lib.list()) await G.lib.remove(t.id);
          await refreshTemplates(); render(); toast('Local library cleared');
        } }, 'Clear this device')),
      null);

    return page('Settings', 'Where this device talks to Shopify, and the words the storefront filters by.', null,
      h('div', { class: 'stack big' },
        h('div', { class: 'grid g-side' }, conn, tools),
        defaults,
        markCard,
        h('div', { class: 'stack s' },
          h('div', { class: 'secthead' }, h('h3', null, 'Storefront vocabulary'), h('span', { class: 'sub' }, 'Shared by every device')),
          h('div', { class: 'gauto', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' } },
            vocabCard('groups', 'Collections', 'Each one gets its own page, and shows in the filters and both scrollers'),
            vocabCard('styles', 'Design styles', 'Design style filter'),
            vocabCard('colors', 'Case colours', 'The colour filter; tap a dot to set its swatch')))));
  };
  async function pushSettings(quiet) {
    if (!S.online) return;
    const s = Object.assign({}, G.settings.get());
    delete s.apiBase; delete s.passcode;
    try { await G.api.put('/state/config', { value: { v: 1, settings: s, at: Date.now() } }); }
    catch (e) { if (!quiet) toast(e.message, 'bad'); }
  }

  // --------------------------------------------------------------- boot
  UI.boot = async function () {
    const tab = (location.hash || '').replace('#', '');
    if (views[tab] || TABS.some((t) => t[0] === tab)) S.tab = tab;
    paintNav();
    $('#conn').onclick = () => go('settings');
    window.addEventListener('hashchange', () => { const t = location.hash.replace('#', ''); if (t && t !== S.tab && TABS.some((x) => x[0] === t)) go(t); });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
    $('#main').replaceChildren(h('div', { class: 'mute' }, 'Loading…'));
    try { await refreshTemplates(); } catch (e) { console.error(e); }
    render();
    await connect();
    render();
  };

  Object.assign(UI, { h, $, add, icon, toast, paint, field, seg, chipSet, modal, download, readDrop, readPaste, fromInput, rootAtManifest, ago, go, render, paintNav, page, connect, refreshTemplates, useTemplate, saveRig });
})();
