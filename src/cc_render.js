/* Custom GRL Case preview, drawn on the server.
   The shopper's browser sends its (already adjusted) picture and where it sits;
   only the finished case picture goes back. The mockup files in cc_assets/
   (case photo, lighting, bend map per view) never leave the server. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const DIR = path.join(__dirname, 'cc_assets');
const SLOTW = 2000, SLOTH = 3478;
const FITS = JSON.parse(fs.readFileSync(path.join(DIR, 'fits.json'), 'utf8'));
const KEYS = Object.keys(FITS).filter((k) => /^\d{3}$/.test(k));
const file = (k, s) => fs.readFileSync(path.join(DIR, k + '-' + s));
/* views with a Linear Light layer (Slim Snap, keys 5xx): the highlights + gloss copy at 10%, centred on grey */
const hasLL = (k) => fs.existsSync(path.join(DIR, k + '-ll.webp'));
const LLO = 0.10;
const ll1 = (v, h) => { const w = v + h; return v * (1 - LLO) + (w > 255 ? 255 : w) * LLO; };
/* a view's exposure curve (fits "ex": [m, g] -> 255*m*(v/255)^g), applied over the print area only;
   the Snap views use it to sit at the same brightness as the Tough mockups */
const EXL = new Map();
const WM_FILL = 0.38, WM_EDGE = 0.22;
function hasWM(key) { try { return fs.existsSync(path.join(DIR, key + '-wm.png')); } catch (e) { return false; } }
function markPx(out, j, f, e) {
    const a = f / 255 * WM_FILL, d = 1 - e / 255 * WM_EDGE;
    for (let c = 0; c < 3; c++) { const v = (out[j + c] * (1 - a) + 255 * a) * d; out[j + c] = v > 255 ? 255 : v; }
}
function exLut(ex) {
    if (!ex) return null;
    const id = ex.join(',');
    if (!EXL.has(id)) { const t = new Float32Array(257); for (let v = 0; v < 257; v++) t[v] = 255 * ex[0] * Math.pow(Math.min(v, 255) / 255, ex[1]); EXL.set(id, t); }
    return EXL.get(id);
}
/* curve value at v (0..255+), interpolated, blended in by the print-area weight t (0..255) */
const ex1 = (L, v, t) => { if (v > 255) v = 255; else if (v < 0) v = 0; const i = v | 0, e = L[i] + (L[i + 1] - L[i]) * (v - i); return v + (e - v) * t / 255; };

