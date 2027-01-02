// Site health: is the store, the Case Designer and everything behind them working?
// Used by the dashboard's Site health tab and AKAAL HQ (GET /api/health/site, /api/health/events),
// and by a check every 10 minutes (GET /api/cron/health, Vercel cron) that emails
// when something breaks and when it recovers.
const axios = require('axios');
const { graphqlRequest } = require('./shopify');

const STORE = process.env.STOREFRONT_URL || 'https://www.grlhood.in';
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (GRLHOOD site check)' };
const FROM_STORE = { Referer: STORE + '/products/custom-grl-case', Origin: STORE };
let last = null;

const timed = async (name, group, fn) => {
    const t0 = Date.now();
    try {
        const r = (await fn()) || {};
        return { name, group, ok: r.ok !== false, warn: !!r.warn, ms: Date.now() - t0, detail: r.detail || '' };
    } catch (e) {
        const st = e.response && e.response.status;
        return { name, group, ok: false, warn: false, ms: Date.now() - t0, detail: (st ? 'HTTP ' + st + ' ' : '') + String(e.message || e).slice(0, 160) };
    }
};

async function page(path) {
    const r = await axios.get(STORE + path + (path.includes('?') ? '&' : '?') + 'grl_geo=IN&hc=' + Date.now(),
        { headers: UA, timeout: 20000, responseType: 'text', validateStatus: () => true, maxRedirects: 3 });
    const html = String(r.data || '');
    if (r.status === 403 || r.status === 429 || /cf-chl|challenge-platform/.test(html)) return { ok: true, warn: true, detail: 'Cloudflare asked for a check (normal for robots, shoppers are fine)', html: '' };
    if (r.status !== 200) return { ok: false, detail: 'HTTP ' + r.status, html };
    if (/Liquid error/i.test(html)) return { ok: false, detail: 'Page shows a Liquid error', html };
    return { ok: true, detail: Math.round(html.length / 1024) + ' KB', html };
}

async function designerBase() {
    const r = await page('/products/custom-grl-case');
    const m = r.html && r.html.match(/data-api="(https:\/\/[^"]+)"/);
    return { page: r, base: m ? m[1].replace(/\/$/, '') : '' };
}

