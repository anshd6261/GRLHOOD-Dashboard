// Meta (Facebook / Instagram) catalogue feed for catalogue ads.
// Per product: one Tough Case item ("Double Armoured", its iPhone 17 Pro mockup in the default colour only;
// clear-collection products use their clear variant) and one Slim Snap Case item shown with the Snap photos only.
// GET /api/ads/meta-feed.csv  — Meta fetches it on a schedule, so new products join the ads by themselves.
// custom_label_0: collection groups (e.g. ",amore,wild,"); custom_label_1: tough | clear | snap;
// custom_label_2: bestseller (top 20) | popular (top 60) | other; custom_label_3: best-seller rank (0001 = best).
// Rows come out in best-seller order.
const { graphqlRequest } = require('./shopify');

const STORE = 'https://www.grlhood.in';
const TOUGH = /double armou?red/i;
const SNAP = /snap/i; // "Slim Snap Case": its own catalogue item, shown with the Snap photos only
const CLEAR = /clear/i; // clear-collection products sell only a "Silicone Clear Case" variant
const MODEL_ORDER = ['17p-18p']; // Tough Cases show only the iPhone 17 Pro mockup
// cases kept out of every catalogue ad (owner's pick)
const SKIP = new Set(['velours-noir', 'pretty-fatal', 'poison-doll', 'smile-sharp-case', 'ciao-case',
  'lva-music-case', 'cor-spinum-case', 'lovestruck-case', 'noir-case', 'rosarium-case']);
