const axios = require('axios');
require('dotenv').config();

/**
 * Shiprocket shipping (replaces iThink Logistics).
 *
 * Auth: POST /auth/login with SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD (an API user from
 * Settings > API in Shiprocket). The token lives ~10 days; it is kept in memory and
 * refreshed on a 401.
 *
 * Orders reach Shiprocket by its Shopify channel, with channel_order_id = the Shopify
 * order name without "#" (e.g. "GRL16294"). So "shipping" an order means: find it in
 * Shiprocket, assign an AWB, book the pickup. Nothing is created twice.
 *
 * The exports mirror the old iThink module (createOrders, printLabel, trackOrder,
 * cancelOrder, diagnoseServiceability, getWalletBalance ...) and return the same
 * shapes, so the routes and the dashboard keep working unchanged.
 */

const BASE = 'https://apiv2.shiprocket.in/v1/external';
const PAGE_SIZE = 100;
const MAX_PAGES = 30;                 // newest 3,000 orders
const ORDER_MAP_TTL = 2 * 60 * 1000;
const TOKEN_TTL = 8 * 24 * 60 * 60 * 1000;
const DEFAULT_WEIGHT_KG = parseFloat(process.env.SHIPROCKET_DEFAULT_WEIGHT_KG || '0.3') || 0.3;

const http = axios.create({ baseURL: BASE, timeout: 30000 });

let _token = null;
let _tokenAt = 0;

const isConfigured = () => !!((process.env.SHIPROCKET_EMAIL || '').trim() && (process.env.SHIPROCKET_PASSWORD || ''));

const login = async () => {
    const email = (process.env.SHIPROCKET_EMAIL || '').trim();
    const password = process.env.SHIPROCKET_PASSWORD || '';
    if (!email || !password) throw new Error('SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD are not set');
    const res = await axios.post(`${BASE}/auth/login`, { email, password }, { timeout: 20000 });
    if (!res.data?.token) throw new Error('Shiprocket login returned no token');
    _token = res.data.token;
    _tokenAt = Date.now();
    console.log('[SHIPROCKET] Logged in');
    return _token;
};

const getToken = async () => (_token && Date.now() - _tokenAt < TOKEN_TTL ? _token : login());

/** One request with auth; one re-login on 401; backoff on 429. */
const call = async (method, path, { data, params, timeout } = {}) => {
    let tries = 0;
    for (;;) {
        const token = await getToken();
        try {
            const res = await http.request({
                method, url: path, data, params, timeout: timeout || 30000,
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            });
            return res.data;
        } catch (e) {
            const st = e.response?.status;
            if (st === 401 && tries === 0) { _token = null; tries++; continue; }
            if (st === 429 && tries < 3) { tries++; await new Promise(r => setTimeout(r, 1000 * 2 ** tries)); continue; }
            throw e;
        }
    }
};

const errText = (e) => {
    const d = e.response?.data;
    if (!d) return e.message;
    if (typeof d === 'string') return d;
    if (d.message) return typeof d.message === 'string' ? d.message : JSON.stringify(d.message);
    if (d.errors) return JSON.stringify(d.errors);
    return JSON.stringify(d);
};

const isCOD = (payment) => {
    const p = String(payment || '').toLowerCase();
    return p.includes('cod') || p.includes('cash');
};

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/**
 * Shiprocket dates ("15 Dec 2026, 06:09 PM", "15th Dec 2026 18:09 PM", "2026-12-15 18:09:00")
 * -> "2026-12-15 18:09:00" (IST wall clock, the format the NDR board parses).
 */
const toStamp = (v) => {
    const s = String(v || '').trim();
    if (!s || s.startsWith('0000')) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 19);
    const m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\s+(\d{4}),?\s*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?/);
    if (!m) return s;
    const mon = MONTHS[m[2].toLowerCase()];
    if (!mon) return s;
    let h = parseInt(m[4] || '0', 10);
    const ap = (m[7] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    const p2 = (n) => String(n).padStart(2, '0');
    return `${m[3]}-${p2(mon)}-${p2(m[1])} ${p2(h)}:${m[5] || '00'}:${m[6] || '00'}`;
};

