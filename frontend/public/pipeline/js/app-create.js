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
    /* a case whose artwork has all been swapped out is a new design, not an edit of the old one */
    if (C.savedId) {
      const was = await G.designs.get(C.savedId);
      let old = [];
      try { old = was ? JSON.parse(was.state).layers.map((l) => l.id).filter((x) => x !== MARK_ID) : []; } catch (e) { old = []; }
      const now = C.layers.filter((L) => !isMark(L)).map((L) => L.id);
      if (old.length && !old.some((x) => now.indexOf(x) >= 0)) C.savedId = '';
    }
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
    C.savedId = id; C.savedSnap = snapshot();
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
    C.savedId = id; C.savedSnap = snapshot(); C.step = 1; noteBatch(id, (rec.title || '').trim());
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
    /* an unchanged case is already saved: switching does not write it again */
    if (liveLayers().length && C.title.trim() && !(C.savedId && C.savedSnap === snapshot())) noteBatch(await saveDesign(true), C.title.trim());
    if (await openDesign(id)) { C.step = Math.min(step, 4); UI.render(); }
  }
  /* takes one case out of the queue; its saved design stays in Designs */
  async function dropFromBatch(id) {
    if (C.running) return;
    const i = batch.findIndex((b) => b.id === id);
    if (i < 0) return;
    if (id === C.savedId && liveLayers().length && C.title.trim()) await saveDesign(true);
    batch.splice(i, 1);
    if (id === C.savedId) {
      const next = batch[Math.min(i, batch.length - 1)];
      const step = C.step;
      if (next && await openDesign(next.id)) { C.step = Math.min(step, 4); UI.render(); return; }
      startFresh(); return;
    }
    UI.render();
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
    C.slot = G.slotKeys(T.rig, 'primary')[0] || keys[0];
    if (!C.link) { C.link = true; linkSlots(T); }
    if (!C.layers.some((l) => l.id === C.sel)) C.sel = C.layers.length ? C.layers[C.layers.length - 1].id : '';
    const views = G.previewOrder(chosenOrAll(T));
    if (!views.some((v) => v.id === C.pv)) C.pv = proView(views);
    const sel = () => C.layers.filter((l) => l.id === C.sel)[0];
    const P = () => placeOf(C.slot, C.sel);
    let size = T.tpl.slotSize(C.slot);
    const onCase = designMode === 'case';
    const cv = h('canvas'), pv = h('canvas', { width: 8, height: 10 }), ov = h('canvas', { class: 'ov' });
    const stage = h('div', { class: 'stage ' + (onCase ? 'onCase' : 'checker'), tabindex: '0' }, onCase ? pv : cv, ov);
    const hint = h('span', { class: 'hint' }, 'Drag to move · corners resize · the stem rotates · scroll to zoom · arrows nudge');
    let raf = 0, pvTimer = 0, pvFull = 0;
    const HGRAB = 15, HROT = 30;
    /* where the print slot sits in the preview, from the last render */
    let geom = (pvCache && pvCache.key === pvKey() && pvCache.boxes) || null;
    /* the preview shows the case, not the whole mockup canvas: cropped to the print slot plus a margin */
    const cropKey = () => T.rec.id + '|' + C.pv + '|' + C.slot;
    const fullCrop = { x: 0, y: 0, w: T.tpl.W, h: T.tpl.H };
    const crop = () => (onCase && cropCache[cropKey()]) || fullCrop;
    const learnCrop = () => {
      const q = slotQuad(); if (!q) return false;
      const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
      let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const pad = 0.07 * Math.max(x1 - x0, y1 - y0);
      x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(T.tpl.W, x1 + pad); y1 = Math.min(T.tpl.H, y1 + pad);
      const c = { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) }, o = cropCache[cropKey()];
      if (o && o.x === c.x && o.y === c.y && o.w === c.w && o.h === c.h) return false;
      cropCache[cropKey()] = c; return true;
    };
    /* draws a rendered mockup (at render scale sc) into the preview, cropped */
    const showPv = (out, sc) => {
      const c = crop();
      pv.width = Math.max(1, Math.round(c.w * sc)); pv.height = Math.max(1, Math.round(c.h * sc));
      pv.getContext('2d').drawImage(out, c.x * sc, c.y * sc, c.w * sc, c.h * sc, 0, 0, pv.width, pv.height);
    };
    function pvKey() { return [C.rev, C.pv, C.device, C.bg, C.slot].join('|'); }
    const slotQuad = () => {
      if (!geom) return null;
      const mine = geom.filter((b) => G.placeKey(T.rig, b.key) === C.slot);
      if (!mine.length) return null;
      const area = (q) => Math.abs((q[2] - q[0]) * (q[7] - q[1]) - (q[6] - q[0]) * (q[3] - q[1]));
      return mine.reduce((a, b) => (area(b.q) > area(a.q) ? b : a)).q;
    };
    /* slot units -> css px inside the stage */
    const toScreen = (sx, sy) => {
      const W = stage.clientWidth || 520;
      if (!onCase) {
        const k = W / (size.w * (1 + 2 * MARGIN)), m = MARGIN * size.w * k;
        return [sx * k + m, sy * k + m];
      }
      const q = slotQuad(); if (!q) return null;
      const c = crop(), u = sx / size.w, v = sy / size.h, k = W / c.w;
      const x = (1 - u) * (1 - v) * q[0] + u * (1 - v) * q[2] + u * v * q[4] + (1 - u) * v * q[6];
      const y = (1 - u) * (1 - v) * q[1] + u * (1 - v) * q[3] + u * v * q[5] + (1 - u) * v * q[7];
      return [(x - c.x) * k, (y - c.y) * k];
    };
    /* a css-px movement -> slot units (the slot's axes as they lie in the preview) */
    const toSlot = (dx, dy) => {
      const o = toScreen(0, 0), ux = toScreen(size.w, 0), vy = toScreen(0, size.h);
      if (!o || !ux || !vy) return [0, 0];
      const a = (ux[0] - o[0]) / size.w, c = (ux[1] - o[1]) / size.w, b = (vy[0] - o[0]) / size.h, d = (vy[1] - o[1]) / size.h;
      const det = a * d - b * c || 1;
      return [(d * dx - b * dy) / det, (-c * dx + a * dy) / det];
    };
    const cssPerSlot = () => { const o = toScreen(0, 0), u = toScreen(size.w, 0); return o && u ? Math.hypot(u[0] - o[0], u[1] - o[1]) / size.w : 1; };
    /* the selected layer's box on screen: centre, four corners, the rotate stem */
    const box = (Lx) => {
      const L = Lx || sel();
      if (!L || !L.img) return null;
      const p = placeOf(C.slot, L.id);
      const base = p.fit === 'contain' ? Math.min(size.w / L.img.width, size.h / L.img.height) : Math.max(size.w / L.img.width, size.h / L.img.height);
      const s2 = base * (p.scale || 1), hw = L.img.width * s2 / 2, hh = L.img.height * s2 / 2, r = (p.rot || 0) * Math.PI / 180;
      const cx = size.w / 2 + p.dx, cy = size.h / 2 + p.dy, cos = Math.cos(r), sin = Math.sin(r);
      const at2 = (x, y) => toScreen(cx + x * cos - y * sin, cy + x * sin + y * cos);
      const c = at2(0, 0); if (!c) return null;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((q) => at2(q[0] * hw, q[1] * hh));
      const top = at2(0, -hh), n = Math.hypot(top[0] - c[0], top[1] - c[1]) || 1;
      const stem = [top[0] + (top[0] - c[0]) / n * HROT, top[1] + (top[1] - c[1]) / n * HROT];
      return { c, corners, top, stem };
    };
    const drawOverlay = () => {
      const W = stage.clientWidth, H = stage.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!W || !H) return;
      ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr);
      const x = ov.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const p = P();
      if (!onCase) {
        /* centre guides on the flat print area */
        const a = toScreen(0, 0), z = toScreen(size.w, size.h);
        x.setLineDash([6, 6]); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1; x.beginPath();
        if (!p.dx) { x.moveTo((a[0] + z[0]) / 2, 0); x.lineTo((a[0] + z[0]) / 2, H); }
        if (!p.dy) { x.moveTo(0, (a[1] + z[1]) / 2); x.lineTo(W, (a[1] + z[1]) / 2); }
        x.stroke(); x.setLineDash([]);
      }
      const b = box(); if (!b) return;
      x.lineWidth = 1.25; x.strokeStyle = 'rgba(243,198,213,.95)';
      x.beginPath(); b.corners.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath(); x.stroke();
      x.beginPath(); x.moveTo(b.top[0], b.top[1]); x.lineTo(b.stem[0], b.stem[1]); x.stroke();
      const dot = (q) => { x.beginPath(); x.arc(q[0], q[1], 7, 0, Math.PI * 2); x.fillStyle = '#f3c6d5'; x.fill(); x.lineWidth = 1; x.strokeStyle = 'rgba(10,8,12,.85)'; x.stroke(); };
      b.corners.forEach(dot); dot(b.stem);
    };
    const drawStage = () => {
      if (onCase) return;
      const cssW = stage.clientWidth || 520, dpr = Math.min(2, window.devicePixelRatio || 1);
      const k = cssW * dpr / (size.w * (1 + 2 * MARGIN)), m = MARGIN * size.w * k, sw = size.w * k, sh = size.h * k;
      cv.width = Math.round(sw + 2 * m); cv.height = Math.round(sh + 2 * m);
      const x = cv.getContext('2d'), d = draft();
      const items = G.slotItems(d, C.slot);
      x.save(); x.globalAlpha = 0.2; x.translate(m, m);
      items.forEach((it) => { if (!it.img) return; const p = Object.assign({ fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, flipX: false }, it.place); const base = p.fit === 'contain' ? Math.min(size.w / it.img.width, size.h / it.img.height) : Math.max(size.w / it.img.width, size.h / it.img.height); const s2 = base * (p.scale || 1) * k; x.save(); x.translate((size.w / 2 + p.dx) * k, (size.h / 2 + p.dy) * k); x.rotate((p.rot || 0) * Math.PI / 180); if (p.flipX) x.scale(-1, 1); x.drawImage(it.img, -it.img.width * s2 / 2, -it.img.height * s2 / 2, it.img.width * s2, it.img.height * s2); x.restore(); });
      x.restore();
      x.clearRect(m, m, sw, sh);
      x.drawImage(E.makeDesignCanvas(size, items, k, { bg: C.slotBg[C.slot] || '', adj: C.designAdj }), m, m, sw, sh);
      x.lineWidth = Math.max(1, dpr); x.strokeStyle = 'rgba(255,255,255,.75)'; x.strokeRect(m, m, sw, sh);
    };
    /* while the hand moves the preview is drawn small (still with the Displace map and the
       lighting), then once at full sharpness when it stops; an unchanged design reuses the
       last picture, so a click that changes nothing redraws nothing */
    const drawPreview = (quick) => {
      if (!onCase) return;
      const v = views.filter((x) => x.id === C.pv)[0];
      if (!v) return;
      const key = pvKey();
      if (!quick && pvCache && pvCache.key === key && pvCache.w >= (stage.clientWidth || 0)) {
        geom = pvCache.boxes; showPv(pvCache.canvas, pvCache.sc); drawOverlay(); return;
      }
      const t = performance.now(), full = G.pvScale(T, (stage.clientWidth || 560) * T.tpl.W / crop().w), sc = quick ? Math.min(0.4, full) : full;
      const out = E.render(T.tpl, G.viewState(T, v, { slots: previewSlots(T, quick ? 0.45 : undefined), bg: C.bg, device: C.device }), { scale: sc });
      geom = (out.stats && out.stats.slotBoxes) || geom;
      if (learnCrop()) { fitStage(); if (!quick) { setTimeout(() => drawPreview(false), 0); } }
      showPv(out, sc);
      if (!quick) pvCache = { key, canvas: out, sc, boxes: geom, w: stage.clientWidth || 0 };
      drawOverlay();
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
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const t = performance.now(); drawStage(); drawOverlay(); perf('stage', t); });
      clearTimeout(pvTimer); pvTimer = setTimeout(() => drawPreview(true), onCase ? 16 : 40);
      clearTimeout(pvFull); pvFull = setTimeout(() => drawPreview(false), 420);
    };
    /* pointer: a handle resizes or rotates, otherwise the drag moves; two fingers pinch */
    const pts = new Map();
    let drag = null, pinch = null, handle = null;
    const at = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const hitTest = (e) => {
      const b = box(); if (!b) return null;
      const p = at(e);
      if (Math.hypot(p[0] - b.stem[0], p[1] - b.stem[1]) <= HGRAB) return { kind: 'rot', b };
      for (const c of b.corners) if (Math.hypot(p[0] - c[0], p[1] - c[1]) <= HGRAB) return { kind: 'scale', b };
      return null;
    };
    const dist = () => { const a = [...pts.values()]; return Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1; };
    /* a press on another layer's artwork picks that layer (the top one wins) */
    const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    let picked = false;
    stage.addEventListener('pointerdown', (e) => {
      stage.focus({ preventScroll: true });
      stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1 && !hitTest(e)) {
        const pt = at(e), cur = box();
        if (!(cur && inside(pt, cur.corners))) {
          const top = C.layers.slice().reverse().filter((L) => L.on !== false && L.id !== C.sel).find((L) => { const b = box(L); return b && inside(pt, b.corners); });
          if (top) { C.sel = top.id; picked = true; sync(); drawOverlay(); }
        }
      }
      if (pts.size === 1) {
        const hit = hitTest(e);
        if (hit) {
          const p = at(e);
          handle = Object.assign({}, hit, {
            scale0: P().scale, rot0: P().rot || 0,
            d0: Math.max(1, Math.hypot(p[0] - hit.b.c[0], p[1] - hit.b.c[1])),
            a0: Math.atan2(p[1] - hit.b.c[1], p[0] - hit.b.c[0]) * 180 / Math.PI
          });
          drag = null;
        } else drag = { x: e.clientX, y: e.clientY, dx: P().dx, dy: P().dy };
      }
      if (pts.size === 2) { pinch = { d: dist(), s: P().scale }; drag = null; handle = null; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) {
        const hit = hitTest(e);
        stage.style.cursor = hit ? (hit.kind === 'rot' ? 'grab' : 'nwse-resize') : '';
        return;
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { P().scale = clamp(pinch.s * dist() / pinch.d, 0.05, 8); return changed(); }
      if (handle) {
        const p = at(e), c = handle.b.c;
        if (handle.kind === 'scale') {
          P().scale = clamp(handle.scale0 * Math.hypot(p[0] - c[0], p[1] - c[1]) / handle.d0, 0.05, 8);
        } else {
          let r = handle.rot0 + (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI - handle.a0);
          if (e.shiftKey) r = Math.round(r / 15) * 15;
          r = ((r + 180) % 360 + 360) % 360 - 180;
          if (Math.abs(r) < 3) r = 0;
          P().rot = Math.round(r);
        }
        return changed();
      }
      if (!drag) return;
      const d = toSlot(e.clientX - drag.x, e.clientY - drag.y), snap = 6 / cssPerSlot();
      let dx = drag.dx + d[0], dy = drag.dy + d[1];
      if (Math.abs(dx) < snap) dx = 0;
      if (Math.abs(dy) < snap) dy = 0;
      P().dx = Math.round(dx); P().dy = Math.round(dy);
      changed();
    });
    const up = (e) => { pts.delete(e.pointerId); drag = null; pinch = null; handle = null; if (picked && !pts.size) { picked = false; UI.render(); } };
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
    const panelBody = h('div', { class: 'tabbody' });
    const drawPanel = () => {
      designTab = tab;
      panelBody.replaceChildren(
        tab === 'Move' ? transform
          : tab === 'Layer colour' ? adjustPanel(() => (sel() || { }).adj || defAdj(), () => { C.rev++; changed(); })
            : tab === 'GRL mark' ? markCard
              : adjustPanel(() => C.designAdj, () => { C.rev++; changed(); }));
    };
    if (['Move', 'Layer colour', 'Whole design', 'GRL mark'].indexOf(tab) < 0) tab = 'Move';
    const panelTabs = seg([['Move', 'Move'], ['Layer colour', 'Colour'], ['Whole design', 'Whole'], ['GRL mark', 'Mark']], tab, (t) => { tab = t; drawPanel(); });
    drawPanel();

    const left = h('div', { class: 'stagewrap' },
      h('div', { class: 'row between stagebar' },
        seg([['case', 'On the case'], ['flat', 'Print area']], designMode, (m) => { designMode = m; UI.render(); }),
        views.length > 1 ? UI.select(views.map((v) => [v.id, v.name]), C.pv, (id) => { C.pv = id; drawPreview(); }, 'in sm') : null),
      stage, hint);
    /* every print area follows the main one (C.link), so there is nothing to switch here */
    const right = h('aside', { class: 'rail dsg' },
      h('div', { class: 'card flat stack s' }, h('span', { class: 'lab' }, 'Layers'), layerRows,
        UI.dropZone('Add image', h('span', null, 'drop, click or paste'), addArt, { accept: 'image/*', multiple: true, small: true, paste: true })),
      h('div', { class: 'card flat stack s tabcard' }, panelTabs, panelBody),
      h('button', { class: 'btn pri wide', onclick: () => go(2) }, 'Choose the views'));

    const mine = ++gen;
    /* the case is as big as the column and the window allow */
    const fitStage = () => {
      const ar = onCase ? crop().w / crop().h : size.w / size.h;
      const main = stage.closest('.main');
      let room = window.innerHeight - 250;
      if (main && stage.isConnected) {
        const top = stage.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
        room = main.clientHeight - top - 56;
      }
      stage.style.maxWidth = Math.round(Math.max(260, Math.min(onCase ? 820 : 560, room * ar))) + 'px';
      /* the controls column ends where the window does; only its own body scrolls */
      if (main && right.isConnected && window.innerWidth > 1080) {
        const rt = right.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
        right.style.maxHeight = Math.max(320, main.clientHeight - rt - 24) + 'px';
      }
    };
    requestAnimationFrame(() => {
      if (mine !== gen) return;
      size = T.tpl.slotSize(C.slot); fitStage(); sync(); drawStage();
      if (onCase && pvCache && pvCache.key === pvKey()) { geom = pvCache.boxes; showPv(pvCache.canvas, pvCache.sc); drawOverlay(); if (pvCache.w < stage.clientWidth) setTimeout(() => drawPreview(false), 30); }
      else { drawOverlay(); setTimeout(() => { if (mine === gen) drawPreview(false); }, 0); }
    });
    const onResize = () => { if (!document.body.contains(stage)) return window.removeEventListener('resize', onResize); fitStage(); drawStage(); drawOverlay(); };
    window.addEventListener('resize', onResize);
    fitStage();
    return h('div', { class: 'split dsplit' }, left, right);
  }
  let designMode = 'case';
  let pvCache = null;
  const cropCache = {};
  let designTab = 'Move';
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
      const grid = h('div', { class: 'grid gauto vgrid' });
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
    const left = h('div', { class: 'stack' },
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
    /* one bar on top instead of a side column, so the cards get the whole width */
    const bar = h('div', { class: 'vbar' },
      h('span', { class: 'lab' }, 'Selected'), count,
      h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(all.map((v) => v.id)); UI.render(); } }, 'All'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(gal.map((v) => v.id)); UI.render(); } }, 'Gallery'),
        h('button', { class: 'btn sm ghost', onclick: () => { C.viewIds = new Set(mod.map((v) => v.id)); UI.render(); } }, 'Models')),
      rig.device.colors.length ? UI.select([['', 'Phone: auto']].concat(rig.device.colors.map((c) => [c, 'Phone: ' + c])), C.device || '', (c) => { C.device = c; C.result = null; UI.render(); }, 'in sm') : null,
      nxt);
    syncCount(); renderAll();
    return h('div', { class: 'stack s' }, bar, left);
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
    const descIn = h('textarea', { class: 'in mono', rows: '5', oninput: (e) => { C.descriptionHtml = e.target.value; C.descTouched = true; } });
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
    const tagsCard = h('div', { class: 'stack' },
        field('Case colour', tagField('colors', C.colors, () => { redraw(); refreshSeo(); }), 'The colour tag the Clear / colour filter reads.'),
        field('Design style', tagField('styles', C.styles, () => { redraw(); refreshSeo(); })),
        field('Collection', tagField('groups', C.groups, () => { redraw(); refreshSeo(); })),
        field('Extra tags', h('input', { class: 'in', placeholder: 'comma separated, optional', value: C.tags.join(', '), oninput: (e) => { C.tags = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }), 'Added to the product on top of the colour tag.'));
    const seoCard = h('div', { class: 'stack' },
        h('div', { class: 'serp' }, serpUrl, serpTitle, serpDesc),
        h('label', { class: 'field' }, h('span', { class: 'row between' }, 'Page title', c1), seoTitleIn),
        h('label', { class: 'field' }, h('span', { class: 'row between' }, 'Meta description', c2), seoDescIn),
        field('URL', handleIn, 'grlhood.in/products/<this>'),
        field('Description shown on the page', descIn, 'HTML. Written from the name, style and colour; edit it freely.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn sm ghost', onclick: () => { C.descTouched = false; C.descriptionHtml = buildDescription(T); descIn.value = C.descriptionHtml; toast('Description rewritten', 'ok'); } }, 'Rewrite description'),
          h('button', { class: 'btn sm ghost', onclick: () => { C.seoTouched = false; C.seoTitle = autoSeoTitle(); C.seoDescription = autoSeoDesc(); seoTitleIn.value = C.seoTitle; seoDescIn.value = C.seoDescription; count1(); count2(); } }, 'Rewrite title & meta')));
    let dtab = detailsTab;
    const dbody = h('div');
    const drawD = () => { detailsTab = dtab; dbody.replaceChildren(dtab === 'seo' ? seoCard : tagsCard); };
    drawD();
    const left = h('section', { class: 'card stack' },
      h('div', { class: 'row between wrap' }, seg([['tags', 'Tags & collections'], ['seo', 'Search & page']], dtab, (v) => { dtab = v; drawD(); }),
        h('span', { class: 'sub' }, 'Store filters · what Google shows')),
      dbody);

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

  let detailsTab = 'tags';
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
    const acts = h('div', { class: 'row', style: { gap: '10px' } },
      C.layers.length ? h('button', { class: 'btn', disabled: C.running, onclick: async () => { const id = await saveDesign(); if (id) { if (UI.designsReload) UI.designsReload(); UI.render(); } } }, C.savedId ? 'Save' : 'Save for later') : null,
      C.layers.length ? h('button', { class: 'btn ghost', onclick: () => { if (!C.running && confirm('Clear this product and start again?')) { batch = []; startFresh(); } } }, 'Start over') : null);
    /* the queue: every case open in this session, the one being edited lit up; + starts another */
    const list = batch.slice();
    if (C.layers.length && !list.some((b) => b.id === C.savedId)) list.push({ id: C.savedId || '', title: C.title.trim() || 'New case', cur: true });
    const strip = !C.layers.length && !batch.length ? null : h('div', { class: 'batchbar' },
      h('div', { class: 'bscroll', onwheel: (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } } }, list.map((b, i) => b.cur ? h('button', { class: 'bchip on', type: 'button', disabled: C.running },
        h('span', { class: 'bnum' }, String(i + 1)), h('span', { class: 'trunc' }, b.title)) : h('button', {
        class: 'bchip' + (b.id === C.savedId ? ' on' : ''), disabled: C.running, type: 'button',
        onclick: () => switchTo(b.id)
      }, h('span', { class: 'bnum' }, String(i + 1)), h('span', { class: 'trunc' }, b.title || 'Untitled'),
        h('span', { class: 'bx', role: 'button', title: 'Take out of this queue (it stays in Designs)', onclick: (e) => { e.stopPropagation(); dropFromBatch(b.id); } }, '×')))),
      list.length > 1 ? h('span', { class: 'bcount' }, (Math.max(0, list.findIndex((b) => b.cur || b.id === C.savedId)) + 1) + ' / ' + list.length) : null,
      h('button', { class: 'bchip add', disabled: C.running, type: 'button', title: 'Start another case', onclick: async (e) => {
        const btn = e.currentTarget; if (btn.disabled) return;
        btn.disabled = true; btn.textContent = '…';
        if (liveLayers().length && !C.title.trim()) C.title = 'Case ' + (batch.length + 1);
        if (liveLayers().length) noteBatch(await saveDesign(true), C.title.trim());
        const base = baseFrom(); startFresh(); Object.assign(C, base); UI.render();
      } }, '+'),
      list.length < 2 ? null : h('button', { class: 'btn sm pri', disabled: C.running, type: 'button', onclick: async () => {
        if (liveLayers().length && !C.title.trim()) C.title = 'Case ' + (batch.length + 1);
        if (liveLayers().length) noteBatch(await saveDesign(true), C.title.trim());
        if (UI.designsPublish) UI.designsPublish(batch.map((b) => b.id));
      } }, 'Publish all ' + list.length),
      acts);
    if (strip) requestAnimationFrame(() => { const on = strip.querySelector('.bchip.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    if (C.step === 0) return page('Case Creator', C.title ? C.title : 'One artwork in, a full product out.', null,
      strip, steps, body);
    /* past the artwork the header shrinks to one line, so the case gets the height */
    return h('div', { class: 'cpage' },
      h('div', { class: 'ctop' }, h('h2', { class: 'trunc' }, C.title || 'Untitled'), steps),
      strip, body);
  };
  const prevChange = UI.onTemplateChange;
  UI.onTemplateChange = () => { prevChange && prevChange(); C.place = {}; C.viewIds = null; C.slot = ''; C.pv = ''; C.result = null; C.plan = {}; };
})();