/* three box passes each way: close to a 3px Gaussian (same as the old browser code) */
function soften(a, W, H, r) {
    const t = new Float32Array(a.length), n = 2 * r + 1;
    for (let pass = 0; pass < 3; pass++) {
        for (let y = 0; y < H; y++) {
            const o = y * W; let acc = 0;
            for (let k = -r; k <= r; k++) acc += a[o + Math.min(W - 1, Math.max(0, k))];
            for (let x = 0; x < W; x++) { t[o + x] = acc / n; acc += a[o + Math.min(W - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; }
        }
        for (let x = 0; x < W; x++) {
            let acc = 0;
            for (let k = -r; k <= r; k++) acc += t[Math.min(H - 1, Math.max(0, k)) * W + x];
            for (let y = 0; y < H; y++) { a[y * W + x] = acc / n; acc += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; }
        }
    }
}

const rawRGB = (buf, W, H, kernel) => sharp(buf).resize(W, H, { fit: 'fill', kernel: kernel || 'lanczos3' }).removeAlpha().raw().toBuffer();

/* the phone-model mockups (keys 9xx) drew the design a little left of the case; each is moved
   right so it sits on the case the way the main mockup (13/14/15/16 Pro) does. Measured in
   900 px output; the angled Duo views take the average. Main, Glass and Snap stay as they are. */
const MODEL_NUDGE = {"901": 0.006, "902": 0.01111, "903": 0.01065, "904": 0.01065, "905": 0.01278, "906": 0.01422, "907": 0.00778, "908": 0.01122, "909": 0.00933, "910": 0.01278};
/* each view unpacked once per warm server, full size or a small card size */
const VIEW = new Map();
function viewData(key, w, card) {
    const f = FITS[key];
    if (!f) return null;
    const W = w ? Math.min(w, f.w) : f.w, H = Math.round(f.h * W / f.w), id = key + '@' + W + (card ? 'c' : '');
    if (VIEW.has(id)) return VIEW.get(id);
    const p = (async () => {
        const [base, gain] = await Promise.all([rawRGB(file(key, 'base.webp'), W, H), rawRGB(file(key, 'gain.webp'), W, H)]);
        let ll = null, sa = null;
        const ex = exLut(f.ex);
        if (hasLL(key)) {
            /* R: highlights + gloss for the Linear Light layer; G (views with an exposure curve): the print area */
            const l3 = await rawRGB(file(key, 'll.webp'), W, H); ll = new Uint8Array(W * H);
            if (ex) sa = new Uint8Array(W * H);
            for (let q = 0; q < W * H; q++) { ll[q] = l3[q * 3]; if (sa) sa[q] = l3[q * 3 + 1]; }
        }
        const map = new Float32Array(W * H * 2);
        let DU = null, DV = null;
        if (!card) {
            /* the bend map, stored in 8 bits, softened back into a smooth surface */
            const uv = await rawRGB(file(key, 'uv.png'), W, H, 'linear');
            const du = (f.hi[0] - f.lo[0]) / 255, dv = (f.hi[1] - f.lo[1]) / 255;
            DU = new Float32Array(W * H); DV = new Float32Array(W * H);
            for (let q = 0; q < W * H; q++) { DU[q] = uv[q * 3] * du + f.lo[0]; DV[q] = uv[q * 3 + 1] * dv + f.lo[1]; }
            soften(DU, W, H, 3); soften(DV, W, H, 3);
        }
        const nx = key[0] === '9' ? (process.env.CC_NUDGE_OFF ? 0 : (MODEL_NUDGE[key] || 0)) : 0;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const i = y * W + x, fx = x / W - nx;
                map[i * 2] = f.u[0] * fx + f.u[1] * (y / H) + f.u[2] + (DU ? DU[i] / SLOTW : 0);
                map[i * 2 + 1] = f.v[0] * fx + f.v[1] * (y / H) + f.v[2] + (DV ? DV[i] / SLOTH : 0);
            }
        }
        const sw = Math.max(120, Math.round(f.w / Math.max(Math.abs(f.u[0]), Math.abs(f.v[0]))));
        /* the PREVIEW mark (R = faint white fill, G = faint dark edge), burnt into every preview; never on a print file */
        let wf = null, we = null;
        if (hasWM(key)) {
            const m3 = await rawRGB(file(key, 'wm.png'), W, H, 'linear'); wf = new Uint8Array(W * H); we = new Uint8Array(W * H);
            for (let q = 0; q < W * H; q++) { wf[q] = m3[q * 3]; we[q] = m3[q * 3 + 1]; }
        }
        return { W, H, base, gain, ll, ex: sa ? ex : null, sa, map, sw, sh: Math.round(sw * SLOTH / SLOTW), wf, we };
    })();
    VIEW.set(id, p);
    p.catch(() => VIEW.delete(id));
    return p;
}

