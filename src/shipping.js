const axios = require('axios');
require('dotenv').config();

/**
 * Shiprocket shipping integration (replaces RapidShyp).
 *
 * Auth: POST /auth/login with SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD (an API user
 * made under Settings > API in Shiprocket). The token lasts ~10 days; it is kept in
 * memory and refreshed on a 401.
 *
 * Shopify orders reach Shiprocket by the Shopify channel, with channel_order_id equal to
 * the Shopify order name without "#" (e.g. "GRL16294"). There is no approve step:
 * a NEW order already has a shipment, so the flow is assign AWB -> pickup -> label.
 *
 * Exports keep the names the old RapidShyp module had, so server routes did not change shape.
 */

const BASE = 'https://apiv2.shiprocket.in/v1/external';
const PAGE_SIZE = 100;          // Shiprocket accepts up to 100 per page
const MAX_PAGES = 20;           // newest 2,000 orders are enough for the dashboard
const ORDER_MAP_TTL = 2 * 60 * 1000;

const http = axios.create({ baseURL: BASE, timeout: 30000 });

let _token = null;
let _tokenAt = 0;
const TOKEN_TTL = 8 * 24 * 60 * 60 * 1000; // re-login after 8 days (token lives 10)

const isConfigured = () => !!((process.env.SHIPROCKET_EMAIL || '').trim() && (process.env.SHIPROCKET_PASSWORD || '').trim());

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

const getToken = async () => {
    if (_token && Date.now() - _tokenAt < TOKEN_TTL) return _token;
    return login();
};

/** One request with auth, one re-login on 401, and backoff on 429. */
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

