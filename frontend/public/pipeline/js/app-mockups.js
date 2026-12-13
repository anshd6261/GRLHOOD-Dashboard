/* GRLHOOD Pipeline — Mockups: import, views, layers, design slots, accuracy check */
(function () {
  'use strict';
  const G = window.GRL, E = window.GRLEngine, UI = G.ui, S = UI.S;
  const { h, icon, toast, paint, field, seg, page, modal } = UI;
  const M = { sub: 'views', vis: null, base: '', open: null, cmp: '', gen: 0, cloud: null, cloudAt: 0 };
  const KEYS = ['16-17', '17p-18p', 'duo-1', 'duo-2'];
  UI.onTemplateChange = () => { M.vis = null; M.base = ''; M.open = null; M.cmp = ''; };

  // ---------------------------------------------------------- helpers
  UI.busy = function (title) {
    const txt = h('p', { class: 'sub small' }, ''), fill = h('i', { style: { width: '0%' } });
    const wrap = h('div', { class: 'modal' }, h('div', { style: { width: 'min(440px, 100%)' } }, h('div', { class: 'stack m' }, h('h2', null, title), h('div', { class: 'bar' }, fill), txt)));
    document.body.appendChild(wrap);
    return {
      set(f, t) { if (f !== null && f !== undefined) fill.style.width = Math.round(Math.min(1, f) * 100) + '%'; if (t !== undefined) txt.textContent = t; },
      done() { wrap.remove(); }
    };
  };
  UI.select = function (options, value, onChange, cls) {
    const el = h('select', { class: cls || 'in sm', onchange: (e) => onChange(e.target.value) });
    options.forEach((o) => { const v = Array.isArray(o) ? o[0] : o; el.appendChild(h('option', { value: v }, Array.isArray(o) ? o[1] : o)); });
    el.value = value;
    return el;
  };
  const pasteZones = [];
  UI.dropZone = function (title, sub, onFiles, opts) {
    const o = opts || {};
    const input = h('input', { type: 'file', class: 'hide', multiple: true, onclick: (e) => e.stopPropagation() });
    if (o.folder) { input.webkitdirectory = true; input.setAttribute('webkitdirectory', ''); }
    if (o.accept) input.accept = o.accept;
    input.onchange = () => { if (input.files.length) onFiles(UI.fromInput(input.files)); input.value = ''; };
    const el = h('div', {
      class: 'drop', role: 'button', tabindex: '0', onclick: () => input.click(),
      ondragover: (e) => { e.preventDefault(); el.classList.add('over'); },
      ondragleave: () => el.classList.remove('over'),
      ondrop: async (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); const files = await UI.readDrop(e.dataTransfer); if (files.size) onFiles(files); }
    }, h('b', null, title), sub, input);
    if (o.small) el.classList.add('sm');

    /* paste: an image copied from a web page, or a copied image link */
    if (o.paste) {
      let busy = false;
      const take = async (e) => {
        if (busy || !el.isConnected) return;
        const t = e.target;
        if (t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return;   /* they are typing */
        const dt = e.clipboardData;
        if (!dt) return;
        const hasFile = [...(dt.items || [])].some((i) => i.kind === 'file' && /^image\//.test(i.type));
        const txt = (dt.getData ? dt.getData('text/plain') : '') || '';
        const hasLink = /^(https?:\/\/|data:image\/)/i.test(txt.trim()) && !/\s/.test(txt.trim());
        const hasImgHtml = /<img[^>]+src/i.test((dt.getData ? dt.getData('text/html') : '') || '');
        if (!hasFile && !hasLink && !hasImgHtml) return;
        e.preventDefault();
        busy = true;
        el.classList.add('over');
        try {
          const files = await UI.readPaste(dt);
          if (files.size) onFiles(files);
          else toast('Nothing on the clipboard that could be used as artwork', 'bad');
        } catch (err) {
          toast(err.message || 'That image could not be fetched', 'bad');
        } finally { busy = false; el.classList.remove('over'); }
      };
      el.addEventListener('paste', take);
      /* one listener for the whole page, so a re-render never stacks them up */
      pasteZones.push({ el, take });
      if (!pasteZones.bound) {
        pasteZones.bound = true;
        document.addEventListener('paste', (e) => {
          for (let i = pasteZones.length - 1; i >= 0; i--) {
            if (!pasteZones[i].el.isConnected) { pasteZones.splice(i, 1); continue; }
          }
          const z = pasteZones[pasteZones.length - 1];
          if (z && !e.defaultPrevented) z.take(e);
        });
      }
    }
    return el;
  };
  /* runs render jobs one per frame so a long grid never freezes the page */
  function queue(jobs) {
    const gen = ++M.gen;
    let i = 0;
    const step = () => {
      if (gen !== M.gen || i >= jobs.length) return;
      try { jobs[i++](); } catch (e) { console.error(e); }
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  }
  let saveTimer = 0;
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(() => UI.saveRig().catch((e) => toast(e.message, 'bad')), 350); }
  const pct = (n) => (n >= 99.95 ? '100' : n.toFixed(1)) + '%';
  const fidClass = (m) => (m >= 99 ? 'ok' : m >= 96 ? 'warn' : 'bad');

  // ----------------------------------------------------------- import
  async function doImport(map) {
    const pack = G.gatherPackage(map), files = pack.files;
    if (!pack.hasManifest) {
      /* an add-on folder or displacement maps for the mockup that is open */
      if (!pack.hasAddon && !pack.maps) return toast('No manifest.json in that drop. Drop the whole GRL_EXTRACT folder.', 'bad');
      if (!S.T) return toast('Import the GRL_EXTRACT folder first, then drop the add-on and the displacement maps.', 'bad');
      const bar2 = UI.busy('Updating the mockup');
      try {
        const r = await G.lib.addExtras(S.T.rec.id, files, (a, b) => bar2.set(a / b, 'Storing file ' + a + ' of ' + b));
        await UI.refreshTemplates();
        await UI.useTemplate(r.rec.id, true);
        bar2.done(); UI.render();
        toast(r.added + ' file' + (r.added === 1 ? '' : 's') + ' added to "' + r.rec.name + '"' + (r.rec.missing.length ? ' · ' + r.rec.missing.length + ' still missing' : ''), r.rec.missing.length ? 'bad' : 'ok');
      } catch (e) { bar2.done(); toast(e.message, 'bad'); }
      return;
    }
    const bar = UI.busy('Importing the mockup');
    try {
      const rec = await G.lib.importPackage(files, (a, b) => bar.set(a / b, 'Storing image ' + a + ' of ' + b));
      await UI.refreshTemplates();
      await UI.useTemplate(rec.id, true);
      bar.done();
      M.sub = 'views';
      UI.render();
      if (rec.missing.length) toast(rec.missing.length + ' image(s) named in the manifest were not in the folder. Check the Check tab.', 'bad');
      else toast('Imported "' + rec.name + '": ' + rec.rig.views.length + ' views', 'ok');
    } catch (e) { bar.done(); toast(e.message, 'bad'); }
  }
  async function loadDemo() {
    const bar = UI.busy('Loading the demo mockup');
    try {
      const rec = await G.lib.importDemo((a, b) => bar.set(a / b, 'Fetching ' + a + ' of ' + b));
      await UI.refreshTemplates(); await UI.useTemplate(rec.id, true);
      bar.done(); UI.render(); toast('Demo mockup loaded', 'ok');
    } catch (e) { bar.done(); toast(e.message, 'bad'); }
  }
  async function pushCloud() {
    const bar = UI.busy('Saving to the cloud');
    try {
      await G.cloud.push(S.T.rec.id, (t) => bar.set(null, t));
      S.T.rec = (await G.lib.list()).filter((t) => t.id === S.T.rec.id)[0] || S.T.rec;
      M.cloudAt = 0;
      bar.done(); UI.render(); toast('Saved. Any device with the passcode can now download this mockup.', 'ok');
    } catch (e) { bar.done(); toast(e.message, 'bad'); }
  }
  async function pullCloud(entry) {
    const bar = UI.busy('Downloading from the cloud');
    try {
      const rec = await G.cloud.pull(entry, (t) => bar.set(null, t));
      await UI.refreshTemplates(); await UI.useTemplate(rec.id, true);
      bar.done(); UI.render(); toast('Downloaded "' + rec.name + '"', 'ok');
    } catch (e) { bar.done(); toast(e.message, 'bad'); }
  }
  function loadCloudList() {
    if (!S.online || Date.now() - M.cloudAt < 60000) return;
    M.cloudAt = Date.now();
    G.cloud.registry().then((list) => { const changed = JSON.stringify(list) !== JSON.stringify(M.cloud); M.cloud = list; if (changed && S.tab === 'mockups') UI.render(); }).catch(() => { });
  }
  function importer(compact) {
    return UI.dropZone(compact ? 'Drop a GRL_EXTRACT folder to add or update a mockup' : 'Drop the GRL_EXTRACT folder here',
      h('span', null, compact ? 'or click to choose the folder' : 'or click to choose the folder'), doImport, { folder: true });
  }
  function cloudCard() {
    const local = new Map(S.templates.map((t) => [t.id, t]));
    const list = (M.cloud || []).filter((c) => !local.has(c.id) || (local.get(c.id).cloud && local.get(c.id).cloud.at < c.updatedAt));
    if (!list.length) return null;
    return h('div', { class: 'card stack s' }, h('h2', null, 'In the cloud'),
      list.map((c) => h('div', { class: 'row between' },
        h('div', null, h('b', null, c.name), h('div', { class: 'small mute' }, c.views + ' views · saved ' + UI.ago(c.updatedAt) + (local.has(c.id) ? ' · newer than this device' : ''))),
        h('button', { class: 'btn sm', onclick: () => pullCloud(c) }, icon('down'), 'Download'))));
  }

  // ------------------------------------------------------------- views
  function viewCard(T, v, jobs) {
    const cv = h('canvas', { width: 8, height: 10 });
    jobs.push(() => paint(cv, E.render(T.tpl, G.viewState(T, v, { slots: G.placeholderSlots(T) }), { scale: G.pvScale(T, 320) })));
    const badge = h('span', { class: 'badge' });
    const fid = T.rig.fidelity && T.rig.fidelity[v.id];
    const keyRow = h('div');
    const card = h('div', { class: 'vcard' });
    const sync = () => {
      card.className = 'vcard' + (v.on ? '' : ' off');
      badge.className = 'badge' + (v.kind === 'model' ? ' pink' : '');
      badge.textContent = v.kind === 'model' ? 'Model · ' + (v.group || 'no key') : v.case;
      tog.className = 'tog' + (v.on ? ' on' : '');
      keyRow.replaceChildren();
      if (v.kind === 'model') keyRow.appendChild(field('Storefront key', h('input', { class: 'in sm', list: 'grl-keys', value: v.group || '', placeholder: 'e.g. 17p-18p', onchange: (e) => { v.group = e.target.value.trim().toLowerCase(); sync(); saveSoon(); } }),
        'Shown when a shopper picks a phone in this group.'));
    };
    const tog = h('button', { class: 'tog', title: 'Use this view', onclick: () => { v.on = !v.on; sync(); saveSoon(); } });
    const body = h('div', { class: 'body' },
      h('input', { class: 'in sm', value: v.name, title: 'View name', onchange: (e) => { v.name = e.target.value.trim() || v.name; saveSoon(); } }),
      UI.select(G.CASES.concat(['Other']), v.case, (val) => { v.case = val; sync(); saveSoon(); }),
      h('div', { class: 'row between', style: { flexWrap: 'nowrap' } },
        seg([['main', 'Main'], ['model', 'Model']], v.kind, (k) => { v.kind = k; sync(); saveSoon(); }),
        h('input', { class: 'in sm', type: 'number', min: '1', value: String(v.num || 1), title: 'Order within its case type', 'aria-label': 'Order', style: { width: '54px', flex: 'none', padding: '0 8px', textAlign: 'center' }, onchange: (e) => { v.num = Math.max(1, +e.target.value || 1); saveSoon(); } })),
      keyRow,
      h('div', { class: 'row between' },
        fid ? h('span', { class: 'badge ' + fidClass(fid.match), title: 'Match with Photoshop' }, pct(fid.match) + ' match') : h('span', { class: 'small mute' }, v.source === 'comp' ? 'Layer comp' : v.source === 'auto' ? 'Found in layers' : v.source === 'custom' ? 'Made here' : 'Document'),
        v.source === 'custom' || v.source === 'auto' ? h('button', { class: 'btn sm ghost danger', onclick: () => {
          if (!confirm('Remove the view "' + v.name + '"?')) return;
          T.rig.views = T.rig.views.filter((x) => x !== v); saveSoon(); UI.render();
        } }, 'Remove') : null));
    card.appendChild(h('div', { class: 'pic checker' }, cv, badge, tog));
    card.appendChild(body);
    sync();
    return card;
  }
  function viewsTab(T) {
    const jobs = [];
    const list = G.sortedViews(T.rig);
    const gallery = list.filter((v) => v.kind !== 'model');
    const models = list.filter((v) => v.kind === 'model');
    const keys = h('datalist', { id: 'grl-keys' });
    [...new Set(KEYS.concat(T.rig.views.map((v) => v.group).filter(Boolean)))].forEach((k) => keys.appendChild(h('option', { value: k })));
    const section = (title, note, items) => {
      if (!items.length) return null;
      const grid = h('div', { class: 'grid gauto' });
      items.forEach((v) => grid.appendChild(viewCard(T, v, jobs)));
      return h('div', { class: 'stack' },
        h('div', { class: 'row between' },
          h('h3', null, title),
          h('span', { class: 'small mute' }, note)),
        grid);
    };
    const out = h('div', { class: 'stack big' },
      section('Gallery views', gallery.filter((v) => v.on).length + ' of ' + gallery.length + ' on · every product gets these', gallery),
      section('Phone models', models.filter((v) => v.on).length + ' of ' + models.length + ' on · 13 Pro to 16 Pro use the gallery views', models),
      keys);
    queue(jobs);
    return out;
  }

  // ------------------------------------------------------------ layers
  function layersTab(T) {
    const tpl = T.tpl, rig = T.rig;
    const views = G.previewOrder(G.sortedViews(rig));
    if (!M.base || !rig.views.some((v) => v.id === M.base)) M.base = views[0] ? views[0].id : '';
    const base = () => rig.views.filter((v) => v.id === M.base)[0] || views[0];
    if (!M.vis) M.vis = Object.assign({}, base().vis);
    if (!M.open) { M.open = new Set(); if (tpl.m.layers.length <= 80) tpl.m.layers.forEach((l) => { if (l.kind === 'group' && !l.parent) M.open.add(l.id); }); }
    const shown = (L) => (M.vis[L.id] === undefined ? L.visible !== false : !!M.vis[L.id]);
    const cv = h('canvas', { width: 8, height: 10 });
    let raf = 0;
    const draw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const b = base();
        paint(cv, E.render(tpl, { vis: M.vis, moved: b.moved || {}, look: b.look || {}, slots: G.placeholderSlots(T), colors: {} }, { scale: G.pvScale({ tpl }, 620) }));
      });
    };
    const tree = h('div', { class: 'tree' });
    const rowsOf = (ids, depth, out) => {
      ids.forEach((id) => {
        const L = tpl.layer(id);
        if (!L) return;
        const on = shown(L), isG = L.kind === 'group', open = M.open.has(id);
        const tags = [];
        if (L.so && rig.slots[L.so.key] && rig.slots[L.so.key].role !== 'static') tags.push(h('span', { class: 'badge pink' }, 'Design slot'));
        else if (L.so) tags.push(h('span', { class: 'badge' }, 'Smart'));
        if (L.kind === 'adjustment') tags.push(h('span', { class: 'badge' }, 'Adjust'));
        if (L.kind === 'text') tags.push(h('span', { class: 'badge' }, 'Text'));
        if (L.maskImg) tags.push(h('span', { class: 'badge' }, 'Mask'));
        if (L.fx && Object.keys(E.fxList(L)).length) tags.push(h('span', { class: 'badge' }, 'fx'));
        if (L.blend && L.blend !== 'normal' && L.blend !== 'passThrough') tags.push(h('span', { class: 'badge' }, L.blend));
        if (L.opacity !== undefined && L.opacity < 100) tags.push(h('span', { class: 'badge' }, Math.round(L.opacity) + '%'));
        if (isG) tags.push(h('button', { class: 'btn sm ghost', title: 'Show this group and hide the ones next to it', style: { height: '24px', padding: '0 8px' }, onclick: () => {
          const sibs = L.parent ? (tpl.layer(L.parent).children || []) : tpl.root;
          sibs.forEach((s) => { const x = tpl.layer(s); if (x && x.kind === 'group') M.vis[s] = s === id ? 1 : 0; });
          redraw();
        } }, 'Solo'));
        out.push(h('div', { class: 'ln' + (isG ? ' grp' : '') + (on ? '' : ' hid'), style: { paddingLeft: (4 + depth * 18) + 'px' } },
          h('button', { class: 'eye', title: on ? 'Hide' : 'Show', onclick: () => { M.vis[id] = on ? 0 : 1; redraw(); } }, icon(on ? 'eye' : 'eyeoff')),
          isG ? h('button', { class: 'eye', title: open ? 'Collapse' : 'Expand', onclick: () => { if (open) M.open.delete(id); else M.open.add(id); redraw(true); } }, open ? '▾' : '▸') : h('span', { style: { width: '26px', flex: 'none' } }),
          h('span', { class: 'nm', title: L.name }, (L.clip ? '↳ ' : '') + L.name),
          h('span', { class: 'k' }, tags)));
        if (isG && open) rowsOf(L.children || [], depth + 1, out);
      });
      return out;
    };
    const redraw = (treeOnly) => { const top = tree.scrollTop; tree.replaceChildren(...rowsOf(tpl.root, 0, [])); tree.scrollTop = top; if (!treeOnly) draw(); };
    redraw();
    const baseSel = UI.select(views.map((v) => [v.id, v.name]), M.base, (id) => { M.base = id; M.vis = Object.assign({}, base().vis); redraw(); });
    const saveNew = () => modal((close) => {
      const d = { name: '', kind: 'model', group: '', cs: 'Double Armoured' };
      const keyField = field('Storefront key', h('input', { class: 'in', list: 'grl-keys2', placeholder: 'e.g. 17p-18p', oninput: (e) => { d.group = e.target.value.trim().toLowerCase(); } }), 'Phones in this group show this image. Existing keys: ' + KEYS.join(', ') + '.');
      const dl = h('datalist', { id: 'grl-keys2' }, KEYS.map((k) => h('option', { value: k })));
      return h('div', { class: 'stack m' }, h('h2', null, 'Save these layers as a view'),
        field('Name', h('input', { class: 'in', placeholder: 'iPhone 18 Air', oninput: (e) => { d.name = e.target.value; } })),
        field('Kind', seg([['model', 'Model image'], ['main', 'Gallery view']], d.kind, (k) => { d.kind = k; keyField.classList.toggle('hide', k !== 'model'); })),
        keyField, dl,
        field('Case type', UI.select(G.CASES.concat(['Other']), d.cs, (v) => { d.cs = v; }, 'in')),
        h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn ghost', onclick: close }, 'Cancel'),
          h('button', { class: 'btn pri', onclick: () => {
            if (!d.name.trim()) return toast('Give the view a name', 'bad');
            if (d.kind === 'model' && !d.group) return toast('Give the model view a storefront key', 'bad');
            const b = base();
            const same = rig.views.filter((v) => v.kind === d.kind && v.case === d.cs);
            rig.views.push({ id: G.uid('v'), name: d.name.trim(), case: d.cs, num: G.viewNum(d.name) || same.length + 1, on: true, kind: d.kind, group: d.kind === 'model' ? d.group : '', vis: Object.assign({}, M.vis), moved: b.moved || {}, look: b.look || {}, ref: '', source: 'custom' });
            saveSoon(); close(); M.sub = 'views'; UI.render(); toast('View saved', 'ok');
          } }, 'Save view')));
    });
    const b0 = base();
    return h('div', { class: 'split' },
      h('div', { class: 'card flat' }, h('div', { class: 'row between', style: { padding: '16px 16px 8px' } }, h('h2', null, 'Layers'), h('span', { class: 'small mute' }, tpl.m.layers.length + ' layers · eye shows or hides, Solo isolates a group')), tree),
      h('div', { class: 'stack m sticky' },
        h('div', { class: 'pic checker' }, cv),
        h('div', { class: 'card stack m' },
          field('Start from view', baseSel),
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', onclick: saveNew }, icon('create'), 'Save as new view'),
            b0 && b0.source !== 'comp' && b0.source !== 'base' ? h('button', { class: 'btn', onclick: () => { b0.vis = Object.assign({}, M.vis); saveSoon(); toast('Updated "' + b0.name + '"', 'ok'); } }, 'Update "' + b0.name + '"') : null,
            h('button', { class: 'btn ghost', onclick: () => { M.vis = Object.assign({}, base().vis); redraw(); } }, 'Reset')))));
  }

  // ------------------------------------------------------------- slots
  function slotsTab(T) {
    const tpl = T.tpl, rig = T.rig;
    const rows = Object.keys(rig.slots).map((key) => {
      const e = tpl.soByKey[key], size = tpl.slotSize(key), im = e && tpl.img(e.img);
      const pic = h('canvas', { class: 'thumb', width: 88, height: 110 });
      if (im) { const x = pic.getContext('2d'), k = Math.min(88 / im.width, 110 / im.height); x.drawImage(im, (88 - im.width * k) / 2, (110 - im.height * k) / 2, im.width * k, im.height * k); }
      return h('tr', null,
        h('td', null, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, pic, h('div', null, h('b', null, rig.slots[key].label), h('div', { class: 'small mute' }, (size ? size.w + ' × ' + size.h + ' px · ' + Math.round(size.res) + ' dpi' : 'size unknown') + ' · used by ' + (e ? e.layers.length : 0) + ' layer' + (e && e.layers.length === 1 ? '' : 's'))))),
        h('td', null, seg([['primary', 'Main design'], ['secondary', 'Second design'], ['static', 'Not a slot']], rig.slots[key].role, (role) => {
          if (role === 'primary') for (const k in rig.slots) if (k !== key && rig.slots[k].role === 'primary') rig.slots[k].role = 'secondary';
          rig.slots[key].role = role; saveSoon(); UI.render();
        })));
    });
    const dev = rig.device, bg = rig.bg;
    return h('div', { class: 'stack' },
      h('div', { class: 'card flat' }, h('div', { style: { padding: '24px 24px 8px' } }, h('h2', null, 'Design slots'),
        h('p', { class: 'sub small', style: { marginTop: '6px' } }, 'Smart objects that receive the artwork.')),
        rows.length ? h('table', { class: 't' }, h('tbody', null, rows)) : h('div', { class: 'mute' }, 'No smart objects were found in this mockup.')),
      h('div', { class: 'grid g2 even' },
        h('div', { class: 'card stack m' }, h('h2', null, 'Phone colours'),
          dev.colors.length ? h('div', { class: 'chips' }, dev.colors.map((c) => h('button', { class: 'chip' + (dev.selected === c ? ' on' : ''), onclick: () => { dev.selected = c; saveSoon(); UI.render(); } }, c)))
            : h('p', { class: 'mute small' }, 'None found. Name a group "' + G.settings.get().deviceGroup + '" in the PSD and put one folder per phone colour inside it.'),
          dev.colors.length ? h('p', { class: 'small mute' }, 'The highlighted colour is the default for new products.') : null),
        h('div', { class: 'card stack m' }, h('h2', null, 'Background colour'),
          bg.layers.length ? h('div', { class: 'row' }, h('span', { class: 'sw on' }, h('i', { style: { background: bg.color || '#888' } })), h('div', null, h('b', null, bg.layers.length + ' linked layer' + (bg.layers.length === 1 ? '' : 's')), h('div', { class: 'small mute' }, 'Recoloured per product in Create.')))
            : h('p', { class: 'mute small' }, 'None found. Name a layer "' + G.settings.get().bgLayer + '" and give it a Color Overlay effect.'))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => {
        const fresh = G.autoRig(T.rec.manifest, { views: rig.views, device: rig.device });
        fresh.fidelity = rig.fidelity || {};
        T.rig = fresh; saveSoon(); UI.render(); toast('Slots and colours detected again', 'ok');
      } }, 'Detect again'), h('span', { class: 'small mute' }, 'Uses the layer names set in Settings.')));
  }

  // ------------------------------------------------------------- check
  function checkTab(T) {
    const tpl = T.tpl, rig = T.rig;
    const issues = E.inspect(tpl, G.renderSlotKeys(rig));
    (T.rec.missing || []).forEach((p) => issues.unshift({ level: 'error', name: p, msg: 'Image missing from the imported folder.' }));
    const lv = { error: ['bad', 'Problem'], warn: ['warn', 'Check'], info: ['', 'Note'] };
    const refViews = G.sortedViews(rig).filter((v) => v.ref && tpl.img(v.ref));
    rig.fidelity = rig.fidelity || {};
    const viewer = h('div');
    const showCmp = (v) => {
      M.cmp = v.id;
      const mine = E.render(tpl, G.viewState(T, v, { slots: G.placeholderSlots(T) }), { scale: 1 });
      const ref = tpl.img(v.ref), d = E.diff(mine, ref, true);
      const fig = (src, cap) => { const c = h('canvas'); if (src instanceof ImageBitmap) { c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); } else paint(c, src); return h('figure', null, h('div', { class: 'pic checker' }, c), h('figcaption', null, cap)); };
      viewer.replaceChildren(h('div', { class: 'card stack m' }, h('div', { class: 'row between' }, h('h2', null, v.name), h('span', { class: 'badge ' + fidClass(d.match) }, pct(d.match) + ' of pixels match')),
        h('div', { class: 'cmp' }, fig(mine, 'Pipeline'), fig(ref, 'Photoshop'), fig(d.map, 'Difference (pink = different)'))));
    };
    const tbody = h('tbody');
    const drawRows = () => {
      tbody.replaceChildren(...refViews.map((v) => {
        const f = rig.fidelity[v.id];
        return h('tr', { class: 'clk' + (M.cmp === v.id ? ' sel' : ''), onclick: () => { showCmp(v); drawRows(); } },
          h('td', null, h('b', null, v.name)), h('td', null, v.case),
          h('td', null, f ? h('span', { class: 'badge ' + fidClass(f.match) }, pct(f.match)) : h('span', { class: 'mute' }, 'not run')),
          h('td', null, f ? h('span', { class: 'badge ' + fidClass(f.layers) }, pct(f.layers)) : ''),
          h('td', { class: 'mute small' }, f ? (f.match >= 99 ? 'Matches Photoshop' : f.layers >= 99 ? 'Layers match; the design placement differs' : 'Layer compositing differs') : ''));
      }));
    };
    drawRows();
    const run = h('button', { class: 'btn pri', disabled: !refViews.length, onclick: async () => {
      const bar = UI.busy('Comparing with Photoshop');
      try {
        for (let i = 0; i < refViews.length; i++) {
          const v = refViews[i];
          bar.set(i / refViews.length, v.name);
          await new Promise((r) => setTimeout(r, 20));
          const ref = tpl.img(v.ref);
          const placed = E.diff(E.render(tpl, G.viewState(T, v, { slots: G.placeholderSlots(T) }), { scale: 1 }), ref);
          const flat = E.diff(E.render(tpl, G.viewState(T, v, {}), { scale: 1 }), ref);
          rig.fidelity[v.id] = { match: placed.match, mean: placed.mean, layers: flat.match, at: Date.now() };
        }
        saveSoon(); bar.done(); drawRows();
        const worst = Math.min.apply(null, refViews.map((v) => rig.fidelity[v.id].match));
        toast(worst >= 99 ? 'Every view matches Photoshop' : 'Lowest match is ' + pct(worst) + '. Click a row to see where.', worst >= 99 ? 'ok' : 'bad');
      } catch (e) { bar.done(); toast(e.message, 'bad'); }
    } }, 'Compare with Photoshop');
    return h('div', { class: 'stack' },
      h('div', { class: 'card flat' },
        h('div', { class: 'row between', style: { padding: '24px 24px 16px' } }, h('div', null, h('h2', null, 'Accuracy'), h('p', { class: 'sub small', style: { marginTop: '6px', maxWidth: '64ch' } }, 'Compares each view with Photoshop\'s render.')), run),
        refViews.length ? h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'View'), h('th', null, 'Case'), h('th', null, 'With design placed'), h('th', null, 'Layers only'), h('th', null, 'Reading'))), tbody)
          : h('div', { class: 'mute' }, 'No Photoshop reference pictures in this package.')),
      viewer,
      h('div', { class: 'card stack m' }, h('div', { class: 'row between' }, h('h2', null, 'Health'), h('span', { class: 'badge ' + (issues.some((i) => i.level === 'error') ? 'bad' : issues.some((i) => i.level === 'warn') ? 'warn' : 'ok') }, issues.length ? issues.length + ' finding' + (issues.length === 1 ? '' : 's') : 'Nothing to report')),
        issues.length ? h('div', { class: 'feed' }, issues.map((i) => h('div', null, h('span', { class: 'badge ' + lv[i.level][0], style: { width: '64px', justifyContent: 'center', flex: 'none' } }, lv[i.level][1]), h('span', null, i.name ? h('b', null, i.name + ': ') : null, i.msg))))
          : h('p', { class: 'mute small' }, 'Every layer, blend mode, mask and effect in this mockup is supported.')));
  }

  // --------------------------------------------------------------- tab
  /* a displaced layer with no map renders flat; say so instead of letting it look wrong */
  function missingMaps(T) {
    const want = new Set(), have = new Set();
    (T.rig.views || []).forEach(() => {});
    (T.tpl.m.layers || []).forEach((L) => {
      const d = L.so && L.so.displace;
      if (d && d.enabled !== false && d.map) want.add(d.map);
    });
    (T.rec.missing || []).forEach((f) => have.add(f));
    const gone = [...want].filter((f) => !T.tpl.img(f) || have.has(f));
    if (!gone.length) return null;
    return h('div', { class: 'note bad' },
      h('b', null, gone.length + ' displacement map' + (gone.length === 1 ? '' : 's') + ' missing'),
      h('p', null, 'These layers render flat until the map is here: ' + gone.map((f) => f.split('/').pop()).join(', ') + '. Drop the displacement map PNGs on this tab.'));
  }

  UI.views.mockups = function () {
    loadCloudList();
    const T = S.T;
    const script = h('a', { class: 'btn', href: 'extract/grlhood-extract.jsx', download: 'grlhood-extract.jsx' }, icon('down'), 'Extract script');
    if (!T) {
      const stepCard = (n, t, d) => h('div', { class: 'card stack s' }, h('h3', null, 'Step ' + n), h('b', { style: { fontSize: '16px' } }, t), h('p', { class: 'sub small' }, d));
      return page('Mockups', '', script,
        h('div', { class: 'stack' },
          h('div', { class: 'grid g3' },
            stepCard(1, 'Get the script', 'Use the button above.'),
            stepCard(2, 'Run it in Photoshop', 'File › Scripts › Browse, on the mockup PSD.'),
            stepCard(3, 'Drop the folder here', 'GRL_EXTRACT, next to the PSD.')),
          importer(false), cloudCard(),
          h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: loadDemo }, 'No PSD at hand? Load the demo mockup'))));
    }
    const rec = T.rec, tpl = T.tpl;
    const cloudBadge = !rec.cloud ? h('span', { class: 'badge' }, 'Only on this device') : rec.cloud.dirty ? h('span', { class: 'badge warn' }, 'Changed since last cloud save') : h('span', { class: 'badge ok' }, 'Saved to cloud');
    const picker = S.templates.length > 1 ? h('div', { class: 'chips' }, S.templates.map((t) => h('button', { class: 'chip' + (t.id === rec.id ? ' on' : ''), onclick: () => UI.useTemplate(t.id) }, t.name))) : null;
    const tabs = h('div', { class: 'tabs' }, [['views', 'Views'], ['layers', 'Layers'], ['slots', 'Slots & colours'], ['check', 'Check']].map(([id, label]) =>
      h('button', { class: M.sub === id ? 'on' : '', onclick: () => { M.sub = id; UI.render(); } }, label)));
    const body = M.sub === 'layers' ? layersTab(T) : M.sub === 'slots' ? slotsTab(T) : M.sub === 'check' ? checkTab(T) : viewsTab(T);
    const removeRow = h('div', { class: 'row wrap' }, cloudBadge,
            h('button', { class: 'btn sm ghost danger', onclick: async () => {
              if (!confirm('Remove "' + rec.name + '" from this device?' + (rec.cloud ? ' The cloud copy stays.' : ' It is not saved to the cloud.'))) return;
              await G.lib.remove(rec.id); S.T = null; await UI.refreshTemplates(); UI.render();
            } }, 'Remove'),
            rec.cloud && S.online ? h('button', { class: 'btn sm ghost danger', onclick: async () => {
              if (!confirm('Delete the cloud copy of "' + rec.name + '"? Other devices will no longer be able to download it.')) return;
              try { await G.cloud.remove(rec.id); rec.cloud = null; await G.lib.save(rec); M.cloudAt = 0; UI.render(); toast('Cloud copy deleted'); } catch (e) { toast(e.message, 'bad'); }
            } }, 'Delete cloud copy') : null);
    return page('Mockups', rec.name + ' · ' + tpl.W + ' × ' + tpl.H + ' px · ' + tpl.m.layers.length + ' layers · ' + T.rig.views.length + ' views · updated ' + UI.ago(rec.updatedAt),
      [script, h('button', { class: 'btn', disabled: !S.online, title: S.online ? '' : 'Connect the server first', onclick: pushCloud }, icon('cloud'), 'Save to cloud')],
      h('div', { class: 'stack big' },
        h('div', { class: 'row wrap between' }, h('div', { class: 'row wrap' }, tabs, picker), removeRow),
        missingMaps(T),
        h('div', { class: 'stack' }, body),
        h('div', { class: 'grid g2 even' }, importer(true), cloudCard())));
  };
})();
