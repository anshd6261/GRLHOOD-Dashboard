//@target photoshop
/*
  GRLHOOD Extract ADD-ON  v1.0
  ---------------------------------------------------------------------------
  A small companion to "GRLHOOD Extract". Run it on the same mockup PSD.
  It writes a folder called GRL_ADDON next to the PSD with three things the
  first extract did not capture:

    addon.json          the smart-filter settings of every smart object
                        (Displace: horizontal/vertical scale, stretch/tile,
                        edge mode, the map file name, filter opacity + blend)
    refs/<model>.png    Photoshop's own render of each phone-model mockup
                        (iPhone 11/12, 16/17, 17 Pro/18 Pro, Duo view 1/2 ...)
                        so the website can check its render against Photoshop
    so/<name>.png       the contents of smart objects the first run skipped
                        because they were already open in Photoshop

  HOW TO RUN:  open the mockup PSD  ->  File > Scripts > Browse...  ->  this file.
  It works on a temporary copy. Your PSD is never modified or saved.
  Takes about a minute.

  ExtendScript (ES3): no JSON, no Array.map/forEach/indexOf.
*/
(function () {
    var VERSION = '1.0.0';

    function cTID(s) { return charIDToTypeID(s); }
    function sTID(s) { return stringIDToTypeID(s); }
    function tidName(t) {
        var s = '';
        try { s = typeIDToStringID(t); } catch (e1) { s = ''; }
        if (!s) { try { s = typeIDToCharID(t); } catch (e2) { s = String(t); } }
        return s;
    }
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
    var MAX_DEPTH = 10;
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
            if (t == DescValueType.CLASSTYPE) { return { _class: tidName(d.getClass(key)) }; }
            if (t == DescValueType.ALIASTYPE) {
                try { return { _path: d.getPath(key).fsName }; } catch (e1) { return { _path: null }; }
            }
            if (t == DescValueType.LARGEINTEGERTYPE) { return d.getLargeInteger(key); }
            if (t == DescValueType.RAWTYPE) { return { _raw: true }; }
            if (t == DescValueType.REFERENCETYPE) { return { _ref: true }; }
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

    // ------------------------------------------------------- layer plumbing
    function descByIndex(i) {
        var r = new ActionReference();
        r.putIndex(cTID('Lyr '), i);
        return executeActionGet(r);
    }
    function selectById(id) {
        var d = new ActionDescriptor(), r = new ActionReference();
        r.putIdentifier(cTID('Lyr '), id);
        d.putReference(cTID('null'), r);
        d.putBoolean(cTID('MkVs'), false);
        executeAction(cTID('slct'), d, DialogModes.NO);
    }
    function setVisible(id, on) {
        var d = new ActionDescriptor(), l = new ActionList(), r = new ActionReference();
        r.putIdentifier(cTID('Lyr '), id);
        l.putReference(r);
        d.putList(cTID('null'), l);
        executeAction(cTID(on ? 'Shw ' : 'Hd  '), d, DialogModes.NO);
    }
    function has(d, name) { try { return d.hasKey(sTID(name)); } catch (e) { return false; } }
    function px(u) { try { return u.as('px'); } catch (e) { return Number(u); } }
    function lower(s) { return String(s).toLowerCase(); }
    function contains(s, part) { return lower(s).indexOf(part) > -1; }
    function safeName(s) {
        var out = '', i, c;
        s = String(s);
        for (i = 0; i < s.length; i++) {
            c = s.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) { out += c; }
            else if (out.length && out.charAt(out.length - 1) !== '-') { out += '-'; }
        }
        while (out.length && out.charAt(out.length - 1) === '-') { out = out.substr(0, out.length - 1); }
        return out || 'x';
    }
    function savePng(doc, path) {
        var o = new PNGSaveOptions();
        o.compression = 6;
        o.interlaced = false;
        doc.saveAs(new File(path), o, true, Extension.LOWERCASE);
    }

    // ----------------------------------------------------------------- main
    function main() {
        var src, work = null, outDir, folder, started = new Date().getTime();
        var savedUnits = app.preferences.rulerUnits, savedDialogs = app.displayDialogs;
        var errors = [], layers = [], byId = {}, filters = [], refs = [], sos = [], result = null;
        var i, n, hasBg, d, id, name, sect, stack, parent, L, k, so, fx;

        if (!app.documents.length) { alert('Open the mockup PSD first, then run this script.'); return; }
        src = app.activeDocument;
        try { folder = src.path; } catch (eP) { alert('Save the PSD once first, so the script knows where to write.'); return; }
        outDir = folder.fsName + '/GRL_ADDON';

        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        try {
            new Folder(outDir).create();
            new Folder(outDir + '/refs').create();
            new Folder(outDir + '/so').create();

            work = src.duplicate('grl_addon_work', false);
            app.activeDocument = work;

            // ---- 1. read every layer once (top -> bottom) through the action manager
            n = 0;
            try {
                var rc = new ActionReference();
                rc.putProperty(cTID('Prpr'), sTID('numberOfLayers'));
                rc.putEnumerated(cTID('Dcmn'), cTID('Ordn'), cTID('Trgt'));
                n = executeActionGet(rc).getInteger(sTID('numberOfLayers'));
            } catch (eN) { n = 0; }
            hasBg = false;
            try { hasBg = work.layers[work.layers.length - 1].isBackgroundLayer; } catch (eB) { hasBg = false; }

            stack = [0];
            for (i = n; i >= (hasBg ? 0 : 1); i--) {
                try { d = descByIndex(i); } catch (eD) { continue; }
                sect = '';
                try { sect = tidName(d.getEnumerationValue(sTID('layerSection'))); } catch (eS) { sect = ''; }
                if (sect === 'layerSectionEnd') { if (stack.length > 1) { stack.pop(); } continue; }
                id = d.getInteger(sTID('layerID'));
                name = d.getString(sTID('name'));
                parent = stack[stack.length - 1];
                L = { id: id, name: name, parent: parent, group: (sect === 'layerSectionStart'), visible: true, kids: [] };
                try { L.visible = d.getBoolean(sTID('visible')); } catch (eV) { }
                layers.push(L);
                byId[id] = L;
                if (byId[parent]) { byId[parent].kids.push(id); }
                if (L.group) { stack.push(id); }

                // smart filters
                if (has(d, 'smartObject')) {
                    try {
                        so = d.getObjectValue(sTID('smartObject'));
                        L.smart = true;
                        if (so.hasKey(sTID('filterFX'))) {
                            fx = descToObj(so, 0);
                            filters.push({
                                layer: id, name: name, parent: parent,
                                parentName: byId[parent] ? byId[parent].name : '',
                                fileReference: fx.fileReference || '',
                                filterFX: fx.filterFX || [],
                                filterMaskEnable: fx.filterMaskEnable,
                                filterMaskLinked: fx.filterMaskLinked,
                                filterMaskExtendWithWhite: fx.filterMaskExtendWithWhite
                            });
                        }
                        if (has(d, 'smartObjectMore')) {
                            L.soId = '';
                            try { L.soId = d.getObjectValue(sTID('smartObjectMore')).getString(sTID('ID')); } catch (eI) { }
                        }
                    } catch (eF) { errors.push({ layer: id, msg: 'smart filter read failed: ' + eF }); }
                }
            }

            // ---- 2. Photoshop's own render of every phone-model mockup
            var roots = [], arm = null, armKids, light = null, bgCopy = null, models = [], m, c, vis, j, kk, snap, flat, file, views;
            for (i = 0; i < layers.length; i++) { if (layers[i].parent === 0) { roots.push(layers[i]); } }
            for (i = 0; i < roots.length; i++) {
                if (roots[i].group && (contains(roots[i].name, 'armor') || contains(roots[i].name, 'armour')) && !contains(roots[i].name, 'magsafe')) { arm = roots[i]; break; }
            }
            if (!arm) { errors.push({ msg: 'no top-level "Armored" group found: model renders skipped' }); }
            else {
                armKids = arm.kids;
                for (i = 0; i < armKids.length; i++) {
                    c = byId[armKids[i]];
                    if (c.group && lower(c.name) === 'lighting') { light = c; }
                    else if (contains(c.name, 'group 23')) { bgCopy = c; }
                    else if (c.group && (contains(c.name, 'iphone') || contains(c.name, 'duo') || contains(c.name, 'samsung') || contains(c.name, 'pixel'))) { models.push(c); }
                }
                for (m = 0; m < models.length; m++) {
                    // Duo holds one sub-group per view; every other model is one view
                    views = [];
                    if (contains(models[m].name, 'duo')) {
                        for (j = 0; j < models[m].kids.length; j++) {
                            c = byId[models[m].kids[j]];
                            if (c.group) { views.push(c); }
                        }
                    }
                    if (!views.length) { views.push(null); }
                    for (j = 0; j < views.length; j++) {
                        try {
                            app.activeDocument = work;
                            // roots: only the armoured group and the background stay on
                            for (i = 0; i < roots.length; i++) {
                                setVisible(roots[i].id, roots[i].id === arm.id || contains(roots[i].name, 'background'));
                            }
                            for (i = 0; i < armKids.length; i++) {
                                c = byId[armKids[i]];
                                setVisible(c.id, (light && c.id === light.id) || (bgCopy && c.id === bgCopy.id) || c.id === models[m].id);
                            }
                            if (views[j]) {
                                for (kk = 0; kk < models[m].kids.length; kk++) {
                                    c = byId[models[m].kids[kk]];
                                    if (c.group) { setVisible(c.id, c.id === views[j].id); }
                                }
                            }
                            // what is visible right now, layer by layer
                            snap = {};
                            for (i = n; i >= (hasBg ? 0 : 1); i--) {
                                try {
                                    d = descByIndex(i);
                                    sect = '';
                                    try { sect = tidName(d.getEnumerationValue(sTID('layerSection'))); } catch (eS2) { sect = ''; }
                                    if (sect === 'layerSectionEnd') { continue; }
                                    snap[d.getInteger(sTID('layerID'))] = d.getBoolean(sTID('visible')) ? 1 : 0;
                                } catch (eS3) { }
                            }
                            file = 'refs/' + safeName(models[m].name) + (views[j] ? '--' + safeName(views[j].name) : '') + '.png';
                            flat = work.duplicate('grl_ref', true);
                            try { if (flat.mode != DocumentMode.RGB) { flat.changeMode(ChangeMode.RGB); } } catch (e0) { }
                            try { if (flat.bitsPerChannel != BitsPerChannelType.EIGHT) { flat.bitsPerChannel = BitsPerChannelType.EIGHT; } } catch (e1) { }
                            savePng(flat, outDir + '/' + file);
                            flat.close(SaveOptions.DONOTSAVECHANGES);
                            refs.push({
                                model: models[m].name, modelId: models[m].id,
                                view: views[j] ? views[j].name : '', viewId: views[j] ? views[j].id : 0,
                                file: file, vis: snap
                            });
                        } catch (eR) {
                            errors.push({ layer: models[m].id, msg: 'model render failed (' + models[m].name + '): ' + eR });
                            try { if (flat) { flat.close(SaveOptions.DONOTSAVECHANGES); } } catch (eC) { }
                        }
                        flat = null;
                    }
                }
            }

            // ---- 3. contents of every smart object that has smart filters
            //         (the design slot of the model mockups), once per smart object
            var seen = {}, inner, docsBefore, wasOpen, entry;
            for (i = 0; i < filters.length; i++) {
                L = byId[filters[i].layer];
                k = L.soId || ('layer-' + L.id);
                if (seen[k]) { continue; }
                seen[k] = 1;
                entry = { uid: k, layer: L.id, name: L.name, file: '', w: 0, h: 0, res: 0 };
                inner = null; flat = null;
                try {
                    app.activeDocument = work;
                    selectById(L.id);
                    docsBefore = app.documents.length;
                    executeAction(sTID('placedLayerEditContents'), new ActionDescriptor(), DialogModes.NO);
                    inner = app.activeDocument;
                    if (inner === work || inner.name === work.name) { entry.skipped = 'contents did not open'; }
                    else {
                        wasOpen = (app.documents.length <= docsBefore);
                        entry.w = px(inner.width); entry.h = px(inner.height); entry.res = inner.resolution;
                        entry.docName = String(inner.name);
                        flat = inner.duplicate('grl_so_flat', true);
                        try { if (flat.mode != DocumentMode.RGB) { flat.changeMode(ChangeMode.RGB); } } catch (eM) { }
                        try { if (flat.bitsPerChannel != BitsPerChannelType.EIGHT) { flat.bitsPerChannel = BitsPerChannelType.EIGHT; } } catch (eB2) { }
                        entry.file = 'so/' + safeName(L.name) + '-' + L.id + '.png';
                        savePng(flat, outDir + '/' + entry.file);
                        flat.close(SaveOptions.DONOTSAVECHANGES);
                        flat = null;
                        // a document that was already open in Photoshop is left open
                        if (!wasOpen) { inner.close(SaveOptions.DONOTSAVECHANGES); }
                    }
                } catch (eSO) {
                    entry.skipped = 'error: ' + eSO;
                    try { if (flat) { flat.close(SaveOptions.DONOTSAVECHANGES); } } catch (eC2) { }
                }
                sos.push(entry);
                try { app.activeDocument = work; } catch (eA) { }
            }

            result = {
                format: 'grl-extract-addon', version: 1, script: VERSION,
                exportedAt: new Date().toString(), photoshop: String(app.version),
                doc: { name: String(src.name), width: px(src.width), height: px(src.height) },
                filters: filters, refs: refs, smartObjects: sos, errors: errors
            };
            writeText(outDir + '/addon.json', toJSON(result));
        } catch (eMain) {
            errors.push({ msg: 'FATAL: ' + eMain + (eMain.line ? ' (line ' + eMain.line + ')' : '') });
            try { writeText(outDir + '/addon-error.txt', toJSON(errors)); } catch (eW) { }
            alert('GRLHOOD Extract add-on stopped:\n\n' + eMain + (eMain.line ? '\nline ' + eMain.line : '') + '\n\nYour PSD was not changed.');
        } finally {
            try { if (work) { work.close(SaveOptions.DONOTSAVECHANGES); } } catch (e2) { }
            try { app.activeDocument = src; } catch (e3) { }
            app.preferences.rulerUnits = savedUnits;
            app.displayDialogs = savedDialogs;
        }

        if (result) {
            alert('GRLHOOD Extract add-on finished in ' + Math.round((new Date().getTime() - started) / 1000) + 's.\n\n' +
                filters.length + ' smart objects with smart filters, ' + refs.length + ' model renders, ' + sos.length + ' design slots.\n' +
                (errors.length ? errors.length + ' problems (listed in addon.json).\n' : '') +
                '\nFolder:\n' + outDir + '\n\nSend this GRL_ADDON folder (it is small).');
        }
    }

    main();
})();