/** "#GRL16294" / "GRL16294" / "grl16294" -> "GRL16294" */
const clean = (id) => String(id || '').trim().replace(/^#/, '').toUpperCase();

// ─────────────────────────────────────────────────────────────
// Orders
// ─────────────────────────────────────────────────────────────

/** Shiprocket order-list record -> one flat shape. */
const normalize = (o) => {
    const s = (o.shipments && o.shipments[0]) || {};
    const cid = clean(o.channel_order_id);
    return {
        orderId: o.id,                         // Shiprocket order id (cancel)
        shipmentId: s.id || null,              // AWB, pickup, label
        channelOrderId: cid,
        orderNumber: `#${cid}`,
        status: o.status || '',
        statusCode: o.status_code,
        awb: s.awb || '',
        courier: s.courier || s.sr_courier_name || '',
        paymentMethod: o.payment_method || '',
        isCod: String(o.payment_method || '').toLowerCase() === 'cod' || o.cod === 1,
        total: parseFloat(o.total) || 0,
        createdAt: toStamp(o.channel_created_at || o.created_at),
        deliveredDate: toStamp(o.delivered_date),
        etd: toStamp(o.etd_date),
        weight: parseFloat(s.weight) || 0,
        customer: {
            name: o.customer_name || '',
            address: [o.customer_address, o.customer_address_2].filter(Boolean).join(', '),
            city: o.customer_city || '',
            state: o.customer_state || '',
            pincode: o.customer_pincode || '',
            email: o.customer_email || '',
        },
        products: (o.products || []).map(p => ({
            name: p.name || '',
            sku: p.channel_sku || p.sku || '',
            qty: parseInt(p.quantity, 10) || 1,
            price: parseFloat(p.selling_price ?? p.price) || 0,
        })),
    };
};

let _map = null;
let _mapAt = 0;

/** Recent orders keyed by channel order id, "#id", AWB and shipment id. */
const orderMap = async (force = false) => {
    if (!force && _map && Date.now() - _mapAt < ORDER_MAP_TTL) return _map;
    if (!isConfigured()) return new Map();
    const map = new Map();
    try {
        for (let page = 1; page <= MAX_PAGES; page++) {
            const d = await call('get', '/orders', { params: { per_page: PAGE_SIZE, page, sort: 'DESC', sort_by: 'id' } });
            const rows = d?.data || [];
            for (const raw of rows) {
                const r = normalize(raw);
                if (r.channelOrderId && !map.has(r.channelOrderId)) { map.set(r.channelOrderId, r); map.set(r.orderNumber, r); }
                if (r.awb && !map.has(`A:${r.awb}`)) map.set(`A:${r.awb}`, r);
                if (r.shipmentId) map.set(`S:${r.shipmentId}`, r);
            }
            const pg = d?.meta?.pagination;
            if (rows.length < PAGE_SIZE || (pg && pg.current_page >= pg.total_pages)) break;
        }
        _map = map;
        _mapAt = Date.now();
        return map;
    } catch (e) {
        console.error('[SHIPROCKET] order list failed:', e.response?.status, errText(e));
        return _map || map;
    }
};

/** Orders created in the last `days` days (newest first), de-duplicated. */
const listOrders = async (days = 30, force = false) => {
    const map = await orderMap(force);
    const since = Date.now() - days * 864e5;
    const seen = new Set();
    const out = [];
    for (const r of map.values()) {
        if (seen.has(r.orderId)) continue;
        seen.add(r.orderId);
        const t = Date.parse(String(r.createdAt).replace(' ', 'T') + '+05:30');
        if (!isNaN(t) && t < since) continue;
        out.push(r);
    }
    return out;
};

/** One order by Shopify name: map first, then Shiprocket search. */
const findOrder = async (name, map) => {
    const id = clean(name);
    const m = map || await orderMap();
    if (m.has(id)) return m.get(id);
    try {
        const d = await call('get', '/orders', { params: { search: id, per_page: 10 } });
        const hit = (d?.data || []).map(normalize).find(r => r.channelOrderId === id);
        if (hit) { m.set(id, hit); m.set(hit.orderNumber, hit); if (hit.awb) m.set(`A:${hit.awb}`, hit); return hit; }
    } catch (e) {
        console.warn(`[SHIPROCKET] search ${id} failed:`, errText(e));
    }
    return null;
};

const byAwb = async (awb) => {
    const m = await orderMap();
    if (m.has(`A:${awb}`)) return m.get(`A:${awb}`);
    const fresh = await orderMap(true);
    return fresh.get(`A:${awb}`) || null;
};

/** Which of these Shopify orders are in Shiprocket (there is no approve step). */
const checkOrders = async (names) => {
    const map = await orderMap(true);
    const found = [], missing = [], shipmentMap = {};
    for (const n of names) {
        const r = await findOrder(n, map);
        if (r && r.shipmentId && !/cancel/i.test(r.status)) { found.push(clean(n)); shipmentMap[clean(n)] = r.shipmentId; }
        else missing.push({ orderId: clean(n), reason: r ? `Shiprocket status: ${r.status}` : 'Not in Shiprocket yet (Shopify channel sync)' });
    }
    return { found, missing, shipmentMap };
};

// ─────────────────────────────────────────────────────────────
// Couriers / serviceability
// ─────────────────────────────────────────────────────────────

let _pickup = null;
const pickupPincode = async () => {
    if (process.env.SHIPROCKET_PICKUP_PINCODE) return process.env.SHIPROCKET_PICKUP_PINCODE.trim();
    if (_pickup) return _pickup;
    try {
        const d = await call('get', '/settings/company/pickup');
        const list = d?.data?.shipping_address || [];
        const p = list.find(a => a.is_primary_location === 1) || list[0];
        _pickup = String(p?.pin_code || '201301');
    } catch { _pickup = '201301'; }
    return _pickup;
};

/**
 * Couriers for a pincode, serviceable first then cheapest.
 * @returns {{ success, couriers: [{id, name, serviceable, cod, prepaid, rate, tat, etd, zone}], recommendedId, expectedDelivery }}
 */
const recommendCouriers = async ({ toPincode, paymentMethod = 'cod', mrp = 0, weightKg, orderId } = {}) => {
    const wantCod = String(paymentMethod).toLowerCase() === 'cod';
    try {
        const params = orderId
            ? { order_id: orderId }
            : { pickup_postcode: await pickupPincode(), delivery_postcode: String(toPincode || ''), cod: wantCod ? 1 : 0, weight: weightKg || DEFAULT_WEIGHT_KG, declared_value: mrp || undefined };
        const d = await call('get', '/courier/serviceability/', { params });
        const raw = d?.data?.available_courier_companies || [];
        const couriers = raw.map(c => ({
            id: c.courier_company_id,
            name: c.courier_name || '',
            serviceable: true,
            cod: c.cod === 1,
            prepaid: true,
            rate: parseFloat(c.rate ?? c.freight_charge) || null,
            tat: c.estimated_delivery_days ? `${c.estimated_delivery_days} days` : '',
            etd: c.etd || '',
            zone: c.zone || '',
            rating: c.rating,
        })).filter(c => !wantCod || c.cod);
        couriers.sort((a, b) => (a.rate ?? 1e9) - (b.rate ?? 1e9));
        const rec = d?.data?.recommended_courier_company_id || d?.data?.shiprocket_recommended_courier_id;
        const recC = couriers.find(c => c.id === rec);
        return { success: d?.status === 200 || couriers.length > 0, couriers, recommendedId: rec || null, expectedDelivery: recC?.etd || couriers[0]?.etd || '' };
    } catch (e) {
        const st = e.response?.status;
        // 404 = no courier serves this pincode
        return { success: false, couriers: [], message: st === 404 ? 'No courier serves this pincode' : errText(e) };
    }
};

const checkPincode = async (pincode) => {
    const r = await recommendCouriers({ toPincode: pincode, paymentMethod: 'prepaid' });
    return { success: r.couriers.length > 0, data: r.couriers.length ? { serviceable: true, couriers: r.couriers.length, cod: r.couriers.some(c => c.cod) } : null, message: r.message };
};

const getRate = async ({ toPincode, weightKg, paymentMethod = 'cod', mrp } = {}) => {
    const r = await recommendCouriers({ toPincode, paymentMethod, mrp, weightKg });
    return { success: r.success, rates: r.couriers, message: r.message };
};

/** Why can't this pincode ship, and which couriers can. */
const diagnoseServiceability = async ({ pincode, paymentMethod = 'cod', mrp = 0 }) => {
    const pin = String(pincode || '').trim();
    if (!/^\d{6}$/.test(pin)) return { pincode: pin, serviceable: false, issue: `Invalid pincode "${pin}" — must be 6 digits`, couriers: [] };
    const wantCod = String(paymentMethod).toLowerCase() === 'cod';
    const r = await recommendCouriers({ toPincode: pin, paymentMethod, mrp });
    let issue = null;
    if (!r.couriers.length) {
        if (wantCod) {
            const pre = await recommendCouriers({ toPincode: pin, paymentMethod: 'prepaid', mrp });
            issue = pre.couriers.length ? `Pincode ${pin} has no COD courier (prepaid works)` : `Pincode ${pin} is not serviceable by any courier`;
        } else {
            issue = `Pincode ${pin} is not serviceable by any courier`;
        }
    }
    return {
        pincode: pin,
        serviceable: r.couriers.length > 0,
        issue,
        couriers: r.couriers,
        availableCouriers: r.couriers.map(c => c.name),
        expectedDelivery: r.expectedDelivery || '',
    };
};

const getWarehouses = async () => {
    try {
        const d = await call('get', '/settings/company/pickup');
        const list = d?.data?.shipping_address || [];
        return {
            success: true,
            warehouses: list.map(a => ({
                id: a.id, name: a.pickup_location, address: [a.address, a.address_2].filter(Boolean).join(', '),
                city: a.city, state: a.state, pincode: a.pin_code, phone: a.phone, primary: a.is_primary_location === 1, status: a.status,
            })),
        };
    } catch (e) {
        return { success: false, warehouses: [], message: errText(e) };
    }
};

// ─────────────────────────────────────────────────────────────
// Ship: assign AWB + book pickup
// ─────────────────────────────────────────────────────────────

const bookPickup = async (shipmentIds) => {
    const ids = [...new Set((shipmentIds || []).filter(Boolean).map(Number))];
    if (!ids.length) return { success: true, scheduled: 0, total: 0 };
    let scheduled = 0;
    const errors = [];
    for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        try {
            const d = await call('post', '/courier/generate/pickup', { data: { shipment_id: batch }, timeout: 60000 });
            if (d?.pickup_status === 1) scheduled += batch.length;
            else errors.push(typeof d?.response?.data === 'string' ? d.response.data : (d?.message || 'Pickup not booked'));
        } catch (e) {
            const msg = errText(e);
            if (/already/i.test(msg)) scheduled += batch.length; else errors.push(msg);
        }
    }
    return { success: scheduled > 0, scheduled, total: ids.length, errors: errors.length ? errors : undefined };
};

