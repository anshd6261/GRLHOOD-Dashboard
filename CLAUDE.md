# CLAUDE.md - GRLHOOD Dashboard

## What is this?
Full-stack Shopify fulfillment automation platform. Orders flow from Shopify → processed with RTO risk scoring → CSV generated → uploaded to NBE portal + Dropbox → shipped via Shiprocket → labels generated.

Live: grlhood-dashboard.vercel.app

## Architecture
- **Frontend**: React 19 + Vite + Tailwind CSS 4 → deployed on **Vercel** (static CDN)
- **Backend**: Node.js + Express 5 → deployed on **Railway** (static IP for API whitelisting)
- **Key integrations**: Shopify (orders), Shiprocket (shipping), Shiprocket Sense (RTO prediction), NBE/NextBigE (supplier portal), Dropbox (backup), Gmail (notifications)

## Project Structure
```
src/                    # Backend
  server.js             # Express API (30+ endpoints)
  shopify.js            # Shopify GraphQL Admin API
  processor.js          # Raw Shopify order → fulfillment row transformation
  shipping.js           # Shiprocket shipping: orders map, assign AWB, pickup, labels, track, cancel, wallet (shiprocket.js is the older helper used by analytics/sync)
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
6. **Ship** - Check orders are in Shiprocket (no approve step) → Assign AWB → Schedule pickup
7. **Labels** - Generate shipping label PDFs
8. **Done** - Summary

### Order IDs in the Wizard
- Orders initially come from Shopify (`#4060` → processor strips `#` → `orderId = "4060"`).
- In the wizard, users edit/delete rows in the **CSV step** (step 3). This produces `workingOrders`.
- The **Download step** (step 4) exports `workingOrders` as the approved CSV.
- The **Ship step** (step 5) uses `uniqueIds` derived from `workingOrders` — i.e., the order IDs come from the **approved CSV**, not directly from Shopify.
- `uniqueIds = [...new Set(workingOrders.map(o => o.orderId))]` — only orders that survived CSV review.
- Shiprocket gets them from its Shopify channel as `channel_order_id` = the Shopify order name without `#` (e.g. `GRL16294`).
- `resolveOrder()` in `shipping.js` matches from the cached order map (newest 2,000, 2 min), then Shiprocket's order search.

### RTO Cache
- Shiprocket Sense results are cached in-memory + `/tmp/rto_cache.json` (Vercel warm instance).
- Frontend persists cache in `localStorage('rto_cache')` and sends it back via POST `/api/orders` body to warm the server on cold starts.
- `data/rto_cache.json` is a repo-level backup but writes fail on Vercel (read-only filesystem).

## External APIs

