/* GRLHOOD Pipeline API  —  /api/pipeline/*
   Backend of the product pipeline website (frontend/public/pipeline).
   The browser does the rendering; this file only talks to Shopify, Dropbox and NBE
   with the credentials that already live in the server's environment.

   Every request needs the header  x-pipeline-key.
   Its value is PIPELINE_KEY, or FACTORY_CLOUD_TOKEN, or "grlhood" when neither is set. */
const path = require('path');
const express = require('express');
const axios = require('axios');
const { graphqlRequest } = require('./shopify');
const dropbox = require('./dropbox');

const NS = 'grl_pipeline';
const passcode = () => (process.env.PIPELINE_KEY || process.env.FACTORY_CLOUD_TOKEN || 'grlhood').trim();
const onDefaultPasscode = () => !process.env.PIPELINE_KEY && !process.env.FACTORY_CLOUD_TOKEN;
const aiReady = () => !!process.env.ANTHROPIC_API_KEY;
const Anthropic = require('@anthropic-ai/sdk');
let _claude = null;
const claude = () => (_claude = _claude || new Anthropic());
/* what Claude hands back when it names a design */
const NAME_SCHEMA = {
    type: 'object',
    properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        seoTitle: { type: 'string' },
        seoDescription: { type: 'string' },
        styles: { type: 'array', items: { type: 'string' } },
        colors: { type: 'array', items: { type: 'string' } }
    },
    required: ['name', 'description', 'seoTitle', 'seoDescription', 'styles', 'colors'],
    additionalProperties: false
};
const dropboxReady = () => !!(process.env.DROPBOX_REFRESH_TOKEN && process.env.DROPBOX_APP_KEY && process.env.DROPBOX_APP_SECRET);
const gid = (id) => String(id).split('/').pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Shopify asks callers to slow down when several publishes run side by side:
   wait and send the same request again instead of failing the step. */
async function gql(query, variables) {
    for (let n = 0; ; n++) {
        try { return await graphqlRequest(query, variables || {}); }
        catch (e) {
            const st = e.response && e.response.status;
            const busy = st === 429 || st === 502 || st === 503 || /THROTTLED|Throttled|ECONNRESET|ETIMEDOUT|socket hang up/.test(String(e.message || ''));
            if (!busy || n >= 6) throw e;
            await sleep(1200 + n * 900);
        }
    }
}
/* a publish names itself, so a create that is sent twice (the answer got lost
   on the way back) returns the product it already made instead of a second one */
const JOBS = new Map();
const jobTag = (k) => { k = String(k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60); return k ? 'grl-job-' + k : ''; };
function fail(errors, what) {
    if (errors && errors.length) {
        throw new Error(what + ': ' + errors.map((e) => (e.field ? e.field.join('.') + ' ' : '') + e.message).join('; '));
    }
}

let shopCache = null;
async function shop() {
    if (shopCache) return shopCache;
    const d = await gql(`{ shop { id name myshopifyDomain primaryDomain { url } } }`);
    shopCache = d.shop;
    return shopCache;
}

// ------------------------------------------------------------ shop metafields
const SHOP_FIELDS = {
    config: [NS, 'config', 'json'],
    registry: [NS, 'registry', 'json'],
    models: ['custom', 'grl_models', 'json'],
    styles: ['custom', 'grl_design_styles', 'list.single_line_text_field'],
    groups: ['custom', 'grl_collection_groups', 'list.single_line_text_field'],
    colors: ['custom', 'grl_case_colors', 'list.single_line_text_field'],
    /* group name -> the collection handle that holds its page, so the theme
       never has to guess; and colour name -> the swatch the filters draw */
    links: ['custom', 'grl_collection_links', 'json'],
    swatches: ['custom', 'grl_color_swatches', 'json']
};
async function readShopFields() {
    const parts = Object.keys(SHOP_FIELDS).map((k) =>
        `${k}: metafield(namespace:"${SHOP_FIELDS[k][0]}", key:"${SHOP_FIELDS[k][1]}"){ value updatedAt }`);
    const d = await gql(`{ shop { ${parts.join(' ')} } }`);
    const out = {};
    for (const k of Object.keys(SHOP_FIELDS)) {
        const f = d.shop[k];
        let v = null;
        if (f && f.value) { try { v = JSON.parse(f.value); } catch (e) { v = null; } }
        out[k] = v;
    }
    return out;
}
async function writeShopField(name, value) {
    const def = SHOP_FIELDS[name];
    if (!def) throw new Error('unknown field ' + name);
    const s = await shop();
    const d = await gql(`mutation($mf:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$mf){ metafields{ key updatedAt } userErrors{ field message } } }`,
        { mf: [{ ownerId: s.id, namespace: def[0], key: def[1], type: def[2], value: JSON.stringify(value) }] });
    fail(d.metafieldsSet.userErrors, 'save ' + name);
    return true;
}

// ------------------------------------------------------- storefront catalogue
/* the model lists that are built into the live theme (collection model bar) */
function extractLiteral(src, name) {
    const at = src.indexOf('var ' + name + ' =');
    if (at < 0) return null;
    let i = src.indexOf('=', at) + 1;
    while (src[i] === ' ') i++;
    const open = src[i], close = open === '[' ? ']' : '}';
    if (open !== '[' && open !== '{') return null;
    let depth = 0, inStr = false, q = '';
    for (let j = i; j < src.length; j++) {
        const c = src[j];
        if (inStr) { if (c === '\\') j++; else if (c === q) inStr = false; continue; }
        if (c === '"' || c === "'") { inStr = true; q = c; continue; }
        if (c === open) depth++;
        else if (c === close) { depth--; if (depth === 0) { try { return JSON.parse(src.slice(i, j + 1)); } catch (e) { return null; } } }
    }
    return null;
}
/* theme JSON files start with a comment block */
function parseThemeJson(src) {
    try { return JSON.parse(String(src || '').replace(/^\s*\/\*[\s\S]*?\*\//, '')); } catch (e) { return null; }
}
function schemaDefaults(liquid) {
    const m = String(liquid || '').match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/);
    const out = {};
    if (!m) return out;
    try { (JSON.parse(m[1]).settings || []).forEach((x) => { if (x.id && x.default !== undefined) out[x.id] = x.default; }); } catch (e) { /* ignore */ }
    return out;
}
function findBlock(node, type) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === type && node.settings) return node;
    for (const k of Object.keys(node)) { const hit = findBlock(node[k], type); if (hit) return hit; }
    return null;
}
/* Everything the storefront's model selector is built from:
   the lists inside the live theme, the theme settings layered on top, and whether
   the theme reads the pipeline's own changes (shop metafield custom.grl_models). */