/**
 * "Ship" orders: find each Shopify order in Shiprocket, assign an AWB, then book pickup.
 * options.logistics = a courier name (from the courier picker) to force that courier.
 * Same result shape the iThink module returned.
 */
const createOrders = async (orders, options = {}) => {
    const forced = String(options.logistics || process.env.SHIPROCKET_COURIER || '').trim().toLowerCase();
    const forcedId = (process.env.SHIPROCKET_COURIER_ID || '').trim();
    const map = await orderMap(true);
    const results = [];

    const one = async (o) => {
        const ref = clean(o.orderId ?? o.name ?? o.id);
        const pin = String(o.shippingDetails?.zip || o.shippingDetails?.pincode || '').trim();
        const payMethod = isCOD(o.payment) ? 'cod' : 'prepaid';
        const ctx = { pincode: pin, paymentMethod: payMethod, mrp: String(o.orderTotal ?? '0'), courierTried: forced || 'auto (Shiprocket recommendation)' };
        const r = await findOrder(ref, map);
        if (!r) return { orderId: ref, success: false, message: `#${ref} is not in Shiprocket yet. Check the Shopify channel sync in Shiprocket.`, ...ctx };
        if (/cancel/i.test(r.status)) return { orderId: ref, success: false, message: 'Order is cancelled in Shiprocket', ...ctx };
        if (r.awb) {
            return { orderId: ref, success: true, awb: r.awb, shipmentId: String(r.shipmentId), courier: r.courier, trackingUrl: `https://shiprocket.co/tracking/${r.awb}`, message: 'Already shipped' };
        }
        const body = { shipment_id: r.shipmentId };
        if (forced && forced !== 'auto' && forced !== 'recommended') {
            const rec = await recommendCouriers({ orderId: r.orderId, paymentMethod: payMethod });
            const pick = rec.couriers.find(c => c.name.toLowerCase() === forced) || rec.couriers.find(c => c.name.toLowerCase().includes(forced));
            if (!pick) return { orderId: ref, success: false, message: `${options.logistics} does not serve this order`, ...ctx, pincode: pin || r.customer.pincode };
            body.courier_id = pick.id;
        } else if (forcedId) {
            body.courier_id = forcedId;
        }
        try {
            const d = await call('post', '/courier/assign/awb', { data: body, timeout: 60000 });
            const a = d?.response?.data || {};
            if (d?.awb_assign_status === 1 && a.awb_code) {
                return { orderId: ref, success: true, awb: String(a.awb_code), shipmentId: String(a.shipment_id || r.shipmentId), courier: a.courier_name || '', trackingUrl: `https://shiprocket.co/tracking/${a.awb_code}`, message: 'AWB assigned' };
            }
            const msg = a.awb_assign_error || d?.message || 'AWB not assigned';
            return { orderId: ref, success: false, message: msg, ...ctx, pincode: pin || r.customer.pincode };
        } catch (e) {
            return { orderId: ref, success: false, message: errText(e), ...ctx, pincode: pin || r.customer.pincode };
        }
    };

    // 4 at a time keeps well inside Shiprocket's rate limit
    for (let i = 0; i < orders.length; i += 4) {
        results.push(...await Promise.all(orders.slice(i, i + 4).map(one)));
    }

    const fresh = results.filter(x => x.success && x.message === 'AWB assigned');
    if (fresh.length) {
        const p = await bookPickup(fresh.map(x => x.shipmentId));
        if (p.errors) console.warn('[SHIPROCKET] pickup:', p.errors);
        fresh.forEach(x => { x.pickup = p.success; });
    }
    _map = null;
    console.log(`[SHIPROCKET] ship: ${results.filter(x => x.success).length}/${orders.length}`);
    return { results };
};