const CACHE_MS = 30 * 60 * 1000;
let cache = { at: 0, csv: '' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gql(query, vars) {
  for (let i = 0; ; i++) {
    try { return await graphqlRequest(query, vars); }
    catch (e) {
      if (i >= 4 || !/THROTTLED|429|5\d\d/i.test(String(e && e.message))) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

// group key used in the labels: "GRL® Polka Collection" -> "polka", "GULZAAR Edit" -> "gulzaar"
function groupKey(name) {
  const s = String(name).toLowerCase().replace(/grl®?|collection|edit/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  return s.split(' ')[0] || s;
}

// a Shopify CDN image as a 1080 x 1350 (4:5) JPG, the size the product photos already are;
// anything not 4:5 is padded with white, so every catalogue card is the same 4:5 shape
function jpgPortrait(url) {
  const base = String(url || '').split('?')[0];
  if (!base) return '';
  return base.replace(/(\.[a-z0-9]+)$/i, '_1080x1350_pad_ffffff$1.jpg');
}

const csvCell = (v) => {
  const s = String(v == null ? '' : v).replace(/\r?\n+/g, ' ').trim();
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const money = (v) => (Number(v) || 0).toFixed(2) + ' INR';

async function groupsByProduct() {
  const d = await gql('{shop{metafield(namespace:"custom",key:"grl_collection_links"){value}}}');
  let links = {};
  try { links = JSON.parse((d.shop.metafield || {}).value || '{}'); } catch (_) {}
  const map = {};
  for (const [name, handle] of Object.entries(links)) {
    const key = groupKey(name);
    let cursor = null;
    for (;;) {
      const r = await gql('query($h:String!,$c:String){collectionByHandle(handle:$h){products(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{id}}}}', { h: handle, c: cursor });
      const c = r.collectionByHandle;
      if (!c) break;
      for (const p of c.products.nodes) (map[p.id] = map[p.id] || new Set()).add(key);
      if (!c.products.pageInfo.hasNextPage) break;
      cursor = c.products.pageInfo.endCursor;
    }
  }
  return map;
}

// Shopify's best-selling order of the "all" collection: product id -> rank (1 = best seller)
async function bestRanks() {
  const rank = {};
  let cursor = null, n = 0;
  for (;;) {
    const r = await gql('query($c:String){collectionByHandle(handle:"all"){products(first:250,after:$c,sortKey:BEST_SELLING){pageInfo{hasNextPage endCursor} nodes{id}}}}', { c: cursor });
    const c = r.collectionByHandle;
    if (!c) break;
    for (const p of c.products.nodes) if (!rank[p.id]) rank[p.id] = ++n;
    if (!c.products.pageInfo.hasNextPage) break;
    cursor = c.products.pageInfo.endCursor;
  }
  return rank;
}

// the gallery photos of one variant: from its own photo up to the next variant's photo or the first phone-model photo
function variantPhotos(p, v) {
  const media = p.media.nodes.filter((m) => m.image);
  const key = (u) => String(u || '').split('?')[0];
  const start = v.image ? media.findIndex((m) => key(m.image.url) === key(v.image.url)) : -1;
  if (start < 0) return v.image ? [v.image.url] : [];
  const heroes = new Set(p.variants.nodes.filter((x) => x.image && x.id !== v.id).map((x) => key(x.image.url)));
  const out = [];
  for (let i = start; i < media.length && out.length < 10; i++) {
    if (i > start && (heroes.has(key(media[i].image.url)) || /\[grl-model:/i.test(media[i].alt || ''))) break;
    out.push(media[i].image.url);
  }
  return out;
}

// "glitz" -> "Glitz", "shooting starz" -> "Shooting Starz"; words with capitals (GRLUXE, @PEACE) stay as they are
function niceTitle(t) {
  return String(t).trim().split(/\s+/).map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

async function buildFeed() {
  const groups = await groupsByProduct();
  const ranks = await bestRanks();
  const out = [];
  const rows = [['id', 'item_group_id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link',
    'image_link', 'additional_image_link', 'brand', 'product_type', 'custom_label_0', 'custom_label_1', 'custom_label_2', 'custom_label_3']];
  let cursor = null;
  for (;;) {
    const r = await gql(`query($c:String){products(first:8,after:$c,query:"status:active"){pageInfo{hasNextPage endCursor}
      nodes{id title handle description productType
        variants(first:60){nodes{id title price compareAtPrice availableForSale image{url} selectedOptions{name value}}}
        featuredMedia{... on MediaImage{image{url}}}
        media(first:120){nodes{alt ... on MediaImage{image{url}}}}}}}`, { c: cursor });
    for (const p of r.products.nodes) {
      if (SKIP.has(p.handle)) continue;
      p.variants.nodes = p.variants.nodes.filter((x) => !/·\s*Duo\b/.test(x.title)); // hidden iPhone Duo twins never go to ads
      p.title = niceTitle(p.title);
      let v = p.variants.nodes.find((x) => TOUGH.test(x.title));
      const clear = !v;
      if (clear) v = p.variants.nodes.find((x) => CLEAR.test(x.title));
      if (!v) continue;
      // a case sold in several colours shows only its default colour (the colour of its first Tough variant)
      const opt = (v.selectedOptions || []).find((o) => /^colou?r$/i.test(o.name));
      const colour = opt ? opt.value.toUpperCase().replace(/\s+/g, '_') : '';
      const byModel = {};
      for (const pass of [true, false]) {
        for (const m of p.media.nodes) {
          const k = /\[grl-model:([a-z0-9-]+)\]/i.exec(m.alt || '');
          if (!k || !m.image || byModel[k[1]]) continue;
          const c = /\[grl-color:([^\]]+)\]/i.exec(m.alt || '');
          if (pass && colour && c && c[1].toUpperCase().replace(/\s+/g, '_') !== colour) continue;
          byModel[k[1]] = m.image.url;
        }
        if (!colour || Object.keys(byModel).length) break; // other colours only when the default has no model photos at all
      }
      // a case with no iPhone 17 Pro mockup (in any colour) stays out of every catalogue set, Slim Snap and Clear included
      if (!p.media.nodes.some((m) => m.image && /\[grl-model:17p-18p\]/i.test(m.alt || ''))) continue;
      const imgs = clear ? [] : MODEL_ORDER.map((k) => byModel[k]).filter(Boolean);
      // Tough Cases show only their iPhone 17 Pro mockup: a case without one stays out of the Tough catalogue
      if (clear) for (const m of p.media.nodes) if (imgs.length < 3 && m.image && !/\[grl-model:/i.test(m.alt || '') && !imgs.includes(m.image.url)) imgs.push(m.image.url);
      const rank = ranks[p.id] || 9999;
      const g = groups[p.id] ? [...groups[p.id]].sort() : [];
      const item = (v, kind, label, imgs, fallback) => {
        if (!imgs.length) return;
        const vid = v.id.split('/').pop();
        const price = Number(v.price) || 0;
        const cmp = Number(v.compareAtPrice) || 0;
        const desc = (p.description || '').trim() || fallback;
        out.push({ rank, kindOrder: label === 'snap' ? 1 : 0, row: [
          vid, p.id.split('/').pop(), `${p.title} ${kind}`, desc.slice(0, 4900),
          v.availableForSale === false ? 'out of stock' : 'in stock', 'new',
          money(cmp > price ? cmp : price), cmp > price ? money(price) : '',
          `${STORE}/products/${p.handle}?variant=${vid}`,
          jpgPortrait(imgs[0]), imgs.slice(1).map(jpgPortrait).join(','),
          'GRLHOOD', `Phone Cases > ${kind}`, g.length ? ',' + g.join(',') + ',' : '', label,
          rank <= 20 ? 'bestseller' : rank <= 60 ? 'popular' : 'other', String(rank).padStart(4, '0'),
        ] });
      };
      item(v, clear ? 'Clear Case' : 'Tough Case', clear ? 'clear' : 'tough', imgs, clear
        ? `${p.title} Clear Case by GRLHOOD®. Slim, see-through silicone for iPhone.`
        : `${p.title} Tough Case by GRLHOOD®. Shockproof double-layer protection for iPhone.`);
      const snap = p.variants.nodes.find((x) => SNAP.test(x.title));
      if (snap) item(snap, 'Slim Snap Case', 'snap', variantPhotos(p, snap), `${p.title} Slim Snap Case by GRLHOOD®. Thin, light snap-on case for iPhone.`);
    }
    if (!r.products.pageInfo.hasNextPage) break;
    cursor = r.products.pageInfo.endCursor;
  }
  // best sellers first, so catalogue sets and the feed read in best-seller order
  out.sort((a, b) => a.rank - b.rank || a.kindOrder - b.kindOrder);
  for (const o of out) rows.push(o.row);
  return rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

function mountMetaFeed(app) {
  app.get('/api/ads/meta-feed.csv', async (req, res) => {
    try {
      if (!cache.csv || Date.now() - cache.at > CACHE_MS || req.query.fresh === '1') {
        cache = { at: Date.now(), csv: await buildFeed() };
      }
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=900');
      res.send(cache.csv);
    } catch (e) {
      res.status(500).type('text/plain').send('feed error: ' + String((e && e.message) || e).slice(0, 300));
    }
  });
}

module.exports = { mountMetaFeed, buildFeed, groupKey };
