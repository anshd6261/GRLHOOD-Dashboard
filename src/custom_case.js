/* Custom GRL(r) Case  —  /api/custom/*
   What the storefront designer talks to.

   A shopper uploads a picture, places it on the case and adds it to the bag.
   The browser makes two images: the print file (the real one we print, at the
   mockup's own 2000x3478 @150dpi) and a small preview of the finished case for
   the bag and the order. This file stores both in Shopify Files, hands back a
   fresh SKU, and later sends the print file to NBE under that SKU.

   These routes are open to the public, because the shopper is not signed in to
   anything of ours. So everything is checked here: the bytes really are an
   image, they are not too big, and one address cannot flood us.                */
const express = require('express');
const axios = require('axios');
const { graphqlRequest } = require('./shopify');
const dropbox = require('./dropbox');

const MAX_PRINT = 14 * 1024 * 1024;   /* a 2000x3478 JPEG is about 1-3 MB */
const MAX_PREVIEW = 2 * 1024 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const PER_WINDOW = 200;               /* designs per address per 10 minutes: a mobile network puts many shoppers behind one address */

/* where Shopify Files puts this store's files (the same start as every _grl_print so far) */
const CDN = 'https://cdn.shopify.com/s/files/1/0742/5474/5788/files/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Vercel's own way to finish work after the reply has gone out (what @vercel/functions' waitUntil calls).
   Returns false where it is missing, so the caller can wait instead. */
function finishLater(promise) {
    const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
    if (!ctx || typeof ctx.waitUntil !== 'function') return false;
    ctx.waitUntil(promise);
    return true;
}

/* ---------------------------------------------------------------- helpers */
function fail(errors, what) {
    if (errors && errors.length) {
        throw new Error(what + ': ' + errors.map((e) => (e.field ? e.field.join('.') + ' ' : '') + e.message).join('; '));
    }
}

/* What kind of image is this, really? The name and the content type a caller
   sends are just claims, so the first bytes decide. */
function sniff(buf) {
    if (buf.length < 16) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
    if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
    if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
    return null;
}

function fromBase64(value, limit, what) {
    const s = String(value || '').replace(/^data:[^,]*,/, '');
    if (!s) throw new Error(what + ' missing');
    if (s.length > limit * 1.4) throw new Error(what + ' is too large');
    const buf = Buffer.from(s, 'base64');
    if (!buf.length) throw new Error(what + ' is empty');
    if (buf.length > limit) throw new Error(what + ' is too large');
    const kind = sniff(buf);
    if (!kind) throw new Error(what + ' is not a JPEG, PNG or WebP');
    return { buf, kind };
}

/* A SKU of our own, so the custom design never collides with a design number.
   Plain and sequential, so the supplier's team can write it and find it:
   C1001, C1002, C1003 ...  The same SKU names the order line, the print file,
   the Dropbox folder and the image at NBE.  The counter is a shop metafield,
   written with compareDigest (plus a unique stamp) so two shoppers at the same moment never get the
   same number.  If Shopify cannot be reached, a short random SKU keeps the
   shopper's Add to bag working (logged). */
const SKU_NS = 'grl_custom', SKU_KEY = 'sku_counter', SKU_START = 1000;
function skuPrefix() {
    return (process.env.CUSTOM_SKU_PREFIX || 'C').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'C';
}
async function newSku() {
    let last;
    for (let i = 0; i < 6; i++) {
        try {
            const d = await graphqlRequest(`{ shop { id metafield(namespace:"${SKU_NS}", key:"${SKU_KEY}"){ value compareDigest } } }`);
            const mf = d.shop.metafield;
            let cur = SKU_START;
            try { cur = Math.max(SKU_START, parseInt(JSON.parse(mf.value).n, 10) || SKU_START); } catch (e) { /* first SKU */ }
            const next = cur + 1;
            /* a unique stamp in every write: Shopify accepts a write that changes nothing whatever
               the digest, so two shoppers writing the same number would both "succeed" without it */
            const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            const r = await graphqlRequest(
                `mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ metafields{ value } userErrors{ code message } } }`,
                { m: [{ ownerId: d.shop.id, namespace: SKU_NS, key: SKU_KEY, type: 'json',
                        value: JSON.stringify({ n: next, s: stamp }), compareDigest: mf ? mf.compareDigest : null }] });
            const errs = r.metafieldsSet.userErrors || [];
            if (!errs.length) return skuPrefix() + next;
            last = new Error(errs.map((e) => e.code + ' ' + e.message).join('; '));
        } catch (e) { last = e; }
        await new Promise((ok) => setTimeout(ok, 120 + Math.random() * 380));   /* someone else took it: try the next one */
    }
    const t = (Math.floor(Date.now() / 1000) % 60466176).toString(36).toUpperCase();
    console.warn('[CUSTOM] sku counter unavailable, using a random SKU:', last && last.message);
    return skuPrefix() + 'X' + t.slice(-5);
}

const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max || 80);

