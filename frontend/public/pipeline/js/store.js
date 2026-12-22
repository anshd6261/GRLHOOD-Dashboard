/* GRLHOOD Pipeline — data layer
   Local library (IndexedDB), the API client, cloud storage on Shopify Files,
   mockup rigging (slots, views, device colours) and the publish pipeline. */
(function (root) {
  'use strict';
  const E = root.GRLEngine;
  const G = (root.GRL = root.GRL || {});

  // ------------------------------------------------------------ helpers
  const uid = (p) => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const safe = (s) => String(s).replace(/[^\w\-]+/g, '_').slice(0, 70);
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const pad2 = (n) => String(n).padStart(2, '0');
  const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  const CASES = ['Double Armoured', 'Glass Case', 'Slim Snap Case', 'MagSafe Armoured'];
  /* store order: Double Armoured views, then Glass, Slim Snap, MagSafe */
  function caseRank(name) {
    const n = String(name).toLowerCase();
    if (n.includes('magsafe')) return 3;
    if (n.includes('glass')) return 1;
    if (n.includes('slim') || n.includes('snap')) return 2;
    if (n.includes('armour') || n.includes('armor')) return 0;
    return 8;
  }
  function caseOf(name) { const r = caseRank(name); return r === 8 ? 'Other' : CASES[r]; }
  function viewNum(name) { const m = String(name).match(/\d+/); return m ? +m[0] : 0; }

  // ----------------------------------------------------------- settings
  const DEFAULTS = {
    apiBase: '', passcode: '',
    templateHandle: 'template-case',
    slotPrimary: 'armoured design', slotSecondary: 'glass design',
    deviceGroup: 'device', bgLayer: 'BACKGROUND COLOR ELEMENT LINKED',
    maxWidth: 1200, minKB: 150, maxKB: 195, printQuality: 1,
    /* the GRL mark printed on every case: share of the slot width, and where its
       centre sits as a share of the slot, measured from the middle */
    mark: { on: true, w: 0.20, dx: 0, dy: 0.345, color: '#ffffff', blend: 'normal', opacity: 1 }
  };
  const settings = {
    get() {
      try {
        const s = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('grl_pipe_settings') || '{}'));
        s.mark = Object.assign({}, DEFAULTS.mark, s.mark || {});
        /* the first version capped images at 100-120 KB, well under what the store's own images weigh */
        if (+s.maxKB === 120 || +s.maxKB === 240 || +s.maxKB === 130) { s.minKB = DEFAULTS.minKB; s.maxKB = DEFAULTS.maxKB; }
        if (+s.maxWidth === 1080) s.maxWidth = DEFAULTS.maxWidth;
        return s;
      } catch (e) { return Object.assign({}, DEFAULTS); }
    },
    set(patch) { const s = Object.assign(this.get(), patch); try { localStorage.setItem('grl_pipe_settings', JSON.stringify(s)); } catch (e) { } return s; }
  };
  const log = {
    list() { try { return JSON.parse(localStorage.getItem('grl_pipe_log') || '[]'); } catch (e) { return []; } },
    add(kind, text) {
      const l = this.list(); l.unshift({ t: Date.now(), kind, text });
      try { localStorage.setItem('grl_pipe_log', JSON.stringify(l.slice(0, 60))); } catch (e) { }
    }
  };

  // ---------------------------------------------------------- IndexedDB
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('grl-pipeline', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('templates')) d.createObjectStore('templates', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('images')) d.createObjectStore('images');
        if (!d.objectStoreNames.contains('drafts')) d.createObjectStore('drafts', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      let out;
      const rq = fn(s);
      if (rq && 'onsuccess' in rq) rq.onsuccess = () => { out = rq.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const idb = {
    get: (s, k) => tx(s, 'readonly', (o) => o.get(k)),
    all: (s) => tx(s, 'readonly', (o) => o.getAll()),
    put: (s, v, k) => tx(s, 'readwrite', (o) => (k === undefined ? o.put(v) : o.put(v, k))),
    del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)),
    has: async (s, k) => (await tx(s, 'readonly', (o) => o.count(k))) > 0,
    async delPrefix(s, prefix) {
      const d = await db();
      return new Promise((res, rej) => {
        const t = d.transaction(s, 'readwrite');
        t.objectStore(s).delete(IDBKeyRange.bound(prefix, prefix + '￿'));
        t.oncomplete = () => res(); t.onerror = () => rej(t.error);
      });
    }
  };

  /* Saved designs: a product built in the Creator but not published yet.
     The editable state is JSON; each layer's artwork is a PNG beside it. */
  const designs = {
    async list() { return (await idb.all('drafts')).sort((a, b) => b.updatedAt - a.updatedAt); },
    get: (id) => idb.get('drafts', id),
    async put(rec) { rec.updatedAt = Date.now(); await idb.put('drafts', rec); return rec; },
    async remove(id) { await idb.del('drafts', id); await idb.delPrefix('images', 'D:' + id + '/'); },
    art: {
      put: (id, k, blob) => idb.put('images', blob, 'D:' + id + '/' + k),
      get: (id, k) => idb.get('images', 'D:' + id + '/' + k),
      has: (id, k) => idb.has('images', 'D:' + id + '/' + k)
    }
  };

  // ---------------------------------------------------------------- API
  const api = {
    base() { return (settings.get().apiBase || '').replace(/\/+$/, ''); },
    /* a dropped connection is not an answer, so these are safe to send again */
    retriable(method, path) {
      return method === 'GET' || /^\/(staged|state|status|products|files$|product\/media$|product\/create$|product\/details$|product\/heroes$|dropbox\/token$)/.test(path);
    },
    async call(method, path, body) {
      const s = settings.get();
      const tries = this.retriable(method, path) ? 3 : 1;
      let r, lastErr = null;
      for (let n = 0; n < tries; n++) {
        if (n) await new Promise((ok) => setTimeout(ok, 1500 * n));
        try {
          r = await fetch(this.base() + '/api/pipeline' + path, {
            method,
            headers: Object.assign({ 'x-pipeline-key': s.passcode || '' }, body ? { 'Content-Type': 'application/json' } : {}),
            body: body ? JSON.stringify(body) : undefined
          });
          lastErr = null;
          break;
        } catch (e) { lastErr = e; }
      }
      if (lastErr) { const err = new Error('Cannot reach the pipeline server'); err.offline = true; throw err; }
      let j = null;
      try { j = await r.json(); } catch (e) { j = null; }
      if (!r.ok || !j || j.ok === false) {
        const err = new Error((j && j.error) || ('Server answered ' + r.status));
        err.status = r.status; err.offline = r.status === 404 || !j;
        throw err;
      }
      return j;
    },
    /* an image the user pasted as a link: the server fetches it, since the
       browser is not allowed to read most other sites' images */
    async imageFromUrl(url) {
      const j = await this.post('/image', { url });
      const bin = atob(j.data), buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      return new File([buf], j.name, { type: j.type });
    },
    get(p) { return this.call('GET', p); },
    post(p, b) { return this.call('POST', p, b || {}); },
    put(p, b) { return this.call('PUT', p, b || {}); },
    /* uploads blobs straight to Shopify's staged storage; returns their resource URLs */
    async stage(files, resource, onProgress) {
      const j = await this.post('/staged', {
        files: files.map((f) => ({ filename: f.name, mimeType: f.blob.type || 'application/octet-stream', fileSize: f.blob.size, resource: resource || 'FILE' }))
      });
      const urls = new Array(files.length);
      let done = 0, next = 0;
      const worker = async () => {
        for (;;) {
          const i = next++;
          if (i >= files.length) return;
          const t = j.targets[i], form = new FormData();
          t.parameters.forEach((p) => form.append(p.name, p.value));
          form.append('file', files[i].blob, files[i].name);
          let up = null, err = null;
          for (let n = 0; n < 3; n++) {
            if (n) await new Promise((ok) => setTimeout(ok, 700 * n));
            try { up = await fetch(t.url, { method: 'POST', body: form }); err = null; if (up.ok || up.status === 201) break; }
            catch (e) { err = e; up = null; }
          }
          if (err) throw new Error('Upload of ' + files[i].name + ' was cut off');
          if (!up.ok && up.status !== 201) throw new Error('Upload of ' + files[i].name + ' failed (' + up.status + ')');
          urls[i] = t.resourceUrl;
          done++;
          if (onProgress) onProgress(done, files.length);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      return urls;
    },
    /* stage + register as Shopify Files; returns [{id,url}] */
    async saveFiles(files, onProgress) {
      const urls = await this.stage(files, 'FILE', onProgress);
      const j = await this.post('/files', { wait: false, files: files.map((f, i) => ({ resourceUrl: urls[i], filename: f.name, contentType: 'FILE' })) });
      if (j.files) {   /* an older server waits itself */
        const bad = j.files.filter((f) => f.status !== 'READY' || !f.url);
        if (bad.length) throw new Error('Shopify did not finish processing ' + bad.length + ' file(s)');
        return j.files;
      }
      /* short status checks, each one safe to repeat, until Shopify has every file */
      const started = Date.now();
      let list = [];
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 1500));
        try { list = (await this.get('/files/status?ids=' + encodeURIComponent(j.ids.join(',')))).files; }
        catch (e) { if (!e.offline || Date.now() - started > 240000) throw e; continue; }
        if (list.some((f) => f.status === 'FAILED')) throw new Error('Shopify could not process ' + list.filter((f) => f.status === 'FAILED').length + ' file(s)');
        if (list.length === j.ids.length && list.every((f) => f.status === 'READY' && f.url)) return list;
        if (Date.now() - started > 240000) throw new Error('Shopify did not finish processing the files in 4 minutes');
      }
    }
  };

  // -------------------------------------------------------- mockup rig
  /* works out slots, views, device colours and background layers from a manifest */
  function autoRig(manifest, old) {
    const s = settings.get();
    const rig = { v: 1, slots: {}, views: [], device: { groups: [], colors: [], selected: '' }, bg: { layers: [], color: '' }, fidelity: {} };
    const so = manifest.smartObjects || {};
    let primaryTaken = false;
    for (const uid_ in so) {
      const e = so[uid_], n = norm(e.name);
      let role = 'static';
      if (n.includes(norm(s.slotSecondary))) role = 'secondary';
      else if (n.includes(norm(s.slotPrimary)) && !primaryTaken) { role = 'primary'; primaryTaken = true; }
      else if (n.includes('design')) { role = primaryTaken ? 'secondary' : 'primary'; primaryTaken = true; }
      rig.slots[e.key] = { role, label: e.name };
    }
    /* two smart objects with the same name and size hold the same artwork (the new
       model mockups use a copy of the main design slot): they share one placement */
    const sizeOf = (e) => { if (e.w && e.h) return e.w + 'x' + e.h; const l = (e.layers || []).map((i) => manifest.layers.filter((x) => x.id === i)[0]).filter((x) => x && x.so && x.so.size)[0]; return l ? Math.round(l.so.size[0]) + 'x' + Math.round(l.so.size[1]) : ''; };
    const firstBy = {};
    Object.keys(so).map((u) => so[u]).sort((p, q) => (q.layers || []).length - (p.layers || []).length).forEach((e) => {
      const slot = rig.slots[e.key];
      if (!norm(e.name).includes('design')) return;
      const sig = norm(e.name).replace(/\b(copy|\d+)\b/g, '').replace(/\s+/g, ' ').trim() + '|' + sizeOf(e);
      if (firstBy[sig]) { slot.same = firstBy[sig]; slot.role = rig.slots[firstBy[sig]].role; }
      else { firstBy[sig] = e.key; if (slot.role === 'static') slot.role = 'secondary'; }
    });
    for (const k in rig.slots) if (!rig.slots[k].same && rig.slots[k].role === 'secondary' && !Object.keys(rig.slots).some((o) => rig.slots[o].role === 'primary')) rig.slots[k].role = 'primary';
    const byId = new Map(manifest.layers.map((l) => [l.id, l]));
    for (const l of manifest.layers) {
      if (l.kind === 'group' && new RegExp('^' + s.deviceGroup + '( colou?rs?)?$', 'i').test(String(l.name).trim())) {
        rig.device.groups.push(l.id);
        for (const c of l.children || []) {
          const ch = byId.get(c);
          if (ch && ch.kind === 'group' && rig.device.colors.indexOf(ch.name) < 0) rig.device.colors.push(ch.name);
        }
      }
      if (norm(l.name) === norm(s.bgLayer) && l.raw && E.solidFillOf(l)) {
        rig.bg.layers.push(l.id);
        if (!rig.bg.color) rig.bg.color = E.solidFillOf(l).color;
      }
    }
    const comps = manifest.comps || [];
    comps.forEach((c, i) => {
      rig.views.push({
        id: 'c' + i, name: c.name, case: caseOf(c.name), num: viewNum(c.name), on: true, kind: 'main', group: '', auto: /auto-setup/i.test(c.comment || ''),
        vis: c.vis || {}, moved: c.moved || {}, look: c.look || {}, ref: c.ref || '', source: 'comp'
      });
    });
    if (!comps.length) {
      const vis = {}; manifest.layers.forEach((l) => { vis[l.id] = l.visible ? 1 : 0; });
      rig.views.push({ id: 'base', name: 'Document', case: 'Other', num: 1, on: true, kind: 'main', group: '', vis, moved: {}, look: {}, ref: (manifest.base && manifest.base.ref) || '', source: 'base' });
    }
    /* The old plugin added its own "auto-setup" comps next to the hand-made ones, and some
       of those are empty or half built. A hand-made comp wins for its case type and number;
       an auto-setup comp starts switched on only where there is no hand-made one. */
    const hand = new Set(rig.views.filter((v) => !v.auto).map((v) => v.case + '#' + v.num));
    rig.views.forEach((v) => { if (v.auto && hand.has(v.case + '#' + v.num)) v.on = false; });
    detectModelViews(manifest, rig).forEach((v) => { rig.views.push(v); });
    if (old) {
      /* keep what the user set up when a mockup is re-imported */
      for (const k in rig.slots) if (old.slots && old.slots[k] && !rig.slots[k].same) rig.slots[k].role = old.slots[k].role;
      for (const k in rig.slots) if (rig.slots[k].same) rig.slots[k].role = rig.slots[rig.slots[k].same].role;
      const prev = new Map((old.views || []).map((v) => [v.name, v]));
      rig.views.forEach((v) => { const p = prev.get(v.name); if (p) { v.on = p.on; v.kind = p.kind; v.group = p.group; v.case = p.case; } });
      const live = new Set(manifest.layers.map((l) => String(l.id)));
      (old.views || []).filter((v) => v.source === 'custom').forEach((v) => {
        /* a custom view only survives a re-import for the layers that still exist */
        const vis = {}; for (const k in v.vis) if (live.has(String(k))) vis[k] = v.vis[k];
        manifest.layers.forEach((l) => { if (vis[l.id] === undefined) vis[l.id] = l.visible ? 1 : 0; });
        rig.views.push(Object.assign({}, v, { vis }));
      });
      if (old.device && old.device.selected) rig.device.selected = old.device.selected;
    }
    return rig;
  }
  /* Every phone model the storefront can show, and the mockup that makes its image.
     `main` models have no mockup of their own: they use the main armoured views
     that every product already has. */
  const MODEL_GROUPS = [
    { key: '17p-18p', label: 'iPhone 17 Pro / 18 Pro (and Max)', test: /\b17\b.*\b18/ },
    { key: 'duo', label: 'iPhone Duo', test: /\bduo\b/ },
    { key: '16-17e', label: 'iPhone 16e / 17e', test: /\b16\b.*\b17e\b|\b16e\b/ },
    { key: '16-17', label: 'iPhone 16 / 17', test: /\b16\b.*\b17\b/ },
    { key: '11-12-pro', label: 'iPhone 11 Pro / 12 Pro', test: /\b11\b.*\b12\b.*\bpro\b/ },
    { key: '11-12', label: 'iPhone 11 / 12', test: /\b11\b.*\b12\b/ },
    { key: '14-15-plus', label: 'iPhone 14 Plus / 15 Plus', test: /\b14\b.*\b15\b.*\bplus\b/ },
    { key: '13-14-15', label: 'iPhone 13 / 14 / 15', test: /\b13\b.*\b14\b.*\b15\b|\b14\b.*\b15\b.*\b13\b/ },
    { key: 'air', label: 'iPhone Air', test: /\bair\b/ }
  ];
  /* image groups the live theme's product gallery understands today */
  /* image order of the model views: the four groups older products already carry keep
     their numbers (901-904), the newer phones follow */
  const LIVE_MODEL_GROUPS = ['16-17', '17p-18p', 'duo-1', 'duo-2', '16-17e', 'air', '14-15-plus', '13-14-15', '11-12-pro', '11-12'];
  const MAIN_MOCKUP_MODELS = ['iPhone 13 Pro', 'iPhone 14 Pro', 'iPhone 15 Pro', 'iPhone 16 Pro'];
  function modelKeyOf(name) {
    const n = norm(name);
    for (const g of MODEL_GROUPS) if (g.test.test(n)) return g.key;
    return n.replace(/\biphone\b/g, '').trim().replace(/\s+/g, '-');
  }
  /* The model mockups: inside the top-level "Armoured" group, every group named
     after a phone ("iPhone 16 / 17", "iPhone Air", "iPhone Duo" with its views…).
     Each becomes a ready-made view tagged with its storefront key. When the
     add-on package was imported, the exact Photoshop staging and Photoshop's own
     render of each model come from there. */
  function detectModelViews(manifest, rig) {
    const byId = new Map(manifest.layers.map((l) => [l.id, l]));
    const kids = (l) => (l.children || []).map((c) => byId.get(c)).filter(Boolean);
    const roots = (manifest.root || []).map((i) => byId.get(i)).filter(Boolean);
    const arm = roots.filter((l) => l.kind === 'group' && /armou?r/.test(norm(l.name)) && !norm(l.name).includes('magsafe'))[0];
    if (!arm) return [];
    const ak = kids(arm);
    const models = ak.filter((l) => l.kind === 'group' && /\b(iphone|duo|galaxy|pixel)\b/.test(norm(l.name)));
    if (!models.length) return [];
    const light = ak.filter((l) => l.kind === 'group' && norm(l.name) === 'lighting')[0];
    const bgCopy = ak.filter((l) => norm(l.name).includes('group 23'))[0];
    const bg = new Set(rig.bg.layers);
    const refs = manifest.modelRefs || [];
    const all = (l, vis) => { kids(l).forEach((c) => { vis[c.id] = 1; all(c, vis); }); };
    const stage = (model) => {
      const vis = {};
      manifest.layers.forEach((l) => { vis[l.id] = l.visible ? 1 : 0; });
      roots.forEach((l) => { vis[l.id] = l.id === arm.id || bg.has(l.id) ? 1 : 0; });
      ak.forEach((l) => { vis[l.id] = (light && l.id === light.id) || (bgCopy && l.id === bgCopy.id) || l.id === model.id ? 1 : 0; });
      if (light) kids(light).forEach((c) => { vis[c.id] = 1; });
      return vis;
    };
    const out = [];
    const push = (key, name, vis, ref) => out.push({
      id: 'model-' + key, name, case: 'Double Armoured', num: out.length + 1, on: true, kind: 'model', group: key,
      vis, moved: {}, look: {}, ref: ref ? ref.ref : '', refVis: ref ? ref.vis : null, source: 'auto'
    });
    models.forEach((mg) => {
      const key = modelKeyOf(mg.name);
      const sub = kids(mg).filter((l) => l.kind === 'group' && /\bview\b/.test(norm(l.name)));
      if (key === 'duo' || sub.length > 1) {
        const dk = sub.length ? sub : kids(mg).filter((l) => l.kind === 'group');
        const numOf = (k) => { const m = norm(k.name).match(/\b(\d+)\b/); return m ? +m[1] : 99; };
        dk.slice().sort((p, q) => numOf(p) - numOf(q)).forEach((v, i) => {
          const ref = refs.filter((r) => r.viewId === v.id)[0];
          const vis = stage(mg);
          kids(mg).forEach((c) => { vis[c.id] = c.id === v.id ? 1 : 0; });
          if (ref) { for (const id in ref.vis) if (byId.get(+id) && byId.get(+id).parent === v.id) vis[id] = ref.vis[id] ? 1 : 0; }
          else all(v, vis);
          push(key + '-' + (i + 1), mg.name + ' ' + v.name, vis, ref);
        });
        return;
      }
      const ref = refs.filter((r) => r.modelId === mg.id && !r.viewId)[0];
      const vis = stage(mg);
      /* neutral base image for the phone-colour overlay: camera shadow + the silver panel */
      const cam = kids(mg).filter((l) => l.kind === 'group' && norm(l.name).includes('camera'))[0];
      let neutral = false;
      if (cam) kids(cam).forEach((c) => { const n = norm(c.name), on = n.includes('shadow') || n.includes('silver') ? 1 : 0; if (vis[c.id] !== on) neutral = true; vis[c.id] = on; });
      push(key, mg.name, vis, ref);
      /* Photoshop's render shows whichever panel was on top, so it is only a fair
         reference for the staging it was made with */
      if (neutral && ref) out[out.length - 1].refStage = Object.assign({}, vis, ref.vis);
    });
    return out;
  }
  /* Folds a GRL_ADDON package (addon.json) into an extract manifest:
     Displace filter settings, Photoshop's render of each model, and the contents of
     the design slot the main script could not open. `has(path)` says which files
     were supplied; maps are matched to models by file name. */
  function mergeAddon(manifest, addon, has) {
    const out = { filters: 0, maps: 0, refs: 0, slots: 0, noMap: [] };
    if (!addon || addon.format !== 'grl-extract-addon') return out;
    const byId = new Map(manifest.layers.map((l) => [l.id, l]));
    const val = (o) => { while (o && typeof o === 'object' && '_value' in o) o = o._value; return o; };
    for (const f of addon.filters || []) {
      const L = byId.get(f.layer);
      if (!L || !L.so) continue;
      const d = (f.filterFX || []).filter((e) => e && e.filter && e.filter._obj === 'displace')[0];
      if (!d) continue;
      const par = byId.get(L.parent), gp = par && byId.get(par.parent);
      let key = modelKeyOf(par ? par.name : '');
      if (par && /\bview\b/.test(norm(par.name)) && gp) { const m = norm(par.name).match(/\b(\d+)\b/); key = modelKeyOf(gp.name) + '-' + (m ? m[1] : 1); }
      const map = 'dmap/' + key + '.png';
      L.so.displace = {
        h: +d.filter.horizontalScale || 0, v: +d.filter.verticalScale || 0, enabled: d.enabled !== false,
        fit: val(d.filter.displacementMap) || 'stretchToFit', edge: val(d.filter.undefinedArea) || 'repeatEdgePixels', map, model: key
      };
      out.filters++;
      if (!has || has(map)) out.maps++; else out.noMap.push(key);
    }
    manifest.modelRefs = (addon.refs || []).map((r) => ({ model: r.model, modelId: r.modelId, view: r.view || '', viewId: r.viewId || 0, ref: 'addon/' + r.file, vis: r.vis || {} }));
    out.refs = manifest.modelRefs.length;
    for (const sm of addon.smartObjects || []) {
      /* a linked smart object reports a different id from inside: match by layer too */
      const all = manifest.smartObjects || {};
      const e = all[sm.uid] || Object.keys(all).map((u) => all[u]).filter((x) => (x.layers || []).indexOf(sm.layer) >= 0)[0];
      if (!e || !sm.file || sm.skipped) continue;
      e.img = 'addon/' + sm.file; e.w = sm.w; e.h = sm.h; e.res = sm.res || e.res; delete e.skipped;
      out.slots++;
    }
    manifest.addon = { version: addon.version, script: addon.script, exportedAt: addon.exportedAt };
    return out;
  }
  /* a fresh extract of the same PSD keeps the add-on data of the previous import */
  function carryAddon(from, to) {
    const src = new Map(from.layers.map((l) => [l.id, l])), all = to.smartObjects || {};
    to.layers.forEach((l) => { const o = src.get(l.id); if (o && o.so && o.so.displace && l.so && !l.so.displace) l.so.displace = o.so.displace; });
    for (const u in from.smartObjects || {}) { const o = from.smartObjects[u], e = all[u]; if (e && !e.img && o.img && o.img.indexOf('addon/') === 0) { e.img = o.img; e.w = o.w; e.h = o.h; e.res = o.res; delete e.skipped; } }
    to.modelRefs = from.modelRefs || []; to.addon = from.addon;
  }
  function sortedViews(rig, onlyOn) {
    /* model images keep the store's order: 16-17, 17p-18p, duo-1, duo-2, then the rest */
    const mrank = (v) => { const i = LIVE_MODEL_GROUPS.indexOf(v.group); return i < 0 ? 99 : i; };
    return rig.views.filter((v) => !onlyOn || v.on).slice().sort((a, b) =>
      (a.kind === 'model') - (b.kind === 'model') || (a.kind === 'model' ? mrank(a) - mrank(b) : caseRank(a.case) - caseRank(b.case) || a.num - b.num));
  }
  /* the order every preview uses: the iPhone 17 Pro mockup first, the other phone models
     newest to oldest, then the gallery views (the 13 Pro to 16 Pro mockup). Publishing keeps
     sortedViews' order, which is the store's image order. */
  const PREVIEW_MODEL_ORDER = ['17p-18p', 'duo-1', 'duo-2', 'duo', 'air', '16-17', '16-17e', '14-15-plus', '13-14-15', '11-12-pro', '11-12'];
  function previewOrder(views) {
    const r = (v) => { if (v.kind !== 'model') return 100; const i = PREVIEW_MODEL_ORDER.indexOf(v.group); return i < 0 ? 50 : i; };
    return (views || []).map((v, i) => [v, i]).sort((a, b) => r(a[0]) - r(b[0]) || a[1] - b[1]).map((x) => x[0]);
  }
  /* engine state for one view */
  /* The 16 / 17 and 17 Pro / 18 Pro mockups let the print run over the black side buttons.
     A see-through picture with only the buttons is laid over the finished view (same frame, any size). */
  const BUTTONS = {};
  const buttonsReady = Promise.all(['16-17', '17p-18p'].map((g) => new Promise((res) => {
    const i = new Image();
    i.onload = () => { BUTTONS[g] = i; res(); };
    i.onerror = () => res();
    i.src = 'img/buttons-' + g + '.png';
  })));
  const buttonsFor = (view) => (view.kind === 'model' && BUTTONS[view.group]) || null;
  function viewState(T, view, opt) {
    const o = opt || {}, rig = T.rig, tpl = T.tpl;
    const vis = Object.assign({}, view.vis);
    /* Glass and Slim Snap views show a black phone unless a colour was picked for this product */
    const blackPhone = /glass|snap/i.test(view.case || '') ? rig.device.colors.filter((c) => /black/i.test(c))[0] : '';
    const dev = o.device || blackPhone || rig.device.selected;
    if (dev) {
      for (const gidd of rig.device.groups) {
        const g = tpl.layer(gidd);
        const kids = (g.children || []).map((c) => tpl.layer(c)).filter((c) => c && c.kind === 'group');
        /* colours are stacked: the bottom group is the body every colour sits on.
           Show the picked one, hide the ones above it, leave the ones below alone. */
        const at = kids.findIndex((k) => k.name === dev);
        if (at >= 0) kids.forEach((k, n) => { if (n < at) vis[k.id] = 0; else if (n === at) vis[k.id] = 1; });
      }
    }
    const colors = {};
    if (o.bg) rig.bg.layers.forEach((id) => { colors[id] = o.bg; });
    const slots = view.kind === 'model' ? nudgedSlots(T, o.slots || {}) : (o.slots || {});
    /* model mockups get a 24 px bleed so the print reaches the case edge (see bleedCanvas) */
    return { vis, moved: view.moved || {}, look: view.look || {}, slots, colors, cache: o.cache || null, bleed: view.kind === 'model' ? 24 : 0, emboss: isFirstMagSafe(T, view) ? 'magsafe' : '', over: buttonsFor(view) };
  }
  /* preview scale: a preview shown cssW px wide is drawn at the screen's pixel density (up to 2x),
     so it is sharp on a Retina screen; never above the mockup's own size */
  function pvScale(T, cssW) {
    const dpr = Math.min(2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    return Math.min(1, cssW * dpr / T.tpl.W);
  }
  /* the first picture of the MagSafe case gets the moulded ring (see GRLEngine embossMagSafe) */
  function isFirstMagSafe(T, view) {
    if (view.kind === 'model' || view.case !== 'MagSafe Armoured') return false;
    const ms = T.rig.views.filter((v) => v.on && v.kind !== 'model' && v.case === 'MagSafe Armoured');
    if (!ms.length) return false;
    const first = ms.reduce((a, b) => (b.num < a.num ? b : a));
    return first.id === view.id;
  }
  /* The phone-model mockups sit the design a little left of the case. In Photoshop the fix is
     moving the design 40 px right inside the smart object (Shift+Right x4 in the 2000 px print),
     so model views get the print shifted that much; the main, Glass and Snap views are left alone.
     The strip uncovered on the left is the print's edge mirrored, so nothing turns see-through. */
  const MODEL_PRINT_NUDGE = 40;
  const NUDGED = new WeakMap();
  function nudgedSlots(T, slots) {
    const out = {};
    for (const k in slots) {
      const c = slots[k];
      const full = T.tpl.slotSize(k);
      if (!c || !c.width || !full || !MODEL_PRINT_NUDGE) { out[k] = c; continue; }
      const hit = NUDGED.get(c);
      if (hit && hit.v === c._v) { out[k] = hit.c; continue; }
      const dx = Math.round(MODEL_PRINT_NUDGE * c.width / full.w);
      const n = document.createElement('canvas'); n.width = c.width; n.height = c.height;
      const x = n.getContext('2d');
      x.drawImage(c, dx, 0);
      /* the uncovered strip gets the print's own first columns mirrored, so a pattern carries on
         without a seam (repeating one edge column smeared stripes into short bars) */
      if (dx > 0) { x.save(); x.translate(dx, 0); x.scale(-1, 1); x.drawImage(c, 0, 0, dx, c.height, 0, 0, dx, c.height); x.restore(); }
      n._v = (c._v == null ? 0 : c._v) + ':n' + dx;
      NUDGED.set(c, { v: c._v, c: n });
      out[k] = n;
    }
    return out;
  }
  /* slot canvases showing the mockup's own placeholder art */
  function placeholderSlots(T) {
    const out = {};
    for (const k in T.rig.slots) {
      if (T.rig.slots[k].role === 'static') continue;
      const e = T.tpl.soByKey[k], im = e && T.tpl.img(e.img);
      if (im) out[k] = im;
    }
    return out;
  }
  /* the slots a person places artwork in (copies of a slot follow the original) */
  function slotKeys(rig, role) { return Object.keys(rig.slots).filter((k) => !rig.slots[k].same && (role ? rig.slots[k].role === role : rig.slots[k].role !== 'static')); }
  /* every smart object that receives artwork when a view is rendered */
  function renderSlotKeys(rig) { return Object.keys(rig.slots).filter((k) => rig.slots[k].role !== 'static'); }
  const placeKey = (rig, k) => (rig.slots[k] && rig.slots[k].same) || k;

  /* Sorts a drop into one package. A drop may hold the GRL_EXTRACT folder, the
     GRL_ADDON folder and a folder of displacement maps (PNG / JPG), together or
     one at a time. Returns Map(path -> Blob) with the add-on under addon/ and each
     map under dmap/<model key>.png. */
  function gatherPackage(map) {
    const shortest = (re) => { let p = null; for (const k of map.keys()) { const m = k.match(re); if (m && (p === null || k.length - m[0].length < p.length)) p = k.slice(0, k.length - m[0].length + (m[1] ? m[1].length : 0)); } return p; };
    const root = shortest(/(^|\/)manifest\.json$/), ap = shortest(/(^|\/)addon\.json$/);
    const out = new Map();
    for (const [k, v] of map) {
      if (root !== null && k.indexOf(root) === 0) out.set(k.slice(root.length), v);
      if (ap !== null && k.indexOf(ap) === 0) out.set('addon/' + k.slice(ap.length), v);
    }
    /* displacement maps: any loose image named after a phone. Files that sit outside the
       extract and add-on folders count even when "displace" is not in the name. */
    const inside = (k) => (root && k.indexOf(root) === 0) || (ap && k.indexOf(ap) === 0);
    for (const [k, v] of map) {
      if (!/\.(png|jpe?g|webp)$/i.test(k)) continue;
      if (!/displac|dispalc|dmap/i.test(k) && (inside(k) || (root === '' || ap === ''))) continue;
      if (/(^|\/)(layers|masks|so|comps|refs)\//.test(k)) continue;
      const base = k.split('/').pop().replace(/\.[^.]+$/, '');
      if (/^(11-12|11-12-pro|14-15-plus|13-14-15|air|16-17e?|17p-18p|duo-\d)$/.test(base)) { out.set('dmap/' + base + '.png', v); continue; }
      const n = norm(base).replace(/\b(displacement|displace|dispalce|dispalcement|map|maps)\b/g, ' ');
      let key = modelKeyOf(n);
      if (key === 'duo') { const m = n.match(/\bview (\d)\b/); key = 'duo-' + (m ? m[1] : 1); }
      if (key) out.set('dmap/' + key + '.png', v);
    }
    return { files: out, hasManifest: root !== null, hasAddon: ap !== null, maps: [...out.keys()].filter((k) => k.indexOf('dmap/') === 0).length };
  }

  // ------------------------------------------------------------ library
  const lib = {
    async list() { return (await idb.all('templates')).sort((a, b) => b.updatedAt - a.updatedAt); },
    async save(rec) { rec.updatedAt = Date.now(); await idb.put('templates', rec); return rec; },
    async remove(id) { await idb.del('templates', id); await idb.delPrefix('images', id + '/'); },
    /* files: Map(relativePath -> Blob); must contain manifest.json */
    async importPackage(files, onProgress) {
      const mf = files.get('manifest.json');
      if (!mf) throw new Error('manifest.json not found. Drop the whole GRL_EXTRACT folder.');
      let manifest;
      try { manifest = JSON.parse(await mf.text()); } catch (e) { throw new Error('manifest.json is not valid JSON'); }
      if (manifest.format !== 'grl-extract') throw new Error('This is not a GRLHOOD Extract package');
      const name = String(manifest.doc.name || 'Mockup').replace(/\.[^.]+$/, '');
      const existing = (await idb.all('templates')).filter((t) => t.name === name)[0];
      const id = existing ? existing.id : uid('m');
      /* the add-on (filter settings, model renders, slot contents) may come with the
         package or be dropped later; a re-import keeps what was merged before */
      const keep = new Map();
      if (files.has('addon/addon.json')) {
        let addon; try { addon = JSON.parse(await files.get('addon/addon.json').text()); } catch (e) { throw new Error('addon.json is not valid JSON'); }
        mergeAddon(manifest, addon, null);
      } else if (existing && existing.manifest && existing.manifest.addon) {
        carryAddon(existing.manifest, manifest);
      }
      const probe = new E.Template(manifest, new Map());
      if (existing) for (const p of probe.paths()) if (!files.has(p) && /^(addon|dmap)\//.test(p)) { const b = await idb.get('images', id + '/' + p); if (b) keep.set(p, b); }
      for (const [k, v] of keep) files.set(k, v);
      const paths = probe.paths();
      const missing = paths.filter((p) => !files.has(p));
      if (existing) await idb.delPrefix('images', id + '/');
      let n = 0;
      for (const p of paths) {
        if (files.has(p)) await idb.put('images', files.get(p), id + '/' + p);
        if (onProgress) onProgress(++n, paths.length);
      }
      const rec = {
        id, name, manifest, rig: autoRig(manifest, existing && existing.rig), createdAt: existing ? existing.createdAt : Date.now(),
        missing, cloud: existing ? Object.assign({}, existing.cloud, { dirty: true }) : null
      };
      await this.save(rec);
      log.add('mockup', (existing ? 'Re-imported mockup "' : 'Imported mockup "') + name + '" (' + manifest.layers.length + ' layers, ' + rec.rig.views.length + ' views)');
      return rec;
    },
    /* an add-on folder and/or displacement maps dropped on a mockup that is already here */
    async addExtras(id, files, onProgress) {
      const rec = await idb.get('templates', id);
      if (!rec) throw new Error('Open the mockup these files belong to first');
      const manifest = rec.manifest;
      let info = null;
      if (files.has('addon/addon.json')) {
        let addon; try { addon = JSON.parse(await files.get('addon/addon.json').text()); } catch (e) { throw new Error('addon.json is not valid JSON'); }
        if (addon.doc && manifest.doc && addon.doc.name && addon.doc.name !== manifest.doc.name) throw new Error('This add-on was made from "' + addon.doc.name + '", not from "' + manifest.doc.name + '"');
        info = mergeAddon(manifest, addon, null);
      }
      const paths = new E.Template(manifest, new Map()).paths();
      const put = paths.filter((p) => files.has(p));
      let n = 0;
      for (const p of put) { await idb.put('images', files.get(p), id + '/' + p); if (onProgress) onProgress(++n, put.length); }
      const missing = [];
      for (const p of paths) if (!(await idb.has('images', id + '/' + p))) missing.push(p);
      rec.missing = missing;
      rec.rig = autoRig(manifest, rec.rig);
      if (rec.cloud) rec.cloud = Object.assign({}, rec.cloud, { dirty: true });
      await this.save(rec);
      log.add('mockup', 'Updated mockup "' + rec.name + '": ' + put.length + ' file(s) added' + (info ? ', ' + info.filters + ' filter(s), ' + info.refs + ' model render(s)' : ''));
      return { rec, added: put.length, info };
    },
    async importDemo(onProgress) {
      const base = 'demo/';
      const manifest = await (await fetch(base + 'manifest.json')).json();
      const files = new Map([['manifest.json', new Blob([JSON.stringify(manifest)], { type: 'application/json' })]]);
      const paths = new E.Template(manifest, new Map()).paths();
      let n = 0;
      for (const p of paths) {
        files.set(p, await (await fetch(base + p)).blob());
        if (onProgress) onProgress(++n, paths.length * 2);
      }
      return this.importPackage(files, (a, b) => onProgress && onProgress(paths.length + a, paths.length * 2));
    },
    /* loads a mockup for rendering: { rec, rig, tpl } */
    async open(id, opts) {
      const rec = await idb.get('templates', id);
      if (!rec) throw new Error('Mockup not found');
      const tpl = new E.Template(rec.manifest, new Map());
      const paths = tpl.paths(opts);
      await Promise.all(paths.map(async (p) => {
        const b = await idb.get('images', id + '/' + p);
        if (b) { try { tpl.images.set(p, await createImageBitmap(b)); } catch (e) { } }
        /* a displacement map the saved mockup is missing (13/14/15 came after the package)
           is taken from the maps shipped with the pipeline */
        else if (/^dmap\/[\w-]+\.png$/.test(p)) {
          try { const r = await fetch(p.replace('dmap/', 'dmaps/')); if (r.ok) tpl.images.set(p, await createImageBitmap(await r.blob())); } catch (e) { }
        }
      }));
      return { rec, rig: rec.rig, tpl };
    },
    async thumb(T, view, width) {
      const scale = pvScale(T, width || 300);
      const c = E.render(T.tpl, viewState(T, view, { slots: placeholderSlots(T) }), { scale });
      return c;
    }
  };

  // ------------------------------------------------------- cloud storage
  /* A mockup in the cloud = one JSON (manifest + rig + index) and binary packs
     (all its images back to back), kept in Shopify Files. */
  const PACK_LIMIT = 15 * 1024 * 1024;
  /* Shopify looks at the first bytes of an upload: a file that starts like a PNG or JPEG
     is turned into an image and re-encoded. Everything stored as raw bytes therefore
     starts with this 8-byte marker, which is taken off again after download. */
  const BIN_MAGIC = 'GRLBIN1\n';
  const wrapBin = (parts) => new Blob([BIN_MAGIC].concat(parts), { type: 'application/octet-stream' });
  function unwrapBin(buf) {
    if (buf.byteLength < 8) return buf;
    const head = String.fromCharCode.apply(null, new Uint8Array(buf, 0, 8));
    return head === BIN_MAGIC ? buf.slice(8) : buf;
  }
  const cloud = {
    async registry() { const s = await api.get('/state'); return (s.registry && s.registry.templates) || []; },
    async push(id, onStep) {
      const rec = await idb.get('templates', id);
      const tpl = new E.Template(rec.manifest, new Map());
      const paths = tpl.paths();
      const index = {}, packs = [[]];
      let size = 0;
      onStep && onStep('Packing ' + paths.length + ' images');
      for (const p of paths) {
        const b = await idb.get('images', id + '/' + p);
        if (!b) continue;
        if (size + b.size > PACK_LIMIT && packs[packs.length - 1].length) { packs.push([]); size = 0; }
        index[p] = [packs.length - 1, size, b.size, b.type || 'image/png'];
        packs[packs.length - 1].push(b); size += b.size;
      }
      const stamp = Date.now().toString(36);
      const files = packs.map((parts, i) => ({ name: 'grlpipe_' + id + '_' + stamp + '_' + i + '.bin', blob: wrapBin(parts) }));
      onStep && onStep('Uploading ' + files.length + ' pack(s), ' + (files.reduce((a, f) => a + f.blob.size, 0) / 1048576).toFixed(1) + ' MB');
      const saved = await api.saveFiles(files, (a, b) => onStep && onStep('Uploading pack ' + a + ' of ' + b));
      const doc = { format: 'grl-cloud-mockup', v: 1, id, name: rec.name, manifest: rec.manifest, rig: rec.rig, index, packs: saved.map((f) => f.url) };
      const man = await api.saveFiles([{ name: 'grlpipe_' + id + '_' + stamp + '.json', blob: new Blob([JSON.stringify(doc)], { type: 'application/json' }) }]);
      onStep && onStep('Updating the registry');
      const state = await api.get('/state');
      const reg = state.registry && state.registry.templates ? state.registry : { templates: [] };
      const old = reg.templates.filter((t) => t.id === id)[0];
      reg.templates = reg.templates.filter((t) => t.id !== id);
      reg.templates.push({ id, name: rec.name, url: man[0].url, fileIds: saved.map((f) => f.id).concat([man[0].id]), views: rec.rig.views.length, updatedAt: Date.now() });
      await api.put('/state/registry', { value: reg });
      if (old && old.fileIds && old.fileIds.length) { try { await api.post('/files/delete', { ids: old.fileIds }); } catch (e) { } }
      rec.cloud = { url: man[0].url, at: Date.now(), dirty: false };
      await lib.save(rec);
      log.add('cloud', 'Saved mockup "' + rec.name + '" to the cloud');
      return rec;
    },
    async pull(entry, onStep) {
      onStep && onStep('Downloading ' + entry.name);
      const doc = await (await fetch(entry.url)).json();
      const bufs = [];
      for (let i = 0; i < doc.packs.length; i++) {
        onStep && onStep('Downloading pack ' + (i + 1) + ' of ' + doc.packs.length);
        const r = await fetch(doc.packs[i]);
        if (!r.ok) throw new Error('Pack ' + (i + 1) + ' could not be downloaded (' + r.status + ')');
        bufs.push(unwrapBin(await r.arrayBuffer()));
      }
      for (const p in doc.index) {
        const [k, off, len] = doc.index[p];
        if (!bufs[k] || off + len > bufs[k].byteLength) throw new Error('The cloud copy of "' + entry.name + '" is incomplete. Save it to the cloud again from a device that has it.');
      }
      await idb.delPrefix('images', doc.id + '/');
      for (const p in doc.index) {
        const [k, off, len, type] = doc.index[p];
        await idb.put('images', new Blob([bufs[k].slice(off, off + len)], { type }), doc.id + '/' + p);
      }
      const rec = { id: doc.id, name: doc.name, manifest: doc.manifest, rig: doc.rig, createdAt: Date.now(), missing: [], cloud: { url: entry.url, at: entry.updatedAt, dirty: false } };
      await lib.save(rec);
      log.add('cloud', 'Downloaded mockup "' + doc.name + '" from the cloud');
      return rec;
    },
    async remove(id) {
      const state = await api.get('/state');
      const reg = state.registry && state.registry.templates ? state.registry : { templates: [] };
      const old = reg.templates.filter((t) => t.id === id)[0];
      if (!old) return;
      reg.templates = reg.templates.filter((t) => t.id !== id);
      await api.put('/state/registry', { value: reg });
      if (old.fileIds && old.fileIds.length) { try { await api.post('/files/delete', { ids: old.fileIds }); } catch (e) { } }
    }
  };

  // -------------------------------------------------------------- render
  /* draft: { title, art (ImageBitmap), place: { slotKey: {...} }, bg, device, viewIds } */
  /* the design layers of one slot, bottom first, with that slot's placements */
  /* the flat GRL mark, kept white so any colour can be printed through it */
  let markRaw = null, markTints = new Map();
  function markImage() {
    if (markRaw) return markRaw;
    markRaw = new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('the GRL mark could not be loaded'));
      i.src = 'img/grl-mark.png';
    });
    return markRaw;
  }
  function tintMark(img, color) {
    const key = (color || '#ffffff').toLowerCase();
    if (markTints.has(key)) return markTints.get(key);
    const c = E.mk(img.width, img.height), x = E.ctxOf(c);
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = key; x.fillRect(0, 0, c.width, c.height);
    markTints.set(key, c);
    return c;
  }
  /* where the mark sits by default in a slot of this size */
  function markPlace(size, img, m) {
    const base = Math.min(size.w / img.width, size.h / img.height);
    return {
      fit: 'contain', rot: 0, flipX: false,
      scale: (m.w * size.w) / (img.width * base),
      dx: Math.round(m.dx * size.w), dy: Math.round(m.dy * size.h)
    };
  }

  function slotItems(draft, pk) {
    const place = (draft.place && draft.place[pk]) || {};
    const layers = draft.layers && draft.layers.length ? draft.layers
      : (draft.art ? [{ id: 'a', img: draft.art }] : []);
    return layers.map((L) => ({
      img: L.img, on: L.on !== false, opacity: L.opacity, blend: L.blend, adj: L.adj,
      place: place[L.id] || place.a || (draft.place && draft.place[pk]) || {}
    }));
  }
  function slotCanvases(T, draft, k) {
    const out = {};
    for (const key of renderSlotKeys(T.rig)) {
      const size = T.tpl.slotSize(key);
      if (!size) continue;
      const pk = placeKey(T.rig, key);
      const c = E.makeDesignCanvas(size, slotItems(draft, pk), k || 1,
        { bg: (draft.slotBg && draft.slotBg[pk]) || '', adj: draft.designAdj });
      c._v = draft.rev || 0;
      out[key] = c;
    }
    return out;
  }
  function fileBase(title, view, i) {
    if (view.kind === 'model') return safe(title) + '__9' + pad2(i + 1) + '__MODEL_' + safe(view.group || view.name).toUpperCase().replace(/-/g, '_');
    return safe(title) + '__' + caseRank(view.case) + pad2(view.num) + '__' + safe(view.name);
  }
  function altFor(title, view) {
    return view.kind === 'model' && view.group ? title + ' [grl-model:' + view.group + ']' : title + ' ' + view.name;
  }
  async function renderViews(T, draft, views, onProgress) {
    await buttonsReady;
    const s = settings.get(), slots = slotCanvases(T, draft, 1), cache = new Map(), out = [];
    let mi = 0;
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      let canvas = E.render(T.tpl, viewState(T, v, { slots, bg: draft.bg, device: draft.device, cache }), { scale: 1 });
      if (E.adjOn(draft.finalAdj)) canvas = E.adjustCanvas(canvas, draft.finalAdj);
      const enc = await E.encodeForStore(canvas, { maxWidth: s.maxWidth, minKB: s.minKB, maxKB: s.maxKB });
      const ext = enc.type === 'image/webp' ? '.webp' : '.jpg';
      out.push({ view: v, blob: enc.blob, type: enc.type, name: fileBase(draft.title, v, v.kind === 'model' ? mi++ : i) + ext, alt: altFor(draft.title, v), width: enc.width, height: enc.height, quality: enc.quality });
      if (onProgress) onProgress(i + 1, views.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    return out;
  }
  /* the print file: the primary slot at its native resolution */
  async function printFiles(T, draft) {
    const key = slotKeys(T.rig, 'primary')[0] || slotKeys(T.rig)[0];
    if (!key) throw new Error('This mockup has no design slot');
    const size = T.tpl.slotSize(key);
    const c = E.makeDesignCanvas(size, slotItems(draft, key), 1, { bg: (draft.slotBg && draft.slotBg[key]) || '', adj: draft.designAdj });
    const bg = (draft.slotBg && draft.slotBg[key]) || '#ffffff';
    const flat = E.mk(c.width, c.height), fx = E.ctxOf(flat);
    fx.fillStyle = bg; fx.fillRect(0, 0, flat.width, flat.height); fx.drawImage(c, 0, 0);
    const png = await E.toBlob(flat, 'image/png');
    const jpg = await E.jpegWithDpi(await E.toBlob(flat, 'image/jpeg', settings.get().printQuality || 1), Math.round(size.res || 300));
    return { key, png, jpg, width: c.width, height: c.height, res: size.res || 300 };
  }

  // ------------------------------------------------------------- publish
  const STEPS = [
    ['render', 'Render the views'], ['product', 'Create the draft product'], ['images', 'Upload the images'],
    ['sku', 'Assign the SKU'], ['heroes', 'Set the image of each case type'], ['print', 'Make the print files'],
    ['details', 'Tags, filters and SEO'], ['dropbox', 'Save to Dropbox'], ['nbe', 'Send the print file to NBE']
  ];
  /* `prior` is the partial result of a run that stopped: its finished steps are
     replayed from what they returned, so a publish continues instead of starting
     over and leaving a half-made product behind. */
  /* `opt` is for runs that publish several designs side by side:
       drawLock(fn)  draws one design at a time (the canvas work is the browser's, and takes turns anyway)
       skuLock(fn)   hands out one SKU at a time, so two designs can never get the same number
       nextSku()     the number to use when this run already knows it; empty lets the server look it up */
  async function publish(T, draft, views, status, on, prior, opt) {
    const res = prior || { images: [], sku: '', productId: '', admin: '', warnings: [], done: {} };
    if (!res.done) res.done = {};
    res.warnings = [];
    if (!res.images) res.images = [];
    if (!res.job) res.job = (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
    const o = opt || {}, one = (fn) => fn();
    const drawLock = o.drawLock || one, skuLock = o.skuLock || one;
    /* the publish's own name is kept before anything is made, so one that is cut
       off while its product is being created finds that product again */
    if (o.progress) o.progress(res);
    const step = async (id, fn) => {
      if (res.done[id] != null) return on(id, 'done', res.done[id]);
      on(id, 'run', '');
      try {
        const msg = await fn();
        const text = msg ? (msg.text || msg) : '';
        on(id, msg && msg.skip ? 'skip' : 'done', text);
        if (!(msg && msg.skip)) res.done[id] = text;
        if (o.progress) o.progress(res);
      } catch (e) { on(id, 'fail', e.message); throw Object.assign(e, { step: id, partial: res }); }
    };
    const soft = async (id, fn) => {
      if (res.done[id] != null) return on(id, 'done', res.done[id]);
      on(id, 'run', '');
      try {
        const msg = await fn();
        const text = msg ? (msg.text || msg) : '';
        on(id, msg && msg.skip ? 'skip' : 'done', text);
        if (!(msg && msg.skip)) res.done[id] = text;
        if (o.progress) o.progress(res);
      } catch (e) { on(id, 'fail', e.message); res.warnings.push(id + ': ' + e.message); }
    };
    await step('render', () => drawLock(async () => {
      res.images = await renderViews(T, draft, views, (a, b) => on('render', 'run', a + ' of ' + b));
      /* picked up after the page was closed: the images are drawn again, the ones
         already on the product keep their place */
      if (res.mediaByName) res.images.forEach((im) => { if (res.mediaByName[im.name]) im.mediaId = res.mediaByName[im.name]; });
      res.rendered = true;
      return res.images.length + ' images, ' + Math.round(res.images.reduce((a, i) => a + i.blob.size, 0) / 1024) + ' KB';
    }));
    await step('product', async () => {
      const j = await api.post('/product/create', { title: draft.title, templateHandle: settings.get().templateHandle, job: res.job });
      res.productId = j.productId; res.admin = j.admin; res.variants = j.variants;
      return 'Draft created';
    });
    await step('images', async () => {
      const urls = await api.stage(res.images.map((i) => ({ name: i.name, blob: i.blob })), 'IMAGE', (a, b) => on('images', 'run', a + ' of ' + b));
      const j = await api.post('/product/media', { productId: res.productId, media: res.images.map((im, i) => ({ resourceUrl: urls[i], alt: im.alt })) });
      res.images.forEach((im, i) => { im.mediaId = j.mediaIds[i]; });
      return j.mediaIds.length + ' images attached';
    });
    await step('sku', () => skuLock(async () => {
      const known = o.nextSku ? o.nextSku() : '';
      let j;
      try { j = await api.post('/product/sku', known ? { productId: res.productId, sku: known } : { productId: res.productId }); }
      catch (e) { if (o.skuFailed) o.skuFailed(); throw e; }
      res.sku = j.sku;
      if (o.skuUsed) o.skuUsed(j.sku);
      return 'SKU ' + j.sku + ' on ' + j.variants.length + ' variants';
    }));
    await soft('heroes', async () => {
      /* wait for Shopify with short checks that are safe to repeat, then attach in one quick call */
      const heroIds = res.images.filter((i) => i.view.kind !== 'model').map((i) => i.mediaId).filter(Boolean);
      const t0 = Date.now(); let st = { ready: false };
      while (Date.now() - t0 < 90000) {
        try { st = await api.get('/product/media/status?id=' + encodeURIComponent(res.productId) + '&ids=' + encodeURIComponent(heroIds.join(','))); } catch (e) { if (!e.offline) throw e; }
        if (st.ready || (st.failed && st.failed.length)) break;
        on('heroes', 'run', 'Shopify is processing the images' + (st.total ? ' (' + st.done + ' of ' + st.total + ')' : ''));
        await new Promise((ok) => setTimeout(ok, 2000));
      }
      const j = await api.post('/product/heroes', { productId: res.productId, views: res.images.filter((i) => i.view.kind !== 'model').map((i) => ({ name: i.view.case + ' ' + i.view.name, mediaId: i.mediaId })) , noWait: true });
      if (!st.ready) res.warnings.push('Shopify was still processing some images');
      return j.heroes + ' case types got their image';
    });
    await soft('print', async () => {
      const pf = await drawLock(() => printFiles(T, draft));
      res.pf = pf;
      const base = 'GRL_' + res.sku + '_' + safe(draft.title);
      const saved = await api.saveFiles([
        { name: base + '__FLAT.png.bin', blob: wrapBin([pf.png]) },
        { name: base + '__PRINT.jpg.bin', blob: wrapBin([pf.jpg]) }]);
      res.design = {
        v: 1, sku: res.sku, mockup: { id: T.rec.id, name: T.rec.name }, slot: pf.key, size: [pf.width, pf.height], res: pf.res,
        flat: saved[0].url, print: saved[1].url, fileIds: saved.map((f) => f.id),
        place: draft.place, bg: draft.bg || '', caseColor: (draft.slotBg && draft.slotBg[pf.key]) || '#ffffff', device: draft.device || '', at: new Date().toISOString()
      };
      return pf.width + ' x ' + pf.height + ' px, PNG ' + (pf.png.size / 1048576).toFixed(1) + ' MB, JPG ' + (pf.jpg.size / 1048576).toFixed(1) + ' MB';
    });
    await step('details', async () => {
      const j = await api.post('/product/details', {
        productId: res.productId, title: draft.title, sku: res.sku,
        colors: draft.colors || [], styles: draft.styles || [], groups: draft.groups || [], design: res.design || null,
        seoTitle: draft.seoTitle || '', seoDescription: draft.seoDescription || '',
        descriptionHtml: draft.descriptionHtml || '', handle: draft.handle || '',
        tags: draft.tags || [], colorHexes: draft.colorHexes || {}, status: draft.status || 'DRAFT'
      });
      res.seoTitle = j.seoTitle; res.handle = j.handle; res.url = j.url;
      const want = (draft.colors || []).concat(draft.tags || []).slice().sort().join(','), got = (j.tags || []).slice().sort().join(',');
      if (want !== got) res.warnings.push('Tags differ: wanted [' + want + '], store has [' + got + ']');
      return 'Tags [' + (j.tags || []).join(', ') + '], style [' + j.styles.join(', ') + '], collection [' + j.groups.join(', ') + ']';
    });
    await soft('dropbox', async () => {
      if (!status || !status.dropbox) return { skip: true, text: status && status.dropboxLocked ? 'Dropbox stays off until PIPELINE_KEY is set on the server' : 'Dropbox is not set up on the server' };
      const tok = (await api.post('/dropbox/token')).token;
      const folder = '/0 AUTOMATIC/PRODUCTS/' + MONTHS[new Date().getMonth()] + '/' + safe(draft.title).toUpperCase();
      const files = res.images.map((i) => ({ name: i.name, blob: i.blob }));
      if (!res.pf && res.done.print != null) { try { res.pf = await drawLock(() => printFiles(T, draft)); } catch (e) { } }
      if (res.pf) files.push({ name: safe(draft.title) + ' ' + res.sku + '.png', blob: res.pf.png }, { name: safe(draft.title) + ' ' + res.sku + '_PRINT.jpg', blob: res.pf.jpg });
      let n = 0;
      for (const f of files) {
        const r = await fetch('https://content.dropboxapi.com/2/files/upload', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: folder + '/' + f.name, mode: 'overwrite', mute: true }).replace(/[\u007f-\uffff]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4)) },
          body: f.blob
        });
        if (!r.ok) throw new Error('Dropbox answered ' + r.status + ' for ' + f.name);
        on('dropbox', 'run', ++n + ' of ' + files.length);
      }
      return files.length + ' files in ' + folder;
    });
    await soft('nbe', async () => {
      if (!status || !status.nbe) return { skip: true, text: 'NBE is not set up on the server' };
      if (!res.design) throw new Error('No print file to send');
      await api.post('/nbe/vendor-image', { url: res.design.print, sku: res.sku, filename: safe(draft.title) + '_' + res.sku + '.jpg' });
      return 'Vendor image "' + res.sku + '" uploaded';
    });
    log.add('publish', 'Published "' + draft.title + '" as draft, SKU ' + res.sku + ' (' + res.images.length + ' images)');
    return res;
  }

  /* what a stopped publish had finished, small enough to keep with the saved design */
  function slimResult(res) {
    const done = Object.assign({}, res.done || {}); delete done.render;
    const mediaByName = Object.assign({}, res.mediaByName || {});
    (res.images || []).forEach((i) => { if (i.mediaId) mediaByName[i.name] = i.mediaId; });
    return { job: res.job || '', productId: res.productId || '', admin: res.admin || '', sku: res.sku || '', variants: res.variants || null, design: res.design || null, done, mediaByName, at: Date.now() };
  }

  // ---------------------------------------- print files kept in Dropbox
  /* The Photoshop plugin saved every design's print file to Dropbox as
     "{title} {sku}_PRINT.jpg" or "{sku}__{title}__{colour}__FLAT.png". */
  const dbxArg = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4));
  async function dropboxFindPrint(token, sku) {
    const r = await fetch('https://api.dropboxapi.com/2/files/search_v2', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: String(sku), options: { filename_only: true, max_results: 100 } })
    });
    if (!r.ok) throw new Error('Dropbox search failed (' + r.status + ')');
    const j = await r.json(), own = new RegExp('(^|[^0-9])' + sku + '([^0-9]|$)');
    const hits = (j.matches || []).map((m) => m.metadata && m.metadata.metadata).filter((m) => m && m['.tag'] === 'file' && own.test(m.name) && /(__FLAT|_PRINT)\.(png|jpe?g)$/i.test(m.name));
    hits.sort((p, q) => (/\.png$/i.test(q.name) - /\.png$/i.test(p.name)) || (String(q.server_modified || '') > String(p.server_modified || '') ? 1 : -1));
    return hits[0] || null;
  }
  async function dropboxDownload(token, path) {
    const r = await fetch('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Dropbox-API-Arg': dbxArg({ path }) } });
    if (!r.ok) throw new Error('Dropbox download failed (' + r.status + ')');
    return r.blob();
  }
  /* Re-renders model images a product already has and swaps them in place: same
     image id, position, alt text and file name. `items` come from /product/media. */
  async function replaceModelImages(T, product, art, items, on) {
    await buttonsReady;
    const draft = { title: product.title, art, place: {}, bg: (product.design && product.design.bg) || '', device: (product.design && product.design.device) || '', rev: Math.random() };
    slotKeys(T.rig).forEach((k) => { draft.place[k] = (product.design && product.design.place && product.design.place[k]) || { fit: 'contain', scale: 1 }; });
    const s = settings.get(), slots = slotCanvases(T, draft, 1), cache = new Map(), files = [];
    for (const it of items) {
      const view = T.rig.views.filter((v) => v.kind === 'model' && v.group === it.model)[0];
      if (!view) continue;
      on('Rendering ' + it.model);
      const canvas = E.render(T.tpl, viewState(T, view, { slots, bg: draft.bg, device: draft.device, cache }), { scale: 1 });
      const type = /\.jpe?g$/i.test(it.name) ? 'image/jpeg' : /\.png$/i.test(it.name) ? 'image/png' : 'image/webp';
      const enc = type === 'image/png' ? { blob: await E.toBlob(canvas, 'image/png') } : await E.encodeForStore(canvas, { maxWidth: s.maxWidth, minKB: s.minKB, maxKB: s.maxKB, type });
      files.push({ id: it.id, name: it.name, blob: enc.blob });
      await new Promise((r) => setTimeout(r, 0));
    }
    if (!files.length) return 0;
    on('Uploading ' + files.length);
    const urls = await api.stage(files.map((f) => ({ name: f.name, blob: f.blob })), 'IMAGE');
    const j = await api.post('/product/media/replace', { items: files.map((f, i) => ({ id: f.id, resourceUrl: urls[i] })) });
    log.add('models', 'Replaced ' + j.replaced.length + ' model image(s) on "' + product.title + '"');
    return j.replaced.length;
  }
  /* adds model-specific images to a product that already exists */
  async function addModelImages(T, product, art, views, on) {
    const draft = { title: product.title, art, place: {}, bg: (product.design && product.design.bg) || '', device: (product.design && product.design.device) || '', rev: Math.random() };
    slotKeys(T.rig).forEach((k) => { draft.place[k] = { fit: 'contain', scale: 1 }; });
    on('Rendering ' + views.length + ' views');
    const images = await renderViews(T, draft, views);
    on('Uploading');
    const urls = await api.stage(images.map((i) => ({ name: i.name, blob: i.blob })), 'IMAGE');
    const j = await api.post('/product/media', { productId: product.id, media: images.map((im, i) => ({ resourceUrl: urls[i], alt: im.alt })) });
    log.add('models', 'Added ' + j.mediaIds.length + ' model images to "' + product.title + '"');
    return j.mediaIds.length;
  }

  Object.assign(G, {
    uid, safe, norm, pad2, wrapBin, unwrapBin, CASES, caseRank, caseOf, viewNum, settings, log, idb, api, lib, designs, cloud, STEPS,
    slimResult, autoRig, detectModelViews, previewOrder, mergeAddon, gatherPackage, modelKeyOf, MODEL_GROUPS, MAIN_MOCKUP_MODELS, LIVE_MODEL_GROUPS, sortedViews, viewState, placeholderSlots, slotKeys, renderSlotKeys, pvScale, placeKey, slotCanvases, MODEL_PRINT_NUDGE, slotItems, markImage, tintMark, markPlace, renderViews, printFiles, publish, addModelImages, replaceModelImages, dropboxFindPrint, dropboxDownload, fileBase, altFor
  });
})(window);
