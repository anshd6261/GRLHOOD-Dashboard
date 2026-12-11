/* GRLHOOD Pipeline — Create: artwork → placement → views → details → publish */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine, UI = G.ui, S = UI.S;
  const { h, icon, toast, paint, field, seg, page } = UI;
  const STEPS = ['Artwork', 'Placement', 'Views', 'Details', 'Publish'];
  const MARGIN = 0.14;
  const fresh = () => ({ step: 0, title: '', art: null, artName: '', place: {}, slot: '', link: true, bg: '', device: '', viewIds: null, pv: '',
    colors: [], styles: [], groups: [], palette: [], rev: 1, plan: {}, running: false, result: null, error: '' });
  let C = fresh();
  let gen = 0;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const defPlace = () => ({ fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, flipX: false, bg: '' });
  const draft = () => ({ title: C.title.trim(), art: C.art, place: C.place, bg: C.bg, device: C.device, colors: C.colors, styles: C.styles, groups: C.groups, rev: C.rev });
  const chosen = (T) => {
    const all = G.sortedViews(T.rig, true);
    if (!C.viewIds) C.viewIds = new Set(all.map((v) => v.id));
    return all.filter((v) => C.viewIds.has(v.id));
  };
  const ready = () => !!(S.T && C.art && C.title.trim());

  // ------------------------------------------------------------- zip
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  /* plain (stored) zip, enough to hand over a folder of images in one download */
  UI.zip = async function (files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
      parts.push(lh.buffer, name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);
      offset += 30 + name.length + data.length;
    }
    const csize = central.reduce((a, b) => a + b.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end.buffer]), { type: 'application/zip' });
  };

  // ------------------------------------------------------------- art
  async function setArt(files) {
    const f = [...files.values()].filter((x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|avif)$/i.test(x.name))[0];
    if (!f) return toast('Use a PNG, JPG or WebP file', 'bad');
    let bmp;
    try { bmp = await createImageBitmap(f); } catch (e) { return toast('This image could not be opened. Export it as PNG or JPG.', 'bad'); }
    C.art = bmp; C.artName = f.name; C.rev++;
    if (!C.title) C.title = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    C.palette = paletteOf(bmp);
    C.result = null; C.plan = {};
    UI.render();
  }
  /* a few dominant colours of the artwork, offered as background colours */
  function paletteOf(bmp) {
    const n = 36, c = document.createElement('canvas'); c.width = n; c.height = n;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data, bins = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const key = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4);
      const b = bins.get(key) || [0, 0, 0, 0];
      b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2]; bins.set(key, b);
    }
    const out = [];
    [...bins.values()].sort((a, b) => b[0] - a[0]).forEach((b) => {
      const rgb = [b[1] / b[0], b[2] / b[0], b[3] / b[0]];
      if (out.length < 6 && !out.some((o) => Math.abs(o[0] - rgb[0]) + Math.abs(o[1] - rgb[1]) + Math.abs(o[2] - rgb[2]) < 70)) out.push(rgb);
    });
    return out.map((o) => E.rgbToHex(Math.round(o[0]), Math.round(o[1]), Math.round(o[2])));
  }
  function sharpness(T) {
    const key = G.slotKeys(T.rig, 'primary')[0] || G.slotKeys(T.rig)[0], size = key && T.tpl.slotSize(key);
    if (!size || !C.art) return null;
    const need = Math.max(size.w / C.art.width, size.h / C.art.height);
    return { size, need, ok: need <= 1.15 };
  }
  function drawArt(x, size, art, p, k) {
    const base = p.fit === 'contain' ? Math.min(size.w / art.width, size.h / art.height) : Math.max(size.w / art.width, size.h / art.height);
    const s = base * (p.scale || 1) * k;
    x.translate((size.w / 2 + (p.dx || 0)) * k, (size.h / 2 + (p.dy || 0)) * k);
    if (p.rot) x.rotate(p.rot * Math.PI / 180);
    x.scale(p.flipX ? -s : s, s);
    x.drawImage(art, -art.width / 2, -art.height / 2);
  }
  /* copies the active slot's placement to the other slots, scaled to their size */
  function linkSlots(T) {
    if (!C.link) return;
    const a = T.tpl.slotSize(C.slot), p = C.place[C.slot];
    G.slotKeys(T.rig).forEach((k) => {
      if (k === C.slot) return;
      const b = T.tpl.slotSize(k);
      if (!a || !b) return;
      C.place[k] = Object.assign({}, p, { dx: Math.round(p.dx * b.w / a.w), dy: Math.round(p.dy * b.h / a.h) });
    });
  }
  function previewSlots(T) {
    const out = {};
    G.renderSlotKeys(T.rig).forEach((key) => {
      const size = T.tpl.slotSize(key);
      if (!size) return;
      const c = E.makeSlotCanvas(size, C.art, C.place[G.placeKey(T.rig, key)] || {}, Math.min(1, 900 / size.w));
      c._v = C.rev;
      out[key] = c;
    });
    return out;
  }

  // ---------------------------------------------------------- step 0
  function artStep(T) {
    const sh = sharpness(T);
    const left = C.art
      ? h('div', { class: 'card stack m' },
        h('div', { class: 'shot checker', style: { maxWidth: '420px' } }, (() => { const c = h('canvas'); const k = Math.min(1, 840 / C.art.width); c.width = Math.round(C.art.width * k); c.height = Math.round(C.art.height * k); c.getContext('2d').drawImage(C.art, 0, 0, c.width, c.height); return c; })()),
        h('div', { class: 'row between' }, h('div', null, h('b', null, C.artName), h('div', { class: 'small mute' }, C.art.width + ' × ' + C.art.height + ' px')),
          sh ? h('span', { class: 'badge ' + (sh.ok ? 'ok' : 'warn') }, sh.ok ? 'Sharp at print size' : 'Will be enlarged ' + sh.need.toFixed(1) + '×') : null),
        sh && !sh.ok ? h('div', { class: 'note' }, 'The print area is ' + sh.size.w + ' × ' + sh.size.h + ' px. This artwork is smaller, so the print can look soft. Use a larger file if you have one.') : null,
        UI.dropZone('Replace the artwork', h('span', null, 'drop another file or click'), setArt, { accept: 'image/*' }))
      : UI.dropZone('Drop the artwork here', h('span', null, 'PNG, JPG or WebP. A transparent PNG at print size works best.'), setArt, { accept: 'image/*' });
    const right = h('div', { class: 'card stack m sticky' },
      field('Product name', h('input', { class: 'in', value: C.title, placeholder: 'LE BAISER', oninput: (e) => { C.title = e.target.value; next.disabled = !ready(); } }), 'Shown on the product card in capitals.'),
      S.templates.length > 1 ? field('Mockup', UI.select(S.templates.map((t) => [t.id, t.name]), T.rec.id, async (id) => { await UI.useTemplate(id, true); C.place = {}; C.viewIds = null; C.slot = ''; UI.render(); }, 'in'))
        : h('dl', { class: 'kv' }, h('dt', null, 'Mockup'), h('dd', null, T.rec.name), h('dt', null, 'Views'), h('dd', null, G.sortedViews(T.rig, true).length + ' on')),
      (() => { next = h('button', { class: 'btn pri', disabled: !ready(), onclick: () => go(1) }, 'Place the design'); return next; })());
    return h('div', { class: 'split' }, left, right);
  }
  let next = null;

  // ---------------------------------------------------------- step 1
  function placeStep(T) {
    const keys = G.slotKeys(T.rig);
    if (!keys.length) return h('div', { class: 'note' }, 'This mockup has no design slot. Open Mockups › Slots & colours and mark the smart object that holds the artwork.');
    if (keys.indexOf(C.slot) < 0) C.slot = G.slotKeys(T.rig, 'primary')[0] || keys[0];
    keys.forEach((k) => { if (!C.place[k]) C.place[k] = defPlace(); });
    const views = chosenOrAll(T);
    if (!views.some((v) => v.id === C.pv)) C.pv = views[0] ? views[0].id : '';
    const P = () => C.place[C.slot];
    let size = T.tpl.slotSize(C.slot);
    const cv = h('canvas'), pv = h('canvas', { width: 8, height: 10 });
    const stage = h('div', { class: 'stage checker', tabindex: '0' }, cv, h('span', { class: 'hint' }, 'Drag to move · scroll or pinch to resize · arrow keys nudge'));
    let raf = 0, pvTimer = 0;
    const drawStage = () => {
      const cssW = stage.clientWidth || 520, dpr = Math.min(2, window.devicePixelRatio || 1);
      const k = cssW * dpr / (size.w * (1 + 2 * MARGIN)), m = MARGIN * size.w * k, sw = size.w * k, sh = size.h * k;
      cv.width = Math.round(sw + 2 * m); cv.height = Math.round(sh + 2 * m);
      const x = cv.getContext('2d'), p = P();
      x.save(); x.globalAlpha = 0.24; x.translate(m, m); drawArt(x, size, C.art, p, k); x.restore();
      x.clearRect(m, m, sw, sh);
      x.drawImage(E.makeSlotCanvas(size, C.art, p, k), m, m, sw, sh);
      x.lineWidth = Math.max(1, dpr); x.strokeStyle = 'rgba(243,198,213,.95)'; x.strokeRect(m, m, sw, sh);
      x.setLineDash([6 * dpr, 6 * dpr]); x.strokeStyle = 'rgba(243,198,213,.6)'; x.beginPath();
      if (!p.dx) { x.moveTo(m + sw / 2, 0); x.lineTo(m + sw / 2, cv.height); }
      if (!p.dy) { x.moveTo(0, m + sh / 2); x.lineTo(cv.width, m + sh / 2); }
      x.stroke(); x.setLineDash([]);
    };
    const drawPreview = () => {
      const v = views.filter((x) => x.id === C.pv)[0];
      if (!v) return;
      paint(pv, E.render(T.tpl, G.viewState(T, v, { slots: previewSlots(T), bg: C.bg, device: C.device }), { scale: Math.min(1, 560 / T.tpl.W) }));
    };
    const ctl = {};
    const sync = () => {
      const p = P();
      ctl.scale.value = Math.round(p.scale * 100); ctl.scaleOut.textContent = Math.round(p.scale * 100) + '%';
      ctl.rot.value = p.rot; ctl.rotOut.textContent = Math.round(p.rot) + '°';
      ctl.pos.textContent = (p.dx > 0 ? '+' : '') + p.dx + ', ' + (p.dy > 0 ? '+' : '') + p.dy + ' px';
    };
    const changed = () => {
      C.rev++; C.result = null; linkSlots(T); sync();
      cancelAnimationFrame(raf); raf = requestAnimationFrame(drawStage);
      clearTimeout(pvTimer); pvTimer = setTimeout(drawPreview, 60);
    };
    /* pointer: drag moves, two fingers pinch */
    const pts = new Map();
    let drag = null, pinch = null;
    const cssPerSlot = () => (stage.clientWidth || 520) / (size.w * (1 + 2 * MARGIN));
    const dist = () => { const a = [...pts.values()]; return Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1; };
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, dx: P().dx, dy: P().dy };
      if (pts.size === 2) { pinch = { d: dist(), s: P().scale }; drag = null; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { P().scale = clamp(pinch.s * dist() / pinch.d, 0.05, 8); return changed(); }
      if (!drag) return;
      const k = cssPerSlot();
      let dx = drag.dx + (e.clientX - drag.x) / k, dy = drag.dy + (e.clientY - drag.y) / k;
      if (Math.abs(dx) < 6 / k) dx = 0;
      if (Math.abs(dy) < 6 / k) dy = 0;
      P().dx = Math.round(dx); P().dy = Math.round(dy);
      changed();
    });
    const up = (e) => { pts.delete(e.pointerId); drag = null; pinch = null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); P().scale = clamp(P().scale * Math.exp(-e.deltaY * 0.0012), 0.05, 8); changed(); }, { passive: false });
    stage.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault(); const n = e.shiftKey ? 10 : 1;
      P().dx += d[0] * n; P().dy += d[1] * n; changed();
    });
    ctl.scale = h('input', { type: 'range', min: '5', max: '400', step: '1', oninput: (e) => { P().scale = +e.target.value / 100; changed(); } });
    ctl.scaleOut = h('output'); ctl.rotOut = h('output'); ctl.pos = h('output', { style: { textAlign: 'left' } });
    ctl.rot = h('input', { type: 'range', min: '-180', max: '180', step: '1', oninput: (e) => { let r = +e.target.value; if (Math.abs(r) < 3) r = 0; P().rot = r; changed(); } });
    const bgIn = h('input', { type: 'color', value: P().bg || '#ffffff', oninput: (e) => { P().bg = e.target.value; changed(); } });
    const panel = h('div', { class: 'card stack m' },
      keys.length > 1 ? h('div', { class: 'row between' },
        seg(keys.map((k) => [k, T.rig.slots[k].role === 'primary' ? 'Main design' : 'Second design']), C.slot, (k) => { C.slot = k; UI.render(); }),
        h('label', { class: 'row small', style: { gap: '8px', cursor: 'pointer' } }, (() => { const t = h('button', { class: 'tog' + (C.link ? ' on' : ''), onclick: () => { C.link = !C.link; t.classList.toggle('on', C.link); if (C.link) changed(); } }); return t; })(), 'Same on both')) : null,
      h('div', { class: 'ctl' }, h('label', null, 'Fit'), seg([['cover', 'Fill'], ['contain', 'Fit inside']], P().fit, (f) => { P().fit = f; changed(); }), h('span')),
      h('div', { class: 'ctl' }, h('label', null, 'Size'), ctl.scale, ctl.scaleOut),
      h('div', { class: 'ctl' }, h('label', null, 'Rotate'), ctl.rot, ctl.rotOut),
      h('div', { class: 'ctl' }, h('label', null, 'Position'), ctl.pos, h('span')),
      h('div', { class: 'ctl' }, h('label', null, 'Behind'), h('div', { class: 'row' }, bgIn,
        h('button', { class: 'btn sm ghost', onclick: () => { P().bg = ''; changed(); } }, 'Transparent')), h('span')),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => { P().flipX = !P().flipX; changed(); } }, 'Flip'),
        h('button', { class: 'btn sm', onclick: () => { P().dx = 0; P().dy = 0; changed(); } }, 'Centre'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.place[C.slot] = defPlace(); changed(); } }, 'Reset')));
    const right = h('div', { class: 'stack m sticky' },
      h('div', { class: 'shot checker' }, pv),
      views.length > 1 ? UI.select(views.map((v) => [v.id, v.name]), C.pv, (id) => { C.pv = id; drawPreview(); }, 'in') : null,
      panel,
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn pri', onclick: () => go(2) }, 'Choose the views')));
    const mine = ++gen;
    requestAnimationFrame(() => { if (mine !== gen) return; size = T.tpl.slotSize(C.slot); sync(); drawStage(); drawPreview(); });
    const onResize = () => { if (!document.body.contains(stage)) return window.removeEventListener('resize', onResize); drawStage(); };
    window.addEventListener('resize', onResize);
    return h('div', { class: 'split' }, h('div', { style: { maxWidth: '640px', width: '100%', justifySelf: 'center' } }, stage), right);
  }
  function chosenOrAll(T) {
    const all = G.sortedViews(T.rig, true);
    if (!C.viewIds) C.viewIds = new Set(all.map((v) => v.id));
    const sel = all.filter((v) => C.viewIds.has(v.id));
    return sel.length ? sel : all;
  }

  // ---------------------------------------------------------- step 2
  function viewsStep(T) {
    const all = G.sortedViews(T.rig, true);
    if (!C.viewIds) C.viewIds = new Set(all.map((v) => v.id));
    const count = h('b'), nextBtn = h('button', { class: 'btn pri', onclick: () => go(3) }, 'Add the details');
    const syncCount = () => { const n = all.filter((v) => C.viewIds.has(v.id)).length; count.textContent = n + ' of ' + all.length + ' views'; nextBtn.disabled = !n; };
    const cards = [];
    const grid = h('div', { class: 'grid gauto' });
    all.forEach((v) => {
      const cv = h('canvas', { width: 8, height: 10 });
      const card = h('div', { class: 'vcard pick' + (C.viewIds.has(v.id) ? ' on' : ''), onclick: () => {
        if (C.viewIds.has(v.id)) C.viewIds.delete(v.id); else C.viewIds.add(v.id);
        card.classList.toggle('on', C.viewIds.has(v.id)); syncCount(); C.result = null;
      } }, h('div', { class: 'pic checker' }, cv, h('span', { class: 'badge' + (v.kind === 'model' ? ' pink' : '') }, v.kind === 'model' ? 'Model · ' + v.group : v.case)),
        h('div', { class: 'body' }, h('b', null, v.name)));
      cards.push({ v, cv }); grid.appendChild(card);
    });
    const renderAll = () => {
      const mine = ++gen, slots = previewSlots(T), cache = new Map();
      let i = 0;
      const stepFn = () => {
        if (mine !== gen || i >= cards.length) return;
        const c = cards[i++];
        try { paint(c.cv, E.render(T.tpl, G.viewState(T, c.v, { slots, bg: C.bg, device: C.device, cache }), { scale: 320 / T.tpl.W })); } catch (e) { console.error(e); }
        setTimeout(stepFn, 0);
      };
      setTimeout(stepFn, 0);
    };
    const rig = T.rig;
    const bgIn = h('input', { type: 'color', value: C.bg || rig.bg.color || '#ffffff', oninput: (e) => { C.bg = e.target.value; C.result = null; renderAll(); } });
    const sw = (hex) => h('button', { class: 'sw' + (C.bg === hex ? ' on' : ''), title: hex, onclick: () => { C.bg = hex; C.result = null; UI.render(); } }, h('i', { style: { background: hex } }));
    const side = h('div', { class: 'card stack m sticky' },
      h('div', { class: 'row between' }, count, h('div', { class: 'row' },
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(all.map((v) => v.id)); UI.render(); } }, 'All'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(all.filter((v) => v.kind !== 'model').map((v) => v.id)); UI.render(); } }, 'Main only'))),
      h('hr', { class: 'hr' }),
      rig.bg.layers.length ? h('div', { class: 'stack s' }, h('h3', null, 'Background colour'),
        h('div', { class: 'row' }, bgIn, C.palette.map(sw), h('button', { class: 'btn sm ghost', onclick: () => { C.bg = ''; UI.render(); } }, 'Mockup default')),
        h('p', { class: 'small mute' }, 'Swatches are picked from the artwork.')) : h('p', { class: 'small mute' }, 'This mockup has no recolourable background.'),
      rig.device.colors.length ? h('div', { class: 'stack s' }, h('h3', null, 'Phone colour'),
        h('div', { class: 'chips' }, rig.device.colors.map((c) => h('button', { class: 'chip' + ((C.device || rig.device.selected) === c ? ' on' : ''), onclick: () => { C.device = c; C.result = null; UI.render(); } }, c)))) : null,
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, nextBtn));
    syncCount(); renderAll();
    return h('div', { class: 'split' }, grid, side);
  }

  // ---------------------------------------------------------- step 3
  function detailsStep(T) {
    const views = chosen(T), first = views[0];
    const cv = h('canvas', { width: 8, height: 10 });
    if (first) setTimeout(() => paint(cv, E.render(T.tpl, G.viewState(T, first, { slots: previewSlots(T), bg: C.bg, device: C.device }), { scale: 360 / T.tpl.W })), 0);
    const group = (title, hint, all, sel) => h('div', { class: 'card stack s' }, h('div', null, h('h2', null, title), h('p', { class: 'sub small', style: { marginTop: '4px' } }, hint)), UI.chipSet(all, sel, () => { C.result = null; }));
    const t = C.title.trim();
    const sh = sharpness(T);
    return h('div', { class: 'split' },
      h('div', { class: 'stack' },
        group('Collection', 'Where the product shows up: the collection pills, the filter and its collection page.', S.vocab.groups, C.groups),
        group('Design style', 'Used by the storefront filters and the "you will love" row.', S.vocab.styles, C.styles),
        group('Colours', 'Saved as tags. The colour filter and colour matching read them.', S.vocab.colors, C.colors)),
      h('div', { class: 'card stack m sticky' },
        h('div', { class: 'shot checker', style: { maxWidth: '240px' } }, cv),
        h('dl', { class: 'kv' },
          h('dt', null, 'Name'), h('dd', null, h('b', null, t)),
          h('dt', null, 'Search title'), h('dd', null, t + ' — Phone Case | GIRLHOOD Tough Case'),
          h('dt', null, 'SKU'), h('dd', null, 'Next free number, set on publish'),
          h('dt', null, 'Images'), h('dd', null, views.filter((v) => v.kind !== 'model').length + ' gallery, ' + views.filter((v) => v.kind === 'model').length + ' model'),
          h('dt', null, 'First file'), h('dd', { class: 'mono' }, first ? G.fileBase(t, first, 0) + '.webp' : ''),
          h('dt', null, 'Print file'), h('dd', null, sh ? sh.size.w + ' × ' + sh.size.h + ' px at ' + Math.round(sh.size.res) + ' dpi' : 'none')),
        h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn pri', onclick: () => go(4) }, 'Review and publish'))));
  }

  // ---------------------------------------------------------- step 4
  function publishStep(T) {
    const views = chosen(T);
    const plan = h('div', { class: 'plan' });
    const mark = { run: '…', done: '✓', fail: '!', skip: '–' };
    const drawPlan = () => plan.replaceChildren(...G.STEPS.map(([id, label], i) => {
      const st = C.plan[id] || {};
      return h('div', { class: 'st ' + (st.state || '') }, h('i', null, mark[st.state] || String(i + 1)), h('div', null, h('b', null, label), st.msg ? h('small', null, st.msg) : null));
    }));
    drawPlan();
    const on = (id, state, msg) => { C.plan[id] = { state, msg }; drawPlan(); };
    const side = h('div', { class: 'stack m sticky' });
    const drawSide = () => {
      const r = C.result, noMain = !views.some((v) => v.kind !== 'model');
      const kids = [];
      if (r) {
        kids.push(h('div', { class: 'card stack m' },
          h('div', { class: 'row between' }, h('h2', null, 'Draft is in Shopify'), h('span', { class: 'badge ok' }, 'SKU ' + r.sku)),
          h('p', { class: 'sub small' }, r.images.length + ' images attached. Review it, then set it to Active when you are happy.'),
          r.warnings.length ? h('div', { class: 'note' }, h('div', null, h('b', null, 'Check these: '), r.warnings.map((w) => h('div', null, w)))) : null,
          h('div', { class: 'row' }, h('a', { class: 'btn pri', href: r.admin, target: '_blank', rel: 'noopener' }, 'Open in Shopify'),
            h('button', { class: 'btn', onclick: () => { C = fresh(); UI.render(); } }, 'New product'))));
      } else {
        kids.push(h('div', { class: 'card stack m' },
          h('h2', null, C.title.trim()),
          h('p', { class: 'sub small' }, views.length + ' images from "' + T.rec.name + '". The product is created as a draft, so nothing shows on the storefront until you activate it.'),
          !S.online ? h('div', { class: 'note' }, 'The server is not connected, so publishing is off. You can still download the images.') : null,
          noMain ? h('div', { class: 'note' }, 'Pick at least one gallery view.') : null,
          C.error ? h('div', { class: 'note bad' }, h('div', null, h('b', null, 'Stopped: '), C.error, C.partial ? h('div', { style: { marginTop: '6px' } }, 'A draft product was already created. ', h('a', { href: C.partial, target: '_blank', rel: 'noopener' }, 'Open it in Shopify'), ' and delete it before trying again.') : null)) : null,
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', disabled: !S.online || C.running || noMain, onclick: run }, C.running ? 'Publishing…' : 'Publish as draft'),
            h('button', { class: 'btn', disabled: C.running, onclick: downloadOnly }, icon('down'), 'Download the images'))));
      }
      side.replaceChildren(...kids);
    };
    async function run() {
      C.running = true; C.error = ''; C.partial = ''; C.plan = {}; drawPlan(); drawSide();
      let res = null;
      try {
        res = await G.publish(T, draft(), views, S.status, (id, state, msg) => { on(id, state, msg); });
        C.result = res;
        toast('"' + C.title.trim() + '" is in Shopify as a draft', 'ok');
      } catch (e) {
        C.error = e.message;
        const created = C.plan.product && C.plan.product.state === 'done';
        if (created) { try { const list = await G.api.get('/products?q=' + encodeURIComponent('title:"' + C.title.trim().replace(/"/g, '') + '" status:draft')); C.partial = list.products[0] ? list.products[0].admin : ''; } catch (x) { C.partial = ''; } }
        toast(e.message, 'bad');
      }
      C.running = false; drawSide();
    }
    async function downloadOnly() {
      const bar = UI.busy('Rendering the images');
      try {
        const d = draft();
        const imgs = await G.renderViews(T, d, views, (a, b) => bar.set(a / (b + 1), 'View ' + a + ' of ' + b));
        const files = imgs.map((i) => ({ name: i.name, blob: i.blob }));
        bar.set(views.length / (views.length + 1), 'Print file');
        try { const pf = await G.printFiles(T, d); files.push({ name: G.safe(d.title) + '__FLAT.png', blob: pf.png }, { name: G.safe(d.title) + '__PRINT.jpg', blob: pf.jpg }); } catch (e) { /* mockups without a slot have no print file */ }
        UI.download(await UI.zip(files), G.safe(d.title) + '.zip');
        G.log.add('render', 'Downloaded ' + imgs.length + ' images of "' + d.title + '"');
        bar.done(); toast(files.length + ' files in ' + G.safe(d.title) + '.zip', 'ok');
      } catch (e) { bar.done(); toast(e.message, 'bad'); }
    }
    drawSide();
    return h('div', { class: 'split' }, h('div', { class: 'card' }, h('h2', { style: { marginBottom: '8px' } }, 'What happens'), plan), side);
  }

  // --------------------------------------------------------------- tab
  function go(i) {
    if (C.running) return;
    if (i > 0 && !ready()) return toast(!C.art ? 'Drop an artwork first' : 'Give the product a name', 'bad');
    C.step = i; gen++; UI.render(); window.scrollTo(0, 0);
  }
  UI.views.create = function () {
    const T = S.T;
    if (!T) return page('Create', 'Turn an artwork into a product.', null,
      h('div', { class: 'empty' }, h('b', null, 'Import a mockup first'), h('span', null, 'Products are rendered from a mockup. It takes one Photoshop export.'), h('button', { class: 'btn pri', onclick: () => UI.go('mockups') }, 'Go to Mockups')));
    if (C.step > 0 && !ready()) C.step = 0;
    gen++;
    const steps = h('div', { class: 'steps' }, STEPS.map((name, i) => h('button', { class: i === C.step ? 'on' : i < C.step ? 'past' : '', onclick: () => go(i) }, h('i', null, i < C.step ? '✓' : String(i + 1)), name)));
    const body = [artStep, placeStep, viewsStep, detailsStep, publishStep][C.step](T);
    return page('Create', 'Drop an artwork, place it once and every view of the mockup is rendered for you.',
      C.art ? h('button', { class: 'btn ghost', onclick: () => { if (!C.running && confirm('Clear this product and start again?')) { C = fresh(); UI.render(); } } }, 'Start over') : null,
      steps, body);
  };
  const prevChange = UI.onTemplateChange;
  UI.onTemplateChange = () => { prevChange && prevChange(); C.place = {}; C.viewIds = null; C.slot = ''; C.pv = ''; C.result = null; C.plan = {}; };
})();