/* a moment's trouble at Shopify is tried again here, before the shopper's page hears of it */
async function again(fn, tries = 3) {
    for (let n = 1; ; n++) {
        try { return await fn(); }
        catch (e) { if (n >= tries) { e.status = e.status || 503; throw e; } await sleep(400 * n); }
    }
}

/* ------------------------------------------------------- Shopify Files put */
/* opts.soon: answer as soon as Shopify holds the file. Its address is known by then (our names are never used twice),
   and the check that it really came out runs after the reply. */
async function putFile(buf, filename, mime, opts = {}) {
    const id = await again(() => storeFile(buf, filename, mime));
    if (opts.soon) {
        const check = waitReady(id).catch((e) => { console.error('[CUSTOM] file', filename, e.message); return null; });
        if (finishLater(check)) return { id, url: CDN + filename };
        const f = await check; if (f) return f;
    }
    return waitReady(id);
}

async function storeFile(buf, filename, mime) {
    const staged = await graphqlRequest(
        `mutation($input:[StagedUploadInput!]!){ stagedUploadsCreate(input:$input){
            stagedTargets{ url resourceUrl parameters{ name value } } userErrors{ field message } } }`,
        { input: [{ resource: 'FILE', filename, mimeType: mime, httpMethod: 'POST', fileSize: String(buf.length) }] }
    );
    fail(staged.stagedUploadsCreate.userErrors, 'staged upload');
    const target = staged.stagedUploadsCreate.stagedTargets[0];
    if (!target) throw new Error('Shopify gave no upload target');

    const FormData = require('form-data');
    const form = new FormData();
    target.parameters.forEach((p) => form.append(p.name, p.value));
    form.append('file', buf, { filename, contentType: mime });
    const up = await axios.post(target.url, form, {
        headers: form.getHeaders(), timeout: 60000,
        maxBodyLength: Infinity, maxContentLength: Infinity, validateStatus: () => true
    });
    if (up.status < 200 || up.status >= 300) throw new Error('upload http ' + up.status);

    const made = await graphqlRequest(
        `mutation($files:[FileCreateInput!]!){ fileCreate(files:$files){ files{ id fileStatus } userErrors{ field message } } }`,
        { files: [{ originalSource: target.resourceUrl, contentType: 'FILE', filename, alt: filename }] }
    );
    fail(made.fileCreate.userErrors, 'file create');
    return made.fileCreate.files[0].id;
}

/* Shopify processes the file after it is created, so wait for its URL */
async function waitReady(id) {
    const started = Date.now();
    for (;;) {
        const q = await again(() => graphqlRequest(
            `query($ids:[ID!]!){ nodes(ids:$ids){ id ... on GenericFile{ url fileStatus } ... on MediaImage{ fileStatus image{ url } } } }`,
            { ids: [id] }
        ));
        const n = q.nodes[0] || {};
        const url = n.url || (n.image ? n.image.url : '');
        if (n.fileStatus === 'READY' && url) return { id, url };
        if (n.fileStatus === 'FAILED') throw new Error('Shopify could not process the file');
        if (Date.now() - started > 40000) throw new Error('Shopify did not finish the file in time');
        await sleep(Date.now() - started < 6000 ? 300 : 1200);   /* most files are ready within a few seconds */
    }
}

