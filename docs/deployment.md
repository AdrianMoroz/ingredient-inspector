# Static test deployment to Cloudflare Pages

GitHub Actions is the only builder and deployment path. Cloudflare Pages serves the prebuilt static files, with no Pages Functions, Workers runtime, server database, or runtime credentials. The app remains a development prototype and is not an allergy safety guarantee.

## How CI works

Every pull request and push to main runs format, type, unit, dependency and browser checks. The production build explicitly disables external product lookup. A separate browser suite uses the exact production artifact with the checked-in Pages header policy and validates offline functionality. The mocked lookup-enabled build never becomes a deployment artifact. Successful verification saves the production dist directory as an Actions artifact for seven days.

The deploy job runs only on main after successful verification, only when the repository variable CLOUDFLARE_DEPLOY_ENABLED is true, and only on a push or manual workflow run. It downloads that run's tested artifact rather than rebuilding. The separate production environment can require approval and restrict branches. Wrangler is pinned in deployment/package-lock.json, installed without lifecycle scripts, and not part of the application bundle. Deployment credentials are supplied only to the upload step.

## One-time setup (owner)

1. Create a **Direct Upload** Pages project in Cloudflare (not Git integration). Use the working project name ingredient-inspector if available and set the production branch to main. One way to create an empty project from a terminal after cloning and merging this PR is:

   ```sh
   npm ci --prefix deployment --ignore-scripts
   ./deployment/node_modules/.bin/wrangler login
   ./deployment/node_modules/.bin/wrangler pages project create ingredient-inspector --production-branch main
   ```

   If the name is taken, choose a different project slug. It is not the final product branding. The dashboard can also create a Direct Upload project by uploading the verified Actions artifact, but that is a manual initial publication. Prefer the CLI to keep the first publication in CI.

2. Cloudflare dashboard > API Tokens: create a custom token with **Account / Cloudflare Pages / Edit**, restricted to the specific account. No Workers, DNS, billing or global API key permissions. Choose an expiration appropriate to your rotation policy. This is account-scoped Pages access, not project-only; keep it private. Find the account ID in the dashboard.
3. GitHub repository > Settings > Environments > New environment: create **production**. Restrict deployment branches to main and configure a required reviewer if desired/available. In that environment, set:

   | Kind     | Name                     | Value                         |
   | -------- | ------------------------ | ----------------------------- |
   | Secret   | CLOUDFLARE_API_TOKEN     | Custom Pages deployment token |
   | Secret   | CLOUDFLARE_ACCOUNT_ID    | Cloudflare account ID         |
   | Variable | CLOUDFLARE_PAGES_PROJECT | Exact project slug            |

   Do not paste credentials into chat, commit files, or use ordinary repository variables for tokens.

4. GitHub repository > Settings > Secrets and variables > Actions > Variables: create the **repository** variable CLOUDFLARE_DEPLOY_ENABLED with value true. Leave it absent or false until all three production environment values and the project are configured.
5. GitHub Actions > CI > Run workflow > main, or merge the next PR into main. The deploy job will run after all tests succeed. Approve the environment deployment if required. The Pages dashboard or Wrangler output shows the actual pages.dev address. The name is not assumed to be available.

## Hosting and privacy

- The prototype uses no analytics, accounts, cookies or third-party scripts. Disable Cloudflare Web Analytics, injected scripts/optimizers and optional browser-side tracking. Static hosting still receives ordinary network request metadata, such as IP addresses and file paths.
- The checked-in Pages _headers file denies third-party connections and scripts, permits local WebAssembly compilation without broad unsafe-eval, permits same-origin camera access, blocks framing, limits referrers, and marks the prototype noindex. Noindex is not access control. This is a publicly accessible prototype unless Cloudflare Access is separately configured; do not enable Access without reviewing authentication and cookie implications.
- The app uses the canonical root navigation. A top-level 404.html disables Pages' generic SPA fallback, so missing static assets cannot be confused with the app shell. Stable assets revalidate; fingerprinted assets get immutable cache headers. The service worker checks build-time asset hashes and rotates caches when the header policy changes.
- Provider origins are not in the production CSP. Revisit the CSP and build flag in a separate reviewed PR only after API approval.
- Avoid enabling Cloudflare features that rewrite HTML, minify scripts or change decoded file bytes. Serve the model assets as opaque binaries, as defined in _headers.

## After deployment

Check the actual HTTPS URL, response headers, missing static asset handling, offline readiness, camera and OCR on Android/iOS, then repeat via Messenger. Check network requests for no analytics, external traffic or cookies and confirm online lookup is disabled. See the [PWA checklist](pwa.md). The preview tests emulate the relevant Pages behavior but cannot verify the actual Cloudflare response or mobile device behavior.

For rollback, use the Pages dashboard's deployment history to roll back to a known good production deployment, or revert through a reviewed PR. Existing service worker sessions may retain the prior build until windows close. Disable CLOUDFLARE_DEPLOY_ENABLED to pause automated deployments; rotate or revoke the API token if compromised.
