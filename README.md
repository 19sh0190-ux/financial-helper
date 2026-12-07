# Smart Buyer: Best Deal Finder

A responsive Grade 8 Financial Literacy project-based learning app with 13 shopping and budgeting tools. The bundled interface and script are in `index.html`; `app.js` and `styles.css` mirror its JavaScript and CSS. No build step is required.

## What the app includes

1. True unit price comparison.
2. Offer decoder for bundles and cashback.
3. Marketing trick scanner.
4. Need-versus-want value check.
5. Shrinkflation detector.
6. EMI and BNPL cost decoder.
7. Subscription and auto-renewal cost check.
8. Smart cart and budget guard.
9. Work-time cost converter.
10. Cost-per-use value estimator.
11. Bundle-versus-single check.
12. Fair bank-offer split.
13. Repair-versus-replace advisor.
- Add reflections to tool results, save progress in this browser, and print or save a Smart Buyer Report as PDF.
- Review a glossary, cited research references, financial education links, and a learning disclaimer.

## Run the app

Open `index.html` in a browser to use the calculators. Tailwind CSS and the Plus Jakarta Sans / Inter fonts load from their CDNs.

When served from HTTPS or localhost, the app registers `service-worker.js` for offline support. The app shell and external resources need to load successfully at least once before they can be available offline. A `file://` copy still runs without a build step, but browsers do not allow it to register the service worker.

When browser storage is available, reflections and report snapshots are stored in local browser storage on that device. They are not uploaded to a server. Use **Clear my data** in the report to remove them.

## Deploy to GitHub Pages

The GitHub Actions workflow in `.github/workflows/deploy-pages.yml` deploys the site from the repository root whenever changes are pushed to `main`. To deploy manually, run **Deploy website to GitHub Pages** from the repository's **Actions** tab.

For the first deployment, open **Settings → Pages** in the GitHub repository and set **Build and deployment → Source** to **GitHub Actions**. After deployment, the site URL is shown in the workflow run and in **Settings → Pages**.

## Data and learning limits

- Prices and seller terms are entered by the user; the app does not check live listings or merchant terms.
- Results are estimates for learning, not financial advice. Investment-growth examples are illustrative, not promises.

On a supported HTTPS host, use **Install app** when the browser offers installation. Otherwise, the button downloads a standalone HTML copy and shows instructions for adding it to a device's home screen.
