/* GRLHOOD Pipeline — Products (model images for what is already in the store)
   and Models (the phone list of the storefront's model selector) */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine, UI = G.ui, S = UI.S;
  const { h, icon, toast, field, seg, page, modal } = UI;

  // =========================================================== products
  const P = { list: [], next: null, q: '', loaded: false, loading: false, err: '' };
  async function loadProducts(reset) {
    if (P.loading) return;
    P.loading = true; P.err = '';
    try {
      const qs = [];
      if (P.q) qs.push('q=' + encodeURIComponent(P.q));
      if (!reset && P.next) qs.push('cursor=' + encodeURIComponent(P.next));
      const j = await G.api.get('/products' + (qs.length ? '?' + qs.join('&') : ''));
      P.list = reset ? j.products : P.list.concat(j.products);
      P.next = j.next; P.loaded = true;
    } catch (e) { P.err = e.message; }
    P.loading = false;
    if (S.tab === 'products') UI.render();
  }
  async function loadAllProducts(onStep) {
    if (!P.loaded) await loadProducts(true);
    let guard = 0;
    while (P.next && guard++ < 40) { onStep && onStep(P.list.length); await loadProducts(false); }
  }
  const modelViews = (T) => (T ? G.sortedViews(T.rig, true).filter((v) => v.kind === 'model' && v.group) : []);
  const missingFor = (p, views) => views.filter((v) => !p.models[v.group]);
  async function artFromUrl(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('The saved print file could not be downloaded (' + r.status + ')');
    return createImageBitmap(new Blob([G.unwrapBin(await r.arrayBuffer())], { type: 'image/png' }));
  }
  /* print files dropped by hand are matched to products by the SKU in the file name */
  function matchFiles(files) {
    const out = new Map();
    for (const [path, f] of files) {
      if (!/\.(png|jpe?g|webp)$/i.test(path)) continue;
      const name = path.split('/').pop();
      const nums = name.match(/\d{3,}/g) || [];
      const rank = /_PRINT|__FLAT|FLAT_PRINT/i.test(name) ? 2 : 1;
      P.list.forEach((p) => {
        if (!p.sku || nums.indexOf(String(p.sku)) < 0) return;
        const cur = out.get(p.id);
        if (!cur || rank > cur.rank || (rank === cur.rank && /\.png$/i.test(name) && !/\.png$/i.test(cur.file.name))) out.set(p.id, { file: f, rank });
      });
    }
    return out;
  }
  async function addModels(jobs) {
    const T = S.T, views = modelViews(T);
    const bar = UI.busy('Adding model images');
    let ok = 0, bad = 0;
    for (let i = 0; i < jobs.length; i++) {
      const { p, file } = jobs[i];
      const need = missingFor(p, views);
      if (!need.length) continue;
      bar.set(i / jobs.length, (i + 1) + ' of ' + jobs.length + ' · ' + p.title);
      try {
        const art = file ? await createImageBitmap(file) : await artFromUrl(p.design.flat);
        await G.addModelImages(T, p, art, need, (t) => bar.set(null, (i + 1) + ' of ' + jobs.length + ' · ' + p.title + ' · ' + t));
        need.forEach((v) => { p.models[v.group] = 1; });
        ok++;
      } catch (e) { bad++; G.log.add('models', 'Could not add model images to "' + p.title + '": ' + e.message); }
    }
    bar.done();
    toast(ok + ' product' + (ok === 1 ? '' : 's') + ' updated' + (bad ? ', ' + bad + ' failed (see Home › Recent activity)' : ''), bad ? 'bad' : 'ok');
    UI.render();
  }
  // ---- one-time job: the 17 Pro / 18 Pro and Duo images made with the old mockups.
  // Delete this block (down to "end one-time job") and the card that calls it once it has run.
  const REDO = { groups: ['17p-18p', 'duo-1', 'duo-2'], report: null, running: false };
  async function redoOldModelImages(dropped) {
    const T = S.T;
    if (!T || REDO.running) return;
    const have = REDO.groups.filter((g) => T.rig.views.some((v) => v.kind === 'model' && v.group === g));
    if (!have.length) return toast('The active mockup has no 17 Pro / 18 Pro or Duo view', 'bad');
    REDO.running = true; REDO.report = null;
    const bar = UI.busy('Replacing model images');
    const rep = { done: [], noFile: [], failed: [], images: 0 };
    try {
      await loadAllProducts((n) => bar.set(null, n + ' products loaded'));
      const targets = P.list.filter((p) => have.some((g) => p.models[g]));
      let token = '';
      try { token = (await G.api.post('/dropbox/token')).token; } catch (e) { token = ''; }
      const byHand = dropped ? matchFilesBySku(dropped) : new Map();
      for (let i = 0; i < targets.length; i++) {
        const p = targets[i];
        bar.set(i / targets.length, (i + 1) + ' of ' + targets.length + ' · ' + p.title);
        try {
          const m = await G.api.get('/product/media?id=' + encodeURIComponent(p.id));
          const items = m.media.filter((x) => have.indexOf(x.model) >= 0);
          /* the SKU in an old file name only counts when it is one of this product's own SKUs:
             a file named after another product must never pull that product's print file */
          const own = [...new Set((m.variants || []).map((v) => String(v.sku || '').trim()).filter(Boolean))];
          const bySku = new Map();
          items.forEach((x) => { const k = own.indexOf(x.sku) >= 0 ? x.sku : (own.length === 1 ? own[0] : ''); if (!bySku.has(k)) bySku.set(k, []); bySku.get(k).push(x); });
          for (const [sku, list] of bySku) {
            const named = [...new Set(list.map((x) => x.sku).filter((k) => k && k !== sku))];
            const label = p.title + (list[0].color ? ' · ' + list[0].color : '') + ' (SKU ' + (sku || 'unknown') + (named.length ? ', old files are named ' + named.join('/') : '') + ')';
            let blob = null, from = '';
            if (byHand.has(sku)) { blob = byHand.get(sku); from = 'dropped file'; }
            else if (p.design && p.design.flat && bySku.size === 1) { blob = await (await fetch(p.design.flat)).blob().then((b) => b.arrayBuffer()).then((b) => new Blob([G.unwrapBin(b)])); from = 'saved print file'; }
            else if (token && sku) { const hit = await G.dropboxFindPrint(token, sku); if (hit) { blob = await G.dropboxDownload(token, hit.path_lower || hit.path_display); from = hit.name; } }
            if (!blob) { rep.noFile.push(label); continue; }
            const art = await createImageBitmap(blob);
            const n = await G.replaceModelImages(T, p, art, list, (t) => bar.set(null, (i + 1) + ' of ' + targets.length + ' · ' + label + ' · ' + t));
            if (art.close) art.close();
            rep.images += n; rep.done.push(label + ' — ' + n + ' image' + (n === 1 ? '' : 's') + ' from ' + from);
          }
        } catch (e) { rep.failed.push(p.title + ': ' + e.message); G.log.add('models', 'Could not replace model images on "' + p.title + '": ' + e.message); }
      }
      rep.dropbox = !!token;
    } finally { bar.done(); REDO.running = false; }
    REDO.report = rep;
    toast(rep.images + ' image' + (rep.images === 1 ? '' : 's') + ' replaced' + (rep.noFile.length ? ', ' + rep.noFile.length + ' without a print file' : '') + (rep.failed.length ? ', ' + rep.failed.length + ' failed' : ''), rep.noFile.length || rep.failed.length ? 'bad' : 'ok');
    UI.render();
  }
  /* print files dropped by hand, keyed by the SKU in the file name */
  function matchFilesBySku(files) {
    const out = new Map();
    for (const [path, f] of files) {
      if (!/\.(png|jpe?g|webp)$/i.test(path)) continue;
      const name = path.split('/').pop();
      if (!/(_PRINT|__FLAT)/i.test(name)) continue;
      (name.match(/\d{3,}/g) || []).forEach((n) => { const cur = out.get(n); if (!cur || (/\.png$/i.test(name) && !/\.png$/i.test(cur.name))) out.set(n, f); });
    }
    return out;
  }
  function redoCard(T) {
    const have = T ? REDO.groups.filter((g) => T.rig.views.some((v) => v.kind === 'model' && v.group === g)) : [];
    const n = P.list.filter((p) => REDO.groups.some((g) => p.models[g])).length;
    const r = REDO.report;
    const lines = (title, list, cls) => (list.length ? h('div', { class: 'stack s' }, h('b', { class: 'small' }, title), h('div', { class: 'small ' + cls, style: { whiteSpace: 'pre-wrap' } }, list.join('\n'))) : null);
    return h('div', { class: 'card stack m' },
      h('div', { class: 'row between' }, h('h2', null, 'One-time: redo the 17 Pro / 18 Pro and Duo images'), h('span', { class: 'badge warn' }, 'Remove after use')),
      h('p', { class: 'sub small' }, 'Re-renders the iPhone 17 Pro / 18 Pro and Duo images that products already have with the current mockups, and swaps each one in place: same position, same file name, same tags. Print files are picked up from Dropbox by SKU; any that are not found can be dropped below.'
        + (P.loaded ? ' ' + n + ' loaded product' + (n === 1 ? ' has' : 's have') + ' these images.' : '')),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri', disabled: !have.length || REDO.running, onclick: () => { if (confirm('Replace the 17 Pro / 18 Pro and Duo images on every product that has them? The current images are overwritten.')) redoOldModelImages(null); } }, 'Replace them now'),
        !have.length ? h('span', { class: 'small mute' }, 'Open the main mockup first (Mockups tab).') : null),
      UI.dropZone('Or drop print files', h('span', null, 'Files named …_PRINT.jpg or …__FLAT.png; the SKU in the name decides the product.'), (files) => { if (confirm('Replace the model images of the products these print files belong to?')) redoOldModelImages(files); }, { accept: 'image/*' }),
      r ? h('div', { class: 'stack s' },
        h('div', { class: 'note ' + (r.noFile.length || r.failed.length ? 'bad' : 'ok') }, r.images + ' image' + (r.images === 1 ? '' : 's') + ' replaced.' + (r.dropbox ? '' : ' Dropbox was not available, so only saved or dropped print files were used.')),
        lines('Done', r.done, 'mute'), lines('No print file found', r.noFile, ''), lines('Failed', r.failed, '')) : null);
  }
  // ---- end one-time job

  UI.views.products = function () {
    if (!S.online) return page('Products', 'What is in the store, and which products still miss their phone-model images.', null,
      h('div', { class: 'empty' }, h('b', null, 'Connect the server to see your products'), h('button', { class: 'btn pri', onclick: () => UI.go('settings') }, 'Open Settings')));
    if (!P.loaded && !P.loading && !P.err) loadProducts(true);
    const T = S.T, views = modelViews(T), keys = views.map((v) => v.group);
    const search = h('input', { class: 'in', placeholder: 'Search by name or SKU', value: P.q, style: { maxWidth: '320px' }, onkeydown: (e) => { if (e.key === 'Enter') { P.q = e.target.value.trim(); P.loaded = false; P.list = []; P.next = null; loadProducts(true); } } });
    const ready = P.list.filter((p) => p.design && p.design.flat && missingFor(p, views).length);
    const rows = P.list.map((p) => {
      const miss = missingFor(p, views);
      return h('tr', null,
        h('td', null, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, p.image ? h('img', { class: 'thumb', src: p.image, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb' }),
          h('div', { style: { minWidth: 0 } }, h('a', { href: p.admin, target: '_blank', rel: 'noopener', style: { fontWeight: 600, textDecoration: 'none' } }, p.title), h('div', { class: 'small mute' }, (p.groups || []).join(' · ') || 'No collection')))),
        h('td', { class: 'mono' }, p.sku || '—'),
        h('td', null, h('span', { class: 'badge ' + (p.status === 'ACTIVE' ? 'ok' : p.status === 'DRAFT' ? 'warn' : '') }, p.status.charAt(0) + p.status.slice(1).toLowerCase())),
        h('td', null, h('div', { class: 'row', style: { gap: '6px' } }, keys.length ? keys.map((k) => h('span', { class: 'badge ' + (p.models[k] ? 'ok' : '') }, k)) : Object.keys(p.models).map((k) => h('span', { class: 'badge ok' }, k)))),
        h('td', null, p.design ? h('span', { class: 'badge pink', title: 'The print file is saved with the product, so new images can be rendered any time' }, 'Print file saved') : h('span', { class: 'mute small' }, 'No print file')),
        h('td', { style: { textAlign: 'right' } }, miss.length && T ? (p.design && p.design.flat
          ? h('button', { class: 'btn sm', onclick: () => addModels([{ p }]) }, 'Add ' + miss.length + ' image' + (miss.length === 1 ? '' : 's'))
          : (() => { const inp = h('input', { type: 'file', class: 'hide', accept: 'image/*', onchange: () => { if (inp.files[0]) addModels([{ p, file: inp.files[0] }]); } }); return h('span', null, inp, h('button', { class: 'btn sm ghost', title: 'Pick this design\'s print file', onclick: () => inp.click() }, 'Use a print file')); })()) : null));
    });
    const bulk = !T || !views.length
      ? h('div', { class: 'note info' }, T ? 'The active mockup has no model views yet. Mark views as Model in Mockups › Views to add phone-model images to products.' : 'Import a mockup to add phone-model images to products.')
      : h('div', { class: 'grid g2' },
        h('div', { class: 'card stack m' }, h('h2', null, 'Products with a saved print file'),
          h('p', { class: 'sub small' }, ready.length ? ready.length + ' loaded product' + (ready.length === 1 ? ' is' : 's are') + ' missing model images and can be rendered right now.' : 'Every loaded product that has a saved print file already has its model images.'),
          h('div', { class: 'row' }, h('button', { class: 'btn pri', disabled: !ready.length, onclick: () => addModels(ready.map((p) => ({ p }))) }, 'Render the missing images'))),
        h('div', { class: 'stack s' }, UI.dropZone('Drop print files for older products', h('span', null, 'A folder works too. Each file is matched to its product by the SKU in its name.'), async (files) => {
          const bar = UI.busy('Loading every product');
          try { await loadAllProducts((n) => bar.set(null, n + ' products loaded')); } finally { bar.done(); }
          const hit = matchFiles(files);
          const jobs = P.list.filter((p) => hit.has(p.id) && missingFor(p, views).length).map((p) => ({ p, file: hit.get(p.id).file }));
          if (!jobs.length) return toast(hit.size ? 'The matched products already have their model images' : 'No file name contained a product SKU', 'bad');
          if (confirm(jobs.length + ' product' + (jobs.length === 1 ? '' : 's') + ' matched by SKU and missing model images. Render and upload them now?')) addModels(jobs);
        }, { accept: 'image/*' })));
    return page('Products', 'What is in the store, and which products still miss their phone-model images.',
      h('button', { class: 'btn pri', onclick: () => UI.go('create') }, icon('create'), 'New product'),
      h('div', { class: 'stack' }, redoCard(T), bulk,
        h('div', { class: 'card flat' },
          h('div', { class: 'row between', style: { padding: '16px 16px 16px 24px' } }, h('h2', null, P.loaded ? P.list.length + (P.next ? '+' : '') + ' products' : 'Products'), search),
          P.err ? h('div', { class: 'note bad', style: { margin: '0 24px 24px' } }, P.err)
            : !P.loaded ? h('div', { class: 'mute', style: { padding: '0 24px 24px' } }, 'Loading…')
              : h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Product'), h('th', null, 'SKU'), h('th', null, 'Status'), h('th', null, 'Model images'), h('th', null, 'Design'), h('th', null, ''))), h('tbody', null, rows)))),
        P.next ? h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn', disabled: P.loading, onclick: () => loadProducts(false) }, P.loading ? 'Loading…' : 'Load more')) : null));
  };

  // ============================================================= models
  const CT = [['armoured', 'Tough', 'Double Armoured'], ['slim', 'Snap', 'Slim Snap Case'], ['glass', 'Gloss', 'Glass Case'], ['silicone', 'Clear', 'Silicone Clear Case']];
  const Mo = { cat: null, err: '', loading: false, W: null, brand: 'Apple', q: '' };
  const nrm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const emptyCfg = () => ({ v: 1, add: { armoured: [], slim: [], glass: [], silicone: [] }, remove: [], new: [], low: [], untag: [] });
  function cleanCfg(c) {
    const o = emptyCfg();
    if (!c) return o;
    CT.forEach(([k]) => { o.add[k] = ((c.add || {})[k] || []).slice(); });
    ['remove', 'new', 'low', 'untag'].forEach((k) => { o[k] = (c[k] || []).slice(); });
    return o;
  }
  /* same naming rules as the storefront's model bar */
  function canon(brand, raw) {
    let s = String(raw || '').trim();
    if (s.toLowerCase().indexOf(brand.toLowerCase() + ' ') === 0) s = s.slice(brand.length + 1).trim();
    if (brand === 'Apple' && /^iphone\s+(17\s+)?air$/i.test(s)) return 'iphone 17 air';
    return nrm(s);
  }
  function disp(brand, raw) {
    let s = String(raw || '').trim();
    if ((brand === 'Apple' || brand === 'Samsung') && s.toLowerCase().indexOf(brand.toLowerCase() + ' ') === 0) s = s.slice(brand.length + 1).trim();
    if (brand === 'Apple' && /^iphone\s+air$/i.test(s)) return 'iPhone 17 Air';
    return s;
  }
  const parseAdds = (str) => String(str || '').split(',').map((e) => e.split('|').map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]);
  const parseList = (str) => String(str || '').split(',').map((x) => x.trim()).filter(Boolean);
  const imageGroup = (name) => { const m = nrm(name); return /^iphone (16( plus)?|17)$/.test(m) ? '16-17' : /^iphone (17|18) pro( max)?$/.test(m) ? '17p-18p' : /^iphone duo$/.test(m) ? 'duo' : ''; };
  /* same order as the storefront's model menus: newest series first, Pro Max > Pro > Air > Plus > base > e */
  function storeSort(list) {
    const ser = {}; let sn = 0;
    const rows = list.map((it, i) => {
      const s = String(it.name).toLowerCase().replace(/^(apple|samsung|google|oneplus|xiaomi|vivo|oppo|realme|nothing|motorola)\s+/, '').trim();
      const m = s.match(/(\d+)/);
      let gen = m ? +m[1] : 0, pre = m ? s.slice(0, m.index).trim() : (s.split(' ')[0] || '');
      if (/^iphone/.test(s)) {
        pre = 'iphone';
        if (/duo/.test(s)) gen = 18;
        else if (/\bair\b/.test(s) && !m) gen = 17;
        else if (/\bse\b/.test(s)) { const y = s.match(/20(\d\d)/); gen = 8.5 + (y ? (+y[1]) / 100 : 0); }
        else if (/\bx[sr]?\b/.test(s) && !m) gen = 10;
        if (/\d+s\b/.test(s)) gen += 0.5;
      }
      let t = 5;
      if (/pro max|ultra|xs max/.test(s)) t = 0; else if (/pro\s*\+|pro plus/.test(s)) t = 1; else if (/\bpro\b/.test(s)) t = 2;
      else if (/duo/.test(s)) t = 2.5; else if (/\bair\b|\bedge\b/.test(s)) t = 3; else if (/\bxs\b/.test(s)) t = 3.5;
      else if (/plus|\+/.test(s)) t = 4; else if (/\bfe\b/.test(s)) t = 6; else if (/\bxr\b/.test(s)) t = 6.5;
      else if (/mini/.test(s)) t = 7; else if (/lite|\d+e\b/.test(s)) t = 8;
      if (ser[pre] == null) ser[pre] = sn++;
      return { it, i, p: pre, g: gen, t };
    });
    rows.sort((a, b) => (ser[a.p] - ser[b.p]) || (b.g - a.g) || (a.t - b.t) || (a.i - b.i));
    return rows.map((r) => r.it);
  }
  /* the list a shopper sees, built the way the storefront builds it, with this tab's changes on top */
  function build(cat, W) {
    const brands = Object.keys(cat.clear), out = {};
    const st = cat.settings.collection, pd = cat.settings.product;
    const themeNew = new Set(cat.builtInNew.concat(parseList(st.new), parseList(pd.new), ['iPhone Duo']));
    const themeLow = new Set(parseList(pd.low));
    const themeHidden = new Set(parseList(st.remove).concat(parseList(pd.remove)));
    brands.forEach((b) => {
      const seen = new Map(), list = [];
      const put = (ct, raw, origin) => {
        const key = canon(b, raw);
        if (!key) return;
        let e = seen.get(key);
        if (!e) { e = { key, name: disp(b, raw), cases: {}, mine: {}, origin }; seen.set(key, e); list.push(e); }
        e.cases[ct] = true;
        if (origin === 'pipeline') e.mine[ct] = true;
      };
      CT.forEach(([ct]) => {
        let base = [];
        if (ct === 'silicone' || ct === 'glass') base = cat.clear[b] || [];
        else if (ct === 'slim') base = b === 'Samsung' ? cat.samsungSnap : b === 'Apple' ? cat.apple : [];
        else base = b === 'Samsung' ? cat.samsungTough : b === 'Apple' ? cat.apple : [];
        (cat.builtInAdds[b] || []).forEach((m) => put(ct, m, 'theme'));
        parseAdds(st[ct]).concat(parseAdds(pd[ct])).forEach((p) => { if (p[0] === b) put(ct, p[1], 'theme'); });
        base.forEach((m) => put(ct, m, 'theme'));
        (W.add[ct] || []).forEach((entry) => { const p = entry.split('|'); if (p[0] === b) put(ct, p[1], 'pipeline'); });
      });
      list.forEach((e) => {
        e.added = Object.keys(e.cases).every((k) => e.mine[k]);
        e.themeTag = themeLow.has(e.name) ? 'low' : themeNew.has(e.name) ? 'new' : '';
        e.tag = W.low.indexOf(e.name) > -1 ? 'low' : W.new.indexOf(e.name) > -1 ? 'new' : (W.untag.indexOf(e.name) > -1 ? '' : e.themeTag);
        e.themeHidden = themeHidden.has(e.name);
        e.hidden = e.themeHidden || W.remove.indexOf(e.name) > -1;
        e.group = imageGroup(e.name);
      });
      out[b] = storeSort(list);
    });
    return { brands, byBrand: out };
  }
  function setTag(W, e, tag) {
    ['new', 'low', 'untag'].forEach((k) => { W[k] = W[k].filter((n) => n !== e.name); });
    if (tag === e.themeTag) return;
    if (tag) W[tag].push(e.name);
    if (e.themeTag && tag !== e.themeTag) W.untag.push(e.name);
  }
  /* what the theme reads: the same lists, joined the way its settings are written */
  function withStrings(W) {
    const c = cleanCfg(W);
    c.str = { remove: c.remove.join(', '), new: c.new.join(', '), low: c.low.join(', '), untag: c.untag.join(', ') };
    CT.forEach(([k]) => { c.str['add_' + k] = c.add[k].map((e) => e.split('|').join(' | ')).join(', '); });
    c.updatedAt = new Date().toISOString();
    return c;
  }
  function changes(a, b) {
    const out = [], diff = (x, y) => x.filter((n) => y.indexOf(n) < 0);
    const added = new Map();
    CT.forEach(([k, label]) => {
      diff(b.add[k], a.add[k]).forEach((e) => { added.set(e, (added.get(e) || []).concat(label)); });
      diff(a.add[k], b.add[k]).forEach((e) => out.push('Remove ' + e.split('|')[1] + ' from ' + label));
    });
    added.forEach((cases, e) => out.push('Add ' + e.split('|')[1] + ' (' + e.split('|')[0] + ') to ' + cases.join(', ')));
    diff(b.remove, a.remove).forEach((n) => out.push('Hide ' + n));
    diff(a.remove, b.remove).forEach((n) => out.push('Show ' + n + ' again'));
    diff(b.new, a.new).forEach((n) => out.push('Tag ' + n + ' as NEW'));
    diff(a.new, b.new).forEach((n) => out.push('Drop the NEW tag you set on ' + n));
    diff(b.low, a.low).forEach((n) => out.push('Tag ' + n + ' as LOW STOCK'));
    diff(a.low, b.low).forEach((n) => out.push('Drop the LOW STOCK tag you set on ' + n));
    diff(b.untag, a.untag).forEach((n) => out.push('Remove the theme\'s tag from ' + n));
    diff(a.untag, b.untag).forEach((n) => out.push('Bring back the theme\'s tag on ' + n));
    return out;
  }
  async function loadCatalog() {
    if (Mo.loading) return;
    Mo.loading = true; Mo.err = '';
    try { Mo.cat = (await G.api.get('/models/catalog')).catalog; } catch (e) { Mo.err = e.message; }
    Mo.loading = false;
    if (S.tab === 'models') UI.render();
  }
  UI.views.models = function () {
    const intro = 'The phones shoppers can pick on grlhood.in. Add a phone, hide one, or change its tag, then publish.';
    if (!S.online) return page('Models', intro, null, h('div', { class: 'empty' }, h('b', null, 'Connect the server to manage the storefront'), h('button', { class: 'btn pri', onclick: () => UI.go('settings') }, 'Open Settings')));
    if (!Mo.cat) {
      if (!Mo.loading && !Mo.err) loadCatalog();
      return page('Models', intro, null, Mo.err ? h('div', { class: 'note bad' }, Mo.err, ' ', h('button', { class: 'btn sm', onclick: loadCatalog }, 'Try again')) : h('div', { class: 'mute' }, 'Reading the live theme…'));
    }
    const live = cleanCfg(S.cloud && S.cloud.models);
    if (!Mo.W) Mo.W = cleanCfg(live);
    const W = Mo.W, cat = Mo.cat, data = build(cat, W);
    if (data.brands.indexOf(Mo.brand) < 0) Mo.brand = data.brands[0];
    const pending = changes(live, W);
    const publish = h('button', { class: 'btn pri', disabled: !pending.length, onclick: async () => {
      publish.disabled = true;
      try {
        const value = withStrings(W);
        await G.api.put('/state/models', { value });
        S.cloud.models = value; Mo.W = cleanCfg(value);
        G.log.add('models', 'Published ' + pending.length + ' storefront model change' + (pending.length === 1 ? '' : 's'));
        toast('Published. The storefront shows it within a minute or two.', 'ok');
      } catch (e) { toast(e.message, 'bad'); }
      UI.render();
    } }, pending.length ? 'Publish ' + pending.length + ' change' + (pending.length === 1 ? '' : 's') : 'Nothing to publish');
    // ---- add a phone
    const N = { brand: Mo.brand, name: '', cases: { armoured: true, slim: true, glass: true, silicone: true }, isNew: true };
    const nameIn = h('input', { class: 'in', placeholder: 'iPhone 18 Air', oninput: (e) => { N.name = e.target.value; } });
    const addCard = h('div', { class: 'card stack m' }, h('h2', null, 'Add a phone'),
      h('div', { class: 'grid', style: { gridTemplateColumns: 'minmax(140px, 200px) minmax(0, 1fr)', gap: '16px' } },
        field('Brand', UI.select(data.brands, N.brand, (v) => { N.brand = v; }, 'in')),
        field('Model name', nameIn, 'Exactly as shoppers should read it, without the brand for Apple and Samsung.')),
      h('div', { class: 'row between' },
        h('div', { class: 'row' }, h('span', { class: 'small mute' }, 'Case types'), h('div', { class: 'chips' }, CT.map(([k, label]) => { const b = h('button', { class: 'chip on', onclick: () => { N.cases[k] = !N.cases[k]; b.classList.toggle('on', N.cases[k]); } }, label); return b; })),
          (() => { const b = h('button', { class: 'chip on', onclick: () => { N.isNew = !N.isNew; b.classList.toggle('on', N.isNew); } }, 'Tag as NEW'); return b; })()),
        h('button', { class: 'btn', onclick: () => {
          const name = N.name.replace(/[,|]/g, ' ').replace(/\s+/g, ' ').trim();
          if (!name) return toast('Type the model name', 'bad');
          const cases = CT.filter(([k]) => N.cases[k]).map(([k]) => k);
          if (!cases.length) return toast('Pick at least one case type', 'bad');
          const exists = (data.byBrand[N.brand] || []).filter((e) => e.key === canon(N.brand, name))[0];
          cases.forEach((k) => { if (!(exists && exists.cases[k]) && W.add[k].indexOf(N.brand + '|' + name) < 0) W.add[k].push(N.brand + '|' + name); });
          if (N.isNew && W.new.indexOf(name) < 0 && !(exists && exists.tag === 'new')) W.new.push(name);
          W.untag = W.untag.filter((n) => n !== name);
          Mo.brand = N.brand; Mo.q = '';
          UI.render(); toast(exists ? name + ' updated' : name + ' added to the list below. Publish to make it live.', 'ok');
        } }, icon('create'), 'Add to the list')));
    // ---- table
    const q = nrm(Mo.q);
    const list = (data.byBrand[Mo.brand] || []).filter((e) => !q || nrm(e.name).indexOf(q) > -1);
    const rows = list.map((e) => h('tr', { style: e.hidden ? { opacity: '.5' } : null },
      h('td', null, h('div', { class: 'row', style: { gap: '8px' } }, h('b', null, e.name), e.added ? h('span', { class: 'badge pink' }, 'Added here') : null, e.group ? h('span', { class: 'badge', title: 'Products show their "' + e.group + '" model image for this phone' }, 'Images: ' + e.group) : null)),
      CT.map(([k, label]) => {
        const on = !!e.cases[k], mine = !!e.mine[k], entry = Mo.brand + '|' + e.name;
        if (on && !mine) return h('td', { class: 'c', title: label + ' is set in the theme' }, h('span', { style: { color: 'var(--ok)' } }, '✓'));
        return h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: on, title: label, onchange: (ev) => {
          if (ev.target.checked) { if (W.add[k].indexOf(entry) < 0) W.add[k].push(entry); } else W.add[k] = W.add[k].filter((x) => canon(Mo.brand, x.split('|')[1]) !== e.key || x.split('|')[0] !== Mo.brand);
          UI.render();
        } }));
      }),
      h('td', null, UI.select([['', 'No tag'], ['new', 'NEW'], ['low', 'LOW STOCK']], e.tag, (v) => { setTag(W, e, v); UI.render(); })),
      h('td', { class: 'c' }, e.themeHidden ? h('span', { class: 'small mute', title: 'Hidden in the theme settings' }, 'Hidden in theme')
        : (() => { const t = h('button', { class: 'tog' + (e.hidden ? '' : ' on'), title: e.hidden ? 'Hidden from shoppers' : 'Shown to shoppers', onclick: () => { if (e.hidden) W.remove = W.remove.filter((n) => n !== e.name); else W.remove.push(e.name); UI.render(); } }); return t; })())));
    const hook = cat.hooked.collection && cat.hooked.product;
    return page('Models', intro, publish,
      h('div', { class: 'stack' },
        !hook ? h('div', { class: 'note' }, 'The live theme "' + cat.theme + '" does not read these changes yet' + (cat.hooked.collection ? ' on product pages' : cat.hooked.product ? ' on collection pages' : '') + '. Publishing saves them, but shoppers will not see them until the theme hook is installed.') : null,
        pending.length ? h('div', { class: 'card stack s' }, h('div', { class: 'row between' }, h('h2', null, 'Not published yet'), h('button', { class: 'btn sm ghost', onclick: () => { Mo.W = cleanCfg(live); UI.render(); } }, 'Discard')),
          h('div', { class: 'chips' }, pending.map((t) => h('span', { class: 'chip' }, t)))) : null,
        addCard,
        h('div', { class: 'card flat' },
          h('div', { class: 'row between', style: { padding: '16px 16px 8px 24px' } },
            h('div', { class: 'chips' }, data.brands.map((b) => h('button', { class: 'chip' + (b === Mo.brand ? ' on' : ''), onclick: () => { Mo.brand = b; UI.render(); } }, b))),
            h('input', { class: 'in sm', placeholder: 'Find a model', value: Mo.q, style: { maxWidth: '220px' }, oninput: (e) => { Mo.q = e.target.value; clearTimeout(Mo.t); Mo.t = setTimeout(() => { UI.render(); const i = document.querySelector('#main input[placeholder="Find a model"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); } })),
          h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' },
            h('thead', null, h('tr', null, h('th', null, list.length + ' models'), CT.map(([, label]) => h('th', { class: 'c' }, label)), h('th', null, 'Tag'), h('th', { class: 'c' }, 'Shown'))),
            h('tbody', null, rows)))),
        h('p', { class: 'small mute' }, 'Read from the live theme "' + cat.theme + '". A green tick is set in the theme and stays; a checkbox is yours to change. LOW STOCK shows on product pages only. The storefront orders the list by generation on its own.')));
  };
})();
