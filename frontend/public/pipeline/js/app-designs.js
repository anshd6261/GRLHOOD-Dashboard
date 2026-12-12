/* GRLHOOD Pipeline — Designs: products built but not published, and publishing them in a run */
(function () {
  'use strict';
  const G = window.GRL, UI = G.ui, S = UI.S;
  const { h, icon, toast, page, field } = UI;

  const D = {
    list: null,          // the saved records, newest first
    picked: new Set(),   // ids queued for a run
    run: null,           // the run that is working now: { id, ids, titles, state: {id: {step, msg, state}}, stop, live, done, failed }
    open: null,          // the run whose list is open in Activity
    loading: false
  };
  const urls = new Map();
  const thumbUrl = (rec) => {
    if (!rec.thumb) return '';
    if (!urls.has(rec.id)) urls.set(rec.id, URL.createObjectURL(rec.thumb));
    return urls.get(rec.id);
  };

  async function load(render) {
    D.loading = true;
    try { D.list = await G.designs.list(); } catch (e) { D.list = []; }
    D.loading = false;
    [...D.picked].forEach((id) => { if (!D.list.some((r) => r.id === id)) D.picked.delete(id); });
    if (render !== false) UI.render();
  }
  UI.designsReload = () => load();
  /* the library is read again on every visit, so it never shows a design
     the way it was before it was last edited */
  const prevTab = UI.onTab;
  UI.onTab = function (tab) { if (prevTab) prevTab(tab); if (tab === 'designs' && D.list !== null && !D.run) load(); };

  const when = (ms) => {
    if (!ms) return '';
    const d = Math.floor((Date.now() - ms) / 1000);
    if (d < 60) return 'just now';
    if (d < 3600) return Math.floor(d / 60) + ' min ago';
    if (d < 86400) return Math.floor(d / 3600) + ' h ago';
    if (d < 172800) return 'yesterday';
    return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };

  // ------------------------------------------------------------ the run
  /* Several designs at once. Each gets the same nine steps the Creator shows.
     Drawing and the SKU are taken in turn (one canvas, one number at a time); the
     uploads and the store calls of different designs run side by side.
     A dropped connection is tried again from the step that stopped, so a design
     never leaves a second half-made product behind. A failure stops that design
     only — the rest of the run carries on.
     What each design has finished is kept with the saved design, so a run the
     page was closed on continues from there. */
  const AT_ONCE = 6;
  const partials = new Map();     // design id -> what its stopped publish had finished
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const turns = () => { let tail = Promise.resolve(); return (fn) => { const run = tail.then(fn); tail = run.then(() => {}, () => {}); return run; }; };
  const transient = (e) => !!(e && (e.offline || /Failed to fetch|NetworkError|Load failed|answered 5\d\d|answered 429|THROTTLED|Throttled|timed? ?out/i.test(String(e.message || ''))));

  /* every run, newest first. The list is kept in this browser, so it is still
     there after the page was closed. */
  const RUNS_KEY = 'grl_pipe_runs';
  let runs = [];
  try { runs = JSON.parse(localStorage.getItem(RUNS_KEY) || '[]') || []; } catch (e) { runs = []; }
  runs.forEach((r) => {
    if (!r.live) return;
    r.live = false; r.interrupted = true; r.endedAt = r.endedAt || Date.now();
    r.ids.forEach((id) => { const st = r.state[id]; if (!st || st.state === 'run' || st.state === 'wait') r.state[id] = { state: 'wait', step: 'Not done', msg: 'the page was closed' }; });
  });
  const saveRuns = () => {
    try {
      localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, 12).map((r) => ({
        id: r.id, at: r.at, endedAt: r.endedAt || 0, ids: r.ids, titles: r.titles, state: r.state,
        done: r.done, failed: r.failed, live: !!r.live, stop: !!r.stop, interrupted: !!r.interrupted }))));
    } catch (e) { /* the list is a convenience */ }
  };
  saveRuns();
  const leftOf = (r) => r.ids.filter((id) => !(r.state[id] && r.state[id].state === 'done'));
  UI.navBadge = (id) => (id === 'activity' && D.run && D.run.live ? D.run.ids.length - D.run.done - D.run.failed : 0);
  let paintT = 0;
  const paint = () => {
    if (paintT) return;
    paintT = setTimeout(() => {
      paintT = 0; saveRuns();
      /* other tabs are left alone while a run works: only the badge moves */
      if (S.tab === 'activity' || S.tab === 'designs') UI.render(); else UI.paintNav();
    }, 200);
  };
  window.addEventListener('beforeunload', (e) => { if (D.run && D.run.live) { saveRuns(); e.preventDefault(); e.returnValue = ''; } });

  async function publishRun() {
    const ids = [...D.picked];
    if (!ids.length) return;
    if (D.run && D.run.live) return;
    if (UI.creator && UI.creator.busy()) return toast('The Creator is publishing right now', 'bad');
    const order = ids.map((id) => D.list.filter((r) => r.id === id)[0]).filter(Boolean);
    const wrong = order.filter((r) => !S.T || r.tplId !== S.T.rec.id);
    if (wrong.length) {
      const names = [...new Set(wrong.map((r) => r.tplName || 'another mockup'))].join(', ');
      return toast(wrong.length + ' of them were built on ' + names + '. Load that mockup first, or pick only this mockup’s designs.', 'bad');
    }
    const titles = {}; order.forEach((r) => { titles[r.id] = r.title || 'Untitled'; });
    const run = D.run = { id: 'r' + Date.now().toString(36), at: Date.now(), ids: order.map((r) => r.id), titles, state: {}, stop: false, done: 0, failed: 0, live: true };
    runs.unshift(run); D.open = run.id; saveRuns();
    UI.go('activity');

    let lastSku = 0;
    const base = {
      drawLock: turns(), skuLock: turns(),
      nextSku: () => (lastSku ? String(lastSku + 1) : ''),
      skuUsed: (sku) => { const n = parseInt(sku, 10); lastSku = /^\d+$/.test(String(sku)) && n > 0 ? n : 0; },
      skuFailed: () => { lastSku = 0; }            // let the server look the number up again
    };

    const one = async (rec) => {
      const st = run.state[rec.id] = { state: 'run', step: 'Starting', msg: '' };
      paint();
      let job = null;
      try {
        job = await UI.creator.job(rec);
        const on = (id, state, msg) => {
          st.step = (G.STEPS.filter((x) => x[0] === id)[0] || [id, id])[1] || id;
          st.msg = msg || '';
          paint();
        };
        let res = null, prior = partials.get(rec.id) || null;
        /* started in an earlier visit: carry on with that product if it is still there */
        if (!prior && rec.pub && rec.pub.job) {
          prior = Object.assign({ images: [], warnings: [] }, rec.pub);
          if (prior.productId) {
            try { await G.api.get('/product/media?id=' + encodeURIComponent(prior.productId)); }
            catch (e) { if (transient(e)) throw e; prior = null; delete rec.pub; }      // that draft was deleted: start over
          }
        }
        const opt = Object.assign({}, base, { progress: (r) => { rec.pub = G.slimResult(r); G.idb.put('drafts', rec).catch(() => {}); } });
        for (let n = 0; ; n++) {
          try { res = await G.publish(job.T, job.draft, job.views, job.status, on, prior, opt); break; }
          catch (e) {
            if (e.partial) { prior = e.partial; partials.set(rec.id, prior); }
            if (!transient(e) || n >= 3 || run.stop) throw e;
            st.step = 'Trying again'; st.msg = e.message; paint();
            await sleep(5000 * (n + 1));
          }
        }
        partials.delete(rec.id);
        run.state[rec.id] = { state: 'done', step: res.sku ? 'SKU ' + res.sku : 'Published', msg: (res.warnings && res.warnings.length ? res.warnings.length + ' warning' + (res.warnings.length > 1 ? 's' : '') : ''), admin: res.admin };
        run.done++;
        delete rec.pub;
        rec.publishedAt = Date.now(); rec.sku = res.sku || ''; rec.admin = res.admin || '';
        try { await G.designs.put(rec); } catch (e) { /* the product is live either way */ }
        D.picked.delete(rec.id);
      } catch (e) {
        run.state[rec.id] = { state: 'fail', step: 'Stopped', msg: e.message };
        run.failed++;
      }
      /* give the artwork's memory back before the next design is opened */
      if (job && job.draft && job.draft.layers) job.draft.layers.forEach((l) => { try { if (l.img && l.img.close) l.img.close(); } catch (e) { } });
      paint();
    };

    let next = 0;
    const worker = async () => {
      for (;;) {
        if (run.stop) return;
        const i = next++;
        if (i >= order.length) return;
        await one(order[i]);
      }
    };
    const workers = [];
    for (let w = 0; w < Math.min(AT_ONCE, order.length); w++) workers.push(worker());
    await Promise.all(workers);
    run.live = false; run.endedAt = Date.now();
    D.run = null; saveRuns();
    toast(run.done + ' published' + (run.failed ? ', ' + run.failed + ' stopped' : ''), run.failed ? 'bad' : 'ok');
    G.log.add('publish', 'Run of ' + run.ids.length + ': ' + run.done + ' published, ' + run.failed + ' stopped');
    await load(false);
    UI.render();
  }

  /* the designs a run did not finish, sent through again from where each one stopped */
  async function continueRun(r) {
    if (D.run && D.run.live) return toast('Another run is working right now', 'bad');
    await load(false);
    const left = leftOf(r).filter((id) => D.list.some((x) => x.id === id));
    if (!left.length) { toast('Nothing left to publish in that run', 'ok'); return; }
    D.picked = new Set(left);
    await publishRun();
  }

  /* the Creator hands its whole batch over in one go */
  UI.designsPublish = async function (ids) {
    await load(false);
    D.picked = new Set((ids || []).filter((id) => D.list.some((r) => r.id === id)));
    if (!D.picked.size) { UI.render(); return toast('Save the designs first', 'bad'); }
    await publishRun();
  };

  function procCard(r) {
    const total = r.ids.length, live = !!r.live, open = D.open === r.id;
    const now = r.ids.filter((id) => r.state[id] && r.state[id].state === 'run').length;
    const left = leftOf(r).length;
    const title = live ? (r.stop ? 'Finishing the ' + now + ' in progress' : 'Publishing ' + total + ' design' + (total > 1 ? 's' : ''))
      : r.interrupted ? 'Stopped when the page closed' : left ? 'Finished with ' + left + ' left' : 'Published ' + total + ' design' + (total > 1 ? 's' : '');
    const meta = [live ? now + ' at a time' : '', r.failed ? r.failed + ' stopped' : '', 'started ' + when(r.at)].filter(Boolean).join(' · ');
    const rows = open ? r.ids.map((id) => {
      const st = r.state[id] || { state: 'wait', step: 'Waiting', msg: '' };
      return h('div', { class: 'ln' },
        h('span', { class: 'row', style: { gap: '10px', minWidth: '0' } },
          h('b', { class: 'dot ' + st.state }), h('span', { class: 'trunc' }, r.titles[id] || 'Untitled')),
        st.state === 'done' && st.admin
          ? h('a', { class: 'ok', href: st.admin, target: '_blank', rel: 'noopener' }, st.step + (st.msg ? ' · ' + st.msg : ''))
          : h('b', { class: st.state === 'fail' ? 'bad' : st.state === 'done' ? 'ok' : '' }, st.step + (st.msg ? ' · ' + st.msg : '')));
    }) : null;
    return h('section', { class: 'card stack pcard' + (open ? ' open' : '') },
      h('div', { class: 'ptop' },
        h('div', { class: 'stack xs', style: { minWidth: '0' } }, h('h3', null, title), h('span', { class: 'sub' }, meta)),
        h('div', { class: 'pnum' }, String(r.done), h('small', null, ' / ' + total))),
      h('div', { class: 'pbar' + (!live && !left ? ' done' : '') }, h('i', { style: { width: Math.round(100 * r.done / Math.max(1, total)) + '%' } })),
      rows ? h('div', { class: 'kv' }, rows) : null,
      h('div', { class: 'pact' },
        h('button', { class: 'btn sm' + (open ? ' ghost' : ''), onclick: () => { D.open = open ? null : r.id; UI.render(); } }, open ? 'Close the list' : 'Open'),
        live ? h('button', { class: 'btn sm ghost', disabled: r.stop, onclick: () => { r.stop = true; toast('Stopping after the ones in progress'); paint(); } }, r.stop ? 'Stopping' : 'Stop') : null,
        !live && left ? h('button', { class: 'btn sm pri', disabled: !!(D.run && D.run.live), onclick: () => continueRun(r) }, 'Continue · ' + left + ' left') : null,
        !live ? h('button', { class: 'btn sm ghost', onclick: () => { runs = runs.filter((x) => x !== r); saveRuns(); UI.render(); } }, 'Remove') : null));
  }
  UI.views.activity = function () {
    if (!runs.length) {
      return page('Activity', '', null,
        h('div', { class: 'empty' },
          h('b', null, 'Nothing is running'),
          h('span', null, 'A publishing run shows up here while it works and stays here when it is done. You can move around the site meanwhile.'),
          h('button', { class: 'btn pri', onclick: () => UI.go('designs') }, icon('designs'), 'Open Designs')));
    }
    return page('Activity', '', null, h('div', { class: 'grid acts' }, runs.map(procCard)));
  };

  /* the card in Designs is the iPhone 17 Pro mockup. Designs saved before that
     rule are drawn again, one at a time, whenever no run is working. */
  let fixing = false;
  async function fixThumbs() {
    if (fixing || !S.T || !D.list) return;
    fixing = true;
    try {
      for (const row of D.list.slice()) {
        if (D.run && D.run.live) break;
        if (row.thumbV === 2 || !S.T || row.tplId !== S.T.rec.id) continue;
        let job = null;
        try {
          job = await UI.creator.job(row);
          const v = G.previewOrder(G.sortedViews(job.T.rig, true))[0];
          const out = v ? await G.renderViews(job.T, job.draft, [v]) : [];
          const rec = await G.designs.get(row.id);            // the record as it is now, nothing else is touched
          if (rec && out[0] && !(D.run && D.run.live)) {
            rec.thumb = out[0].blob; rec.thumbV = 2;
            await G.idb.put('drafts', rec);
            row.thumb = rec.thumb; row.thumbV = 2;
            if (urls.has(row.id)) { URL.revokeObjectURL(urls.get(row.id)); urls.delete(row.id); }
            if (S.tab === 'designs') UI.render();
          }
        } catch (e) { row.thumbV = 2; /* not worth a second try this visit */ }
        if (job && job.draft && job.draft.layers) job.draft.layers.forEach((l) => { try { if (l.img && l.img.close) l.img.close(); } catch (e) { } });
        await sleep(30);
      }
    } finally { fixing = false; }
  }

  function runBanner() {
    const r = D.run;
    return h('section', { class: 'card stack s' },
      h('div', { class: 'row wrap between' },
        h('div', { class: 'stack xs' },
          h('h3', null, 'Publishing ' + r.ids.length + ' designs'),
          h('span', { class: 'sub' }, r.done + ' published' + (r.failed ? ' · ' + r.failed + ' stopped' : '') + ' · ' + (r.ids.length - r.done - r.failed) + ' to go')),
        h('button', { class: 'btn sm', onclick: () => { D.open = r.id; UI.go('activity'); } }, 'Open in Activity')));
  }

  // ----------------------------------------------------------- the grid
  function card(rec) {
    const on = D.picked.has(rec.id);
    const busy = !!(D.run && D.run.live && D.run.ids.indexOf(rec.id) > -1);
    const mine = S.T && rec.tplId === S.T.rec.id;
    const tags = [].concat(rec.colors || [], rec.styles || []).slice(0, 3);
    const meta = [rec.views ? rec.views + ' views' : '', mine ? '' : (rec.tplName || ''), when(rec.updatedAt)].filter(Boolean).join(' · ');
    return h('article', { class: 'dcard' + (on ? ' on' : '') },
      h('div', { class: 'dcard-art', onclick: () => { if (!busy) { on ? D.picked.delete(rec.id) : D.picked.add(rec.id); UI.render(); } } },
        rec.thumb ? h('img', { src: thumbUrl(rec), alt: '' }) : h('div', { class: 'dcard-blank' }, icon('create')),
        h('span', { class: 'dcard-tick' }, on ? icon('check') : null),
        rec.publishedAt ? h('span', { class: 'dcard-flag' }, 'Published') : null),
      h('div', { class: 'dcard-body' },
        h('h4', null, rec.title || 'Untitled'),
        h('p', { class: 'dcard-meta' }, meta),
        tags.length ? h('div', { class: 'row wrap', style: { gap: '6px' } }, tags.map((t) => h('span', { class: 'badge' }, t))) : null,
        h('div', { class: 'row', style: { gap: '8px' } },
          h('button', { class: 'btn sm', disabled: busy, onclick: async () => { await UI.creator.open(rec.id); } }, 'Open'),
          h('button', { class: 'btn sm ghost', disabled: busy, onclick: async () => {
            const copy = Object.assign({}, rec, { id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: rec.title + ' COPY', publishedAt: 0, sku: '', admin: '', createdAt: Date.now() });
            const d = JSON.parse(rec.state);
            for (const l of d.layers) { const b = await G.designs.art.get(rec.id, l.id); if (b) await G.designs.art.put(copy.id, l.id, b); }
            await G.designs.put(copy); toast('Copied', 'ok'); load();
          } }, 'Duplicate'),
          h('button', { class: 'btn sm danger ghost ico', disabled: busy, onclick: async () => {
            if (!confirm('Delete "' + rec.title + '"? The artwork saved with it goes too.')) return;
            await G.designs.remove(rec.id); D.picked.delete(rec.id);
            if (urls.has(rec.id)) { URL.revokeObjectURL(urls.get(rec.id)); urls.delete(rec.id); }
            toast('Deleted'); load();
          }, title: 'Delete this design' }, icon('trash'))),
        mine ? null : h('p', { class: 'dcard-warn' }, 'Built on ' + (rec.tplName || 'another mockup'))));
  }

  UI.views.designs = function () {
    if (D.list === null) { if (!D.loading) load(); return page('Designs', '', null, h('div', { class: 'empty' }, h('b', null, 'Reading this device…'))); }

    if (!D.list.length) {
      return page('Designs', '', null,
        h('div', { class: 'empty' },
          h('b', null, 'Nothing saved yet'),
          h('span', null, 'Build a product in the Creator and press Save. It waits here until you publish it.'),
          h('button', { class: 'btn pri', onclick: () => UI.go('create') }, icon('create'), 'Open the Creator')));
    }

    const n = D.picked.size;
    const head = h('section', { class: 'card stack s' },
      h('div', { class: 'row wrap between' },
        h('div', { class: 'stack xs' },
          h('h3', null, D.list.length + ' saved'),
          h('span', { class: 'sub' }, n ? n + ' picked for the next run' : 'Tap a design to add it to a run')),
        h('div', { class: 'row wrap', style: { gap: '10px' } },
          h('button', { class: 'btn sm ghost', onclick: () => { D.list.forEach((r) => { if (!S.T || r.tplId === S.T.rec.id) D.picked.add(r.id); }); UI.render(); } }, 'Pick all on this mockup'),
          n ? h('button', { class: 'btn sm ghost', onclick: () => { D.picked.clear(); UI.render(); } }, 'Clear') : null,
          h('button', { class: 'btn pri', disabled: !n || !!(D.run && D.run.live), onclick: publishRun }, 'Publish ' + (n || '') + (n === 1 ? ' design' : ' designs')))));

    const grid = h('div', { class: 'grid dgrid' }, D.list.map(card));
    if (!(D.run && D.run.live)) setTimeout(fixThumbs, 400);
    return page('Designs', '',
      h('button', { class: 'btn ghost', onclick: () => load() }, 'Refresh'),
      h('div', { class: 'stack' }, D.run ? runBanner() : null, head, grid));
  };
})();