### Shiprocket (Shipping)
- Base: `https://apiv2.shiprocket.in/v1/external`; docs https://apidocs.shiprocket.in/
- Auth: `POST /auth/login` with `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` (API user) → Bearer token (~10 days), cached in memory, re-login on 401.
- Shopify channel (id 9321795) imports orders automatically; there is no approve step. Flow: `POST /courier/assign/awb {shipment_id}` (courier = Shiprocket's pick, or `SHIPROCKET_COURIER_ID`) → `POST /courier/generate/pickup {shipment_id:[]}` → `POST /courier/generate/label {shipment_id:[]}` (one PDF) → Dropbox.
- Also: `GET /orders` (map), `POST /orders/cancel {ids}`, `GET /courier/track/awb/{awb}`, `GET /account/details/wallet-balance`.
- Dashboard routes are `/api/shipping/*` (the old `/api/rapidshyp/*` paths still answer). Row fields: `rsOrderId` = Shiprocket shipment id, `srOrderId` = Shiprocket order id, `rsStatus`, `awb`, `courier`.
- Shipments from Shopify arrive with 0x0x0 dimensions; set a default package size in Shiprocket settings so couriers price correctly.
- axios < 1.16.1 cannot tunnel through the cloud-session proxy (405); production has no proxy. Local tests use an https-proxy-agent preload.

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
SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD, SHIPROCKET_COURIER_ID (optional)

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

## GRLHOOD Pipeline (replaces the Photoshop UXP plugin)
A website that manages GRLHOOD products without Photoshop being open. Photoshop is only used once per mockup, to run the extract script.

- **Site**: static vanilla JS in `frontend/public/pipeline/` (served at `/pipeline/` by Express and by the Vite build). Tabs: Home, Create, Products, Mockups, Models, Settings.
  - **Look ("Soft Studio")**: floating glass panels on a warm-dark ground, 22px clear of all four window edges; sidebar and content are separate rounded panels. Radii 34 (panels) / 26 (cards) / 20 (inputs) / pill (buttons, chips, segmented, steps). SF Pro Display first, Inter as the web fallback. One accent, pink `#f3c6d5`, on primary buttons, selected chips, the active step and the active nav icon. Body 17px, page titles 36-48px. Content is capped at 1140px and laid out as a bento of right-sized cards — never a full-width bar with a little content in the corner. A dot inside a pill sits the same distance from the left, top and bottom.
  - `js/engine.js` canvas compositor (layers, blend modes, masks, clipping, effects, smart-object placement)
  - `js/store.js` settings, IndexedDB library, cloud sync, rendering, publish steps
  - `js/app*.js` the UI, one file per group of tabs
  - `extract/grlhood-extract.jsx` Photoshop script: writes a `GRL_EXTRACT` folder (manifest.json + layer/mask/smart-object/comp PNGs) next to the PSD
  - `demo/` a small sample mockup package
- **Live**: Vercel preview of the branch at https://grlhood-dashboard-2uu1xblqi-anshd6261s-projects.vercel.app/pipeline/ (page and `/api/pipeline/*` on one origin; set `PIPELINE_KEY` in the Vercel project to unlock Dropbox). Locally: `npm run dev` then `http://localhost:3001/pipeline/`.
- **Backend**: `src/pipeline_api.js`, mounted from `src/server.js` at `/api/pipeline/*`. Header `x-pipeline-key` = `PIPELINE_KEY`, else `FACTORY_CLOUD_TOKEN`, else the default `grlhood`. Dropbox is refused while the server is on the default.
- **Publish flow** (same result as the plugin): duplicate product `template-case` as a draft, upload WebP views, next SKU, variant hero images, tags/SEO/metafields, print files, Dropbox, NBE vendor image.
- **Exports**: views publish as WebP at 1200px wide, 150-195 KB, at the best quality that fits (`encodeForStore`); the resampler is Lanczos-3 plus a 0.15 unsharp pass, calibrated against Photoshop's own renders.
- **Mockups tab**: Views is split into "Gallery views" (every product gets these) and "Phone models" (the ten per-phone mockups, each with its storefront key).
- **Designs tab**: a product built in the Creator can be saved without publishing — the editable state as JSON plus one PNG per artwork layer, in IndexedDB (`drafts` store, artwork under `images` keys `D:<id>/<layerId>`). Open puts it back in the Creator; Cmd+S saves. Several picked designs publish in one run, one after another, each through the same nine steps; a design that stops does not stop the queue.
- **Storefront vocabulary**: Settings writes shop metafields `custom.grl_collection_groups`, `custom.grl_design_styles`, `custom.grl_case_colors`, plus `custom.grl_collection_links` (group → the collection handle that holds its page) and `custom.grl_color_swatches` (colour → three hex stops). Saving Collections calls `POST /api/pipeline/collection`, which creates the collection (template `aesthetic`, SEO, every sales channel), fills it from the products carrying that group, and records its handle. The live theme reads those metafields in `sections/main-collection.liquid` (Advance Filters: colour chips, collection cards, design chips), `sections/grlhood-header-v2.liquid` (side-menu card stack, mega-menu row, search hints) and `sections/immersive-collection-scroll.liquid` (home scroller). The two image-led scrollers skip a collection with no image and no products; the filter chip still shows it.
- **Storage**: mockups live in the browser (IndexedDB) and optionally in Shopify Files; registry in shop metafield `grl_pipeline.registry`, defaults in `grl_pipeline.config`. Raw bytes stored in Shopify Files must start with the marker `GRLBIN1\n`, otherwise Shopify re-encodes them as images.
- **Print files** are flattened onto the case colour (white when none is picked), so they never have transparent pixels; the GRL mark layer is part of them.
- **Print file link**: product metafield `custom.grl_design` (json) points at the saved print files, so model images can be re-rendered later from the Products tab.
- **Model images**: media alt carries `[grl-model:16-17]`, `[grl-model:17p-18p]`, `[grl-model:duo-1]`, `[grl-model:duo-2]`. The theme only knows these three image groups.
- **Models tab and the theme**: shop metafield `custom.grl_models` (json; `str` holds comma lists). The live theme reads it in `sections/grl-quick-add.liquid` (`data-p-remove|new|low|untag` on `#gqa-root`, adds appended to `data-add-*`), `snippets/grl-model-bar.liquid`, `assets/grl-quick-add.js` and `snippets/grlhood-model-selector.liquid` (`gPM`). Names match by a brand-free lowercase key.
- **Mockup package**: the extract script's `GRL_EXTRACT` folder, plus the add-on script's `GRL_ADDON` folder (`extract/grlhood-extract-addon.jsx`: Displace filter settings, reference renders of each model mockup, linked smart-object contents) and the displacement maps as PNGs named after the phone. All three can be dropped together on the Mockups tab.
- **Engine rules taken from Photoshop**: angled views use the smart object's mesh warp; the Displace filter stretches its map over the whole canvas (R = horizontal, G = vertical) and displaced layers are always rebuilt from the smart-object contents; the LIGHTING group (Light, Hue/Saturation, Grain) is on only in the model mockups.
- **Which phones use which mockup**: iPhone 13 Pro, 14 Pro, 15 Pro and 16 Pro use the main mockup (the gallery views every product already has), so they have no model view. Model views exist for 16/17, 17 Pro/18 Pro, Duo (2 views), 16/17e, 11/12, 11/12 Pro, 14/15 Plus, 13/14/15 and Air; only the first three publish by default because the theme does not know the others yet.
- **One-time job** on the Products tab ("redo the 17 Pro / 18 Pro and Duo images"): re-renders those images and swaps them in place with `fileUpdate` (same media id, position, alt, file name). Print files come from Dropbox by SKU or from dropped files. Remove the block marked `one-time job` in `js/app-store.js` once it has run.
- **Print reaches the case edge** in model views: a clipped/masked slot layer is grown outward by 24 template px (`bleed`, `bleedCanvas` in `js/engine.js`) before Displace, so the 17 Pro / 18 Pro top rim and corners carry the design at full strength. The model-view nudge (`MODEL_PRINT_NUDGE` 40) fills its uncovered strip with the print's first columns mirrored, not one repeated column.
- **MagSafe ring**: the first on-view MagSafe Armoured gallery image (`isFirstMagSafe`) gets a subtle moulded ring + alignment bar (`embossMagSafe`, sized from the slot box: ring 77% of the case width). Only pipeline renders; existing store images are not touched.
- **Previews** render at the screen's pixel ratio (`G.pvScale(T, cssWidth)`, up to 2×); exports stay 1200px WebP.
- **Displacement maps**: a mockup saved without one falls back to the pipeline's own `dmaps/<model>.png` (13-14-15 ships there).
- **Designer tab** (`js/designer-core.js` + `js/app-designer.js`): the storefront GRL® Case Designer in dark, drawn by the pipeline engine instead of the shop's server (`GRLCC.light` / `GRLCC.frame`). Extra tabs: GRL mark (on/off, colour, blend, size, place, opacity, "Make default") and Details (name, Claude naming via `/name`, colours/styles/collections, status). Several cases open at once (strip at the top of the editor), the mockup view is picked there too. "Save to Designs" / Cmd+S turns the case into a normal saved design (`UI.creator.importFlat`: the print without the mark as one layer + the GRL mark layer), so Create can still open it; "Publish all" saves every case and hands them to the same publish queue. The sticker/font library comes from the live theme (`GET /api/pipeline/designer/lib` finds `grl-creator-lib.json`). `designer-core.js` is generated from the theme's `grl-creator.js` source; keep the `GRLCC` hooks (`light`, `frame`, `drawMark`, `tabs`, `panels`, `built`, `bagLabel`, `readPaste`) if it is regenerated. Paste (⌘V) in the Designer goes through `GRLCC.readPaste` (= `UI.readPaste`): image files, images copied from web pages and image links all become photo layers; text pasted into a field stays text. Saves run one at a time (`importFlat` borrows the Create editor state), so Cmd+S during "Publish all" cannot mix two designs.
- **Create tab layout** (`designStep` in `js/app-create.js`): the case preview is the editing surface — drag, corner-resize, stem-rotate and scroll-zoom act on the print as it lies in the view (the slot's quad comes back in `E.render(...).stats.slotBoxes`); the preview is cropped to the slot plus 7% (`cropCache`). "Print area" switches back to the flat slot editor. Controls sit in one column with tabs (Move / Colour / Whole / Mark) sized to the window. Main/Second print areas are always linked (no switch). Past the Artwork step the header is one line; the case queue is one sideways-scrolling row with ×, +, Publish all and Save pinned at its end, so 100 cases take the same space. Saving a case whose artwork was all swapped out makes a new design instead of overwriting. The panels have no backdrop blur (it made every click repaint for 100+ ms).
- **Phone colour**: Glass and Slim Snap views show the black phone unless a colour is picked for the product (`viewState` in `js/store.js`).
- **Create tab speed**: while a layer moves, the preview is drawn small (`previewSlots(T, 0.45)`) with Displace and lighting kept, then sharp ~0.4 s after the hand stops; the Views step draws every view small first, then sharp. `displaceCanvas` keeps the softened map per mockup (`DMAPS`) and only samples the painted area. Timings land in `window.GRLPerf`.
- **17 Pro / 18 Pro images redone** (Dec 2026): every active product's `[grl-model:17p-18p]` image was re-rendered with the edge fix and swapped in place; log and old files are in the session scratchpad (`top17/swaps.json`, `top17/old/`).
- Not built: multi-colour builds in one go.
- **Model image groups on the storefront**: all ten groups (`16-17`, `17p-18p`, `duo`, `16-17e`, `air`, `14-15-plus`, `13-14-15`, `11-12-pro`, `11-12`) are known to the product gallery (`snippets/grl-media-gallery.liquid`), the collection cards (`snippets/grl-card.liquid` + `grl-cards-v2.liquid`, `modelKeyOf`) and the Tough Case button (`snippets/grlhood-model-selector.liquid`, `modelAddonKeyOf`). With no phone picked everything shows the iPhone 17 Pro images; only Tough (Double Armoured) swaps to model images and Clear (Silicone Clear Case).

- **Offer card** (product.json block `custom_liquid_JzqGXR`, right above Add to bag): dark card "GRL® Winter Sale / BUY 3 – PAY ONLY FOR 2 / and a GripPad, on us", 3-step bar and captions that follow the bag count (fetch/XHR hook on `/cart/add|change|update|clear` → `grl:cart`). The real offer is the BXGY discount plus the cart drawer's free GripPad at 2+ cases; the card only explains it. Never touch those discounts.
- **Designer MagSafe pill** shows the Tough price struck through next to the MagSafe price (`price()` in `sections/grl-custom-drop.liquid`).
- **Delivery estimate** (`snippets/grl-delivery-check.liquid`): no extra buffer days; zones Delhi 2–3, North 3–5, Central/West 4–6, South/East 5–7, J&K/North-East 7–11 days.
- **Duo price after a case-type tap**: `grl-duo.liquid` watches the product area (MutationObserver on `main`), so the theme's late re-render can't put the normal price back.
- **Case-type taps keep the phone** (`grlTypeChanged` / `grlFindIn` in `grlhood-model-selector.liquid`): names match brand-free (Clear lists "iPhone 17 Pro", Tough "Apple iPhone 17 Pro"); a phone that one case type doesn't make is restored from `grl_user_model` on the next type that does, so the case-type cards always show that phone's pictures.
- **AirPods**: Pair With block (`custom_liquid_pairWith`) is disabled and the 3 AirPods test products are drafts until the mockups are approved.
- Testing the live store: add `?grl_geo=IN` (else a US test browser gets geo prices and the INR scripts step aside). Cloudflare sometimes challenges headless browsers; wait, don't work around it.

## Custom GRL® Case (product `custom-grl-case`, section `sections/grl-custom-drop.liquid`)
- The live preview is drawn on the server, so no mockup layers reach the browser: `src/cc_render.js` with the baked views in `src/cc_assets/` (25 view keys × base/gain/uv + `fits.json`), routes `GET /api/custom/views`, `GET /api/custom/warm?k=…`, `POST /api/custom/render` in `src/custom_case.js`. The page sends the picture once (an id; a 409 means "send it again"), then only position/zoom. While a finger moves it asks for 450 px frames (`w:450`), then a full 900 px frame; variant cards use `card:1, w:180`.
- **GRL® Case Creator**: theme asset `assets/grl-creator.js` (minified; loaded only when the Creator is opened, never on page load). The section exposes `window.GRLCC` (views, slide, key, phoneColors, hasModel, setDesign, addToBag); the Creator exposes `window.GRLCreator.open()`. Tabs: Photos (max 8), Text, Stickers, Backgrounds, Case, Layers, Final touches; undo/redo, crop, pinch/drag/rotate with a bounding box; the GRL mark is always on top, bottom centre, and cannot be moved or removed. While a finger moves, the design is drawn locally under a per-view mask (`GET /api/custom/mask?k=…`, `src/cc_assets/<key>-mask.webp`); the real picture still comes from `POST /api/custom/render` (`tmp:1` frames are not cached). Library (fonts, stickers, backgrounds, letter sets) is listed in `assets/grl-creator-lib.json`; Stickers and Backgrounds tabs stay hidden while their lists are empty. Fonts are `assets/grl-crf-<id>.woff2`, each fetched only when its tile scrolls into view.
- **Naming**: the product is "GRL® Case Designer" (handle stays `custom-grl-case`), the tool's title is "GRL® Case Designer", the side-menu link is "Design GRL® Case" with the rotating star. Code and file names still say "creator".
- **Designer layout rules** (owner's): the case preview is the same size on every tab (fixed-height panel, nothing expands); sheet is 95% tall with 20px inner padding and 38px corners; one 16px step between blocks; actions for the selected item sit on a glass rail beside the case (phones) or as labelled buttons in the column (desktop); colours are rounded squares in sets with our own picker (no native colour input); the GRL mark is white, small, just left of centre near the bottom (`MARK`), never listed in Layers, cannot be moved; the sheet slides up and down, it does not fade.
- **Phones**: tab pills sit in their own row above the case (16px above and below); the case has 10px of air inside its box and is about 20% smaller than before; there is no Add to bag inside the Designer on phones (Done saves the design to the page; the page's own Add to bag sends it). The panel below is 270px (220/176 on short screens) and shows stacked controls: every layer property, all Final touches dials, the library as a grid. Layers, Stickers and Backgrounds each open the same tall sheet (80%, close cross) and the Designer behind it is blurred. Desktop keeps Add to bag in the column.
- While the Designer is open the page cannot be pinch-zoomed (`zoomLock`: viewport meta gets `maximum-scale=1`, restored on close) and `vvFit` follows the visual viewport only for the keyboard, so zooming never resizes the Designer.
- Every layer has Blend (canvas blend modes), Opacity and Grain (0–100, a fixed noise tile so preview and print match); text has Font and Fill (colour, with our picker); stickers, letters and backgrounds have Fill (any solid colour that keeps the shape, or Original), plus a Hue dial. Fill and Grain are drawn on the layer's own sheet first (`layerFx` / `layerSheet` / `drawContent` in `grl-creator.js`). **Edit tools** (Dec 2026, `groupsOf` / `groupCtls`): photos, stickers, backgrounds and letters get Basics, Adjust (Brightness, Contrast, Saturation, Exposure, Warmth, Tint, Highlights, Shadows, Fade, Sharpen, Blur, plus Vignette on photos and backgrounds), Filters (Original, Mono, Vintage, Film, Warm, Cool, Fade, High contrast, Duotone with our picker; not on letters), Effects (drop shadow: distance, blur, opacity, colour; outline width and colour, not on backgrounds) and Shape (flip sideways / upside down, corner radius on photos); text gets Basics (+ two-colour Gradient), Style (Size, Spacing, Line height, Curve, Align, Uppercase) and Effects (Outline, Shadow, Glow, Pill behind the text). Phones show one group at a time behind a chip row; desktop lists every group with a heading. "Reset" clears a layer's edits. Every edit is in the print file; only the default soft sticker shadow (`SHD0`) is preview-only (`render(…,{print:true})`). Edits never re-render the panel while a dial moves, so it does not jump. The Case tab starts with the phone: "Change" hands over to the page's own phone picker (`GRLCC.chooseModel`) and reopens the Designer on the new phone.
- A white loading screen covers the case while a phone's picture is on its way, in the Designer (`veil()`) and on the product slides (`.gcd-veil`); a slide never shows another phone's picture. Every loading screen (both veils and both "Creating your case" screens) shows short rotating words under a small spinner, one every 1.6 s with a fade (`words()` helper in both files).
- **Case types on the Custom Case**: Tough, Tough MagSafe (₹1399, view 301 with the ring), Snap, Silicone Clear Case (₹599, compare-at ₹799). The product page shows three cards, Tough, Clear Case, Snap; MagSafe is a glass pill row under the cards ("Add MagSafe ₹1,399", round check) shown only while Tough is picked (script appended to `sections/grl-custom-drop.liquid`). Shoppers see "Clear Case" (card, cart drawer); the variant title stays `Silicone Clear Case` because the phone selector matches it exactly. Print files are always PNG: Clear keeps real transparency, Tough and Snap are flat. Glass Case stays a variant but is hidden by `snippets/grlhood-model-selector.liquid` (`grl_hidden_variant = "Glass Case"`, same as every product). The variant title "MagSafe Armoured" travels to the cart, the print file and Dropbox.
- On phones the "Design Yours" / "Edit Design" pill sits above the product name (moved there by `mountFab`); nothing floats on the product image.
- Mockup fixes baked into `src/cc_assets`: the 17 Pro / 18 Pro view (902) top rim and top corners use the side rims' own lighting at the same distance from the edge, so a design is as strong along the top as down the sides (originals kept outside the repo); the MagSafe first view (301) carries a subtle raised MagSafe ring and alignment pill. The product's placeholder photos read "GRL® Case Designer" (centred block, equal margins in the card), are drawn by the same server renderer, and carry no logo: `snippets/grl-cc-logo.liquid` (rendered at the end of `layout/theme.liquid`) lays the moving 3D logo (`grl-logo-spin-xs.webp`, loaded only when on screen) on the logo spot of each view wherever a default photo shows (gallery, variant cards, product cards, side cart). The spot per view key is in the snippet; re-measure it if the placeholder art changes. The design canvas covers it once a design is placed.
- **Instant preview**: on open the Designer fetches the case in black and in white (`loadLight` → `GET /api/custom/light?k=&c=0|1&v=<lv>`, cached for a year by the CDN; `lv` is a hash of the view's base+gain sent in `/views`, so a re-baked mockup gets a new URL), then lights every change itself (design × light + case). The server's sharp picture replaces it when the hand stops. Final touches follow photo-editor rules (`adjust`): exposure/warmth on linear light, contrast as an S-curve pinned at black and white.
- **Library**: 418 stickers (WebP, max 1000px, ~52 KB; 160px thumbnails), 29 backgrounds, 2 letter sets, all in Shopify Files as `grlcr-st-*`, `grlcr-stt-*`, `grlcr-bg-*`, `grlcr-bgt-*`, `grlcr-lt-*`, listed in `assets/grl-creator-lib.json`. Stickers sit in 7 broad categories (Words, Flowers & Nature, Stars & Sparkle, Love & Faith, Animals & Friends, Symbols & Things, Posters; sets only decide the order inside a category), backgrounds in 3 (Dots & Stripes, Sequins, Textures); one sideways-scrolling pill row plus a colour row. Held items (brands, licensed characters, real people), stickers tagged `explicit`, weak cuts and one rude-gesture sticker (st0633) are left out. Thumbnails load 40 at a time as the panel scrolls; the full file loads only when a sticker or background is placed. Stickers and backgrounds are normal layers (backgrounds start covering the case and go to the bottom); a drag that starts inside the selected layer moves it even when other layers sit above it, a still tap picks the one on top.
- **Fonts**: only the owner's 20 (`assets/grl-crf-u-<id>.woff2`, listed in `grl-creator-lib.json`). Most are personal-use licences; six draw a stamp for digits and are hidden when the text has a number (`nd`).
- **PREVIEW mark**: every server preview (`render()` full and quick frames, and the black/white `light()` pictures) carries a faint "PREVIEW" in Liberation Sans Bold across the case, from `src/cc_assets/<key>-wm.png` (R = white fill at 38%, G = dark edge at 22%, clipped to the case mask; `WM_FILL` / `WM_EDGE` in `cc_render.js`). Variant cards (180px) skip it. Print files never pass through the renderer, so they stay clean. The `lv` hash includes the mark. Designs are capped at 15 per device (`DEVICE_LIMIT` in `custom_case.js`, signed `grl_dt` token; owner key exempt).
- The page keeps the finished picture per view (`pics`, plus soft 450px ones for the other case types) so switching back is instant.
- Pipeline: the Activity tab lists publish runs (cards, Continue after the page closes); bulk publish runs six designs side by side.
- The theme blocks `/cart/add` until a phone is picked (hidden inputs `#grlRealBrand` / `#grlRealModel`); the Creator checks `GRLCC.hasModel()` first and hands over to the theme's own prompt.
- **Clear Case on the Designer** (Dec 2026): variants `Silicone Clear Case` (599/799, photo 401) and hidden twin `Silicone Clear Case · Duo` (999/1199). Server views 4xx (`401` hero, `411`–`422` per phone; `421` = 13–16 Pro, `422` = mini, built from the clear-collection bases and lined up with the Tough view of the same phone): `out = base·(1 − t·gain/248) + (art − (1−t)·255)·gain/255`, so the phone shows through wherever the design is empty. A Clear design travels as JPEG on white plus a grey alpha PNG (`alpha` on `/render`, `printAlpha` on `/design`; the server joins them into the PNG print file) to stay under Vercel's 4.5 MB body limit. In the Creator a 4xx view with the default case colour is "Keep it clear": no background fill, a dark GRL mark, the phone drawn behind the design; picking a colour makes it an opaque print on clear. Clear photos carry `[grl-type:clear]` and alts containing "clear case for", so the gallery shows them only for Clear. Picking Clear clears a phone that is not on the Clear phone list (same as every Clear product).
- **Snap on the Designer** (Dec 2026): server views 511–519 (`511` 11/12, `512` 11 Pro/12 Pro, `513` 13–16 Pro, `514` 13/14/15, `515` 14/15 Plus, `516` mini, `517` 16/17, `518` Air, `519` Duo), built from the Slim Snap model mockups with the same light as the product images (+60% shadows/highlights, gloss sheen, strict camera cut, σ14 bend map + edge wrap, grain); the design sits where the matching Tough view puts it. A view may carry `<key>-ll.webp`: the highlights + gloss copy in Linear Light at 10% (grey-centred), applied by `cc_render.js` after `base + design × gain` (also in the light pictures and the `lv` hash). A view may also carry `"ex": [m, g]` in `fits.json`: an exposure curve 255·m·(v/255)^g applied over the print area (the G channel of the lossless `-ll.webp`), so Snap (0.89, 0.93) sits at Tough brightness; the Snap cases are widened to the Tough body width (camera island kept at its real size). Placeholder photos `Custom_GRL_Case__5xx__SNAP_MODEL_*.webp` carry `[grl-model:KEY] [grl-type:snap]`, so the gallery shows them for Snap + that phone; 17/18 Pro, 16e/17e and no phone keep `201`. Their logo spots are in `grl-cc-logo`.
- **Designer product card**: shows the Tough picture and the Clear picture for the picked phone in turn, 2 s each as an instant cut (`CCART` / `CCCLR` + `ccArt` in `snippets/grl-cards-v2.liquid`; off with reduced motion). Stop-motion stickers on the card only (`ccStk`, 2.5 fps): 4 big baddie stickers of different kinds (text, picture, symbol, badge) are dragged onto the case one after another, stay, then pop off and a new set comes; paused off screen. Clear card pictures are `Custom_GRL_Case__4xx__CARD_CLEAR.webp` in Shopify Files, "GRL® Case Designer" in black at the same place as on the Tough cards; the 3D logo follows each picture (`data-gccl-op` / `data-gccl-z` in `grl-cc-logo`).
- The cart drawer lowercases product names sitewide; the Custom Case line carries `gc-li-nm--x` to keep "Custom GRL® Case".
- Functions run in Vercel region `bom1` (Mumbai), next to the shoppers (`vercel.json` `regions`).
- The theme no longer holds `grl-cc-*` assets; a backup is in `src/cc_assets/`.
- Product cards have a tap backup in `grl-cards-v2.liquid`: a short still tap opens the product if the browser dropped the click.

## GRLHOOD Storefront (grlhood.in Shopify theme) — standing rules from the owner
These apply to every storefront/theme task. They were given as "remember this from now on".

### How to work
- **Edit the live theme directly** (the published "[Hyperspeed] SHOPFLO <> GRLHOOD" theme). Do not stage work on a copy unless asked.
- Fast, simple, no errors: after every change, load the live page (mobile and desktop) and confirm it before reporting.
- Before reporting, re-read the owner's last messages and check every item was done. Missed items are the main complaint.
- Never touch the GripPad offer or any discount setup.

### Visual rules
- **Visual aesthetics, spacing and hierarchy matter.** Spacing around an element must be deliberate and equal on matching sides.
- **Line things up with the header.** Mobile toolbars (phone selector, case-type pills) start at the left edge of the header logo pill and end at the right edge of the cart icon. On desktop, column content starts at the nav's left edge and the product grid ends at the cart icon's right edge.
- **Circles and dots sit at the same distance from the left, top and bottom** of whatever holds them (active dot in a pill, badge in a bar).
- A control nested in a rounded corner keeps a deliberate, generous gap from the header edges and its curve — the desktop flashlight button sits ~32px from the header's bottom and the right edge (its right edge aligns with the grid / cart-icon right edge), not hugging the curve.
- No shadows and no double strokes on the model selector or pills: one flat glass surface, simple.
- No colour accents on utility controls: grey glass with white or dark icons.
- Glass-morph style, the model-selector menu font everywhere in new UI, product card names in ALL CAPS, tag reads "NEW" and sits left of the product name.

### Speed rules (storefront)
- **Shopflo is the checkout, but its script is not in the page load.** `layout/theme.liquid` holds a small loader (`window.GRLFlo`): the bundle is injected when someone heads to checkout (a tap on the product form, a cart link, the cart drawer, the Checkout / Buy now button; on `/cart`, the first tap or key). `GC.checkout()` in `sections/custom-grl-cart-drawer.liquid` waits for it (8 s, then falls back to `/checkout`). Never put `shopflo.bundle.js` back in `<head>`.
- **Home hero** (`sections/grlhood-hero-v2.liquid`): phones are not handed the desktop picture (`<picture>` with a 990px media source), the video's first frame is preloaded at full size as its poster, and the video file starts only after that frame is on screen. Only the video that is visible plays.
- **Product page**: `snippets/grl-lcp-media.liquid` picks the photo that shows first (17 Pro / 18 Pro model image for the selected colour when the case is Double Armoured, else the first photo). The gallery loads that one eagerly and every other slide lazily; the layout preloads it in `<head>`. Keep its rule in step with `rebuildVisible()` in `grl-media-gallery`.
- **No per-frame loops and no layout reads inside card loops.** The variant-picker hide script in `templates/product.json` runs on DOM changes (MutationObserver), not on every animation frame. `grl-cards-v2` caches the window width and resets only card strips that were really swiped (`track.__sc`).
- All Products: with one page of products the post-load re-render is skipped; more pages load on the first touch/scroll, not on a timer.
- What still costs the most on a phone test, and is not theme code: Google's two tags (GA4 + Google tag, from the Google & YouTube app), Shopify's web pixel manager, and the weight of the HTML itself (about 590 KB of inline CSS/JS per page).

### SEO (Dec 2026)
- Collection pages: a collection whose SEO title contains "GRLHOOD" shows that title whole (`grl_cfull` in `snippets/meta-tags.liquid`); og:image and the CollectionPage JSON-LD `image` come from `grl-coll-img` (banner → collection image → first product), so banners show in Google. Every collection has a "… | GRLHOOD®" SEO title and a short description; Best Sellers is "Best Selling GRLHOOD® Cases".
- Phone pages: `/collections/iphone-<model>-cases` for every iPhone the selector offers (11 to 18 Pro Max, Duo), rule TYPE = Mobile Accessories; metafield `custom.phone_model` makes `main-collection` preselect that phone (`grl_user_model`). `/collections` (`sections/grl-collections-index.liquid`) is faded sideways rows: collections, styles, shop by iPhone, shop by colour.
- `/pages/contact` (the form) is unpublished and 301s to `/policies/contact-information`; old dead collection handles (wild, clear-collection, tough-cases, glass-cases, glaze-collection, amore, belladonna) 301 to the live ones.
- Blog: `BlogPosting` JSON-LD in `snippets/seo-schema.liquid`; article titles end "| GRLHOOD®"; every collection page links its guide (`snippets/grl-coll-journal.liquid`, handle → article map).

### Collection pages
- Case types offered: Tough, Tough MagSafe (₹1399, every case has it), Snap, Clear. **Glass ("Gloss") is not shown in any case-type switcher** (setting `v4_enabled` off in `templates/collection.json`, CSS hide in `main-collection`, removed from the sole-page lists in `grl-aesthetic-collection`).
- Collections are single-select. No collection pills row in the toolbar.
- A card belongs to a collection group only through real collection membership: the pipeline's `custom.grl_collection_links` map (group → handle) is reversed per product; the `collection_group` metafield and old hard-coded handle maps are not used for filtering. Filter counts equal the Shopify collection counts.
- Newest collection first everywhere (filter cards, desktop side column, side-menu cards, mega-menu row, home aesthetic row after its first card): the pipeline appends new groups to `custom.grl_collection_groups`, so lists are that list reversed. Shimmer was removed from the vocabulary and unpublished (its products stay).
- Every collection picture (banner on its own page, side column, filter cards, side-menu cards, home row) comes from `snippets/grl-coll-img.liquid`: `custom.banner` metafield → collection image → fallback → first product photo. Set a collection's banner as its Collection image in admin; the aesthetic template has no banner setting.
- Default sort is "Most relevant": the page is rendered 3 newest designs, then 2 best-sellers, repeat, no repeats (Liquid, in `main-collection` and `grl-aesthetic-collection`). Bestsellers, Newest, Oldest and price sorts stay as options; `?sort_by=best-selling` opens Bestsellers, `?sort_by=created-descending` opens Newest.
- Desktop: a side column (width `clamp(260px, 24vw, 370px)`) holds everything (banner, phone, case type, sort, collection cards in a horizontal row, colour, design). No extra filter panel on desktop; the column scrolls on its own.
- Mobile: "Filters" sits right of the phone selector, same 52px height, pill corners and glass. The phone selector row does NOT pin — it scrolls away. Only the case-type pills follow the scroll (fade out on scroll-down, fade in on scroll-up, with a small movement threshold), and while pinned a round Filters button rides at their right end. The header shows only the (bigger) torch on collection pages.
- The flashlight button is grey glass (no colour accent); the torch icon is white with a subtle iridescent glow shown only when the torch is ON.
- Flashlight toggle animates every visible card, one after another (100ms apart, quick and subtle).
- No A–Z sort; Bestsellers is a sort option.
- A case tagged `grl-top` shows first on its collection page's "Most relevant" order (`grl-aesthetic-collection`), ahead of the `grl-pick` designs; newest first when several carry it. The home New Arrivals row (`product_list_bRxQjX` in `templates/index.json`) shows the Case Designer, then its `grl_pins` in order.
- Bestsellers is a mix, not the raw ranking (`snippets/grl-best-mix.liquid`, used by `main-collection` and `grl-aesthetic-collection`): 2 real bestsellers, then 1 design from the last 60 days or tagged `grl-pick`, repeat; each block of 6 is reshuffled once a day so competitors can't read the exact order.
- Home Best Sellers row (`product_list_FarTXr`, sort "Best sellers, mixed" = `bestmix` in `sections/product-list.liquid`): 2 real bestsellers, then 1 of the section's "Woven-in cases" (`grl_fresh`, the 20 picks; empty = NEW Arrivals collection), each block of 6 rotated daily. `product_list_9U8jRH` is a disabled older copy.
- A `sort_by` in the link (Best Sellers link, home Best Sellers "View All" → `/collections/all?sort_by=best-selling`) keeps Shopify's own order; only the default gets the "Most relevant" mix and the FEATURED prefix (`collection.sort_by == blank`).
- Filter drawer order: Color, Collection, Sort by, Design. Color and Design show two full rows, then "See more" opens the rest smoothly (`#fsx-seemore` script); chips with no products on the page are left out. Card colours come from the pipeline's `custom.grl_case_colors` list (`mc_cw`), so new colours filter too.
- **iPhone Duo pricing** (Dec 2026): every case has hidden twins of its case types named `<case type> · Duo` (Tough 1499, MagSafe 2499, Snap 1199, Clear 999; compare-at = normal compare-at + the same difference), same SKU, no tax, stock not tracked; `template-case` has them too, so new pipeline products get them. Store is on Basic, so this is the only way checkout charges by phone. Pickers never show `· Duo` values (`grlhood-model-selector` grid, quick add pills). `snippets/grl-duo.liquid` (end of `layout/theme.liquid`): when the phone picked is an iPhone Duo (`#grlRealModel`, else `grl_user_model` in localStorage) prices switch to the twin's (case cards `data-dp`, product price, Clear products via `GRLDuoMap` prices, collection cards in `grl-cards-v2`), the form's `id` is swapped just before Add to bag / Buy now, any `/cart/add` is swapped when the twin is known, and a cart check after every add moves a Duo phone on a normal case to its twin. US/UK geo display prices are left alone. Orders map `X · Duo` to case type X (`mapCategory`), the Meta feed skips the twins, the pipeline's hero step never gives them photos. The Custom Case (`custom-grl-case`) has twins too: Double Armoured · Duo 1499, MagSafe Armoured · Duo 2499, Slim Snap Case · Duo 1199, Silicone Clear Case · Duo 999.
- **Clear case model images** (Dec 2026): every Clear-collection case has 11 phone mockups (alts `<title> clear case for <phones> [grl-model:KEY]`, keys 11-12, 11-12-pro, 13-14-15, 14-15-plus, 16-17, 16-17e, air, duo-1, 17p-18p, 13p-16p, mini). New groups `13p-16p` (iPhone 13–16 Pro / Pro Max) and `mini` (12/13 mini) exist in the gallery (`grlModelGroup`), cards (`modelKeyOf`) and `grl-card.liquid`; Tough has no images for them yet, so Tough keeps its main photos there. Any phone without a group of its own (Samsung, Pixel, …) now gets `17p-18p`, the same as no phone picked. Clear case types use model images in the gallery (`allowAddon`), the cards (`addonIdxFor`), the first photo (`grl-lcp-media`) and the card hero (`grl-card.liquid`, `p_clear`); clear images never get the 17 Pro camera-colour overlay (`is_1718` off for alts with "clear case for"). The Case Designer's own clear images carry `[grl-type:clear]` and are keyed `clear:<key>` in the gallery. Made from the user's Gemini mockups (background cleaned to pure white, faint mottling smoothed, neutral white, camera cut out) and, for 17 Pro, the real chase photo with its text removed; the Dropbox print files (`/COLLECTIONS/Clear Case Collection/`, 525 px, the largest that exist) are placed as on the current photo with a light sharpen and a faint shadow, exported WebP q94 on the Tough canvas: 1080x1350 with each case at the same height and centre as that phone's Tough model image (boxes measured from live Tough images; 13p-16p = the 17p-18p box x0.98, mini = the 13-14-15 box x0.896), so the phone gallery's square crop never cuts a case. No AI upscaling (the owner rejected it). The feed uses only the 17 Pro image for Clear items too.
- **Slim Snap model images** (Dec 2026): 200 Snap colour variants (186 products) have 9 phone mockups each, alts `<title> slim snap case for <phones> [grl-model:KEY] [grl-type:snap]` (plus `[grl-color:X]` on multi-colour products), keys 11-12, 11-12-pro, 13p-16p, 13-14-15, 14-15-plus, mini, 16-17, air, duo-1. The gallery keys them `snap:<key>` and a Snap case type shows only those (`isSnp` in `grl-media-gallery`); `grl-card.liquid` prefixes any `[grl-type:X]` image key. No Snap mockup exists yet for 17p-18p or 16-17e, so 17/18 Pro, 16e/17e, Samsung and no phone keep the Snap main photos. Each Snap variant's first photo (`…201__1_VIEW_SLIM_BLACK`) was replaced in place (`fileUpdate`, same media id and alt) by the 13p-16p render (white phone); old files and the media id → old URL log are in the session scratchpad (`snapw/hero_backup/`). Made from the user's six Gemini mockups: case outline fitted with straight sides (buttons removed); camera openings traced at the midpoint between case grey and rim white and refit as rounded rectangles (16/17 pill: smoothed traced outline), rasterised 8x in output space, so no print reaches the bump rim; shadow = L/g0 (multiply) and highlight = (L−g0)/(255−g0) (screen) from the smoothed case light, both at +60%; a copy of highlights + gloss sheen in Linear Light at 10%, centred on 50% grey; a soft gloss sheen from the upper-left (screen, 4x strength, no edge lines) and a touch more print contrast/colour under the coat; displacement map = light blurred σ14 (K 6 px) plus an 18 px edge wrap (the print compresses toward the case outline, strength 0.6), print mirror-padded so no white reaches the edge; fixed-seed grain on top; each case placed at its Tough box on 1080x1350 (13p-16p = 17p-18p box x0.98, mini = 13-14-15 box x0.896) and widened sideways to the Tough body width (buttons not counted; the camera island keeps its real size and moves by whole pixels); exposure curve 0.89·x^0.93 over the print so Snap matches Tough brightness, with part of the highlights given back on light prints (print mean above ~0.6, up to 20%). Prints from the `custom.grl_design` file, else Dropbox by SKU, else the local print library; 13 Snap variants have no usable print yet and keep their old photos (Étreinte, Lumière Dorée, Mirage, Rosarium, Afterglow, BRAT, ATE, NOIR, Cherry, Cassis, Viper, Mischief, चलांट). Backups of every replaced model image and hero are in the session scratchpad (`snapw/model_backup/`, `snapw/hero_backup/`, each with a media id → old URL `log.json`). The pipeline's Tough re-render jobs skip typed images: `/products` counts and `/product/media` report them as `snap:<key>` / `clear:<key>`.
- **Offer card + quick-add sheet** (product page, block `custom_liquid_JzqGXR` in `templates/product.json`, just above Add to bag): dark "GRL® Winter Sale / BUY 3 – PAY ONLY FOR 2" card with a 3-step bar that follows the bag (GripPad lines not counted). With exactly 2 cases in the bag the GripPad tile becomes a white "+" that opens `snippets/grl-qa-sheet.liquid`: a slide-up sheet (phones 93% tall, desktop a centred 640px panel) with a phone chip, a case-type chip and a sort icon (each a small popover), one collection row (newest first from `custom.grl_collection_groups` / `grl_collection_links`) and site-style cards with a round glass "+" on the image. Pictures follow the sheet's phone (same groups as the gallery; Snap `snap:`, Clear `clear:` images), Duo phones add the `· Duo` twin. Data comes lazily from `sections/grl-qa-feed.liquid` via `/collections/<handle>?section_id=grl-qa-feed[&sort_by=best-selling]`; Most relevant / Bestsellers repeat the collection page mixes. A quick add sends `properties[Brand]` / `properties[Device Model]` like the theme and keeps the bag drawer shut (`GC.open` muted until the drawer's next refresh).
- Product page price changes the moment a case type is tapped (`__grlInstantPrice` in `grlhood-model-selector.liquid`, from each card's `data-p` / `data-cp`); US/UK display prices stay with `grl-geo-pricing`.
- Home: the New Arrivals list has the same phone selector above it (`custom_liquid_naphone` in `templates/index.json`); picking a phone swaps the card images.
- Side menu links (15px, even spacing): Find Your Style ✦, Design GRL® Case ✦, New Arrivals, Best Sellers; Contact Us and Track Your Orders are the pills beside the account icon.
- **Find Your Style** (Dec 2026): 8 style collections, not collection groups (never in `custom.grl_collection_groups`, so they stay out of collection cards and filters): Animal Print, Ethnic & Desi, Patterns & Dots, Dark & Grunge, Florals & Lace, Typography, Soft Girl, Sticker Collage (handles `style-*`). Every active case sits in exactly one; `data/styles_assign.json` (handle → style, bios, order) is the source of truth, and the re-sync script (`styles/sync.py` in the session scratchpad) makes Shopify match it. Pages use template `collection.style` (the aesthetic section with `show_bio` + `hide_crow`: title, bio, case-type pills, phone selector, grid, no cards row); `custom.default_case` on a collection preselects its case type (Sticker Collage → Clear). Any link to `#find-style` or `?find-style` (side menu `mlink_style`, desktop nav `link_style`) opens the full-screen Find Your Style overlay: a small loader in `grlhood-header-v2` injects `assets/grl-find-style.js` only on click, which reads `assets/grl-find-style.json` (every case per style, best-selling order, model-image keys) and `assets/grl-style-cards.json` (`{p: prefix, u: {id: file}}`, background-removed case cut-outs in Shopify Files `grlstyle-<handle>.webp` and `grlstyle-<handle>--<group>.webp`, 360px via the CDN). Three steps, moved only by their own actions (no swipe or scroll between steps): 1 "Welcome to the GRL® Club" with a flipbook of cases (hard cuts every 0.2 s, one shared timer, paused when closed or hidden), 2 "i have an iPhone ____" with our dropdown (saves `grl_user_model`), 3 "pick your vibe": a hand of 3 cut-out cards per style showing the picked phone's group image (17 Pro when none), swapping every 0.5 s, "change" goes back to step 2; a tap shows a loading screen, then the style page. The overlay slides in from the right and out to the right. The link stays hidden while `style-animal-print` does not exist.
- Style pages: the torch (dense grid) works there too; its code is shared in `snippets/grl-torch.liquid` (`window.GRLTorch`, used by `main-collection` and by `grl-aesthetic-collection` when `show_torch` is on). Collection images of the styles are white 4:5 covers with three 17 Pro cut-outs fanned outward (scratchpad `fys/covers2.py` + `fys/coverup.py`; `styles/sync.py` no longer touches images). Rebuild the overlay data with `fys/build.py`, cut-outs with `fys/cut.py` (`groups` for per-phone ones) and upload with `fys/cutup.py`. Products with no 17 Pro image are left out of the hands.