/* the shopper's picture, kept a short while so a drag only sends numbers */
const ART = new Map();
const ART_MAX = 60;
async function putArt(id, b64, once, alphaB64) {
    const buf = Buffer.from(String(b64).replace(/^data:[^,]+,/, ''), 'base64');
    /* a Clear Case design comes as a JPEG plus a grey picture of its transparency (much smaller than a PNG) */
    const abuf = alphaB64 ? Buffer.from(String(alphaB64).replace(/^data:[^,]+,/, ''), 'base64') : null;
    if (abuf && abuf.length > 2 * 1024 * 1024) throw new Error('The picture is too large');
    if (!buf.length || buf.length > 3 * 1024 * 1024) throw new Error('The picture is too large');
    const img = sharp(buf).rotate();
    const meta = await img.metadata();
    if (!meta.width || !meta.height) throw new Error('That picture could not be read');
    const k = Math.min(1, 1200 / Math.max(meta.width, meta.height));
    const A = Math.max(1, Math.round(meta.width * k)), B = Math.max(1, Math.round(meta.height * k));
    /* RGB flattened on white (what every opaque case uses) plus the alpha on its own, which only
       the Clear Case views need: there the phone shows through wherever the design is empty */
    const raw = await img.resize(A, B, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    if (abuf) {
        const am = await sharp(abuf).resize(A, B, { fit: 'fill' }).extractChannel(0).raw().toBuffer();
        for (let q = 0; q < A * B; q++) raw[q * 4 + 3] = am[q];
    }
    const n = A * B, data = Buffer.allocUnsafe(n * 3);
    let al = null;
    for (let q = 0; q < n; q++) {
        const t = raw[q * 4 + 3];
        if (t < 255 && !al) { al = Buffer.alloc(n, 255); }
        if (al) al[q] = t;
        const f = t / 255, wf = (1 - f) * 255;
        data[q * 3] = raw[q * 4] * f + wf; data[q * 3 + 1] = raw[q * 4 + 1] * f + wf; data[q * 3 + 2] = raw[q * 4 + 2] * f + wf;
    }
    if (once) return { data, al, A, B, t: Date.now() };
    ART.set(id, { data, al, A, B, t: Date.now() });
    if (ART.size > ART_MAX) { const old = [...ART.entries()].sort((a, b) => a[1].t - b[1].t)[0]; ART.delete(old[0]); }
    return ART.get(id);
}

async function render(o) {
    const key = String(o.key || '');
    if (!FITS[key]) throw new Error('Unknown view');
    const id = String(o.id || '').slice(0, 64);
    if (!/^[a-z0-9_-]{6,64}$/i.test(id)) throw new Error('Bad picture id');
    /* the Case Creator sends a new picture with every change: draw it, do not keep it */
    let art = o.tmp && o.art ? await putArt(id, o.art, true, o.alpha) : ART.get(id);
    if (!art && o.art) art = await putArt(id, o.art, false, o.alpha);
    if (!art) { const e = new Error('need-art'); e.code = 409; throw e; }
    art.t = Date.now();
    /* cards are small and flat; a quick frame (while the finger moves) is half size with the bend */
    const card = !!o.card, quick = !card && +o.w > 0;
    const w = card ? Math.max(80, Math.min(400, +o.w || 180)) : quick ? Math.max(240, Math.min(900, +o.w)) : 0;
    const V = await viewData(key, w, card);
    const zoom = Math.max(1, Math.min(3, +o.zoom || 1)), cx = Math.max(0, Math.min(1, +o.cx || 0.5)), cy = Math.max(0, Math.min(1, isFinite(+o.cy) ? +o.cy : 0.5));
    const { W, H, base, gain, ll, ex, sa, map, sw, sh } = V, { data: a, al, A, B } = art;
    const wf = card ? null : V.wf, we = card ? null : V.we;
    /* Clear Case (keys 4xx): gain is the case-back mask times the print's light; the phone shows through */
    const clear = key[0] === '4';
    /* the picture fills the print slot (cover), then zoom and position, as the print file does */
    const k = Math.max(sw / A, sh / B) * zoom, ox = cx * sw - A * k / 2, oy = cy * sh - B * k / 2;
    const out = Buffer.allocUnsafe(W * H * 3);
    for (let i = 0, n = W * H; i < n; i++) {
        let sx = map[i * 2] * (sw - 1), sy = map[i * 2 + 1] * (sh - 1);
        if (sx < 0) sx = 0; else if (sx > sw - 1) sx = sw - 1;
        if (sy < 0) sy = 0; else if (sy > sh - 1) sy = sh - 1;
        const ax = (sx - ox) / k - 0.5, ay = (sy - oy) / k - 0.5;
        let r = 255, g = 255, b = 255, t = 0;
        if (ax > -1 && ay > -1 && ax < A && ay < B) {
            const x0 = Math.floor(ax), y0 = Math.floor(ay), tx = ax - x0, ty = ay - y0;
            const xa = x0 < 0 ? 0 : x0, xb = x0 + 1 > A - 1 ? A - 1 : x0 + 1, ya = y0 < 0 ? 0 : y0, yb = y0 + 1 > B - 1 ? B - 1 : y0 + 1;
            const p00 = (ya * A + xa) * 3, p10 = (ya * A + xb) * 3, p01 = (yb * A + xa) * 3, p11 = (yb * A + xb) * 3;
            const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
            r = a[p00] * w00 + a[p10] * w10 + a[p01] * w01 + a[p11] * w11;
            g = a[p00 + 1] * w00 + a[p10 + 1] * w10 + a[p01 + 1] * w01 + a[p11 + 1] * w11;
            b = a[p00 + 2] * w00 + a[p10 + 2] * w10 + a[p01 + 2] * w01 + a[p11 + 2] * w11;
            if (clear || al) t = al ? (al[p00 / 3] * w00 + al[p10 / 3] * w10 + al[p01 / 3] * w01 + al[p11 / 3] * w11) / 255 : 1;
        }
        const j = i * 3;
        if (clear) {
            /* ink = the design times its alpha (undo the white flattening); the phone fades out under it */
            const m = gain[j] / 248, k2 = 1 - t * (m > 1 ? 1 : m), wv = (1 - t) * 255;
            const c0 = base[j] * k2 + (r - wv) * gain[j] / 255, c1 = base[j + 1] * k2 + (g - wv) * gain[j + 1] / 255, c2 = base[j + 2] * k2 + (b - wv) * gain[j + 2] / 255;
            out[j] = c0 > 255 ? 255 : c0 < 0 ? 0 : c0; out[j + 1] = c1 > 255 ? 255 : c1 < 0 ? 0 : c1; out[j + 2] = c2 > 255 ? 255 : c2 < 0 ? 0 : c2;
            if (wf && (wf[i] || we[i])) markPx(out, j, wf[i], we[i]);
            continue;
        }
        /* a design made for the Clear Case shown on an opaque case: its empty parts take the default case colour */
        if (al) { const f = 1 - t; r -= f * 196; g -= f * 196; b -= f * 191; }
        let v0 = base[j] + r * gain[j] / 255, v1 = base[j + 1] + g * gain[j + 1] / 255, v2 = base[j + 2] + b * gain[j + 2] / 255;
        if (ll) { const h = ll[i]; if (h) { v0 = ll1(v0, h); v1 = ll1(v1, h); v2 = ll1(v2, h); } }
        if (ex) { const t = sa[i]; if (t) { v0 = ex1(ex, v0, t); v1 = ex1(ex, v1, t); v2 = ex1(ex, v2, t); } }
        out[j] = v0 > 255 ? 255 : v0; out[j + 1] = v1 > 255 ? 255 : v1; out[j + 2] = v2 > 255 ? 255 : v2;
        if (wf && (wf[i] || we[i])) markPx(out, j, wf[i], we[i]);
    }
    return sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: card ? 78 : quick ? 74 : 92, effort: quick ? 0 : 3, smartSubsample: !quick }).toBuffer();
}

