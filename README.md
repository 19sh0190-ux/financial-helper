# Smart Buyer: Best Deal Finder

A responsive Grade 8 Financial Literacy PBL app with eight shopping and budgeting tools. Its calculator UI and styles are bundled in `index.html`; `app.js` and `styles.css` are editable source mirrors.

## Run the standalone app

Open `index.html` in a browser. The local calculators and PWA install/share helpers work without a build step. Tailwind CSS and the Plus Jakarta Sans / Inter fonts load from their CDNs.

## Deploy to GitHub Pages

The GitHub Actions workflow in `.github/workflows/deploy-pages.yml` deploys the site from the repository root whenever changes are pushed to `main`. To deploy manually, run **Deploy website to GitHub Pages** from the repository's **Actions** tab.

For the first deployment, open **Settings → Pages** in the GitHub repository and set **Build and deployment → Source** to **GitHub Actions**. After deployment, the site URL is shown in the workflow run and in **Settings → Pages**.

## Data and integration limits

- Prices and seller terms are entered by the user; the app does not fetch live listings or validate merchant offers.

On a supported HTTPS host, use **Install app** when the browser offers installation. Otherwise, the button downloads a standalone HTML copy and shows instructions for adding it to a device's home screen.