// ─────────────────────────────────────────────────────────────
// Labels, manifest, tracking, cancel, wallet
// ─────────────────────────────────────────────────────────────

const shipmentIdsFor = async (awbs) => {
    const ids = [];
    const missing = [];
    for (const a of awbs) {
        const r = await byAwb(a);
        if (r?.shipmentId) ids.push(r.shipmentId); else missing.push(a);
    }
    return { ids, missing };
};

/** Label PDF(s) for AWBs (100 per PDF). Same shape as the iThink module. */
const printLabel = async (awbNumbers) => {
    const awbs = (Array.isArray(awbNumbers) ? awbNumbers : [awbNumbers]).filter(Boolean).map(String);
    if (!awbs.length) return { success: false, message: 'No AWB numbers provided' };
    try {
        const { ids, missing } = await shipmentIdsFor(awbs);
        if (!ids.length) return { success: false, message: `No Shiprocket shipment found for ${missing.join(', ')}` };
        const labelUrls = [];
        for (let i = 0; i < ids.length; i += 100) {
            const d = await call('post', '/courier/generate/label', { data: { shipment_id: ids.slice(i, i + 100) }, timeout: 120000 });
            if (d?.label_created === 1 && d.label_url) labelUrls.push(d.label_url);
            else return { success: false, message: d?.response || d?.message || 'Label not created', labelUrls };
        }
        const first = labelUrls[0];
        return {
            success: true, labelUrl: first, label_url: first, label_pdf_url: first, labelUrls, missing,
            data: { status: 'success', label_pdf_url: first, label_url: first, labelUrls },
        };
    } catch (e) {
        return { success: false, message: errText(e) };
    }
};

