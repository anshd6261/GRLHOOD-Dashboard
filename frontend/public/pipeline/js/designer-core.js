/* GRLHOOD Pipeline — the GRL® Case Designer core, generated from the storefront Designer
   (cr/grl-creator.src.js) with its server calls handed to the host (js/app-designer.js):
   light, frame, mark, extra tabs, case switching. Edit the host, not this file, where you can. */
(function(){
'use strict';
if(window.GRLDesignerCore) return;
var D = document, W = window, CC = null, API = '';
var SW = 2000, SH = 3478, DEF_BG = '#3b3b40', TS = 300, LH = 420;
var MARK = { w: 0.09, cx: 0.492, cy: 0.881 };
var FULL = { x:0, y:0, w:1, h:1 };
var FIN0 = { bri:0, con:0, hi:0, sh:0, blk:0, sat:0, hue:0, warm:0, grain:0, bloom:0 };

/* ------------------------------------------------------------ small tools */
function el(tag, cls, html){ var e = D.createElement(tag); if(cls) e.className = cls; if(html != null) e.innerHTML = html; return e; }
function cv(w, h){ var c = D.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function clamp(v, a, b){ return v < a ? a : v > b ? b : v; }
function uid(){ return 'l' + Math.random().toString(36).slice(2, 9); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]; }); }
function b64(blob){ return new Promise(function(r){ var f = new FileReader(); f.onload = function(){ r(f.result); }; f.readAsDataURL(blob); }); }
function on(e, t, f, o){ e.addEventListener(t, f, o); }
var ICON = {
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo:'<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  up:'<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  crop:'<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
  flip:'<path d="M12 3v18"/><path d="M8 7 3 12l5 5V7z"/><path d="m16 7 5 5-5 5V7z"/>',
  dup:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 8V6a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h2"/>',
  trash:'<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  fill:'<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff:'<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4.4-1"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  grip:'<path d="M5 9h14M5 15h14"/>',
  chev:'<path d="m6 15 6-6 6 6"/>',
  back:'<path d="m14 6-6 6 6 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  center:'<path d="M12 3v18"/><rect x="5" y="8" width="14" height="8" rx="2"/>',
  rot:'<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
  none:'<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>',
  phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.5 5.5h3"/>',
  grid:'<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'
};
function ic(n){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[n] + '</svg>'; }

/* ------------------------------------------------------------------ state */
var doc = blank(), assets = {}, aseq = 0, byUrl = {};
var sel = null, hist = [], hi = -1, tab = 'photos', ui = null, isOpen = false;
var V = null, KEY = '', T = null, M = null, crop = null, z = 1, MASKS = null, picX = 0, picY = 0, stW = 0, stH = 0;
var rev = 0, frameRev = -1, frameFull = false, frameOk = false, gest = false, sliding = false;
var markImg = null, LT = null;
var LIB = null, libP = null, F = { st:{ k:'', g:'', q:'' }, bg:{ k:'', g:'', q:'' } }, draft = '', openSet = null, finTool = 'bri', cropping = null;
function blank(){ return { bg:{ color: DEF_BG, a: null }, layers: [], fin: Object.assign({}, FIN0) }; }
function finOn(){ for(var k in doc.fin){ if(doc.fin[k]) return true; } return false; }
function isBgL(L){ return !!(L && L.bgl); }
function hasBgL(){ return doc.layers.some(isBgL); }
function isEmpty(){ return !doc.layers.length && !doc.bg.a && doc.bg.color === DEF_BG && !finOn(); }
function count(t){ return doc.layers.filter(function(L){ return L.t === t; }).length; }

/* fonts come from the library file; one plain face stands in until it has loaded */
var FONTS = { sys:{ n:'Plain', css:'"DM Sans",-apple-system,"Helvetica Neue",Arial,sans-serif', wt:600 } };
var FONT_ORDER = ['sys'];
function fontCss(id, px){ var f = FONTS[id] || FONTS.sys; return (f.st ? f.st + ' ' : '') + (f.wt || 400) + ' ' + px + 'px ' + f.css; }
function ensureFont(id){
  var f = FONTS[id]; if(!f || !f.u || f.ok) return Promise.resolve();
  if(f.p) return f.p;
  try{
    var ff = new FontFace('gcrf-' + id, 'url("' + f.u + '")', { weight: String(f.wt || 400), style: f.st || 'normal' });
    f.p = ff.load().then(function(x){ D.fonts.add(x); f.ok = 1; var used = false; doc.layers.forEach(function(L){ if(L.font === id){ L._k = ''; used = true; } }); if(used && isOpen){ settle(60); placeSel(); } }, function(){ f.p = null; });
  }catch(e){ f.p = Promise.resolve(); }
  return f.p;
}

/* ----------------------------------------------------------------- images */
function addAsset(img, w, h, extra){ var id = 'a' + (++aseq); assets[id] = Object.assign({ img: img, w: w, h: h }, extra || {}); return id; }
function loadUrl(url, extra){
  if(byUrl[url]) return byUrl[url];
  return byUrl[url] = new Promise(function(res, rej){
    var i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
    i.onload = function(){ res(addAsset(i, i.naturalWidth, i.naturalHeight, Object.assign({ src: url, thumb: url }, extra || {}))); };
    i.onerror = function(){ delete byUrl[url]; rej(new Error('image')); };
    i.src = url;
  });
}
function readPhoto(f){
  return new Promise(function(res, rej){
    var u = URL.createObjectURL(f), i = new Image();
    i.onload = function(){
      var k = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k);
      var c = cv(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, w, h);
      URL.revokeObjectURL(u);
      var keepAlpha = /png|webp|gif/.test(f.type);
      c.toBlob(function(b){
        if(!b) return rej(new Error('encode'));
        var i2 = new Image();
        i2.onload = function(){ res(addAsset(i2, w, h, { thumb: i2.src })); };
        i2.onerror = function(){ rej(new Error('decode')); };
        i2.src = URL.createObjectURL(b);
      }, keepAlpha ? 'image/png' : 'image/jpeg', 0.92);
    };
    i.onerror = function(){ URL.revokeObjectURL(u); rej(new Error('open')); };
    i.src = u;
  });
}
/* a sticker in another colour: its hue turned, kept for as long as it is used */
var tintKeys = [], tintMap = {};
function tinted(aid, hue, lim){
  var a = assets[aid]; if(!a) return null;
  hue = Math.round(hue || 0); if(!hue) return a.img;
  var key = aid + '|' + hue + '|' + (lim || 0); if(tintMap[key]) return tintMap[key];
  var sc = lim ? Math.min(1, lim / Math.max(a.w, a.h)) : 1, w = Math.max(1, Math.round(a.w * sc)), h = Math.max(1, Math.round(a.h * sc));
  var c = cv(w, h), g = c.getContext('2d', { willReadFrequently: true });
  try{
    g.drawImage(a.img, 0, 0, w, h);
    var im = g.getImageData(0, 0, w, h), d = im.data, ang = hue / 180 * Math.PI, cs = Math.cos(ang), sn = Math.sin(ang);
    var m0 = .213 + cs*.787 - sn*.213, m1 = .715 - cs*.715 - sn*.715, m2 = .072 - cs*.072 + sn*.928;
    var m3 = .213 - cs*.213 + sn*.143, m4 = .715 + cs*.285 + sn*.140, m5 = .072 - cs*.072 - sn*.283;
    var m6 = .213 - cs*.213 - sn*.787, m7 = .715 - cs*.715 + sn*.715, m8 = .072 + cs*.928 + sn*.072;
    for(var i = 0; i < d.length; i += 4){
      if(!d[i+3]) continue;
      var r = d[i], g2 = d[i+1], b = d[i+2];
      var r2 = r*m0 + g2*m1 + b*m2, g3 = r*m3 + g2*m4 + b*m5, b2 = r*m6 + g2*m7 + b*m8;
      d[i] = r2 < 0 ? 0 : r2 > 255 ? 255 : r2; d[i+1] = g3 < 0 ? 0 : g3 > 255 ? 255 : g3; d[i+2] = b2 < 0 ? 0 : b2 > 255 ? 255 : b2;
    }
    g.putImageData(im, 0, 0);
  }catch(e){ return a.img; }
  tintMap[key] = c; tintKeys.push(key);
  if(tintKeys.length > 28){ delete tintMap[tintKeys.shift()]; }
  return c;
}

/* --------------------------------------------------------- layer geometry */
var mc = cv(4, 4).getContext('2d');
function letterAsset(L, ch){
  var set = LIB && (LIB.letters || []).filter(function(s){ return s.i === L.set; })[0]; if(!set) return null;
  var u = set.ch[ch] || set.ch[ch.toUpperCase()] || set.ch[ch.toLowerCase()]; if(!u) return null;
  var id = byUrl['#' + u]; if(id) return assets[id] ? id : null;
  if(!byUrl[u]) loadUrl(u).then(function(aid){ byUrl['#' + u] = aid; L._k = ''; if(isOpen){ settle(120); placeSel(); } }, function(){});
  return null;
}
function base(L){
  var a;
  if(L.t === 'photo'){ a = assets[L.a]; if(!a) return null; var c = L.crop || FULL; return { w: a.w * c.w, h: a.h * c.h }; }
  if(L.t === 'sticker'){ a = assets[L.a]; return a ? { w: a.w, h: a.h } : null; }
  if(L.t === 'text'){
    var key = L.text + '|' + L.font; if(L._k === key && L._b) return L._b;
    mc.font = fontCss(L.font, TS);
    var lines = String(L.text || ' ').split('\n'), w = 1;
    lines.forEach(function(t){ w = Math.max(w, mc.measureText(t || ' ').width); });
    L._lines = lines; L._k = key; L._b = { w: w + TS * 0.2, h: lines.length * TS * 1.2 + TS * 0.1 };
    return L._b;
  }
  if(L.t === 'letters'){
    var k2 = L.text + '|' + L.set; if(L._k === k2 && L._b) return L._b;
    var x = 0, run = [], gap = LH * 0.03, str = String(L.text || ''), miss = false;
    for(var i = 0; i < str.length; i++){
      var ch = str.charAt(i);
      if(ch === ' '){ x += LH * 0.34; continue; }
      var id = letterAsset(L, ch);
      if(!id){ miss = true; continue; }
      var la = assets[id], lw = la.w * LH / la.h; run.push({ id: id, x: x, w: lw }); x += lw + gap;
    }
    L._run = run; L._b = { w: Math.max(LH * 0.4, x - gap), h: LH }; L._k = miss ? '' : k2;
    if(!miss && L._fit){ L._fit = 0; L.s = Math.min(SW * 0.7 / L._b.w, SH * 0.16 / LH); }
    return L._b;
  }
  return null;
}
function drawLayer(g, L, k, fast){
  if(L.hid) return; var b = base(L); if(!b) return;
  g.save();
  g.translate(L.x * k, L.y * k); g.rotate(L.r || 0); g.scale((L.fx ? -1 : 1) * L.s * k, L.s * k);
  g.globalAlpha = L.o == null ? 1 : L.o;
  if(L.bm) g.globalCompositeOperation = L.bm;
  if(L.t === 'photo'){
    var a = assets[L.a], c = L.crop || FULL;
    g.drawImage(a.img, c.x * a.w, c.y * a.h, c.w * a.w, c.h * a.h, -b.w / 2, -b.h / 2, b.w, b.h);
  } else if(L.t === 'sticker'){
    var im = tinted(L.a, L.hue, fast ? 360 : 0); if(im) g.drawImage(im, -b.w / 2, -b.h / 2, b.w, b.h);
  } else if(L.t === 'text'){
    g.font = fontCss(L.font, TS); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = L.color || '#fff';
    var n = L._lines.length;
    L._lines.forEach(function(t, i){ g.fillText(t, 0, (i - (n - 1) / 2) * TS * 1.2); });
  } else if(L.t === 'letters'){
    (L._run || []).forEach(function(r){ var li = tinted(r.id, L.hue, fast ? 240 : 0); if(li) g.drawImage(li, -b.w / 2 + r.x, -b.h / 2, r.w, LH); });
  }
  g.restore();
}

/* the picture tools of the Final touches tab, on a finished picture. Each one behaves the
   way it does in a photo editor: exposure and warmth work on light itself, contrast is an
   S-curve that leaves pure black and pure white where they are, highlights and shadows
   move only their own end of the picture and keep its colour, blacks move the black point. */
