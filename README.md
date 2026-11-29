# Smart Buyer: Best Deal Finder

A responsive Grade 8 Financial Literacy PBL app with twelve shopping and budgeting tools. Its calculator UI and styles are bundled in `index.html`; `app.js` and `styles.css` are editable source mirrors.

## Run the standalone app

Open `index.html` in a browser. The local calculators, manually recorded price history, watchlist, and PWA install/share helpers work without a build step. Tailwind CSS and the Plus Jakarta Sans / Inter fonts load from their CDNs.

## Data and integration limits

- GST, delivery zones, marketplace fees, coupons, rewards, and product specs are entered by the user. Coupon stacking is an estimate; the app does not redeem or validate codes with merchants.
- Price history and target alerts use observations stored in this browser. Optional browser notifications fire only when a qualifying price is recorded while the app is open. There are no retailer feeds, stock checks, sale-calendar feeds, or background price polling.
- The PWA share target can prefill a product listing when the host browser supports it; it does not scrape retailer pages.

On a supported HTTPS host, use **Install app** when the browser offers installation. Otherwise, the button downloads a standalone HTML copy and shows instructions for adding it to a device's home screen.