const printManifest = async (awbNumbers) => {
    const awbs = (Array.isArray(awbNumbers) ? awbNumbers : [awbNumbers]).filter(Boolean).map(String);
    try {
        const { ids } = await shipmentIdsFor(awbs);
        if (!ids.length) return { success: false, message: 'No shipments' };
        const d = await call('post', '/manifests/generate', { data: { shipment_id: ids } });
        return d?.manifest_url ? { success: true, manifestUrl: d.manifest_url, data: d } : { success: false, message: d?.message || 'Manifest failed' };
    } catch (e) {
        return { success: false, message: errText(e) };
    }
};

/** "PICKED UP" -> "Picked Up" */
const nice = (s) => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/\bRto\b/g, 'RTO').replace(/\bNdr\b/g, 'NDR');

/**
 * Tracking for AWBs, in the iThink shape the NDR board reads:
 * { [awb]: { current_status, logistic, last_scan_details, scan_details[], ofd_count, expected_delivery_date } }
 */
const trackOrder = async (awbNumbers) => {
    const awbs = (Array.isArray(awbNumbers) ? awbNumbers : [awbNumbers]).filter(Boolean).map(String);
    if (!awbs.length) return { success: false, data: null };
    const out = {};
    try {
        for (let i = 0; i < awbs.length; i += 50) {
            const d = await call('post', '/courier/track/awbs', { data: { awbs: awbs.slice(i, i + 50) }, timeout: 60000 });
            Object.entries(d || {}).forEach(([awb, v]) => {
                const td = v?.tracking_data || {};
                const st = (td.shipment_track || [])[0] || {};
                const acts = (td.shipment_track_activities || []).map(a => ({
                    status: nice(a['sr-status-label'] || a.status || ''),
                    status_date_time: toStamp(a.date),
                    scan_location: a.location || '',
                    remark: a.activity || '',
                    reason: /undeliver|ndr|not delivered|refus|unavailable|incomplete|closed/i.test(String(a.activity || '')) ? a.activity : '',
                }));
                acts.sort((a, b) => String(a.status_date_time).localeCompare(String(b.status_date_time)));
                const last = acts[acts.length - 1] || {};
                if (!st.current_status && !acts.length) return; // AWB unknown / no scans yet
                out[awb] = {
                    current_status: nice(st.current_status || last.status || ''),
                    logistic: st.courier_name || '',
                    last_scan_details: last,
                    scan_details: acts,
                    ofd_count: acts.filter(a => /^out for delivery$/i.test(a.status)).length,
                    expected_delivery_date: toStamp(st.edd || td.etd),
                    delivered_date: toStamp(st.delivered_date),
                    track_url: td.track_url || `https://shiprocket.co/tracking/${awb}`,
                };
            });
        }
        return { success: Object.keys(out).length > 0, data: out };
    } catch (e) {
        console.error('[SHIPROCKET] track failed:', errText(e));
        return { success: Object.keys(out).length > 0, data: Object.keys(out).length ? out : null };
    }
};

