/* GRLHOOD Pipeline — Designer: the shop's GRL® Case Designer, in dark, for our own use.
   The editor is the storefront's (designer-core.js); here it draws through the pipeline
   engine instead of the shop's server, the GRL mark can be edited, several cases are open
   at once, and a finished case is saved as a design and published through the same nine
   steps as Create (six at a time, carried on after the page closes). */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine, UI = G.ui, S = UI.S;
  const { h, icon, toast, page } = UI;
  const core = () => window.GRLDesignerCore;
  const LIB_FALLBACK = 'https://www.grlhood.in/cdn/shop/t/25/assets/grl-creator-lib.json';
  const D = {
    tplId: '', views: [], byId: {}, V: {}, src: {}, viewId: '', prep: null, progress: '',
    cases: [], cur: -1, lib: '', raw: null, tints: new Map(), n: 0, busy: false
  };
  const MARK0 = () => Object.assign({}, G.settings.get().mark);
  const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['difference', 'Difference']];
  const MARK_COLORS = ['#ffffff', '#000000', '#f3c6d5', '#e9d8c3', '#c9a27a', '#b9b9bf', '#7a5236', '#3b3b40'];
  const newCase = () => ({ id: '', name: '', colors: [], styles: [], groups: [], status: 'DRAFT', description: '', seoTitle: '', seoDescription: '', thumb: '', st: null, savedAt: 0 });

  /* ------------------------------------------------------------ geometry */
  function flatSlots(T, hex) {
    const out = {};
    G.renderSlotKeys(T.rig).forEach((k) => {
      const size = T.tpl.slotSize(k); if (!size) return;
      const c = E.mk(Math.max(8, Math.round(size.w / 8)), Math.max(8, Math.round(size.h / 8)));
      const x = E.ctxOf(c); x.fillStyle = hex; x.fillRect(0, 0, c.width, c.height);
      c._v = 'flat' + hex; out[k] = c;
    });
    return out;
  }
  function primarySize(T) {
    const k = G.slotKeys(T.rig, 'primary')[0] || G.slotKeys(T.rig)[0];
    return (k && T.tpl.slotSize(k)) || { w: 1000, h: 1740 };
  }
  /* where the print lands in this view: the print is laid cover-fit into the smart object, the
     smart object sits on its quad. Inverted, that maps the view back to the print, which is all
     the editor needs to place its handles (the picture itself always comes from the engine). */
  function geom(T, v, sb) {
    const PW = core().size.w, PH = core().size.h, size = T.tpl.slotSize(sb.key), q = sb.q;
    const base = Math.max(size.w / PW, size.h / PH);
    const nud = v.kind === 'model' ? (G.MODEL_PRINT_NUDGE || 0) : 0;
    const ex = q[2] - q[0], ey = q[3] - q[1], fx = q[6] - q[0], fy = q[7] - q[1];
    const a1 = base / size.w, a0 = 0.5 - PW * base / (2 * size.w) + nud / size.w;
    const b1 = base / size.h, b0 = 0.5 - PH * base / (2 * size.h);
    const m00 = ex * a1, m01 = fx * b1, m10 = ey * a1, m11 = fy * b1;
    const t0 = q[0] + ex * a0 + fx * b0, t1 = q[1] + ey * a0 + fy * b0;
    const det = m00 * m11 - m01 * m10;
    const i00 = m11 / det, i01 = -m01 / det, i10 = -m10 / det, i11 = m00 / det;
    const j0 = -(i00 * t0 + i01 * t1), j1 = -(i10 * t0 + i11 * t1);
    const W = T.tpl.W, H = T.tpl.H, b = sb.box;
    return { w: W, h: H, u: [i00 * W / PW, i01 * H / PW, j0 / PW], v: [i10 * W / PH, i11 * H / PH, j1 / PH], bb: [b[0] / W, b[1] / H, b[2] / W, b[3] / H] };
  }
  /* every view once, with an empty case: the picture shown before anything is placed, and the
     geometry above */
  function prepare(T) {
    if (D.prep && D.tplId === T.rec.id) return D.prep;
    D.tplId = T.rec.id; D.V = {}; D.src = {}; D.byId = {};
    D.views = G.previewOrder(G.sortedViews(T.rig, true));
    D.views.forEach((v) => { D.byId[v.id] = v; });
    if (!D.byId[D.viewId]) D.viewId = D.views[0] ? D.views[0].id : '';
    D.prep = (async () => {
      const slots = flatSlots(T, '#3b3b40'), cache = new Map();
      for (let i = 0; i < D.views.length; i++) {
        const v = D.views[i];
        D.progress = 'Preparing view ' + (i + 1) + ' of ' + D.views.length; paintProgress();
        await new Promise((r) => setTimeout(r, 0));
        try {
          const out = E.render(T.tpl, G.viewState(T, v, { slots, bg: '#ffffff', cache }), { scale: 0.5 });
          const boxes = (out.stats && out.stats.slotBoxes || []).filter((b) => b.q);
          if (!boxes.length) continue;
          const sb = boxes.sort((a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]))[0];
          D.V[v.id] = geom(T, v, sb);
          D.src[v.id] = out.toDataURL('image/jpeg', 0.86);
        } catch (e) { console.warn('view', v.name, e); }
      }
      D.views = D.views.filter((v) => D.V[v.id]);
      if (!D.V[D.viewId]) D.viewId = D.views[0] ? D.views[0].id : '';
      D.progress = '';
    })();
    D.prep.catch(() => { D.prep = null; });
    return D.prep;
  }
  function tint(color) {
    const k = (color || '#ffffff').toLowerCase();
    if (!D.tints.has(k)) D.tints.set(k, G.tintMark(D.raw, k));
    return D.tints.get(k);
  }
  const curMark = () => { const d = core().doc(); if (!d.mark) d.mark = MARK0(); return d.mark; };

  /* ------------------------------------------------- what the editor asks of its page */
  window.GRLCC = {
    bagLabel: 'Save to Designs', busyLabel: 'Saving the case',
    readPaste: (dt) => UI.readPaste(dt),
    key: () => D.viewId,
    views: () => D.V,
    slide: () => null,
    slideSrc: () => D.src[D.viewId] || '',
    phoneColors: () => [],
    hasModel: () => true,
    modelName: () => (D.byId[D.viewId] || {}).name || '',
    api: '',
    tabs: [['mark', 'GRL mark', 5], ['details', 'Details', 99]],
    light(k) {
      const T = S.T, v = D.byId[k]; if (!T || !v) return null;
      const one = (hex) => E.render(T.tpl, G.viewState(T, v, { slots: flatSlots(T, hex), bg: '#ffffff', cache: new Map() }), { scale: 0.75 });
      const A = one('#000000'), Wh = one('#ffffff');
      const Gc = E.mk(Wh.width, Wh.height), x = E.ctxOf(Gc);
      x.drawImage(Wh, 0, 0); x.globalCompositeOperation = 'difference'; x.drawImage(A, 0, 0);
      return { A, G: Gc };
    },
    async frame(k, flat, quick) {
      const T = S.T, v = D.byId[k]; if (!T || !v) throw new Error('no view');
      const slots = G.slotCanvases(T, { art: flat, place: {}, rev: 'dz' + (++D.n) }, 1);
      return E.render(T.tpl, G.viewState(T, v, { slots, bg: '#ffffff', cache: new Map() }), { scale: quick ? 0.42 : 1 });
    },
    drawMark(g, k, PW, PH, o) {
      if ((o && o.noMark) || !D.raw || !S.T) return;
      const m = Object.assign(MARK0(), core().doc().mark || {});
      if (!m.on) return;
      const img = tint(m.color), sz = primarySize(S.T), base = Math.max(sz.w / PW, sz.h / PH);
      const w = m.w * sz.w / base * k, hh = w * img.height / img.width;
      const cx = (PW / 2 + m.dx * sz.w / base) * k, cy = (PH / 2 + m.dy * sz.h / base) * k;
      g.save(); g.globalAlpha = Math.max(0, Math.min(1, m.opacity));
      g.globalCompositeOperation = E.BLEND[m.blend] || 'source-over';
      g.drawImage(img, cx - w / 2, cy - hh / 2, w, hh); g.restore();
    },
    setDesign(o) { const c = D.cases[D.cur]; if (c && o && o.art) c.thumb = thumbOf(o.art); paintPage(); },
    clear() { const c = D.cases[D.cur]; if (c) c.thumb = ''; paintPage(); },
    async addToBag() {
      try { const id = await saveCurrent(); return { why: id ? 'Saved to Designs' : '' }; }
      catch (e) { return { why: e.message }; }
    },
    clickAdd() {},
    built(ui, A) { ui.root.classList.add('gcr--dark'); D.ui = ui; D.A = A; paintHost(); fadeTabs(ui.tabs); },
    panels: { mark: markPanel, details: detailsPanel }
  };

  /* ------------------------------------------------------------- panels */
  function markPanel(A) {
    const f = A.el('div', 'gcr-pn'), m = curMark();
    const redo = () => { A.commit(); A.settle(0); A.render(); };
    f.appendChild(A.row(A.title('GRL mark'), A.chips([['on', 'On'], ['off', 'Off']], m.on ? 'on' : 'off', (v) => { curMark().on = v === 'on'; redo(); })));
    f.appendChild(A.sub('Colour'));
    f.appendChild(A.swatches(MARK_COLORS, m.color, (c) => { curMark().color = c; redo(); }));
    f.appendChild(A.picker({ wide: true, get: () => curMark().color, set: (c) => { curMark().color = c; } }));
    f.appendChild(A.sub('Blend'));
    f.appendChild(A.chips(BLENDS, m.blend || 'normal', (b) => { curMark().blend = b; redo(); }));
    f.appendChild(A.sub('Size and place'));
    const dial = (label, key, min, max, mul, fmt) => A.slider({ label, name: label, min, max, val: Math.round((m[key] || 0) * mul), fmt, set: (v) => { curMark()[key] = v / mul; } });
    f.appendChild(dial('Size', 'w', 4, 50, 100, (v) => v + '%'));
    f.appendChild(dial('Across', 'dx', -45, 45, 100, (v) => (v > 0 ? '+' : '') + v));
    f.appendChild(dial('Up / down', 'dy', -50, 50, 100, (v) => (v > 0 ? '+' : '') + v));
    f.appendChild(dial('Opacity', 'opacity', 0, 100, 100, (v) => v + '%'));
    f.appendChild(A.row(
      A.btn('gcr-chip', 'Centre', () => { curMark().dx = 0; redo(); }),
      A.btn('gcr-chip', 'Reset', () => { core().doc().mark = MARK0(); redo(); }),
      A.btn('gcr-chip', 'Make default', () => { G.settings.set({ mark: Object.assign({}, curMark()) }); core().toast('Every new case starts with this mark'); })));
    return f;
  }
  function toggle(list, v) { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); }
  function detailsPanel(A) {
    const f = A.el('div', 'gcr-pn'), c = D.cases[D.cur];
    if (!c) return f;
    f.appendChild(A.sub('Name'));
    const bar = A.el('div', 'gcr-inrow', '<input type="text" class="gcr-in" placeholder="One word, like the others" maxlength="40" autocomplete="off" spellcheck="false" aria-label="Product name">');
    const inp = bar.querySelector('input'); inp.value = c.name;
    inp.addEventListener('input', () => { c.name = inp.value; paintHost(); });
    f.appendChild(bar);
    const nb = A.btn('gcr-chip', 'Name it with Claude', () => nameIt(nb));
    f.appendChild(A.row(nb, A.chips([['DRAFT', 'Draft'], ['ACTIVE', 'Active']], c.status, (s) => { c.status = s; A.render(); })));
    const pick = (label, key, vocabKey) => {
      const all = (S.vocab[vocabKey] || []).slice();
      c[key].forEach((x) => { if (all.indexOf(x) < 0) all.push(x); });
      if (!all.length) return;
      f.appendChild(A.sub(label));
      const r = A.el('div', 'gcr-chips gcr-wrap');
      all.forEach((x) => r.appendChild(A.btn('gcr-chip' + (c[key].indexOf(x) >= 0 ? ' is-on' : ''), x.replace(/[<>&]/g, ''), () => { toggle(c[key], x); A.render(); })));
      f.appendChild(r);
    };
    pick('Colours', 'colors', 'colors');
    pick('Styles', 'styles', 'styles');
    pick('Collections', 'groups', 'groups');
    if (c.description) { f.appendChild(A.sub('Description')); f.appendChild(A.el('p', 'gcr-desc', c.description.replace(/[<>&]/g, ''))); }
    return f;
  }
  async function nameIt(btn) {
    const k = core(), c = D.cases[D.cur];
    if (!c || k.empty()) return k.toast('Add a photo, a sticker or some text first');
    btn.disabled = true; btn.textContent = 'Looking at it…';
    try {
      const v = D.byId[D.viewId];
      const pic = await window.GRLCC.frame(D.viewId, k.print(900), false);
      const blob = await E.toBlob(pic, 'image/jpeg', 0.86);
      const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); });
      let taken = [];
      try { taken = (await G.designs.list()).map((r) => r.title).filter(Boolean); } catch (e) { /* a nicety */ }
      D.cases.forEach((x) => { if (x !== c && x.name) taken.push(x.name); });
      const j = await G.api.post('/name', { image: b64.replace(/^data:[^,]+,/, ''), media: 'image/jpeg', taken, view: v ? v.name : '' });
      if (j.name) c.name = j.name;
      if (j.description) c.description = j.description;
      if (j.seoTitle) { c.seoTitle = j.seoTitle; c.seoDescription = j.seoDescription || ''; }
      const add = (list, key) => (list || []).forEach((x) => {
        const hit = (S.vocab[key] || []).filter((y) => y.toLowerCase() === String(x).toLowerCase())[0];
        if (hit && c[key].indexOf(hit) < 0) c[key].push(hit);
      });
      add(j.styles, 'styles'); add(j.colors, 'colors');
      k.toast('Named "' + c.name + '"');
    } catch (e) { k.toast(e.message || 'Claude could not name it'); }
    paintHost(); if (D.A) D.A.render();
  }

  /* ------------------------------------------------------------- cases */
  function thumbOf(art) {
    try {
      /* a DOM canvas: the engine's OffscreenCanvas has no toDataURL */
      const w = 160, c = document.createElement('canvas');
      c.width = w; c.height = Math.max(1, Math.round(w * art.height / art.width));
      c.getContext('2d').drawImage(art, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return ''; }
  }
  function snapThumb() { const k = core(), c = D.cases[D.cur]; if (c && !k.empty()) c.thumb = thumbOf(k.print(320)); }
  function switchTo(j) {
    if (j === D.cur || !D.cases[j]) return;
    snapThumb();
    /* the case in front changes first, so panels rebuilt by the swap belong to the new case */
    const from = D.cur, st = D.cases[j].st;
    D.cur = j; D.cases[j].st = null;
    const old = core().swap(st);
    if (D.cases[from]) D.cases[from].st = old;
    paintHost(); paintPage();
  }
  function addCase() { D.cases.push(newCase()); if (D.cur < 0) D.cur = 0; else switchTo(D.cases.length - 1); paintHost(); paintPage(); }
  function closeCase(j) {
    if (D.cases.length < 2) return;
    if (j === D.cur) { switchTo(j > 0 ? j - 1 : 1); }
    D.cases.splice(j, 1);
    if (D.cur > j) D.cur--;
    paintHost(); paintPage();
  }
  /* saves queue up, so a second Cmd+S (or Publish all pressed mid-save) waits and reuses the id */
  let saveLock = Promise.resolve();
  function saveCurrent() {
    const want = D.cases[D.cur];
    const run = () => {
      /* the case asked for is saved, even if another one is in front by the time its turn comes */
      const j = D.cases.indexOf(want);
      if (j < 0) return '';
      if (j !== D.cur) switchTo(j);
      return saveCurrentNow();
    };
    const p = saveLock.then(run, run);
    saveLock = p.catch(() => {});
    return p;
  }
  async function saveCurrentNow() {
    const k = core(), c = D.cases[D.cur];
    if (!c) return '';
    if (k.empty()) throw new Error('Add a photo, a sticker or some text first');
    if (!c.name.trim()) throw new Error('Give it a name first, in Details');
    const m = Object.assign(MARK0(), k.doc().mark || {});
    const print = k.print(k.size.w, { noMark: true });
    const id = await UI.creator.importFlat({
      id: c.id, title: c.name, print, mark: m, colors: c.colors, styles: c.styles, groups: c.groups, status: c.status,
      description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription
    });
    if (!id) throw new Error('It could not be saved');
    c.id = id; c.savedAt = Date.now(); snapThumb();
    if (UI.designsReload) UI.designsReload();
    paintHost(); paintPage();
    return id;
  }
  async function saveAll() {
    await saveLock;
    const back = D.cur, ids = [], skipped = [];
    for (let j = 0; j < D.cases.length; j++) {
      switchTo(j);
      if (core().empty()) continue;
      try { ids.push(await saveCurrent()); } catch (e) { skipped.push((D.cases[j].name || 'Case ' + (j + 1)) + ': ' + e.message); }
    }
    switchTo(back);
    if (skipped.length) toast('Not saved — ' + skipped.join(' · '), 'bad');
    return ids;
  }
  async function publishAll() {
    if (D.busy) return;
    D.busy = true; paintHost();
    try {
      const ids = await saveAll();
      if (!ids.length) return;
      core().close(true);
      UI.go('activity');
      await UI.designsPublish(ids);
    } finally { D.busy = false; paintHost(); }
  }

  /* ------------------------------------------------------------- the bar inside the editor */
  function paintHost() {
    const ui = D.ui; if (!ui || !ui.host) return;
    const bar = h('div', { class: 'dz-bar' },
      h('div', { class: 'dz-cases gcr-strip' },
        D.cases.map((c, j) => h('button', { type: 'button', class: 'dz-case' + (j === D.cur ? ' is-on' : ''), title: c.name || 'Case ' + (j + 1), onclick: () => switchTo(j) },
          c.thumb ? h('img', { src: c.thumb, alt: '' }) : h('i'),
          h('span', null, c.name || 'Case ' + (j + 1)),
          c.savedAt ? h('b', { class: 'dz-ok', title: 'Saved' }) : null,
          D.cases.length > 1 ? h('em', { class: 'dz-x', title: 'Close this case', onclick: (e) => { e.stopPropagation(); closeCase(j); } }, '×') : null)),
        h('button', { type: 'button', class: 'dz-case dz-add', title: 'New case', onclick: addCase }, '+')),
      h('div', { class: 'dz-tools' },
        viewSelect(),
        h('button', { type: 'button', class: 'dz-pub', disabled: D.busy, onclick: publishAll }, D.busy ? 'Saving…' : 'Publish ' + (D.cases.length > 1 ? 'all ' + D.cases.length : 'this'))));
    ui.host.replaceChildren(bar); ui.host.hidden = false;
  }
  /* what a person calls a view: the phone for a model view, the case type and number for a gallery view */
  function fadeTabs(t) {
    if (!t || t.__fade) return; t.__fade = 1;
    const set = () => { t.toggleAttribute('data-l', t.scrollLeft > 2); t.toggleAttribute('data-r', t.scrollLeft + t.clientWidth < t.scrollWidth - 2); };
    t.addEventListener('scroll', set, { passive: true });
    new ResizeObserver(set).observe(t); new MutationObserver(set).observe(t, { childList: true });
    /* a wheel turn scrolls the row sideways on a mouse */
    t.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && t.scrollWidth > t.clientWidth) { t.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    set();
  }
  function viewLabel(v) {
    const key = String(v.group || '').toLowerCase();
    const duo = key.match(/^duo-(\d)$/);
    if (duo) return 'iPhone Duo · View ' + duo[1];
    const g = (G.MODEL_GROUPS || []).filter((x) => x.key === key)[0];
    if (g) return g.label.replace(/\s*\(and Max\)/i, '');
    const n = String(v.name || '').toLowerCase(), num = (n.match(/\d+/) || [''])[0];
    const type = /magsafe/.test(n) ? 'Tough MagSafe' : /glass/.test(n) ? 'Glass' : /slim|snap/.test(n) ? 'Snap' : /clear/.test(n) ? 'Clear' : /armou?red|tough/.test(n) ? 'Tough' : '';
    return type ? type + (num ? ' · View ' + num : '') : (v.name || key);
  }
  function viewSelect() {
    const s = h('select', { class: 'dz-view', 'aria-label': 'Mockup view', onchange: () => { D.viewId = s.value; core().rekey(); } },
      D.views.map((v) => h('option', { value: v.id, selected: v.id === D.viewId }, viewLabel(v))));
    return s;
  }

  /* ------------------------------------------------------------- the page */
  let pageEl = null;
  function paintProgress() { const p = pageEl && pageEl.querySelector('.dz-prog'); if (p) p.textContent = D.progress; }
  function paintPage() { if (S.tab === 'designer' && pageEl && pageEl.isConnected) UI.render(); }
  async function openEditor(tab) {
    const T = S.T; if (!T) return;
    try {
      if (!D.raw) D.raw = await G.markImage();
      if (!D.lib) { try { D.lib = (await G.api.get('/designer/lib')).url || LIB_FALLBACK; } catch (e) { D.lib = LIB_FALLBACK; } window.GRLCC.lib = D.lib; }
      await prepare(T);
    } catch (e) { return toast('The Designer could not start: ' + e.message, 'bad'); }
    if (!D.cases.length) { D.cases.push(newCase()); D.cur = 0; }
    core().open({ tab: tab || 'photos' });
    paintHost();
  }
  UI.views.designer = function () {
    const T = S.T;
    if (T && D.tplId !== T.rec.id && !D.prep) prepare(T).then(paintPage, () => {});
    const cards = D.cases.map((c, j) => h('button', { type: 'button', class: 'card dz-card' + (j === D.cur ? ' on' : ''), onclick: () => { switchTo(j); openEditor(); } },
      h('div', { class: 'dz-pic' }, c.thumb ? h('img', { src: c.thumb, alt: '' }) : h('span', null, 'Empty')),
      h('b', null, c.name || 'Case ' + (j + 1)),
      h('small', null, c.savedAt ? 'Saved to Designs' : 'Not saved yet')));
    pageEl = page('Designer', T ? null : 'Load a mockup on the Mockups tab first.',
      T ? [
        h('button', { class: 'btn', onclick: () => { addCase(); openEditor(); } }, icon('create'), 'New case'),
        h('button', { class: 'btn pri', disabled: !!D.progress, onclick: () => openEditor() }, 'Open the Designer')
      ] : null,
      T ? h('div', { class: 'stack' },
        h('span', { class: 'sub dz-prog' }, D.progress),
        D.cases.length ? h('div', { class: 'dz-grid' }, cards) : h('div', { class: 'card dz-empty' },
          h('h3', null, 'Design a case the way a shopper does'),
          h('p', { class: 'sub' }, 'Photos, text, stickers, backgrounds, case colour and final touches, on the real mockup. Open several cases and publish them together.'),
          h('button', { class: 'btn pri', onclick: () => openEditor() }, 'Start a case'))) : null);
    return pageEl;
  };
  /* Cmd+S saves the case in front */
  UI.designer = { save: saveCurrent, saveAll, cases: () => D.cases.map((c) => ({ id: c.id || '', name: c.name, saved: !!c.savedAt })) };
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || (e.key !== 's' && e.key !== 'S')) return;
    const k = core(); if (!k || !k.isOpen()) return;
    e.preventDefault(); e.stopPropagation();
    if (D.busy) return;
    k.toast('Saving…');
    saveCurrent().then(() => k.toast('Saved to Designs'), (er) => k.toast(er.message));
  }, true);

  /* dark skin for the editor: the same layout as the shop, on the pipeline's ground */
  const css = document.createElement('style');
  css.textContent = [
    '.gcr.gcr--dark{--ink:#f2f0f3;--ink2:#f3c6d5;--mut:#9a96a1;--fill:#232127;color:var(--ink);font-family:"SF Pro Display",Inter,-apple-system,system-ui,sans-serif}',
    '.gcr--dark.is-in{background:rgba(8,7,9,.6)}',
    '.gcr--dark .gcr-sheet,.gcr--dark .gcr-drawer,.gcr--dark .gcr-lsheet,.gcr--dark .gcr-veil{background:#161518}',
    '.gcr--dark .gcr-grab i{background:#3a3840}',
    '.gcr--dark .gcr-tab.is-on,.gcr--dark .gcr-chip.is-on,.gcr--dark .gcr-font.is-on,.gcr--dark .gcr-dot--all.is-on{color:#1d1519}',
    '.gcr--dark .gcr-font.is-on em{color:rgba(29,21,25,.6)}',
    '.gcr.gcr--dark .gcr-btn{color:#1d1519!important;-webkit-text-fill-color:#1d1519}',
    '.gcr--dark .gcr-dot.is-on{box-shadow:0 0 0 2px #161518,0 0 0 3.5px var(--ink2)}',
    '.gcr--dark .gcr-dial input[type=range]{--trk:linear-gradient(90deg,#3a3840,#3a3840)}',
    '.gcr--dark .gcr-dial input[type=range]::-webkit-slider-thumb{background:#f2f0f3;border-color:transparent}',
    '.gcr--dark .gcr-lyr.is-drag{background:#232127;box-shadow:0 8px 24px rgba(0,0,0,.5)}',
    '.gcr--dark .gcr-lth,.gcr--dark .gcr-mi,.gcr--dark .gcr-tile--add span{background-color:#2c2a30}',
    '.gcr--dark .gcr-busy{background:rgba(22,21,24,.97)}',
    '.gcr--dark .gcr-rail{background:rgba(40,38,44,.82)}',
    '.gcr--dark .gcr-rb:hover,.gcr--dark .gcr-rb:active{background:rgba(255,255,255,.08)}',
    '.gcr--dark .gcr-in,.gcr--dark .gcr-ta{background:#232127;color:var(--ink);border-color:transparent}',
    '.gcr--dark .gcr-model{display:none}',
    '.gcr--dark .gcr-sheet{max-width:1280px}',
    '.gcr--dark .gcr-desc{font:400 14px/1.5 inherit;color:var(--mut);margin:0}',
    '.gcr--dark .gcr-wrap{flex-wrap:wrap;overflow:visible}',
    '.gcr-host:empty{display:none}',
    '@media (min-width:900px){.gcr--dark .gcr-sheet{grid-template-rows:auto auto auto minmax(0,1fr) auto}.gcr--dark .gcr-host{grid-column:1/-1;grid-row:2}.gcr--dark .gcr-stage{grid-row:3/6}.gcr--dark .gcr-tabs{grid-row:3}.gcr--dark .gcr-panel{grid-row:4}.gcr--dark .gcr-foot{grid-row:5}}',
    '.gcr--dark .dz-cases{flex-wrap:nowrap;overflow-x:auto}',
    '.dz-bar{display:flex;align-items:center;gap:12px;margin-bottom:var(--g);min-width:0}',
    '.dz-cases{flex:1;min-width:0;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}',
    '.dz-cases::-webkit-scrollbar{display:none}',
    '.gcr .dz-case{flex:none;position:relative;display:flex;align-items:center;gap:8px;height:44px;padding:0 14px 0 6px;border-radius:99px;background:var(--fill);color:var(--ink);font:600 13px/1 inherit;max-width:200px}',
    '.gcr .dz-case.is-on{box-shadow:inset 0 0 0 1.5px var(--ink2)}',
    '.dz-case img,.dz-case i{width:32px;height:32px;border-radius:50%;object-fit:cover;background:#2c2a30;flex:none}',
    '.dz-case span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dz-ok{width:6px;height:6px;border-radius:50%;background:#8fd6a2;flex:none}',
    '.dz-x{font-style:normal;color:var(--mut);padding:0 0 0 4px;font-size:16px}',
    '.gcr .dz-add{width:44px;padding:0;justify-content:center;font-size:20px;font-weight:400}',
    '.dz-tools{flex:none;display:flex;gap:8px;align-items:center}',
    '.dz-view{height:44px;border-radius:99px;border:0;background:var(--fill);color:var(--ink);padding:0 16px;font:600 13px/1 inherit;max-width:240px}',
    '.gcr--dark .gcr-tabs.gcr-strip{flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;gap:8px;height:auto;margin:0 0 16px;padding:0;align-self:start;--fl:0px;--fr:0px;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 var(--fl),#000 calc(100% - var(--fr)),transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 var(--fl),#000 calc(100% - var(--fr)),transparent 100%)}',
    '.gcr--dark .gcr-tabs.gcr-strip::-webkit-scrollbar{display:none}',
    '.gcr--dark .gcr-tabs[data-l]{--fl:36px}.gcr--dark .gcr-tabs[data-r]{--fr:36px}',
    '.gcr--dark .gcr-tabs .gcr-tab{flex:none}',
    '@media (min-width:900px){.gcr--dark .gcr-tabs+.gcr-panel,.gcr--dark .gcr-panel{margin-top:0}}',
    '.gcr .dz-pub{height:44px;padding:0 20px;border-radius:99px;background:var(--ink2);color:#1d1519;font:600 14px/1 inherit}',
    '.gcr .dz-pub[disabled]{opacity:.5}',
    '@media (max-width:760px){.dz-bar{flex-wrap:wrap}.dz-tools{width:100%}.dz-view{flex:1;max-width:none}}',
    /* the page itself */
    '.dz-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:18px}',
    '.dz-card{display:flex;flex-direction:column;gap:10px;text-align:left;cursor:pointer;padding:14px}',
    '.dz-card.on{box-shadow:inset 0 0 0 1.5px #f3c6d5}',
    '.dz-pic{aspect-ratio:2000/3478;max-height:260px;border-radius:20px;background:#232127;display:grid;place-items:center;overflow:hidden;color:#9a96a1}',
    '.dz-pic img{width:100%;height:100%;object-fit:cover}',
    '.dz-empty{max-width:560px;display:flex;flex-direction:column;gap:14px;align-items:flex-start}'
  ].join('\n');
  document.head.appendChild(css);
})();
