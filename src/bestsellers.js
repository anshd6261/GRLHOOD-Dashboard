// Weekly bestseller lists for the storefront.
// Writes shop metafield custom.grl_best (json): { w: ISO week, at: timestamp,
//   all: product ids in Shopify's all-time best-selling order,
//   d7 / d14: product ids ranked by units sold in the last 7 / 14 days }.
// The theme (snippets/grl-best-mix.liquid) builds Bestsellers and Most relevant from it,
// so the order only changes when this runs (Mondays, vercel.json cron).
const axios = require('axios');
const { graphqlRequest } = require('./shopify');

const STORE = process.env.STOREFRONT_URL || 'https://www.grlhood.in';

function isoWeek(d) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return t.getUTCFullYear() + '-W' + String(Math.ceil(((t - y) / 864e5 + 1) / 7)).padStart(2, '0');
}

async function allTimeOrder() {
    const r = await axios.get(STORE + '/collections/all?sort_by=best-selling&view=grl-order', {
        headers: { 'User-Agent': 'Mozilla/5.0 (GRLHOOD dashboard)' }, timeout: 30000, responseType: 'text'
    });
    const m = String(r.data).match(/\[[\d,\s]*\]/);
    if (!m) throw new Error('best-selling order not found');
    return JSON.parse(m[0]);
}

async function unitsSince(days) {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const units = {};
    let cursor = null;
    for (let page = 0; page < 40; page++) {
        const d = await graphqlRequest(`query($q:String!,$c:String){
            orders(first:100, after:$c, query:$q, sortKey:CREATED_AT, reverse:true){
              pageInfo{ hasNextPage endCursor }
              nodes{ cancelledAt lineItems(first:30){ nodes{ quantity product{ legacyResourceId } } } }
            } }`, { q: `created_at:>=${since}`, c: cursor });
        const o = d.data ? d.data.orders : d.orders;
        for (const n of o.nodes) {
            if (n.cancelledAt) continue;
            for (const li of n.lineItems.nodes) {
                const id = li.product && Number(li.product.legacyResourceId);
                if (id) units[id] = (units[id] || 0) + (li.quantity || 1);
            }
        }
        if (!o.pageInfo.hasNextPage) break;
        cursor = o.pageInfo.endCursor;
    }
    return units;
}

function rank(units, allOrder) {
    const pos = {};
    allOrder.forEach((id, i) => { pos[id] = i; });
    return Object.keys(units).map(Number)
        .filter(id => id in pos) // only products that are on the storefront
        .sort((a, b) => (units[b] - units[a]) || (pos[a] - pos[b]));
}

async function refreshBestsellers({ dryRun = false } = {}) {
    const all = await allTimeOrder();
    const u14 = await unitsSince(14);
    const u7 = await unitsSince(7);
    const value = { w: isoWeek(new Date()), at: new Date().toISOString(), all, d7: rank(u7, all), d14: rank(u14, all) };
    if (!dryRun) {
        const shop = await graphqlRequest(`{ shop { id } }`);
        const ownerId = (shop.data ? shop.data.shop : shop.shop).id;
        const r = await graphqlRequest(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
            { m: [{ ownerId, namespace: 'custom', key: 'grl_best', type: 'json', value: JSON.stringify(value) }] });
        const errs = ((r.data || r).metafieldsSet || {}).userErrors || [];
        if (errs.length) throw new Error(JSON.stringify(errs));
    }
    return { week: value.w, all: all.length, d7: value.d7.length, d14: value.d14.length, top7: value.d7.slice(0, 5) };
}

module.exports = { refreshBestsellers };