const cancelIds = async (ids) => {
    if (!ids.length) return { success: false, message: 'Nothing to cancel' };
    try {
        const d = await call('post', '/orders/cancel', { data: { ids } });
        _map = null;
        return { success: true, data: d };
    } catch (e) {
        const msg = errText(e);
        return /already/i.test(msg) ? { success: true, message: 'Already cancelled' } : { success: false, message: msg };
    }
};

/** Cancel by AWB (iThink signature). */
const cancelOrder = async (awbNumbers) => {
    const awbs = (Array.isArray(awbNumbers) ? awbNumbers : [awbNumbers]).filter(Boolean).map(String);
    const ids = [];
    for (const a of awbs) { const r = await byAwb(a); if (r) ids.push(r.orderId); }
    if (!ids.length) return { success: false, message: `No Shiprocket order for AWB ${awbs.join(', ')}` };
    return cancelIds(ids);
};

/** Cancel by Shopify order name (orders with no AWB yet). */
const cancelByOrderName = async (name) => {
    const r = await findOrder(name, await orderMap(true));
    if (!r) return { success: true, message: 'Not in Shiprocket — nothing to cancel there' };
    if (/cancel/i.test(r.status)) return { success: true, message: 'Already cancelled in Shiprocket' };
    return cancelIds([r.orderId]);
};

const getOrderDetails = async (awbNumbers) => {
    const awbs = (Array.isArray(awbNumbers) ? awbNumbers : [awbNumbers]).filter(Boolean).map(String);
    const data = {};
    for (const a of awbs) { const r = await byAwb(a); if (r) data[a] = r; }
    return { success: Object.keys(data).length > 0, data };
};

const getWalletBalance = async () => {
    if (!isConfigured()) return { success: false, balance: null, message: 'Shiprocket login not set (SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD)', dashboardUrl: 'https://app.shiprocket.in/' };
    try {
        const d = await call('get', '/account/details/wallet-balance', { timeout: 15000 });
        return { success: true, balance: parseFloat(d?.data?.balance_amount) || 0 };
    } catch (e) {
        return { success: false, balance: null, message: errText(e), dashboardUrl: 'https://app.shiprocket.in/' };
    }
};

// ─────────────────────────────────────────────────────────────
// NDR actions + COD remittance
// ─────────────────────────────────────────────────────────────

/**
 * Act on an undelivered shipment. action 'reattempt' or 'rto'.
 * Shiprocket: POST /ndr/{awb}/action { action: 're-attempt' | 'return', comments, ... }
 */