/* what the page needs to move the picture with a finger: sizes and pan scale only */
/* plus where the print slot sits in the picture (six numbers) and the case's outline box, so
   the Case Creator can lay its editing handles over the case. No picture data. */
const BBOX = JSON.parse(fs.readFileSync(path.join(DIR, 'bbox.json'), 'utf8'));
const VIEWS = {};
KEYS.forEach((k) => {
    const f = FITS[k], nx = k[0] === '9' ? (MODEL_NUDGE[k] || 0) : 0, r = (n) => +n.toFixed(5);
    VIEWS[k] = {
        w: f.w, h: f.h, ku: f.u[0] || 1.7, kv: f.v[1] || 1.25,
        u: [r(f.u[0]), r(f.u[1]), r(f.u[2] - f.u[0] * nx)], v: [r(f.v[0]), r(f.v[1]), r(f.v[2] - f.v[0] * nx)],
        bb: BBOX[k] || [0, 0, 1, 1],
        /* version of the case lighting, so the light pictures below can be cached for good */
        lv: crypto.createHash('md5').update(file(k, 'base.webp')).update(file(k, 'gain.webp')).update(hasLL(k) ? file(k, 'll.webp') : '').update(JSON.stringify(f.ex || '')).update(hasWM(k) ? file(k, 'wm.png') : '').digest('hex').slice(0, 10)
    };
});
/* the case's outline, small and soft: lets the Creator keep a moving sticker inside the case */
function mask(key) { return FITS[String(key)] ? file(String(key), 'mask.webp') : null; }