async function runChecks() {
    const d = designerBase();
    const checks = await Promise.all([
        timed('Home page', 'Store', async () => { const r = await page('/'); return r; }),
        timed('Product page', 'Store', async () => { const r = await page('/products/swag'); if (r.ok && !r.warn && !/grl-variant-label/.test(r.html)) return { ok: false, detail: 'Case-type cards missing' }; return r; }),
        timed('All Products', 'Store', async () => { const r = await page('/collections/all'); if (r.ok && !r.warn && !/data-product-id/.test(r.html)) return { ok: false, detail: 'No products on the page' }; return r; }),
        timed('Case Designer page', 'Case Designer', async () => { const { page: r, base } = await d; if (r.ok && !r.warn && !base) return { ok: false, detail: 'Page has no Designer server address' }; return { ...r, detail: base ? 'Server: ' + base.replace('https://', '') : r.detail }; }),
        ...[['from www.grlhood.in', { Referer: 'https://www.grlhood.in/products/custom-grl-case', Origin: 'https://www.grlhood.in' }],
            ['from grlhood.in', { Referer: 'https://grlhood.in/products/custom-grl-case', Origin: 'https://grlhood.in' }],
            ['with no page named (Instagram, privacy settings)', {}]].map(([how, hd]) =>
            timed('Designer server ' + how, 'Case Designer', async () => {
                const { base } = await d; if (!base) return { ok: true, warn: true, detail: 'Server address not read' };
                const t0 = Date.now();
                const r = await axios.get(base + '/api/custom/views?hc=' + Date.now(), { headers: hd, timeout: 20000, validateStatus: () => true });
                const ms = Date.now() - t0;
                if (r.status !== 200) return { ok: false, detail: 'Refused: HTTP ' + r.status };
                if (r.headers['access-control-allow-origin'] !== '*') return { ok: false, detail: 'Browser would block it (CORS header ' + (r.headers['access-control-allow-origin'] || 'missing') + ')' };
                const n = Object.keys((r.data && r.data.views) || {}).length;
                if (!n) return { ok: false, detail: 'No views returned' };
                return ms > 5000 ? { ok: true, warn: true, detail: 'Slow: ' + ms + ' ms' } : { detail: n + ' case views, ' + ms + ' ms' };
            })),
        timed('Designer preview picture', 'Case Designer', async () => {
            const { base } = await d; if (!base) return { ok: true, warn: true, detail: 'Server address not read' };
            const v = await axios.get(base + '/api/custom/views', { headers: FROM_STORE, timeout: 20000 });
            const lv = (((v.data || {}).views || {})['201'] || {}).lv || 'x';
            const r = await axios.get(base + '/api/custom/light?k=201&c=0&v=' + lv, { headers: FROM_STORE, timeout: 20000, responseType: 'arraybuffer' });
            if (r.headers['access-control-allow-origin'] !== '*') return { ok: false, detail: 'Cached picture would be blocked (CORS header ' + (r.headers['access-control-allow-origin'] || 'missing') + ')' };
            return r.data.byteLength > 2000 ? { detail: Math.round(r.data.byteLength / 1024) + ' KB picture' } : { ok: false, detail: 'Empty picture' };
        }),
        timed('Delivery estimate', 'Case Designer', async () => {
            const { base } = await d; if (!base) return { ok: true, warn: true, detail: 'Server address not read' };
            const r = await axios.get(base + '/api/custom/pincode?pin=560001', { headers: FROM_STORE, timeout: 25000, validateStatus: () => true });
            if (r.data && r.data.ok) return { detail: 'Shiprocket: Bengaluru ' + (r.data.minDays || '?') + '-' + (r.data.maxDays || '?') + ' days' };
            return { ok: true, warn: true, detail: 'Shiprocket check failed, the page falls back to the old estimate' };
        }),
        timed('Shopper errors (24 h)', 'Case Designer', async () => {
            const ev = (await require('./health_events').list()).filter((e) => e.kind === 'shopper' && Date.now() - Date.parse(e.at) < 864e5);
            if (!ev.length) return { detail: 'None reported' };
            const last = ev[ev.length - 1];
            return { ok: ev.length < 5, warn: true, detail: ev.length + ' reported, latest ' + last.at.slice(11, 16) + ' UTC: ' + last.path + ' ' + (last.status ? 'HTTP ' + last.status : last.what) };
        }),
        /* an order must never be without its print file */
        timed('Orders with their design file', 'Case Designer', async () => {
            const q = 'created_at:>' + new Date(Date.now() - 2 * 864e5).toISOString() + ' AND created_at:<' + new Date(Date.now() - 15 * 60e3).toISOString();
            const r = await graphqlRequest(`query($q:String!){ orders(first:250, reverse:true, sortKey:CREATED_AT, query:$q){ nodes{ name cancelledAt lineItems(first:20){ nodes{ customAttributes{ key value } } } } } }`, { q });
            const want = [];
            for (const o of r.orders.nodes) for (const l of o.cancelledAt ? [] : o.lineItems.nodes) {
                const at = Object.fromEntries(l.customAttributes.map((x) => [x.key, x.value]));
                if (at._grl_sku) want.push([o.name + ' ' + at._grl_sku, at._grl_print || '']);
            }
            const gone = (await Promise.all(want.map(async ([name, url]) => {
                if (!/^https:\/\/cdn\.shopify\.com\//.test(url)) return name;
                const a = await axios.head(url + (url.includes('?') ? '&' : '?') + 'hc=' + Date.now(), { timeout: 15000, validateStatus: () => true }).catch(() => null);
                return a && (a.status === 404 || a.status === 410) ? name : '';
            }))).filter(Boolean);
            return gone.length ? { ok: false, detail: 'No print file: ' + gone.join(', ') } : { detail: want.length + ' orders in 2 days, all have it' };
        }),
        timed('Refused calls (24 h)', 'Case Designer', async () => {
            const ev = (await require('./health_events').list()).filter((e) => e.kind === 'refused' && Date.now() - Date.parse(e.at) < 864e5);
            if (!ev.length) return { detail: 'None' };
            return { ok: true, warn: true, detail: 'From ' + [...new Set(ev.map((e) => e.from.replace(/^https?:\/\/([^/]+).*$/, '$1')))].slice(0, 4).join(', ') };
        }),
        timed('Shopify', 'Services', async () => {
            const r = await graphqlRequest(`{ shop { name } themes(first:1, roles:[MAIN]){ nodes{ name updatedAt } } }`);
            const t = r.themes && r.themes.nodes[0];
            return { detail: 'Live theme: ' + (t ? t.name : '?') };
        }),
        timed('Bestseller lists', 'Services', async () => {
            const r = await graphqlRequest(`{ shop { metafield(namespace:"custom", key:"grl_best"){ value } } }`);
            const v = JSON.parse((r.shop.metafield || {}).value || '{}');
            const age = v.at ? (Date.now() - Date.parse(v.at)) / 864e5 : 99;
            if (age > 8) return { ok: true, warn: true, detail: 'Not refreshed for ' + Math.round(age) + ' days' };
            return { detail: 'Week ' + (v.w || '?') + ', ' + (v.d7 || []).length + ' sold in 7 days' };
        }),
        timed('Meta ad numbers', 'Services', async () => {
            const r = await graphqlRequest(`{ shop { metafield(namespace:"custom", key:"grl_ads"){ value } } }`);
            const v = JSON.parse((r.shop.metafield || {}).value || '{}');
            const age = v.updated ? (Date.now() - Date.parse(v.updated)) / 864e5 : 99;
            if (age > 2) return { ok: true, warn: true, detail: 'Daily pull has not run for ' + Math.round(age) + ' days' };
            return { detail: 'Updated ' + Math.round(age * 24) + ' h ago, ' + (v.days || []).length + ' days on file' };
        }),
        timed('Shiprocket', 'Services', async () => {
            const s = require('./shipping');
            const r = await s.getWalletBalance();
            return r && r.success !== false ? { detail: 'Wallet ₹' + (r.balance != null ? r.balance : '?') } : { ok: false, detail: (r && r.message) || 'Login failed' };
        }),
        timed('NBE supplier portal', 'Services', async () => {
            const base = (process.env.NBE_API_BASE || 'https://5060265239-api.nextbige.com').trim().replace(/\/+$/, '').replace(/\/api(\/external)?$/, '');
            const r = await axios.get(base + '/api/external/stock-status/categories/', { headers: { 'X-Customer-Api-Key': (process.env.NBE_API_KEY || '').trim(), 'User-Agent': UA['User-Agent'], Accept: 'application/json' }, timeout: 20000 });
            const n = ((r.data && (r.data.categories || r.data.results)) || (Array.isArray(r.data) ? r.data : [])).length; return { detail: n + ' stock categories' };
        }),
        timed('Dropbox', 'Services', async () => { const t = await require('./dropbox').getAccessToken(); return t ? { detail: 'Signed in' } : { ok: false, detail: 'No token' }; }),
    ]);
    last = { at: new Date().toISOString(), ok: checks.every((c) => c.ok), warn: checks.some((c) => c.warn), checks };
    return last;
}

async function alertIfDown(result) {
    const he = require('./health_events');
    const bad = result.checks.filter((c) => !c.ok);
    const key = bad.map((c) => c.name).sort().join('|');
    const st = (await he.readMf('grl_health_state').catch(() => null)) || {};
    const changed = key !== (st.failing || '');
    const due = bad.length && Date.now() - (st.mailedAt || 0) > 6 * 3600e3;
    st.failing = key; st.checkedAt = Date.now();
    let mailed = false;
    if (changed || due) {
        const rows = bad.map((c) => `<li><b>${c.name}</b> (${c.group}): ${c.detail}</li>`).join('');
        mailed = bad.length
            ? await he.mail(`[GRLHOOD] ${bad.length} site check${bad.length > 1 ? 's' : ''} failing: ${bad.map((c) => c.name).join(', ')}`,
                `<p>The site check found a problem:</p><ul>${rows}</ul><p>Open Site health in the dashboard or AKAAL HQ for details.</p>`)
            : await he.mail('[GRLHOOD] Site checks are all passing again', '<p>Everything that was failing works again.</p>');
        if (mailed) st.mailedAt = Date.now();
    }
    await he.writeMf('grl_health_state', st).catch(() => {});
    return mailed;
}

module.exports = { runChecks, alertIfDown, lastResult: () => last };
