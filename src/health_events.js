// Health events: what went wrong for real shoppers and what the Designer server refused.
// Kept in the shop metafield custom.grl_health_events (newest 200), so it survives
// cold starts and can be read by the dashboard and by AKAAL HQ (GET /api/health/events).
// Alert emails are rate-limited through custom.grl_health_state.
const { graphqlRequest } = require('./shopify');

const NS = 'custom', KEY = 'grl_health_events', STATE = 'grl_health_state', KEEP = 200;
let shopId = null, pending = [];

const data = (r) => (r && (r.shop ? r : r.data)) || {};
async function shop() {
    if (!shopId) shopId = data(await graphqlRequest('{ shop { id } }')).shop.id;
    return shopId;
}
async function readMf(key) {
    const r = data(await graphqlRequest(`{ shop { metafield(namespace:"${NS}", key:"${key}"){ value } } }`));
    const mf = r.shop && r.shop.metafield;
    try { return mf ? JSON.parse(mf.value) : null; } catch { return null; }
}
async function writeMf(key, value) {
    const id = await shop();
    await graphqlRequest(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
        { m: [{ ownerId: id, namespace: NS, key, type: 'json', value: JSON.stringify(value) }] });
}

/* Callers await flush() before answering: Vercel freezes the function once the reply is sent. */
function record(ev) {
    const e = { at: new Date().toISOString(), ...ev };
    console.warn('[health]', JSON.stringify(e));
    pending.push(e);
    return e;
}
async function flush() {
    if (!pending.length) return;
    const add = pending; pending = [];
    try {
        const old = (await readMf(KEY)) || [];
        await writeMf(KEY, old.concat(add).slice(-KEEP));
    } catch (e) { console.error('[health] save', e.message); }
}
async function list() { return (await readMf(KEY)) || []; }

/* Email at most once per hour for each kind of problem. */
async function shouldMail(kind, everyMs = 3600e3) {
    const st = (await readMf(STATE).catch(() => null)) || {};
    st.mail = st.mail || {};
    if (Date.now() - (st.mail[kind] || 0) < everyMs) return false;
    st.mail[kind] = Date.now();
    await writeMf(STATE, st).catch(() => {});
    return true;
}
async function mail(subject, html) {
    if (!process.env.GMAIL_APP_PASSWORD) return false;
    const t = require('nodemailer').createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
    await t.sendMail({ from: process.env.GMAIL_USER, to: process.env.ALERT_EMAIL || process.env.GMAIL_USER, subject, html });
    return true;
}

module.exports = { record, flush, list, shouldMail, mail, readMf, writeMf };