var LIN = null, SRGB = null;
function tone(){
  if(LIN) return;
  LIN = new Float32Array(256); SRGB = new Uint8ClampedArray(4096);
  for(var i = 0; i < 256; i++){ var c = i / 255; LIN[i] = c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); }
  for(var j = 0; j < 4096; j++){ var l = j / 4095; SRGB[j] = Math.round(255 * (l <= .0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - .055)); }
}
function adjust(src, A){
  tone();
  var w = src.width, hh = src.height, c = cv(w, hh), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0);
  var im = g.getImageData(0, 0, w, hh), d = im.data, i, x;
  /* exposure (up to 1.6 stops either way) and warmth, as gains on linear light */
  var ev = Math.pow(2, A.bri / 100 * 1.6), wm = A.warm / 100, gr = 1 + wm * .22, gb = 1 - wm * .22, nrm = 1 / (.2126 * gr + .7152 + .0722 * gb);
  var gains = [ev * gr * nrm, ev * nrm, ev * gb * nrm], light = A.bri || A.warm, LR = null, LG = null, LB = null;
  if(light){
    var lut = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
    for(i = 0; i < 256; i++){ for(var ch = 0; ch < 3; ch++){ x = LIN[i] * gains[ch]; lut[ch][i] = SRGB[x >= 1 ? 4095 : Math.round(x * 4095)]; } }
    LR = lut[0]; LG = lut[1]; LB = lut[2];
  }
  /* highlights and shadows scale a pixel by how bright it is; blacks lift or sink the floor */
  var hs = A.hi || A.sh, MUL = null, ADD = null;
  if(hs || A.blk){
    MUL = new Float32Array(256); ADD = new Float32Array(256);
    for(i = 0; i < 256; i++){
      var y = i / 255, dy = (A.hi / 100) * .30 * y * y * (1.25 - .25 * y) + (A.sh / 100) * .34 * 1.9 * Math.sqrt(y) * (1 - y) * (1 - y);
      MUL[i] = y > .004 ? Math.max(0, (y + dy) / y) : 1;
      ADD[i] = (A.blk / 100) * 46 * Math.pow(1 - y, 4);
    }
  }
  /* contrast: an S-curve (or its mirror) pinned at 0 and 255 */
  var CON = null;
  if(A.con){
    CON = new Uint8ClampedArray(256); var k = A.con / 100, a = k > 0 ? k : k * .55, p = 2.4;
    for(i = 0; i < 256; i++){ x = i / 255; var sx = x < .5 ? .5 * Math.pow(2 * x, p) : 1 - .5 * Math.pow(2 * (1 - x), p); CON[i] = Math.round(255 * (x + a * (sx - x))); }
  }
  var sat = 1 + A.sat / 100, ang = A.hue / 180 * Math.PI, cs = Math.cos(ang), sn = Math.sin(ang);
  var m0 = .213 + cs*.787 - sn*.213, m1 = .715 - cs*.715 - sn*.715, m2 = .072 - cs*.072 + sn*.928;
  var m3 = .213 - cs*.213 + sn*.143, m4 = .715 + cs*.285 + sn*.140, m5 = .072 - cs*.072 - sn*.283;
  var m6 = .213 - cs*.213 - sn*.787, m7 = .715 - cs*.715 + sn*.715, m8 = .072 + cs*.928 + sn*.072;
  var grain = A.grain / 100 * 30, seed = 1234567;
  for(i = 0; i < d.length; i += 4){
    var r = d[i], g2 = d[i+1], b = d[i+2], L, q;
    if(light){ r = LR[r]; g2 = LG[g2]; b = LB[b]; }
    if(MUL){
      L = (r * .299 + g2 * .587 + b * .114) | 0; if(L > 255) L = 255;
      q = MUL[L]; var ad = ADD[L]; r = r * q + ad; g2 = g2 * q + ad; b = b * q + ad;
    }
    if(CON){ r = CON[r < 0 ? 0 : r > 255 ? 255 : r | 0]; g2 = CON[g2 < 0 ? 0 : g2 > 255 ? 255 : g2 | 0]; b = CON[b < 0 ? 0 : b > 255 ? 255 : b | 0]; }
    if(ang){ var r2 = r*m0 + g2*m1 + b*m2, g3 = r*m3 + g2*m4 + b*m5, b2 = r*m6 + g2*m7 + b*m8; r = r2; g2 = g3; b = b2; }
    if(sat !== 1){ L = r * .299 + g2 * .587 + b * .114; r = L + (r - L) * sat; g2 = L + (g2 - L) * sat; b = L + (b - L) * sat; }
    if(grain){
      /* film grain: one grey speck per pixel, strongest in the middle tones */
      seed = (seed * 1103515245 + 12345) & 0x7fffffff; var n1 = seed / 0x7fffffff;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff; var n2 = seed / 0x7fffffff;
      L = (r * .299 + g2 * .587 + b * .114) / 255; if(L < 0) L = 0; else if(L > 1) L = 1;
      q = (n1 + n2 - 1) * grain * (.35 + 2.6 * L * (1 - L)); r += q; g2 += q; b += q;
    }
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r; d[i+1] = g2 < 0 ? 0 : g2 > 255 ? 255 : g2; d[i+2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  g.putImageData(im, 0, 0);
  if(A.bloom){
    /* bloom: the bright parts, blurred wide and laid back over the picture as light */
    var sw = Math.max(8, Math.round(w / 14)), shh = Math.max(8, Math.round(hh / 14)), s1 = cv(sw, shh);
    var q2 = s1.getContext('2d', { willReadFrequently: true }); q2.imageSmoothingQuality = 'high'; q2.drawImage(c, 0, 0, sw, shh);
    var sm = q2.getImageData(0, 0, sw, shh), sd = sm.data;
    for(var j = 0; j < sd.length; j += 4){ var v = sd[j]*.299 + sd[j+1]*.587 + sd[j+2]*.114, f = v > 150 ? (v-150)/105 : 0; sd[j] *= f; sd[j+1] *= f; sd[j+2] *= f; }
    q2.putImageData(sm, 0, 0);
    var s2 = cv(Math.max(4, sw >> 1), Math.max(4, shh >> 1)), q3 = s2.getContext('2d'); q3.imageSmoothingQuality = 'high'; q3.drawImage(s1, 0, 0, s2.width, s2.height);
    g.save(); g.globalCompositeOperation = 'screen'; g.imageSmoothingQuality = 'high';
    g.globalAlpha = Math.min(1, A.bloom / 100 * .7); g.drawImage(s1, 0, 0, w, hh);
    g.globalAlpha = Math.min(1, A.bloom / 100 * .5); g.drawImage(s2, 0, 0, w, hh);
    g.restore();
  }
  return c;
}

/* the whole design, flat, at any width: case colour, background, layers, final touches, GRL mark */
function render(wpx, o){
  o = o || {};
  var k = wpx / SW, c = cv(wpx, wpx * SH / SW), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = doc.bg.color || DEF_BG; g.fillRect(0, 0, c.width, c.height);
  var ba = doc.bg.a && assets[doc.bg.a];
  if(ba){ var bk = Math.max(c.width / ba.w, c.height / ba.h); g.drawImage(ba.img, (c.width - ba.w * bk) / 2, (c.height - ba.h * bk) / 2, ba.w * bk, ba.h * bk); }
  doc.layers.forEach(function(L){ drawLayer(g, L, k, o.fast); });
  if(finOn()){ c = adjust(c, doc.fin); g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; }
  if(CC && CC.drawMark){ CC.drawMark(g, k, SW, SH, o); }
  else if(markImg){
    var mw = MARK.w * SW * k, mh = mw * markImg.height / markImg.width;
    g.drawImage(markImg, MARK.cx * SW * k - mw / 2, MARK.cy * SH * k - mh / 2, mw, mh);
  }
  return c;
}

/* ------------------------------------------------------------- the canvas */
var paintQ = false;
function paint(){ if(paintQ) return; paintQ = true; requestAnimationFrame(doPaint); }
function touch(){ rev++; paint(); }
function veil(){
  if(!ui) return;
  var need = !V || (isEmpty() ? !(ui.ph.complete && ui.ph.naturalWidth) : !(LT || frameOk));
  if(need){ ui.veil.hidden = false; ui.veil.classList.add('is-on'); }
  else if(!ui.veil.hidden){ ui.veil.classList.remove('is-on'); clearTimeout(ui.veil._t); ui.veil._t = setTimeout(function(){ if(!ui.veil.classList.contains('is-on')) ui.veil.hidden = true; }, 280); }
}
function doPaint(){
  paintQ = false; veil(); if(!isOpen || !V || !ui) return;
  if(isEmpty()){ ui.ph.style.opacity = 1; ui.lv.style.opacity = 0; ui.fr.style.opacity = 0; return; }
  /* the server's picture is the newest: show it and nothing else */
  if(frameOk && frameRev === rev && !gest && !sliding){ ui.fr.style.opacity = 1; ui.lv.style.opacity = 0; ui.ph.style.opacity = 0; return; }
  if(!T || !crop || (!LT && !MASKS)) return;
  var fast = gest || sliding, wk = render(fast ? 460 : 720, { fast: fast });
  var g = ui.lv.getContext('2d'), q = ui.lv.width / crop.w, s = wk.width / SW;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, ui.lv.width, ui.lv.height);
  g.setTransform(T.a * q / s, T.b * q / s, T.c * q / s, T.d * q / s, (T.e - crop.x) * q, (T.f - crop.y) * q);
  g.imageSmoothingQuality = 'high'; g.drawImage(wk, 0, 0);
  if(LT){
    /* design x light + the case itself: the same sum the server does */
    g.setTransform(q, 0, 0, q, -crop.x * q, -crop.y * q);
    g.globalCompositeOperation = 'multiply'; g.drawImage(LT.G, 0, 0, V.w, V.h);
    g.globalCompositeOperation = 'lighter'; g.drawImage(LT.A, 0, 0, V.w, V.h);
    g.globalCompositeOperation = 'source-over'; g.setTransform(1, 0, 0, 1, 0, 0);
    ui.lv.style.opacity = 1; ui.ph.style.opacity = 0;
    return;
  }
  g.setTransform(q * V.w / MASKS.a.width, 0, 0, q * V.h / MASKS.a.height, -crop.x * q, -crop.y * q);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(MASKS.a, 0, 0);
  g.globalCompositeOperation = 'destination-over'; g.drawImage(MASKS.b, 0, 0);
  g.globalCompositeOperation = 'source-over'; g.setTransform(1, 0, 0, 1, 0, 0);
  ui.fr.style.opacity = frameOk ? 1 : 0; ui.ph.style.opacity = frameOk ? 0 : 1;
  ui.lv.style.opacity = 1;
}
/* how this case takes light: two pictures from the server, one of the case in black and one
   in white. Any colour in between is then a sum the phone can do by itself. */
var LIGHT = {};
function flatArt(hex){ var c = cv(8, 8), g = c.getContext('2d'); g.fillStyle = hex; g.fillRect(0, 0, 8, 8); return c.toDataURL('image/png'); }
function loadLight(k){
  if(LIGHT[k]) return LIGHT[k];
  if(CC && CC.light) return LIGHT[k] = Promise.resolve().then(function(){ return CC.light(k); }).then(function(l){ if(!l) delete LIGHT[k]; return l; }, function(){ delete LIGHT[k]; return null; });
  function one(hex){
    return fetch(API + '/api/custom/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'cl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), key: k, zoom: 1, cx: 0.5, cy: 0.5, tmp: 1, art: flatArt(hex) }) })
      .then(function(r){ if(!r.ok) throw 0; return r.blob(); }).then(function(b){ return createImageBitmap(b); });
  }
  return LIGHT[k] = Promise.all([one('#000000'), one('#ffffff')]).then(function(p){
    var w = p[0].width, h2 = p[0].height, A = cv(w, h2), G = cv(w, h2), g;
    A.getContext('2d').drawImage(p[0], 0, 0);
    g = G.getContext('2d'); g.drawImage(p[1], 0, 0); g.globalCompositeOperation = 'difference'; g.drawImage(p[0], 0, 0);
    p.forEach(function(b){ if(b.close) b.close(); });
    return { A: A, G: G };
  }).catch(function(){ delete LIGHT[k]; return null; });
}
var MASK = {};
function loadMask(k){
  if(MASK[k]) return MASK[k];
  if(CC && CC.light) return Promise.resolve(null);
  return MASK[k] = fetch(API + '/api/custom/mask?k=' + k).then(function(r){ if(!r.ok) throw 0; return r.blob(); }).then(function(b){ return createImageBitmap(b); }).then(function(bm){
    var a = cv(bm.width, bm.height), g = a.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0);
    var d = g.getImageData(0, 0, a.width, a.height).data, b = cv(a.width, a.height), g2 = b.getContext('2d'), im2 = g2.createImageData(a.width, a.height), d2 = im2.data;
    for(var i = 0; i < d.length; i += 4){ var al = d[i+3]; d2[i+3] = al >= 64 ? 255 : al * 4; }
    g2.putImageData(im2, 0, 0);
    return { a: a, b: b };
  }).catch(function(){ delete MASK[k]; return null; });
}