async function themeCatalog() {
    const t = await gql(`{ themes(first:1, roles:[MAIN]){ nodes{ id name } } }`);
    const theme = t.themes.nodes[0];
    if (!theme) throw new Error('no live theme');
    const names = ['snippets/grl-model-bar.liquid', 'sections/grl-quick-add.liquid', 'config/settings_data.json', 'templates/product.json', 'snippets/grlhood-model-selector.liquid'];
    const f = await gql(`query($id:ID!,$n:[String!]!){ theme(id:$id){ files(filenames:$n, first:10){ nodes{ filename body{ ... on OnlineStoreThemeFileBodyText{ content } } } } } }`, { id: theme.id, n: names });
    const file = {};
    f.theme.files.nodes.forEach((n) => { file[n.filename] = n.body ? n.body.content || '' : ''; });
    const src = file[names[0]] || '';
    const qaLiquid = file[names[1]] || '';
    const sd = parseThemeJson(file[names[2]]) || {};
    const cur = sd.current && typeof sd.current === 'object' ? sd.current : ((sd.presets || {})[sd.current] || {});
    const qaSet = Object.assign(schemaDefaults(qaLiquid), ((cur.sections || {})['grl-quick-add'] || {}).settings || {});
    const pdp = (findBlock(parseThemeJson(file[names[3]]), 'model-selector') || {}).settings || {};
    const str = (v) => String(v || '');
    return {
        theme: theme.name,
        apple: extractLiteral(src, 'aList') || [],
        samsungTough: extractLiteral(src, 'sD') || [],
        samsungSnap: extractLiteral(src, 'sS') || [],
        clear: extractLiteral(src, 'clearData') || {},
        builtInAdds: extractLiteral(src, 'defaultAdds') || {},
        builtInNew: Object.keys(extractLiteral(src, 'newTagModels') || {}),
        settings: {
            collection: { armoured: str(qaSet.qa_add_armoured), slim: str(qaSet.qa_add_slim), glass: str(qaSet.qa_add_glass), silicone: str(qaSet.qa_add_silicone), remove: str(qaSet.qa_remove_models), new: str(qaSet.qa_new_models), low: '' },
            product: { armoured: str(pdp.add_armoured), slim: str(pdp.add_slim), glass: str(pdp.add_glass), silicone: str(pdp.add_silicone), remove: str(pdp.remove_models), new: str(pdp.new_models), low: str(pdp.low_stock_models) }
        },
        hooked: {
            collection: qaLiquid.indexOf('grl_models') > -1 && src.indexOf('data-p-untag') > -1,
            product: (file[names[4]] || '').indexOf('grl_models') > -1
        }
    };
}

// ------------------------------------------------------------------ products
const VARIANTS = [
    { title: 'MagSafe Armoured', match: (c) => c.includes('magsafe') },
    { title: 'Glass Case', match: (c) => c.includes('glass') },
    { title: 'Slim Snap Case', match: (c) => c.includes('slim') || c.includes('snap') },
    { title: 'Double Armoured', match: (c) => (c.includes('armour') || c.includes('armor')) && !c.includes('magsafe') }
];
const SEO_MAP = [['Double Armoured', 'Tough Case'], ['Slim Snap', 'Snap Case'], ['Glass', 'Gloss Case'], ['MagSafe', 'Tough MagSafe'], ['Silicone', 'Silicone Clear']];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/* SKUs never clash: a design's SKU is reserved from one counter in a shop
   metafield (grl_pipeline.sku_counter), written with compareDigest plus a unique
   stamp, so two publishes (other tabs, other people, retries) can never take the
   same number.  The counter never goes below the highest SKU already on a
   product, and a number some product already carries is skipped.            */
async function highestSku() {
    let cur = null, mx = 0, pages = 0;
    for (;;) {
        const d = await gql(`query($c:String){ productVariants(first:250, after:$c){ pageInfo{ hasNextPage endCursor } nodes{ sku } } }`, { c: cur });
        const pv = d.productVariants;
        pv.nodes.forEach((n) => { if (n.sku && /^\d+$/.test(n.sku)) mx = Math.max(mx, parseInt(n.sku, 10)); });
        pages++;
        if (!pv.pageInfo.hasNextPage || pages > 40) break;
        cur = pv.pageInfo.endCursor;
    }
    return mx;
}
/* Every SKU on every product, read page by page (Shopify's search can miss a SKU
   that changed recently, which is how C2011 once got Prowl's 9848). */