const ndrAction = async ({ awb, action, date, phone, address, remark }) => {
    const isRto = String(action).toLowerCase() === 'rto';
    const body = {
        action: isRto ? 'return' : 're-attempt',
        comments: remark || (isRto ? 'Return to origin requested from GRLHOOD dashboard' : 'Re-attempt requested from GRLHOOD dashboard'),
    };
    if (!isRto) {
        if (date) body.deferred_date = date;
        if (phone) body.phone = String(phone).replace(/\D/g, '').slice(-10);
        if (address) body.address1 = String(address);
    }
    try {
        const d = await call('post', `/ndr/${encodeURIComponent(awb)}/action`, { data: body });
        return { success: true, message: d?.message || 'Done', raw: d };
    } catch (e) {
        const msg = errText(e);
        const already = /already/i.test(msg);
        return { success: already, alreadyDone: already, message: already ? `Already requested on Shiprocket` : msg };
    }
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const srDate = (d) => `${d.getFullYear()}-${MON[d.getMonth()]}-${String(d.getDate()).padStart(2, '0')}`; // Shiprocket wants 2026-Nov-01

/** COD remittances paid by Shiprocket in the last `days` days (raw rows). */
const getRemittanceRows = async (days = 45) => {
    const to = new Date();
    const from = new Date(Date.now() - days * 864e5);
    const rows = [];
    for (let page = 1; page <= 10; page++) {
        const d = await call('get', '/account/details/remittance', { params: { from: srDate(from), to: srDate(to), page, per_page: 50 } });
        rows.push(...(d?.data || []));
        const pg = d?.meta?.pagination;
        if (!pg || pg.current_page >= pg.total_pages) break;
    }
    return rows;
};


/* ---------- Pincode check for the storefront (product page delivery estimate) ---------- */
let _pickupPin = null, _pickupAt = 0;
const pickupPin = async () => {
    if (_pickupPin && Date.now() - _pickupAt < 12 * 3600 * 1000) return _pickupPin;
    if (process.env.SHIPROCKET_PICKUP_PIN) return (_pickupPin = String(process.env.SHIPROCKET_PICKUP_PIN).trim());
    const d = await call('get', '/settings/company/pickup');
    const list = d?.data?.shipping_address || [];
    const p = list.find((a) => a.is_primary_location) || list[0];
    if (!p?.pin_code) throw new Error('No Shiprocket pickup location');
    _pickupPin = String(p.pin_code); _pickupAt = Date.now();
    return _pickupPin;
};
const _svc = new Map();
/** Can Shiprocket deliver to this pincode? Returns {ok, city, state, cod, minDays, maxDays}. */
const serviceability = async (pin) => {
    pin = String(pin || '').replace(/\D/g, '');
    if (pin.length !== 6) return { ok: false, reason: 'bad_pin' };
    const hit = _svc.get(pin);
    if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.v;
    const from = await pickupPin();
    const ask = async (cod) => {
        try {
            const d = await call('get', '/courier/serviceability/', { params: { pickup_postcode: from, delivery_postcode: pin, weight: 0.2, cod: cod ? 1 : 0 }, timeout: 20000 });
            return d?.data?.available_courier_companies || [];
        } catch (e) { if (e.response?.status === 404) return []; throw e; }
    };
    let list = await ask(true), cod = list.some((c) => Number(c.cod) === 1);
    if (!list.length) list = await ask(false);
    let v;
    if (!list.length) v = { ok: false, reason: 'not_serviceable' };
    else {
        const days = list.map((c) => parseInt(c.estimated_delivery_days, 10)).filter((n) => n > 0).sort((a, b) => a - b);
        const c0 = list[0];
        v = { ok: true, city: c0.city || '', state: c0.state || '', cod, minDays: days[0] || null, maxDays: days.length ? days[Math.min(days.length - 1, Math.floor(days.length / 2))] : null };
    }
    _svc.set(pin, { at: Date.now(), v });
    return v;
};

module.exports = {
    serviceability,
    isConfigured,
    isCOD,
    clean,
    orderMap,
    listOrders,
    findOrder,
    checkOrders,
    createOrders,
    bookPickup,
    printLabel,
    printManifest,
    trackOrder,
    cancelOrder,
    cancelByOrderName,
    getOrderDetails,
    checkPincode,
    getRate,
    getWarehouses,
    recommendCouriers,
    diagnoseServiceability,
    getWalletBalance,
    ndrAction,
    getRemittanceRows,
};
