/* GRLHOOD Pipeline — render engine
   Rebuilds a Photoshop mockup in the browser from a GRLHOOD Extract package:
   layer tree, blend modes, opacity, clipping groups, pass-through / isolated
   groups, masks, adjustment layers, colour overlays and smart-object design
   slots (transform + mask). No Photoshop involved. */
(function (root) {
  'use strict';

  const CANVAS_BLEND = {
    normal: 'source-over', dissolve: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
    darken: 'darken', lighten: 'lighten', colorDodge: 'color-dodge', colorBurn: 'color-burn',
    hardLight: 'hard-light', softLight: 'soft-light', difference: 'difference', exclusion: 'exclusion',
    hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity', linearDodge: 'lighter'
  };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
  /* blend modes canvas does not have: computed per pixel */
  const JS_BLEND = {
    linearBurn: (b, s) => Math.max(0, b + s - 1),
    linearLight: (b, s) => clamp01(b + 2 * s - 1),
    vividLight: (b, s) => (s <= 0.5 ? (s === 0 ? 0 : clamp01(1 - (1 - b) / (2 * s))) : (s === 1 ? 1 : clamp01(b / (2 * (1 - s))))),
    pinLight: (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
    hardMix: (b, s) => (b + s >= 1 ? 1 : 0),
    blendSubtraction: (b, s) => Math.max(0, b - s),
    subtract: (b, s) => Math.max(0, b - s),
    blendDivide: (b, s) => (s === 0 ? 1 : Math.min(1, b / s)),
    divide: (b, s) => (s === 0 ? 1 : Math.min(1, b / s))
  };
  const WHOLE_PIXEL_BLEND = { darkerColor: 1, lighterColor: 1 };

  function mk(w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    let c;
    if (typeof OffscreenCanvas !== 'undefined') c = new OffscreenCanvas(w, h);
    else { c = document.createElement('canvas'); c.width = w; c.height = h; }
    return c;
  }
  function ctxOf(c) {
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    return x;
  }
  function clone(c) { const n = mk(c.width, c.height); ctxOf(n).drawImage(c, 0, 0); return n; }
  function hexToRgb(hex) {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  /* Photoshop colour descriptor -> #hex  ({red, grain|green, blue}) */
  function psColor(c) {
    if (!c) return null;
    const r = c.red, g = c.grain !== undefined ? c.grain : c.green, b = c.blue;
    if (r === undefined || g === undefined || b === undefined) return null;
    return rgbToHex(r, g, b);
  }
  const pct = (v, d) => {
    if (v === undefined || v === null) return d;
    if (typeof v === 'object') return v._value !== undefined ? v._value : d;
    return v;
  };
  const enumVal = (v) => (v && typeof v === 'object' ? v._value : v);

  // ----------------------------------------------------------- template
  class Template {
    /* manifest: parsed manifest.json; images: Map(path -> ImageBitmap | canvas | img) */
    constructor(manifest, images) {
      this.m = manifest;
      this.images = images || new Map();
      this.W = manifest.doc.width;
      this.H = manifest.doc.height;
      this.byId = new Map();
      for (const l of manifest.layers) this.byId.set(l.id, l);
      this.root = manifest.root || [];
      this.so = manifest.smartObjects || {};
      this.soByKey = {};
      for (const uid in this.so) this.soByKey[this.so[uid].key] = this.so[uid];
      this._maskCache = new Map();
    }
    layer(id) { return this.byId.get(id); }
    img(path) { return path ? this.images.get(path) : null; }
    ancestors(id) {
      const out = []; let l = this.byId.get(id);
      while (l && l.parent) { l = this.byId.get(l.parent); if (l) out.push(l); }
      return out;
    }
    /* every image path the manifest references */
    paths(opts) {
      const o = Object.assign({ refs: true }, opts);
      const set = new Set();
      for (const l of this.m.layers) {
        if (l.img) set.add(l.img);
        if (l.raw) set.add(l.raw);
        if (l.maskImg) set.add(l.maskImg);
      }
      for (const uid in this.so) if (this.so[uid].img) set.add(this.so[uid].img);
      if (o.refs) {
        for (const c of this.m.comps || []) if (c.ref) set.add(c.ref);
        if (this.m.base && this.m.base.ref) set.add(this.m.base.ref);
      }
      return [...set];
    }
    /* size of a smart object's inner document */
    slotSize(key) {
      const e = this.soByKey[key];
      if (!e) return null;
      if (e.w && e.h) return { w: e.w, h: e.h, res: e.res || 72 };
      const im = this.img(e.img);
      if (im) return { w: im.width, h: im.height, res: e.res || 72 };
      const l = this.byId.get(e.layers[0]);
      if (l && l.so && l.so.size) return { w: Math.round(l.so.size[0]), h: Math.round(l.so.size[1]), res: l.so.res || 72 };
      return null;
    }
  }

  // --------------------------------------------------------------- masks
  function maskCanvas(tpl, L, scale) {
    const key = L.id + ':' + scale;
    if (tpl._maskCache.has(key)) return tpl._maskCache.get(key);
    let out = null;
    const m = L.mask || L.vmask;
    const enabled = (L.mask ? L.mask.enabled !== false : false) || (L.vmask ? L.vmask.enabled !== false : false);
    if (m && enabled && (L.maskImg || L.maskEmpty)) {
      out = mk(tpl.W * scale, tpl.H * scale);
      const x = ctxOf(out);
      const dens = L.mask && L.mask.density !== undefined ? L.mask.density / 100 : 1;
      if (dens < 1) { x.globalAlpha = 1 - dens; x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height); x.globalAlpha = 1; }
      const im = tpl.img(L.maskImg);
      if (im && L.maskBounds) {
        const b = L.maskBounds;
        const f = L.mask && L.mask.feather ? L.mask.feather * scale : 0;
        if (f > 0.2 && 'filter' in x) x.filter = 'blur(' + f.toFixed(2) + 'px)';
        x.drawImage(im, b[0] * scale, b[1] * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
        if ('filter' in x) x.filter = 'none';
      }
    }
    tpl._maskCache.set(key, out);
    return out;
  }

  // ----------------------------------------------------------- transforms
  function homography(w, h, q) {
    /* maps (0,0)-(w,h) to quad q = [x0,y0, x1,y1, x2,y2, x3,y3]  (TL, TR, BR, BL) */
    const x0 = q[0], y0 = q[1], x1 = q[2], y1 = q[3], x2 = q[4], y2 = q[5], x3 = q[6], y3 = q[7];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, hh;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9 || Math.abs(den) < 1e-12) {
      a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; g = 0; hh = 0;
    } else {
      g = (dx3 * dy2 - dx2 * dy3) / den;
      hh = (dx1 * dy3 - dx3 * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + hh * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + hh * y3; f = y0;
    }
    return (u, v) => {
      const U = u / w, V = v / h, k = g * U + hh * V + 1;
      return [(a * U + b * V + c) / k, (d * U + e * V + f) / k];
    };
  }
  function isAffine(q) {
    return Math.abs(q[0] + q[4] - q[2] - q[6]) < 0.6 && Math.abs(q[1] + q[5] - q[3] - q[7]) < 0.6;
  }
  function drawTri(x, src, s0, s1, s2, d0, d1, d2) {
    /* affine-maps one source triangle onto one destination triangle */
    const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
    if (Math.abs(den) < 1e-9) return;
    const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
    const c = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
    const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
    const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
    const e = d0[0] - a * s0[0] - c * s0[1];
    const f = d0[1] - b * s0[0] - d * s0[1];
    /* grow the clip a touch so neighbouring triangles leave no hairline seam */
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
    const g = (p) => { const vx = p[0] - cx, vy = p[1] - cy, len = Math.hypot(vx, vy) || 1; return [p[0] + vx / len * 2.2, p[1] + vy / len * 2.2]; };
    const g0 = g(d0), g1 = g(d1), g2 = g(d2);
    x.save();
    x.beginPath(); x.moveTo(g0[0], g0[1]); x.lineTo(g1[0], g1[1]); x.lineTo(g2[0], g2[1]); x.closePath(); x.clip();
    x.setTransform(a, b, c, d, e, f);
    x.drawImage(src, 0, 0);
    x.restore();
  }
  /* draws src (any size) into the quad q (document px, already scaled) */
  function drawQuad(x, src, q) {
    const w = src.width, h = src.height;
    if (isAffine(q)) {
      x.save();
      x.setTransform((q[2] - q[0]) / w, (q[3] - q[1]) / w, (q[6] - q[0]) / h, (q[7] - q[1]) / h, q[0], q[1]);
      x.drawImage(src, 0, 0);
      x.restore();
      return;
    }
    const map = homography(w, h, q);
    const span = Math.max(Math.hypot(q[2] - q[0], q[3] - q[1]), Math.hypot(q[6] - q[0], q[7] - q[1]), Math.hypot(q[4] - q[2], q[5] - q[3]), Math.hypot(q[4] - q[6], q[5] - q[7]));
    const N = Math.max(8, Math.min(40, Math.ceil(span / 36)));
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const u0 = i / N * w, u1 = (i + 1) / N * w, v0 = j / N * h, v1 = (j + 1) / N * h;
        const p00 = map(u0, v0), p10 = map(u1, v0), p11 = map(u1, v1), p01 = map(u0, v1);
        drawTri(x, src, [u0, v0], [u1, v0], [u1, v1], p00, p10, p11);
        drawTri(x, src, [u0, v0], [u1, v1], [u0, v1], p00, p11, p01);
      }
    }
  }
  function quadOf(tpl, L, moved) {
    let q = null;
    if (L.so) q = (L.so.nonAffine && L.so.nonAffine.length === 8) ? L.so.nonAffine : L.so.transform;
    if (!q || q.length !== 8) {
      const b = L.boundsNoFx || L.bounds || [0, 0, tpl.W, tpl.H];
      q = [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]];
    }
    if (moved) q = q.map((v, i) => v + (i % 2 ? moved[1] : moved[0]));
    return q;
  }

  // ---------------------------------------------------------- design slot
  /* places an artwork inside a slot's inner canvas.
     place: { fit:'cover'|'contain', scale:1, dx:0, dy:0, rot:0, flipX:false, bg:'' }
     dx/dy are in inner-document pixels, measured from the centre. */
  function makeSlotCanvas(size, art, place, k) {
    k = k || 1;
    const p = Object.assign({ fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, flipX: false, bg: '' }, place);
    const c = mk(size.w * k, size.h * k), x = ctxOf(c);
    if (p.bg) { x.fillStyle = p.bg; x.fillRect(0, 0, c.width, c.height); }
    if (!art) return c;
    const base = p.fit === 'contain' ? Math.min(size.w / art.width, size.h / art.height)
      : Math.max(size.w / art.width, size.h / art.height);
    const s = base * (p.scale || 1) * k;
    x.translate((size.w / 2 + (p.dx || 0)) * k, (size.h / 2 + (p.dy || 0)) * k);
    if (p.rot) x.rotate(p.rot * Math.PI / 180);
    x.scale(p.flipX ? -s : s, s);
    x.drawImage(art, -art.width / 2, -art.height / 2);
    return c;
  }

  // ------------------------------------------------------ layer effects
  function fxList(L) {
    /* enabled effects of a layer, by descriptor key */
    const out = {};
    if (!L.fx || L.fxOn === false) return out;
    for (const k in L.fx) {
      const v = L.fx[k];
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (v.enabled === false || v.present === false) continue;
      if (v._obj) out[k] = v;
    }
    return out;
  }
  function solidFillOf(L) {
    const f = L.fx && L.fx.solidFill;
    if (!f || f.enabled === false) return null;
    return { color: psColor(f.color) || '#000000', opacity: pct(f.opacity, 100) / 100, mode: enumVal(f.mode) || 'normal' };
  }
  function applyRuntimeFx(tpl, L, content, scale, colorOverride) {
    /* content: full-size canvas holding the layer's own pixels. Returns a canvas. */
    const fx = fxList(L);
    let out = content;
    const sf = solidFillOf(L);
    if (sf || colorOverride) {
      const col = colorOverride || sf.color, op = sf ? sf.opacity : 1;
      const shape = clone(content), sx = ctxOf(shape);
      sx.globalCompositeOperation = 'source-in';
      sx.fillStyle = col; sx.fillRect(0, 0, shape.width, shape.height);
      out = clone(content);
      const ox = ctxOf(out);
      ox.globalAlpha = op;
      ox.globalCompositeOperation = (sf && CANVAS_BLEND[sf.mode] && sf.mode !== 'normal') ? CANVAS_BLEND[sf.mode] : 'source-over';
      ox.drawImage(shape, 0, 0);
    }
    const inner = fx.innerShadow;
    if (inner) {
      const col = psColor(inner.color) || '#000', op = pct(inner.opacity, 75) / 100;
      const ang = (pct(inner.localLightingAngle, 120)) * Math.PI / 180, dist = pct(inner.distance, 5) * scale, blur = pct(inner.blur, 5) * scale;
      const hole = mk(out.width, out.height), hx = ctxOf(hole);
      hx.fillStyle = col; hx.fillRect(0, 0, hole.width, hole.height);
      hx.globalCompositeOperation = 'destination-out';
      if ('filter' in hx) hx.filter = 'blur(' + (blur / 2).toFixed(2) + 'px)';
      hx.drawImage(content, -Math.cos(ang) * dist, Math.sin(ang) * dist);
      if ('filter' in hx) hx.filter = 'none';
      hx.globalCompositeOperation = 'destination-in';
      hx.drawImage(content, 0, 0);
      const o2 = clone(out), x2 = ctxOf(o2);
      x2.globalAlpha = op;
      x2.globalCompositeOperation = CANVAS_BLEND[enumVal(inner.mode)] || 'multiply';
      x2.drawImage(hole, 0, 0);
      out = o2;
    }
    const drop = fx.dropShadow;
    if (drop) {
      const col = psColor(drop.color) || '#000', op = pct(drop.opacity, 75) / 100;
      const ang = (pct(drop.localLightingAngle, 120)) * Math.PI / 180, dist = pct(drop.distance, 5) * scale, blur = pct(drop.blur, 5) * scale;
      const sh = mk(out.width, out.height), hx = ctxOf(sh);
      if ('filter' in hx) hx.filter = 'blur(' + (blur / 2).toFixed(2) + 'px)';
      hx.drawImage(content, Math.cos(ang) * dist, -Math.sin(ang) * dist);
      if ('filter' in hx) hx.filter = 'none';
      hx.globalCompositeOperation = 'source-in';
      hx.fillStyle = col; hx.fillRect(0, 0, sh.width, sh.height);
      const o3 = mk(out.width, out.height), x3 = ctxOf(o3);
      x3.globalAlpha = op; x3.drawImage(sh, 0, 0); x3.globalAlpha = 1;
      x3.drawImage(out, 0, 0);
      out = o3;
    }
    return out;
  }

  // -------------------------------------------------------- adjustments
  function lutIdentity() { const l = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) l[i] = i; return l; }
  function composeLut(a, b) { const o = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) o[i] = b[a[i]]; return o; }
  function channelName(ref) {
    const r = Array.isArray(ref) ? ref[0] : ref;
    return (r && (r._value || r._name)) || 'composite';
  }
  function curveLut(points) {
    const pts = points.map((p) => [pct(p.horizontal, 0), pct(p.vertical, 0)]).sort((a, b) => a[0] - b[0]);
    const lut = new Uint8ClampedArray(256), n = pts.length;
    if (!n) return lutIdentity();
    if (n === 1) { lut.fill(pts[0][1]); return lut; }
    /* monotone cubic (Fritsch-Carlson) */
    const dx = [], m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    for (let v = 0; v < 256; v++) {
      if (v <= pts[0][0]) { lut[v] = pts[0][1]; continue; }
      if (v >= pts[n - 1][0]) { lut[v] = pts[n - 1][1]; continue; }
      let i = 0; while (i < n - 2 && v > pts[i + 1][0]) i++;
      const h = dx[i], u = (v - pts[i][0]) / h, u2 = u * u, u3 = u2 * u;
      lut[v] = (2 * u3 - 3 * u2 + 1) * pts[i][1] + (u3 - 2 * u2 + u) * h * t[i] + (-2 * u3 + 3 * u2) * pts[i + 1][1] + (u3 - u2) * h * t[i + 1];
    }
    return lut;
  }
  function rgb2hsl(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hsl2rgb(h, s, l) {
    if (s === 0) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t % 1 + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
  }
  /* returns { luts:[r,g,b] } or { fn:(r,g,b)->[r,g,b] (0..255) } or null when unsupported */
  function buildAdjustment(L) {
    const a = Array.isArray(L.adj) ? L.adj[0] : L.adj;
    if (!a) return null;
    const type = a._obj;
    if (type === 'levels') {
      const luts = [lutIdentity(), lutIdentity(), lutIdentity()];
      for (const e of a.adjustment || []) {
        const inp = e.input || [0, 255], outp = e.output || [0, 255], gamma = e.gamma || 1;
        const lut = new Uint8ClampedArray(256);
        for (let v = 0; v < 256; v++) {
          let x = clamp01((v - inp[0]) / Math.max(1, inp[1] - inp[0]));
          x = Math.pow(x, 1 / gamma);
          lut[v] = outp[0] + x * (outp[1] - outp[0]);
        }
        const ch = channelName(e.channel);
        if (ch === 'composite') for (let i = 0; i < 3; i++) luts[i] = composeLut(luts[i], lut);
        else { const i = { red: 0, green: 1, grain: 1, blue: 2 }[ch]; if (i !== undefined) luts[i] = composeLut(luts[i], lut); }
      }
      return { luts };
    }
    if (type === 'curves') {
      const luts = [lutIdentity(), lutIdentity(), lutIdentity()];
      let comp = null;
      for (const e of a.adjustment || []) {
        const lut = e.mapping ? Uint8ClampedArray.from(e.mapping) : curveLut(e.curve || []);
        const ch = channelName(e.channel);
        if (ch === 'composite') comp = lut;
        else { const i = { red: 0, green: 1, grain: 1, blue: 2 }[ch]; if (i !== undefined) luts[i] = lut; }
      }
      if (comp) for (let i = 0; i < 3; i++) luts[i] = composeLut(luts[i], comp);
      return { luts };
    }
    if (type === 'invert') { const l = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) l[i] = 255 - i; return { luts: [l, l, l] }; }
    if (type === 'thresholdClassEvent') {
      const lv = a.level || 128;
      return { fn: (r, g, b) => { const v = lum(r, g, b) >= lv ? 255 : 0; return [v, v, v]; } };
    }
    if (type === 'posterization') {
      const n = Math.max(2, a.levels || 4), l = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) l[i] = Math.floor(i / 256 * n) / (n - 1) * 255;
      return { luts: [l, l, l] };
    }
    if (type === 'brightnessEvent') {
      const br = a.brightness || 0, ct = a.center || 0, l = new Uint8ClampedArray(256);
      const k = ct >= 0 ? 1 + ct / 100 : 1 + ct / 200;
      for (let i = 0; i < 256; i++) l[i] = (i + br * 0.6 - 127.5) * k + 127.5;
      return { luts: [l, l, l], approx: true };
    }
    if (type === 'exposure') {
      const ex = Math.pow(2, a.exposure || 0), off = a.offset || 0, gm = a.gammaCorrection || 1, l = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) { const lin = Math.pow(i / 255, 2.2) * ex + off; l[i] = Math.pow(clamp01(lin), 1 / (2.2 * gm)) * 255; }
      return { luts: [l, l, l], approx: true };
    }
    if (type === 'hueSaturation') {
      const e = (a.adjustment || [])[0] || {};
      const hh = (e.hue || 0) / 360, ss = (e.saturation || 0) / 100, ll = (e.lightness || 0) / 100, colorize = !!a.colorize;
      const ranged = (a.adjustment || []).length > 1;
      return {
        approx: ranged,
        fn: (r, g, b) => {
          let [h, s, l] = rgb2hsl(r / 255, g / 255, b / 255);
          if (colorize) { h = ((e.hue || 0) % 360) / 360; s = (e.saturation === undefined ? 25 : e.saturation) / 100; }
          else { h += hh; s = ss >= 0 ? s + (1 - s) * ss * s * 2 > 1 ? 1 : s * (1 + ss) > 1 ? 1 : s * (1 + ss) : s * (1 + ss); }
          let o = hsl2rgb(h, clamp01(s), l);
          if (ll > 0) o = o.map((v) => v + (1 - v) * ll); else if (ll < 0) o = o.map((v) => v * (1 + ll));
          return [o[0] * 255, o[1] * 255, o[2] * 255];
        }
      };
    }
    if (type === 'vibrance') {
      const k = 1 + ((a.saturation || 0) + (pct(a.vibrance, 0)) * 0.5) / 100;
      return { approx: true, fn: (r, g, b) => { const y = lum(r, g, b); return [y + (r - y) * k, y + (g - y) * k, y + (b - y) * k]; } };
    }
    if (type === 'blackAndWhite') {
      return { approx: true, fn: (r, g, b) => { const y = lum(r, g, b); return [y, y, y]; } };
    }
    if (type === 'channelMixer') {
      const row = (o) => (o ? [pct(o.red, 0) / 100, pct(o.grain, 0) / 100, pct(o.blue, 0) / 100, pct(o.constant, 0) * 2.55] : null);
      const R = row(a.red) || [1, 0, 0, 0], G = row(a.grain) || [0, 1, 0, 0], B = row(a.blue) || [0, 0, 1, 0];
      return { fn: (r, g, b) => [R[0] * r + R[1] * g + R[2] * b + R[3], G[0] * r + G[1] * g + G[2] * b + G[3], B[0] * r + B[1] * g + B[2] * b + B[3]] };
    }
    if (type === 'photoFilter') {
      const c = hexToRgb(psColor(a.color) || '#ec8a00'), d = pct(a.density, 25) / 100;
      return { approx: true, fn: (r, g, b) => [r * (1 - d) + r * c[0] / 255 * d, g * (1 - d) + g * c[1] / 255 * d, b * (1 - d) + b * c[2] / 255 * d] };
    }
    return null;
  }
  function applyAdjustment(tpl, L, target, scale, opacity) {
    const adj = buildAdjustment(L);
    if (!adj) return false;
    const x = ctxOf(target), w = target.width, h = target.height;
    const id = x.getImageData(0, 0, w, h), d = id.data;
    const mc = maskCanvas(tpl, L, scale);
    const md = mc ? ctxOf(mc).getImageData(0, 0, w, h).data : null;
    const luts = adj.luts, fn = adj.fn;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const k = opacity * (md ? md[i + 3] / 255 : 1);
      if (k <= 0) continue;
      let r, g, b;
      if (luts) { r = luts[0][d[i]]; g = luts[1][d[i + 1]]; b = luts[2][d[i + 2]]; }
      else { const o = fn(d[i], d[i + 1], d[i + 2]); r = o[0]; g = o[1]; b = o[2]; }
      if (k >= 1) { d[i] = r; d[i + 1] = g; d[i + 2] = b; }
      else { d[i] += (r - d[i]) * k; d[i + 1] += (g - d[i + 1]) * k; d[i + 2] += (b - d[i + 2]) * k; }
    }
    x.putImageData(id, 0, 0);
    return true;
  }

  // ---------------------------------------------------------- compositing
  /* draws src over dst with a Photoshop blend mode and opacity */
  function composite(dst, src, mode, opacity, dx, dy, dw, dh) {
    const x = ctxOf(dst);
    const full = dx === undefined;
    if (CANVAS_BLEND[mode] || (!JS_BLEND[mode] && !WHOLE_PIXEL_BLEND[mode])) {
      x.globalAlpha = opacity;
      x.globalCompositeOperation = CANVAS_BLEND[mode] || 'source-over';
      if (full) x.drawImage(src, 0, 0); else x.drawImage(src, dx, dy, dw, dh);
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      return;
    }
    let s = src;
    if (!full || src.width !== dst.width || src.height !== dst.height) {
      s = mk(dst.width, dst.height);
      if (full) ctxOf(s).drawImage(src, 0, 0); else ctxOf(s).drawImage(src, dx, dy, dw, dh);
    }
    const w = dst.width, h = dst.height;
    const bi = x.getImageData(0, 0, w, h), bd = bi.data, sd = ctxOf(s).getImageData(0, 0, w, h).data;
    const f = JS_BLEND[mode], darker = mode === 'darkerColor';
    for (let i = 0; i < bd.length; i += 4) {
      const as = sd[i + 3] / 255 * opacity;
      if (as <= 0) continue;
      const ab = bd[i + 3] / 255;
      const cs = [sd[i] / 255, sd[i + 1] / 255, sd[i + 2] / 255], cb = [bd[i] / 255, bd[i + 1] / 255, bd[i + 2] / 255];
      let B;
      if (f) B = [f(cb[0], cs[0]), f(cb[1], cs[1]), f(cb[2], cs[2])];
      else { const ls = lum(cs[0], cs[1], cs[2]), lb = lum(cb[0], cb[1], cb[2]); B = (darker ? ls < lb : ls > lb) ? cs : cb; }
      const ao = as + ab * (1 - as);
      for (let c = 0; c < 3; c++) {
        const co = (1 - ab) * cs[c] + ab * B[c];
        bd[i + c] = (as * co + (1 - as) * ab * cb[c]) / ao * 255;
      }
      bd[i + 3] = ao * 255;
    }
    x.putImageData(bi, 0, 0);
  }

  // -------------------------------------------------------------- render
  /* state: {
       vis:   { layerId: bool }      visibility of this view (falls back to the layer's own)
       moved: { layerId: [dx,dy] }   layer offsets of this view
       look:  { layerId: [opacity, fxVisible] }
       slots: { soKey: canvas }      artwork already placed in each design slot's inner canvas
       colors:{ layerId: '#hex' }    colour-overlay overrides
     }
     opts: { scale: 1 } */
  function render(tpl, state, opts) {
    const scale = (opts && opts.scale) || 1;
    const W = Math.round(tpl.W * scale), H = Math.round(tpl.H * scale);
    const env = {
      tpl, scale, W, H,
      vis: state.vis || {}, moved: state.moved || {}, look: state.look || {},
      slots: state.slots || {}, colors: state.colors || {},
      cache: state.cache || null, stats: { layers: 0, skipped: [] }
    };
    const out = mk(W, H);
    renderList(tpl.root, out, env);
    out.stats = env.stats;
    return out;
  }
  function visible(env, L) {
    const v = env.vis[L.id];
    return v === undefined ? L.visible !== false : !!v;
  }
  function opacityOf(env, L) {
    const lk = env.look[L.id];
    return (lk ? lk[0] : (L.opacity === undefined ? 100 : L.opacity)) / 100;
  }
  function renderList(ids, target, env) {
    let i = ids.length - 1;
    while (i >= 0) {
      const L = env.tpl.layer(ids[i]);
      let j = i - 1;
      const clips = [];
      while (j >= 0) { const c = env.tpl.layer(ids[j]); if (c && c.clip) { clips.push(c); j--; } else break; }
      if (L && visible(env, L)) {
        if (clips.length) drawClipGroup(L, clips, target, env);
        else drawLayer(L, target, env);
      }
      i = j;
    }
  }
  /* the layer's own pixels as a full-size canvas (no opacity, no blend) */
  function layerContent(L, env) {
    const { tpl, scale, W, H } = env;
    const mv = env.moved[L.id];
    const ox = mv ? mv[0] : 0, oy = mv ? mv[1] : 0;
    if (L.kind === 'group') {
      const buf = mk(W, H);
      renderList(L.children || [], buf, env);
      const mc = maskCanvas(tpl, L, scale);
      if (mc) { const x = ctxOf(buf); x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0); }
      return buf;
    }
    const slot = L.so && L.so.key && env.slots[L.so.key];
    const override = env.colors[L.id];
    if (slot) {
      const ck = env.cache ? 'slot:' + L.id + ':' + scale + ':' + (slot._v || 0) + ':' + ox + ',' + oy + ':' + (override || '') : null;
      if (ck && env.cache.has(ck)) return env.cache.get(ck);
      let buf = mk(W, H);
      const x = ctxOf(buf);
      drawQuad(x, slot, quadOf(tpl, L, mv).map((v) => v * scale));
      const mc = maskCanvas(tpl, L, scale);
      if (mc) { x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0); x.globalCompositeOperation = 'source-over'; }
      if (L.fx && L.fxOn !== false) buf = applyRuntimeFx(tpl, L, buf, scale, override);
      if (ck) env.cache.set(ck, buf);
      return buf;
    }
    const lk = env.look[L.id];
    const fxHidden = lk && lk[1] === 0;
    const buf = mk(W, H), x = ctxOf(buf);
    if ((override || fxHidden) && L.raw && L.rawBounds) {
      const im = tpl.img(L.raw), b = L.rawBounds;
      if (im) {
        x.globalAlpha = (L.fill === undefined ? 100 : L.fill) / 100;
        x.drawImage(im, (b[0] + ox) * scale, (b[1] + oy) * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
        x.globalAlpha = 1;
        if (override && !fxHidden) {
          /* colour overlay ignores fill opacity: it covers the layer's full shape */
          const shape = mk(W, H), sx = ctxOf(shape);
          sx.drawImage(im, (b[0] + ox) * scale, (b[1] + oy) * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
          sx.globalCompositeOperation = 'source-in'; sx.fillStyle = override; sx.fillRect(0, 0, W, H);
          const sf = solidFillOf(L);
          x.globalAlpha = sf ? sf.opacity : 1;
          x.drawImage(shape, 0, 0);
          x.globalAlpha = 1;
        }
      }
      return buf;
    }
    const im = tpl.img(L.img), b = L.imgBounds;
    if (im && b) x.drawImage(im, (b[0] + ox) * scale, (b[1] + oy) * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
    return buf;
  }
  function isSimpleLeaf(L, env) {
    if (L.kind === 'group' || L.kind === 'adjustment') return false;
    if (L.so && L.so.key && env.slots[L.so.key]) return false;
    if (env.colors[L.id]) return false;
    const lk = env.look[L.id];
    if (lk && lk[1] === 0) return false;
    return true;
  }
  function drawLayer(L, target, env) {
    const { tpl, scale } = env;
    const op = opacityOf(env, L);
    if (op <= 0) return;
    env.stats.layers++;
    if (L.kind === 'adjustment') {
      if (!applyAdjustment(tpl, L, target, scale, op)) env.stats.skipped.push(L.id);
      return;
    }
    if (L.kind === 'group') {
      const mc = maskCanvas(tpl, L, scale);
      if (L.maskEmpty && L.mask && L.mask.enabled !== false) return;
      if (L.blend === 'passThrough') {
        if (op >= 1 && !mc) { renderList(L.children || [], target, env); return; }
        /* pass-through with opacity or a mask: blend between the backdrop and the result */
        const b1 = clone(target);
        renderList(L.children || [], b1, env);
        if (mc) { const x = ctxOf(b1); x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0); }
        composite(target, b1, 'normal', op);
        return;
      }
      composite(target, layerContent(L, env), L.blend, op);
      return;
    }
    if (isSimpleLeaf(L, env) && (CANVAS_BLEND[L.blend] || (!JS_BLEND[L.blend] && !WHOLE_PIXEL_BLEND[L.blend]))) {
      const im = tpl.img(L.img), b = L.imgBounds;
      if (!im || !b) return;
      const mv = env.moved[L.id], ox = mv ? mv[0] : 0, oy = mv ? mv[1] : 0;
      composite(target, im, L.blend, op, (b[0] + ox) * scale, (b[1] + oy) * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
      return;
    }
    composite(target, layerContent(L, env), L.blend, op);
  }
  /* blending a clipped layer can only add alpha at soft edges: put the base alpha back */
  function copyAlpha(buf, shape) {
    const w = buf.width, h = buf.height, x = ctxOf(buf);
    const bi = x.getImageData(0, 0, w, h), bd = bi.data, sd = ctxOf(shape).getImageData(0, 0, w, h).data;
    for (let i = 3; i < bd.length; i += 4) bd[i] = sd[i];
    x.putImageData(bi, 0, 0);
  }
  /* base layer + the layers clipped to it (Photoshop "clipping mask") */
  function drawClipGroup(base, clips, target, env) {
    const { tpl, scale } = env;
    const op = opacityOf(env, base);
    if (op <= 0) return;
    env.stats.layers++;
    if (base.kind === 'adjustment') { drawLayer(base, target, env); return; }
    const shape = layerContent(base, env);
    const buf = clone(shape);
    let grew = false;
    for (const c of clips) {
      if (!visible(env, c)) continue;
      const cop = opacityOf(env, c);
      if (cop <= 0) continue;
      env.stats.layers++;
      if (c.kind === 'adjustment') { if (!applyAdjustment(tpl, c, buf, scale, cop)) env.stats.skipped.push(c.id); continue; }
      const mode = c.blend === 'passThrough' ? 'normal' : c.blend;
      if (mode === 'normal' || mode === 'dissolve') {
        /* source-atop keeps the base alpha exactly */
        const bx = ctxOf(buf);
        bx.globalAlpha = cop; bx.globalCompositeOperation = 'source-atop';
        if (isSimpleLeaf(c, env) && tpl.img(c.img) && c.imgBounds) {
          const b = c.imgBounds, mv = env.moved[c.id], ox = mv ? mv[0] : 0, oy = mv ? mv[1] : 0;
          bx.drawImage(tpl.img(c.img), (b[0] + ox) * scale, (b[1] + oy) * scale, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
        } else bx.drawImage(layerContent(c, env), 0, 0);
        bx.globalAlpha = 1; bx.globalCompositeOperation = 'source-over';
        continue;
      }
      const content = clone(layerContent(c, env));
      const cx = ctxOf(content);
      cx.globalCompositeOperation = 'destination-in';
      cx.drawImage(shape, 0, 0);
      composite(buf, content, mode, cop);
      grew = true;
    }
    if (grew) copyAlpha(buf, shape);
    composite(target, buf, base.blend === 'passThrough' ? 'normal' : base.blend, op);
  }

  // -------------------------------------------------------------- health
  /* what this template uses that the engine cannot reproduce exactly */
  function inspect(tpl, slotKeys) {
    const issues = [];
    const slots = new Set(slotKeys || []);
    const add = (level, layer, msg) => issues.push({ level, layer: layer ? layer.id : 0, name: layer ? layer.name : '', msg });
    for (const e of tpl.m.errors || []) add('error', tpl.layer(e.layer), 'Extract: ' + e.msg);
    for (const e of tpl.m.warnings || []) add('warn', tpl.layer(e.layer), 'Extract: ' + e.msg);
    for (const L of tpl.m.layers) {
      if (L.kind === 'adjustment') {
        const a = buildAdjustment(L);
        const type = (Array.isArray(L.adj) ? L.adj[0] : L.adj || {})._obj || 'unknown';
        if (!a) add('warn', L, 'Adjustment "' + type + '" is not supported and is skipped.');
        else if (a.approx) add('info', L, 'Adjustment "' + type + '" is approximated.');
      }
      if (L.blend === 'dissolve') add('info', L, 'Dissolve blend is drawn as Normal.');
      if (L.so) {
        const isSlot = slots.has(L.so.key);
        const w = L.so.warp, style = w && enumVal(w.warpStyle);
        if (isSlot && style && style !== 'warpNone') add('warn', L, 'Smart object uses a warp. The design is placed without the warp.');
        if (isSlot && L.so.filters) add('warn', L, 'Smart filters on a design slot are not applied.');
        if (isSlot) {
          const fx = Object.keys(fxList(L)).filter((k) => !['solidFill', 'innerShadow', 'dropShadow'].includes(k));
          if (fx.length) add('warn', L, 'Effects not applied on the design slot: ' + fx.join(', ') + '.');
        }
      }
      if (L.kind === 'group' && L.vmask && !L.maskImg) add('warn', L, 'Vector mask on a group is not exported.');
      if (L.kind === 'video' || L.kind === '3d') add('warn', L, 'Layer type "' + L.kind + '" is drawn as a flat image.');
    }
    if (tpl.m.doc && tpl.m.doc.mode && !/RGB/i.test(tpl.m.doc.mode)) add('warn', null, 'Document mode is ' + tpl.m.doc.mode + ', colours can shift.');
    return issues;
  }

  // ---------------------------------------------------------------- diff
  /* compares a render with Photoshop's own render of the same view */
  function diff(canvas, ref, withMap) {
    const w = canvas.width, h = canvas.height;
    const a = ctxOf(canvas).getImageData(0, 0, w, h).data;
    const rc = mk(w, h); ctxOf(rc).drawImage(ref, 0, 0, w, h);
    const b = ctxOf(rc).getImageData(0, 0, w, h).data;
    let sum = 0, over = 0, max = 0;
    const map = withMap ? mk(w, h) : null, mi = map ? ctxOf(map).createImageData(w, h) : null;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      sum += d; if (d > 12) over++; if (d > max) max = d;
      if (mi) { const v = Math.min(255, d * 4); mi.data[i] = 255; mi.data[i + 1] = 60; mi.data[i + 2] = 120; mi.data[i + 3] = v; }
    }
    if (map) ctxOf(map).putImageData(mi, 0, 0);
    const n = a.length / 4;
    return { mean: sum / n, overPct: over / n * 100, max, match: Math.max(0, 100 - over / n * 100), map };
  }

  // -------------------------------------------------------------- export
  function toBlob(canvas, type, q) {
    if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: q });
    return new Promise((res) => canvas.toBlob(res, type, q));
  }
  /* encodes to WebP (or JPEG where WebP encoding is missing) aiming at a file-size window */
  async function encodeForStore(canvas, opt) {
    const o = Object.assign({ maxWidth: 1080, minKB: 100, maxKB: 120, type: 'image/webp' }, opt);
    let c = canvas;
    if (c.width > o.maxWidth) {
      const k = o.maxWidth / c.width, n = mk(o.maxWidth, c.height * k);
      ctxOf(n).drawImage(c, 0, 0, n.width, n.height); c = n;
    }
    let type = o.type;
    let probe = await toBlob(c, type, 0.8);
    if (!probe || probe.type !== type) { type = 'image/jpeg'; probe = await toBlob(c, type, 0.8); }
    let lo = 0.3, hi = 0.98, best = probe, bestQ = 0.8;
    const top = await toBlob(c, type, hi);
    if (top.size <= o.maxKB * 1024) return { blob: top, type, quality: hi, width: c.width, height: c.height };
    for (let i = 0; i < 9; i++) {
      const q = (lo + hi) / 2, b = await toBlob(c, type, q), kb = b.size / 1024;
      if (kb > o.maxKB) hi = q;
      else { best = b; bestQ = q; if (kb >= o.minKB) break; lo = q; }
    }
    if (best.size > o.maxKB * 1024) { best = await toBlob(c, type, lo); bestQ = lo; }
    return { blob: best, type, quality: bestQ, width: c.width, height: c.height };
  }
  /* stamps a print resolution into a JPEG made by canvas (JFIF density) */
  async function jpegWithDpi(blob, dpi) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[3] === 0xe0 &&
      buf[6] === 0x4a && buf[7] === 0x46 && buf[8] === 0x49 && buf[9] === 0x46) {
      buf[13] = 1; buf[14] = (dpi >> 8) & 255; buf[15] = dpi & 255; buf[16] = (dpi >> 8) & 255; buf[17] = dpi & 255;
    }
    return new Blob([buf], { type: 'image/jpeg' });
  }

  root.GRLEngine = {
    Template, render, makeSlotCanvas, inspect, diff, encodeForStore, jpegWithDpi, toBlob, mk, ctxOf, clone,
    psColor, hexToRgb, rgbToHex, solidFillOf, fxList, buildAdjustment, drawQuad, quadOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
