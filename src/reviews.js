// The review page's server (grl-review.mjs), run on the settings this server already has.
// Still needed on Vercel before it opens: GRL_CODE_SECRET (long random text, never change it) and GRL_REVIEWS_ON=yes.
const express = require('express');
const { shopAccess } = require('./shopify');

function mountReviews(app) {
    // the page sends its words as text/plain, so the browser asks no extra question first
    app.all('/api/public/grl-review/:door', express.text({ type: 'text/plain', limit: '200kb' }), async (req, res) => {
        try {
            const { handle } = await import('./grl-review.mjs');
            const shop = await shopAccess();
            const body = req.method === 'POST' ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {})) : undefined;
            const headers = {};
            for (const k of ['origin', 'authorization', 'x-forwarded-for', 'x-vercel-oidc-token']) if (req.headers[k]) headers[k] = String(req.headers[k]);
            const r = await handle(new Request('https://' + (req.headers.host || 'server') + req.originalUrl, { method: req.method, headers, body }), { ...process.env, SHOPIFY_STORE: shop.domain, SHOPIFY_ADMIN_TOKEN: shop.token });
            res.removeHeader('Access-Control-Allow-Origin');
            r.headers.forEach((v, k) => res.setHeader(k, v));
            res.status(r.status).send(await r.text());
        } catch (e) {
            console.error('grl-review', e.message);
            res.status(502).json({ error: 'later' });
        }
    });
}
module.exports = { mountReviews };