/* the case in black and in white (no design): the Case Creator mixes any colour from these two.
   They never change for a given lighting version, so they are drawn once and cached by the CDN. */
const LIGHT = new Map();
function light(key, white) {
    key = String(key || '');
    if (!FITS[key]) return null;
    const id = key + (white ? 'w' : 'b');
    if (LIGHT.has(id)) return LIGHT.get(id);
    const p = (async () => {
        const { W, H, base, gain, ll, ex, sa, wf, we } = await viewData(key, 0, true);
        const out = Buffer.allocUnsafe(W * H * 3);
        const clear = key[0] === '4';
        for (let j = 0, n = W * H * 3; j < n; j++) {
            /* a Clear Case in "white" is the phone with white ink printed over the case back */
            let v = clear ? (white ? base[j] * (1 - Math.min(1, gain[j] / 248)) + gain[j] : base[j]) : base[j] + (white ? gain[j] : 0);
            const q = (j / 3) | 0;
            if (ll && ll[q]) v = ll1(v, ll[q]);
            if (ex && sa[q]) v = ex1(ex, v, sa[q]);
            out[j] = v > 255 ? 255 : v;
            if (wf && j % 3 === 2 && (wf[q] || we[q])) markPx(out, j - 2, wf[q], we[q]);
        }
        return sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 86, effort: 3 }).toBuffer();
    })();
    p.catch(() => LIGHT.delete(id));
    LIGHT.set(id, p);
    return p;
}

function newArtId() { return crypto.randomBytes(9).toString('hex'); }
/* unpack a few views ahead of the first picture, so the shopper never waits on a cold start */
async function warm(keys) {
    const ks = (keys || []).filter((k) => FITS[k]).slice(0, 6);
    await Promise.all(ks.flatMap((k) => [viewData(k, 0, false), viewData(k, 450, false)]));
    return ks;
}

/* a Clear Case print file: the JPEG and its transparency joined back into one PNG */
async function joinAlpha(jpg, alphaPng) {
    const img = sharp(jpg).rotate(), meta = await img.metadata();
    const W = meta.width, H = meta.height;
    const rgb = await img.removeAlpha().raw().toBuffer();
    const am = await sharp(alphaPng).resize(W, H, { fit: 'fill' }).extractChannel(0).raw().toBuffer();
    const out = Buffer.allocUnsafe(W * H * 4);
    /* the colours came flattened on white: take the white back out so soft edges keep their own colour */
    for (let q = 0; q < W * H; q++) {
        const al = am[q], o = q * 4;
        out[o + 3] = al;
        if (al === 0) { out[o] = out[o + 1] = out[o + 2] = 0; continue; }
        if (al === 255) { out[o] = rgb[q * 3]; out[o + 1] = rgb[q * 3 + 1]; out[o + 2] = rgb[q * 3 + 2]; continue; }
        const f = 255 / al, w = 255 - al;
        for (let c = 0; c < 3; c++) { const v = (rgb[q * 3 + c] - w) * f; out[o + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }
    }
    return sharp(out, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
}

module.exports = { render, VIEWS, newArtId, warm, mask, light, joinAlpha };
