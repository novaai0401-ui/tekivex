# Moving tekivex.com from Render to Cloudflare Pages

Render keeps serving the site until step 4. Nothing before that changes what
visitors see.

## Why there is a separate build

`npm run build:cloudflare` runs the normal build, then
`scripts/prepare-cloudflare.mjs` copies `dist/` to `dist-cloudflare/` and:

- saves pages such as `/about` as `about.html`, so Cloudflare serves them at the
  address Google has indexed instead of redirecting to `/about/`;
- writes `_redirects` from the redirects in `render.yaml`;
- writes `_headers`, which keeps the `pages.dev` test address out of search;
- stops if a sitemap address would redirect or be missing.

The rewrites in `render.yaml` are not copied. Cloudflare applies them even when a
real file matches, which would break the apps.

## 1. Create the project

In Cloudflare, open **Workers & Pages**, create a **Pages** project (not a Worker)
and connect the `novaai0401-ui/tekivex` repository.

| Setting | Value |
|---|---|
| Production branch | `master` |
| Framework preset | None |
| Build command | `npm run build:cloudflare` |
| Build output directory | `dist-cloudflare` |
| Environment variable | `NODE_VERSION` = `22` |

If Render has an `APPS_GITHUB_TOKEN` variable, add the same one as a secret.

## 2. Test the pages.dev address

```bash
node scripts/verify-live-readiness.mjs https://YOUR-PROJECT.pages.dev
```

Also open the home page, an article, `/ui/csv-to-grid/`, `/gridstorm/playground/`,
`/pyntra/app` and `/dataflow/crypto` in a browser.

## 3. Check the domain first

Write down every DNS record you have now, above all the **MX and TXT records**.
Email stops arriving if they are lost.

`www.tekivex.com` is the main address. `tekivex.com` must redirect to it.

- **If the domain's DNS is already on Cloudflare**, carry on to step 4.
- **If it is somewhere else**, `tekivex.com` without `www` can only be added to
  Pages after the domain's nameservers move to Cloudflare. Compare the records
  Cloudflare imports with your list before you change the nameservers.

## 4. Switch

1. In the Pages project, open **Custom domains** and add `www.tekivex.com`, then
   `tekivex.com`.
2. In the domain's **Rules**, add a redirect from `tekivex.com` to
   `https://www.tekivex.com`, status 301, keeping the path and query.
3. Run the check from step 2 again with `https://www.tekivex.com`.
4. Update the hosting provider named in `src/pages/PrivacyPolicyPage.tsx`.

**To go back:** put the old Render DNS records back. Keep the Render service for
two weeks, and keep `render.yaml` after that, because the redirects come from it.
