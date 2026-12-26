# Static test deployment to Cloudflare Workers Static Assets

GitHub Actions is the only builder and deployment path. Cloudflare Workers Static Assets serves the prebuilt static files, without an application Worker script, server database, or runtime credentials. Despite the platform name, the app remains browser-only. Static asset requests do not invoke application code. The app is a development prototype and not an allergy safety guarantee.

## How CI works

Every pull request and push to main runs format, type, unit, dependency and browser checks. The production build explicitly disables external product lookup. A separate browser suite uses the exact production artifact with Cloudflare's local runtime (Wrangler dev in local mode) and the checked-in header and routing policy. The mocked lookup-enabled build never becomes a deployment artifact. Successful verification saves the production dist directory as an Actions artifact for seven days. A credential-free Wrangler dry run validates the deployment configuration without publishing anything.

The deploy job runs only on main after successful verification, only when the repository variable CLOUDFLARE_DEPLOY_ENABLED is true, and only on a push or manual workflow run. It downloads that run's tested artifact rather than rebuilding. The separate production environment can require approval and restrict branches. Wrangler is pinned in deployment/package-lock.json, installed without lifecycle scripts, and not part of the application bundle. Deployment credentials are supplied only to the upload step. The wrangler.json configuration specifies only static assets, with automatic framework detection disabled in the deploy command.

## One-time setup (owner)

1. In Cloudflare's **Workers & Pages** dashboard, check your account's workers.dev subdomain is configured. Choose an unused dedicated Worker name, for example ingredient-inspector. Check it does not belong to another application: deployments by that name update the existing Worker. The first successful CI deployment creates the Worker if it does not exist. You do not need to upload files in the dashboard or connect Cloudflare to GitHub. The name is not the final product branding.
2. Cloudflare dashboard > API Tokens: create a **custom token** with **Account / Workers Scripts / Edit** (also called Write), restricted to the specific account. No DNS, Pages, KV, R2, billing, or global API key permissions are needed for this static assets-only deployment. This is account-scoped Worker script access, not project-only; keep it private. Find the account ID in the dashboard. If a separate Pages-only token was created for this project, replace it and revoke the obsolete token if no other project uses it.
3. GitHub repository > Settings > Environments > New environment: create **production** if you have not already. Restrict deployment branches to main and configure a required reviewer if desired/available. In that environment, set:

   | Kind     | Name                   | Value                           |
   | -------- | ---------------------- | ------------------------------- |
   | Secret   | CLOUDFLARE_API_TOKEN   | Custom Workers deployment token |
   | Secret   | CLOUDFLARE_ACCOUNT_ID  | Cloudflare account ID           |
   | Variable | CLOUDFLARE_WORKER_NAME | Unused dedicated Worker name    |

   Do not paste credentials into chat, commit files, or use ordinary repository variables for tokens. The previous CLOUDFLARE_PAGES_PROJECT variable is no longer used.

4. GitHub repository > Settings > Secrets and variables > Actions > Variables: create the **repository** variable CLOUDFLARE_DEPLOY_ENABLED with value true. Leave it absent or false until all three production environment values are configured and the dedicated Worker name is verified.
5. GitHub Actions > CI > Run workflow > main, or merge the next PR into main. The deploy job will run after all tests succeed. Approve the environment deployment if required. Wrangler output and the Cloudflare dashboard show the actual workers.dev address.

## Hosting and privacy

- The prototype uses no analytics, accounts, cookies or third-party scripts. The configuration disables Workers observability and version preview URLs; avoid enabling Cloudflare Web Analytics, injected scripts/optimizers and optional browser-side tracking. Static hosting still receives ordinary network request metadata, such as IP addresses and file paths.
- The checked-in _headers file denies third-party connections and scripts, permits local WebAssembly compilation without broad unsafe-eval, permits same-origin camera access, blocks framing, limits referrers, and marks the prototype noindex. Noindex is not access control. This is a publicly accessible prototype unless Cloudflare Access is separately configured; do not enable Access without reviewing authentication and cookie implications.
- The app uses the canonical root navigation. The Wrangler assets configuration explicitly uses 404-page handling, with a top-level 404.html, so missing static assets cannot be confused with the app shell. Stable assets revalidate; fingerprinted assets get immutable cache headers. The service worker checks build-time asset hashes and rotates caches when the header policy changes.
- Provider origins are not in the production CSP. Revisit the CSP and build flag in a separate reviewed PR only after API approval.
- Avoid enabling Cloudflare features that rewrite HTML, minify scripts or change decoded file bytes. Serve the model assets as opaque binaries, as defined in _headers.
- Official Workers Static Assets documentation: https://developers.cloudflare.com/workers/static-assets/. Static asset requests are currently free and unlimited; project and per-file limits still apply. Do not add a Worker script or run_worker_first without explicit review. For a public release, consider attaching a dedicated custom domain instead of the temporary workers.dev hostname.

## After deployment

Check the actual HTTPS URL, response headers, missing static asset handling, offline readiness, camera and OCR on Android/iOS, then repeat via Messenger. Check network requests for no analytics, external traffic or cookies and confirm online lookup is disabled. See the [PWA checklist](pwa.md). Local runtime tests cannot verify the actual Cloudflare edge response or mobile device behavior.

For rollback, use the Worker's deployment history to roll back to a known good version, or revert through a reviewed PR. Existing service worker sessions may retain the prior build until windows close. Disable CLOUDFLARE_DEPLOY_ENABLED to pause automated deployments; rotate or revoke the API token if compromised.
