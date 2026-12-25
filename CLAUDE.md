# CLAUDE.md - GRLHOOD Dashboard

## How to work (always on; the owner asked for this, Dec 25, 2026)
Karpathy's four rules, full text in `.claude/skills/karpathy-guidelines/SKILL.md`:
1. **Think before you code**: say what you assume; if there is a simpler way, say so.
2. **Keep it simple**: the least code that does what was asked, no extras.
3. **Touch only what is required**: every changed line traces back to the request; mention other problems, do not fix them unasked.
4. **Test until the goal is met**: decide how you will check it, then check it before saying done.

The owner wants speed: on small tasks just do it, and ask only when the answer changes what you build.

## What is this?
Full-stack Shopify fulfillment automation platform. Orders flow from Shopify → processed with RTO risk scoring → CSV generated → uploaded to NBE portal + Dropbox → shipped via Shiprocket → labels generated.

Live: grlhood-dashboard.vercel.app

## Architecture
- **Frontend**: React 19 + Vite + Tailwind CSS 4 → deployed on **Vercel** (static CDN)
- **Backend**: Node.js + Express 5 → deployed on **Railway** (static IP for API whitelisting)
- **Key integrations**: Shopify (orders), Shiprocket (shipping, NDR, COD remittance), Shiprocket Sense (RTO prediction), NBE/NextBigE (supplier portal), Dropbox (backup), Gmail (notifications)

## Project Structure
```
src/                    # Backend
  server.js             # Express API (30+ endpoints)
  shopify.js            # Shopify GraphQL Admin API
  processor.js          # Raw Shopify order → fulfillment row transformation
  shipping.js           # Shiprocket: order map, AWB + pickup, labels, tracking, cancel, wallet, couriers, NDR actions, remittance
  ndr.js                # NDR board (Shiprocket orders + tracking + Shopify contacts), notes/proofs/actions state in Dropbox
  shiprocket_sense.js   # Shiprocket Sense RTO prediction (cache + API)
  dropbox.js            # Dropbox OAuth2 upload (CSVs + labels)
  csv_generator.js      # Supplier CSV + Financial CSV generation
  uploader.js           # Legacy Puppeteer portal upload
  calculations.js       # P&L, cash position, daily breakdown
  analytics.js          # Dashboard analytics
  verification.js       # Order verification state
  alerts.js             # Business alerts

frontend/src/
  App.jsx               # Main shell (fetch orders, RTO enrichment, tabs)
  components/
    FulfillOrdersWizard.jsx  # 8-step wizard: Repeats → RTO Sort → Devices → CSV → Download → Ship → Labels → Done
    ShipOrdersModal.jsx      # Quick-ship pipeline: Review → Risk → Verify → Assign → Labels → Backup → Done
```

## Key Flows

### Order Fulfillment (FulfillOrdersWizard)
1. **Repeats** - Detect repeat customers (same phone, different names)
2. **RTO Sort** - AI risk scoring via Shiprocket Sense (High/Medium/Low)
3. **Devices** - Flag missing device/model info
4. **CSV** - Interactive CSV preview & editing
5. **Download** - Generate supplier + financial CSVs, upload to Dropbox + NBE portal
6. **Ship** - Check orders are in Shiprocket (no approve step) → Assign AWB → Book pickup
7. **Labels** - Generate shipping label PDFs
8. **Done** - Summary

### Order IDs in the Wizard
- Orders initially come from Shopify (`#4060` → processor strips `#` → `orderId = "4060"`).
- In the wizard, users edit/delete rows in the **CSV step** (step 3). This produces `workingOrders`.
- The **Download step** (step 4) exports `workingOrders` as the approved CSV.
- The **Ship step** (step 5) uses `uniqueIds` derived from `workingOrders` — i.e., the order IDs come from the **approved CSV**, not directly from Shopify.
- `uniqueIds = [...new Set(workingOrders.map(o => o.orderId))]` — only orders that survived CSV review.
- Shiprocket gets them from its Shopify channel as `channel_order_id` = the Shopify order name without `#` (e.g. `GRL16294`).
- `findOrder()` in `shipping.js` matches from the cached order map (newest 3,000, 2 min), then Shiprocket's order search.

### RTO Cache
- Shiprocket Sense results are cached in-memory + `/tmp/rto_cache.json` (Vercel warm instance).
- Frontend persists cache in `localStorage('rto_cache')` and sends it back via POST `/api/orders` body to warm the server on cold starts.
- `data/rto_cache.json` is a repo-level backup but writes fail on Vercel (read-only filesystem).