async function allSkus() {
    const map = new Map(); let cur = null;
    for (let pages = 0; pages < 60; pages++) {
        const d = await gql(`query($c:String){ productVariants(first:250, after:$c){ pageInfo{ hasNextPage endCursor } nodes{ sku product{ id } } } }`, { c: cur });
        d.productVariants.nodes.forEach((n) => { if (n.sku) { const k = n.sku.trim(); if (!map.has(k)) map.set(k, new Set()); map.get(k).add(n.product.id); } });
        if (!d.productVariants.pageInfo.hasNextPage) break;
        cur = d.productVariants.pageInfo.endCursor;
    }
    return map;
}
/* Design names on the NBE portal (a design there is printed under that number). */
async function nbeNames() {
    const base = (process.env.NBE_API_BASE || '').trim().replace(/\/+$/, '').replace(/\/api\/external$/, '');
    const key = (process.env.NBE_API_KEY || '').trim();
    if (!base || !key) return null;
    try {
        const names = new Set(); let url = base + '/api/external/vendor-images/';
        for (let i = 0; url && i < 20; i++) {
            const r = await axios.get(url, { headers: { 'X-Customer-Api-Key': key }, timeout: 20000 });
            (r.data.results || []).forEach((x) => names.add(String(x.name).trim()));
            url = r.data.next;
        }
        return names;
    } catch (e) { return null; }   /* NBE down: the store check still runs */
}
async function skuTaken(sku, productId) {
    sku = String(sku);
    const d = await gql(`query($q:String){ productVariants(first:5, query:$q){ nodes{ sku product{ id } } } }`, { q: 'sku:' + sku });
    if (d.productVariants.nodes.some((n) => n.sku === sku && (!productId || n.product.id !== productId))) return true;
    const owners = (await allSkus()).get(sku);
    if (owners && [...owners].some((id) => id !== productId)) return true;
    if (owners && productId && owners.has(productId)) return false;   /* this product's own SKU, already on NBE from its first publish */
    const nbe = await nbeNames();
    return !!(nbe && nbe.has(sku));
}
async function nextSku(productId) {
    let last;
    for (let i = 0; i < 8; i++) {
        try {
            const d = await gql(`{ shop { id metafield(namespace:"grl_pipeline", key:"sku_counter"){ value compareDigest } } }`);
            const mf = d.shop.metafield;
            let n = 0;
            try { n = parseInt(JSON.parse(mf.value).n, 10) || 0; } catch (e) { /* first use */ }
            n = Math.max(n, await highestSku()) + 1;
            while (await skuTaken(n, productId)) n++;
            const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            const w = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ code message } } }`,
                { m: [{ ownerId: d.shop.id, namespace: 'grl_pipeline', key: 'sku_counter', type: 'json',
                        value: JSON.stringify({ n, s: stamp }), compareDigest: mf ? mf.compareDigest : null }] });
            const errs = w.metafieldsSet.userErrors || [];
            if (!errs.length) return String(n);
            last = new Error(errs.map((e) => e.code + ' ' + e.message).join('; '));
        } catch (e) { last = e; }
        await sleep(150 + Math.random() * 450);   /* another publish took that number: take the next */
    }
    throw new Error('Could not reserve a SKU: ' + (last && last.message));
}
async function waitForMedia(productId, ids, maxMs) {
    const started = Date.now();
    for (;;) {
        const d = await gql(`query($id:ID!){ product(id:$id){ media(first:100){ nodes{ id status } } } }`, { id: productId });
        const nodes = d.product ? d.product.media.nodes : [];
        const mine = nodes.filter((n) => ids.indexOf(n.id) > -1);
        const failed = mine.filter((n) => n.status === 'FAILED');
        if (failed.length) return { ready: false, failed: failed.map((n) => n.id) };
        if (mine.length && mine.every((n) => n.status === 'READY')) return { ready: true };
        if (Date.now() - started > maxMs) return { ready: false, timeout: true };
        await sleep(1500);
    }
}

// --------------------------------------------------------------------- router
function mountPipeline(app) {
    /* the site itself (also served from frontend/dist after a build) */
    app.use('/pipeline', express.static(path.join(__dirname, '../frontend/public/pipeline')));

    const r = express.Router();
    r.use((req, res, next) => {
        if ((req.get('x-pipeline-key') || '') !== passcode()) return res.status(401).json({ ok: false, error: 'Wrong passcode' });
        next();
    });
    const h = (fn) => async (req, res) => {
        try { res.json(Object.assign({ ok: true }, await fn(req, res))); }
        catch (e) {
            console.error('[PIPELINE]', req.method, req.path, e.message);
            res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 600) });
        }
    };

    r.get('/status', h(async () => {
        const s = await shop();
        return {
            shop: s.name, domain: s.myshopifyDomain, storefront: s.primaryDomain ? s.primaryDomain.url : '',
            dropbox: dropboxReady() && !onDefaultPasscode(),
            dropboxLocked: dropboxReady() && onDefaultPasscode(),
            nbe: !!(process.env.NBE_API_BASE && process.env.NBE_API_KEY),
            ai: aiReady(),
            defaultPasscode: onDefaultPasscode()
        };
    }));

    /* the Case Designer's library (fonts, stickers, backgrounds, letter sets) is a file in the
       live theme; its CDN address changes with the theme, so it is read off the Designer page */
    let libCache = null;
    r.get('/designer/lib', h(async () => {
        if (libCache && Date.now() - libCache.at < 30 * 60 * 1000) return { url: libCache.url };
        const s = await shop();
        const base = (s.primaryDomain && s.primaryDomain.url) || ('https://' + s.myshopifyDomain);
        const page = await axios.get(base + '/products/custom-grl-case', { timeout: 20000, responseType: 'text', headers: { 'User-Agent': 'Mozilla/5.0 (GRLHOOD Pipeline)' } });
        const m = String(page.data).match(/(?:https?:)?\/\/[^"'\s]+\/assets\/grl-creator-lib\.json[^"'\s\\]*/);
        if (!m) throw new Error('The Case Designer library was not found on the storefront');
        const url = (m[0].indexOf('//') === 0 ? 'https:' : '') + m[0].replace(/&amp;/g, '&');
        libCache = { url, at: Date.now() };
        return { url };
    }));

    /* Claude looks at the rendered case and names it. One word, in the register
       GRLHOOD and BURGA use: a noun you would put on a perfume, not a caption. */
    r.post('/name', h(async (req) => {
        if (!aiReady()) throw new Error('Set ANTHROPIC_API_KEY on the server to let Claude name designs');
        const b = req.body || {};
        const media = String(b.media || 'image/webp');
        const data = String(b.image || '').replace(/^data:[^,]+,/, '');
        if (!data) throw new Error('Send the rendered image');
        const taken = (Array.isArray(b.taken) ? b.taken : []).slice(0, 120).join(', ');
        const prompt = [
            'You name phone cases for GRLHOOD, an Indian brand in the same register as BURGA.',
            'Look at the case in the image and fill in these fields:',
            '',
            'name: ONE word, uppercase, 3-12 letters. It is the product name.',
            '  The register is perfume and fashion, never a literal description of the print.',
            '  Good: BELLADONNA, SWAG, MIRAGE, SERENITY, COQUETTE, AMORE, NIRVANA, EMBER, OASIS, PEARL, RIVIERA, JADE, VELOURS.',
            '  Bad: FLOWERS, BLUE CASE, PINK FLORAL, DESIGN 3, ABSTRACT.',
            '  A French or Italian word is welcome when it suits the artwork.',
            taken ? '  These names are taken, pick a different one: ' + taken : '',
            '',
            'description: 2-3 sentences of body copy for the product page, second person,',
            '  about how the case looks and feels. No bullet points, no HTML, no hype words like "stunning".',
            'seoTitle: under 60 characters, in the shape "NAME Phone Case" plus a few words of what it is.',
            'seoDescription: 140-155 characters, a sentence someone would click in Google.',
            'styles: 1-3 short lowercase words for the look (e.g. floral, abstract, y2k, minimal, gothic).',
            'colors: 1-3 plain colour words that dominate the artwork.'
        ].filter(Boolean).join('\n');
        let out;
        try {
            out = await claude().beta.messages.create({
                model: 'claude-opus-5-5',
                max_tokens: 16000,
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                output_config: { effort: 'low', format: { type: 'json_schema', schema: NAME_SCHEMA } },
                messages: [{ role: 'user', content: [
                    { type: 'image', source: { type: 'base64', media_type: media, data } },
                    { type: 'text', text: prompt }
                ] }]
            }, { timeout: 90000 });
        } catch (e) {
            if (e instanceof Anthropic.AuthenticationError) throw new Error('The Anthropic API key on the server was refused');
            if (e instanceof Anthropic.RateLimitError) throw new Error('Claude is busy right now. Try again in a minute');
            if (e instanceof Anthropic.APIError) throw new Error('Claude could not name this design (' + (e.status || 'error') + ')');
            throw e;
        }
        if (out.stop_reason === 'refusal') throw new Error('Claude declined to name this design. Name it by hand');
        if (out.stop_reason === 'max_tokens') throw new Error('Claude ran out of room. Try again');
        const text = (out.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
        let j;
        try { j = JSON.parse(text); }
        catch (e) { throw new Error('Claude did not answer in JSON'); }
        const word = String(j.name || '').toUpperCase().replace(/[^A-Z\u00C0-\u024F ]/g, '').trim().split(/\s+/)[0] || '';
        return {
            name: word,
            description: String(j.description || '').trim(),
            seoTitle: String(j.seoTitle || '').trim().slice(0, 60),
            seoDescription: String(j.seoDescription || '').trim().slice(0, 160),
            styles: (Array.isArray(j.styles) ? j.styles : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3),
            colors: (Array.isArray(j.colors) ? j.colors : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3)
        };
    }));

    r.get('/state', h(async () => readShopFields()));
    r.put('/state/:name', h(async (req) => {
        const name = req.params.name;
        if (!SHOP_FIELDS[name]) throw new Error('unknown field ' + name);
        await writeShopField(name, req.body.value);
        return {};
    }));

    r.get('/models/catalog', h(async () => ({ catalog: await themeCatalog() })));

    /* ---- fetch an image the user pasted as a link.
       The browser cannot read most other sites' images itself (CORS), so the
       server fetches it. Only public http(s) image URLs; nothing on this
       machine or on a private network, so a pasted link cannot be used to
       reach anything behind the server. */
    const PRIVATE_IP = /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
    r.post('/image', h(async (req) => {
        let u;
        try { u = new URL(String(req.body.url || '').trim()); }
        catch (e) { throw new Error('That is not a link'); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http and https links');
        const host = u.hostname.toLowerCase();
        if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') ||
            host === '::1' || host === '[::1]' || PRIVATE_IP.test(host)) throw new Error('That link is not public');

        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 25000);
        let resp;
        try { resp = await fetch(u.href, { redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': 'grlhood-pipeline', accept: 'image/*,*/*' } }); }
        catch (e) { clearTimeout(timer); throw new Error('Could not reach that link'); }
        clearTimeout(timer);
        if (!resp.ok) throw new Error('That link answered ' + resp.status);

        const type = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (type && !/^image\//.test(type)) throw new Error('That link is not an image');
        const len = Number(resp.headers.get('content-length') || 0);
        const MAX = 20 * 1024 * 1024;
        if (len > MAX) throw new Error('That image is over 20 MB');
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > MAX) throw new Error('That image is over 20 MB');
        if (!buf.length) throw new Error('That link returned nothing');

        let name = decodeURIComponent((u.pathname.split('/').pop() || '').split('?')[0]) || 'pasted';
        if (!/\.(png|jpe?g|webp|avif|gif)$/i.test(name)) {
            const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' }[type] || 'png';
            name = name.replace(/\.[^.]*$/, '') + '.' + ext;
        }
        return { name, type: type || 'image/png', data: buf.toString('base64') };
    }));

    // ---- a collection page for a group added in the pipeline
    const slug = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    async function groupLinks() { return (await readShopFields()).links || {}; }
    /* every active product whose collection_group metafield names this group */
    async function productsInGroup(group) {
        const want = String(group).trim().toLowerCase();
        const out = [];
        let c = null;
        for (let guard = 0; guard < 40; guard++) {
            const d = await gql(`query($c:String){ products(first:250, after:$c, query:"status:active"){
                pageInfo{ hasNextPage endCursor }
                nodes{ id groups: metafield(namespace:"custom", key:"collection_group"){ value } } } }`, { c });
            for (const p of d.products.nodes) {
                let g = [];
                try { g = JSON.parse((p.groups && p.groups.value) || '[]'); } catch (e) { g = []; }
                if (g.some((x) => String(x).trim().toLowerCase() === want)) out.push(p.id);
            }
            if (!d.products.pageInfo.hasNextPage) break;
            c = d.products.pageInfo.endCursor;
        }
        return out;
    }
    async function addToCollection(collectionId, productIds) {
        for (let i = 0; i < productIds.length; i += 100) {
            const d = await gql(`mutation($id:ID!,$ids:[ID!]!){ collectionAddProducts(id:$id, productIds:$ids){ userErrors{ field message } } }`,
                { id: collectionId, ids: productIds.slice(i, i + 100) });
            fail(d.collectionAddProducts.userErrors, 'add to collection');
        }
    }
    r.post('/collection', h(async (req) => {
        const group = String(req.body.group || '').trim();
        if (!group) throw new Error('no group given');
        const links = await groupLinks();
        const wanted = links[group] || slug(group);
        /* reuse the page if one is already there, under the recorded handle or the plain one */
        let d = await gql(`query($h:String!){ collectionByHandle(handle:$h){ id handle title templateSuffix } }`, { h: wanted });
        let col = d.collectionByHandle;
        let made = false;
        if (!col) {
            const seoTitle = (group + ' Phone Cases | iPhone & Android | GRLHOOD').slice(0, 68);
            const seoDesc = ('Shop the ' + group + ' collection at GRLHOOD. Tough, snap, glass and clear phone cases for iPhone and Android, printed in India. Pick your exact model.').slice(0, 230);
            const c = await gql(`mutation($input:CollectionInput!){ collectionCreate(input:$input){
                collection{ id handle title } userErrors{ field message } } }`, {
                input: {
                    title: group, handle: slug(group), templateSuffix: 'aesthetic', sortOrder: 'BEST_SELLING',
                    descriptionHtml: '<p>The ' + group + ' collection from GRLHOOD.</p>',
                    seo: { title: seoTitle, description: seoDesc }
                }
            });
            fail(c.collectionCreate.userErrors, 'create collection');
            col = c.collectionCreate.collection;
            made = true;
        } else if (col.templateSuffix !== 'aesthetic') {
            const u = await gql(`mutation($input:CollectionInput!){ collectionUpdate(input:$input){ userErrors{ field message } } }`,
                { input: { id: col.id, templateSuffix: 'aesthetic' } });
            fail(u.collectionUpdate.userErrors, 'set collection template');
        }
        /* a collection made through the API reaches no sales channel on its own,
           so its page would 404; put it on every channel the shop sells through */
        try {
            const pubs = await gql(`{ publications(first:25){ nodes{ id name } } }`);
            const inputs = pubs.publications.nodes.map((x) => ({ publicationId: x.id }));
            if (inputs.length) {
                const pr = await gql(`mutation($id:ID!,$in:[PublicationInput!]!){ publishablePublish(id:$id, input:$in){ userErrors{ field message } } }`,
                    { id: col.id, in: inputs });
                fail(pr.publishablePublish.userErrors, 'publish collection');
            }
        } catch (e) { /* reported below through `channels` */ }
        let channels = 0;
        try {
            const chk = await gql(`query($id:ID!){ collection(id:$id){ resourcePublicationsV2(first:25){ nodes{ isPublished } } } }`, { id: col.id });
            channels = chk.collection.resourcePublicationsV2.nodes.filter((x) => x.isPublished).length;
        } catch (e) { channels = 0; }
        const ids = await productsInGroup(group);
        if (ids.length) await addToCollection(col.id, ids);
        links[group] = col.handle;
        await writeShopField('links', links);
        const sh = await shop();
        const base = (sh.primaryDomain && sh.primaryDomain.url) || ('https://' + sh.myshopifyDomain);
        return { handle: col.handle, made, channels, products: ids.length, url: base.replace(/\/$/, '') + '/collections/' + col.handle };
    }));


    // ---- files (Shopify Files is the pipeline's storage)
    r.post('/staged', h(async (req) => {
        const input = (req.body.files || []).map((f) => ({
            resource: f.resource || 'FILE', filename: f.filename, mimeType: f.mimeType,
            httpMethod: 'POST', fileSize: String(f.fileSize)
        }));
        const d = await gql(`mutation($input:[StagedUploadInput!]!){ stagedUploadsCreate(input:$input){
            stagedTargets{ url resourceUrl parameters{ name value } } userErrors{ field message } } }`, { input });
        fail(d.stagedUploadsCreate.userErrors, 'staged upload');
        return { targets: d.stagedUploadsCreate.stagedTargets };
    }));
    r.post('/files', h(async (req) => {
        const files = (req.body.files || []).map((f) => ({
            originalSource: f.resourceUrl, contentType: f.contentType || 'FILE', filename: f.filename, alt: f.alt || ''
        }));
        const d = await gql(`mutation($files:[FileCreateInput!]!){ fileCreate(files:$files){ files{ id fileStatus } userErrors{ field message } } }`, { files });
        fail(d.fileCreate.userErrors, 'file create');
        const ids = d.fileCreate.files.map((f) => f.id);
        /* wait:false hands the ids straight back; the page then asks /files/status,
           so no request sits open while Shopify processes a big print file */
        if (req.body.wait === false) return { ids };
        const started = Date.now();
        let nodes = [];
        for (;;) {
            const q = await gql(`query($ids:[ID!]!){ nodes(ids:$ids){ id ... on GenericFile{ url fileStatus } ... on MediaImage{ fileStatus image{ url } } } }`, { ids });
            nodes = q.nodes.map((n) => ({ id: n.id, status: n.fileStatus, url: n.url || (n.image ? n.image.url : '') }));
            if (nodes.every((n) => n.status === 'READY' && n.url) || nodes.some((n) => n.status === 'FAILED')) break;
            if (Date.now() - started > 45000) break;
            await sleep(1200);
        }
        return { files: nodes };
    }));
    r.get('/files/status', h(async (req) => {
        const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 50);
        if (!ids.length) return { files: [] };
        const q = await gql(`query($ids:[ID!]!){ nodes(ids:$ids){ id ... on GenericFile{ url fileStatus } ... on MediaImage{ fileStatus image{ url } } } }`, { ids });
        return { files: q.nodes.map((n, i) => n ? { id: n.id, status: n.fileStatus, url: n.url || (n.image ? n.image.url : '') } : { id: ids[i], status: 'MISSING', url: '' }) };
    }));
    r.post('/files/delete', h(async (req) => {
        const ids = (req.body.ids || []).filter(Boolean);
        if (!ids.length) return { deleted: [] };
        const d = await gql(`mutation($ids:[ID!]!){ fileDelete(fileIds:$ids){ deletedFileIds userErrors{ field message } } }`, { ids });
        fail(d.fileDelete.userErrors, 'file delete');
        return { deleted: d.fileDelete.deletedFileIds };
    }));

    // ---- products
    r.get('/products', h(async (req) => {
        const d = await gql(`query($c:String,$q:String){ products(first:20, after:$c, query:$q, sortKey:CREATED_AT, reverse:true){
            pageInfo{ hasNextPage endCursor }
            nodes{ id title handle status createdAt
              featuredMedia{ preview{ image{ url(transform:{maxWidth:240}) } } }
              variants(first:1){ nodes{ sku } }
              media(first:40){ pageInfo{ hasNextPage endCursor } nodes{ alt } }
              design: metafield(namespace:"custom", key:"grl_design"){ value }
              groups: metafield(namespace:"custom", key:"collection_group"){ value } } } }`,
            { c: req.query.cursor || null, q: req.query.q || null });
        /* multi-colour products carry more than one page of images, and their model
           images sit at the end: read the rest so none are reported as missing */
        for (const p of d.products.nodes) {
            let c = p.media.pageInfo.hasNextPage ? p.media.pageInfo.endCursor : null, guard = 0;
            while (c && guard++ < 10) {
                const more = await gql(`query($id:ID!,$c:String){ product(id:$id){ media(first:250, after:$c){ pageInfo{ hasNextPage endCursor } nodes{ alt } } } }`, { id: p.id, c });
                const m = more.product && more.product.media;
                if (!m) break;
                p.media.nodes.push(...m.nodes);
                c = m.pageInfo.hasNextPage ? m.pageInfo.endCursor : null;
            }
        }
        const s = await shop();
        return {
            next: d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null,
            products: d.products.nodes.map((p) => {
                const alts = p.media.nodes.map((m) => m.alt || '');
                const models = {};
                alts.forEach((a) => { const m = a.match(/\[grl-model:([^\]]+)\]/i), t = a.match(/\[grl-type:([^\]]+)\]/i); if (m) { const k = (t ? t[1].toLowerCase() + ':' : '') + m[1].toLowerCase(); models[k] = (models[k] || 0) + 1; } });
                let design = null, groups = [];
                try { design = p.design ? JSON.parse(p.design.value) : null; } catch (e) { design = null; }
                try { groups = p.groups ? JSON.parse(p.groups.value) : []; } catch (e) { groups = []; }
                return {
                    id: p.id, title: p.title, handle: p.handle, status: p.status, createdAt: p.createdAt,
                    image: p.featuredMedia && p.featuredMedia.preview && p.featuredMedia.preview.image ? p.featuredMedia.preview.image.url : '',
                    sku: p.variants.nodes[0] ? p.variants.nodes[0].sku : '', media: alts.length, models, design, groups,
                    admin: 'https://' + s.myshopifyDomain + '/admin/products/' + gid(p.id)
                };
            })
        };
    }));

    r.post('/product/create', h(async (req) => {
        const title = String(req.body.title || '').trim();
        const handle = String(req.body.templateHandle || 'template-case').trim();
        if (!title) throw new Error('enter a product name');
        const tag = jobTag(req.body.job);
        if (tag) {
            if (JOBS.has(tag)) return JOBS.get(tag);
            const f = await gql(`query($q:String!){ products(first:1, query:$q){ nodes{ id handle tags variants(first:100){ nodes{ id title } } } } }`, { q: 'tag:' + tag });
            const old = f.products.nodes.filter((n) => (n.tags || []).indexOf(tag) > -1)[0];
            if (old) {
                const s0 = await shop();
                const out0 = { productId: old.id, handle: old.handle, variants: old.variants.nodes, admin: 'https://' + s0.myshopifyDomain + '/admin/products/' + gid(old.id), reused: true };
                JOBS.set(tag, out0); return out0;
            }
        }
        const t = await gql(`query($q:String!){ products(first:1, query:$q){ nodes{ id handle title } } }`, { q: 'handle:' + handle });
        const tpl = t.products.nodes.filter((n) => n.handle === handle)[0];
        if (!tpl) throw new Error('template product not found: ' + handle);
        const d = await gql(`mutation($id:ID!,$t:String!){ productDuplicate(productId:$id, newTitle:$t, includeImages:false, newStatus:DRAFT){
            newProduct{ id handle variants(first:100){ nodes{ id title } } } userErrors{ field message } } }`, { id: tpl.id, t: title });
        fail(d.productDuplicate.userErrors, 'duplicate template');
        const p = d.productDuplicate.newProduct;
        const s = await shop();
        const out = { productId: p.id, handle: p.handle, variants: p.variants.nodes, admin: 'https://' + s.myshopifyDomain + '/admin/products/' + gid(p.id) };
        if (tag) {
            JOBS.set(tag, out);
            if (JOBS.size > 400) JOBS.delete(JOBS.keys().next().value);
            /* the tag is what a second server instance finds; the details step replaces all tags later */
            try { await gql(`mutation($id:ID!,$t:[String!]!){ tagsAdd(id:$id, tags:$t){ userErrors{ message } } }`, { id: p.id, t: [tag] }); } catch (e) { }
        }
        return out;
    }));

    r.post('/product/media', h(async (req) => {
        const media = (req.body.media || []).map((m) => ({ originalSource: m.resourceUrl, mediaContentType: 'IMAGE', alt: m.alt || '' }));
        /* sent twice? the images are already on the product: answer with those */
        if (media.length) {
            const have = await gql(`query($id:ID!){ product(id:$id){ media(first:250){ nodes{ id alt } } } }`, { id: req.body.productId });
            const nodes = have.product ? have.product.media.nodes : [];
            const tail = nodes.slice(-media.length);
            if (tail.length === media.length && tail.every((n, i) => (n.alt || '') === media[i].alt)) return { mediaIds: tail.map((n) => n.id), reused: true };
        }
        const d = await gql(`mutation($pid:ID!,$m:[CreateMediaInput!]!){ productCreateMedia(productId:$pid, media:$m){ media{ id } mediaUserErrors{ field message } } }`,
            { pid: req.body.productId, m: media });
        fail(d.productCreateMedia.mediaUserErrors, 'attach images');
        return { mediaIds: d.productCreateMedia.media.map((m) => m.id) };
    }));

    /* one quick look at whether the product's new images are processed; the page asks again until they are */
    r.get('/product/media/status', h(async (req) => {
        const pid = String(req.query.id || ''), ids = String(req.query.ids || '').split(',').filter(Boolean);
        if (!pid) throw new Error('product id missing');
        const d = await gql(`query($id:ID!){ product(id:$id){ media(first:250){ nodes{ id status } } } }`, { id: pid });
        const nodes = d.product ? d.product.media.nodes : [];
        const mine = ids.length ? nodes.filter((n) => ids.indexOf(n.id) > -1) : nodes;
        return { ready: mine.length > 0 && mine.every((n) => n.status === 'READY'), failed: mine.filter((n) => n.status === 'FAILED').map((n) => n.id), total: mine.length, done: mine.filter((n) => n.status === 'READY').length };
    }));
    /* every image of one product, in gallery order, with its model / colour tags */
    r.get('/product/media', h(async (req) => {
        const id = String(req.query.id || '');
        if (!id) throw new Error('product id missing');
        const out = []; let cursor = null, guard = 0, title = '', variants = [];
        do {
            const d = await gql(`query($id:ID!,$c:String){ product(id:$id){ title
                variants(first:100){ nodes{ sku title } }
                media(first:100, after:$c){ pageInfo{ hasNextPage endCursor }
                  nodes{ id alt mediaContentType ... on MediaImage{ image{ url width height } } } } } }`, { id, c: cursor });
            if (!d.product) throw new Error('product not found');
            title = d.product.title; variants = d.product.variants.nodes;
            d.product.media.nodes.forEach((m) => {
                const alt = m.alt || '', url = m.image ? m.image.url : '';
                const mm = alt.match(/\[grl-model:([^\]]+)\]/i), cm = alt.match(/\[grl-color:([^\]]+)\]/i);
                const name = url.split('?')[0].split('/').pop();
                const sku = (name.match(/^(\d{3,})__/) || [])[1] || '';
                out.push({ id: m.id, position: out.length, alt, url, name, width: m.image ? m.image.width : 0, height: m.image ? m.image.height : 0,
                    model: mm ? ((alt.match(/\[grl-type:([^\]]+)\]/i) || [])[1] ? alt.match(/\[grl-type:([^\]]+)\]/i)[1].toLowerCase() + ':' : '') + mm[1].toLowerCase() : '', color: cm ? cm[1] : '', sku });
            });
            cursor = d.product.media.pageInfo.hasNextPage ? d.product.media.pageInfo.endCursor : null;
        } while (cursor && guard++ < 10);
        return { title, variants, media: out };
    }));

    /* swaps the picture of existing gallery images in place: same media id, same
       position, same alt text and same file name, so nothing else has to change */
    r.post('/product/media/replace', h(async (req) => {
        const items = (req.body.items || []).filter((i) => i && i.id && i.resourceUrl);
        if (!items.length) throw new Error('nothing to replace');
        const d = await gql(`mutation($f:[FileUpdateInput!]!){ fileUpdate(files:$f){ files{ id fileStatus } userErrors{ field message code } } }`,
            { f: items.map((i) => ({ id: i.id, originalSource: i.resourceUrl })) });
        fail(d.fileUpdate.userErrors, 'replace images');
        return { replaced: d.fileUpdate.files.map((f) => f.id) };
    }));

    r.post('/product/sku', h(async (req) => {
        const pid = req.body.productId;
        /* a SKU the browser suggests is only used when no other product has it; otherwise a fresh one is reserved */
        let sku = req.body.sku ? String(req.body.sku) : '';
        if (!/^\d+$/.test(sku) || await skuTaken(sku, pid)) sku = await nextSku(pid);
        const pv = await gql(`query($id:ID!){ product(id:$id){ variants(first:100){ nodes{ id title } } } }`, { id: pid });
        const variants = pv.product.variants.nodes;
        const d = await gql(`mutation($pid:ID!,$v:[ProductVariantsBulkInput!]!){ productVariantsBulkUpdate(productId:$pid, variants:$v){ userErrors{ field message } } }`,
            /* no tax is charged on these, and they never run out of stock */
            { pid, v: variants.map((v) => ({ id: v.id, inventoryItem: { sku, tracked: false }, taxable: false, inventoryPolicy: 'CONTINUE' })) });
        fail(d.productVariantsBulkUpdate.userErrors, 'set SKU');
        return { sku, variants };
    }));

    /* hero image per case-type variant: first view whose name matches the variant */
    r.post('/product/heroes', h(async (req) => {
        const pid = req.body.productId;
        const views = req.body.views || [];               // [{ name, mediaId }]
        const ids = views.map((v) => v.mediaId);
        /* noWait: the page has already watched the images become ready (/product/media/status) */
        const wait = req.body.noWait ? { ready: true } : await waitForMedia(pid, ids, 40000);
        const pv = await gql(`query($id:ID!){ product(id:$id){ variants(first:100){ nodes{ id title media(first:10){ nodes{ id } } } } } }`, { id: pid });
        const variants = pv.product.variants.nodes;
        const vm = [];
        for (const spec of VARIANTS) {
            const v = variants.filter((x) => x.title.includes(spec.title) && !/·\s*Duo\b/.test(x.title))[0];   // iPhone Duo twins carry no photos
            if (!v) continue;
            const hit = views.filter((u) => spec.match(norm(u.name)))[0];
            /* sent twice? an image already on its variant is not appended again */
            const has = ((v.media && v.media.nodes) || []).some((m) => hit && m.id === hit.mediaId);
            if (hit && !has) vm.push({ variantId: v.id, mediaIds: [hit.mediaId] });
        }
        if (vm.length) {
            const d = await gql(`mutation($pid:ID!,$vm:[ProductVariantAppendMediaInput!]!){ productVariantAppendMedia(productId:$pid, variantMedia:$vm){ userErrors{ field message } } }`, { pid, vm });
            fail(d.productVariantAppendMedia.userErrors, 'variant images');
        }
        return { heroes: vm.length, mediaReady: wait.ready, mediaFailed: wait.failed || [] };
    }));

    r.post('/product/details', h(async (req) => {
        const b = req.body, pid = b.productId, title = String(b.title || '').trim(), sku = String(b.sku || '');
        const colors = b.colors || [], styles = b.styles || [], groups = b.groups || [];
        const pv = await gql(`query($id:ID!){ product(id:$id){ variants(first:100){ nodes{ title } } } }`, { id: pid });
        let seoVar = 'Tough Case';
        for (const sm of SEO_MAP) { if (pv.product.variants.nodes.some((v) => v.title.includes(sm[0]))) { seoVar = sm[1]; break; } }
        const seoTitle = String(b.seoTitle || '').trim() || (title + ' ' + seoVar + ' Phone Case | iPhone & Android | GRLHOOD').slice(0, 68);
        const seoDesc = String(b.seoDescription || '').trim()
            || (title + ' phone case for iPhone and Android. ' + seoVar + ', raised camera lip and wireless-charging friendly. Pick your exact model. Printed in India by GRLHOOD.').slice(0, 230);
        const bodyHtml = String(b.descriptionHtml || '');
        const handle = String(b.handle || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
        const extraTags = (b.tags || []).map((t) => String(t).trim()).filter(Boolean);
        const mfs = [
            { namespace: 'custom', key: 'design_style', type: 'list.single_line_text_field', value: JSON.stringify(styles) },
            { namespace: 'custom', key: 'collection_group', type: 'list.single_line_text_field', value: JSON.stringify(groups) },
            { namespace: 'mm-google-shopping', key: 'age_group', type: 'single_line_text_field', value: 'adult' },
            { namespace: 'mm-google-shopping', key: 'condition', type: 'single_line_text_field', value: 'new' },
            { namespace: 'mm-google-shopping', key: 'gender', type: 'single_line_text_field', value: 'female' }
        ];
        if (sku) mfs.push({ namespace: 'mm-google-shopping', key: 'mpn', type: 'single_line_text_field', value: sku });
        if (b.design) mfs.push({ namespace: 'custom', key: 'grl_design', type: 'json', value: JSON.stringify(b.design) });
        if (b.colorHexes && Object.keys(b.colorHexes).length) mfs.push({ namespace: 'custom', key: 'color_hexes', type: 'json', value: JSON.stringify(b.colorHexes) });
        const input = {
            id: pid, tags: colors.concat(extraTags), descriptionHtml: bodyHtml,
            seo: { title: seoTitle, description: seoDesc }, metafields: mfs
        };
        /* a handle another product already has gets a number on the end (-2, -3 …) instead of stopping the publish */
        if (handle) {
            let cand = handle;
            for (let n = 2; n < 60; n++) {
                const q = await gql(`query($h:String!){ productByIdentifier(identifier:{ handle:$h }){ id } }`, { h: cand });
                const owner = q.productByIdentifier && q.productByIdentifier.id;
                if (!owner || owner === pid) break;
                cand = handle + '-' + n;
            }
            input.handle = cand;
        }
        if (b.status === 'ACTIVE' || b.status === 'DRAFT') input.status = b.status;
        let d = await gql(`mutation($p:ProductUpdateInput!){ productUpdate(product:$p){ userErrors{ field message } } }`, { p: input });
        if (input.handle && (d.productUpdate.userErrors || []).some((e) => /handle/i.test((e.field || []).join(' ') + ' ' + e.message))) {
            input.handle = handle + '-' + (sku || Date.now().toString(36));
            d = await gql(`mutation($p:ProductUpdateInput!){ productUpdate(product:$p){ userErrors{ field message } } }`, { p: input });
        }
        fail(d.productUpdate.userErrors, 'product details');
        /* verify what landed; retry the filter metafields once if they are missing */
        const read = () => gql(`query($id:ID!){ product(id:$id){ tags handle onlineStoreUrl seo{ title description }
            m1: metafield(namespace:"custom", key:"design_style"){ value }
            m2: metafield(namespace:"custom", key:"collection_group"){ value } } }`, { id: pid });
        let got = (await read()).product || {};
        const missing = (styles.length && !(got.m1 && got.m1.value && got.m1.value !== '[]')) ||
            (groups.length && !(got.m2 && got.m2.value && got.m2.value !== '[]'));
        if (missing) {
            const fix = await gql(`mutation($mf:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$mf){ userErrors{ field message } } }`, { mf: [
                { ownerId: pid, namespace: 'custom', key: 'design_style', type: 'list.single_line_text_field', value: JSON.stringify(styles) },
                { ownerId: pid, namespace: 'custom', key: 'collection_group', type: 'list.single_line_text_field', value: JSON.stringify(groups) }] });
            fail(fix.metafieldsSet.userErrors, 'filter metafields');
            got = (await read()).product || {};
        }
        /* keep each group's own page stocked as products are published into it */
        let joined = [];
        if (groups.length) {
            try {
                const links = await groupLinks();
                for (const g of groups) {
                    const hnd = links[g];
                    if (!hnd) continue;
                    const cd = await gql(`query($h:String!){ collectionByHandle(handle:$h){ id } }`, { h: hnd });
                    if (!cd.collectionByHandle) continue;
                    await addToCollection(cd.collectionByHandle.id, [pid]);
                    joined.push(g);
                }
            } catch (e) { joined = []; }
        }
        /* the case also joins its Find Your Style collection (style-*), matched by the style's name */
        let styleJoined = '';
        if (styles.length) {
            try {
                const sc = await gql(`{ collections(first:30, query:"handle:style-*"){ nodes{ id title handle } } }`);
                const want = String(styles[0]).trim().toLowerCase();
                const hit = (sc.collections.nodes || []).find((c) => c.handle.indexOf('style-') === 0 && c.title.trim().toLowerCase() === want);
                if (hit) { await addToCollection(hit.id, [pid]); styleJoined = hit.handle; }
            } catch (e) { styleJoined = ''; }
        }
        return {
            joined, styleJoined,
            seoTitle, seoDesc, handle: got.handle || '', url: got.onlineStoreUrl || '', tags: got.tags || [],
            styles: got.m1 && got.m1.value ? JSON.parse(got.m1.value) : [],
            groups: got.m2 && got.m2.value ? JSON.parse(got.m2.value) : []
        };
    }));

    r.post('/product/design', h(async (req) => {
        const d = await gql(`mutation($mf:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$mf){ userErrors{ field message } } }`,
            { mf: [{ ownerId: req.body.productId, namespace: 'custom', key: 'grl_design', type: 'json', value: JSON.stringify(req.body.design) }] });
        fail(d.metafieldsSet.userErrors, 'design record');
        return {};
    }));

    // ---- Dropbox: a short-lived token so the browser can upload large print files directly
    r.post('/dropbox/token', h(async () => {
        /* the Dropbox token reaches the order folders too, so it is never handed out behind the shared default passcode */
        if (onDefaultPasscode()) throw new Error('Set PIPELINE_KEY on the server to use Dropbox from the pipeline');
        const token = await dropbox.getAccessToken();
        return { token };
    }));

    // ---- NBE supplier portal: print file as a vendor image, name = SKU (strict)
    r.post('/nbe/vendor-image', h(async (req) => {
        const base = (process.env.NBE_API_BASE || '').trim().replace(/\/+$/, '').replace(/\/api\/external$/, '');
        const key = (process.env.NBE_API_KEY || '').trim();
        if (!base || !key) throw new Error('NBE is not configured on the server (NBE_API_BASE / NBE_API_KEY)');
        const sku = String(req.body.sku || '').trim();
        const url = String(req.body.url || '');
        if (!sku) throw new Error('SKU missing');
        if (!/^https:\/\/cdn\.shopify\.com\//.test(url)) throw new Error('print file must be a Shopify Files URL');
        if (await require('./custom_case').nbeHasImage(base, key, sku)) return { already: true, nbe: true };
        const file = await axios.get(url, { responseType: 'arraybuffer', timeout: 40000 });
        const FormData = require('form-data');
        const form = new FormData();
        form.append('name', sku);
        /* print files are stored with an 8-byte marker in front (see store.js, wrapBin) */
        let bytes = Buffer.from(file.data);
        if (bytes.slice(0, 8).toString('latin1') === 'GRLBIN1\n') bytes = bytes.slice(8);
        if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) throw new Error('the saved print file is not a JPEG');
        form.append('image', bytes, { filename: sku + '.jpg', contentType: 'image/jpeg' });
        const up = await axios.post(base + '/api/external/vendor-images/', form, {
            headers: Object.assign({ 'X-Customer-Api-Key': key }, form.getHeaders()),
            timeout: 45000, maxBodyLength: Infinity, maxContentLength: Infinity, validateStatus: () => true
        });
        if (up.status < 200 || up.status >= 300) {
            throw new Error('NBE upload http ' + up.status + ' ' + JSON.stringify(up.data).slice(0, 160));
        }
        return { bytes: bytes.length, nbe: up.data && up.data.id ? up.data.id : true };
    }));

    app.use('/api/pipeline', r);
}

module.exports = { mountPipeline };
