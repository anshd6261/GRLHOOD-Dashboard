//@target photoshop
/*
  GRLHOOD Extract  v2.0
  ---------------------------------------------------------------------------
  Turns the open Photoshop mockup into a "package" folder the GRLHOOD Pipeline
  website can rebuild without Photoshop:

    manifest.json        every layer: tree, opacity, fill, blend mode, clipping,
                         masks, layer effects, smart-object transform, adjustment
                         settings, plus the visibility of every layer in every
                         layer comp
    layers/L<id>.png     each layer on its own, trimmed, effects baked in
    layers/L<id>_raw.png the same layer without effects (only if it has effects)
    masks/M<id>.png      masks of groups, adjustment layers and smart objects
    so/S<n>.png          the contents of each smart object (the design slots)
    comps/C<nn>.png      what Photoshop renders for each layer comp (used by the
                         website to check its own render against Photoshop)
    comps/base.png       the document exactly as it was when the script ran

  HOW TO RUN:  open the mockup PSD  ->  File > Scripts > Browse...  ->  this file.
  The script works on a temporary copy. Your PSD is never modified or saved.

  Written in ExtendScript (ES3): no JSON, no Array.map/forEach/indexOf.
*/
(function () {

    var VERSION = '2.0.0';

    // ------------------------------------------------------------------ ids
    function cTID(s) { return charIDToTypeID(s); }
    function sTID(s) { return stringIDToTypeID(s); }
    function tidName(t) {
        var s = '';
        try { s = typeIDToStringID(t); } catch (e1) { s = ''; }
        if (!s) { try { s = typeIDToCharID(t); } catch (e2) { s = String(t); } }
        return s;
    }

    // ----------------------------------------------------------------- json
    function pad(n, w) { var s = String(n); while (s.length < w) { s = '0' + s; } return s; }
    function esc(s) {
        var out = '', i, c, code;
        s = String(s);
        for (i = 0; i < s.length; i++) {
            c = s.charAt(i); code = s.charCodeAt(i);
            if (c === '"') { out += '\\"'; }
            else if (c === '\\') { out += '\\\\'; }
            else if (code === 10) { out += '\\n'; }
            else if (code === 13) { out += '\\r'; }
            else if (code === 9) { out += '\\t'; }
            else if (code < 32 || code > 126) { out += '\\u' + pad(code.toString(16), 4); }
            else { out += c; }
        }
        return out;
    }
    function num(v) {
        if (!isFinite(v)) { return 'null'; }
        if (Math.floor(v) === v) { return String(v); }
        return String(Math.round(v * 10000) / 10000);
    }
    function toJSON(v) {
        var t, a, i, k, parts;
        if (v === null || v === undefined) { return 'null'; }
        t = typeof v;
        if (t === 'number') { return num(v); }
        if (t === 'boolean') { return v ? 'true' : 'false'; }
        if (t === 'string') { return '"' + esc(v) + '"'; }
        if (v instanceof Array) {
            a = [];
            for (i = 0; i < v.length; i++) { a.push(toJSON(v[i])); }
            return '[' + a.join(',') + ']';
        }
        if (t === 'object') {
            parts = [];
            for (k in v) {
                if (v.hasOwnProperty(k)) {
                    if (typeof v[k] === 'function' || v[k] === undefined) { continue; }
                    parts.push('"' + esc(k) + '":' + toJSON(v[k]));
                }
            }
            return '{' + parts.join(',') + '}';
        }
        return 'null';
    }
    function writeText(path, text) {
        var f = new File(path);
        f.encoding = 'UTF-8';
        f.lineFeed = 'Unix';
        if (!f.open('w')) { throw new Error('cannot write ' + path); }
        f.write(text);
        f.close();
    }

    // --------------------------------------------- action descriptor -> object
    var MAX_DEPTH = 9;
    function readValue(d, key, depth) {
        var t, o;
        try { t = d.getType(key); } catch (e0) { return null; }
        try {
            if (t == DescValueType.BOOLEANTYPE) { return d.getBoolean(key); }
            if (t == DescValueType.INTEGERTYPE) { return d.getInteger(key); }
            if (t == DescValueType.DOUBLETYPE) { return d.getDouble(key); }
            if (t == DescValueType.STRINGTYPE) { return d.getString(key); }
            if (t == DescValueType.UNITDOUBLE) {
                return { _unit: tidName(d.getUnitDoubleType(key)), _value: d.getUnitDoubleValue(key) };
            }
            if (t == DescValueType.ENUMERATEDTYPE) {
                return { _enum: tidName(d.getEnumerationType(key)), _value: tidName(d.getEnumerationValue(key)) };
            }
            if (t == DescValueType.OBJECTTYPE) {
                if (depth >= MAX_DEPTH) { return { _obj: tidName(d.getObjectType(key)), _cut: true }; }
                o = descToObj(d.getObjectValue(key), depth + 1);
                o._obj = tidName(d.getObjectType(key));
                return o;
            }
            if (t == DescValueType.LISTTYPE) {
                if (depth >= MAX_DEPTH) { return []; }
                return listToArr(d.getList(key), depth + 1);
            }
            if (t == DescValueType.REFERENCETYPE) { return refToObj(d.getReference(key)); }
            if (t == DescValueType.CLASSTYPE) { return { _class: tidName(d.getClass(key)) }; }
            if (t == DescValueType.ALIASTYPE) {
                try { return { _path: d.getPath(key).fsName }; } catch (e1) { return { _path: null }; }
            }
            if (t == DescValueType.LARGEINTEGERTYPE) { return d.getLargeInteger(key); }
            if (t == DescValueType.RAWTYPE) { return { _raw: true }; }
        } catch (e2) { return null; }
        return null;
    }
    function descToObj(desc, depth) {
        var o = {}, i, key;
        for (i = 0; i < desc.count; i++) {
            key = desc.getKey(i);
            o[tidName(key)] = readValue(desc, key, depth);
        }
        return o;
    }
    function listToArr(list, depth) {
        var a = [], i;
        for (i = 0; i < list.count; i++) { a.push(readValue(list, i, depth)); }
        return a;
    }
    function refToObj(ref) {
        var out = [], r = ref, guard = 0, o, form;
        while (r && guard < 8) {
            guard++;
            o = {};
            try { o._ref = tidName(r.getDesiredClass()); } catch (e0) { o._ref = ''; }
            try { form = r.getForm(); } catch (e1) { break; }
            try {
                if (form == ReferenceFormType.ENUMERATED) {
                    o._enum = tidName(r.getEnumeratedType());
                    o._value = tidName(r.getEnumeratedValue());
                } else if (form == ReferenceFormType.IDENTIFIER) { o._id = r.getIdentifier(); }
                else if (form == ReferenceFormType.INDEX) { o._index = r.getIndex(); }
                else if (form == ReferenceFormType.NAME) { o._name = r.getName(); }
                else if (form == ReferenceFormType.PROPERTY) { o._property = tidName(r.getProperty()); }
                else if (form == ReferenceFormType.OFFSET) { o._offset = r.getOffset(); }
            } catch (e2) { }
            out.push(o);
            try { r = r.getContainer(); } catch (e3) { r = null; }
        }
        return out.length === 1 ? out[0] : out;
    }

    // ------------------------------------------------------- layer plumbing
    function descById(id) {
        var r = new ActionReference();
        r.putIdentifier(cTID('Lyr '), id);
        return executeActionGet(r);
    }
    function selectById(id) {
        var d = new ActionDescriptor(), r = new ActionReference();
        r.putIdentifier(cTID('Lyr '), id);
        d.putReference(cTID('null'), r);
        d.putBoolean(cTID('MkVs'), false);
        executeAction(cTID('slct'), d, DialogModes.NO);
    }
    function has(d, name) { try { return d.hasKey(sTID(name)); } catch (e) { return false; } }
    function getBool(d, name, dflt) { try { return has(d, name) ? d.getBoolean(sTID(name)) : dflt; } catch (e) { return dflt; } }
    function getInt(d, name, dflt) { try { return has(d, name) ? d.getInteger(sTID(name)) : dflt; } catch (e) { return dflt; } }
    function getDbl(d, name, dflt) { try { return has(d, name) ? d.getDouble(sTID(name)) : dflt; } catch (e) { return dflt; } }
    function getObj(d, name) {
        var o;
        try {
            if (!has(d, name)) { return null; }
            o = readValue(d, sTID(name), 0);
            return o;
        } catch (e) { return null; }
    }
    function px(u) { try { return u.as('px'); } catch (e) { return Number(u); } }
    function boundsOf(d, name) {
        var b;
        try {
            if (!has(d, name)) { return null; }
            b = d.getObjectValue(sTID(name));
            return [
                b.getUnitDoubleValue(sTID('left')), b.getUnitDoubleValue(sTID('top')),
                b.getUnitDoubleValue(sTID('right')), b.getUnitDoubleValue(sTID('bottom'))
            ];
        } catch (e) { return null; }
    }
    var KINDS = {
        1: 'pixel', 2: 'adjustment', 3: 'text', 4: 'shape', 5: 'smart', 6: 'video', 7: 'group',
        8: '3d', 9: 'gradient', 10: 'pattern', 11: 'solid', 12: 'pixel', 13: 'groupEnd'
    };

    // ----------------------------------------------------------------- state
    var src, work, tmp, tmpBase, outDir, W, H, RES;
    var layers = [];        // manifest entries, document order top -> bottom
    var layerRefs = [];     // { info, layer }  (same order)
    var errors = [], warnings = [];
    var smartObjects = {}, soCount = 0;
    var win = null, step = 0, total = 1;
    var opts = { so: true, refs: true, masks: true, raw: true };

    function note(list, msg, id) { list.push(id ? { layer: id, msg: String(msg) } : { msg: String(msg) }); }
    function tick(msg) {
        step++;
        if (!win) { return; }
        try {
            win.pb.value = Math.min(step, total);
            win.st.text = msg;
            win.update();
        } catch (e) { }
    }

    // --------------------------------------------------------- read a layer
    function readLayer(layer, parentId, isGroup) {
        var id = layer.id, d, info, k, mode, so, som, tk;
        info = { id: id, name: String(layer.name), parent: parentId, kind: isGroup ? 'group' : 'pixel' };
        try { d = descById(id); } catch (e0) {
            note(errors, 'cannot read layer: ' + e0, id);
            info.visible = false; info.opacity = 100; info.fill = 100; info.blend = 'normal';
            return info;
        }
        k = getInt(d, 'layerKind', isGroup ? 7 : 1);
        info.kind = isGroup ? 'group' : (KINDS[k] || 'pixel');
        info.visible = getBool(d, 'visible', true);
        info.opacity = Math.round(getInt(d, 'opacity', 255) / 255 * 10000) / 100;
        info.fill = Math.round(getInt(d, 'fillOpacity', 255) / 255 * 10000) / 100;
        mode = 'normal';
        try { mode = tidName(d.getEnumerationValue(sTID('mode'))); } catch (e1) { }
        info.blend = mode;
        info.clip = getBool(d, 'group', false);
        info.bounds = boundsOf(d, 'bounds');
        info.boundsNoFx = boundsOf(d, 'boundsNoEffects');

        // masks
        if (getBool(d, 'hasUserMask', false)) {
            info.mask = {
                enabled: getBool(d, 'userMaskEnabled', true),
                density: Math.round(getInt(d, 'userMaskDensity', 255) / 255 * 10000) / 100,
                feather: getDbl(d, 'userMaskFeather', 0),
                linked: getBool(d, 'userMaskLinked', true)
            };
        }
        if (getBool(d, 'hasVectorMask', false)) {
            info.vmask = {
                enabled: getBool(d, 'vectorMaskEnabled', true),
                density: Math.round(getInt(d, 'vectorMaskDensity', 255) / 255 * 10000) / 100,
                feather: getDbl(d, 'vectorMaskFeather', 0)
            };
        }

        // layer effects (raw descriptor: the website interprets it)
        if (has(d, 'layerEffects')) {
            info.fx = getObj(d, 'layerEffects');
            info.fxOn = getBool(d, 'layerFXVisible', true);
        }

        // smart object
        if (info.kind === 'smart') {
            so = getObj(d, 'smartObject');
            som = getObj(d, 'smartObjectMore');
            info.so = { uid: '', transform: null, nonAffine: null, size: null, res: 0, linked: false, file: '', warp: null, filters: false };
            if (som) {
                info.so.uid = som.ID || '';
                info.so.transform = som.transform || null;
                info.so.nonAffine = som.nonAffineTransform || null;
                info.so.size = som.size ? [som.size.width, som.size.height] : null;
                info.so.res = som.resolution && som.resolution._value ? som.resolution._value : (som.resolution || 0);
                if (som.warp) { info.so.warp = som.warp; }
                if (som.quiltWarp) { info.so.quiltWarp = som.quiltWarp; }
            }
            if (so) {
                info.so.file = so.fileReference || '';
                info.so.linked = !!so.linked;
                if (so.filterFX) { info.so.filters = true; }
                if (!info.so.uid && so.documentID) { info.so.uid = so.documentID; }
            }
            if (!info.so.uid) { info.so.uid = 'layer-' + id; }
        }

        // adjustment + fill layers
        if (has(d, 'adjustment')) { info.adj = getObj(d, 'adjustment'); }

        // text (just the string, for reference)
        if (info.kind === 'text') {
            tk = getObj(d, 'textKey');
            if (tk && tk.textKey) { info.text = String(tk.textKey).substr(0, 400); }
        }
        return info;
    }

    function walk(container, parentId, childList) {
        var i, layer, isGroup, info;
        for (i = 0; i < container.layers.length; i++) {
            layer = container.layers[i];
            isGroup = (layer.typename === 'LayerSet');
            info = readLayer(layer, parentId, isGroup);
            childList.push(info.id);
            layers.push(info);
            layerRefs.push({ info: info, layer: layer });
            if (isGroup) {
                info.children = [];
                walk(layer, info.id, info.children);
            }
        }
    }

    // ------------------------------------------------------------ temp doc
    function makeTmp() {
        tmp = app.documents.add(new UnitValue(W, 'px'), new UnitValue(H, 'px'), RES, 'grl_extract_tmp',
            NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
        tmpBase = tmp.activeHistoryState;
    }
    function resetTmp() {
        var ok = false;
        try {
            app.activeDocument = tmp;
            tmp.activeHistoryState = tmpBase;
            ok = (px(tmp.width) === W && px(tmp.height) === H && tmp.layers.length === 1);
        } catch (e) { ok = false; }
        if (!ok) {
            try { tmp.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) { }
            makeTmp();
        }
    }
    function savePng(doc, path) {
        var o = new PNGSaveOptions();
        o.compression = 6;
        o.interlaced = false;
        doc.saveAs(new File(path), o, true, Extension.LOWERCASE);
    }
    /* trims the temp doc to the pixels of its content and saves it.
       returns [left, top, right, bottom] in document pixels, or null if empty */
    function trimAndSave(path) {
        var w1, h1, w2, h2, left, top;
        try { tmp.trim(TrimType.TRANSPARENT, true, true, false, false); } catch (e1) { return null; }
        w1 = px(tmp.width); h1 = px(tmp.height);
        left = W - w1; top = H - h1;
        try { tmp.trim(TrimType.TRANSPARENT, false, false, true, true); } catch (e2) { return null; }
        w2 = px(tmp.width); h2 = px(tmp.height);
        if (w2 < 1 || h2 < 1) { return null; }
        savePng(tmp, path);
        return [left, top, left + w2, top + h2];
    }
    function isEmptyLayer(L) {
        var b;
        try {
            b = L.bounds;
            return (px(b[2]) - px(b[0]) <= 0) || (px(b[3]) - px(b[1]) <= 0);
        } catch (e) { return false; }
    }
    function hideEffects() {
        var d, l, r;
        try {
            d = new ActionDescriptor(); l = new ActionList(); r = new ActionReference();
            r.putClass(cTID('Lefx'));
            r.putEnumerated(cTID('Lyr '), cTID('Ordn'), cTID('Trgt'));
            l.putReference(r);
            d.putList(cTID('null'), l);
            executeAction(cTID('Hd  '), d, DialogModes.NO);
            return true;
        } catch (e1) { }
        try {
            d = new ActionDescriptor(); r = new ActionReference();
            r.putEnumerated(cTID('Lyr '), cTID('Ordn'), cTID('Trgt'));
            d.putReference(cTID('null'), r);
            executeAction(sTID('disableLayerStyle'), d, DialogModes.NO);
            return true;
        } catch (e2) { }
        return false;
    }
    /* copies one layer of the work doc into the empty temp doc and makes it
       plain: visible, unclipped, normal blend, 100% opacity */
    function bringToTmp(layer) {
        var L;
        app.activeDocument = work;
        layer.duplicate(tmp, ElementPlacement.PLACEATBEGINNING);
        app.activeDocument = tmp;
        L = tmp.layers[0];
        tmp.activeLayer = L;
        try { if (L.allLocked) { L.allLocked = false; } } catch (e0) { }
        try { if (L.grouped) { L.grouped = false; } } catch (e1) { }
        try { L.visible = true; } catch (e2) { }
        try { L.blendMode = BlendMode.NORMAL; } catch (e3) { }
        try { L.opacity = 100; } catch (e4) { }
        return L;
    }

    // --------------------------------------------------------- layer export
    function exportLeaf(ref) {
        var info = ref.info, L, b, file;
        // 1. baked: the layer as Photoshop draws it at 100% opacity, effects included
        try {
            L = bringToTmp(ref.layer);
            if (isEmptyLayer(L)) { info.empty = true; }
            else {
                file = 'layers/L' + info.id + '.png';
                b = trimAndSave(outDir + '/' + file);
                if (b) { info.img = file; info.imgBounds = b; } else { info.empty = true; }
            }
        } catch (e1) { note(errors, 'layer export failed: ' + e1, info.id); }
        resetTmp();
        if (info.empty) { return; }

        // 2. raw: without effects and at 100% fill (so the website can redo the effects itself)
        if (opts.raw && info.fx && info.fxOn !== false) {
            try {
                L = bringToTmp(ref.layer);
                hideEffects();
                try { L.fillOpacity = 100; } catch (e2) { }
                file = 'layers/L' + info.id + '_raw.png';
                b = trimAndSave(outDir + '/' + file);
                if (b) { info.raw = file; info.rawBounds = b; }
            } catch (e3) { note(warnings, 'raw export failed: ' + e3, info.id); }
            resetTmp();
        }

        // 3. smart objects: export the mask on its own, because the content gets replaced
        if (opts.masks && info.kind === 'smart' && (info.mask || info.vmask)) {
            try {
                L = bringToTmp(ref.layer);
                hideEffects();
                try { L.fillOpacity = 100; } catch (e4) { }
                L.rasterize(RasterizeType.ENTIRELAYER);
                tmp.activeLayer = L;
                try { L.transparentPixelsLocked = false; } catch (e5) { }
                tmp.selection.selectAll();
                tmp.selection.fill(whiteColor(), ColorBlendMode.NORMAL, 100, false);
                tmp.selection.deselect();
                file = 'masks/M' + info.id + '.png';
                b = trimAndSave(outDir + '/' + file);
                if (b) { info.maskImg = file; info.maskBounds = b; } else { info.maskEmpty = true; }
            } catch (e6) { note(warnings, 'smart object mask export failed: ' + e6, info.id); }
            resetTmp();
        }
    }
    function whiteColor() {
        var c = new SolidColor();
        c.rgb.red = 255; c.rgb.green = 255; c.rgb.blue = 255;
        return c;
    }
    /* mask of a group / adjustment layer: load the mask as a selection, paint it
       white on a scratch layer, export the scratch layer (white, alpha = mask) */
    function exportSelectionMask(ref) {
        var info = ref.info, d, r, r2, scratch = null, L, b, file;
        if (!info.mask) { return; }
        try {
            app.activeDocument = work;
            selectById(info.id);
            d = new ActionDescriptor(); r = new ActionReference(); r2 = new ActionReference();
            r.putProperty(cTID('Chnl'), cTID('fsel'));
            d.putReference(cTID('null'), r);
            r2.putEnumerated(cTID('Chnl'), cTID('Chnl'), cTID('Msk '));
            d.putReference(cTID('T   '), r2);
            executeAction(cTID('setd'), d, DialogModes.NO);
            scratch = work.artLayers.add();
            scratch.name = '__grl_mask_scratch';
            try {
                work.selection.fill(whiteColor(), ColorBlendMode.NORMAL, 100, false);
            } catch (eFill) {
                info.maskEmpty = true;   // nothing selected = mask hides everything
            }
            try { work.selection.deselect(); } catch (eDs) { }
            if (!info.maskEmpty) {
                L = bringToTmp(scratch);
                file = 'masks/M' + info.id + '.png';
                b = trimAndSave(outDir + '/' + file);
                if (b) { info.maskImg = file; info.maskBounds = b; } else { info.maskEmpty = true; }
            }
        } catch (e1) { note(warnings, 'mask export failed: ' + e1, info.id); }
        resetTmp();
        try { app.activeDocument = work; if (scratch) { scratch.remove(); } } catch (e2) { }
    }

    // -------------------------------------------------------- smart objects
    function isRasterSource(name) {
        var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
        if (!m) { return true; }
        return !(m[1] === 'ai' || m[1] === 'pdf' || m[1] === 'eps' || m[1] === 'svg');
    }
    function exportSmartObject(ref) {
        var info = ref.info, uid = info.so.uid, entry, inner = null, flat = null, file, i, kids, docsBefore = 0;
        if (smartObjects[uid]) { smartObjects[uid].layers.push(info.id); info.so.key = smartObjects[uid].key; return; }
        soCount++;
        entry = { key: 'S' + soCount, uid: uid, name: info.name, file: info.so.file, layers: [info.id], w: 0, h: 0, res: 0 };
        smartObjects[uid] = entry;
        info.so.key = entry.key;
        if (!opts.so) { return; }
        if (!isRasterSource(info.so.file)) { entry.skipped = 'vector source'; return; }
        try {
            app.activeDocument = work;
            selectById(info.id);
            docsBefore = app.documents.length;
            executeAction(sTID('placedLayerEditContents'), new ActionDescriptor(), DialogModes.NO);
            if (app.documents.length <= docsBefore) { entry.skipped = 'contents did not open'; return; }
            inner = app.activeDocument;
            entry.w = px(inner.width); entry.h = px(inner.height); entry.res = inner.resolution;
            kids = [];
            try {
                for (i = 0; i < inner.layers.length && i < 40; i++) {
                    kids.push({ name: String(inner.layers[i].name), visible: inner.layers[i].visible });
                }
            } catch (eK) { }
            entry.inner = kids;
            flat = inner.duplicate('grl_so_flat', true);
            try { if (flat.mode != DocumentMode.RGB) { flat.changeMode(ChangeMode.RGB); } } catch (eM) { }
            try { if (flat.bitsPerChannel != BitsPerChannelType.EIGHT) { flat.bitsPerChannel = BitsPerChannelType.EIGHT; } } catch (eB) { }
            file = 'so/' + entry.key + '.png';
            savePng(flat, outDir + '/' + file);
            entry.img = file;
            flat.close(SaveOptions.DONOTSAVECHANGES);
            inner.close(SaveOptions.DONOTSAVECHANGES);
        } catch (e1) {
            entry.skipped = 'error: ' + e1;
            note(warnings, 'smart object contents not exported: ' + e1, info.id);
            try { if (flat) { flat.close(SaveOptions.DONOTSAVECHANGES); } } catch (e2) { }
            try { if (inner) { inner.close(SaveOptions.DONOTSAVECHANGES); } } catch (e3) { }
        }
        try { app.activeDocument = work; } catch (e4) { }
    }

    // ---------------------------------------------------------- layer comps
    function snapshot() {
        var snap = {}, i, id, d, b;
        for (i = 0; i < layers.length; i++) {
            id = layers[i].id;
            try {
                d = descById(id);
                b = boundsOf(d, 'boundsNoEffects') || boundsOf(d, 'bounds') || [0, 0, 0, 0];
                snap[id] = [
                    getBool(d, 'visible', true) ? 1 : 0,
                    Math.round(getInt(d, 'opacity', 255) / 255 * 10000) / 100,
                    b[0], b[1],
                    getBool(d, 'layerFXVisible', true) ? 1 : 0
                ];
            } catch (e) { snap[id] = [0, 100, 0, 0, 1]; }
        }
        return snap;
    }
    function saveReference(path) {
        var flat = work.duplicate('grl_ref', true);
        try { if (flat.mode != DocumentMode.RGB) { flat.changeMode(ChangeMode.RGB); } } catch (e0) { }
        try { if (flat.bitsPerChannel != BitsPerChannelType.EIGHT) { flat.bitsPerChannel = BitsPerChannelType.EIGHT; } } catch (e1) { }
        try { savePng(flat, path); } finally { flat.close(SaveOptions.DONOTSAVECHANGES); }
        app.activeDocument = work;
    }
    function readComps(base) {
        var comps = [], i, c, snap, entry, id, s, b0, vis, moved, look, n;
        n = work.layerComps.length;
        for (i = 0; i < n; i++) {
            c = work.layerComps[i];
            tick('Layer comp ' + (i + 1) + ' of ' + n + ': ' + c.name);
            entry = { name: String(c.name), comment: '', index: i, vis: {}, flags: {} };
            try { entry.comment = c.comment ? String(c.comment) : ''; } catch (e0) { }
            try { entry.flags = { visibility: !!c.visibility, position: !!c.position, appearance: !!c.appearance }; } catch (e1) { }
            try {
                app.activeDocument = work;
                c.apply();
                snap = snapshot();
                vis = {}; moved = {}; look = {};
                for (id in snap) {
                    if (snap.hasOwnProperty(id)) {
                        s = snap[id]; b0 = base[id];
                        vis[id] = s[0];
                        if (b0 && (Math.abs(s[2] - b0[2]) > 0.5 || Math.abs(s[3] - b0[3]) > 0.5)) {
                            moved[id] = [s[2] - b0[2], s[3] - b0[3]];
                        }
                        if (b0 && (s[1] !== b0[1] || s[4] !== b0[4])) { look[id] = [s[1], s[4]]; }
                    }
                }
                entry.vis = vis; entry.moved = moved; entry.look = look;
                if (opts.refs) {
                    entry.ref = 'comps/C' + pad(i + 1, 2) + '.png';
                    saveReference(outDir + '/' + entry.ref);
                }
            } catch (e2) { note(errors, 'layer comp "' + c.name + '" failed: ' + e2); }
            comps.push(entry);
        }
        return comps;
    }

    // ----------------------------------------------------------------- UI
    function askOptions(defaultFolder) {
        var dlg = new Window('dialog', 'GRLHOOD Extract ' + VERSION), g, path, b1, cSo, cRef, cMask, cRaw, btns, res;
        dlg.orientation = 'column';
        dlg.alignChildren = 'fill';
        dlg.add('statictext', undefined, 'Exports "' + src.name + '" as a GRLHOOD Pipeline package.');
        dlg.add('statictext', undefined, 'Your PSD is not changed: the script works on a temporary copy.');
        g = dlg.add('group');
        g.add('statictext', undefined, 'Save to:');
        path = g.add('edittext', undefined, defaultFolder);
        path.characters = 44;
        b1 = g.add('button', undefined, 'Browse...');
        b1.onClick = function () {
            var f = Folder.selectDialog('Choose where the package folder goes');
            if (f) { path.text = f.fsName + '/' + packageName(); }
        };
        cSo = dlg.add('checkbox', undefined, 'Smart object contents (needed for the design slots)');
        cRef = dlg.add('checkbox', undefined, 'A Photoshop render of every layer comp (lets the website check itself)');
        cMask = dlg.add('checkbox', undefined, 'Masks of groups, adjustment layers and smart objects');
        cRaw = dlg.add('checkbox', undefined, 'A second copy of each layer without effects (needed to recolour)');
        cSo.value = true; cRef.value = true; cMask.value = true; cRaw.value = true;
        btns = dlg.add('group');
        btns.alignment = 'right';
        btns.add('button', undefined, 'Cancel', { name: 'cancel' });
        btns.add('button', undefined, 'Extract', { name: 'ok' });
        res = dlg.show();
        if (res !== 1) { return null; }
        return { folder: path.text, so: cSo.value, refs: cRef.value, masks: cMask.value, raw: cRaw.value };
    }
    function packageName() {
        return 'GRL_EXTRACT_' + String(src.name).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_\-]+/g, '_');
    }
    function ensureFolder(p) {
        var f = new Folder(p);
        if (!f.exists) { f.create(); }
        return f.exists;
    }

    // ---------------------------------------------------------------- main
    function main() {
        var savedUnits, savedDialogs, choice, defFolder, i, ref, info, leafCount = 0, maskCount = 0, soLayers = 0,
            base, comps, manifest, started = new Date().getTime(), root = [], summary;

        if (!app.documents.length) { alert('Open the mockup PSD first, then run this script.'); return; }
        src = app.activeDocument;
        try { defFolder = src.path.fsName + '/' + packageName(); }
        catch (eP) { defFolder = Folder.desktop.fsName + '/' + packageName(); }
        choice = askOptions(defFolder);
        if (!choice) { return; }
        opts.so = choice.so; opts.refs = choice.refs; opts.masks = choice.masks; opts.raw = choice.raw;
        outDir = String(choice.folder).replace(/[\/\\]+$/, '');
        if (!ensureFolder(outDir) || !ensureFolder(outDir + '/layers') || !ensureFolder(outDir + '/masks') ||
            !ensureFolder(outDir + '/so') || !ensureFolder(outDir + '/comps')) {
            alert('Could not create the folder:\n' + outDir);
            return;
        }

        savedUnits = app.preferences.rulerUnits;
        savedDialogs = app.displayDialogs;
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        try {
            work = src.duplicate(String(src.name).replace(/\.[^.]+$/, '') + '_grl_work', false);
            app.activeDocument = work;
            W = px(work.width); H = px(work.height); RES = work.resolution;
            if (work.mode != DocumentMode.RGB) { note(warnings, 'Document is not RGB. Colours may differ on the website.'); }
            if (work.bitsPerChannel != BitsPerChannelType.EIGHT) { note(warnings, 'Document is not 8-bit. Layers are exported as 8-bit.'); }

            walk(work, 0, root);
            for (i = 0; i < layers.length; i++) {
                info = layers[i];
                if (info.kind === 'group') { if (info.mask) { maskCount++; } }
                else if (info.kind === 'adjustment') { if (info.mask) { maskCount++; } }
                else { leafCount++; if (info.kind === 'smart') { soLayers++; } }
            }
            total = leafCount + (opts.masks ? maskCount : 0) + (opts.so ? soLayers : 0) +
                work.layerComps.length + 3;

            win = new Window('palette', 'GRLHOOD Extract');
            win.alignChildren = 'fill';
            win.pb = win.add('progressbar', undefined, 0, total);
            win.pb.preferredSize = [460, 14];
            win.st = win.add('statictext', undefined, 'Starting...');
            win.st.preferredSize = [460, 20];
            win.show();

            base = snapshot();
            tick('Rendering the document as it is now');
            if (opts.refs) { saveReference(outDir + '/comps/base.png'); }

            makeTmp();
            for (i = 0; i < layerRefs.length; i++) {
                ref = layerRefs[i]; info = ref.info;
                if (info.kind === 'group' || info.kind === 'adjustment') {
                    if (opts.masks && info.mask) {
                        tick('Mask: ' + info.name);
                        exportSelectionMask(ref);
                    }
                } else {
                    tick('Layer ' + (i + 1) + ' of ' + layerRefs.length + ': ' + info.name);
                    exportLeaf(ref);
                }
            }
            try { tmp.close(SaveOptions.DONOTSAVECHANGES); } catch (eT) { }
            tmp = null;

            for (i = 0; i < layerRefs.length; i++) {
                ref = layerRefs[i];
                if (ref.info.kind === 'smart') {
                    tick('Smart object: ' + ref.info.name);
                    exportSmartObject(ref);
                }
            }

            comps = readComps(base);

            tick('Writing manifest.json');
            manifest = {
                format: 'grl-extract',
                version: 2,
                script: VERSION,
                exportedAt: new Date().toString(),
                photoshop: String(app.version),
                doc: {
                    name: String(src.name), width: W, height: H, resolution: RES,
                    mode: String(work.mode), bits: String(work.bitsPerChannel)
                },
                root: root,
                layers: layers,
                smartObjects: smartObjects,
                base: { ref: opts.refs ? 'comps/base.png' : '' },
                comps: comps,
                options: opts,
                warnings: warnings,
                errors: errors
            };
            writeText(outDir + '/manifest.json', toJSON(manifest));
        } catch (eMain) {
            note(errors, 'FATAL: ' + eMain + (eMain.line ? ' (line ' + eMain.line + ')' : ''));
            try { writeText(outDir + '/extract-error.txt', toJSON(errors)); } catch (eW) { }
            alert('GRLHOOD Extract stopped:\n\n' + eMain + (eMain.line ? '\nline ' + eMain.line : '') +
                '\n\nYour PSD was not changed.');
        } finally {
            try { if (tmp) { tmp.close(SaveOptions.DONOTSAVECHANGES); } } catch (e1) { }
            try { if (work) { work.close(SaveOptions.DONOTSAVECHANGES); } } catch (e2) { }
            try { app.activeDocument = src; } catch (e3) { }
            app.preferences.rulerUnits = savedUnits;
            app.displayDialogs = savedDialogs;
            try { if (win) { win.close(); } } catch (e4) { }
        }

        if (manifest) {
            summary = 'GRLHOOD Extract finished in ' + Math.round((new Date().getTime() - started) / 1000) + 's.\n\n' +
                layers.length + ' layers, ' + (comps ? comps.length : 0) + ' layer comps, ' + soCount + ' smart objects.\n' +
                (errors.length ? errors.length + ' errors (listed in manifest.json).\n' : '') +
                (warnings.length ? warnings.length + ' warnings (listed in manifest.json).\n' : '') +
                '\nPackage folder:\n' + outDir +
                '\n\nNext: open the GRLHOOD Pipeline website > Mockups > Import, and drop this folder in.';
            alert(summary);
        }
    }

    main();

})();