/* the lit picture of the case comes from the server: first a quick small one, then the full one */
var ft = 0, ft2 = 0, ctl = null, waiters = [];
function settle(delay){ touch(); clearTimeout(ft); clearTimeout(ft2); if(isEmpty()){ frameRev = rev; return; } ft = setTimeout(function(){ frame(!LT); }, LT ? 380 : (delay == null ? 240 : delay)); }
async function frame(quick){
  if(!isOpen || !V) return;
  var want = rev, key = KEY;
  if(ctl) try{ ctl.abort(); }catch(e){}
  ctl = W.AbortController ? new AbortController() : null;
  try{
    var flat = render(quick ? 520 : 900, {});
    var bmp;
    if(CC.frame){ await new Promise(function(r){ setTimeout(r, 0); }); if(want !== rev) return; bmp = await CC.frame(key, flat, quick); }
    else {
    var blob = await new Promise(function(r){ flat.toBlob(r, 'image/jpeg', quick ? 0.8 : 0.88); });
    var body = { id: 'cr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), key: key, zoom: 1, cx: 0.5, cy: 0.5, tmp: 1, w: quick ? 450 : 0, art: await b64(blob) };
    if(want !== rev) return;
    var r = await fetch(API + '/api/custom/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    if(!r.ok) throw new Error('frame ' + r.status);
    bmp = await createImageBitmap(await r.blob());
    }
    if(want !== rev || key !== KEY){ if(bmp.close) bmp.close(); return; }
    var g = ui.fr.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, ui.fr.width, ui.fr.height); if(bmp.close) bmp.close();
    if(!frameOk){ try{ var px = g.getImageData(3, 3, 1, 1).data; ui.stage.style.background = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; }catch(e){} }
    frameOk = true; frameRev = want; frameFull = !quick; paint();
    if(quick){ clearTimeout(ft2); ft2 = setTimeout(function(){ if(want === rev) frame(false); }, 420); }
    else { waiters.splice(0).forEach(function(f){ f(true); }); }
  }catch(e){
    if(e && e.name === 'AbortError') return;
    if(want === rev){ clearTimeout(ft2); ft2 = setTimeout(function(){ if(want === rev) frame(quick); }, 1500); }
  }
}
function frameReady(ms){
  if(frameRev === rev && frameFull) return Promise.resolve(true);
  return new Promise(function(res){
    var done = false, f = function(v){ if(done) return; done = true; res(v); };
    waiters.push(f); setTimeout(function(){ f(false); }, ms || 7000);
    if(frameRev === rev && !frameFull){ clearTimeout(ft2); frame(false); }
  });
}

/* where the case sits on screen, and the frame that maps screen to print file */
function setKey(){
  KEY = CC.key(); V = (CC.views() || {})[KEY] || null;
  frameOk = false; frameRev = -1; frameFull = false; MASKS = null; T = null; LT = null;
  if(ui && ui.veil){ ui.veil.hidden = false; ui.veil.classList.add('is-on'); }
  if(!V) return;
  var a0 = SW * V.u[0] / V.w, b0 = SW * V.u[1] / V.h, e0 = SW * V.u[2], c0 = SH * V.v[0] / V.w, d0 = SH * V.v[1] / V.h, f0 = SH * V.v[2], det = a0 * d0 - b0 * c0;
  M = { a: a0, b: b0, c: c0, d: d0, e: e0, f: f0 };
  T = { a: d0 / det, b: -c0 / det, c: -b0 / det, d: a0 / det, e: (-d0 * e0 + b0 * f0) / det, f: (c0 * e0 - a0 * f0) / det };
  ui.fr.width = V.w; ui.fr.height = V.h;
  var src = CC.slideSrc(); if(src && ui.ph.getAttribute('src') !== src) ui.ph.src = src;
  ui.stage.style.background = '';
  var k = KEY; loadMask(k).then(function(m){ if(k === KEY){ MASKS = m; paint(); } });
  loadLight(k).then(function(l){
    if(k !== KEY || !l) return; LT = l;
    try{ var px = l.A.getContext('2d').getImageData(3, 3, 1, 1).data; ui.stage.style.background = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; }catch(e){}
    paint();
  });
  syncCam();
}
var loT = 0;
function layoutSoon(){ clearTimeout(loT); loT = setTimeout(layout, 30); }
function layout(){
  if(!V || !ui || !isOpen) return;
  var r = ui.stage.getBoundingClientRect(); if(!r.width || !r.height) return;
  var my = 0.014 * V.h, y0 = Math.max(0, V.bb[1] * V.h - my), y1 = Math.min(V.h, V.bb[3] * V.h + my);
  crop = { x: 0, y: y0, w: V.w, h: y1 - y0 };
  z = Math.min(r.width / crop.w, Math.max(40, r.height - 20) / crop.h);
  var pw = crop.w * z, ph = crop.h * z; stW = r.width; stH = r.height; picX = (r.width - pw) / 2; picY = (r.height - ph) / 2;
  var st = 'width:' + pw + 'px;height:' + ph + 'px;left:' + picX + 'px;top:' + picY + 'px';
  ui.pic.style.cssText = st; ui.ovl.style.cssText = st;
  [ui.ph, ui.fr].forEach(function(e){ e.style.width = V.w * z + 'px'; e.style.height = V.h * z + 'px'; e.style.left = -crop.x * z + 'px'; e.style.top = -crop.y * z + 'px'; });
  var dpr = Math.min(3, W.devicePixelRatio || 1), lw = Math.min(1100, Math.round(pw * dpr)), lh = Math.round(lw * crop.h / crop.w);
  if(ui.lv.width !== lw || ui.lv.height !== lh){ ui.lv.width = lw; ui.lv.height = lh; }
  ui.lv.style.width = pw + 'px'; ui.lv.style.height = ph + 'px';
  ui.slot.style.transform = 'matrix(' + [T.a * z, T.b * z, T.c * z, T.d * z, (T.e - crop.x) * z, (T.f - crop.y) * z].join(',') + ')';
  ui.slot.style.setProperty('--u', (1 / (Math.sqrt(Math.abs(T.a * T.d - T.b * T.c)) * z)) + 'px');
  placeCam(); placeSel(); paint();
}
function slotPt(x, y){
  var r = ui.pic.getBoundingClientRect(), vx = (x - r.left) / z + crop.x, vy = (y - r.top) / z + crop.y;
  return { x: M.a * vx + M.b * vy + M.e, y: M.c * vx + M.d * vy + M.f };
}
function placeSel(){
  if(!ui) return;
  var L = sel, b = L && !L.hid && T && crop && base(L);
  if(!b || cropping){ ui.sel.hidden = true; ui.hds.hidden = true; return; }
  var w = b.w * L.s, h = b.h * L.s;
  ui.sel.hidden = false; ui.hds.hidden = false;
  ui.sel.style.cssText = 'left:' + (L.x - w / 2) + 'px;top:' + (L.y - h / 2) + 'px;width:' + w + 'px;height:' + h + 'px;transform:rotate(' + (L.r || 0) + 'rad)';
  /* the handles sit on the box corners, but never out of reach: a picture bigger than the
     case keeps its handles at the edge of the stage */
  var cs = Math.cos(L.r || 0), sn = Math.sin(L.r || 0);
  function P(lx, ly){ var sx = L.x + lx * cs - ly * sn, sy = L.y + lx * sn + ly * cs; return { x: (T.a * sx + T.c * sy + T.e - crop.x) * z + picX, y: (T.b * sx + T.d * sy + T.f - crop.y) * z + picY }; }
  function inb(q){ return q.x >= 18 && q.y >= 18 && q.x <= stW - 18 && q.y <= stH - 18; }
  var c = P(0, 0), bm = P(0, h / 2), tm = P(0, -h / 2), d = Math.hypot(bm.x - c.x, bm.y - c.y) || 1;
  var rot = { x: bm.x + (bm.x - c.x) / d * 32, y: bm.y + (bm.y - c.y) / d * 32 }, alt = { x: tm.x + (tm.x - c.x) / d * 32, y: tm.y + (tm.y - c.y) / d * 32 };
  if(!inb(rot) && inb(alt)) rot = alt;
  var pts = { tl: P(-w / 2, -h / 2), tr: P(w / 2, -h / 2), bl: P(-w / 2, h / 2), br: P(w / 2, h / 2), rot: rot };
  Array.prototype.forEach.call(ui.hds.children, function(n){ var q = pts[n.getAttribute('data-h')]; n.style.left = clamp(q.x, 16, stW - 16) + 'px'; n.style.top = clamp(q.y, 16, stH - 16) + 'px'; });
}
function hit(p){
  for(var i = doc.layers.length - 1; i >= 0; i--){
    var L = doc.layers[i], b = !L.hid && base(L); if(!b) continue;
    var dx = p.x - L.x, dy = p.y - L.y, c = Math.cos(-(L.r || 0)), s = Math.sin(-(L.r || 0)), lx = dx * c - dy * s, ly = dx * s + dy * c;
    var pad = 12 / Math.max(0.01, z * Math.sqrt(Math.abs(T.a * T.d - T.b * T.c)));
    if(Math.abs(lx) <= b.w * L.s / 2 + pad && Math.abs(ly) <= b.h * L.s / 2 + pad) return L;
  }
  return null;
}

/* the phone's own colour (17 Pro / 18 Pro): the same overlay the product page uses */
function camEl(){ var sl = CC.slide(); return sl ? sl.querySelector('[data-grl-cam-overlay]') : null; }
function syncCam(){
  if(!ui) return;
  var ov = camEl(), sl = CC.slide(), im = sl && sl.querySelector('img:not([data-grl-cam-overlay])');
  ui.cam.hidden = true; ui.cam._box = null;
  if(!ov || !im || ov.style.display === 'none' || !ov.getAttribute('src')) return;
  var cw = sl.clientWidth, ch = sl.clientHeight, nw = im.naturalWidth || 1080, nh = im.naturalHeight || 1350; if(!cw || !ch) return;
  var fit = (getComputedStyle(im).objectFit || 'cover').toLowerCase(), sc = fit === 'contain' ? Math.min(cw / nw, ch / nh) : Math.max(cw / nw, ch / nh);
  var rw = nw * sc, rh = nh * sc, ox = (cw - rw) / 2, oy = (ch - rh) / 2;
  var l = parseFloat(ov.style.left), t = parseFloat(ov.style.top), w = parseFloat(ov.style.width), h = parseFloat(ov.style.height);
  if(!(w > 0 && h > 0)) return;
  ui.cam._box = [(l - ox) / rw, (t - oy) / rh, w / rw, h / rh];
  if(ui.cam.getAttribute('src') !== ov.getAttribute('src')) ui.cam.src = ov.getAttribute('src');
  ui.cam.hidden = false; placeCam();
}
function placeCam(){
  var b = ui && ui.cam._box; if(!b || !V) return;
  ui.cam.style.cssText = 'left:' + ((b[0] * V.w - crop.x) * z) + 'px;top:' + ((b[1] * V.h - crop.y) * z) + 'px;width:' + (b[2] * V.w * z) + 'px;height:' + (b[3] * V.h * z) + 'px';
}

/* ---------------------------------------------------------------- history */
function snap(){ return JSON.stringify(doc, function(k, v){ return k.charAt(0) === '_' ? undefined : v; }); }
function commit(){
  var s = snap(); if(hist[hi] === s) return;
  hist = hist.slice(0, hi + 1); hist.push(s); if(hist.length > 60) hist.shift(); hi = hist.length - 1; btns();
}
function go(d){
  var n = hi + d; if(n < 0 || n >= hist.length) return;
  hi = n; var id = sel && sel.id; doc = JSON.parse(hist[hi]); sel = null;
  doc.layers.forEach(function(L){ if(L.id === id) sel = L; if(L.font) ensureFont(L.font); });
  btns(); renderPanel(); placeSel(); settle(80);
}
function btns(){ if(!ui) return; ui.undo.disabled = hi <= 0; ui.redo.disabled = hi >= hist.length - 1; }

/* ------------------------------------------------------------------ layers */
function addLayer(L, mode){
  L.id = uid(); L.r = 0; L.o = 1; L.x = SW / 2; L.y = SH / 2;
  var b = base(L) || { w: 400, h: 400 };
  if(mode === 'cover') L.s = Math.max(SW / b.w, SH / b.h);
  else if(mode === 'text'){ L.s = Math.min(SW * 0.62 / b.w, SH * 0.16 / b.h); L.y = SH * 0.44; }
  else { L.s = Math.min(SW * (mode === 'fit' ? 0.72 : 0.42) / b.w, SH * 0.4 / b.h); L.y = SH * 0.46; }
  if(mode === 'cover') doc.layers.unshift(L); else doc.layers.push(L);
  return L;
}
function select(L, keepTab){
  sel = L || null;
  if(sel && !keepTab){ var t = sel.t === 'photo' ? 'photos' : isBgL(sel) ? 'bgs' : sel.t === 'sticker' ? 'stickers' : 'text'; if(tab !== 'layers') tab = t; }
  placeSel(); renderTabs(); renderPanel();
}
function remove(L){ var i = doc.layers.indexOf(L); if(i < 0) return; doc.layers.splice(i, 1); if(sel === L) sel = null; commit(); select(null, true); settle(60); }
function dupe(L){
  var n = JSON.parse(JSON.stringify(L, function(k, v){ return k.charAt(0) === '_' ? undefined : v; }));
  if(n.t === 'photo' && count('photo') >= 8){ toast('A case holds 8 photos at most'); return; }
  n.id = uid(); n.x = clamp(L.x + 90, 0, SW); n.y = clamp(L.y + 90, 0, SH);
  doc.layers.splice(doc.layers.indexOf(L) + 1, 0, n); commit(); select(n); settle(60);
}
async function addFiles(list){
  var files = Array.prototype.slice.call(list || []).filter(function(f){ return /^image\//.test(f.type); });
  if(!files.length) return;
  var last = null;
  for(var i = 0; i < files.length; i++){
    if(count('photo') >= 8){ toast('A case holds 8 photos at most'); break; }
    if(files[i].size > 20 * 1024 * 1024){ toast('That image is over 20 MB. Try a smaller one.'); continue; }
    try{
      var id = await readPhoto(files[i]);
      var first = !count('photo') && !doc.bg.a && !hasBgL();
      last = addLayer({ t: 'photo', a: id, crop: { x: 0, y: 0, w: 1, h: 1 } }, first ? 'cover' : 'fit');
    }catch(e){ toast('That picture could not be opened'); }
  }
  if(last){ commit(); tab = 'photos'; select(last); settle(40); }
}
function addSticker(url, tile){
  if(tile) tile.classList.add('is-busy');
  return loadUrl(url).then(function(id){
    if(tile) tile.classList.remove('is-busy');
    var L = addLayer({ t: 'sticker', a: id, hue: 0 }, 'sticker'); commit(); select(L); settle(40);
  }, function(){ if(tile) tile.classList.remove('is-busy'); toast('That one did not load. Try again.'); });
}
function addBg(url, tile){
  if(tile) tile.classList.add('is-busy');
  return loadUrl(url).then(function(id){
    if(tile) tile.classList.remove('is-busy');
    /* an old single background becomes a layer first, so nothing is lost */
    if(doc.bg.a){ var o = addLayer({ t: 'sticker', bgl: 1, a: doc.bg.a, hue: 0 }, 'cover'); doc.bg.a = null; }
    var L = addLayer({ t: 'sticker', bgl: 1, a: id, hue: 0 }, 'cover'); commit(); tab = 'bgs'; select(L); settle(40);
  }, function(){ if(tile) tile.classList.remove('is-busy'); toast('That one did not load. Try again.'); });
}
function addText(text, font){
  ensureFont(font);
  var L = addLayer({ t: 'text', text: text, font: font, color: lightBg() ? '#18171b' : '#ffffff' }, 'text'); commit(); select(L); settle(40);
}
function addLetters(text, set){
  var L = addLayer({ t: 'letters', text: text, set: set, hue: 0 }, 'text'); L._fit = 1; commit(); select(L); settle(200);
}
function lightBg(){ var c = String(doc.bg.color || '').replace('#', ''); if(c.length !== 6) return false; var n = parseInt(c, 16); return ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) > 170 && !doc.bg.a && !hasBgL() && !count('photo'); }

/* ------------------------------------------------------- hands on the case */
function bindStage(){
  var pts = {}, g0 = null, st = ui.stage;
  function ids(){ return Object.keys(pts); }
  function two(){ var k = ids(), a = pts[k[0]], b = pts[k[1]], pa = slotPt(a.x, a.y), pb = slotPt(b.x, b.y); return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(pb.y - pa.y, pb.x - pa.x) }; }
  function copy(L){ return { x: L.x, y: L.y, s: L.s, r: L.r || 0 }; }
  function guides(L){
    var gx = false, gy = false, tol = 16 / Math.max(0.05, z * Math.sqrt(Math.abs(T.a * T.d - T.b * T.c)));
    if(Math.abs(L.x - SW / 2) < tol){ L.x = SW / 2; gx = true; }
    if(Math.abs(L.y - SH / 2) < tol){ L.y = SH / 2; gy = true; }
    ui.gv.hidden = !gx; ui.gh.hidden = !gy;
  }
  on(st, 'pointerdown', function(e){
    if(cropping || !V || !T || !crop) return;
    if(e.target.closest && e.target.closest('.gcr-rail')) return;
    if(e.pointerType === 'mouse' && e.button) return;
    var ae = D.activeElement; if(ae && ae.matches && ae.matches('.gcr-in, .gcr-ta')) ae.blur();
    try{ st.setPointerCapture(e.pointerId); }catch(x){}
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var n = ids().length, p = slotPt(e.clientX, e.clientY);
    if(n === 1){
      var hd = e.target.closest && e.target.closest('[data-h]'), was = sel;
      if(hd && sel){ g0 = { mode: hd.getAttribute('data-h') === 'rot' ? 'rot' : 'scale', L: sel, L0: copy(sel), p0: p, moved: true }; }
      else {
        var L = hit(p);
        if(L){ if(sel !== L) select(L); g0 = { mode: 'move', L: L, L0: copy(L), p0: p, sx: e.clientX, sy: e.clientY, moved: false, was: was === L }; }
        else g0 = { mode: 'none' };
      }
    } else if(n === 2 && sel){
      var m = two(); g0 = { mode: 'pinch', L: sel, L0: copy(sel), m0: m, moved: true };
    }
    if(g0 && g0.mode !== 'none' && g0.mode !== 'move'){ gest = true; touch(); }
    e.preventDefault();
  });
  on(st, 'pointermove', function(e){
    if(!pts[e.pointerId] || !g0) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var L = g0.L, p = slotPt(e.clientX, e.clientY), b;
    if(g0.mode === 'move'){
      if(!g0.moved){ if(Math.hypot(e.clientX - g0.sx, e.clientY - g0.sy) < 5) return; g0.moved = true; gest = true; }
      L.x = g0.L0.x + p.x - g0.p0.x; L.y = g0.L0.y + p.y - g0.p0.y; guides(L);
    } else if(g0.mode === 'scale'){
      var d0 = Math.hypot(g0.p0.x - L.x, g0.p0.y - L.y), d1 = Math.hypot(p.x - L.x, p.y - L.y); b = base(L);
      if(d0 > 1 && b) L.s = clamp(g0.L0.s * d1 / d0, 60 / Math.max(b.w, b.h), 9000 / Math.max(b.w, b.h));
    } else if(g0.mode === 'rot'){
      var r = g0.L0.r + Math.atan2(p.y - L.y, p.x - L.x) - Math.atan2(g0.p0.y - L.y, g0.p0.x - L.x), q = Math.round(r / (Math.PI / 2)) * (Math.PI / 2);
      L.r = Math.abs(r - q) < 0.045 ? q : r;
    } else if(g0.mode === 'pinch' && ids().length >= 2){
      var m = two(); b = base(L);
      if(g0.m0.d > 0 && b) L.s = clamp(g0.L0.s * m.d / g0.m0.d, 60 / Math.max(b.w, b.h), 9000 / Math.max(b.w, b.h));
      var rr = g0.L0.r + m.a - g0.m0.a, qq = Math.round(rr / (Math.PI / 2)) * (Math.PI / 2);
      L.r = Math.abs(rr - qq) < 0.05 ? qq : rr;
      L.x = g0.L0.x + m.x - g0.m0.x; L.y = g0.L0.y + m.y - g0.m0.y;
    } else return;
    touch(); placeSel();
  });
  function up(e){
    if(!pts[e.pointerId]) return;
    delete pts[e.pointerId];
    var k = ids();
    if(k.length === 1 && g0 && g0.mode === 'pinch'){
      var a = pts[k[0]]; g0 = { mode: 'move', L: g0.L, L0: copy(g0.L), p0: slotPt(a.x, a.y), sx: a.x, sy: a.y, moved: true };
      return;
    }
    if(k.length) return;
    var g = g0; g0 = null; gest = false; ui.gv.hidden = true; ui.gh.hidden = true;
    if(!g) return;
    if(g.mode === 'none'){ if(sel) select(null, true); return; }
    if(g.moved){ commit(); settle(120); }
    else if(g.mode === 'move' && g.was && (g.L.t === 'text' || g.L.t === 'letters')) startEdit(g.L);
  }
  on(st, 'pointerup', up); on(st, 'pointercancel', up);
  on(st, 'wheel', function(e){
    if(!sel || cropping) return; e.preventDefault();
    var b = base(sel); if(!b) return;
    sel.s = clamp(sel.s * Math.exp(-e.deltaY * 0.0022), 60 / Math.max(b.w, b.h), 9000 / Math.max(b.w, b.h));
    gest = true; touch(); placeSel();
    clearTimeout(st._wt); st._wt = setTimeout(function(){ gest = false; commit(); settle(60); }, 240);
  }, { passive: false });
}

/* ------------------------------------------------------------------- crop */
function startCrop(L){
  var a = assets[L.a]; if(!a) return;
  var box = el('div', 'gcr-crop', '<div class="gcr-crop-a"><img alt=""><div class="gcr-crop-r"><i data-c="tl"></i><i data-c="tr"></i><i data-c="bl"></i><i data-c="br"></i></div></div><div class="gcr-crop-b"><button type="button" class="gcr-chip" data-x="0">Cancel</button><button type="button" class="gcr-chip is-on" data-x="1">Crop</button></div>');
  ui.stage.appendChild(box); cropping = box; placeSel(); renderRail();
  var area = box.querySelector('.gcr-crop-a'), img = box.querySelector('img'), rc = box.querySelector('.gcr-crop-r');
  img.src = a.img.src || a.thumb;
  var r = ui.stage.getBoundingClientRect(), mw = r.width - 40, mh = r.height - 96, k = Math.min(mw / a.w, mh / a.h), iw = a.w * k, ih = a.h * k;
  area.style.cssText = 'width:' + iw + 'px;height:' + ih + 'px;left:' + ((r.width - iw) / 2) + 'px;top:' + ((r.height - 56 - ih) / 2) + 'px';
  var c = Object.assign({}, L.crop || FULL);
  function put(){ rc.style.cssText = 'left:' + c.x * iw + 'px;top:' + c.y * ih + 'px;width:' + c.w * iw + 'px;height:' + c.h * ih + 'px'; }
  put();
  var d = null, MIN = 0.08;
  on(area, 'pointerdown', function(e){
    var hnd = e.target.getAttribute && e.target.getAttribute('data-c');
    if(!hnd && !e.target.closest('.gcr-crop-r')) return;
    area.setPointerCapture(e.pointerId); d = { h: hnd, x: e.clientX, y: e.clientY, c: Object.assign({}, c) }; e.preventDefault(); e.stopPropagation();
  });
  on(area, 'pointermove', function(e){
    if(!d) return;
    var dx = (e.clientX - d.x) / iw, dy = (e.clientY - d.y) / ih, o = d.c;
    if(!d.h){ c.x = clamp(o.x + dx, 0, 1 - o.w); c.y = clamp(o.y + dy, 0, 1 - o.h); }
    else {
      var x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      if(d.h.charAt(1) === 'l') x0 = clamp(o.x + dx, 0, x1 - MIN); else x1 = clamp(x1 + dx, x0 + MIN, 1);
      if(d.h.charAt(0) === 't') y0 = clamp(o.y + dy, 0, y1 - MIN); else y1 = clamp(y1 + dy, y0 + MIN, 1);
      c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    put();
  });
  function end(){ d = null; }
  on(area, 'pointerup', end); on(area, 'pointercancel', end);
  on(box.querySelector('.gcr-crop-b'), 'click', function(e){
    var b = e.target.closest('[data-x]'); if(!b) return;
    if(b.getAttribute('data-x') === '1'){
      var o = L.crop || FULL, ox = ((c.x + c.w / 2) - (o.x + o.w / 2)) * a.w * (L.fx ? -1 : 1) * L.s, oy = ((c.y + c.h / 2) - (o.y + o.h / 2)) * a.h * L.s;
      var cs = Math.cos(L.r || 0), sn = Math.sin(L.r || 0);
      L.x += ox * cs - oy * sn; L.y += ox * sn + oy * cs; L.crop = c; commit(); settle(60);
    }
    box.remove(); cropping = null; placeSel(); renderRail();
  });
}

/* ------------------------------------------------------------- the library */
function loadLib(){
  if(libP) return libP;
  var u = CC.lib;
  libP = (u ? fetch(u).then(function(r){ if(!r.ok) throw 0; return r.json(); }) : Promise.reject()).catch(function(){ return {}; }).then(function(j){
    j = j || {};
    /* addresses in the file may be short: they are read against the file's own address */
    var here = new URL(u, location.href);
    function abs(x){ if(!x) return x; try{ return new URL(x, here).href; }catch(e){ return x; } }
    LIB = { colors: j.colors || [], stickers: j.stickers || {}, bgs: j.bgs || {}, letters: j.letters || [], fonts: j.fonts || [] };
    ['stickers', 'bgs'].forEach(function(k){ var o = LIB[k]; o.cats = o.cats || []; o.sets = o.sets || []; o.items = (o.items || []).map(function(it){ it.u = abs(it.u); it.t = abs(it.t || it.u); return it; }); });
    LIB.letters.forEach(function(sx){ sx.t = abs(sx.t); Object.keys(sx.ch || {}).forEach(function(c){ sx.ch[c] = abs(sx.ch[c]); }); });
    var order = [];
    LIB.fonts.forEach(function(f){ FONTS[f.i] = { n: f.n, css: '"gcrf-' + f.i + '",' + FONTS.sys.css, wt: f.w || 400, st: f.it ? 'italic' : '', u: abs(f.u), nd: !!f.nd }; order.push(f.i); });
    if(order.length) FONT_ORDER = order;
    doc.layers.forEach(function(L){ if(L.font) ensureFont(L.font); });
    renderTabs(); if(isOpen && (tab === 'text' || tab === 'stickers' || tab === 'bgs')) renderPanel();
    return LIB;
  });
  return libP;
}
function wide(){ return W.innerWidth >= 900; }

/* ------------------------------------------------------------------ atoms */
function btn(cls, html, fn, label){ var b = el('button', cls, html); b.type = 'button'; if(label){ b.setAttribute('aria-label', label); b.title = label; } if(fn) on(b, 'click', fn); return b; }
function chips(list, cur, set, cls){
  var r = el('div', 'gcr-chips gcr-strip' + (cls ? ' ' + cls : ''));
  list.forEach(function(c){ r.appendChild(btn('gcr-chip' + (cur === c[0] ? ' is-on' : '') + (c[2] ? ' ' + c[2] : ''), esc(c[1]), function(){ set(c[0]); })); });
  return r;
}
function slider(o){
  var w = el('div', 'gcr-dial', (o.label ? '<span class="gcr-dl">' + o.label + '</span>' : '') + '<input type="range" min="' + o.min + '" max="' + o.max + '" step="1" value="' + o.val + '" aria-label="' + esc(o.name || o.label || 'Amount') + '"><output></output>');
  var r = w.querySelector('input'), out = w.querySelector('output');
  if(o.track) r.style.setProperty('--trk', o.track);
  function show(v){ out.textContent = o.fmt ? o.fmt(v) : v; }
  show(o.val);
  on(r, 'input', function(){ var v = Number(r.value); if(o.zero && Math.abs(v) < 3) v = 0; sliding = true; show(v); o.set(v); touch(); placeSel(); });
  on(r, 'change', function(){ sliding = false; commit(); settle(); if(o.end) o.end(); });
  w._set = function(v){ r.value = v; show(v); };
  return w;
}
function row(){ var r = el('div', 'gcr-row'); for(var i = 0; i < arguments.length; i++){ if(arguments[i]) r.appendChild(arguments[i]); } return r; }
function title(t){ return el('b', 'gcr-h', t); }
function sub(t){ return el('div', 'gcr-sub', t); }
function note(t){ return el('p', 'gcr-note', t); }
/* tiles are added as they come near: a long library never builds a thousand pictures at once */
function lazy(box, items, make, scroller){
  var i = 0;
  function more(){ var end = Math.min(items.length, i + 40); for(; i < end; i++) box.appendChild(make(items[i])); }
  more();
  function near(){ var t = scroller || box; if(i < items.length && box.isConnected && (t.scrollTop + t.clientHeight > t.scrollHeight - 320 || t.scrollLeft + t.clientWidth > t.scrollWidth - 420)) more(); }
  on(scroller || box, 'scroll', near, { passive: true });
  if(scroller && scroller !== box) on(box, 'scroll', near, { passive: true });
  return box;
}

/* ----------------------------------------------------------------- colours */
var TEXT_COLORS = ['#ffffff','#18171b','#f3c6d5','#ff8fb8','#ff4f7b','#e5343a','#ff8a3d','#ffd84d','#f6f0c4','#b7e36b','#3fbf7f','#1f6b52','#8fd6ea','#3f7bff','#1d2a6b','#b9a4ff','#7b4bd6','#c9a27a','#7a5236','#c8c8cf','#d4af37'];
var CASE_SETS = [
  ['popular', 'Popular', ['#3b3b40','#000000','#ffffff','#f3c6d5','#ffb3c7','#e63946','#c8b6ff','#a0c4ff','#b8e0d2','#fdf0b0','#ffd6a5','#b5838d','#6d597a','#1d3557','#588157','#7a5236']],
  ['pastel', 'Pastel', ['#ffd1dc','#ffc8dd','#ffafcc','#f8c8dc','#e2cfea','#cdb4db','#c5cbf7','#bde0fe','#a2d2ff','#caf0f8','#b8e0d2','#d8f3dc','#e9f5db','#fdffb6','#fff1c1','#ffe5b4','#ffd6a5','#ffcab1']],
  ['basics', 'Basics', ['#ffffff','#000000','#8e8e93','#e5383b','#ff7a00','#ffd60a','#2dc653','#00b4d8','#0077ff','#3a0ca3','#9d4edd','#ff4d8d','#8d5524']],
  ['neutrals', 'Neutrals', ['#ffffff','#f6f3ee','#ebe6dd','#e9d8c3','#d9d5cf','#c2c2c8','#9d9da4','#77777e','#55555b','#3b3b40','#26262a','#18171b','#000000']],
  ['bold', 'Bold', ['#ff006e','#f72585','#ef233c','#d00000','#fb5607','#ff9f1c','#ffbe0b','#70e000','#06d6a0','#4cc9f0','#3a86ff','#4361ee','#8338ec','#7209b7']],
  ['earth', 'Earth', ['#e9d8c3','#dda15e','#d2b48c','#c9a27a','#bc6c25','#b08968','#9c6644','#8a5a3c','#5e3b26','#3b2418','#a3b18a','#606c38','#588157','#3a5a40','#344e41','#283618']],
  ['dark', 'Dark', ['#000000','#18171b','#26262a','#2b2d42','#1b263b','#0d1b2a','#14213d','#240046','#3c096c','#370617','#4a0e0e','#2f1b12','#1b4332','#081c15']]
];
var caseSet = 'popular', pick = null;
function hexOk(c){ return /^#[0-9a-f]{6}$/i.test(c || ''); }
function hex2hsv(hex){
  var n = parseInt(String(hex).slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
  if(d){ h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if(h < 0) h += 360; }
  return { h: h, s: mx ? d / mx : 0, v: mx };
}
function hsv2hex(h, s, v){
  function f(n){ var k = (n + h / 60) % 6, c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); return ('0' + Math.round(c * 255).toString(16)).slice(-2); }
  return '#' + f(5) + f(3) + f(1);
}
/* rounded squares; the first one opens our own picker and wears the colour when it is a custom one */
function swatches(list, cur, set, custom){
  var w = el('div', 'gcr-sw gcr-strip'), c0 = String(cur || '').toLowerCase(), own = hexOk(c0) && list.indexOf(c0) < 0;
  if(custom){ var p = btn('gcr-dot gcr-dot--pick' + (own ? ' is-on' : ''), '<i></i>', custom, 'Any color'); if(own) p.style.setProperty('--own', c0); w.appendChild(p); }
  list.forEach(function(c){
    var b = btn('gcr-dot' + (c0 === c ? ' is-on' : ''), '', function(){ set(c); }, c); b.style.background = c;
    w.appendChild(b);
  });
  return w;
}
var HUE_FULL = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
/* our own colour picker: a rounded field for shade, a slider for hue */
function picker(o){
  var c = hexOk(o.get()) ? o.get() : '#ffffff', hv = hex2hsv(c), f = el('div', 'gcr-pk');
  var sv = el('div', 'gcr-sv', '<i></i>'), dotEl = sv.firstChild, chip = el('span', 'gcr-pkc'), code = el('em', 'gcr-pkx');
  function show(){
    var hex = hsv2hex(hv.h, hv.s, hv.v);
    sv.style.backgroundColor = hsv2hex(hv.h, 1, 1);
    dotEl.style.left = hv.s * 100 + '%'; dotEl.style.top = (1 - hv.v) * 100 + '%'; dotEl.style.background = hex;
    chip.style.background = hex; code.textContent = hex.toUpperCase();
    return hex;
  }
  function at(e){ var r = sv.getBoundingClientRect(); hv.s = clamp((e.clientX - r.left) / r.width, 0, 1); hv.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); sliding = true; o.set(show()); touch(); }
  var down = false;
  on(sv, 'pointerdown', function(e){ down = true; try{ sv.setPointerCapture(e.pointerId); }catch(x){} at(e); e.preventDefault(); });
  on(sv, 'pointermove', function(e){ if(down) at(e); });
  function up(){ if(!down) return; down = false; sliding = false; commit(); settle(); }
  on(sv, 'pointerup', up); on(sv, 'pointercancel', up);
  var hue = slider({ name: 'Hue', min: 0, max: 359, val: Math.round(hv.h), track: HUE_FULL, fmt: function(){ return ''; }, set: function(v){ hv.h = v; o.set(show()); } });
  hue.classList.add('gcr-dial--bare');
  f.appendChild(sv);
  var r2 = row(chip, hue); if(o.wide) r2.appendChild(code); if(o.done) r2.appendChild(btn('gcr-chip is-on', 'Done', o.done));
  f.appendChild(r2); show();
  return f;
}

/* ------------------------------------------------------------------ panels */
var TABS = [['photos','Photos'],['text','Text'],['stickers','Stickers'],['bgs','Backgrounds'],['case','Case'],['layers','Layers'],['finish','Final touches']];
function tabShown(k){
  if(CC && CC.panels && CC.panels[k]) return true;
  if(k === 'stickers') return !!(LIB && LIB.stickers.items.length);
  if(k === 'bgs') return !!(LIB && LIB.bgs.items.length);
  return true;
}
function renderTabs(){
  if(!ui) return;
  ui.tabs.innerHTML = TABS.filter(function(t){ return tabShown(t[0]); }).map(function(t){ return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" class="gcr-tab' + (t[0] === tab ? ' is-on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('');
  var on2 = ui.tabs.querySelector('.is-on');
  if(on2 && !wide()){ var l = on2.offsetLeft - (ui.tabs.clientWidth - on2.offsetWidth) / 2; try{ ui.tabs.scrollTo({ left: Math.max(0, l), behavior: 'smooth' }); }catch(e){ ui.tabs.scrollLeft = Math.max(0, l); } }
}
function showTab(k){ tab = k; pick = null; openSet = null; if(sel && !selFits()) sel = null; placeSel(); renderTabs(); renderPanel(); }
function selFits(){ return sel && (tab === 'layers' || (tab === 'photos' && sel.t === 'photo') || (tab === 'stickers' && sel.t === 'sticker' && !isBgL(sel)) || (tab === 'bgs' && isBgL(sel)) || (tab === 'text' && (sel.t === 'text' || sel.t === 'letters'))); }
var HUE_TRACK = 'linear-gradient(90deg,#ff5f5f,#ffb347,#ffe45f,#7be07b,#5fd7ff,#6f7bff,#c77bff,#ff5fb7,#ff5f5f)';
var wasWide = null;
function renderPanel(){
  if(!ui) return;
  var p = ui.panel; p.innerHTML = ''; p.scrollTop = 0; wasWide = wide();
  setTimeout(untype, 0);
  renderRail();
  if(tab !== 'layers' && selFits()){ p.appendChild(editor(sel)); inView(p); return; }
  if(CC && CC.panels && CC.panels[tab]){ p.appendChild(CC.panels[tab](API_UI)); inView(p); return; }
  p.appendChild(({ photos: photosPanel, text: textPanel, stickers: stickersPanel, bgs: bgsPanel, 'case': casePanel, layers: layersPanel, finish: finishPanel })[tab]());
  inView(p);
}
function inView(p){
  if(wide()) return;
  Array.prototype.forEach.call(p.querySelectorAll('.gcr-chips, .gcr-sw, .gcr-fonts'), function(r){ var o = r.querySelector('.is-on'); if(o) r.scrollLeft = Math.max(0, o.offsetLeft - (r.clientWidth - o.offsetWidth) / 2); });
}
/* what can be done to the thing in hand sits beside it, on the case's side of the screen */
function actionsOf(L){
  var list = [];
  if(L.t === 'photo' || isBgL(L)){
    if(L.t === 'photo') list.push(['crop', 'Crop', function(){ startCrop(L); }]);
    list.push(['fill', 'Fill the case', function(){ var b = base(L); L.s = Math.max(SW / b.w, SH / b.h); L.x = SW / 2; L.y = SH / 2; L.r = 0; commit(); placeSel(); settle(); }]);
  } else if(L.t !== 'sticker') list.push(['edit', 'Edit the text', function(){ if(tab !== 'text'){ tab = 'text'; renderTabs(); } startEdit(L); }]);
  if(L.t === 'photo' || L.t === 'sticker') list.push(['flip', 'Flip', function(){ L.fx = !L.fx; commit(); settle(); }]);
  list.push(['center', 'Center', function(){ L.x = SW / 2; commit(); placeSel(); settle(); }]);
  list.push(['dup', 'Duplicate', function(){ dupe(L); }]);
  list.push(['trash', 'Delete', function(){ remove(L); }]);
  return list;
}
function renderRail(){
  if(!ui) return;
  var L = sel, r = ui.rail; r.innerHTML = '';
  if(!L || L.hid || cropping || wide()){ r.hidden = true; return; }
  actionsOf(L).forEach(function(a){ r.appendChild(btn('gcr-rb', ic(a[0]), a[2], a[1])); });
  r.hidden = false;
}
function startEdit(L){
  var p = ui.panel; p.innerHTML = '';
  var ta = el('textarea', 'gcr-ta'); ta.rows = 2; ta.value = L.text === 'Your text' ? '' : L.text; ta.placeholder = 'Your text'; ta.setAttribute('aria-label', 'Your text'); ta.maxLength = 80;
  on(ta, 'input', function(){ L.text = ta.value || ' '; L._k = ''; touch(); placeSel(); });
  on(ta, 'blur', function(){
    if(!String(L.text).trim()){ if(ta.value === '' && !ta._typed){ L.text = 'Your text'; L._k = ''; } else { remove(L); return; } }
    commit(); settle(); if(sel === L) renderPanel(); placeSel();
  });
  on(ta, 'keydown', function(){ ta._typed = 1; });
  var r = el('div', 'gcr-inrow gcr-inrow--ta');
  r.appendChild(ta); r.appendChild(btn('gcr-chip is-on', 'Done', function(){ ta.blur(); }));
  p.appendChild(r);
  try{ ta.focus(); }catch(e){}
}
function untype(){ if(ui && !ui.root.querySelector('.gcr-in:focus, .gcr-ta:focus')) ui.root.classList.remove('is-typing'); }

/* one thing at a time: the name of what is in hand, the property being changed, its control */
var prop = {};
function kindName(L){ return L.t === 'photo' ? 'Photo' : isBgL(L) ? 'Background' : L.t === 'sticker' ? 'Sticker' : 'Text'; }
function propsOf(L){ return L.t === 'photo' ? [['o', 'Opacity'], ['bm', 'Blend']] : L.t === 'text' ? [['font', 'Font'], ['color', 'Color'], ['bm', 'Blend'], ['o', 'Opacity']] : [['hue', 'Color'], ['bm', 'Blend'], ['o', 'Opacity']]; }
var BLENDS = [['', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']];
function fontTiles(text, cur, choose, cls){
  var box = el('div', 'gcr-fonts gcr-strip' + (cls ? ' ' + cls : '')), digits = /\d/.test(text || '');
  FONT_ORDER.forEach(function(id){
    var f = FONTS[id]; if(!f || (digits && f.nd)) return;
    var b = btn('gcr-font' + (cur === id ? ' is-on' : ''), '<span style="font:' + esc(fontCss(id, 22)) + '">' + esc(text || 'Aa') + '</span><em>' + esc(f.n) + '</em>', function(){ choose(id, b); });
    box.appendChild(b); lazyFont(b, id);
  });
  return box;
}
function propCtl(L, k){
  if(k === 'bm'){ var bc = chips(BLENDS, L.bm || '', function(v){ L.bm = v || undefined; if(!v) delete L.bm; commit(); settle(); Array.prototype.forEach.call(bc.children, function(x, i){ x.classList.toggle('is-on', (BLENDS[i][0]) === (L.bm || '')); }); }); return bc; }
  if(k === 'o') return slider({ name: 'Opacity', min: 10, max: 100, val: Math.round((L.o == null ? 1 : L.o) * 100), fmt: function(v){ return v + '%'; }, set: function(v){ L.o = v / 100; } });
  if(k === 'hue') return slider({ name: 'Color', min: 0, max: 360, val: L.hue || 0, track: HUE_TRACK, fmt: function(v){ return v ? v + '°' : 'Original'; }, set: function(v){ L.hue = v >= 357 ? 0 : v; } });
  if(k === 'font') return fontTiles('', L.font, function(id, b){
    L.font = id; L._k = ''; ensureFont(id).then(function(){ placeSel(); }); commit(); placeSel(); settle();
    Array.prototype.forEach.call(b.parentNode.children, function(x){ x.classList.toggle('is-on', x === b); });
  });
  var box = el('div', 'gcr-stack');
  box.appendChild(swatches(TEXT_COLORS, L.color, function(c){ L.color = c; pick = null; commit(); settle(); renderPanel(); }, function(){ pick = pick ? null : { k: 'text' }; renderPanel(); }));
  if(pick && wide()) box.appendChild(picker({ wide: true, get: function(){ return L.color; }, set: function(c){ L.color = c; } }));
  return box;
}
function editor(L){
  var f = el('div', 'gcr-pn'), ps = propsOf(L), cur = prop[L.t];
  var done = btn('gcr-chip gcr-chip--ghost', 'Done', function(){ pick = null; select(null, true); });
  if(!ps.some(function(p){ return p[0] === cur; })) cur = ps[0][0];
  if(wide()){
    f.appendChild(row(title(kindName(L)), done));
    ps.forEach(function(p){ f.appendChild(sub(p[1])); f.appendChild(propCtl(L, p[0])); });
    f.appendChild(sub('Arrange'));
    var ar = el('div', 'gcr-acts');
    actionsOf(L).forEach(function(a){ ar.appendChild(btn('gcr-chip gcr-act', ic(a[0]) + '<span>' + a[1] + '</span>', a[2])); });
    f.appendChild(ar);
    return f;
  }
  if(pick && L.t === 'text'){ f.appendChild(picker({ get: function(){ return L.color; }, set: function(c){ L.color = c; }, done: function(){ pick = null; renderPanel(); } })); return f; }
  f.appendChild(row(title(kindName(L)), done));
  ps.forEach(function(p){ f.appendChild(sub(p[1])); f.appendChild(propCtl(L, p[0])); });
  return f;
}
var fontIO = null;
function lazyFont(node, id){
  if(!FONTS[id] || !FONTS[id].u || FONTS[id].ok) return;
  if(!W.IntersectionObserver){ ensureFont(id); return; }
  if(!fontIO) fontIO = new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ fontIO.unobserve(e.target); ensureFont(e.target._font); } }); }, { root: null, rootMargin: '120px' });
  node._font = id; fontIO.observe(node);
}

function photosPanel(){
  var f = el('div', 'gcr-pn'), n = count('photo');
  if(wide()) f.appendChild(row(title('Your photos'), el('span', 'gcr-count', n + ' of 8')));
  var r = el('div', 'gcr-tiles gcr-strip');
  r.appendChild(btn('gcr-tile gcr-tile--add', '<span>' + ic('plus') + '</span><em>Add photo</em>', pick8));
  doc.layers.slice().reverse().forEach(function(L){
    if(L.t !== 'photo') return; var a = assets[L.a]; if(!a) return;
    var b = btn('gcr-tile', '', function(){ select(L); }, 'Edit this photo'); b.style.backgroundImage = 'url("' + a.thumb + '")';
    r.appendChild(b);
  });
  f.appendChild(r);
  f.appendChild(note(n ? n + ' of 8 photos. Tap one to edit it.' : 'Up to 8 photos. Move, pinch and turn them on the case.'));
  return f;
}
function pick8(){ if(count('photo') >= 8){ toast('A case holds 8 photos at most'); return; } pickFile(); }

function setTile(s, fn){ return btn('gcr-font gcr-font--set', '<span><img loading="lazy" decoding="async" alt="" src="' + esc(s.t || '') + '"></span><em>' + esc(s.n) + '</em>', fn); }
function textPanel(){
  var f = el('div', 'gcr-pn');
  if(openSet){
    var set = (LIB && LIB.letters || []).filter(function(s){ return s.i === openSet; })[0];
    if(set){
      f.appendChild(row(title(esc(set.n)), btn('gcr-chip gcr-chip--ghost', 'Back', function(){ openSet = null; renderPanel(); })));
      var g = el('div', 'gcr-tiles gcr-strip gcr-tiles--ltr');
      Object.keys(set.ch).forEach(function(ch){
        var b = btn('gcr-tile gcr-tile--pic', '<img loading="lazy" decoding="async" alt="' + esc(ch) + '" src="' + esc(set.ch[ch]) + '">', function(){ addSticker(set.ch[ch], b); });
        g.appendChild(b);
      });
      f.appendChild(g); return f;
    }
    openSet = null;
  }
  var bar = el('div', 'gcr-inrow', '<input type="text" class="gcr-in" placeholder="Type your text" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Type your text">');
  var inp = bar.querySelector('input'); inp.value = draft;
  f.appendChild(bar);
  var out = el('div', 'gcr-txout'); f.appendChild(out);
  function fill(){
    out.innerHTML = '';
    var t = draft.trim(), sets = LIB && LIB.letters || [];
    if(wide()) out.appendChild(sub(t ? 'Pick a style' : 'Fonts'));
    var box = fontTiles(t, '', function(id){ if(t){ addText(t, id); draft = ''; } else { addText('Your text', id); if(sel) startEdit(sel); } }, (t ? 'gcr-fonts--live' : '') + (wide() ? '' : ' gcr-fonts--grid'));
    /* letter sets come first: with words typed, only the sets that can spell them */
    var before = box.firstChild;
    sets.forEach(function(s){
      var b;
      if(t){
        var bare = t.replace(/\s/g, ''), okc = bare.split('').filter(function(ch){ return s.ch[ch] || s.ch[ch.toUpperCase()] || s.ch[ch.toLowerCase()]; }).length;
        if(okc < bare.length) return;
        b = btn('gcr-font gcr-font--set', '<span class="gcr-fpl">' + t.slice(0, 14).split('').map(function(ch){ var u2 = s.ch[ch] || s.ch[ch.toUpperCase()] || s.ch[ch.toLowerCase()]; return u2 ? '<img loading="lazy" alt="" src="' + esc(u2) + '">' : '<i></i>'; }).join('') + '</span><em>' + esc(s.n) + '</em>', function(){ addLetters(t, s.i); draft = ''; });
      } else b = setTile(s, function(){ openSet = s.i; renderPanel(); });
      box.insertBefore(b, before);
    });
    out.appendChild(box);
  }
  on(inp, 'input', function(){ draft = inp.value; fill(); });
  on(inp, 'keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); inp.blur(); } });
  fill();
  return f;
}

/* stickers and backgrounds: a short strip under the case, and the whole shelf one tap away */
var LIBK = { stickers: { f: 'st', name: 'Stickers' }, bgs: { f: 'bg', name: 'Backgrounds' } };
function libGroups(kind){
  var S = LIB[kind];
  return [['', 'All']].concat((S.cats || []).map(function(c){ return ['c:' + c[0], c[1]]; }), (S.sets || []).map(function(s){ return ['s:' + s[0], s[1]]; }));
}
function libItems(kind){
  var S = LIB[kind], st = F[LIBK[kind].f], words = String(st.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return S.items.filter(function(it){
    if(st.k && (it.k || []).indexOf(st.k) < 0) return false;
    if(st.g){ var t = st.g.charAt(0), v = st.g.slice(2); if(t === 's' ? it.s !== v : it.c !== v) return false; }
    if(words.length){ var hay = ((it.g || '') + ' ' + (it.c || '') + ' ' + (it.s || '') + ' ' + (it.k || []).join(' ')).toLowerCase(); for(var i = 0; i < words.length; i++){ if(hay.indexOf(words[i]) < 0) return false; } }
    return true;
  });
}
function libTile(kind, it){
  var b, cur = kind === 'bgs' && isBgL(sel) && assets[sel.a] ? assets[sel.a].src : '';
  if(!it){ return btn('gcr-tile gcr-tile--bg gcr-tile--none' + (hasBgL() || doc.bg.a ? '' : ' is-on'), ic('none'), function(){ doc.bg.a = null; doc.layers = doc.layers.filter(function(L){ return !isBgL(L); }); if(isBgL(sel)) sel = null; commit(); settle(); closeDrawer(); select(sel, true); }, 'No background'); }
  b = btn('gcr-tile gcr-tile--pic' + (kind === 'bgs' ? ' gcr-tile--bg' : '') + (cur && cur === it.u ? ' is-on' : ''), '<img loading="lazy" decoding="async" alt="" src="' + esc(it.t || it.u) + '">', function(){
    if(kind === 'stickers'){ closeDrawer(); addSticker(it.u, b); return; }
    closeDrawer(); addBg(it.u, b);
  });
  return b;
}
function libPanel(kind){
  var f = el('div', 'gcr-pn');
  if(!LIB){ f.appendChild(note('Loading…')); loadLib(); return f; }
  if(wide()){ f.appendChild(libFull(kind, ui.panel)); return f; }
  var st = F[LIBK[kind].f];
  f.appendChild(chips(libGroups(kind), st.g, function(v){ st.g = v; renderPanel(); }));
  var r = el('div', 'gcr-grid gcr-grid--pn' + (kind === 'bgs' ? ' gcr-grid--bg' : ''));
  r.appendChild(btn('gcr-tile gcr-tile--add', '<span>' + ic('search') + '</span><em>' + (kind === 'bgs' ? 'See all' : 'Search') + '</em>', function(){ openDrawer(kind); }));
  var items = libItems(kind);
  lazy(r, (kind === 'bgs' ? [null] : []).concat(items), function(it){ return libTile(kind, it); }, ui.panel);
  f.appendChild(r);
  return f;
}
/* the whole shelf: search, colour, groups, a grid */
function libFull(kind, scroller){
  var f = el('div', 'gcr-full'), st = F[LIBK[kind].f];
  if(kind === 'stickers'){
    var sr = el('div', 'gcr-inrow', '<span class="gcr-inic">' + ic('search') + '</span><input type="search" class="gcr-in gcr-in--s" placeholder="Search stickers" autocomplete="off" aria-label="Search stickers">');
    var q = sr.querySelector('input'), qt = 0; q.value = st.q || ''; f.appendChild(sr);
    on(q, 'input', function(){ st.q = q.value; clearTimeout(qt); qt = setTimeout(fill, 140); });
    if(LIB.colors.length){
      var cr = el('div', 'gcr-sw gcr-strip gcr-sw--filter');
      [['', '']].concat(LIB.colors).forEach(function(c){
        var b = btn('gcr-dot' + (c[0] ? '' : ' gcr-dot--all') + ((st.k || '') === c[0] ? ' is-on' : ''), c[0] ? '' : 'All', function(){ st.k = c[0]; Array.prototype.forEach.call(cr.children, function(x){ x.classList.toggle('is-on', x === b); }); fill(); }, c[0] || 'All colors');
        if(c[0]) b.style.background = c[1];
        cr.appendChild(b);
      });
      f.appendChild(cr);
    }
  }
  var groups = libGroups(kind);
  if(groups.length > 1){ var ch = el('div'); f.appendChild(ch); }
  function drawChips(){ if(!ch) return; ch.innerHTML = ''; ch.appendChild(chips(groups, st.g, function(v){ st.g = v; drawChips(); fill(); })); }
  var holder = el('div', 'gcr-gh'); f.appendChild(holder);
  function fill(){
    var items = libItems(kind); holder.innerHTML = '';
    if(!items.length){ holder.appendChild(note('Nothing here yet. Try another colour or word.')); return; }
    holder.appendChild(lazy(el('div', 'gcr-grid' + (kind === 'bgs' ? ' gcr-grid--bg' : '')), (kind === 'bgs' ? [null] : []).concat(items), function(it){ return libTile(kind, it); }, scroller));
  }
  drawChips(); fill();
  return f;
}
function stickersPanel(){ return libPanel('stickers'); }
function bgsPanel(){ return libPanel('bgs'); }
/* Stickers, Backgrounds and Layers each open the same tall sheet; the Designer behind is blurred */
function sheetOf(name, onClose){
  var bk = el('div', 'gcr-lback'), d = el('div', 'gcr-lsheet'), body = el('div', 'gcr-dbody');
  d.appendChild(row(title(name), btn('gcr-ic', ic('x'), onClose, 'Close')));
  d.appendChild(body); on(bk, 'click', onClose);
  ui.sheet.appendChild(bk); ui.sheet.appendChild(d);
  requestAnimationFrame(function(){ bk.classList.add('is-in'); d.classList.add('is-in'); });
  return { d: d, bk: bk, body: body };
}
function dropSheet(l, now){
  if(now){ l.d.remove(); l.bk.remove(); return; }
  l.d.classList.remove('is-in'); l.bk.classList.remove('is-in');
  setTimeout(function(){ l.d.remove(); l.bk.remove(); }, 380);
}
function openDrawer(kind){
  closeDrawer(true); closeLayers(true);
  var l = sheetOf(LIBK[kind].name, function(){ closeDrawer(); });
  l.body.appendChild(libFull(kind, l.body)); ui.drawer = l;
}
function closeDrawer(now){ if(ui && ui.drawer){ var l = ui.drawer; ui.drawer = null; dropSheet(l, now); } }
/* phones: layers get their own tall sheet over the Designer, closed with the cross */
function openLayers(){
  closeLayers(true); closeDrawer(true);
  ui.lyr = sheetOf('Layers', function(){ closeLayers(); });
  refreshLayers();
}
function refreshLayers(){ if(!ui || !ui.lyr) return; var b = ui.lyr.body, top = b.scrollTop; b.innerHTML = ''; b.appendChild(layersPanel(b)); b.scrollTop = top; }
function closeLayers(now){
  if(!ui || !ui.lyr) return; var l = ui.lyr; ui.lyr = null;
  dropSheet(l, now);
}

function casePanel(){
  var f = el('div', 'gcr-pn'), pcs = CC.phoneColors(), big = wide();
  function setCase(c){ doc.bg.color = c; pick = null; commit(); settle(); renderPanel(); }
  function phones(){
    var pr = el('div', 'gcr-sw gcr-strip');
    pcs.forEach(function(p){
      var b = btn('gcr-dot' + (p.on ? ' is-on' : ''), '', function(){ p.pick(); setTimeout(function(){ syncCam(); renderPanel(); }, 60); }, p.label); b.style.background = p.hex;
      pr.appendChild(b);
    });
    return pr;
  }
  var pk = { wide: big, get: function(){ return doc.bg.color; }, set: function(c){ doc.bg.color = c; } };
  if(!big && pick){ pk.done = function(){ pick = null; renderPanel(); }; f.appendChild(picker(pk)); return f; }
  f.appendChild(modelRow());
  var sets = CASE_SETS.map(function(s){ return [s[0], s[1]]; });
  if(!big && pcs.length) sets.unshift(['phone', 'iPhone']);
  if(caseSet === 'phone' && (big || !pcs.length)) caseSet = 'popular';
  if(big && pcs.length){ f.appendChild(sub('iPhone color')); f.appendChild(phones()); }
  if(big) f.appendChild(sub('Case color'));
  f.appendChild(chips(sets, caseSet, function(v){ caseSet = v; renderPanel(); }));
  if(caseSet === 'phone') f.appendChild(phones());
  else { var sw0 = swatches(CASE_SETS.filter(function(s){ return s[0] === caseSet; })[0][2], doc.bg.color, setCase, big ? null : function(){ pick = { k: 'case' }; renderPanel(); }); sw0.classList.add('gcr-sw--wrap'); f.appendChild(sw0); }
  if(big){ f.appendChild(sub('Any color')); f.appendChild(picker(pk)); }
  return f;
}

/* the phone the case is for: the page's own phone picker, so the bag gets the right model */
function modelRow(){
  var name = (CC.modelName && CC.modelName()) || '';
  var r = el('div', 'gcr-model', '<span class="gcr-mi">' + ic('phone') + '</span><span class="gcr-mt"><em>Phone</em><b></b></span>');
  r.querySelector('b').textContent = name || 'Pick your phone';
  r.appendChild(btn('gcr-chip', name ? 'Change' : 'Pick', changeModel));
  return r;
}
function changeModel(){
  if(!CC.chooseModel) return;
  var t = tab; closeC();
  setTimeout(function(){ CC.chooseModel(function(ok){ setTimeout(function(){ openC({ tab: t }); }, ok ? 700 : 60); }); }, 460);
}
function layerName(L){ return L.t === 'photo' ? 'Photo' : isBgL(L) ? 'Background' : L.t === 'sticker' ? 'Sticker' : (String(L.text || 'Text').trim() || 'Text'); }
function layersPanel(scroller){
  var SC = scroller || ui.panel, f = el('div', 'gcr-pn gcr-lyrs');
  var list = doc.layers.slice().reverse(), rows = [];
  if(wide()) f.appendChild(row(title('Layers'), el('span', 'gcr-count', list.length ? 'Top first' : '')));
  else if(list.length) f.appendChild(note('Top layer first. Drag the handle to move one up or down. Tap one to edit it.'));
  if(!list.length){ f.appendChild(note('Photos, backgrounds, stickers and text you add show up here. Drag them to change what sits on top.')); return f; }
  list.forEach(function(L, idx){
    var r = el('div', 'gcr-lyr' + (sel === L ? ' is-on' : '') + (L.hid ? ' is-hid' : ''), '<button type="button" class="gcr-grip" aria-label="Drag to reorder">' + ic('grip') + '</button><span class="gcr-lth"></span><span class="gcr-ln"></span><button type="button" class="gcr-li" data-a="eye" aria-label="Show or hide">' + ic(L.hid ? 'eyeoff' : 'eye') + '</button><button type="button" class="gcr-li" data-a="del" aria-label="Delete">' + ic('trash') + '</button>');
    r.querySelector('.gcr-ln').textContent = layerName(L);
    var th = r.querySelector('.gcr-lth'), a = assets[L.a];
    if(a && a.thumb) th.style.backgroundImage = 'url("' + a.thumb + '")'; else { th.textContent = 'T'; th.classList.add('gcr-lth--t'); }
    on(r, 'click', function(e){
      var b = e.target.closest('[data-a]');
      if(b){ if(b.getAttribute('data-a') === 'del'){ remove(L); if(scroller) refreshLayers(); else { tab = 'layers'; renderTabs(); renderPanel(); } } else { L.hid = !L.hid; commit(); settle(); if(scroller) refreshLayers(); else renderPanel(); placeSel(); } return; }
      if(e.target.closest('.gcr-grip')) return;
      if(scroller){ closeLayers(); select(L); return; }
      sel = sel === L ? null : L; placeSel(); var top = ui.panel.scrollTop; renderPanel(); ui.panel.scrollTop = top;
    });
    var grip = r.querySelector('.gcr-grip'), d = null;
    on(grip, 'pointerdown', function(e){
      grip.setPointerCapture(e.pointerId); var h = r.offsetHeight + 8; d = { y: e.clientY, h: h, ni: idx, s0: SC.scrollTop }; r.classList.add('is-drag'); e.preventDefault();
    });
    on(grip, 'pointermove', function(e){
      if(!d) return;
      /* near the top or bottom edge of the list, the list moves under the finger */
      var pr = SC.getBoundingClientRect();
      if(e.clientY < pr.top + 22) SC.scrollTop -= 8; else if(e.clientY > pr.bottom - 22) SC.scrollTop += 8;
      var dy = clamp(e.clientY - d.y + SC.scrollTop - d.s0, -idx * d.h, (list.length - 1 - idx) * d.h); d.ni = clamp(Math.round(idx + dy / d.h), 0, list.length - 1);
      r.style.transform = 'translateY(' + dy + 'px)';
      rows.forEach(function(o, j){ if(j === idx) return; var sh = idx < d.ni && j > idx && j <= d.ni ? -d.h : idx > d.ni && j >= d.ni && j < idx ? d.h : 0; o.style.transform = sh ? 'translateY(' + sh + 'px)' : ''; });
    });
    function end(){
      if(!d) return; var ni = d.ni; d = null; r.classList.remove('is-drag');
      if(ni !== idx){ var it = list.splice(idx, 1)[0]; list.splice(ni, 0, it); doc.layers = list.slice().reverse(); commit(); settle(); }
      if(scroller){ refreshLayers(); return; }
      var top = ui.panel.scrollTop; renderPanel(); ui.panel.scrollTop = top;
    }
    on(grip, 'pointerup', end); on(grip, 'pointercancel', end);
    rows.push(r); f.appendChild(r);
  });
  return f;
}

var FIN = [['bri','Exposure'],['con','Contrast'],['hi','Highlights'],['sh','Shadows'],['blk','Blacks'],['sat','Saturation'],['hue','Hue'],['warm','Warmth'],['grain','Grain'],['bloom','Bloom']];
var FTRACK = {
  bri:'linear-gradient(90deg,#2b2a2e,#f4f4f6)', con:'linear-gradient(90deg,#b9b9bf,#2b2a2e 50%,#b9b9bf)', sat:'linear-gradient(90deg,#a3a3a8,#ff5f8a 55%,#ffb347 80%,#3fc1ff)',
  hue:'linear-gradient(90deg,#00ffff,#0080ff,#0000ff,#8000ff,#ff00ff,#ff0080,#ff0000,#ff8000,#ffff00,#80ff00,#00ff00,#00ff80,#00ffff)',
  warm:'linear-gradient(90deg,#5fa8ff,#f1f1f3 50%,#ffab4a)', hi:'linear-gradient(90deg,#9a9aa0,#ffffff)', sh:'linear-gradient(90deg,#1d1c20,#b9b9bf)', blk:'linear-gradient(90deg,#000000,#6b6a70)',
  grain:'linear-gradient(90deg,#e6e6ea,#8a8990)', bloom:'linear-gradient(90deg,#e6e6ea,#fff6e0 60%,#ffe6a8)'
};
function finDial(k, label){
  var rg = k === 'hue' ? [-180, 180] : (k === 'grain' || k === 'bloom') ? [0, 100] : [-100, 100];
  return slider({ label: label, name: label || k, min: rg[0], max: rg[1], val: doc.fin[k], zero: true, track: FTRACK[k], fmt: function(v){ return (v > 0 && rg[0] < 0 ? '+' : '') + v + (k === 'hue' ? '°' : ''); }, set: function(v){ doc.fin[k] = v; }, end: function(){ if(!wide()) markSet(); } });
}
function markSet(){ Array.prototype.forEach.call(ui.panel.querySelectorAll('.gcr-chip[data-fin]'), function(c){ c.classList.toggle('is-set', !!doc.fin[c.getAttribute('data-fin')]); }); var rs = ui.panel.querySelector('[data-reset]'); if(rs) rs.hidden = !finOn(); }
function finishPanel(){
  var f = el('div', 'gcr-pn');
  var rs = btn('gcr-chip gcr-chip--ghost', 'Reset', function(){ doc.fin = Object.assign({}, FIN0); commit(); settle(); renderPanel(); }); rs.setAttribute('data-reset', ''); rs.hidden = !finOn();
  if(true){
    f.appendChild(row(title('Final touches'), rs));
    var list = el('div', 'gcr-dials');
    FIN.forEach(function(t){ list.appendChild(finDial(t[0], t[1])); });
    f.appendChild(list); return f;
  }
  var r = el('div', 'gcr-chips gcr-strip');
  FIN.forEach(function(t){
    var b = btn('gcr-chip' + (finTool === t[0] ? ' is-on' : '') + (doc.fin[t[0]] ? ' is-set' : ''), t[1], function(){ finTool = t[0]; renderPanel(); }); b.setAttribute('data-fin', t[0]);
    r.appendChild(b);
  });
  f.appendChild(r);
  f.appendChild(row(finDial(finTool, ''), rs));
  return f;
}

/* ---------------------------------------------------------------- the sheet */
var toastT = 0;
function toast(t){ if(!ui) return; ui.toast.textContent = t; ui.toast.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(function(){ ui.toast.classList.remove('is-on'); }, 2600); }
function pickFile(){ ui.file.click(); }
function busy(v){ ui.busy.hidden = !v; requestAnimationFrame(function(){ ui.busy.classList.toggle('is-on', !!v); }); }
function build(){
  var css = el('style'); css.textContent = CSS; D.head.appendChild(css);
  var root = el('div', 'gcr'); root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'GRL Case Designer');
  root.innerHTML =
    '<div class="gcr-sheet">' +
      '<div class="gcr-grab" data-grab><i></i></div>' +
      '<div class="gcr-top" data-grab>' +
        '<div class="gcr-tl"><button type="button" class="gcr-ic" data-undo aria-label="Undo">' + ic('undo') + '</button><button type="button" class="gcr-ic" data-redo aria-label="Redo">' + ic('redo') + '</button></div>' +
        '<h3 class="gcr-title">GRL<sup>®</sup> Case Designer</h3>' +
        '<div class="gcr-tr"><button type="button" class="gcr-chip gcr-done" data-close>Done</button></div>' +
      '</div>' +
      '<div class="gcr-host" hidden></div>' +
      '<div class="gcr-stage">' +
        '<div class="gcr-pic"><img class="gcr-phd" alt="" draggable="false"><canvas class="gcr-fr"></canvas><canvas class="gcr-lv"></canvas><img class="gcr-cam" alt="" hidden draggable="false"></div>' +
        '<div class="gcr-veil" hidden aria-hidden="true"><i></i></div>' +
        '<div class="gcr-ovl"><div class="gcr-slot"><i class="gcr-gv" hidden></i><i class="gcr-gh2" hidden></i>' +
          '<div class="gcr-sel" hidden></div></div></div>' +
        '<div class="gcr-hds" hidden><b data-h="tl"></b><b data-h="tr"></b><b data-h="bl"></b><b data-h="br"></b><b data-h="rot" class="gcr-hrot">' + ic('rot') + '</b></div>' +
        '<div class="gcr-rail" hidden role="toolbar" aria-label="Selected item"></div>' +
        '<div class="gcr-toast" role="status" aria-live="polite"></div>' +
      '</div>' +
      '<div class="gcr-tabs gcr-strip" role="tablist"></div>' +
      '<div class="gcr-panel"></div>' +
      '<div class="gcr-foot"><button type="button" class="gcr-btn" data-bag>' + ((W.GRLCC && W.GRLCC.bagLabel) || 'Add to bag') + '</button></div>' +
      '<div class="gcr-busy" hidden role="status" aria-live="polite"><i aria-hidden="true"></i><b>' + ((W.GRLCC && W.GRLCC.busyLabel) || 'Creating your case') + '</b><em>Just a few seconds</em></div>' +
      '<input type="file" accept="image/*" multiple hidden>' +
    '</div>';
  D.body.appendChild(root);
  function q(s){ return root.querySelector(s); }
  ui = { root: root, sheet: q('.gcr-sheet'), stage: q('.gcr-stage'), pic: q('.gcr-pic'), ovl: q('.gcr-ovl'), ph: q('.gcr-phd'), fr: q('.gcr-fr'), lv: q('.gcr-lv'), cam: q('.gcr-cam'), slot: q('.gcr-slot'), sel: q('.gcr-sel'), hds: q('.gcr-hds'), gv: q('.gcr-gv'), gh: q('.gcr-gh2'), rail: q('.gcr-rail'), veil: q('.gcr-veil'),
    host: q('.gcr-host'), tabs: q('.gcr-tabs'), panel: q('.gcr-panel'), toast: q('.gcr-toast'), busy: q('.gcr-busy'), file: q('input[type=file]'), undo: q('[data-undo]'), redo: q('[data-redo]'), drawer: null };
  on(ui.undo, 'click', function(){ go(-1); }); on(ui.redo, 'click', function(){ go(1); });
  on(q('[data-close]'), 'click', function(){ closeC(); });
  on(q('[data-bag]'), 'click', bag);
  on(ui.file, 'change', function(){ var fl = ui.file.files; addFiles(fl); ui.file.value = ''; });
  on(ui.tabs, 'click', function(e){ var b = e.target.closest('[data-tab]'); if(!b) return; var k = b.getAttribute('data-tab'); if(k === 'layers' && !wide()){ openLayers(); return; } sel = null; showTab(k); if((k === 'stickers' || k === 'bgs') && !wide()) openDrawer(k); });
  on(root, 'click', function(e){ if(e.target === root) closeC(); });
  on(root, 'touchmove', function(e){ if(!e.target.closest('.gcr-panel, .gcr-strip, .gcr-dbody')) e.preventDefault(); }, { passive: false });
  on(root, 'focusin', function(e){ if(!wide() && e.target.matches && e.target.matches('.gcr-in, .gcr-ta') && !e.target.closest('.gcr-lsheet')) root.classList.add('is-typing'); });
  on(root, 'focusout', function(e){ if(e.target.matches && e.target.matches('.gcr-in, .gcr-ta')) setTimeout(untype, 60); });
  on(root, 'dragover', function(e){ e.preventDefault(); });
  on(root, 'drop', function(e){ e.preventDefault(); if(e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
  /* slide the sheet down to close it */
  var gd = null;
  Array.prototype.forEach.call(root.querySelectorAll('[data-grab]'), function(g){
    on(g, 'pointerdown', function(e){ if(e.target.closest('button') || wide()) return; gd = { y: e.clientY, t: Date.now() }; g.setPointerCapture(e.pointerId); ui.sheet.style.transition = 'none'; });
    on(g, 'pointermove', function(e){ if(!gd) return; gd.dy = Math.max(0, e.clientY - gd.y); ui.sheet.style.transform = 'translateY(' + gd.dy + 'px)'; });
    function end(){ if(!gd) return; var dy = gd.dy || 0, fastDown = dy > 40 && Date.now() - gd.t < 260; gd = null; ui.sheet.style.transition = ''; ui.sheet.style.transform = ''; if(dy > 130 || fastDown) closeC(); }
    on(g, 'pointerup', end); on(g, 'pointercancel', end);
  });
  ui.ph.crossOrigin = 'anonymous';
  on(ui.ph, 'error', function(){ if(ui.ph.crossOrigin){ var u = ui.ph.getAttribute('src'); ui.ph.removeAttribute('crossorigin'); ui.ph.src = u; } });
  on(ui.ph, 'load', function(){ paint(); if(frameOk || LT) return; try{ var c = cv(8, 8), g = c.getContext('2d'); g.drawImage(ui.ph, 0, 0, 8, 8); var px = g.getImageData(0, 0, 1, 1).data; ui.stage.style.background = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; }catch(e){} });
  bindStage();
  if(W.GRLCC && W.GRLCC.built) W.GRLCC.built(ui, API_UI);
  if(W.ResizeObserver) new ResizeObserver(layoutSoon).observe(ui.stage);
  on(W, 'resize', function(){ layoutSoon(); if(isOpen && wasWide !== null && wasWide !== wide()){ closeDrawer(true); closeLayers(true); renderTabs(); renderPanel(); } });
  on(D, 'keydown', function(e){
    if(!isOpen) return;
    var typing = e.target && e.target.matches && e.target.matches('input, textarea');
    if(e.key === 'Escape'){ if(cropping){ cropping.querySelector('[data-x="0"]').click(); } else if(ui.lyr){ closeLayers(); } else if(ui.drawer){ closeDrawer(); } else closeC(); }
    else if((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && !typing){ e.preventDefault(); go(e.shiftKey ? 1 : -1); }
    else if((e.key === 'Delete' || e.key === 'Backspace') && sel && !typing){ e.preventDefault(); remove(sel); }
  });
  on(D, 'paste', function(e){
    if(!isOpen || !e.clipboardData) return;
    var dt = e.clipboardData;
    var imgs = Array.prototype.slice.call(dt.items || []).filter(function(x){ return x.kind === 'file' && x.type && x.type.indexOf('image/') === 0; });
    var typing = e.target && e.target.matches && e.target.matches('input, textarea, [contenteditable]');
    if(typing && !imgs.length) return;
    /* the page's own reader (GRLCC.readPaste) also takes copied files, image links and images copied from web pages */
    if(CC && CC.readPaste){
      e.preventDefault(); e.stopPropagation();
      Promise.resolve(CC.readPaste(dt)).then(function(m){
        var fl = m ? Array.from(m.values ? m.values() : m) : [];
        if(fl.length) addFiles(fl); else if(!typing) toast('Nothing on the clipboard that can be used as a photo');
      }, function(){ toast('That image could not be pasted. Save it and drop it in instead.'); });
      return;
    }
    if(imgs.length){ e.stopPropagation(); addFiles(imgs.map(function(x){ return x.getAsFile(); })); }
  }, true);
  commit();
}
function vvFit(){ var v = W.visualViewport; if(!v || !ui) return; ui.root.style.height = v.height + 'px'; ui.root.style.top = v.offsetTop + 'px'; layoutSoon(); }
function openC(o){
  CC = W.GRLCC; if(!CC) return;
  if(CC.tabs) CC.tabs.forEach(function(t){ if(!TABS.some(function(x){ return x[0] === t[0]; })) TABS.splice(t[2] == null ? TABS.length : t[2], 0, [t[0], t[1]]); });
  API = CC.api || '';
  if(!ui) build();
  if(!markImg && CC.mark){
    var mi = new Image(); mi.crossOrigin = 'anonymous';
    mi.onload = function(){
      /* the mark is always white, whatever colour its file is */
      var c = cv(mi.naturalWidth, mi.naturalHeight), g = c.getContext('2d'); g.drawImage(mi, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      markImg = c; if(!isEmpty()) settle(0);
    };
    mi.src = CC.mark;
  }
  ui.root.hidden = false; isOpen = true;
  D.documentElement.classList.add('gcr-lock');
  if(W.visualViewport){ W.visualViewport.addEventListener('resize', vvFit); W.visualViewport.addEventListener('scroll', vvFit); vvFit(); }
  requestAnimationFrame(function(){ ui.root.classList.add('is-in'); });
  setKey();
  if(!V){ toast('The preview is still loading. Try again in a moment.'); }
  if(o && o.tab) tab = o.tab;
  sel = null; pick = null; renderTabs(); renderPanel(); btns(); layout();
  setTimeout(layout, 360);
  if(!isEmpty()) settle(0);
  loadLib();
  if(o && o.files) addFiles(o.files);
  else if(o && o.pick) pickFile();
}
function pushToPage(){
  if(!CC) return false;
  if(isEmpty()){ CC.clear(); return false; }
  var keep = null;
  if(frameRev === rev && frameFull){ keep = cv(ui.fr.width, ui.fr.height); keep.getContext('2d').drawImage(ui.fr, 0, 0); }
  CC.setDesign({ art: render(900, {}), make: function(){ return render(SW, {}); }, frame: keep, key: KEY });
  return true;
}
function closeC(silent){
  if(!isOpen) return;
  if(cropping){ cropping.remove(); cropping = null; }
  closeDrawer(true); closeLayers(true);
  if(!silent) pushToPage();
  isOpen = false; ui.root.classList.remove('is-in', 'is-typing');
  D.documentElement.classList.remove('gcr-lock');
  if(W.visualViewport){ W.visualViewport.removeEventListener('resize', vvFit); W.visualViewport.removeEventListener('scroll', vvFit); }
  if(D.activeElement && D.activeElement.blur) D.activeElement.blur();
  setTimeout(function(){ if(!isOpen) ui.root.hidden = true; }, 480);
}
async function bag(){
  if(isEmpty()){ toast('Add a photo, a sticker or some text first'); return; }
  pick = null; select(null, true);
  /* no phone picked yet: step aside so the page can ask for it */
  if(!CC.hasModel()){ closeC(); setTimeout(function(){ CC.clickAdd(); }, 500); return; }
  busy(true);
  try{
    await frameReady(7000);
    pushToPage();
    var r = await CC.addToBag();
    busy(false);
    if(r && r.ok) closeC(true);
    else if(r && r.blocked) closeC(true);
    else toast((r && r.why) || 'That did not go through. Please try again.');
  }catch(e){ busy(false); toast('That did not go through. Please try again.'); }
}

/* ------------------------------------------------------------------- style */
/* one spacing step (--g) between every block, one gutter (--p) round the sheet */
var CSS = [
'html.gcr-lock,html.gcr-lock body{overflow:hidden!important;overscroll-behavior:none}',
'.gcr{--p:20px;--g:16px;--ink:#18171b;--ink2:#3b3a3f;--mut:#8a8890;--fill:#f4f4f6;position:fixed;left:0;right:0;top:0;height:100%;z-index:2147482000;display:flex;align-items:flex-end;justify-content:center;background:rgba(20,18,22,0);transition:background .36s ease;font-family:"DM Sans",-apple-system,system-ui,sans-serif;color:var(--ink);-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%;line-height:1.3}',
'.gcr[hidden],.gcr [hidden]{display:none!important}',
'.gcr.is-in{background:rgba(20,18,22,.36)}',
'.gcr *,.gcr *::before,.gcr *::after{box-sizing:border-box}',
'.gcr button{-webkit-appearance:none;appearance:none;margin:0;border:0;font-family:inherit;cursor:pointer;color:inherit;min-width:0;min-height:0;letter-spacing:0;text-transform:none;box-shadow:none}',
'.gcr svg{display:block;width:18px;height:18px;flex:none}',
'.gcr sup{font-size:.5em;line-height:0;vertical-align:super;margin-left:.04em}',
'.gcr p{margin:0}',
/* the sheet */
'.gcr-sheet{-webkit-user-select:none;user-select:none;position:relative;width:100%;max-width:600px;height:95%;background:#fff;border-radius:38px 38px 0 0;display:flex;flex-direction:column;transform:translateY(104%);transition:transform .46s cubic-bezier(.32,.72,0,1);will-change:transform;overflow:hidden;padding:var(--p) var(--p) calc(var(--p) + env(safe-area-inset-bottom,0px))}',
'.gcr.is-in .gcr-sheet{transform:none}',
'.gcr-grab{position:absolute;left:0;right:0;top:0;height:var(--p);display:flex;align-items:center;justify-content:center;touch-action:none;cursor:grab;z-index:1}',
'.gcr-grab i{width:40px;height:5px;border-radius:99px;background:#dcdce0}',
'.gcr-top{flex:none;height:40px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;touch-action:none;margin-bottom:var(--g)}',
'.gcr-tl{display:flex;gap:8px}.gcr-tr{display:flex;justify-content:flex-end}',
'.gcr-title{margin:0;font:700 16px/1 "Plus Jakarta Sans","DM Sans",sans-serif;letter-spacing:-.01em;color:var(--ink);text-transform:none;white-space:nowrap}',
'.gcr-ic{flex:none;width:40px;height:40px;border-radius:50%;background:var(--fill);display:grid;place-items:center;padding:0;color:var(--ink2);transition:opacity .18s ease}',
'.gcr-ic:disabled{opacity:.34;cursor:default}',
/* the case */
'.gcr-stage{position:relative;flex:1 1 auto;min-height:120px;border-radius:18px;background:var(--fill);overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}',
'.gcr-pic,.gcr-ovl{position:absolute}.gcr-pic{overflow:hidden}.gcr-ovl{pointer-events:none}',
'.gcr-pic>*{position:absolute;display:block;max-width:none;-webkit-user-drag:none;pointer-events:none}',
'.gcr-fr{opacity:0}.gcr-lv{left:0;top:0;opacity:0}',
'.gcr-slot{position:absolute;left:0;top:0;width:2000px;height:3478px;transform-origin:0 0;--u:1px}',
'.gcr-sel{position:absolute;border:calc(var(--u)*1.5) solid #fff;box-shadow:0 0 0 calc(var(--u)*1) rgba(24,23,27,.45),inset 0 0 0 calc(var(--u)*1) rgba(24,23,27,.25);border-radius:calc(var(--u)*3)}',
'.gcr-hds{position:absolute;inset:0;pointer-events:none;z-index:2}',
'.gcr-hds b{position:absolute;width:22px;height:22px;margin:-11px;border-radius:50%;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.3),0 0 0 1px rgba(24,23,27,.1);pointer-events:auto;touch-action:none}',
'.gcr-hds b::after{content:"";position:absolute;inset:-11px;border-radius:50%}',
'.gcr-hds .gcr-hrot{width:30px;height:30px;margin:-15px;display:grid;place-items:center;color:var(--ink2)}',
'.gcr-hds .gcr-hrot svg{width:16px;height:16px;stroke-width:2;pointer-events:none}',
'.gcr-gv,.gcr-gh2{position:absolute;background:#fff;box-shadow:0 0 0 calc(var(--u)*.5) rgba(24,23,27,.4)}',
'.gcr-gv{left:1000px;top:0;width:calc(var(--u)*1.5);height:100%;margin-left:calc(var(--u)*-.75)}.gcr-gh2{top:1739px;left:0;height:calc(var(--u)*1.5);width:100%;margin-top:calc(var(--u)*-.75)}',
'.gcr-rail{position:absolute;right:12px;top:50%;transform:translateY(-50%);z-index:3;display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:26px;background:rgba(236,236,240,.72);-webkit-backdrop-filter:blur(16px) saturate(1.4);backdrop-filter:blur(16px) saturate(1.4)}',
'.gcr-rb{width:40px;height:40px;border-radius:50%;background:transparent;display:grid;place-items:center;padding:0;color:var(--ink2)}.gcr-rb:active{background:rgba(24,23,27,.08)}',
'@media (hover:hover){.gcr-rb:hover{background:rgba(24,23,27,.06)}}',
'@media (max-height:700px){.gcr-rb{width:34px;height:34px}.gcr-rail{gap:2px;padding:5px}}',
'.gcr-toast{position:absolute;left:50%;top:12px;max-width:calc(100% - 40px);transform:translate(-50%,-8px);background:rgba(36,35,40,.92);color:#fff;font:500 13px/1.3 "DM Sans",sans-serif;padding:10px 16px;border-radius:18px;opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease;z-index:4;text-align:center}',
'.gcr-toast.is-on{opacity:1;transform:translate(-50%,0)}',
/* rows that scroll sideways run to the sheet edge and fade there */
'.gcr-strip{display:flex;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;margin-left:calc(var(--p)*-1);margin-right:calc(var(--p)*-1);padding-left:var(--p);padding-right:var(--p);-webkit-mask-image:linear-gradient(90deg,transparent,#000 var(--p),#000 calc(100% - var(--p)),transparent);mask-image:linear-gradient(90deg,transparent,#000 var(--p),#000 calc(100% - var(--p)),transparent)}',
'.gcr-strip::-webkit-scrollbar{display:none}',
/* tabs: words, the open one in a pill */
'.gcr-top{order:0}.gcr-tabs{order:1}.gcr-stage{order:2}.gcr-panel{order:3}.gcr-foot{order:4}',
'.gcr-tabs{flex:none;gap:4px;margin:0 0 var(--g);align-items:center;height:36px}',
'.gcr-tab{flex:none;height:36px;padding:0 14px;border-radius:99px;background:transparent;color:var(--mut);font:600 14px/36px "DM Sans",sans-serif;white-space:nowrap;transition:background .18s ease,color .18s ease}',
'.gcr-tab.is-on{background:var(--ink2);color:#fff}',
/* the panel: one height for every tab, so the case never moves */
'.gcr-panel{flex:none;height:270px;margin-top:var(--g);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;-webkit-overflow-scrolling:touch;margin-left:calc(var(--p)*-1);margin-right:calc(var(--p)*-1);padding:0 var(--p)}',
'.gcr-panel::-webkit-scrollbar{display:none}',
'.gcr-pn{display:flex;flex-direction:column;gap:12px;min-height:100%}',
'.gcr-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:36px}.gcr-row>.gcr-strip{flex:1;min-width:0;margin-right:0;padding-right:var(--p)}.gcr-row>.gcr-dial{flex:1;min-width:0}',
'.gcr-h{font:700 15px/1.2 "Plus Jakarta Sans","DM Sans",sans-serif;letter-spacing:-.01em;color:var(--ink)}',
'.gcr-count{font:500 13px/1 "DM Sans",sans-serif;color:var(--mut)}',
'.gcr-note{font:400 13px/1.4 "DM Sans",sans-serif;color:var(--mut)}',
'.gcr-sub{font:600 11px/1 "DM Sans",sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--mut)}',
'.gcr-stack{display:flex;flex-direction:column;gap:12px}',
/* pills */
'.gcr-chips{gap:6px;align-items:center;flex:none}',
'.gcr-chip{flex:none;position:relative;height:36px;padding:0 14px;border-radius:99px;background:var(--fill);color:var(--ink2);font:600 13px/36px "DM Sans",sans-serif;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;transition:background .18s ease,color .18s ease}',
'.gcr-chip.is-on{background:var(--ink2);color:#fff}',
'.gcr-chip--ghost{background:transparent;color:var(--mut);padding:0 4px}',
'.gcr-chip.is-set::after{content:"";width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.6;margin-left:2px}',
'.gcr-done{height:40px;line-height:40px;padding:0 18px;font-size:14px}',
/* tiles */
'.gcr-tiles{gap:8px;flex:none}',
'.gcr-tile{flex:none;position:relative;width:72px;height:72px;border-radius:18px;background:var(--fill) center/cover no-repeat;padding:0;display:grid;place-items:center;overflow:hidden;transition:transform .15s ease}',
'.gcr-tile:active{transform:scale(.96)}',
'.gcr-tile--add{display:flex;flex-direction:column;gap:6px;align-items:center;justify-content:center;color:var(--ink2);font:600 11px/1 "DM Sans",sans-serif}.gcr-tile--add em{font-style:normal}',
'.gcr-tile--add span{width:30px;height:30px;border-radius:50%;background:#fff;display:grid;place-items:center}.gcr-tile--add svg{width:16px;height:16px}',
'.gcr-tile--pic{padding:8px}.gcr-tile--pic img{width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;-webkit-user-drag:none}',
'.gcr-tile--bg{width:42px;padding:0}.gcr-tile--bg img{object-fit:cover}.gcr-tile--bg.gcr-tile--add{width:72px}.gcr-tile--none{color:var(--mut)}',
'.gcr-tile.is-on{box-shadow:inset 0 0 0 2px var(--ink2)}',
'.gcr-tile.is-busy::after{content:"";position:absolute;inset:0;margin:auto;width:22px;height:22px;border-radius:50%;border:2px solid rgba(255,255,255,.7);border-top-color:var(--ink2);animation:gcrspin .7s linear infinite}.gcr-tile.is-busy img{opacity:.35}',
'.gcr-tiles--ltr .gcr-tile{width:56px;height:72px}',
/* fonts */
'.gcr-fonts{gap:8px;flex:none}',
'.gcr-font{flex:none;min-width:76px;max-width:220px;height:64px;border-radius:18px;background:var(--fill);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:0 14px;color:var(--ink)}',
'.gcr-font span{line-height:1.1;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;display:block;height:26px}.gcr-font span img{height:26px;width:auto;display:inline-block;vertical-align:top}',
'.gcr-font em{font:500 10.5px/1 "DM Sans",sans-serif;color:var(--mut);font-style:normal;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
'.gcr-font.is-on{background:var(--ink2);color:#fff}.gcr-font.is-on em{color:rgba(255,255,255,.7)}',
'.gcr-fpl{display:flex!important;align-items:center;gap:1px}.gcr-fpl i{width:8px}',
/* sliders */
'.gcr-dial{display:flex;align-items:center;gap:12px;height:36px;flex:none}',
'.gcr-dl{flex:0 0 84px;font:600 13px/1 "DM Sans",sans-serif;color:var(--ink2)}',
'.gcr-dial output{flex:0 0 52px;text-align:right;font:600 13px/1 "DM Sans",sans-serif;color:var(--ink2);font-variant-numeric:tabular-nums}',
'.gcr-dial--bare output{display:none}',
'.gcr-dial input[type=range]{-webkit-appearance:none;appearance:none;flex:1;min-width:0;height:28px;margin:0;padding:0;background:transparent;cursor:pointer;--trk:linear-gradient(90deg,#d9d9de,#d9d9de)}',
'.gcr-dial input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:99px;background:var(--trk)}',
'.gcr-dial input[type=range]::-moz-range-track{height:6px;border-radius:99px;background:var(--trk)}',
'.gcr-dial input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-10px;border-radius:50%;background:#fff;border:1px solid rgba(0,0,0,.08);box-shadow:0 1px 4px rgba(0,0,0,.14)}',
'.gcr-dial input[type=range]::-moz-range-thumb{width:26px;height:26px;border-radius:50%;background:#fff;border:1px solid rgba(0,0,0,.08);box-shadow:0 1px 4px rgba(0,0,0,.14)}',
'.gcr-dials{display:flex;flex-direction:column;gap:8px}',
/* typing */
'.gcr-inrow{position:relative;display:flex;gap:8px;flex:none}',
'.gcr-in,.gcr-ta{-webkit-user-select:text;user-select:text;flex:1;width:100%;height:48px;border:0;border-radius:18px;background:var(--fill);padding:0 16px;font:500 16px/48px "DM Sans",sans-serif;color:var(--ink);outline:none;-webkit-appearance:none;appearance:none;margin:0;box-shadow:none}',
'.gcr-in::placeholder,.gcr-ta::placeholder{color:#a3a2a8}',
'.gcr-in:focus,.gcr-ta:focus{box-shadow:inset 0 0 0 1.5px var(--ink2)}',
'.gcr-ta{display:block;resize:none;height:76px;line-height:1.3;padding:14px 16px}',
'.gcr-inrow--ta{align-items:flex-end}',
'.gcr-in--s{padding-left:44px}.gcr-inic{position:absolute;left:16px;top:15px;color:var(--mut);pointer-events:none}',
'.gcr-txout{flex:none}',
/* colours: rounded squares */
'.gcr-sw{gap:8px;align-items:center;flex:none;padding-top:3px;padding-bottom:3px}',
'.gcr-dot{flex:none;width:44px;height:44px;border-radius:14px;padding:0;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12);position:relative;display:block}',
'.gcr-dot.is-on{box-shadow:0 0 0 2px #fff,0 0 0 3.5px var(--ink2)}',
'.gcr-dot--pick{background:conic-gradient(from 210deg,#ff5f5f,#ffd84d,#7be07b,#5fd7ff,#6f7bff,#ff5fb7,#ff5f5f)}',
'.gcr-dot--pick i{position:absolute;inset:11px;border-radius:8px;background:var(--own,#fff)}',
'.gcr-sw--filter .gcr-dot{width:32px;height:32px;border-radius:10px}.gcr-dot--all{width:auto!important;padding:0 12px;background:var(--fill);box-shadow:none;font:600 12px/32px "DM Sans",sans-serif;color:var(--ink2)}.gcr-dot--all.is-on{background:var(--ink2);color:#fff;box-shadow:none}',
/* our colour picker */
'.gcr-pk{display:flex;flex-direction:column;gap:12px;flex:none}',
'.gcr-sv{position:relative;height:80px;border-radius:18px;touch-action:none;cursor:crosshair;background-image:linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,rgba(255,255,255,0))}',
'.gcr-sv i{position:absolute;width:24px;height:24px;margin:-12px;border-radius:50%;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.35);pointer-events:none}',
'.gcr-pkc{flex:none;width:36px;height:36px;border-radius:12px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}',
'.gcr-pkx{flex:none;font:600 13px/1 "DM Sans",sans-serif;font-style:normal;color:var(--ink2);font-variant-numeric:tabular-nums;width:68px;text-align:right}',
/* layers */
'.gcr-lyrs{gap:8px}',
'.gcr-lyr{position:relative;flex:none;display:flex;align-items:center;gap:8px;height:52px;padding:0 6px 0 4px;border-radius:18px;background:var(--fill);transition:transform .18s ease,box-shadow .18s ease,background .18s ease}',
'.gcr-lyr.is-on{box-shadow:inset 0 0 0 1.5px var(--ink2)}.gcr-lyr.is-hid .gcr-lth,.gcr-lyr.is-hid .gcr-ln{opacity:.4}',
'.gcr-lyr.is-drag{z-index:2;transition:none;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,.14)}',
'.gcr-grip,.gcr-li{flex:none;width:36px;height:36px;border-radius:50%;background:none;display:grid;place-items:center;padding:0;color:var(--mut)}.gcr-grip{touch-action:none;cursor:grab}',
'.gcr-lth{flex:none;width:36px;height:36px;border-radius:10px;background:#fff center/contain no-repeat;box-shadow:inset 0 0 0 1px rgba(0,0,0,.06)}',
'.gcr-lth--t{display:grid;place-items:center;font:700 15px/1 "Plus Jakarta Sans",sans-serif;color:var(--ink2)}',
'.gcr-ln{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 14px/1.2 "DM Sans",sans-serif;color:var(--ink);margin-left:4px}',
/* add to bag */
'.gcr-foot{flex:none;display:none;padding-top:var(--g)}',
'.gcr .gcr-btn{flex:1;height:54px;border-radius:27px;background:var(--ink2);color:#fff!important;-webkit-text-fill-color:#fff;opacity:1;font:600 15px/1 "DM Sans",sans-serif;letter-spacing:.01em}',
'.gcr.is-typing .gcr-foot,.gcr.is-typing .gcr-tabs{display:none}',
'.gcr-busy{position:absolute;inset:0;z-index:20;background:rgba(255,255,255,.97);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;opacity:0;transition:opacity .25s ease}',
'.gcr-busy.is-on{opacity:1}',
'.gcr-busy i{width:34px;height:34px;border-radius:50%;border:2px solid #e6e5e8;border-top-color:var(--ink2);animation:gcrspin .8s linear infinite}',
'.gcr-busy b{font:600 18px/1.2 "Plus Jakarta Sans",sans-serif;letter-spacing:-.01em}.gcr-busy em{font:400 13px/1.3 "DM Sans",sans-serif;color:var(--mut);font-style:normal;margin-top:-10px}',
'@keyframes gcrspin{to{transform:rotate(360deg)}}',
/* the whole shelf, over the sheet */
'.gcr-drawer{position:absolute;inset:0;z-index:12;background:#fff;display:flex;flex-direction:column;gap:var(--g);padding:var(--p) var(--p) 0;opacity:0;transform:translateY(16px);transition:opacity .2s ease,transform .26s cubic-bezier(.22,.8,.26,1)}',
'.gcr-drawer.is-in{opacity:1;transform:none}',
'.gcr-drawer>.gcr-row{flex:none;min-height:40px}',
'.gcr-dbody{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;margin:0 calc(var(--p)*-1);padding:0 var(--p) calc(var(--p) + env(safe-area-inset-bottom,0px))}.gcr-dbody::-webkit-scrollbar{display:none}',
'.gcr-full{display:flex;flex-direction:column;gap:12px}',
'.gcr-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
'.gcr-grid .gcr-tile{width:auto;height:auto;aspect-ratio:1}.gcr-grid--bg .gcr-tile{aspect-ratio:2000/3478;width:auto}',
'.gcr-grid--bg{grid-template-columns:repeat(5,minmax(0,1fr))}.gcr-grid--pn .gcr-tile--add{aspect-ratio:1}.gcr-grid--bg.gcr-grid--pn .gcr-tile--add{aspect-ratio:2000/3478}',
/* the loading screen over the case while its picture is on the way */
'.gcr-veil{position:absolute;inset:0;z-index:1;background:#fff;display:grid;place-items:center;opacity:0;transition:opacity .26s ease;pointer-events:none}.gcr-veil.is-on{opacity:1}',
'.gcr-veil i{width:26px;height:26px;border-radius:50%;border:2px solid #ececef;border-top-color:var(--ink2);animation:gcrspin .8s linear infinite}',
/* phones: layers in their own sheet */
'.gcr-lback{position:absolute;inset:0;z-index:13;background:rgba(20,18,22,0);-webkit-backdrop-filter:blur(0);backdrop-filter:blur(0);transition:background .3s ease,backdrop-filter .3s ease,-webkit-backdrop-filter .3s ease}.gcr-lback.is-in{background:rgba(20,18,22,.16);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}',
'.gcr-lsheet{position:absolute;left:0;right:0;bottom:0;height:80%;z-index:14;background:#fff;border-radius:30px 30px 0 0;display:flex;flex-direction:column;gap:var(--g);padding:var(--p) var(--p) 0;transform:translateY(102%);transition:transform .38s cubic-bezier(.32,.72,0,1)}',
'.gcr-lsheet.is-in{transform:none}.gcr-lsheet>.gcr-row{flex:none;min-height:40px}',
/* fonts as a grid, colours that wrap */
'.gcr-fonts--grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));overflow:visible;margin-left:0;margin-right:0;padding-left:0;padding-right:0;-webkit-mask-image:none;mask-image:none}.gcr-fonts--grid .gcr-font{max-width:none;min-width:0}',
'.gcr-sw--wrap{flex-wrap:wrap;overflow:visible;margin-left:0;margin-right:0;padding-left:3px;padding-right:0;-webkit-mask-image:none;mask-image:none}',
/* the phone */
'.gcr-model{flex:none;display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 10px;border-radius:18px;background:var(--fill)}',
'.gcr-mi{flex:none;width:40px;height:40px;border-radius:13px;background:#fff;display:grid;place-items:center;color:var(--ink2)}',
'.gcr-mt{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.gcr-mt em{font:600 10.5px/1 "DM Sans",sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-style:normal}',
'.gcr-mt b{font:600 14px/1.2 "DM Sans",sans-serif;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gcr-model .gcr-chip{background:#fff}',
/* cropping */
'.gcr-crop{position:absolute;inset:0;background:#18171b;z-index:6;touch-action:none}',
'.gcr-crop-a{position:absolute;touch-action:none}.gcr-crop-a img{position:absolute;inset:0;width:100%;height:100%;display:block;-webkit-user-drag:none;pointer-events:none;max-width:none}',
'.gcr-crop-r{position:absolute;border:1.5px solid #fff;box-shadow:0 0 0 9999px rgba(24,23,27,.62);cursor:move}',
'.gcr-crop-r i{position:absolute;width:22px;height:22px;margin:-11px;border-radius:50%;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.35)}.gcr-crop-r i::after{content:"";position:absolute;inset:-10px}',
'.gcr-crop-r i[data-c=tl]{left:0;top:0}.gcr-crop-r i[data-c=tr]{left:100%;top:0}.gcr-crop-r i[data-c=bl]{left:0;top:100%}.gcr-crop-r i[data-c=br]{left:100%;top:100%}',
'.gcr-crop-b{position:absolute;left:0;right:0;bottom:16px;display:flex;justify-content:center;gap:8px}.gcr-crop-b .gcr-chip{height:40px;line-height:40px;padding:0 22px;background:rgba(255,255,255,.16);color:#fff}.gcr-crop-b .gcr-chip.is-on{background:#fff;color:var(--ink)}',
'@media (max-height:760px){.gcr-panel{height:220px}}',
'@media (max-height:660px){.gcr-panel{height:176px}.gcr{--g:12px}}',
/* desktop: the case on the left, everything else in one calm column */
'@media (min-width:900px){',
'.gcr{--p:32px;--g:24px;align-items:center}',
'.gcr-sheet{max-width:1120px;width:calc(100% - 64px);height:min(90%,820px);border-radius:38px;display:grid;grid-template-columns:minmax(0,1fr) 400px;grid-template-rows:auto auto minmax(0,1fr) auto;column-gap:var(--p);padding:var(--p);transform:translateY(118%)}',
'.gcr-grab{display:none}.gcr-top{grid-column:1/-1;touch-action:auto}',
'.gcr-stage{grid-column:1;grid-row:2/5;min-height:0;border-radius:24px}',
'.gcr-strip{margin-left:0;margin-right:0;padding-left:0;padding-right:0;-webkit-mask-image:none;mask-image:none;flex-wrap:wrap;overflow:visible}',
'.gcr-tabs{grid-column:2;grid-row:2;margin:0;height:auto;row-gap:4px}',
'.gcr-panel{grid-column:2;grid-row:3;height:auto;margin-left:0;margin-right:-12px;padding:0 12px 0 0}',
'.gcr-pn{gap:16px}.gcr-sub{margin-top:8px}.gcr-pn>.gcr-sub:first-child{margin-top:0}',
'.gcr-foot{grid-column:2;grid-row:4;display:flex}',
'.gcr-row>.gcr-strip{padding-right:0}',
'.gcr-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.gcr-tiles .gcr-tile{width:auto;height:auto;aspect-ratio:1}',
'.gcr-tiles--ltr{grid-template-columns:repeat(6,minmax(0,1fr))}',
'.gcr-fonts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.gcr-font{max-width:none;min-width:0;height:72px}.gcr-fonts--live{grid-template-columns:repeat(2,minmax(0,1fr))}',
'.gcr-sw{gap:8px}.gcr-dot{width:40px;height:40px;border-radius:13px}',
'.gcr-sv{height:112px}',
'.gcr-acts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.gcr-act{height:44px;justify-content:center;gap:8px;padding:0 10px;border-radius:18px}.gcr-act svg{width:16px;height:16px}',
'.gcr-dial{height:40px}',
'}',
'@media (prefers-reduced-motion:reduce){.gcr,.gcr-sheet,.gcr *{transition-duration:.01ms!important}.gcr-busy i{animation-duration:2.4s}}'
].join('\n');

function reset(){ doc = blank(); sel = null; pick = null; hist = []; hi = -1; commit(); rev++; frameRev = rev; if(ui){ renderTabs(); renderPanel(); placeSel(); paint(); } }
function swap(nd){
  var old = { doc: doc, hist: hist, hi: hi, key: KEY };
  closeDrawer(true); closeLayers(true); if(cropping){ cropping.remove(); cropping = null; }
  doc = (nd && nd.doc) ? nd.doc : blank(); hist = (nd && nd.hist) ? nd.hist : []; hi = (nd && nd.hi != null) ? nd.hi : -1;
  sel = null; pick = null; if(hi < 0) commit();
  doc.layers.forEach(function(L){ L._k = ''; if(L.font) ensureFont(L.font); });
  rev++; frameOk = false; frameRev = -1; frameFull = false;
  if(ui){ btns(); renderTabs(); renderPanel(); placeSel(); paint(); if(isOpen && !isEmpty()) settle(0); }
  return old;
}
function rekey(){ if(isOpen){ setKey(); layout(); setTimeout(layout, 120); if(!isEmpty()) settle(0); else paint(); } }
var API_UI = { slider: slider, commit: function(){ commit(); }, touch: function(){ touch(); }, btn: btn, row: row, title: title, sub: sub, chips: chips, swatches: swatches, picker: picker, el: el, ic: ic, toast: toast, settle: function(d){ settle(d); }, render: function(){ renderPanel(); }, wide: wide };
W.GRLDesignerCore = { open: openC, close: closeC, empty: isEmpty, reset: reset, swap: swap, rekey: rekey, isOpen: function(){ return isOpen; },
  print: function(w, o){ return render(w || SW, o || {}); }, doc: function(){ return doc; }, size: { w: SW, h: SH },
  asset: function(id){ return assets[id]; }, assetIds: function(){ return Object.keys(assets); }, addAsset: addAsset, loadUrl: loadUrl, busy: busy, toast: toast, settle: function(d){ settle(d); }, _dbg: function(){ return { doc: doc, sel: sel, rev: rev, frameRev: frameRev, frameFull: frameFull, key: KEY, lib: LIB, hist: hist.length, hi: hi, light: !!LT }; } };
})();