/** "#GRL16294" / "GRL16294" / "grl16294" -> "GRL16294" */
const clean = (id) => String(id || '').trim().replace(/^#/, '').toUpperCase();

/** Shiprocket order list record -> the shape the dashboard uses. */
const normalize = (o) => {
    const s = (o.shipments && o.shipments[0]) || {};
    const cid = clean(o.channel_order_id);
    return {
        order_id: o.id,                       // Shiprocket order id (used to cancel)
        shipment_id: s.id || null,            // used for AWB, pickup, label
        seller_order_id: `#${cid}`,
        channel_order_id: cid,
        order_status: o.status || '',
        status_code: o.status_code,
        awb_number: s.awb || '',
        courier_name: s.courier || s.sr_courier_name || '',
        payment_method: o.payment_method,
        contact_name: o.customer_name,
        total_order_value: o.total,
        store_name: o.channel_name,
        created_on: o.created_at,
        rto_risk: o.rto_risk || '',
        id: o.id,
    };
};

let _orderMapCache = null;
let _orderMapTimestamp = 0;

/**
 * All recent Shiprocket orders as a Map keyed by channel order id ("GRL16294" and "#GRL16294"),
 * AWB, Shiprocket order id and shipment id. Cached for 2 minutes; force=true skips the cache.
 */
const fetchAllOrders = async (force = false) => {
    if (!force && _orderMapCache && Date.now() - _orderMapTimestamp < ORDER_MAP_TTL) return _orderMapCache;
    if (!isConfigured()) return new Map();

    const map = new Map();
    let fetched = 0;
    try {
        for (let page = 1; page <= MAX_PAGES; page++) {
            const d = await call('get', '/orders', { params: { per_page: PAGE_SIZE, page, sort: 'DESC', sort_by: 'id' } });
            const rows = d?.data || [];
            for (const raw of rows) {
                const r = normalize(raw);
                if (r.channel_order_id) {
                    // newest wins when the same order was pushed twice
                    if (!map.has(r.channel_order_id)) { map.set(r.channel_order_id, r); map.set(r.seller_order_id, r); }
                }
                if (r.awb_number) map.set(r.awb_number, r);
                if (r.order_id) map.set(String(r.order_id), r);
                if (r.shipment_id) map.set(`S:${r.shipment_id}`, r);
            }
            fetched += rows.length;
            const pg = d?.meta?.pagination;
            if (rows.length < PAGE_SIZE || (pg && pg.current_page >= pg.total_pages)) break;
        }
        console.log(`[SHIPROCKET] Order map: ${fetched} orders`);
        _orderMapCache = map;
        _orderMapTimestamp = Date.now();
        return map;
    } catch (e) {
        console.error('[SHIPROCKET] Order map failed:', e.response?.status, errText(e));
        return _orderMapCache || map;
    }
};

/** Find one order by its Shopify name, using the map first and Shiprocket search second. */
const resolveOrder = async (channelOrderId, map) => {
    const id = clean(channelOrderId);
    const m = map || await fetchAllOrders();
    if (m.has(id)) return m.get(id);
    try {
        const d = await call('get', '/orders', { params: { search: id, per_page: 10 } });
        const hit = (d?.data || []).map(normalize).find(r => r.channel_order_id === id);
        if (hit) {
            m.set(id, hit); m.set(`#${id}`, hit);
            if (hit.awb_number) m.set(hit.awb_number, hit);
            return hit;
        }
    } catch (e) {
        console.warn(`[SHIPROCKET] Search for ${id} failed:`, errText(e));
    }
    return null;
};

/** Orders list for the dashboard's shipping map (AWB + status per Shopify order). */
const fetchOrdersWithRTO = async () => {
    if (!isConfigured()) return { success: false, data: [], message: 'Shiprocket not configured' };
    const map = await fetchAllOrders();
    const seen = new Set();
    const data = [];
    for (const r of map.values()) {
        if (seen.has(r.order_id)) continue;
        seen.add(r.order_id);
        data.push(r);
    }
    return { success: true, data };
};

/**
 * Shiprocket has no approve step. This checks every order is in Shiprocket and returns
 * its shipment id, so the Ship step can go straight to AWB assignment.
 */
const bulkApproveOrders = async (shopifyOrderIds) => {
    const map = await fetchAllOrders(true);
    const shipmentMap = {};
    let found = 0, notFound = 0;
    const missing = [];
    for (const raw of shopifyOrderIds) {
        const r = await resolveOrder(raw, map);
        if (r && r.shipment_id) { shipmentMap[clean(raw)] = r.shipment_id; found++; }
        else { notFound++; missing.push(clean(raw)); }
    }
    return {
        success: found > 0,
        approved: 0,
        alreadyApproved: found,
        ready: found,
        notFound,
        missing,
        shipmentMap,
        message: `${found} ready in Shiprocket${notFound ? `, ${notFound} not found` : ''}`,
    };
};

/**
 * Assign AWBs. Courier is Shiprocket's pick for the order (your courier priority rules)
 * unless SHIPROCKET_COURIER_ID is set.
 */
const bulkAssignAWB = async (orderNames, shipmentMap = {}) => {
    const map = await fetchAllOrders(true);
    const courierId = (process.env.SHIPROCKET_COURIER_ID || '').trim();
    const results = [];
    const toAssign = [];

    for (const raw of orderNames) {
        const id = clean(raw);
        const r = await resolveOrder(id, map);
        const shipmentId = r?.shipment_id || shipmentMap[id] || shipmentMap[raw];
        if (r?.awb_number) {
            results.push({ orderId: id, success: true, awb: r.awb_number, courier: r.courier_name, shipmentId: r.shipment_id, message: 'Already assigned' });
        } else if ((r?.order_status || '').toUpperCase().includes('CANCEL')) {
            results.push({ orderId: id, success: false, message: 'Cancelled in Shiprocket' });
        } else if (shipmentId) {
            toAssign.push({ id, shipmentId });
        } else {
            results.push({ orderId: id, success: false, message: `#${id} is not in Shiprocket yet (check the Shopify channel sync)` });
        }
    }

    const BATCH = 5;
    for (let i = 0; i < toAssign.length; i += BATCH) {
        const batch = toAssign.slice(i, i + BATCH);
        const out = await Promise.all(batch.map(async (o) => {
            try {
                const body = { shipment_id: o.shipmentId };
                if (courierId) body.courier_id = courierId;
                const d = await call('post', '/courier/assign/awb', { data: body, timeout: 45000 });
                const a = d?.response?.data || {};
                if (d?.awb_assign_status === 1 && a.awb_code) {
                    return { orderId: o.id, success: true, awb: String(a.awb_code), courier: a.courier_name || '', shipmentId: a.shipment_id || o.shipmentId };
                }
                const msg = a.awb_assign_error || d?.message || 'AWB not assigned';
                return { orderId: o.id, success: false, shipmentId: o.shipmentId, message: msg };
            } catch (e) {
                return { orderId: o.id, success: false, shipmentId: o.shipmentId, message: errText(e) };
            }
        }));
        results.push(...out);
    }

    _orderMapCache = null; // AWBs changed
    const ok = results.filter(r => r.success).length;
    console.log(`[SHIPROCKET] AWB: ${ok}/${orderNames.length} assigned`);
    return { success: ok > 0, results };
};

/** Book pickup for shipments that have an AWB. */
const bulkSchedulePickup = async (assignments) => {
    const ids = [...new Set((assignments || []).filter(a => a.shipmentId && a.awb).map(a => Number(a.shipmentId)))];
    if (!ids.length) return { success: true, scheduled: 0, total: 0, message: 'Nothing to schedule' };
    let scheduled = 0;
    const errors = [];
    const BATCH = 50;
    for (let i = 0; i < ids.length; i += BATCH) {
        const batch = ids.slice(i, i + BATCH);
        try {
            const d = await call('post', '/courier/generate/pickup', { data: { shipment_id: batch }, timeout: 45000 });
            if (d?.pickup_status === 1) scheduled += batch.length;
            else errors.push(d?.response?.data || d?.message || 'Pickup not booked');
        } catch (e) {
            const msg = errText(e);
            // Shipments already in the pickup queue count as scheduled.
            if (/already/i.test(msg)) scheduled += batch.length; else errors.push(msg);
        }
    }
    console.log(`[SHIPROCKET] Pickup: ${scheduled}/${ids.length}`);
    return { success: scheduled > 0, scheduled, total: ids.length, errors: errors.length ? errors : undefined };
};

const schedulePickup = async (shipmentId, awb) => {
    const r = await bulkSchedulePickup([{ shipmentId, awb }]);
    return { success: r.success, data: r, message: r.errors?.[0] };
};

/** One PDF with every label. */
const bulkGenerateLabels = async (shipmentIds) => {
    const ids = [...new Set((shipmentIds || []).filter(Boolean).map(Number))];
    if (!ids.length) return { success: false, labelUrl: '', labels: [], message: 'No shipments' };
    try {
        const d = await call('post', '/courier/generate/label', { data: { shipment_id: ids }, timeout: 60000 });
        const labelUrl = d?.label_url || '';
        if (d?.label_created === 1 && labelUrl) {
            return { success: true, labelUrl, labels: [], notCreated: d.not_created || [], data: { ...d, label_url: labelUrl, labelUrl, label_pdf_url: labelUrl } };
        }
        return { success: false, labelUrl: '', labels: [], message: d?.response || d?.message || 'Label not created (assign an AWB first)' };
    } catch (e) {
        return { success: false, labelUrl: '', labels: [], message: errText(e) };
    }
};

const generateLabel = async (shipmentIds) => {
    const r = await bulkGenerateLabels(shipmentIds);
    return r.success ? { success: true, data: r.data } : { success: false, message: r.message };
};

/** Shipment id for an AWB. */
const findOrderIdByAWB = async (awb) => {
    if (!awb) return null;
    const map = await fetchAllOrders();
    if (map.has(awb)) return map.get(awb).shipment_id;
    try {
        const d = await call('get', `/courier/track/awb/${encodeURIComponent(awb)}`);
        const t = d?.tracking_data?.shipment_track?.[0];
        return t?.shipment_id || null;
    } catch (e) {
        return null;
    }
};

/** Order + shipment for a Shopify order name. */
const getOrderInfo = async (channelOrderId) => {
    const r = await resolveOrder(channelOrderId);
    if (!r) return { success: false, data: null };
    return {
        success: true,
        data: {
            ...r,
            shipment_id: r.shipment_id,
            awb: r.awb_number,
            shipment_lines: r.shipment_id ? [{ shipment_id: r.shipment_id, awb: r.awb_number, courier_name: r.courier_name, shipment_status: r.order_status }] : [],
        },
    };
};

const trackOrder = async (awb) => {
    try {
        const d = await call('get', `/courier/track/awb/${encodeURIComponent(awb)}`);
        return { success: true, data: d };
    } catch (e) {
        return { success: false, data: null, message: errText(e) };
    }
};

/** Cancel the Shiprocket order for a Shopify order name. */
const cancelOrder = async (channelOrderId) => {
    const r = await resolveOrder(channelOrderId, await fetchAllOrders(true));
    if (!r) return { success: false, message: `#${clean(channelOrderId)} not found in Shiprocket` };
    if ((r.order_status || '').toUpperCase().includes('CANCEL')) return { success: true, message: 'Already cancelled' };
    try {
        const d = await call('post', '/orders/cancel', { data: { ids: [r.order_id] } });
        _orderMapCache = null;
        return { success: true, data: d };
    } catch (e) {
        return { success: false, message: errText(e) };
    }
};

const getWalletBalance = async () => {
    if (!isConfigured()) return { success: false, balance: 0, message: 'Shiprocket not configured' };
    try {
        const d = await call('get', '/account/details/wallet-balance', { timeout: 15000 });
        const balance = parseFloat(d?.data?.balance_amount) || 0;
        return { success: true, balance };
    } catch (e) {
        return { success: false, balance: 0, message: errText(e) };
    }
};

/** Read-only health check used by /api/health. */
const ping = async () => {
    if (!isConfigured()) return { ok: false, message: 'not configured' };
    try { await getToken(); return { ok: true }; } catch (e) { return { ok: false, message: errText(e) }; }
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
    ping,
    fetchAllOrders,
    fetchOrdersWithRTO,
    bulkApproveOrders,
    cancelOrder,
    trackOrder,
    getOrderInfo,
    generateLabel,
    bulkAssignAWB,
    getWalletBalance,
    bulkGenerateLabels,
    findOrderIdByAWB,
    schedulePickup,
    bulkSchedulePickup,
};
