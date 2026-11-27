# Smart Buyer: Best Deal Finder

A responsive Grade 8 Financial Literacy PBL app with thirteen shopping, budgeting, and AI-assistance tools. Its calculator UI and styles are bundled in `index.html`; `app.js` and `styles.css` are editable source mirrors.

## Run the standalone app

Open `index.html` in a browser. The local calculators, manually recorded price history, watchlist, and PWA install/share helpers work without a build step. Tailwind CSS and the Plus Jakarta Sans / Inter fonts load from their CDNs.

## Enable the AI coach on Netlify

The AI coach, image-based quote review, and AI negotiation drafts use the Netlify Function in `netlify/functions/deal-assistant.mjs`. They are unavailable from `file://` or a static GitHub Pages deployment.

1. Deploy this repository to Netlify; `netlify.toml` configures the static publish directory and function route.
2. In Netlify site environment variables, set `OPENAI_API_KEY` to a server-side secret. Never put the key in `index.html`, `app.js`, or a public `VITE_`/`NEXT_PUBLIC_` variable.
3. Set `APP_ORIGIN` to the exact HTTPS origin serving the app, such as `https://your-site.netlify.app` (no path or trailing slash). `OPENAI_MODEL` is optional and defaults to `gpt-4o-mini`.
4. Trigger a new deploy. The app's AI buttons call `/api/deal-assistant`.

Chat text, pasted quote text, selected PNG/JPEG/WebP quote images (up to 2 MB), and negotiation inputs are sent through the function to OpenAI when the user chooses an AI action. Do not submit personal, payment, or account details. The function requests `store: false`, but data handling is also subject to the provider's current policies and the site's account settings.

The function validates request modes and input sizes, restricts browser origins, caps output, times out provider requests, and applies a best-effort per-instance IP throttle. Serverless in-memory throttling is not a complete abuse-prevention system. Before public use, configure provider spending limits and platform-level rate limiting/abuse protection.

Run the backend's focused tests with:

```sh
node --test netlify/functions/deal-assistant.test.mjs
```

## Data and integration limits

- GST, delivery zones, marketplace fees, coupons, rewards, and product specs are entered by the user. Coupon stacking is an estimate; the app does not redeem or validate codes with merchants.
- Price history and target alerts use observations stored in this browser. Optional browser notifications fire only when a qualifying price is recorded while the app is open. There are no retailer feeds, stock checks, sale-calendar feeds, or background price polling.
- The AI can review supplied quote text or an image and draft negotiation language, but it does not independently verify charges, seller claims, or current market prices. Local quote flags and deal scores remain heuristics.
- The PWA share target can prefill a product listing when the host browser supports it; it does not scrape retailer pages.

On a supported HTTPS host, use **Install app** when the browser offers installation. Otherwise, the button downloads a standalone HTML copy and shows instructions for adding it to a device's home screen. That downloaded copy retains local tools but cannot call the Netlify AI function.
