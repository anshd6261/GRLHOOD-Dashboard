// Meta (Facebook / Instagram) catalogue feed for catalogue ads: one item per product, Tough Case
// ("Double Armoured") only, shown with the iPhone 17 Pro mockup first and the iPhone Duo mockups after it.
// GET /api/ads/meta-feed.csv  — Meta fetches it on a schedule, so new products join the ads by themselves.
// custom_label_0 lists the collection groups a product belongs to (e.g. ",amore,wild,"), which the
// per-collection product sets filter on.
const { graphqlRequest } = require('./shopify');
const axios = require('axios');
let sharp = null; try { sharp = require('sharp'); } catch (_) {}

const STORE = 'https://www.grlhood.in';
const TOUGH = /double armou?red/i;
const MODEL_ORDER = ['17p-18p', 'duo-1', 'duo-2'];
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

// a Shopify CDN image as a 1080 x 1080 JPG on white, so the whole case shows in square catalogue cards
function jpgSquare(url) {
  const base = String(url || '').split('?')[0];
  if (!base) return '';
  return base.replace(/(\.[a-z0-9]+)$/i, '_1080x1080_pad_ffffff$1.jpg');
}

const csvCell = (v) => {
  const s = String(v == null ? '' : v).replace(/\r?\n+/g, ' ').trim();
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const money = (v) => (Number(v) || 0).toFixed(2) + ' INR';

// collection group -> its banner picture (custom.banner, else the collection image); the small card on ad images
let banners = {};
// a product in several groups shows the first of these on its card
const CARD_ORDER = ['amore', 'wild', 'gulzaar', 'polka', 'patterns'];

async function groupsByProduct() {
  const d = await gql('{shop{metafield(namespace:"custom",key:"grl_collection_links"){value}}}');
  let links = {};
  try { links = JSON.parse((d.shop.metafield || {}).value || '{}'); } catch (_) {}
  const map = {};
  const nb = {};
  for (const [name, handle] of Object.entries(links)) {
    const key = groupKey(name);
    let cursor = null;
    for (;;) {
      const r = await gql('query($h:String!,$c:String){collectionByHandle(handle:$h){image{url} banner:metafield(namespace:"custom",key:"banner"){reference{... on MediaImage{image{url}}}} products(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{id}}}}', { h: handle, c: cursor });
      const c = r.collectionByHandle;
      if (!c) break;
      const b = (c.banner && c.banner.reference && c.banner.reference.image && c.banner.reference.image.url) || (c.image && c.image.url);
      if (b && !nb[key]) nb[key] = b;
      for (const p of c.products.nodes) (map[p.id] = map[p.id] || new Set()).add(key);
      if (!c.products.pageInfo.hasNextPage) break;
      cursor = c.products.pageInfo.endCursor;
    }
  }
  banners = nb;
  return map;
}

function cardGroup(g) {
  for (const k of CARD_ORDER) if (g.includes(k) && banners[k]) return k;
  return '';
}

async function buildFeed(base) {
  const groups = await groupsByProduct();
  const rows = [['id', 'item_group_id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link',
    'image_link', 'additional_image_link', 'brand', 'product_type', 'custom_label_0', 'custom_label_1']];
  let cursor = null;
  for (;;) {
    const r = await gql(`query($c:String){products(first:15,after:$c,query:"status:active"){pageInfo{hasNextPage endCursor}
      nodes{id title handle description productType
        variants(first:10){nodes{id title price compareAtPrice availableForSale}}
        featuredMedia{... on MediaImage{image{url}}}
        media(first:50){nodes{alt ... on MediaImage{image{url}}}}}}}`, { c: cursor });
    for (const p of r.products.nodes) {
      const v = p.variants.nodes.find((x) => TOUGH.test(x.title));
      if (!v) continue;
      const byModel = {};
      for (const m of p.media.nodes) {
        const k = /\[grl-model:([a-z0-9-]+)\]/i.exec(m.alt || '');
        if (k && m.image && !byModel[k[1]]) byModel[k[1]] = m.image.url;
      }
      const imgs = MODEL_ORDER.map((k) => byModel[k]).filter(Boolean);
      if (!imgs.length && p.featuredMedia && p.featuredMedia.image) imgs.push(p.featuredMedia.image.url);
      if (!imgs.length) continue;
      const vid = v.id.split('/').pop();
      const pid = p.id.split('/').pop();
      const price = Number(v.price) || 0;
      const cmp = Number(v.compareAtPrice) || 0;
      const g = groups[p.id] ? [...groups[p.id]].sort() : [];
      const desc = (p.description || '').trim() || `${p.title} Tough Case by GRLHOOD®. Shockproof double-layer protection for iPhone.`;
      rows.push([
        vid, pid, `${p.title} Tough Case`, desc.slice(0, 4900),
        v.availableForSale === false ? 'out of stock' : 'in stock', 'new',
        money(cmp > price ? cmp : price), cmp > price ? money(price) : '',
        `${STORE}/products/${p.handle}?variant=${vid}`,
        cardImage(base, jpgSquare(imgs[0]), cardGroup(g)), imgs.slice(1).map(jpgSquare).join(','),
        'GRLHOOD', 'Phone Cases > Tough Case', g.length ? ',' + g.join(',') + ',' : '', 'tough',
      ]);
    }
    if (!r.products.pageInfo.hasNextPage) break;
    cursor = r.products.pageInfo.endCursor;
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

// the first ad image: the product mockup with a small collection-banner card in its top-left corner
function cardImage(base, src, g) {
  if (!g || !base || !sharp) return src;
  return `${base}/api/ads/card.jpg?g=${g}&src=${encodeURIComponent(src)}`;
}

const SIZE = 1080, CW = 216, CH = 270, PAD = 40, R = 20, EDGE = 5;
const cardCache = new Map();
async function fetchBuf(url) {
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000 });
  return Buffer.from(r.data);
}
async function renderCard(src, g) {
  const key = g + '|' + src;
  if (cardCache.has(key)) return cardCache.get(key);
  const [prod, ban] = await Promise.all([fetchBuf(src), fetchBuf(banners[g].split('?')[0] + '?width=' + CW * 2)]);
  const mask = Buffer.from(`<svg width="${CW}" height="${CH}"><rect width="${CW}" height="${CH}" rx="${R - EDGE}" ry="${R - EDGE}"/></svg>`);
  const thumb = await sharp(ban).resize(CW - EDGE * 2, CH - EDGE * 2, { fit: 'cover' })
    .composite([{ input: await sharp(mask).resize(CW - EDGE * 2, CH - EDGE * 2).png().toBuffer(), blend: 'dest-in' }]).png().toBuffer();
  const frame = Buffer.from(`<svg width="${CW + 40}" height="${CH + 40}"><defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter></defs>`
    + `<rect x="20" y="24" width="${CW}" height="${CH}" rx="${R}" ry="${R}" fill="rgba(0,0,0,.16)" filter="url(#s)"/>`
    + `<rect x="20" y="20" width="${CW}" height="${CH}" rx="${R}" ry="${R}" fill="#fff"/></svg>`);
  const out = await sharp(prod).resize(SIZE, SIZE, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' })
    .composite([{ input: await sharp(frame).png().toBuffer(), left: PAD - 20, top: PAD - 20 }, { input: thumb, left: PAD + EDGE, top: PAD + EDGE }])
    .jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  if (cardCache.size > 400) cardCache.clear();
  cardCache.set(key, out);
  return out;
}

function mountMetaFeed(app) {
  app.get('/api/ads/card.jpg', async (req, res) => {
    try {
      const src = String(req.query.src || ''), g = String(req.query.g || '');
      if (!/^https:\/\/cdn\.shopify\.com\//.test(src) || !CARD_ORDER.includes(g)) return res.status(400).send('bad request');
      if (!banners[g]) await groupsByProduct();
      if (!banners[g] || !sharp) return res.redirect(302, src);
      const buf = await renderCard(src, g);
      res.set('Content-Type', 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
      res.send(buf);
    } catch (e) {
      res.status(500).type('text/plain').send('card error: ' + String((e && e.message) || e).slice(0, 200));
    }
  });

  app.get('/api/ads/meta-feed.csv', async (req, res) => {
    try {
      if (!cache.csv || Date.now() - cache.at > CACHE_MS || req.query.fresh === '1') {
        const base = 'https://' + (req.get('x-forwarded-host') || req.get('host'));
        cache = { at: Date.now(), csv: await buildFeed(base) };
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