/* ------------------------------------------------------------- NBE hand-off */
/* NBE keeps one image per design, named exactly after the SKU. A custom case is
   a design like any other, so its print file goes up the same way the pipeline
   sends a published design's.  Untested against the live portal: NBE was down
   when this was written. */
/* NBE keeps every image it is sent (API users cannot delete), so a design whose
   SKU is already there is never sent twice, whichever place asks.          */
async function nbeHasImage(base, key, name) {
    let url = base + '/api/external/vendor-images/', pages = 0;
    while (url && pages++ < 50) {
        const r = await axios.get(url, { headers: { 'X-Customer-Api-Key': key }, timeout: 30000 });
        const d = r.data || {};
        if ((d.results || []).some((x) => String(x.name).trim() === String(name).trim())) return true;
        url = d.next ? String(d.next).replace(/^http:/, 'https:') : null;
    }
    return false;
}

async function sendToNbe(sku, printUrl, filename) {
    const base = (process.env.NBE_API_BASE || '').trim().replace(/\/+$/, '').replace(/\/api\/external$/, '');
    const key = (process.env.NBE_API_KEY || '').trim();
    if (!base || !key) throw new Error('NBE is not configured on the server (NBE_API_BASE / NBE_API_KEY)');
    if (!/^https:\/\/cdn\.shopify\.com\//.test(printUrl)) throw new Error('print file must be a Shopify Files URL');
    if (await nbeHasImage(base, key, sku)) return { already: true };

    const got = await axios.get(printUrl, { responseType: 'arraybuffer', timeout: 60000 });
    const bytes = Buffer.from(got.data);
    /* print files are PNG (older ones JPEG): send whichever it is with the right name and type */
    const kind = sniff(bytes);
    if (!kind || (kind.ext !== 'jpg' && kind.ext !== 'png')) throw new Error('the stored print file is not a JPEG or PNG');

    const FormData = require('form-data');
    const form = new FormData();
    form.append('name', sku);
    form.append('image', bytes, { filename: (filename || sku + '.jpg').replace(/\.(jpe?g|png)$/i, '') + '.' + kind.ext, contentType: kind.mime });
    const up = await axios.post(base + '/api/external/vendor-images/', form, {
        headers: Object.assign({ 'X-Customer-Api-Key': key }, form.getHeaders()),
        timeout: 60000, maxBodyLength: Infinity, maxContentLength: Infinity, validateStatus: () => true
    });
    if (up.status < 200 || up.status >= 300) {
        throw new Error('NBE answered ' + up.status + ' ' + JSON.stringify(up.data).slice(0, 200));
    }
    return { bytes: bytes.length, nbe: (up.data && up.data.id) || true };
}

/* --------------------------------------------------- designs per device
   A device may save 15 designs, all time. The count travels as a signed token the page keeps
   (localStorage + a first-party cookie); a missing or forged token starts a new device at 0.
   Requests carrying the pipeline key (the owner's tools) are not counted. */
const DEVICE_LIMIT = 15;
const DEV_SECRET = process.env.AUTH_SECRET || require('crypto').createHash('sha256')
    .update('grl-cc-device|' + (process.env.SHOPIFY_CLIENT_SECRET || '') + '|' + (process.env.DROPBOX_APP_SECRET || '')).digest('hex');
const devSig = (p) => require('crypto').createHmac('sha256', DEV_SECRET).update(p).digest('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function readDevice(tok) {
    const t = String(tok || ''); const i = t.lastIndexOf('.');
    if (i > 0) {
        const p = t.slice(0, i), sig = t.slice(i + 1), want = devSig(p);
        if (sig.length === want.length && require('crypto').timingSafeEqual(Buffer.from(sig), Buffer.from(want))) {
            try { const o = JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); if (o && o.d) return { d: String(o.d), n: Math.max(0, o.n | 0) }; } catch (e) {}
        }
    }
    return { d: require('crypto').randomBytes(9).toString('hex'), n: 0 };
}
function deviceToken(dev) {
    const p = Buffer.from(JSON.stringify({ d: dev.d, n: dev.n })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    return p + '.' + devSig(p);
}
function isOwner(req) {
    const k = String(req.headers['x-pipeline-key'] || '');
    const want = process.env.PIPELINE_KEY || process.env.FACTORY_CLOUD_TOKEN || '';
    return !!(k && want && k === want);
}

/* /0 AUTOMATIC/CUSTOM CASES/December 2026/2026-12-12/GRLC-1234 - iPhone 17 Pro - Double Armoured/ */
async function toDropbox(sku, model, caseType, printBuf, preview, ext) {
    ext = ext || 'jpg';
    if (!(process.env.DROPBOX_REFRESH_TOKEN && process.env.DROPBOX_APP_KEY && process.env.DROPBOX_APP_SECRET)) return null;
    const now = new Date(Date.now() + 330 * 60000); /* India time */
    const month = now.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) + ' ' + now.getUTCFullYear();
    const day = now.toISOString().slice(0, 10);
    const safe = (x) => String(x || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    const name = [sku, safe(model), safe(caseType)].filter(Boolean).join(' - ');
    const dir = '/0 AUTOMATIC/CUSTOM CASES/' + month + '/' + day + '/' + name;
    const token = await dropbox.getAccessToken();
    const info = [
        'SKU: ' + sku, 'Phone: ' + (model || '-'), 'Case: ' + (caseType || '-'),
        'Saved: ' + now.toISOString().replace('T', ' ').slice(0, 16) + ' IST', '',
        sku + '_PRINT.' + ext + ' is the file to print.' + (/clear/i.test(caseType || '') ? ' Clear Case: the transparent parts stay clear.' : '')
    ].join('\n');
    await Promise.all([
        dropbox.uploadFile(token, dir + '/' + sku + '_PRINT.' + ext, printBuf),
        dropbox.uploadFile(token, dir + '/' + sku + '_PREVIEW.' + preview.kind.ext, preview.buf),
        dropbox.uploadFile(token, dir + '/' + sku + ' details.txt', Buffer.from(info, 'utf-8'))
    ]);
    return dir;
}

/* where the two files of a number will lie, known before they exist */
const nameOf = (sku, tail, what, ext) => sku + '_' + tail + '_' + what + '.' + ext;
const addresses = (sku, tail) => ({ print: CDN + nameOf(sku, tail, 'PRINT', 'png'), preview: CDN + nameOf(sku, tail, 'PREVIEW', 'webp') });

/* the pictures a page sent, checked */
async function readDesign(b) {
    const sharp = require('sharp');
    const print = fromBase64(b.print, MAX_PRINT, 'The print file');
    const al = b.printAlpha ? fromBase64(b.printAlpha, 3 * 1024 * 1024, 'The print transparency') : null;
    if (print.kind.ext !== 'jpg' && print.kind.ext !== 'png') throw new Error('The print file must be a JPEG or PNG');
    /* on a weak connection the page may have no picture of the case yet: a small copy of the print stands in,
       so the shopper is never refused for it */
    const hasPreview = String(b.preview || '').replace(/^data:[^,]*,/, '') !== '';
    const preview = hasPreview ? fromBase64(b.preview, MAX_PREVIEW, 'The preview')
        : { buf: await sharp(print.buf).resize({ width: 600 }).webp({ quality: 82 }).toBuffer(), kind: { ext: 'webp', mime: 'image/webp' } };
    return { print, al, preview, hasPreview };
}

/* files by their exact name, when Shopify has them ready */
async function ready(name) {
    const q = await again(() => graphqlRequest(`query($q:String!){ files(first:10, query:$q){ nodes{ id fileStatus ... on GenericFile{ url } ... on MediaImage{ image{ url } } } } }`, { q: 'filename:' + name.replace(/\.[a-z]+$/, '') }));
    for (const n of q.files.nodes) { const url = n.url || (n.image && n.image.url) || ''; if (n.fileStatus === 'READY' && url.split('?')[0].endsWith('/' + name)) return { id: n.id, url }; }
    return null;
}
async function stored(t) {
    const [p, v] = await Promise.all([ready(nameOf(t.s, t.f, 'PRINT', 'png')), ready(nameOf(t.s, t.f, 'PREVIEW', 'webp'))]);
    return p && v ? { sku: t.s, print: p.url, printId: p.id, preview: v.url, previewId: v.id, dropbox: null } : null;
}
/* a file whose address is already in someone's bag: it must come out under exactly that address */
async function putExact(buf, filename, mime) {
    const f = await putFile(buf, filename, mime);
    if (f.url.split('?')[0].endsWith('/' + filename)) return f;
    /* Shopify renames a second file of the same name: an earlier try got through after all. Is it there and ready? */
    const was = await ready(filename);
    if (was) return was;
    throw new Error('Shopify gave ' + filename + ' another name');
}

/* o.t: the number and tail it already has ({ s, f }); without it a new number is made */
async function saveDesign(b, o) {
    const t0 = Date.now();
    const sharp = require('sharp');
    const { print, al, preview, hasPreview } = await readDesign(b);

    /* the number is fetched while the print is converted */
    const [sku] = await Promise.all([o.t ? o.t.s : newSku(), (async () => {
        /* every print file is kept as a PNG: Clear Case with its real transparency (its JPEG arrives with the
           transparency as a separate grey PNG; join them), the others flattened on the case colour */
        if (al) print.buf = await require('./cc_render').joinAlpha(print.buf, al.buf);
        else if (print.kind.ext === 'jpg') print.buf = await sharp(print.buf).png({ compressionLevel: 6 }).toBuffer();
        print.kind = { ext: 'png', mime: 'image/png' };
        if (o.t && preview.kind.ext !== 'webp') { preview.buf = await sharp(preview.buf).webp({ quality: 88 }).toBuffer(); preview.kind = { ext: 'webp', mime: 'image/webp' }; }
    })()]);
    const t1 = Date.now();
    /* public CDN names get a random tail so a simple SKU (C1001, C1002…) can't be walked to someone's photo;
       the SKU itself stays simple everywhere else (order, Dropbox, NBE) */
    const fileTail = o.t ? o.t.f : require('crypto').randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || String(Date.now());
    const model = clean(b.model, 60);
    const caseType = clean(b.caseType, 40);

    /* Shopify Files (for the bag and the order) and the Dropbox copy go up together.
       The shopper waits for Shopify only; our own tools still get the Dropbox folder in the reply. */
    const copy = toDropbox(sku, model, caseType, print.buf, preview, print.kind.ext).catch((e) => {
        console.warn('[CUSTOM] dropbox', sku, e.message); return null;
    });
    const later = !o.owner && finishLater(copy);
    const printName = nameOf(sku, fileTail, 'PRINT', print.kind.ext), previewName = nameOf(sku, fileTail, 'PREVIEW', preview.kind.ext);
    const [printFile, previewFile, box] = await Promise.all([
        o.t ? putExact(print.buf, printName, print.kind.mime) : putFile(print.buf, printName, print.kind.mime, { soon: true }),
        o.t ? putExact(preview.buf, previewName, preview.kind.mime) : putFile(preview.buf, previewName, preview.kind.mime),
        later ? null : copy
    ]);

    console.log('[CUSTOM] design', sku, model || '-', caseType || '-',
        Math.round(print.buf.length / 1024) + 'KB print', (t1 - t0) + 'ms print and number,', (Date.now() - t1) + 'ms files',
        (later ? '(Dropbox after)' : '') + (hasPreview ? '' : ' (picture made from the print)') + (o.t ? ' (number given before)' : ''));

    return {
        sku,
        print: printFile.url, printId: printFile.id,
        preview: previewFile.url, previewId: previewFile.id,
        dropbox: box || null
    };
}
/* ------------------------------------------------------------------ mount */
function mountCustomCase(app) {
    const r = express.Router();
    const hits = new Map();
    const refusedAt = new Map(), reportHits = new Map();

    /* other websites may not use the Designer server: a call that names another site
       (Origin on fetches, Referer on pictures) gets a plain 403. A call that names no page
       at all is let through, because privacy settings and in-app browsers (Instagram) strip both. */
    const STORE_HOSTS = /^https:\/\/((www\.)?grlhood\.in|grlhood-3\.myshopify\.com|[a-z0-9-]+\.shopifypreview\.com|admin\.shopify\.com)(\/|$)/i;
    r.use((req, res, next) => {
        const o = String(req.headers.origin || ''), ref = String(req.headers.referer || '');
        const named = o && o !== 'null' ? o : ref;
        const okOrigin = !named || STORE_HOSTS.test(named);
        if (!okOrigin && !isOwner(req)) {
            /* every refusal is in the Vercel log; one per site per 10 minutes is kept for the health tab */
            const site = String(named).slice(0, 80), key = 'refused:' + site.replace(/^https?:\/\/([^/]+).*$/, '$1');
            console.warn('[designer] refused', req.method, req.path, 'from', site);
            if (Date.now() - (refusedAt.get(key) || 0) > 600e3) {
                refusedAt.set(key, Date.now());
                const he = require('./health_events');
                he.record({ kind: 'refused', path: req.path, from: site, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
                return he.flush().finally(() => res.status(403).json({ ok: false }));
            }
            return res.status(403).json({ ok: false });
        }
        /* the same answer for every caller: the CDN keeps one copy per URL (a year for /light),
           so an echoed origin could be handed to the other store address and blocked by the browser */
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Robots-Tag', 'noindex');
        next();
    });

    const h = (fn) => async (req, res) => {
        try { res.json(Object.assign({ ok: true }, await fn(req, res))); }
        catch (e) {
            console.error('[CUSTOM]', req.method, req.path, e.message);
            res.status(e.status || 400).json({ ok: false, error: String(e.message || e).slice(0, 300) });
        }
    };

    /* one address cannot flood the store with files */
    const limit = (req, res, next) => {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || 'unknown';
        const now = Date.now();
        const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
        if (list.length >= PER_WINDOW) {
            return res.status(429).json({ ok: false, error: 'Too many designs from here just now. Give it a few minutes.' });
        }
        list.push(now); hits.set(ip, list);
        if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
        next();
    };

    /* the live preview, drawn here so the mockup files never reach the browser */
    const ccRender = require('./cc_render');
    const rhits = new Map();
    /* a shopper's browser reports a Designer call that failed or took too long (navigator.sendBeacon, text/plain) */
    r.post('/report', express.text({ type: '*/*', limit: '4kb' }), async (req, res) => {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || 'unknown';
        const now = Date.now(), seen = (reportHits.get(ip) || []).filter((t) => now - t < 600e3);
        if (seen.length >= 5) return res.status(204).end();
        seen.push(now); reportHits.set(ip, seen);
        let b = {}; try { b = JSON.parse(String(req.body || '{}')); } catch { /* not JSON */ }
        const he = require('./health_events');
        const ev = he.record({
            kind: 'shopper', what: String(b.what || 'error').slice(0, 20), path: String(b.path || '').slice(0, 80),
            status: Number(b.status) || 0, ms: Math.round(Number(b.ms) || 0), msg: String(b.msg || '').slice(0, 120),
            page: String(b.page || '').slice(0, 80), ua: String(req.headers['user-agent'] || '').slice(0, 140),
        });
        await he.flush();
        try {
            /* the shopper's browser wrote these: plain text in the email, never markup */
            const t = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
            if (await he.shouldMail('shopper')) await he.mail('[GRLHOOD] A shopper could not load the Case Designer',
                `<p>${ev.what === 'slow' ? 'A Designer call took ' + ev.ms + ' ms' : 'A Designer call failed'}: <b>${t(ev.path)}</b> ${ev.status ? 'HTTP ' + ev.status : ''} ${t(ev.msg)}</p><p>Browser: ${t(ev.ua)}</p><p>Open Site health in the dashboard or AKAAL HQ for the full list.</p>`);
        } catch (e) { console.error('[health] mail', e.message); }
        res.status(204).end();
    });

    r.get('/views', (req, res) => { res.set('Cache-Control', 'public, max-age=600'); res.json({ ok: true, views: ccRender.VIEWS }); });
    r.get('/mask', (req, res) => {
        const m = ccRender.mask(String(req.query.k || '').slice(0, 3));
        if (!m) return res.status(404).json({ ok: false });
        res.set('Cache-Control', 'public, max-age=86400'); res.type('image/webp').send(m);
    });
    r.get('/light', async (req, res) => {
        try {
            const p = ccRender.light(String(req.query.k || '').slice(0, 3), req.query.c === '1');
            if (!p) return res.status(404).json({ ok: false });
            const img = await p;
            /* the URL carries the lighting version, so the CDN may keep it for a year */
            res.set('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
            res.type('image/webp').send(img);
        } catch (e) { res.status(500).json({ ok: false }); }
    });
    r.get('/warm', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try { res.json({ ok: true, warm: await ccRender.warm(String(req.query.k || '').split(',')) }); }
        catch (e) { res.json({ ok: false }); }
    });
    r.post('/render', async (req, res) => {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || 'unknown';
        const now = Date.now(), list = (rhits.get(ip) || []).filter((t) => now - t < 60000);
        if (list.length > 900) return res.status(429).json({ ok: false, error: 'Slow down a little' });
        list.push(now); rhits.set(ip, list);
        if (rhits.size > 5000) rhits.clear();
        try {
            const img = await ccRender.render(req.body || {});
            res.set('Cache-Control', 'no-store'); res.type('image/webp').send(img);
        } catch (e) {
            res.status(e.code === 409 ? 409 : 400).json({ ok: false, error: String(e.message || e).slice(0, 200) });
        }
    });

    r.get('/pincode', async (req, res) => {
        try {
            const v = await require('./shipping').serviceability(req.query.pin);
            res.set('Cache-Control', 'public, max-age=600, s-maxage=21600');
            res.json(v);
        } catch (e) { console.error('[pincode]', e.response?.status || '', e.message); res.set('Cache-Control', 'no-store'); res.status(502).json({ ok: false, reason: 'error', why: String(e.response?.status || e.message || '').slice(0, 80) }); }
    });
    r.get('/health', h(async () => ({
        shopify: !!(process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_CLIENT_ID),
        nbe: !!(process.env.NBE_API_BASE && process.env.NBE_API_KEY),
        dropbox: !!(process.env.DROPBOX_REFRESH_TOKEN && process.env.DROPBOX_APP_KEY && process.env.DROPBOX_APP_SECRET)
    })));

    /* The shopper pressed Add to bag. Keep the two images and hand back the SKU
       the bag, the order and NBE will all use for this one case. */
    /* one design, one number: when an answer got lost on the way the page asks again with the same rid and gets the first result */
    const made = new Map();
    const once = async (req, res, next) => {
        const rid = clean(req.body && req.body.rid, 40);
        if (!/^[\w-]{12,40}$/.test(rid)) return next();
        const was = made.get(rid);
        if (was) { const a = await Promise.race([was.p, sleep(45000)]); if (a) return res.json(a); }
        let ok; const e = { t: Date.now(), p: new Promise((y) => { ok = y; }) };
        made.set(rid, e);
        for (const [k, v] of made) if (Date.now() - v.t > 20 * 60 * 1000) made.delete(k);
        const json = res.json.bind(res);
        res.json = (b) => {
            const good = res.statusCode < 400 && b && b.sku;
            ok(good ? b : null);
            if (!good && made.get(rid) === e) made.delete(rid);
            return json(b);
        };
        next();
    };

    /* the page sends every token it holds (localStorage, cookie); the highest valid count wins */
    function deviceOf(dt) {
        let dev = null;
        for (const t of [].concat(dt || []).slice(0, 4)) { const d = readDevice(t); if (d.n > 0 && (!dev || d.n > dev.n)) dev = d; }
        return dev || readDevice('');
    }

    /* A number and the addresses of its two files, before the files exist: the case goes into the bag at once and the design follows behind her back (theme: assets/grl-up.js) */
    const counts = new Map();
    const limitOf = (max) => (req, res, next) => {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || 'unknown', k = max + '|' + ip, now = Date.now();
        let c = counts.get(k); if (!c || now - c.t > WINDOW_MS) counts.set(k, c = { t: now, n: 0 });
        if (++c.n > max) return res.status(429).json({ ok: false, error: 'Too many requests from here just now.' });
        if (counts.size > 9000) for (const [x, v] of counts) if (now - v.t > WINDOW_MS) counts.delete(x);
        next();
    };
    const crypto = require('crypto');
    const makeTok = (t) => { const p = Buffer.from(JSON.stringify(t)).toString('base64url'); return p + '.' + devSig('res|' + p); };
    const readTok = (v) => {
        const [p, sig] = String(v || '').split('.'), want = devSig('res|' + p);
        if (sig && sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) {
            try { const t = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')); if (/^[A-Z0-9]{2,12}$/.test(t.s) && /^[A-Za-z0-9]{10}$/.test(t.f)) return t; } catch (e) { /* not ours */ }
        }
        return null;
    };
    /* text/plain: the browser asks no permission first, one round trip less */
    r.post('/reserve', limitOf(200), express.text({ type: () => true, limit: '20kb' }), h(async (req) => {
        let b = req.body; if (typeof b === 'string') try { b = JSON.parse(b); } catch (e) { b = {}; }
        const dev = deviceOf(b && b.dt);
        if (!isOwner(req) && dev.n >= DEVICE_LIMIT) return { ok: false, limit: true };
        const s = await newSku(), f = (crypto.randomBytes(15).toString('base64').replace(/[^A-Za-z0-9]/g, '') + 'grlhood000').slice(0, 10);
        return Object.assign({ sku: s, tok: makeTok({ s, f }), left: Math.max(0, DEVICE_LIMIT - dev.n - 1), dt: deviceToken({ d: dev.d, n: dev.n + (isOwner(req) ? 0 : 1) }) }, addresses(s, f));
    }));

    r.post('/design', once, limit, async (req, res, next) => {
        const dev = req.grlDevice = deviceOf(req.body && req.body.dt);
        if (req.query.tok) {   /* counted when it got its number */
            if (!(req.grlTok = readTok(req.query.tok))) return res.status(422).json({ ok: false, error: 'This design number is not ours' });
            return next();
        }
        if (!isOwner(req) && dev.n >= DEVICE_LIMIT) {
            return res.status(429).json({ ok: false, limit: true, error: 'You have made ' + DEVICE_LIMIT + ' designs on this device. Message us on WhatsApp to make more.' });
        }
        next();
    }, h(async (req) => {
        const owner = isOwner(req);
        const t = req.grlTok || null;
        /* sent twice because the first answer got lost on the way */
        if (t) { const was = await stored(t); if (was) return was; }
        const r = await saveDesign(req.body, { owner, t });
        if (t) return r;
        return Object.assign(r, {
            /* the device's new count, signed; the page keeps it */
            dt: deviceToken({ d: req.grlDevice.d, n: req.grlDevice.n + (owner ? 0 : 1) }),
            left: Math.max(0, DEVICE_LIMIT - req.grlDevice.n - 1)
        });
    }));

    /* Send one custom design's print file to NBE under its SKU. Called by the
       dashboard when the order is being fulfilled, or by hand for a retry. */
    r.post('/nbe', h(async (req) => {
        /* not for shoppers: only our own tools (pipeline key) may put images on the supplier portal */
        const want = (process.env.PIPELINE_KEY || process.env.FACTORY_CLOUD_TOKEN || '').trim();
        if (!want || String(req.get('x-pipeline-key') || '') !== want) { const e = new Error('Not allowed'); e.status = 403; throw e; }
        const sku = clean(req.body.sku, 40);
        const url = String(req.body.print || '');
        if (!sku) throw new Error('SKU missing');
        return await sendToNbe(sku, url, sku + '.jpg');
    }));

    app.use('/api/custom', r);
}

module.exports = { mountCustomCase, sendToNbe, newSku, nbeHasImage };
