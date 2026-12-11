/**********************************************************************
 * GRLHOOD PIPELINE — Photoshop Project Extractor
 * ------------------------------------------------------------------
 * Runs in Adobe Photoshop (ExtendScript). File > Scripts > Browse...
 *
 * What it does:
 *   1. Walks the ENTIRE layer tree of the active document.
 *   2. Records, for every layer/group: name, kind, visibility, opacity,
 *      fill opacity, blend mode, bounds (px), text content + styling,
 *      smart-object info, and layer effects (drop shadow, stroke,
 *      inner shadow, glow, color/gradient overlay) via ActionManager.
 *   3. Exports a flattened PNG of the full mockup, and (optionally)
 *      a transparent PNG for every leaf layer.
 *   4. Writes everything to `<psd folder>/<psd name>_grlhood/manifest.json`
 *      which the GRLHOOD Pipeline website imports directly.
 *
 * The manifest schema is documented at the bottom of this file and is
 * what pipeline/index.html expects.
 *********************************************************************/

#target photoshop

(function () {
    if (!app.documents.length) { alert("Open a mockup PSD first."); return; }

    // ---- options (edit these) -------------------------------------
    var EXPORT_LAYER_PNGS = true;   // export one transparent PNG per leaf layer
    var EXPORT_MOCKUP_PNG = true;   // export a flattened PNG of the whole doc
    var MAX_PNG_PX        = 2000;   // longest-edge cap for exported PNGs (0 = full res)
    // ---------------------------------------------------------------

    var doc = app.activeDocument;
    var startRulerUnits = app.preferences.rulerUnits;
    app.preferences.rulerUnits = Units.PIXELS;

    // output folder next to the PSD
    var base;
    try { base = doc.path; } catch (e) {
        alert("Save the PSD once before running (it needs a folder).");
        app.preferences.rulerUnits = startRulerUnits; return;
    }
    var safeName = doc.name.replace(/\.[^\.]+$/, "").replace(/[^a-zA-Z0-9_\-]+/g, "_");
    var outFolder = new Folder(base + "/" + safeName + "_grlhood");
    if (!outFolder.exists) outFolder.create();
    var layersFolder = new Folder(outFolder + "/layers");
    if (EXPORT_LAYER_PNGS && !layersFolder.exists) layersFolder.create();

    // ================= helpers =====================================
    function blendName(bm) {
        try { return String(bm).replace("BlendMode.", "").toLowerCase(); }
        catch (e) { return "normal"; }
    }

    // ActionManager: read layer effects of the active layer -> object or null
    function getLayerEffects() {
        try {
            var ref = new ActionReference();
            ref.putProperty(charIDToTypeID("Prpr"), stringIDToTypeID("layerEffects"));
            ref.putEnumerated(charIDToTypeID("Lyr "), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
            var d = executeActionGet(ref);
            if (!d.hasKey(stringIDToTypeID("layerEffects"))) return null;
            var fx = d.getObjectValue(stringIDToTypeID("layerEffects"));
            var out = {};

            function colorOf(desc) {
                try {
                    var c = desc.getObjectValue(stringIDToTypeID("color"));
                    return {
                        r: Math.round(c.getDouble(stringIDToTypeID("red"))),
                        g: Math.round(c.getDouble(stringIDToTypeID("grain"))),
                        b: Math.round(c.getDouble(stringIDToTypeID("blue")))
                    };
                } catch (e) { return null; }
            }
            function px(desc, key) {
                try { return Math.round(desc.getUnitDoubleValue(stringIDToTypeID(key))); }
                catch (e) { try { return Math.round(desc.getDouble(stringIDToTypeID(key))); } catch (e2) { return null; } }
            }
            function pct(desc, key) {
                try { return Math.round(desc.getUnitDoubleValue(stringIDToTypeID(key))); }
                catch (e) { try { return Math.round(desc.getDouble(stringIDToTypeID(key))); } catch (e2) { return null; } }
            }
            function enabled(desc) {
                try { return desc.getBoolean(stringIDToTypeID("enabled")); } catch (e) { return true; }
            }

            // Drop shadow / inner shadow
            var sid;
            sid = stringIDToTypeID("dropShadow");
            if (fx.hasKey(sid)) { var ds = fx.getObjectValue(sid); if (enabled(ds)) out.dropShadow = { color: colorOf(ds), opacity: pct(ds, "opacity"), distance: px(ds, "distance"), size: px(ds, "blur"), angle: pct(ds, "localLightingAngle"), blendMode: safeStr(ds, "mode") }; }
            sid = stringIDToTypeID("innerShadow");
            if (fx.hasKey(sid)) { var is = fx.getObjectValue(sid); if (enabled(is)) out.innerShadow = { color: colorOf(is), opacity: pct(is, "opacity"), distance: px(is, "distance"), size: px(is, "blur") }; }
            // Strokes (frameFX)
            sid = stringIDToTypeID("frameFX");
            if (fx.hasKey(sid)) { var st = fx.getObjectValue(sid); if (enabled(st)) out.stroke = { color: colorOf(st), size: px(st, "size"), opacity: pct(st, "opacity"), position: safeStr(st, "style") }; }
            // Color overlay (solidFill)
            sid = stringIDToTypeID("solidFill");
            if (fx.hasKey(sid)) { var cf = fx.getObjectValue(sid); if (enabled(cf)) out.colorOverlay = { color: colorOf(cf), opacity: pct(cf, "opacity"), blendMode: safeStr(cf, "mode") }; }
            // Outer / inner glow
            sid = stringIDToTypeID("outerGlow");
            if (fx.hasKey(sid)) { var og = fx.getObjectValue(sid); if (enabled(og)) out.outerGlow = { color: colorOf(og), opacity: pct(og, "opacity"), size: px(og, "blur") }; }
            sid = stringIDToTypeID("innerGlow");
            if (fx.hasKey(sid)) { var ig = fx.getObjectValue(sid); if (enabled(ig)) out.innerGlow = { color: colorOf(ig), opacity: pct(ig, "opacity"), size: px(ig, "blur") }; }

            var any = false; for (var k in out) { if (out.hasOwnProperty(k)) { any = true; break; } }
            return any ? out : null;
        } catch (e) { return null; }
    }
    function safeStr(desc, key) {
        try { return typeIDToStringID(desc.getEnumerationValue(stringIDToTypeID(key))); } catch (e) { return null; }
    }

    // text layer details
    function textInfo(layer) {
        try {
            var t = layer.textItem;
            var col = null;
            try { col = { r: Math.round(t.color.rgb.red), g: Math.round(t.color.rgb.green), b: Math.round(t.color.rgb.blue) }; } catch (e) {}
            return {
                contents: String(t.contents),
                font: String(t.font),
                size: Math.round(parseFloat(t.size)),
                color: col,
                justification: String(t.justification).replace("Justification.", "").toLowerCase()
            };
        } catch (e) { return null; }
    }

    // export the active document's current (visible) state as PNG
    function exportPNG(file) {
        var tmp = doc.duplicate(doc.name + "_tmp", false);
        app.activeDocument = tmp;
        tmp.flatten();
        if (MAX_PNG_PX > 0) {
            var w = tmp.width.as("px"), h = tmp.height.as("px"), m = Math.max(w, h);
            if (m > MAX_PNG_PX) {
                var sc = MAX_PNG_PX / m;
                tmp.resizeImage(UnitValue(w * sc, "px"), UnitValue(h * sc, "px"), tmp.resolution, ResampleMethod.BICUBICSHARPER);
            }
        }
        var opt = new PNGSaveOptions(); opt.compression = 6; opt.interlaced = false;
        tmp.saveAs(file, opt, true, Extension.LOWERCASE);
        tmp.close(SaveOptions.DONOTSAVECHANGES);
        app.activeDocument = doc;
    }

    // export a single leaf layer on transparency
    function exportLayerPNG(layer, id) {
        var tmp = doc.duplicate(doc.name + "_L", false);
        app.activeDocument = tmp;
        // find the matching layer in the duplicate by name path is unreliable; instead
        // hide everything then show only the one at the same tree index via name match
        hideAll(tmp);
        var target = findByName(tmp, layer.name);
        if (target) { showAncestors(target); target.visible = true; }
        tmp.flatten();
        var file = new File(layersFolder + "/" + id + ".png");
        var opt = new PNGSaveOptions(); opt.compression = 6;
        if (MAX_PNG_PX > 0) {
            var w = tmp.width.as("px"), h = tmp.height.as("px"), m = Math.max(w, h);
            if (m > MAX_PNG_PX) { var sc = MAX_PNG_PX / m; tmp.resizeImage(UnitValue(w*sc,"px"), UnitValue(h*sc,"px"), tmp.resolution, ResampleMethod.BICUBICSHARPER); }
        }
        tmp.saveAs(file, opt, true, Extension.LOWERCASE);
        tmp.close(SaveOptions.DONOTSAVECHANGES);
        app.activeDocument = doc;
        return "layers/" + id + ".png";
    }
    function hideAll(d) { function r(set){ for (var i=0;i<set.layers.length;i++){ var l=set.layers[i]; l.visible=false; if (l.typename==="LayerSet") r(l);} } r(d); }
    function showAncestors(l) { var p=l.parent; while (p && p.typename==="LayerSet"){ p.visible=true; p=p.parent; } }
    function findByName(d, name) {
        var found=null;
        function r(set){ for (var i=0;i<set.layers.length;i++){ var l=set.layers[i]; if (l.name===name){found=l;return;} if (l.typename==="LayerSet"){ r(l); if(found)return; } } }
        r(d); return found;
    }

    // ================= walk the tree ===============================
    var idc = 0;
    function walk(container, depth) {
        var arr = [];
        for (var i = 0; i < container.layers.length; i++) {
            var l = container.layers[i];
            var b = l.bounds; // [left, top, right, bottom] as UnitValue
            var node = {
                id: "L" + (++idc),
                name: String(l.name),
                index: i,
                depth: depth,
                type: (l.typename === "LayerSet") ? "group"
                     : (l.kind == LayerKind.SMARTOBJECT) ? "smartObject"
                     : (l.kind == LayerKind.TEXT) ? "text"
                     : "pixel",
                visible: l.visible,
                opacity: Math.round(l.opacity),
                fillOpacity: (function(){ try { return Math.round(l.fillOpacity); } catch(e){ return null; } })(),
                blendMode: blendName(l.blendMode),
                bounds: {
                    left: Math.round(b[0].as("px")), top: Math.round(b[1].as("px")),
                    right: Math.round(b[2].as("px")), bottom: Math.round(b[3].as("px")),
                    width: Math.round(b[2].as("px") - b[0].as("px")),
                    height: Math.round(b[3].as("px") - b[1].as("px"))
                }
            };
            if (l.typename !== "LayerSet") {
                app.activeDocument.activeLayer = l;
                node.effects = getLayerEffects();
                if (node.type === "text") node.text = textInfo(l);
                if (node.type === "smartObject") {
                    node.isDesignSlot = /design|smart|artwork|place|graphic|print/i.test(l.name);
                }
                if (EXPORT_LAYER_PNGS && node.type !== "group") {
                    try { node.png = exportLayerPNG(l, node.id); } catch (e) { node.pngError = String(e); }
                }
            } else {
                node.children = walk(l, depth + 1);
            }
            arr.push(node);
        }
        return arr;
    }

    // ================= run =========================================
    var tree = walk(doc, 0);

    var mockupPng = null;
    if (EXPORT_MOCKUP_PNG) {
        try { var mf = new File(outFolder + "/mockup.png"); exportPNG(mf); mockupPng = "mockup.png"; } catch (e) {}
    }

    var manifest = {
        schema: "grlhood-pipeline/1",
        generatedAt: (new Date()).toString(),
        document: {
            name: String(doc.name),
            width: Math.round(doc.width.as("px")),
            height: Math.round(doc.height.as("px")),
            resolution: Math.round(doc.resolution),
            colorMode: String(doc.mode).replace("DocumentMode.", "")
        },
        mockupPng: mockupPng,
        layerCount: idc,
        layers: tree
    };

    // ---- minimal JSON stringify (ExtendScript has none) ----------
    function j(v, ind) {
        ind = ind || "";
        var ni = ind + "  ";
        if (v === null) return "null";
        var t = typeof v;
        if (t === "number") return isFinite(v) ? String(v) : "null";
        if (t === "boolean") return v ? "true" : "false";
        if (t === "string") return q(v);
        if (v instanceof Array) {
            if (!v.length) return "[]";
            var a = [];
            for (var i = 0; i < v.length; i++) a.push(ni + j(v[i], ni));
            return "[\n" + a.join(",\n") + "\n" + ind + "]";
        }
        var keys = [], k;
        for (k in v) if (v.hasOwnProperty(k) && typeof v[k] !== "undefined") keys.push(k);
        if (!keys.length) return "{}";
        var o = [];
        for (var m = 0; m < keys.length; m++) o.push(ni + q(keys[m]) + ": " + j(v[keys[m]], ni));
        return "{\n" + o.join(",\n") + "\n" + ind + "}";
    }
    function q(s) {
        s = String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
            .replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
        return '"' + s + '"';
    }

    var out = new File(outFolder + "/manifest.json");
    out.encoding = "UTF-8";
    out.open("w");
    out.write(j(manifest, ""));
    out.close();

    app.preferences.rulerUnits = startRulerUnits;
    alert("GRLHOOD extract complete\n\n" + idc + " layers\n"
        + (EXPORT_LAYER_PNGS ? "layer PNGs exported\n" : "")
        + "\nFolder:\n" + outFolder.fsName
        + "\n\nImport manifest.json into the GRLHOOD Pipeline site.");
})();

/* ===================================================================
 * manifest.json schema (consumed by pipeline/index.html)
 * -------------------------------------------------------------------
 * {
 *   schema: "grlhood-pipeline/1",
 *   generatedAt, document:{name,width,height,resolution,colorMode},
 *   mockupPng: "mockup.png" | null,
 *   layerCount, layers: [ node, ... ]
 * }
 * node = {
 *   id, name, index, depth,
 *   type: "group"|"smartObject"|"text"|"pixel",
 *   visible, opacity, fillOpacity, blendMode,
 *   bounds:{left,top,right,bottom,width,height},
 *   effects: {dropShadow,innerShadow,stroke,colorOverlay,outerGlow,innerGlow}|null,
 *   text: {contents,font,size,color,justification}   // text layers
 *   isDesignSlot: bool,                              // smart objects
 *   png: "layers/Lxx.png",                           // leaf layers
 *   children: [ node, ... ]                          // groups
 * }
 * =================================================================== */