## External APIs

### Shiprocket (Shipping) — replaced iThink Logistics (Dec 2026), which replaced RapidShyp
- Base `https://apiv2.shiprocket.in/v1/external`, docs https://apidocs.shiprocket.in/. Auth: `POST /auth/login` with `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` (API user) → Bearer token (~10 days), cached, re-login on 401.
- Orders arrive through the Shopify channel (no create, no approve). Ship = `POST /courier/assign/awb {shipment_id[, courier_id]}` then `POST /courier/generate/pickup {shipment_id:[]}`. Courier = Shiprocket's pick (courier priority rules) unless the courier picker names one (`logistics`), or `SHIPROCKET_COURIER_ID`.
- Labels `POST /courier/generate/label {shipment_id:[]}` (one PDF per 100) → Dropbox. Cancel `POST /orders/cancel {ids}` (by AWB, else by order name). Tracking `POST /courier/track/awbs {awbs}` mapped to the old iThink shape (`current_status`, `scan_details`, `last_scan_details`, `ofd_count`). Wallet `GET /account/details/wallet-balance`. Couriers/pincodes `GET /courier/serviceability/`. Warehouses `GET /settings/company/pickup`.
- NDR actions `POST /ndr/{awb}/action {action: re-attempt|return, comments, deferred_date, phone, address1}`. COD remittance `GET /account/details/remittance?from=2026-Nov-01&to=...` (dates must be `Y-M-d` with a month name).
- The order list masks customer phones, so the NDR board takes phone/email/address from Shopify (`getOrdersByDateRange`). Dates are normalised to `YYYY-MM-DD HH:MM:SS` (IST) for `boardDates.js`.
- Routes keep their old `/api/rapidshyp/*` paths (frontend unchanged) and also answer on `/api/shipping/*`. Order rows: `rsOrderId` = shipment id, `srOrderId` = Shiprocket order id, `rsStatus`, `courier`, `awb`.
- Shopify orders arrive with 0x0x0 package dimensions; set a default package size in Shiprocket so couriers price correctly. `src/ithink.js` is kept (unused) for shipments iThink still carries.
- axios < 1.16.1 cannot tunnel through the cloud-session proxy (405); production has no proxy. Local tests preload an https-proxy-agent.

### Shiprocket Sense (RTO Prediction)
- Endpoint: `POST https://sense.shiprocket.in/v3/rto/predict`
- Auth: Basic (API_KEY:API_SECRET)
- Returns risk level, probability, reasons, risk tags

### NBE / NextBigE (Supplier Portal)
- Base: `https://5060265239-api.nextbige.com`
- Auth: `X-Customer-Api-Key` header
- Upload flow: `POST /api/external/customer-uploads/` → `POST /api/external/customer-orders/create-order/`
- Docs: `nbe-api-docs.md` in repo root

### Dropbox (Backup)
- OAuth2 with refresh token → short-lived access token
- Folder structure: `/ORDERS/{Month}/{Date} Order/` containing supplier CSV, financial CSV, labels PDF
- Mode: overwrite (no auto-rename)

## Environment Variables
```
# Shopify
SHOPIFY_STORE_DOMAIN, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET

# Shiprocket
SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD, SHIPROCKET_COURIER_ID / SHIPROCKET_PICKUP_PINCODE (optional)

# Shiprocket Sense
SHIPROCKET_SENSE_API_KEY, SHIPROCKET_SENSE_API_SECRET

# NBE Portal
NBE_API_BASE, NBE_API_KEY

# Dropbox
DROPBOX_REFRESH_TOKEN, DROPBOX_APP_KEY, DROPBOX_APP_SECRET

# Gmail
GMAIL_USER, GMAIL_APP_PASSWORD

# Config
PORT (default 3001), GST_RATE (default 18), DETAILS_LOOKBACK_DAYS (default 3)
```

## Dev Commands
```bash
npm install && npm install --prefix frontend
npm run dev          # Backend on :3001, Frontend on :5173
npm run build        # Build frontend
npm start            # Production
```

## Deployment
- **Railway** (backend): auto-deploys from GitHub, static outgoing IP (was for the RapidShyp whitelist)
- **Vercel** (frontend): auto-deploys from GitHub, set `VITE_API_URL` to Railway URL
