/* GRLHOOD Pipeline — Designs: products built but not published, and publishing them in a run */
(function () {
  'use strict';
  const G = window.GRL, UI = G.ui, S = UI.S;
  const { h, icon, toast, page, field } = UI;

  const D = {
    list: null,          // the saved records, newest first
    picked: new Set(),   // ids queued for a run
    run: null,           // { order, at, state: {id: {step, msg, state}}, stop }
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
  /* One design at a time. Each gets the same nine steps the Creator shows,
     and a failure stops that design only — the rest of the queue carries on. */
  async function publishRun() {
    const ids = [...D.picked];
    if (!ids.length) return;
    if (UI.creator && UI.creator.busy()) return toast('The Creator is publishing right now', 'bad');
    const order = ids.map((id) => D.list.filter((r) => r.id === id)[0]).filter(Boolean);
    const wrong = order.filter((r) => !S.T || r.tplId !== S.T.rec.id);
    if (wrong.length) {
      const names = [...new Set(wrong.map((r) => r.tplName || 'another mockup'))].join(', ');
      return toast(wrong.length + ' of them were built on ' + names + '. Load that mockup first, or pick only this mockup’s designs.', 'bad');
    }
    D.run = { order, at: 0, state: {}, stop: false, done: 0, failed: 0 };
    UI.render();
    for (let i = 0; i < order.length; i++) {
      if (D.run.stop) break;
      const rec = order[i];
      D.run.at = i;
      D.run.state[rec.id] = { state: 'run', step: 'Starting', msg: '' };
      UI.render();
      try {
        const job = await UI.creator.job(rec);
        const res = await G.publish(job.T, job.draft, job.views, job.status, (id, state, msg) => {
          const cur = D.run.state[rec.id];
          if (!cur) return;
          cur.step = (G.STEPS.filter((s) => s[0] === id)[0] || [id, id])[1] || id;
          cur.msg = msg || '';
          if (state === 'fail') cur.state = 'fail';
          UI.render();
        });
        D.run.state[rec.id] = { state: 'done', step: res.sku ? 'SKU ' + res.sku : 'Published', msg: (res.warnings && res.warnings.length ? res.warnings.length + ' warning' + (res.warnings.length > 1 ? 's' : '') : ''), admin: res.admin, sku: res.sku };
        D.run.done++;
        rec.publishedAt = Date.now(); rec.sku = res.sku || ''; rec.admin = res.admin || '';
        try { await G.designs.put(rec); } catch (e) { /* the product is live either way */ }
        D.picked.delete(rec.id);
      } catch (e) {
        D.run.state[rec.id] = { state: 'fail', step: 'Stopped', msg: e.message };
        D.run.failed++;
      }
      UI.render();
    }
    const r = D.run;
    toast(r.done + ' published' + (r.failed ? ', ' + r.failed + ' stopped' : ''), r.failed ? 'bad' : 'ok');
    G.log.add('publish', 'Run of ' + r.order.length + ': ' + r.done + ' published, ' + r.failed + ' stopped');
    await load(false);
    UI.render();
  }

  /* the Creator hands its whole batch over in one go */
  UI.designsPublish = async function (ids) {
    await load(false);
    D.picked = new Set((ids || []).filter((id) => D.list.some((r) => r.id === id)));
    if (!D.picked.size) { UI.render(); return toast('Save the designs first', 'bad'); }
    UI.go('designs');
    await publishRun();
  };

  function runCard() {
    const r = D.run;
    const rows = r.order.map((rec) => {
      const st = r.state[rec.id] || { state: 'wait', step: 'Waiting', msg: '' };
      return h('div', { class: 'ln' },
        h('span', { class: 'row', style: { gap: '10px', minWidth: '0' } },
          h('b', { class: 'dot ' + st.state }), h('span', { class: 'trunc' }, rec.title)),
        h('b', { class: st.state === 'fail' ? 'bad' : st.state === 'done' ? 'ok' : '' },
          st.step + (st.msg ? ' · ' + st.msg : '')));
    });
    const live = r.done + r.failed < r.order.length && !r.stop;
    return h('section', { class: 'card stack' },
      h('div', { class: 'secthead' },
        h('h3', null, live ? 'Publishing ' + (r.at + 1) + ' of ' + r.order.length : 'Run finished'),
        h('span', { class: 'sub' }, r.done + ' published' + (r.failed ? ' · ' + r.failed + ' stopped' : ''))),
      h('div', { class: 'kv' }, rows),
      live
        ? h('button', { class: 'btn ghost wide', onclick: () => { D.run.stop = true; toast('Stopping after this one'); UI.render(); } }, 'Stop after this one')
        : h('button', { class: 'btn wide', onclick: () => { D.run = null; UI.render(); } }, 'Close'));
  }

  // ----------------------------------------------------------- the grid
  function card(rec) {
    const on = D.picked.has(rec.id);
    const busy = !!(D.run && D.run.state[rec.id] && D.run.state[rec.id].state === 'run');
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
          h('button', { class: 'btn pri', disabled: !n || !!(D.run && D.run.done + D.run.failed < D.run.order.length && !D.run.stop), onclick: publishRun }, 'Publish ' + (n || '') + (n === 1 ? ' design' : ' designs')))));

    const grid = h('div', { class: 'grid dgrid' }, D.list.map(card));
    return page('Designs', '',
      h('button', { class: 'btn ghost', onclick: () => load() }, 'Refresh'),
      h('div', { class: 'stack' }, D.run ? runCard() : null, head, grid));
  };
})();
