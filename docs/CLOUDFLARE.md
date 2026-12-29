# Moving tekivex.com from Render to Cloudflare

Render keeps serving the site until step 4. Nothing before that changes what
visitors see.

## How it works

The site is a Cloudflare **Workers** project that only serves files. Settings are
in `wrangler.jsonc`. After the normal build, `wrangler deploy` runs
`scripts/prepare-cloudflare.mjs`, which copies `dist/` to `dist-cloudflare/` and:

- saves pages such as `/about` as `about.html`, so Cloudflare serves them at the
  address Google has indexed instead of redirecting to `/about/`;
- writes `_redirects` from the redirects in `render.yaml`;
- writes `_headers`, which keeps the `workers.dev` test address out of search;
- stops if a sitemap address would redirect or be missing.

The rewrites in `render.yaml` are not copied. Cloudflare applies them even when a
real file matches, which would break the apps.

## 1. Create the project

In Cloudflare, open **Workers & Pages**, create an application and connect the
`novaai0401-ui/tekivex` repository. Name it `tekivex`, the name in
`wrangler.jsonc`.

| Setting | Value |
|---|---|
| Production branch | `master` |
| Build command | `pnpm run build` (the default) |
| Deploy command | `npx wrangler deploy` (the default) |

If Render has an `APPS_GITHUB_TOKEN` variable, add the same one as a build secret.

## 2. Test the workers.dev address

```bash
node scripts/verify-live-readiness.mjs https://tekivex.YOUR-ACCOUNT.workers.dev
```

Also open the home page, an article, `/ui/csv-to-grid`, `/gridstorm/playground/`,
`/pyntra/app` and `/dataflow/crypto` in a browser.

## 3. Move the domain's DNS to Cloudflare

A Worker can only use a domain whose nameservers are at Cloudflare. If they
already are, go to step 4.

1. Write down every DNS record you have now, above all the **MX and TXT records**.
   Email stops arriving if they are lost.
2. Add `tekivex.com` to Cloudflare on the free plan and compare the records it
   imports with your list. Add any that are missing.
3. Leave the website records pointing at Render, then change the nameservers
   where the domain was bought. The site is still on Render after this.

## 4. Switch

`www.tekivex.com` is the main address. `tekivex.com` must redirect to it.

1. Note the Render records for `www.tekivex.com` and `tekivex.com`.
2. In the project's **Domains** settings, add `www.tekivex.com`, then
   `tekivex.com`. Cloudflare may ask you to remove the old Render records first.
3. In the domain's **Rules**, add a redirect from `tekivex.com` to
   `https://www.tekivex.com`, status 301, keeping the path and query.
4. Run the check from step 2 again with `https://www.tekivex.com`.
5. Update the hosting provider named in `src/pages/PrivacyPolicyPage.tsx`.

**To go back:** remove the two domains from the project and put the Render records
back. Keep the Render service for two weeks, and keep `render.yaml` after that,
because the redirects come from it.
