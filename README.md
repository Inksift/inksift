# InkSift website

This folder contains the website, the token indexer, the database migration and tests.

**Deploy only the web folder to Vercel.** The live feed needs a Cloudflare Worker and D1 database. The browser requests /api/live from Vercel. The included server function reads the configured feed without forwarding cookies or search terms. The worker runs on requests and once a minute via a scheduled trigger. It reads public contract data and persists it in D1.

## 1. Create the feed

Use Node 22.13 or newer. Run the commands below from this folder. The two simulated provider warnings during the tests are expected.

```sh
npm test
npm install
npx wrangler login
npx wrangler d1 create inksift-launches
```

Set **database_id** in [wrangler.json](wrangler.json) to the new database UUID in place of the all-zero placeholder. Keep the binding named DB. If Wrangler offers to add another binding, keep only the one named DB. Use a fresh database. Run the migration once before serving the feed.

```sh
npm run db:production
npm run deploy:feed
```

Copy the HTTPS Worker URL from the deployment output and add /api/live to it. The bare Worker root returns 404 by design. Check /api/live?status=1 for chainId 57073 and a recent block. A new database fills earlier intervals on subsequent refreshes.

## 2. Deploy the website

Create a Vercel project using [web](web/) as its root. It contains index.html, the static assets, vercel.json and the Node API function. Use the Other framework preset with no frontend build step. Set the production environment variable **INK_FEED_URL** to the full public HTTPS endpoint ending in /api/live from step 1, without a query string or trailing slash. Do not put tokens, private keys or credentials in it.

A Git repository is optional. For a CLI deployment from the web folder, link the project, enter the Worker URL when prompted for INK_FEED_URL, and deploy.

```sh
cd web
npx vercel link
npx vercel env add INK_FEED_URL production
npx vercel deploy --prod
```

If the variable is already configured in the dashboard, skip the env add command. The deployment URL can be used directly. Configure any custom domain separately.

### Alternative: serve the website from the Worker

[wrangler.json](wrangler.json) also lists the web folder as static assets, so the deploy command in step 1 publishes the website and the feed together on one Worker address. Requests to /api/live go to the Worker and every other path is served from the web folder. This setup needs no Vercel project and no INK_FEED_URL. [web/_headers](web/_headers) carries the same response headers as vercel.json, and [web/.assetsignore](web/.assetsignore) keeps the Vercel-only files out of the upload.

## 3. Acceptance checks

1. Visit /api/live?status=1 on the Vercel URL. Confirm chainId 57073 and failed false. Check again after 15 seconds and confirm the block advances. During catch-up, missing should fall toward zero. Once synchronized, lag should be false.
2. Visit /api/live?cached=1 and check that records persist. The archive of 225 contracts loads independently of the live API. Seeing those alone is insufficient to verify a live deployment.
3. Open the homepage, search INKU, compare Ink Inu and Ink inu, and open each transaction link. Save a token, reload and download its record. Watch a new listing appear without a manual reload. In a separate signed-out browser verify that both the site and the feed are accessible.
4. Confirm scheduled Worker executions and monitor provider responses, database writes and hosting usage before promotion. Deployment of this package creates a fresh index.

## Local checks and files

- Run npm test from the root for offline checks. These tests use mocked chain data and an in-memory SQLite database. They include rollback, concurrency, provider unavailability, token classification and the Vercel-to-Worker request path.
- Run npm run db:local and npm run dev to try the Worker locally. A noncached feed request contacts public Ink services. The web proxy requires HTTPS in production.
- The optional browser tests need Google Chrome, Playwright and Sharp. Install the test libraries at the root using npm install --no-save playwright sharp. Set BASE_URL to the deployed website URL, including the trailing slash. Run node tests/qa-functional.cjs, node tests/mobile.cjs and node tests/live.cjs. The live test waits for a real deployment and may time out in a quiet market. Browser checks write screenshots to the current folder.
- [Indexer source](lib/ink/indexer.mjs), [chain reads](lib/ink/source.mjs), [token checks](lib/ink/tokens.mjs), [database schema](drizzle/0000_large_talkback.sql) and [archive evidence](web/lib/inksift-archive.zip) are included.
- Live coverage begins at Ink block 64,643,000. The earlier 225-contract archive is a separate historical sample. Coverage excludes the interval between them. An entry represents a deployment that passed ERC-20 interface checks. It need not be trading. Delayed initialization, unusual contracts and upstream outages may cause misses. Recent records can change before finalization.
- The interface checks for updates roughly five seconds after each successful response while visible. Results include a two-block buffer. Standard user searches and saved watchlists stay local. On-demand lookups use the public Ink explorer and RPC providers. No wallet connection is required.
