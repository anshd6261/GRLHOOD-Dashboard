/* GRLHOOD Pipeline — Case Creator: artwork → design → views → finish → details → publish */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine, UI = G.ui, S = UI.S;
  const { h, icon, toast, paint, field, seg, page } = UI;
  const STEPS = ['Artwork', 'Design', 'Views', 'Finish', 'Details', 'Publish'];
  const MARGIN = 0.14;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const defPlace = () => ({ fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, flipX: false });
  const defAdj = () => Object.assign({}, E.ADJ);
  let uid = 0;
  const MARK_ID = 'grlmark';
  const isMark = (L) => !!(L && L.id === MARK_ID);

  const fresh = () => ({
    step: 0, title: '',
    layers: [], place: {}, slotBg: {}, designAdj: defAdj(), finalAdj: defAdj(),
    sel: '', slot: '', link: true, bg: '#ffffff', device: '', viewIds: null, pv: '',
    colors: [], styles: [], groups: [], tags: [], colorHexes: {}, palette: [],
    descriptionHtml: '', descTouched: false, seoTitle: '', seoDescription: '', seoTouched: false, handle: '', handleTouched: false, status: 'DRAFT',
    savedId: '', rev: 1, plan: {}, running: false, result: null, error: '', resume: null, partial: ''
  });
  let C = fresh();
  let gen = 0;
  /* Several images dropped at once are several cases, not several layers on
     one case. `batch` is that working set; the strip switches between them. */
  let batch = [];
  const noteBatch = (id, title) => {
    if (!id) return;
    const at = batch.filter((b) => b.id === id)[0];
    if (at) { at.title = title || at.title; return; }
    batch.push({ id, title: title || 'Untitled' });
  };

  const liveLayers = () => C.layers.filter((l) => l.on !== false);
  /* every print slot gets the mark's own spot; a slot never opened (the Glass case's) would
     otherwise draw the mark stretched over the whole case */
  const ensureMarkPlaces = () => {
    if (!S.T || !C.layers.some(isMark)) return;
    G.renderSlotKeys(S.T.rig).forEach((k) => { const pk = G.placeKey(S.T.rig, k); if (!C.place[pk] || !C.place[pk][MARK_ID]) placeOf(pk, MARK_ID); });
  };
  const draft = () => (ensureMarkPlaces(), {
    title: C.title.trim(), layers: C.layers, place: C.place, slotBg: C.slotBg,
    designAdj: C.designAdj, finalAdj: C.finalAdj, bg: C.bg, device: C.device,
    colors: C.colors, styles: C.styles, groups: C.groups, tags: C.tags, colorHexes: pickedHexes(),
    descriptionHtml: C.descriptionHtml, seoTitle: C.seoTitle, seoDescription: C.seoDescription,
    handle: C.handle, status: C.status, rev: C.rev
  });
  const chosen = (T) => {
    const all = G.sortedViews(T.rig, true);
    if (!C.viewIds) C.viewIds = new Set(all.map((v) => v.id));
    return all.filter((v) => C.viewIds.has(v.id));
  };
  const ready = () => !!(S.T && liveLayers().length && C.title.trim());
  const pickedHexes = () => { const o = {}; C.colors.forEach((c) => { if (C.colorHexes[c]) o[c] = C.colorHexes[c]; }); return o; };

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

  // ------------------------------------------------------- undo / redo
  /* a step is the editable state as JSON; the images themselves stay in `pool`,
     so a layer that was removed comes back with its bitmap intact. */
  const pool = new Map();
  const hist = { past: [], future: [], last: '', timer: 0, on: false };
  const HIST_MAX = 60;
  function snapshot() {
    return JSON.stringify({
      title: C.title, slot: C.slot, sel: C.sel, link: C.link, device: C.device,
      place: C.place, slotBg: C.slotBg, designAdj: C.designAdj, finalAdj: C.finalAdj,
      layers: C.layers.map((l) => ({ id: l.id, name: l.name, on: l.on !== false, opacity: l.opacity, blend: l.blend, adj: l.adj, color: l.color })),
      colors: C.colors, styles: C.styles, groups: C.groups, tags: C.tags, colorHexes: C.colorHexes,
      descriptionHtml: C.descriptionHtml, descTouched: C.descTouched,
      seoTitle: C.seoTitle, seoDescription: C.seoDescription, seoTouched: C.seoTouched,
      handle: C.handle, handleTouched: C.handleTouched, status: C.status, viewIds: C.viewIds ? [...C.viewIds] : null
    });
  }
  function restore(json) {
    const d = JSON.parse(json);
    C.title = d.title; C.slot = d.slot; C.sel = d.sel; C.link = d.link; C.device = d.device;
    C.place = d.place; C.slotBg = d.slotBg; C.designAdj = d.designAdj; C.finalAdj = d.finalAdj;
    C.colors = d.colors; C.styles = d.styles; C.groups = d.groups; C.tags = d.tags; C.colorHexes = d.colorHexes;
    C.descriptionHtml = d.descriptionHtml; C.descTouched = d.descTouched;
    C.seoTitle = d.seoTitle; C.seoDescription = d.seoDescription; C.seoTouched = d.seoTouched;
    C.handle = d.handle; C.handleTouched = d.handleTouched; C.status = d.status;
    C.viewIds = d.viewIds ? new Set(d.viewIds) : null;
    C.layers = d.layers.map((l) => {
      const img = pool.get(l.id);
      return img ? { id: l.id, img, name: l.name, on: l.on, opacity: l.opacity, blend: l.blend, adj: l.adj, color: l.color } : null;
    }).filter(Boolean);
    C.rev++; C.result = null; C.plan = {};
  }
  function mark() {
    if (!hist.on) { hist.last = snapshot(); hist.on = true; return; }
    clearTimeout(hist.timer);
    hist.timer = setTimeout(() => {
      const now = snapshot();
      if (now === hist.last) return;
      hist.past.push(hist.last);
      if (hist.past.length > HIST_MAX) hist.past.shift();
      hist.future.length = 0;
      hist.last = now;
    }, 280);
  }
  function undo() {
    clearTimeout(hist.timer);
    const now = snapshot();
    if (now !== hist.last) { hist.past.push(hist.last); hist.last = now; }
    if (!hist.past.length) return false;
    hist.future.push(hist.last);
    hist.last = hist.past.pop();
    restore(hist.last); UI.render();
    return true;
  }
  function redo() {
    clearTimeout(hist.timer);
    if (!hist.future.length) return false;
    hist.past.push(hist.last);
    hist.last = hist.future.pop();
    restore(hist.last); UI.render();
    return true;
  }
  ['input', 'change', 'click'].forEach((ev) => window.addEventListener(ev, () => { if (S.tab === 'create' && !C.running) mark(); }, true));
  window.addEventListener('keydown', (e) => {
    if (S.tab !== 'create' || C.running) return;
    const k = (e.key || '').toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 's') { e.preventDefault(); saveDesign().then((id) => { if (id && UI.designsReload) UI.designsReload(); }); return; }
    if (!(e.metaKey || e.ctrlKey) || (k !== 'z' && k !== 'y')) return;
    const t = e.target;
    if (t && /^(input|textarea|select)$/i.test(t.tagName) && t.type !== 'range' && t.type !== 'checkbox') return;
    e.preventDefault();
    const did = (k === 'y' || e.shiftKey) ? redo() : undo();
    toast(did ? ((k === 'y' || e.shiftKey) ? 'Redone' : 'Undone') : 'Nothing to ' + ((k === 'y' || e.shiftKey) ? 'redo' : 'undo'));
  });

  // --------------------------------------------------- saved designs
  /* A design is the editable state as JSON plus one PNG per layer, so it
     reopens exactly as it was left, on this device, without publishing. */
  async function pngOf(img, w, hgt) {
    const W = w || img.width, H = hgt || img.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').drawImage(img, 0, 0, W, H);
    return new Promise((res) => c.toBlob(res, 'image/png'));
  }
  async function thumbOf() {
    const T = S.T; if (!T) return null;
    /* every preview is the iPhone 17 Pro mockup, whether or not that view is being published */
    const v = G.previewOrder(G.sortedViews(T.rig, true))[0] || G.previewOrder(chosen(T))[0];
    if (!v) return null;
    try {
      const out = await G.renderViews(T, draft(), [v]);
      return out[0] ? out[0].blob : null;
    } catch (e) { return pngOf(C.layers[0].img, 400, Math.round(400 * C.layers[0].img.height / C.layers[0].img.width)); }
  }
  /* Claude looks at the rendered case and names it, writes the copy and the
     SEO. Anything the user has already typed is left alone. */
  let naming = false;
  async function nameWithClaude(btn) {
    if (naming) return;
    const T = S.T;
    if (!T || !liveLayers().length) return toast('Add an image first', 'bad');
    naming = true;
    const was = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Looking at it…'; }
    try {
      const blob = await thumbOf();
      if (!blob) throw new Error('Could not render the case');
      const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); });
      let taken = [];
      try { taken = (await G.designs.list()).map((r) => r.title).filter(Boolean); } catch (e) { /* names are a nicety */ }
      const j = await G.api.post('/name', { image: b64.replace(/^data:[^,]+,/, ''), media: blob.type || 'image/webp', taken });
      if (j.name) C.title = j.name;
      if (j.description) { C.descriptionHtml = '<p>' + j.description.replace(/\n+/g, '</p><p>') + '</p>' + buildDescription(S.T); C.descTouched = true; }
      if (j.seoTitle) { C.seoTitle = j.seoTitle; C.seoTouched = true; }
      if (j.seoDescription) C.seoDescription = j.seoDescription;
      const add = (list, vocab, into) => (list || []).forEach((x) => {
        const hit = (S.vocab[vocab] || []).filter((v) => v.toLowerCase() === String(x).toLowerCase())[0];
        const val = hit || String(x).trim();
        if (!val) return;
        if (!hit) fresh[vocab].push(val);
        if (into.indexOf(val) < 0) into.push(val);
      });
      const fresh = { styles: [], colors: [] };
      add(j.styles, 'styles', C.styles);
      add(j.colors, 'colors', C.colors);
      for (const k of ['styles', 'colors']) if (fresh[k].length) await saveVocab(k, S.vocab[k].concat(fresh[k]));
      C.handle = autoHandle(); C.handleTouched = false;
      toast('Named "' + (j.name || C.title) + '"', 'ok');
      UI.render();
    } catch (e) {
      toast(e.message, 'bad');
      if (btn) { btn.disabled = false; btn.textContent = was; }
    }
    naming = false;
  }
  UI.creatorName = nameWithClaude;

  async function saveDesign(quiet) {
    if (!liveLayers().length) { toast('Add an image first', 'bad'); return ''; }
    if (!C.title.trim()) { toast('Give the product a name', 'bad'); return ''; }
    /* a design saved before the Details step still carries its SEO, so a
       bulk run never publishes a product with an empty page title */
    if (!C.handleTouched) C.handle = autoHandle();
    if (!C.seoTouched) { C.seoTitle = autoSeoTitle(); C.seoDescription = autoSeoDesc(); }
    if (!C.descTouched) C.descriptionHtml = buildDescription(S.T);
    const id = C.savedId || ('d' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    for (const L of C.layers) if (isMark(L) || !(await G.designs.art.has(id, L.id))) await G.designs.art.put(id, L.id, await pngOf(L.img));
    let thumb = null; try { thumb = await thumbOf(); } catch (e) { /* a thumbnail is a nicety */ }
    const prev = await G.designs.get(id);
    await G.designs.put({
      id, title: C.title.trim(), state: snapshot(),
      thumb: thumb || (prev && prev.thumb) || null, thumbV: thumb ? 2 : 0,
      tplId: S.T ? S.T.rec.id : '', tplName: S.T ? S.T.rec.name : '',
      views: C.viewIds ? C.viewIds.size : 0, status: C.status,
      colors: C.colors.slice(), styles: C.styles.slice(), groups: C.groups.slice(),
      publishedAt: (prev && prev.publishedAt) || 0, sku: (prev && prev.sku) || '', admin: (prev && prev.admin) || '',
      createdAt: (prev && prev.createdAt) || Date.now()
    });
    C.savedId = id;
    noteBatch(id, C.title.trim());
    if (!quiet) toast('Saved to Designs', 'ok');
    return id;
  }
  async function hydrate(rec) {
    const d = JSON.parse(rec.state);
    for (const l of d.layers) {
      const n = parseInt(String(l.id).replace(/\D/g, ''), 10);
      if (n > uid) uid = n;
      const blob = await G.designs.art.get(rec.id, l.id);
      if (blob) pool.set(l.id, await createImageBitmap(blob));
    }
  }
  async function openDesign(id) {
    const rec = await G.designs.get(id);
    if (!rec) { toast('That design is no longer on this device', 'bad'); return false; }
    if (rec.tplId && (!S.T || S.T.rec.id !== rec.tplId)) {
      try { await UI.useTemplate(rec.tplId, true); } catch (e) { toast('Its mockup, ' + (rec.tplName || 'unknown') + ', is not on this device', 'bad'); return false; }
    }
    await hydrate(rec);
    C = fresh(); restore(rec.state);
    C.savedId = id; C.step = 1; noteBatch(id, (rec.title || '').trim());
    C.palette = C.layers[0] ? paletteOf(C.layers[0].img) : [];
    hist.past.length = 0; hist.future.length = 0; hist.on = false;
    UI.go('create');
    return true;
  }
  /* Everything one saved design needs to publish on its own, with the
     editor left exactly as the user has it. */
  async function jobOf(rec) {
    const T = S.T;
    if (!T || T.rec.id !== rec.tplId) throw new Error('Load the mockup "' + (rec.tplName || rec.tplId) + '" first');
    const d = JSON.parse(rec.state);
    const layers = [];
    for (const l of d.layers) {
      const blob = await G.designs.art.get(rec.id, l.id);
      if (!blob) continue;
      layers.push({ id: l.id, img: await createImageBitmap(blob), name: l.name, on: l.on, opacity: l.opacity, blend: l.blend, adj: l.adj });
    }
    if (!layers.filter((l) => l.on !== false).length) throw new Error('No artwork saved with it');
    const all = G.sortedViews(T.rig, true);
    const want = d.viewIds ? new Set(d.viewIds) : null;
    const views = want ? all.filter((v) => want.has(v.id)) : all;
    const hexes = {}; (d.colors || []).forEach((c) => { if (d.colorHexes && d.colorHexes[c]) hexes[c] = d.colorHexes[c]; });
    return {
      T, views: views.length ? views : all,
      draft: {
        title: (d.title || rec.title || '').trim(), layers, place: d.place, slotBg: d.slotBg,
        designAdj: d.designAdj, finalAdj: d.finalAdj, bg: '#ffffff', device: d.device,
        colors: d.colors, styles: d.styles, groups: d.groups, tags: d.tags, colorHexes: hexes,
        descriptionHtml: d.descriptionHtml, seoTitle: d.seoTitle, seoDescription: d.seoDescription,
        handle: d.handle, status: d.status || 'DRAFT', rev: 1
      },
      status: d.status || 'DRAFT'
    };
  }
  /* A case finished in the Designer tab becomes a saved design like any other: its print is one
     layer and the GRL mark rides on top with the Designer's own settings, so it can still be
     opened and changed here. The editor's own work is put back untouched afterwards. */
  /* one at a time: importFlat borrows the editor state C, so two saves running
     together would write one design's layers under the other's record */
  let flatLock = Promise.resolve();
  function importFlat(o) {
    const run = () => importFlatNow(o);
    const p = flatLock.then(run, run);
    flatLock = p.catch(() => {});
    return p;
  }
  async function importFlatNow(o) {
    const T = S.T;
    if (!T) throw new Error('Load a mockup first');
    const keep = C, keepMark = pool.get(MARK_ID);
    try {
      C = fresh(); C.step = 1; C.savedId = o.id || '';
      C.title = String(o.title || '').trim();
      C.colors = (o.colors || []).slice(); C.styles = (o.styles || []).slice(); C.groups = (o.groups || []).slice();
      if (o.status) C.status = o.status;
      const bmp = await createImageBitmap(o.print);
      const L = { id: 'L' + (++uid), img: bmp, name: C.title || 'Design', on: true, opacity: 1, blend: 'normal', adj: defAdj() };
      pool.set(L.id, bmp); C.layers.push(L);
      const m = o.mark;
      if (m && m.on) {
        const img = G.tintMark(await G.markImage(), m.color);
        pool.set(MARK_ID, img);
        C.layers.push({ id: MARK_ID, img, name: 'GRL mark', on: true, opacity: m.opacity, blend: m.blend, adj: defAdj(), color: m.color });
        G.renderSlotKeys(T.rig).forEach((k) => {
          const pk = G.placeKey(T.rig, k), size = T.tpl.slotSize(k);
          if (!size) return;
          if (!C.place[pk]) C.place[pk] = {};
          C.place[pk][MARK_ID] = G.markPlace(size, img, m);
        });
      }
      if (o.description) { C.descriptionHtml = '<p>' + esc(o.description).replace(/\n+/g, '</p><p>') + '</p>' + buildDescription(T); C.descTouched = true; }
      if (o.seoTitle) { C.seoTitle = o.seoTitle; C.seoDescription = o.seoDescription || ''; C.seoTouched = true; }
      C.palette = paletteOf(bmp);
      return await saveDesign(true);
    } finally {
      C = keep;
      if (keepMark) pool.set(MARK_ID, keepMark);
    }
  }
  UI.creator = { save: saveDesign, open: openDesign, job: jobOf, importFlat, currentId: () => C.savedId, busy: () => C.running };

  // ------------------------------------------------------------- art
  async function putLayer(f) {
    let bmp;
    try { bmp = await createImageBitmap(f); } catch (e) { toast('"' + f.name + '" could not be opened', 'bad'); return false; }
    const L = { id: 'L' + (++uid), img: bmp, name: f.name.replace(/\.[^.]+$/, ''), on: true, opacity: 1, blend: 'normal', adj: defAdj() };
    pool.set(L.id, bmp);
    C.layers.push(L); C.sel = L.id;
    if (!C.title) C.title = L.name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    return true;
  }
  /* what a sibling design starts from: the case settings, not the artwork */
  const baseFrom = () => ({
    bg: C.bg, device: C.device, status: C.status,
    colors: C.colors.slice(), styles: C.styles.slice(), groups: C.groups.slice(),
    viewIds: C.viewIds ? new Set(C.viewIds) : null,
    designAdj: Object.assign({}, C.designAdj), finalAdj: Object.assign({}, C.finalAdj),
    slotBg: Object.assign({}, C.slotBg)
  });
  async function addArt(files) {
    const list = [...files.values()].filter((x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|avif|gif)$/i.test(x.name));
    if (!list.length) return toast('Use a PNG, JPG or WebP file', 'bad');
    if (list.length === 1 || !S.T) {
      let added = 0;
      for (const f of list) if (await putLayer(f)) added++;
      if (!added) return;
      await ensureMark();
      C.rev++; C.palette = paletteOf(C.layers[0].img); C.result = null; C.plan = {};
      mark(); UI.render();
      return;
    }
    const base = baseFrom();
    if (liveLayers().length && C.title.trim()) noteBatch(await saveDesign(true), C.title.trim());
    let first = '';
    for (const f of list) {
      C = fresh(); Object.assign(C, base); C.step = 1;
      hist.past.length = 0; hist.future.length = 0; hist.on = false;
      if (!(await putLayer(f))) continue;
      await ensureMark();
      C.rev++; C.palette = paletteOf(C.layers[0].img);
      const id = await saveDesign(true);
      if (!id) continue;
      noteBatch(id, C.title.trim());
      if (!first) first = id;
    }
    if (first) await openDesign(first);
    if (UI.designsReload) UI.designsReload();
    toast(list.length + ' cases ready — switch between them at the top', 'ok');
    UI.render();
  }
  async function switchTo(id) {
    if (C.running || id === C.savedId) return;
    const step = C.step;
    if (liveLayers().length && C.title.trim()) noteBatch(await saveDesign(true), C.title.trim());
    if (await openDesign(id)) { C.step = Math.min(step, 4); UI.render(); }
  }
  function startFresh() {
    C = fresh(); hist.past.length = 0; hist.future.length = 0; hist.on = false;
    UI.render();
  }
  function removeLayer(id) {
    C.layers = C.layers.filter((l) => l.id !== id);
    Object.keys(C.place).forEach((k) => { delete C.place[k][id]; });
    if (C.sel === id) C.sel = C.layers.length ? C.layers[C.layers.length - 1].id : '';
    C.rev++; C.result = null; mark(); UI.render();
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
    const art = C.layers[0] && C.layers[0].img;
    if (!size || !art) return null;
    const need = Math.max(size.w / art.width, size.h / art.height);
    return { size, need, ok: need <= 1.15 };
  }
  function placeOf(slot, id) {
    if (!C.place[slot]) C.place[slot] = {};
    if (!C.place[slot][id]) {
      const L = C.layers.filter((x) => x.id === id)[0];
      const size = S.T && S.T.tpl && S.T.tpl.slotSize(slot);
      C.place[slot][id] = (isMark(L) && size && L.img)
        ? G.markPlace(size, L.img, G.settings.get().mark)
        : defPlace();
    }
    return C.place[slot][id];
  }

  /* the GRL mark rides on top of every design and prints with it */
  async function ensureMark() {
    const m = G.settings.get().mark;
    const has = C.layers.filter(isMark)[0];
    if (!m.on) { if (has) C.layers = C.layers.filter((L) => !isMark(L)); return; }
    let img;
    try { img = G.tintMark(await G.markImage(), m.color); } catch (e) { return; }
    pool.set(MARK_ID, img);
    if (has) { has.img = img; has.color = m.color; }
    else C.layers.push({ id: MARK_ID, img, name: 'GRL mark', on: true, opacity: m.opacity, blend: m.blend, adj: defAdj(), color: m.color });
    /* always last, so nothing is ever drawn over it */
    const i = C.layers.findIndex(isMark);
    if (i >= 0 && i !== C.layers.length - 1) C.layers.push(C.layers.splice(i, 1)[0]);
  }
  async function addMark() {
    const m = G.settings.get().mark;
    if (C.layers.some(isMark)) return;
    let img;
    try { img = G.tintMark(await G.markImage(), m.color); } catch (e) { return; }
    pool.set(MARK_ID, img);
    C.layers.push({ id: MARK_ID, img, name: 'GRL mark', on: true, opacity: m.opacity, blend: m.blend, adj: defAdj(), color: m.color });
    C.rev++; C.result = null; UI.render();
  }
  function retintMark(hex) {
    const L = C.layers.filter(isMark)[0]; if (!L) return;
    G.markImage().then((raw) => { L.img = G.tintMark(raw, hex); L.color = hex; pool.set(MARK_ID, L.img); C.rev++; C.result = null; UI.render(); });
  }
  /* copies the active slot's placements to the other slots, scaled to their size */
  function linkSlots(T) {
    if (!C.link) return;
    const a = T.tpl.slotSize(C.slot);
    G.slotKeys(T.rig).forEach((k) => {
      if (k === C.slot || !a) return;
      const b = T.tpl.slotSize(k);
      if (!b) return;
      if (!C.place[k]) C.place[k] = {};
      C.layers.forEach((L) => {
        const p = placeOf(C.slot, L.id);
        C.place[k][L.id] = Object.assign({}, p, { dx: Math.round(p.dx * b.w / a.w), dy: Math.round(p.dy * b.h / a.h) });
      });
      C.slotBg[k] = C.slotBg[C.slot] || '';
    });
  }
  /* how long each kind of redraw takes, for the speed check (window.GRLPerf) */
  function perf(kind, t0) {
    const P = window.GRLPerf || (window.GRLPerf = {});
    (P[kind] || (P[kind] = [])).push(Math.round(performance.now() - t0));
    if (P[kind].length > 200) P[kind].shift();
  }
  function previewSlots(T, k) {
    const out = {}, d = draft();
    G.renderSlotKeys(T.rig).forEach((key) => {
      const size = T.tpl.slotSize(key);
      if (!size) return;
      const pk = G.placeKey(T.rig, key);
      const c = E.makeDesignCanvas(size, G.slotItems(d, pk), k || Math.min(1, 900 / size.w), { bg: C.slotBg[pk] || '', adj: C.designAdj });
      c._v = C.rev;
      out[key] = c;
    });
    return out;
  }

  // ------------------------------------------------------ adjust panel
  const ADJ_GROUPS = [
    ['Light', [['exposure', 'Exposure'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['whites', 'Whites'], ['blacks', 'Blacks'], ['fade', 'Fade']]],
    ['Colour', [['saturation', 'Saturation'], ['vibrance', 'Vibrance'], ['temp', 'Warmth'], ['tint', 'Tint'], ['hue', 'Hue shift'], ['bw', 'Black & white']]],
    ['Detail', [['clarity', 'Clarity'], ['sharpen', 'Sharpen'], ['blur', 'Blur'], ['grain', 'Grain'], ['invert', 'Invert']]]
  ];
  const ONE_SIDED = { bw: 1, invert: 1, sharpen: 1, blur: 1, grain: 1, clarity: 0 };
  const LOOKS = [
    ['None', {}],
    ['Punch', { contrast: 0.22, vibrance: 0.3, clarity: 0.18 }],
    ['Soft', { contrast: -0.1, fade: 0.3, saturation: -0.08 }],
    ['Warm', { temp: 0.28, vibrance: 0.14, shadows: 0.12 }],
    ['Cool', { temp: -0.26, tint: 0.08, contrast: 0.08 }],
    ['Matte', { fade: 0.42, blacks: 0.2, saturation: -0.12 }],
    ['Mono', { bw: 1, contrast: 0.18, clarity: 0.2 }],
    ['Film', { fade: 0.2, grain: 0.3, temp: 0.12, contrast: 0.1 }]
  ];
  let adjTab = 'Light';
  /* one adjustment editor, shared by the design and the finish step */
  function adjustPanel(get, onChange, opts) {
    opts = opts || {};
    const rows = h('div', { class: 'sliders' });
    const draw = () => {
      const a = get();
      rows.replaceChildren();
      (ADJ_GROUPS.filter((g) => g[0] === adjTab)[0] || ADJ_GROUPS[0])[1].forEach(([key, label]) => {
        const one = ONE_SIDED[key] === 1;
        const out = h('output');
        const show = () => { const v = +a[key] || 0; out.textContent = v ? (v > 0 && !one ? '+' : '') + Math.round(v * 100) : '0'; out.className = v ? 'on' : ''; };
        const r = h('input', {
          type: 'range', min: String(one ? 0 : -100), max: '100', step: '1', value: String(Math.round((+a[key] || 0) * 100)),
          oninput: (e) => { a[key] = +e.target.value / 100; show(); onChange(); },
          ondblclick: (e) => { a[key] = 0; e.target.value = 0; show(); onChange(); }
        });
        show();
        rows.appendChild(h('div', { class: 'slider' }, h('label', null, label), r, out));
      });
    };
    draw();
    const tabs = seg(ADJ_GROUPS.map((g) => g[0]), adjTab, (t) => { adjTab = t; draw(); });
    const looks = h('div', { class: 'chips grid4' }, LOOKS.map(([name, preset]) => h('button', {
      class: 'chip', type: 'button',
      onclick: () => { const a = get(); Object.keys(E.ADJ).forEach((k) => { a[k] = 0; }); Object.keys(preset).forEach((k) => { a[k] = preset[k]; }); draw(); onChange(); }
    }, name)));
    return h('div', { class: 'stack m' },
      h('div', { class: 'row between' }, tabs,
        h('button', { class: 'btn sm ghost', onclick: () => { const a = get(); Object.keys(E.ADJ).forEach((k) => { a[k] = 0; }); draw(); onChange(); } }, 'Reset all')),
      rows,
      opts.noLooks ? null : h('div', { class: 'stack xs' }, h('span', { class: 'lab' }, 'Looks'), looks));
  }

  // ---------------------------------------------------------- step 0
  function artStep(T) {
    const sh = sharpness(T);
    const list = h('div', { class: 'artgrid' }, C.layers.map((L) => {
      const cv = h('canvas');
      const k = Math.min(1, 460 / L.img.width);
      cv.width = Math.round(L.img.width * k); cv.height = Math.round(L.img.height * k);
      cv.getContext('2d').drawImage(L.img, 0, 0, cv.width, cv.height);
      return h('figure', { class: 'artcard' },
        h('div', { class: 'pic checker' }, cv),
        h('figcaption', null,
          h('b', null, L.name),
          h('span', { class: 'mono dim' }, L.img.width + ' × ' + L.img.height),
          h('button', { class: 'xbtn', title: 'Remove', onclick: () => removeLayer(L.id) }, '×')));
    }));
    const left = h('div', { class: 'stack' },
      C.layers.length ? list : null,
      UI.dropZone(C.layers.length ? 'Add another image' : 'Drop the artwork', h('span', null, 'PNG, JPG or WebP · drop, click, or paste with ⌘V'), addArt, { accept: 'image/*', multiple: true, paste: true }));
    const right = h('aside', { class: 'rail' },
      h('div', { class: 'stack m' },
        field('Product name', h('div', { class: 'stack xs' },
          h('input', { class: 'in', value: C.title, placeholder: 'LE BAISER', oninput: (e) => { C.title = e.target.value; if (nextBtn) nextBtn.disabled = !ready(); } }),
          h('button', {
            class: 'btn sm ghost wide', disabled: !liveLayers().length || !!(S.online && S.status && S.status.ai === false),
            title: S.online && S.status && S.status.ai === false ? 'Add ANTHROPIC_API_KEY on the server to turn this on' : '',
            onclick: (e) => nameWithClaude(e.currentTarget)
          }, S.online && S.status && S.status.ai === false ? 'Claude naming is off' : 'Name it with Claude'))),
        S.templates.length > 1
          ? field('Mockup', UI.select(S.templates.map((t) => [t.id, t.name]), T.rec.id, async (id) => { await UI.useTemplate(id, true); C.place = {}; C.viewIds = null; C.slot = ''; UI.render(); }, 'in'))
          : h('div', { class: 'kv' },
            h('div', { class: 'ln' }, h('span', null, 'Mockup'), h('b', null, T.rec.name)),
            h('div', { class: 'ln' }, h('span', null, 'Views'), h('b', null, G.sortedViews(T.rig, true).length + ' on'))),
        sh ? h('div', { class: 'kv' },
          h('div', { class: 'ln' }, h('span', null, 'Print area'), h('b', null, sh.size.w + ' × ' + sh.size.h)),
          h('div', { class: 'ln' }, h('span', null, 'Sharpness'), h('span', { class: 'badge ' + (sh.ok ? 'ok' : 'warn') }, sh.ok ? 'Sharp at print size' : 'Enlarged ' + sh.need.toFixed(1) + '×'))) : null,
        (() => { nextBtn = h('button', { class: 'btn pri wide', disabled: !ready(), onclick: () => go(1) }, 'Design the case'); return nextBtn; })()));
    return h('div', { class: 'split' }, left, right);
  }
  let nextBtn = null;

  // ---------------------------------------------------------- step 1
  function designStep(T) {
    const keys = G.slotKeys(T.rig);
    if (!keys.length) return h('div', { class: 'note' }, 'No design slot. Mark one in Mockups › Slots & colours.');
    if (keys.indexOf(C.slot) < 0) C.slot = G.slotKeys(T.rig, 'primary')[0] || keys[0];
    if (!C.layers.some((l) => l.id === C.sel)) C.sel = C.layers.length ? C.layers[C.layers.length - 1].id : '';
    const views = G.previewOrder(chosenOrAll(T));
    if (!views.some((v) => v.id === C.pv)) C.pv = proView(views);
    const sel = () => C.layers.filter((l) => l.id === C.sel)[0];
    const P = () => placeOf(C.slot, C.sel);
    let size = T.tpl.slotSize(C.slot);
    const cv = h('canvas'), pv = h('canvas', { width: 8, height: 10 });
    const stage = h('div', { class: 'stage checker', tabindex: '0' }, cv);
    const hint = h('span', { class: 'hint' }, 'Drag to move · corners resize · the stem above rotates · scroll to zoom · arrows nudge');
    let raf = 0, pvTimer = 0, pvFull = 0;
    const HGRAB = 15, HROT = 30;
    /* the selected layer's box, in the units k and m are given in */
    const boxIn = (k, m) => {
      const L = sel();
      if (!L || !L.img) return null;
      const p = P();
      const base = p.fit === 'contain'
        ? Math.min(size.w / L.img.width, size.h / L.img.height)
        : Math.max(size.w / L.img.width, size.h / L.img.height);
      const s2 = base * (p.scale || 1) * k;
      return { cx: (size.w / 2 + p.dx) * k + m, cy: (size.h / 2 + p.dy) * k + m,
               hw: L.img.width * s2 / 2, hh: L.img.height * s2 / 2, rot: (p.rot || 0) * Math.PI / 180, k };
    };
    const corner = (b, sx, sy) => {
      const x = sx * b.hw, y = sy * b.hh, c = Math.cos(b.rot), s2 = Math.sin(b.rot);
      return [b.cx + x * c - y * s2, b.cy + x * s2 + y * c];
    };
    const rotPoint = (b, stem) => [b.cx + (b.hh + stem) * Math.sin(b.rot), b.cy - (b.hh + stem) * Math.cos(b.rot)];
    const drawStage = () => {
      const cssW = stage.clientWidth || 520, dpr = Math.min(2, window.devicePixelRatio || 1);
      const k = cssW * dpr / (size.w * (1 + 2 * MARGIN)), m = MARGIN * size.w * k, sw = size.w * k, sh = size.h * k;
      cv.width = Math.round(sw + 2 * m); cv.height = Math.round(sh + 2 * m);
      const x = cv.getContext('2d'), d = draft();
      const items = G.slotItems(d, C.slot);
      x.save(); x.globalAlpha = 0.2; x.translate(m, m);
      items.forEach((it) => { if (!it.img) return; const p = Object.assign({ fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, flipX: false }, it.place); const base = p.fit === 'contain' ? Math.min(size.w / it.img.width, size.h / it.img.height) : Math.max(size.w / it.img.width, size.h / it.img.height); const s2 = base * (p.scale || 1) * k; x.save(); x.translate((size.w / 2 + p.dx) * k, (size.h / 2 + p.dy) * k); if (p.rot) x.rotate(p.rot * Math.PI / 180); x.scale(p.flipX ? -s2 : s2, s2); x.drawImage(it.img, -it.img.width / 2, -it.img.height / 2); x.restore(); });
      x.restore();
      x.clearRect(m, m, sw, sh);
      x.drawImage(E.makeDesignCanvas(size, items, k, { bg: C.slotBg[C.slot] || '', adj: C.designAdj }), m, m, sw, sh);
      x.lineWidth = Math.max(1, dpr); x.strokeStyle = 'rgba(255,255,255,.75)'; x.strokeRect(m, m, sw, sh);
      const p = P();
      x.setLineDash([6 * dpr, 6 * dpr]); x.strokeStyle = 'rgba(255,255,255,.35)'; x.beginPath();
      if (!p.dx) { x.moveTo(m + sw / 2, 0); x.lineTo(m + sw / 2, cv.height); }
      if (!p.dy) { x.moveTo(0, m + sh / 2); x.lineTo(cv.width, m + sh / 2); }
      x.stroke(); x.setLineDash([]);
      /* handles: drag a corner to resize, the stem above to rotate */
      const b = boxIn(k, m);
      if (b) {
        x.save(); x.translate(b.cx, b.cy); x.rotate(b.rot);
        x.lineWidth = Math.max(1, dpr); x.strokeStyle = 'rgba(243,198,213,.95)';
        x.strokeRect(-b.hw, -b.hh, b.hw * 2, b.hh * 2);
        x.beginPath(); x.moveTo(0, -b.hh); x.lineTo(0, -b.hh - HROT * dpr); x.stroke();
        const dot = (px, py) => {
          x.beginPath(); x.arc(px, py, 7 * dpr, 0, Math.PI * 2);
          x.fillStyle = '#f3c6d5'; x.fill();
          x.lineWidth = Math.max(1, dpr); x.strokeStyle = 'rgba(10,8,12,.85)'; x.stroke();
        };
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((c) => dot(c[0] * b.hw, c[1] * b.hh));
        dot(0, -b.hh - HROT * dpr);
        x.restore();
      }
    };
    /* while the hand moves the preview is drawn small (still with the Displace map and the
       lighting), then once at full sharpness when it stops */
    const drawPreview = (quick) => {
      const v = views.filter((x) => x.id === C.pv)[0];
      if (!v) return;
      const t = performance.now(), full = G.pvScale(T, 560);
      paint(pv, E.render(T.tpl, G.viewState(T, v, { slots: previewSlots(T, quick ? 0.45 : undefined), bg: C.bg, device: C.device }), { scale: quick ? Math.min(0.4, full) : full }));
      perf(quick ? 'quick' : 'full', t);
    };
    const ctl = {};
    const sync = () => {
      const p = P();
      ctl.scale.value = Math.round(p.scale * 100); ctl.scaleOut.textContent = Math.round(p.scale * 100) + '%';
      ctl.rot.value = p.rot; ctl.rotOut.textContent = Math.round(p.rot) + '°';
      ctl.pos.textContent = (p.dx > 0 ? '+' : '') + p.dx + ', ' + (p.dy > 0 ? '+' : '') + p.dy;
      if (ctl.op) { const L = sel(); ctl.op.value = Math.round((L ? L.opacity : 1) * 100); ctl.opOut.textContent = Math.round((L ? L.opacity : 1) * 100) + '%'; }
    };
    const changed = () => {
      C.rev++; C.result = null; linkSlots(T); sync(); mark();
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const t = performance.now(); drawStage(); perf('stage', t); });
      clearTimeout(pvTimer); pvTimer = setTimeout(() => drawPreview(true), 40);
      clearTimeout(pvFull); pvFull = setTimeout(() => drawPreview(false), 420);
    };
    /* pointer: a handle resizes or rotates, otherwise the drag moves; two fingers pinch */
    const pts = new Map();
    let drag = null, pinch = null, handle = null;
    const cssBox = () => {
      const cssW = stage.clientWidth || 520;
      const k = cssW / (size.w * (1 + 2 * MARGIN));
      return boxIn(k, MARGIN * size.w * k);
    };
    const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const hitTest = (e) => {
      const b = cssBox();
      if (!b) return null;
      const p = at(e);
      const rp = rotPoint(b, HROT);
      if (Math.hypot(p[0] - rp[0], p[1] - rp[1]) <= HGRAB) return { kind: 'rot', b };
      const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) {
        const c = corner(b, cs[i][0], cs[i][1]);
        if (Math.hypot(p[0] - c[0], p[1] - c[1]) <= HGRAB) return { kind: 'scale', b };
      }
      return null;
    };
    const cssPerSlot = () => (stage.clientWidth || 520) / (size.w * (1 + 2 * MARGIN));
    const dist = () => { const a = [...pts.values()]; return Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1; };
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) {
        const hit = hitTest(e);
        if (hit) {
          const p = at(e);
          handle = Object.assign({}, hit, {
            scale0: P().scale, rot0: P().rot || 0,
            d0: Math.max(1, Math.hypot(p[0] - hit.b.cx, p[1] - hit.b.cy)),
            a0: Math.atan2(p[1] - hit.b.cy, p[0] - hit.b.cx) * 180 / Math.PI
          });
          drag = null;
        } else drag = { x: e.clientX, y: e.clientY, dx: P().dx, dy: P().dy };
      }
      if (pts.size === 2) { pinch = { d: dist(), s: P().scale }; drag = null; handle = null; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { P().scale = clamp(pinch.s * dist() / pinch.d, 0.05, 8); return changed(); }
      if (handle) {
        const p = at(e), b = handle.b;
        if (handle.kind === 'scale') {
          P().scale = clamp(handle.scale0 * Math.hypot(p[0] - b.cx, p[1] - b.cy) / handle.d0, 0.05, 8);
        } else {
          let r = handle.rot0 + (Math.atan2(p[1] - b.cy, p[0] - b.cx) * 180 / Math.PI - handle.a0);
          if (e.shiftKey) r = Math.round(r / 15) * 15;
          r = ((r + 180) % 360 + 360) % 360 - 180;
          if (Math.abs(r) < 3) r = 0;
          P().rot = Math.round(r);
        }
        return changed();
      }
      if (!drag) return;
      const k = cssPerSlot();
      let dx = drag.dx + (e.clientX - drag.x) / k, dy = drag.dy + (e.clientY - drag.y) / k;
      if (Math.abs(dx) < 6 / k) dx = 0;
      if (Math.abs(dy) < 6 / k) dy = 0;
      P().dx = Math.round(dx); P().dy = Math.round(dy);
      changed();
    });
    stage.addEventListener('pointermove', (e) => {
      if (drag || pinch || handle) return;
      const hit = hitTest(e);
      stage.style.cursor = hit ? (hit.kind === 'rot' ? 'grab' : 'nwse-resize') : '';
    });
    const up = (e) => { pts.delete(e.pointerId); drag = null; pinch = null; handle = null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); P().scale = clamp(P().scale * Math.exp(-e.deltaY * 0.0012), 0.05, 8); changed(); }, { passive: false });
    stage.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault(); const n = e.shiftKey ? 10 : 1;
      P().dx += d[0] * n; P().dy += d[1] * n; changed();
    });
    ctl.scale = h('input', { type: 'range', min: '5', max: '400', step: '1', oninput: (e) => { P().scale = +e.target.value / 100; changed(); } });
    ctl.scaleOut = h('output'); ctl.rotOut = h('output'); ctl.pos = h('output');
    ctl.rot = h('input', { type: 'range', min: '-180', max: '180', step: '1', oninput: (e) => { let r = +e.target.value; if (Math.abs(r) < 3) r = 0; P().rot = r; changed(); } });
    ctl.op = h('input', { type: 'range', min: '0', max: '100', step: '1', oninput: (e) => { const L = sel(); if (L) L.opacity = +e.target.value / 100; ctl.opOut.textContent = e.target.value + '%'; changed(); } });
    ctl.opOut = h('output');

    /* layer list */
    const layerRows = h('div', { class: 'layers' }, C.layers.slice().reverse().map((L) => {
      const i = C.layers.indexOf(L);
      const th = h('canvas', { class: 'lthumb', width: 40, height: 50 });
      const k = Math.min(40 / L.img.width, 50 / L.img.height);
      const tx = th.getContext('2d');
      if (isMark(L)) { tx.fillStyle = '#2b2b30'; tx.fillRect(0, 0, 40, 50); }
      tx.drawImage(L.img, (40 - L.img.width * k) / 2, (50 - L.img.height * k) / 2, L.img.width * k, L.img.height * k);
      return h('div', { class: 'lrow' + (L.id === C.sel ? ' on' : '') + (L.on === false ? ' off' : ''), onclick: () => { C.sel = L.id; UI.render(); } },
        th,
        h('div', { class: 'lmeta' }, h('b', null, L.name), h('small', null, L.blend === 'normal' ? Math.round(L.opacity * 100) + '%' : L.blend + ' · ' + Math.round(L.opacity * 100) + '%')),
        h('div', { class: 'lacts' },
          h('button', { class: 'ibtn', title: L.on === false ? 'Show' : 'Hide', onclick: (e) => { e.stopPropagation(); L.on = L.on === false; C.rev++; C.result = null; UI.render(); } }, icon(L.on === false ? 'eyeoff' : 'eye')),
          h('button', { class: 'ibtn', title: 'Move up', disabled: i === C.layers.length - 1, onclick: (e) => { e.stopPropagation(); C.layers.splice(i + 1, 0, C.layers.splice(i, 1)[0]); C.rev++; UI.render(); } }, icon('up')),
          h('button', { class: 'ibtn', title: 'Move down', disabled: i === 0, onclick: (e) => { e.stopPropagation(); C.layers.splice(i - 1, 0, C.layers.splice(i, 1)[0]); C.rev++; UI.render(); } }, icon('down')),
          isMark(L) ? null : h('button', { class: 'ibtn danger', title: 'Remove', onclick: (e) => { e.stopPropagation(); removeLayer(L.id); } }, '×')));
    }));

    const bgIn = h('input', { type: 'color', value: C.slotBg[C.slot] || '#ffffff', oninput: (e) => { C.slotBg[C.slot] = e.target.value; changed(); } });
    const transform = h('div', { class: 'stack m' },
      h('div', { class: 'slider' }, h('label', null, 'Size'), ctl.scale, ctl.scaleOut),
      h('div', { class: 'slider' }, h('label', null, 'Rotate'), ctl.rot, ctl.rotOut),
      h('div', { class: 'slider' }, h('label', null, 'Opacity'), ctl.op, ctl.opOut),
      h('div', { class: 'slider' }, h('label', null, 'Offset'), h('span'), ctl.pos),
      h('div', { class: 'duo' },
        field('Fit', seg([['cover', 'Fill'], ['contain', 'Fit inside']], P().fit, (f) => { P().fit = f; changed(); })),
        field('Blend', UI.select(Object.keys(E.BLEND).map((b) => [b, b[0].toUpperCase() + b.slice(1).replace(/-/g, ' ')]), (sel() || {}).blend || 'normal', (b) => { const L = sel(); if (L) L.blend = b; changed(); }, 'in sm'))),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn sm', onclick: () => { P().flipX = !P().flipX; changed(); } }, 'Flip'),
        h('button', { class: 'btn sm', onclick: () => { P().dx = 0; P().dy = 0; changed(); } }, 'Centre'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.place[C.slot][C.sel] = defPlace(); changed(); } }, 'Reset')),
      field('Case colour', h('div', { class: 'row wrap' }, bgIn,
        ...['#ffffff', '#111111', '#f3c6d5', '#c9a6b6', '#b8c4bb', '#e8ddd1'].map((hex) => h('button', {
          class: 'sw' + ((C.slotBg[C.slot] || '') === hex ? ' on' : ''), style: 'background:' + hex,
          title: hex, onclick: () => { C.slotBg[C.slot] = hex; changed(); }
        })),
        h('button', { class: 'btn sm ghost', onclick: () => { C.slotBg[C.slot] = ''; changed(); } }, 'Clear'))));

    /* the GRL mark: always in reach, whichever layer is selected */
    const markCard = (() => {
      const L = C.layers.filter(isMark)[0];
      if (!L) return h('div', { class: 'card flat row between' }, h('span', { class: 'lab' }, 'GRL mark'),
        h('button', { class: 'btn sm', onclick: () => addMark() }, 'Add mark'));
      const mp = () => placeOf(C.slot, MARK_ID);
      const half = Math.round(Math.max(size.w, size.h) / 2);
      const slide = (label, min, max, val, fmt, set) => {
        const out = h('output', null, fmt(val));
        const i = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(val),
          oninput: (e) => { set(+e.target.value); out.textContent = fmt(+e.target.value); changed(); } });
        return h('div', { class: 'slider' }, h('label', null, label), i, out);
      };
      const pct = (v) => v + '%', px = (v) => (v > 0 ? '+' : '') + v;
      const on = L.on !== false;
      const tog = h('button', { class: 'tog' + (on ? ' on' : ''), title: on ? 'Hide the mark' : 'Show the mark',
        onclick: () => { L.on = !on; C.rev++; C.result = null; UI.render(); } });
      return h('div', { class: 'card flat stack s' },
        h('div', { class: 'row between' }, h('span', { class: 'lab' }, 'GRL mark'), tog),
        on ? h('div', { class: 'stack s' },
          h('div', { class: 'row wrap' },
            h('input', { type: 'color', value: L.color || '#ffffff', oninput: (e) => retintMark(e.target.value) }),
            ...['#ffffff', '#111111', '#f3c6d5', '#c9a6b6'].map((hex) => h('button', {
              class: 'sw' + (L.color === hex ? ' on' : ''), style: 'background:' + hex, title: hex, onclick: () => retintMark(hex)
            }))),
          field('Blend', UI.select(Object.keys(E.BLEND).map((b) => [b, b[0].toUpperCase() + b.slice(1).replace(/-/g, ' ')]), L.blend || 'normal', (b) => { L.blend = b; changed(); }, 'in sm')),
          slide('Opacity', 0, 100, Math.round((L.opacity == null ? 1 : L.opacity) * 100), pct, (v) => { L.opacity = v / 100; }),
          slide('Size', 5, 300, Math.round(mp().scale * 100), pct, (v) => { mp().scale = v / 100; }),
          slide('Left / right', -half, half, Math.round(mp().dx || 0), px, (v) => { mp().dx = v; }),
          slide('Up / down', -half, half, Math.round(mp().dy || 0), px, (v) => { mp().dy = v; }),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn sm', onclick: () => { mp().dx = 0; mp().dy = 0; changed(); UI.render(); } }, 'Centre'),
            h('button', { class: 'btn sm' + (C.sel === MARK_ID ? ' on' : ''), onclick: () => { C.sel = MARK_ID; UI.render(); } }, 'Move on the case'),
            h('button', { class: 'btn sm ghost', onclick: () => { C.place[C.slot][MARK_ID] = G.markPlace(size, L.img, G.settings.get().mark); changed(); UI.render(); } }, 'Reset'))) : null);
    })();

    let tab = designTab;
    const panelBody = h('div');
    const drawPanel = () => {
      designTab = tab;
      panelBody.replaceChildren(
        tab === 'Transform' ? transform
          : tab === 'Layer colour' ? adjustPanel(() => (sel() || { }).adj || defAdj(), () => { C.rev++; changed(); })
            : adjustPanel(() => C.designAdj, () => { C.rev++; changed(); }));
    };
    const panelTabs = seg(['Transform', 'Layer colour', 'Whole design'], tab, (t) => { tab = t; drawPanel(); });
    drawPanel();

    const right = h('aside', { class: 'rail' },
      h('div', { class: 'pic checker' }, pv),
      views.length > 1 ? UI.select(views.map((v) => [v.id, v.name]), C.pv, (id) => { C.pv = id; drawPreview(); }, 'in sm') : null,
      keys.length > 1 ? h('div', { class: 'row between' },
        seg(keys.map((k) => [k, T.rig.slots[k].role === 'primary' ? 'Main' : 'Second']), C.slot, (k) => { C.slot = k; UI.render(); }),
        h('label', { class: 'row small', style: { gap: '8px', cursor: 'pointer' } },
          (() => { const t = h('button', { class: 'tog' + (C.link ? ' on' : ''), onclick: () => { C.link = !C.link; t.classList.toggle('on', C.link); if (C.link) changed(); } }); return t; })(), 'Same on both')) : null,
      h('div', { class: 'card flat stack s' }, h('span', { class: 'lab' }, 'Layers'), layerRows,
        UI.dropZone('Add image', h('span', null, 'drop, click or paste'), addArt, { accept: 'image/*', multiple: true, small: true, paste: true })),
      markCard,
      h('div', { class: 'card flat stack s' }, panelTabs, panelBody),
      h('button', { class: 'btn pri wide', onclick: () => go(2) }, 'Choose the views'));

    const mine = ++gen;
    requestAnimationFrame(() => { if (mine !== gen) return; size = T.tpl.slotSize(C.slot); fitStage(); sync(); drawStage(); drawPreview(); });
    /* the stage is as big as the shorter of the column and the window allows */
    const fitStage = () => {
      const ar = size.w / size.h;
      stage.style.maxWidth = Math.round(Math.max(240, Math.min(560, (window.innerHeight - 350) * ar))) + 'px';
    };
    const onResize = () => { if (!document.body.contains(stage)) return window.removeEventListener('resize', onResize); fitStage(); drawStage(); };
    window.addEventListener('resize', onResize);
    fitStage();
    return h('div', { class: 'split wide-left' }, h('div', { class: 'stagewrap' }, stage, hint), right);
  }
  let designTab = 'Transform';
  /* the preview opens on the iPhone 17 Pro mockup when the mockup has one */
  function proView(views) {
    const v = G.previewOrder(views)[0];
    return v ? v.id : '';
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
    const count = h('b'), nxt = h('button', { class: 'btn pri wide', onclick: () => go(3) }, 'Final touches');
    const syncCount = () => { const n = all.filter((v) => C.viewIds.has(v.id)).length; count.textContent = n + ' of ' + all.length; nxt.disabled = !n; };
    const cards = [];
    const section = (title, note, items) => {
      if (!items.length) return null;
      const grid = h('div', { class: 'grid gauto' });
      items.forEach((v) => {
        const cv = h('canvas', { width: 8, height: 10 });
        const card = h('div', { class: 'vcard pick' + (C.viewIds.has(v.id) ? ' on' : ''), onclick: () => {
          if (C.viewIds.has(v.id)) C.viewIds.delete(v.id); else C.viewIds.add(v.id);
          card.classList.toggle('on', C.viewIds.has(v.id)); syncCount(); C.result = null;
        } }, h('div', { class: 'pic checker' }, cv, h('span', { class: 'badge' + (v.kind === 'model' ? ' pink' : '') }, v.kind === 'model' ? v.group : v.case)),
          h('div', { class: 'body' }, h('b', null, v.name)));
        cards.push({ v, cv }); grid.appendChild(card);
      });
      return h('section', { class: 'stack s' }, h('div', { class: 'secthead' }, h('h3', null, title), h('span', { class: 'dim small' }, note)), grid);
    };
    const gal = all.filter((v) => v.kind !== 'model'), mod = G.previewOrder(all.filter((v) => v.kind === 'model'));
    const left = h('div', { class: 'stack big' },
      section('Phone models', mod.length + ' available · newest first · 13 Pro to 16 Pro use the gallery views', mod),
      section('Gallery views', gal.length + ' available', gal));
    const renderAll = () => {
      const mine = ++gen, slots = previewSlots(T), quick = previewSlots(T, 0.3), cache = new Map(), t0 = performance.now();
      let i = 0;
      const stepFn = () => {
        if (mine !== gen) return;
        /* every card first at a small size (the whole set shows in about a second), then each is
           drawn again sharp, one at a time, while the page stays usable */
        if (i >= cards.length * 2) return;
        if (i === cards.length) perf('views', t0);
        const sharp = i >= cards.length, c = cards[i++ % cards.length];
        try { paint(c.cv, E.render(T.tpl, G.viewState(T, c.v, { slots: sharp ? slots : quick, bg: C.bg, device: C.device, cache }), { scale: sharp ? G.pvScale(T, 320) : 0.26 })); } catch (e) { console.error(e); }
        setTimeout(stepFn, 0);
      };
      setTimeout(stepFn, 0);
    };
    const rig = T.rig;
    const side = h('aside', { class: 'rail' },
      h('div', { class: 'stack s' },
        h('div', { class: 'row between' }, h('span', { class: 'lab' }, 'Selected'), count),
        h('div', { class: 'row wrap' },
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(all.map((v) => v.id)); UI.render(); } }, 'All'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(gal.map((v) => v.id)); UI.render(); } }, 'Gallery only'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(mod.map((v) => v.id)); UI.render(); } }, 'Models only'))),
      rig.device.colors.length ? h('div', { class: 'stack s' }, h('span', { class: 'lab' }, 'Phone colour'),
        h('div', { class: 'chips' }, rig.device.colors.map((c) => h('button', { class: 'chip' + ((C.device || rig.device.selected) === c ? ' on' : ''), onclick: () => { C.device = c; C.result = null; UI.render(); } }, c)))) : null,
      nxt);
    syncCount(); renderAll();
    return h('div', { class: 'split wide-left' }, left, side);
  }

  // ---------------------------------------------------------- step 3
  function finishStep(T) {
    const views = G.previewOrder(chosen(T));
    if (!views.some((v) => v.id === C.pv)) C.pv = proView(views);
    const before = h('canvas', { width: 8, height: 10 }), after = h('canvas', { width: 8, height: 10 });
    let raw = null, timer = 0;
    const renderRaw = () => {
      const v = views.filter((x) => x.id === C.pv)[0];
      if (!v) return;
      raw = E.render(T.tpl, G.viewState(T, v, { slots: previewSlots(T), bg: C.bg, device: C.device }), { scale: G.pvScale(T, 620) });
      paint(before, raw);
      apply();
    };
    const apply = () => { if (raw) paint(after, E.adjOn(C.finalAdj) ? E.adjustCanvas(raw, C.finalAdj) : raw); };
    const onChange = () => { C.result = null; clearTimeout(timer); timer = setTimeout(apply, 60); };
    const left = h('div', { class: 'stack' },
      h('div', { class: 'ba' },
        h('figure', null, h('div', { class: 'pic checker' }, before), h('figcaption', null, 'Before')),
        h('figure', null, h('div', { class: 'pic checker' }, after), h('figcaption', null, 'After'))),
      views.length > 1 ? UI.select(views.map((v) => [v.id, v.name]), C.pv, (id) => { C.pv = id; renderRaw(); }, 'in') : null);
    const side = h('aside', { class: 'rail' },
      h('div', { class: 'stack xs' }, h('h3', null, 'Final touches'), h('p', { class: 'dim small' }, 'Applied to every exported image, on top of the mockup.')),
      adjustPanel(() => C.finalAdj, onChange),
      h('button', { class: 'btn pri wide', onclick: () => go(4) }, 'Add the details'));
    setTimeout(renderRaw, 0);
    return h('div', { class: 'split wide-left' }, left, side);
  }

  // ---------------------------------------------------------- step 4
  const VOCAB = { colors: 'Case colour', styles: 'Design style', groups: 'Collection' };
  async function saveVocab(key, list) {
    S.vocab[key] = list;
    if (!S.online) return;
    try { await G.api.put('/state/' + key, { value: list }); } catch (e) { toast('Could not save the list: ' + e.message, 'bad'); return; }
    S.cloud = S.cloud || {};
    if (key === 'colors') {
      const sw = Object.assign({}, S.cloud.swatches || {});
      const mixHex = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
      let n = 0;
      list.forEach((c) => { if (!sw[c]) { const hx = C.colorHexes[c] || '#c9c4c7'; sw[c] = [mixHex(hx, '#ffffff', 0.55), hx, mixHex(hx, '#000000', 0.45)].join(','); n++; } });
      if (n) { try { await G.api.put('/state/swatches', { value: sw }); S.cloud.swatches = sw; } catch (e) { toast('Swatch not saved: ' + e.message, 'bad'); } }
    }
    if (key === 'groups') {
      const links = Object.assign({}, S.cloud.links || {});
      for (const g of list.filter((n) => !links[n])) {
        try { const r = await G.api.post('/collection', { group: g }); links[g] = r.handle; toast('“' + g + '” now has its page', 'ok'); }
        catch (e) { toast('“' + g + '”: ' + e.message, 'bad'); }
      }
      S.cloud.links = links;
    }
  }
  /* a chip set that can also add a new value to the shop-wide list */
  function tagField(key, selected, onChange) {
    const wrap = h('div', { class: 'chips' });
    const draw = () => {
      wrap.replaceChildren();
      S.vocab[key].forEach((name) => {
        const on = selected.indexOf(name) > -1;
        const dot = key === 'colors' && C.colorHexes[name] ? h('i', { class: 'cdot', style: { background: C.colorHexes[name] } }) : null;
        wrap.appendChild(h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), onclick: () => {
          const i = selected.indexOf(name);
          if (i > -1) selected.splice(i, 1); else selected.push(name);
          onChange && onChange(); draw();
        } }, dot, name));
      });
      wrap.appendChild(h('button', { type: 'button', class: 'chip add', onclick: () => addNew() }, '+ New'));
    };
    const addNew = () => UI.modal((close) => {
      const name = h('input', { class: 'in', placeholder: VOCAB[key], autofocus: true });
      const hex = h('input', { type: 'color', value: '#f3c6d5' });
      const save = async () => {
        const v = name.value.trim();
        if (!v) return toast('Give it a name', 'bad');
        if (key === 'colors') C.colorHexes[v] = hex.value;
        if (S.vocab[key].indexOf(v) < 0) await saveVocab(key, S.vocab[key].concat([v]));
        if (selected.indexOf(v) < 0) selected.push(v);
        onChange && onChange(); draw(); close();
      };
      return h('div', { class: 'card stack m', style: { maxWidth: '420px' } },
        h('h2', null, 'New ' + VOCAB[key].toLowerCase()),
        field(VOCAB[key], name),
        key === 'colors' ? field('Swatch', hex, 'Shown on the product page and in filters.') : null,
        h('p', { class: 'dim small' }, 'Added to the shop-wide list, so the next product can use it too.'),
        h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: close }, 'Cancel'), h('button', { class: 'btn pri', onclick: save }, 'Add')));
    });
    draw();
    return wrap;
  }

  function compatLine(T) {
    const groups = G.sortedViews(T.rig).filter((v) => v.kind === 'model').map((v) => v.group);
    const names = { '16-17': 'iPhone 16 and 17', '17p-18p': 'iPhone 17 Pro, 17 Pro Max, 18 Pro and 18 Pro Max', 'duo-1': 'iPhone Duo', 'duo-2': '', '16-17e': 'iPhone 16e and 17e', air: 'iPhone Air', '14-15-plus': 'iPhone 14 Plus and 15 Plus', '13-14-15': 'iPhone 13, 14 and 15', '11-12-pro': 'iPhone 11 Pro and 12 Pro', '11-12': 'iPhone 11 and 12' };
    const out = [];
    groups.forEach((g) => { const n = names[g]; if (n && out.indexOf(n) < 0) out.push(n); });
    out.push('iPhone 13 Pro, 14 Pro, 15 Pro and 16 Pro');
    return out;
  }
  /* ---------------------------------------------------------------- SEO
     The shape follows the pages that rank for these searches: the design name
     first, then the aesthetic, then the words people actually type ("phone
     case", "cover", "iPhone"), then the brand. Nothing is cut mid-word. */
  const CASE_FACTS = [
    ['Tough (Double Armoured)', 'Two layers: a hard polycarbonate back over a shock-absorbing TPU frame. The most protective case we make.'],
    ['Snap', 'A single slim shell that keeps the phone its own thickness. The lightest option.'],
    ['Gloss', 'A tempered glass back with an HD print under it, so the colour stays glossy and will not rub off.'],
    ['Clear', 'Soft clear silicone that shows the phone’s own colour through the print.']
  ];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  /* join the parts that fit, longest-first priority, never cutting a word */
  function fitParts(parts, max, sep) {
    const out = [];
    parts.forEach((p) => {
      if (!p || !p.text) return;
      const next = out.concat([p.text]).join(sep);
      if (next.length <= max || p.keep) out.push(p.text);
    });
    let s = out.join(sep);
    if (s.length > max) {
      const cut = s.slice(0, max + 1).lastIndexOf(' ');
      s = s.slice(0, cut > 20 ? cut : max).replace(/[\s—\-|,]+$/, '');
    }
    return s;
  }
  function seoStyle() { return C.styles.length ? titleCase(C.styles[0]) : ''; }
  function autoSeoTitle() {
    const t = C.title.trim();
    if (!t) return '';
    const style = seoStyle();
    return fitParts([
      { text: titleCase(t) + (style && !new RegExp('\\b' + style + '\\b', 'i').test(t) ? ' ' + style : '') + ' Phone Case', keep: true },
      { text: 'iPhone & Android' },
      { text: 'GRLHOOD', keep: true }
    ], 68, ' | ');
  }
  function autoSeoDesc() {
    const t = titleCase(C.title.trim() || 'This design');
    const style = C.styles.length ? C.styles.join(' and ').toLowerCase() + ' ' : '';
    const colour = C.colors.length ? C.colors.join(' and ').toLowerCase() + ' ' : '';
    return fitParts([
      { text: t + ' ' + colour + style + 'phone case for iPhone and Android', keep: true },
      { text: 'Tough double-armoured, slim snap, glossy glass or clear silicone, from ₹649' },
      { text: 'Raised camera lip, wireless-charging friendly, printed in India' },
      { text: 'Pick your exact model. Buy 3, pay for 2 + a free GRL GripPad' }
    ], 230, '. ') + '.';
  }
  /* the handle carries the words people search, with nothing repeated */
  function autoHandle() {
    const words = [];
    const push = (s) => slugify(s).split('-').forEach((w) => { if (w && words.indexOf(w) < 0) words.push(w); });
    push(C.title);
    if (C.styles[0]) push(C.styles[0]);
    push('phone case cover');
    return words.join('-').slice(0, 70).replace(/-+$/, '');
  }
  function buildDescription(T) {
    const t = titleCase(C.title.trim() || 'This design');
    const style = C.styles.length ? C.styles.join(', ').toLowerCase() : '';
    const colour = C.colors.length ? C.colors.join(' and ').toLowerCase() : '';
    const group = C.groups.length ? C.groups.join(', ') : '';
    const lead = esc(t) + ' is a' + (colour ? ' ' + esc(colour) : '') + ' phone case from GRLHOOD'
      + (style ? ', built around ' + esc(style) + ' artwork' : '')
      + '. Printed edge to edge and sealed, so the design will not peel, fade or scratch off. '
      + 'Choose your case type and your exact phone model above.';
    const build = [
      'Raised lip around the camera and the screen, so neither touches the table',
      'Shock-absorbing sides with a hard, scratch-resistant back',
      'Wireless-charging and MagSafe-accessory friendly, slim enough for a pocket',
      'Printed to order in India and shipped free'
    ];
    return '<p>' + lead + '</p>'
      + '<h3>Case types</h3><ul>' + CASE_FACTS.map((c) => '<li><strong>' + esc(c[0]) + '</strong> &mdash; ' + esc(c[1]) + '</li>').join('') + '</ul>'
      + '<h3>How it holds up</h3><ul>' + build.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul>'
      + '<h3>Phones it fits</h3><p>' + compatLine(T).map(esc).join(' · ') + '.</p>'
      + '<h3>Questions</h3>'
      + '<p><strong>Will the print rub off?</strong> No. It is cured into the case, not a sticker or a skin.</p>'
      + '<p><strong>Does it work with wireless charging?</strong> Yes, every case type does.</p>'
      + '<p><strong>My phone is not listed.</strong> Message us on Instagram and we will make it.</p>'
      + '<p>Part of the GRL&reg; drop' + (group ? ' &mdash; ' + esc(group) : '')
      + '. Free shipping across India, and an easy replacement if anything arrives wrong.</p>';
  }
  const slugify = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  function detailsStep(T) {
    const views = G.previewOrder(chosen(T)), first = views[0];
    const cv = h('canvas', { width: 8, height: 10 });
    if (first) setTimeout(() => {
      let c = E.render(T.tpl, G.viewState(T, first, { slots: previewSlots(T), bg: C.bg, device: C.device }), { scale: G.pvScale(T, 360) });
      if (E.adjOn(C.finalAdj)) c = E.adjustCanvas(c, C.finalAdj);
      paint(cv, c);
    }, 0);
    const t = C.title.trim();
    if (!C.handle || !C.handleTouched) C.handle = autoHandle();
    if (!C.seoTouched) { C.seoTitle = autoSeoTitle(); C.seoDescription = autoSeoDesc(); }
    if (!C.descTouched) C.descriptionHtml = buildDescription(T);

    const seoTitleIn = h('input', { class: 'in', value: C.seoTitle, oninput: (e) => { C.seoTitle = e.target.value; C.seoTouched = true; count1(); serpTitle.textContent = C.seoTitle; } });
    const seoDescIn = h('textarea', { class: 'in', rows: '3', oninput: (e) => { C.seoDescription = e.target.value; C.seoTouched = true; count2(); serpDesc.textContent = C.seoDescription; } });
    seoDescIn.value = C.seoDescription;
    const c1 = h('small', { class: 'cnt' }), c2 = h('small', { class: 'cnt' });
    const count1 = () => { const n = C.seoTitle.length; c1.textContent = n + ' / 68'; c1.className = 'cnt ' + (n > 68 ? 'bad' : n < 35 ? 'warn' : 'ok'); };
    const count2 = () => { const n = C.seoDescription.length; c2.textContent = n + ' / 230'; c2.className = 'cnt ' + (n > 230 ? 'bad' : n < 110 ? 'warn' : 'ok'); };
    count1(); count2();
    const descIn = h('textarea', { class: 'in mono', rows: '10', oninput: (e) => { C.descriptionHtml = e.target.value; C.descTouched = true; } });
    descIn.value = C.descriptionHtml;
    const serpUrl = h('div', { class: 'serp-url' }, 'grlhood.in › products › ' + (C.handle || '…'));
    const serpTitle = h('div', { class: 'serp-title' }, C.seoTitle || autoSeoTitle());
    const serpDesc = h('div', { class: 'serp-desc' }, C.seoDescription || autoSeoDesc());
    const handleIn = h('input', { class: 'in mono', value: C.handle, oninput: (e) => { C.handle = slugify(e.target.value); C.handleTouched = true; serpUrl.textContent = 'grlhood.in › products › ' + (C.handle || '…'); } });
    const refreshSeo = () => {
      if (!C.handleTouched) { C.handle = autoHandle(); handleIn.value = C.handle; }
      if (!C.seoTouched) { C.seoTitle = autoSeoTitle(); C.seoDescription = autoSeoDesc(); seoTitleIn.value = C.seoTitle; seoDescIn.value = C.seoDescription; count1(); count2(); }
      if (!C.descTouched) { C.descriptionHtml = buildDescription(T); descIn.value = C.descriptionHtml; }
      serpUrl.textContent = 'grlhood.in › products › ' + (C.handle || '…');
      serpTitle.textContent = C.seoTitle || autoSeoTitle();
      serpDesc.textContent = C.seoDescription || autoSeoDesc();
    };

    const redraw = () => { C.result = null; };
    const left = h('div', { class: 'stack big' },
      h('section', { class: 'card stack' },
        h('div', { class: 'secthead' }, h('h3', null, 'Tags & collections'), h('span', { class: 'sub' }, 'These drive the storefront filters')),
        field('Case colour', tagField('colors', C.colors, () => { redraw(); refreshSeo(); }), 'The colour tag the Clear / colour filter reads.'),
        field('Design style', tagField('styles', C.styles, () => { redraw(); refreshSeo(); })),
        field('Collection', tagField('groups', C.groups, () => { redraw(); refreshSeo(); })),
        field('Extra tags', h('input', { class: 'in', placeholder: 'comma separated, optional', value: C.tags.join(', '), oninput: (e) => { C.tags = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }), 'Added to the product on top of the colour tag.')),
      h('section', { class: 'card stack' },
        h('div', { class: 'secthead' }, h('h3', null, 'Search engine'), h('span', { class: 'sub' }, 'What Google shows and indexes')),
        h('div', { class: 'serp' }, serpUrl, serpTitle, serpDesc),
        h('label', { class: 'field' }, h('span', { class: 'row between' }, 'Page title', c1), seoTitleIn),
        h('label', { class: 'field' }, h('span', { class: 'row between' }, 'Meta description', c2), seoDescIn),
        field('URL', handleIn, 'grlhood.in/products/<this>'),
        field('Description shown on the page', descIn, 'HTML. Written from the name, style and colour; edit it freely.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn sm ghost', onclick: () => { C.descTouched = false; C.descriptionHtml = buildDescription(T); descIn.value = C.descriptionHtml; toast('Description rewritten', 'ok'); } }, 'Rewrite description'),
          h('button', { class: 'btn sm ghost', onclick: () => { C.seoTouched = false; C.seoTitle = autoSeoTitle(); C.seoDescription = autoSeoDesc(); seoTitleIn.value = C.seoTitle; seoDescIn.value = C.seoDescription; count1(); count2(); } }, 'Rewrite title & meta'))));

    const sh = sharpness(T);
    const side = h('aside', { class: 'rail' },
      h('div', { class: 'card flat stack s' },
        h('div', { class: 'pic' }, cv),
        h('div', { class: 'kv' },
          h('div', { class: 'ln' }, h('span', null, 'Name'), h('b', null, t)),
          h('div', { class: 'ln' }, h('span', null, 'SKU'), h('b', null, 'Next free number')),
          h('div', { class: 'ln' }, h('span', null, 'Images'), h('b', null, views.filter((v) => v.kind !== 'model').length + ' gallery · ' + views.filter((v) => v.kind === 'model').length + ' model')),
          h('div', { class: 'ln' }, h('span', null, 'Print file'), h('b', null, sh ? sh.size.w + ' × ' + sh.size.h + ' at ' + Math.round(sh.size.res) + ' dpi' : 'none')),
          h('div', { class: 'ln' }, h('span', null, 'First file'), h('b', { class: 'mono' }, first ? G.fileBase(t, first, 0) + '.webp' : '')))),
      h('div', { class: 'card flat stack s' },
        field('Publish as', seg([['DRAFT', 'Draft'], ['ACTIVE', 'Live']], C.status, (v) => { C.status = v; })),
        h('button', { class: 'btn pri wide', onclick: () => go(5) }, 'Review and publish')));
    return h('div', { class: 'split wide-left' }, left, side);
  }

  // ---------------------------------------------------------- step 5
  function publishStep(T) {
    const views = chosen(T);
    const plan = h('ol', { class: 'plan' });
    const mark = { run: '…', done: '✓', fail: '!', skip: '–' };
    const drawPlan = () => plan.replaceChildren(...G.STEPS.map(([id, label], i) => {
      const st = C.plan[id] || {};
      return h('li', { class: st.state || '' }, h('span', { class: 's' }, st.state === 'done' ? UI.icon('check') : (mark[st.state] || String(i + 1))), h('b', null, label), h('span', { class: 'm' }, st.msg || ''));
    }));
    drawPlan();
    const on = (id, state, msg) => { C.plan[id] = { state, msg }; drawPlan(); };
    const side = h('aside', { class: 'rail' });
    const drawSide = () => {
      const r = C.result, noMain = !views.some((v) => v.kind !== 'model');
      const kids = [];
      if (r) {
        kids.push(h('div', { class: 'card flat stack s' },
          h('div', { class: 'row between' }, h('h3', null, 'In Shopify'), h('span', { class: 'badge ok' }, 'SKU ' + r.sku)),
          h('p', { class: 'dim small' }, r.images.length + ' images attached' + (r.handle ? ' · /products/' + r.handle : '')),
          r.warnings.length ? h('div', { class: 'note' }, h('div', null, h('b', null, 'Check these: '), r.warnings.map((w) => h('div', null, w)))) : null,
          h('div', { class: 'row wrap' }, h('a', { class: 'btn pri', href: r.admin, target: '_blank', rel: 'noopener' }, 'Open in Shopify'),
            h('button', { class: 'btn', onclick: () => { batch = []; startFresh(); } }, 'New product'))));
      } else {
        kids.push(h('div', { class: 'card flat stack s' },
          h('h3', null, C.title.trim()),
          h('p', { class: 'dim small' }, views.length + ' images · ' + (C.status === 'ACTIVE' ? 'published live' : 'saved as a draft')),
          !S.online ? h('div', { class: 'note' }, 'Server not connected. Publishing is off.') : null,
          noMain ? h('div', { class: 'note' }, 'Pick at least one gallery view.') : null,
          C.error ? h('div', { class: 'note bad' }, h('div', null, h('b', null, 'Stopped: '), C.error,
            C.resume ? h('div', { style: { marginTop: '6px' } }, 'The finished steps are kept. Press Continue to pick up from here'
              + (C.resume.admin ? '' : '') + '.', C.resume.admin ? h('span', null, ' ', h('a', { href: C.resume.admin, target: '_blank', rel: 'noopener' }, 'Open the product')) : null)
              : C.partial ? h('div', { style: { marginTop: '6px' } }, 'A draft product was already created. ', h('a', { href: C.partial, target: '_blank', rel: 'noopener' }, 'Open it in Shopify'), ' and delete it before trying again.') : null)) : null,
          h('button', { class: 'btn pri wide', disabled: !S.online || C.running || noMain, onclick: run }, C.running ? 'Publishing…' : C.resume ? 'Continue where it stopped' : 'Publish'),
          C.resume ? h('button', { class: 'btn ghost wide', disabled: C.running, onclick: () => { C.resume = null; C.plan = {}; C.error = ''; drawPlan(); drawSide(); } }, 'Start the publish over') : null,
          h('button', { class: 'btn wide', disabled: C.running, onclick: downloadOnly }, icon('down'), 'Download the images')));
      }
      side.replaceChildren(...kids);
    };
    async function run() {
      C.running = true; C.error = ''; C.partial = ''; if (!C.resume) C.plan = {};
      drawPlan(); drawSide();
      try {
        C.result = await G.publish(T, draft(), views, S.status, (id, state, msg) => { on(id, state, msg); }, C.resume || null);
        C.resume = null;
        if (C.savedId) {
          try {
            const rec = await G.designs.get(C.savedId);
            if (rec) { rec.publishedAt = Date.now(); rec.sku = C.result.sku || ''; rec.admin = C.result.admin || ''; await G.designs.put(rec); if (UI.designsReload) UI.designsReload(); }
          } catch (e) { /* the product is live either way */ }
        }
        toast('"' + C.title.trim() + '" is in Shopify', 'ok');
      } catch (e) {
        C.error = e.message;
        C.resume = e.partial || null;
        if (!C.resume && C.plan.product && C.plan.product.state === 'done') {
          try { const list = await G.api.get('/products?q=' + encodeURIComponent('title:"' + C.title.trim().replace(/"/g, '') + '" status:draft')); C.partial = list.products[0] ? list.products[0].admin : ''; } catch (x) { C.partial = ''; }
        }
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
    return h('div', { class: 'split wide-left' }, h('div', { class: 'stack m' }, h('h3', null, 'What happens'), plan), side);
  }

  // --------------------------------------------------------------- tab
  function go(i) {
    if (C.running) return;
    if (i > 0 && !ready()) return toast(!liveLayers().length ? 'Add an image first' : 'Give the product a name', 'bad');
    C.step = i; gen++; UI.render(); window.scrollTo(0, 0);
  }
  UI.views.create = function () {
    const T = S.T;
    if (!T) return page('Create', '', null,
      h('div', { class: 'empty' }, h('b', null, 'Import a mockup first'), h('span', null, 'Products are rendered from a mockup. It takes one Photoshop export.'), h('button', { class: 'btn pri', onclick: () => UI.go('mockups') }, 'Go to Mockups')));
    if (C.step > 0 && !ready()) C.step = 0;
    gen++;
    const steps = h('nav', { class: 'steps' }, STEPS.map((name, i) => h('button', { class: i === C.step ? 'on' : i < C.step ? 'past' : '', onclick: () => go(i) },
      h('span', { class: 'n' }, i < C.step ? UI.icon('check') : String(i + 1)), name)));
    const body = [artStep, designStep, viewsStep, finishStep, detailsStep, publishStep][C.step](T);
    const strip = batch.length < 2 ? null : h('div', { class: 'batchbar' },
      batch.map((b, i) => h('button', {
        class: 'bchip' + (b.id === C.savedId ? ' on' : ''), disabled: C.running, type: 'button',
        onclick: () => switchTo(b.id)
      }, h('span', { class: 'bnum' }, String(i + 1)), h('span', { class: 'trunc' }, b.title || 'Untitled'))),
      h('button', { class: 'bchip add', disabled: C.running, type: 'button', title: 'Start another case', onclick: async () => {
        if (liveLayers().length && C.title.trim()) noteBatch(await saveDesign(true), C.title.trim());
        const base = baseFrom(); startFresh(); Object.assign(C, base); UI.render();
      } }, '+'),
      h('button', { class: 'btn sm pri', disabled: C.running, type: 'button', onclick: async () => {
        if (liveLayers().length && C.title.trim()) noteBatch(await saveDesign(true), C.title.trim());
        if (UI.designsPublish) UI.designsPublish(batch.map((b) => b.id));
      } }, 'Publish all ' + batch.length));
    const acts = h('div', { class: 'row', style: { gap: '10px' } },
      C.layers.length ? h('button', { class: 'btn', disabled: C.running, onclick: async () => { const id = await saveDesign(); if (id) { if (UI.designsReload) UI.designsReload(); UI.render(); } } }, C.savedId ? 'Save' : 'Save for later') : null,
      C.layers.length ? h('button', { class: 'btn ghost', onclick: () => { if (!C.running && confirm('Clear this product and start again?')) { batch = []; startFresh(); } } }, 'Start over') : null);
    return page('Case Creator', C.title ? C.title : 'One artwork in, a full product out.',
      C.layers.length ? acts : null,
      strip, steps, body);
  };
  const prevChange = UI.onTemplateChange;
  UI.onTemplateChange = () => { prevChange && prevChange(); C.place = {}; C.viewIds = null; C.slot = ''; C.pv = ''; C.result = null; C.plan = {}; };
})();
