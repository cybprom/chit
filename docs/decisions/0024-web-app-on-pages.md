# 0024 — The web app is hosted on Cloudflare Pages, not as a Worker

**Status:** Accepted, amended 2026-12-16
**Date:** 2026-12-16

## Context

The web app is a static build (ADR-0011): a shell, its chunks, a `_headers` file carrying
the Content Security Policy, and one fallback, every unknown path serves the shell. It was
deployed as a Worker with static assets, beside the sync relay (ADR-0008), on a
`workers.dev` address.

It needs its own address, `chit.ilerioluwa.com`. That domain's DNS is run by its registrar,
which also forwards its email. A Worker's custom domain must be in a DNS zone that
Cloudflare runs.

## Options

**A. Stay a Worker and move the domain's DNS to Cloudflare.** One kind of deployment for
app and relay, and Cloudflare creates the DNS record itself. Costs: the whole domain moves
for one subdomain, and the registrar's email forwarding depends on its own nameservers, so
email would have to be set up again elsewhere.

**B. Cloudflare Pages.** A Pages project accepts a subdomain of a domain whose DNS is run
elsewhere, through one CNAME record. Pages reads the same `_headers` file and serves the
shell for unknown paths when there is no `404.html`. Costs: the app and the relay deploy
with different commands, and the `pages.dev` addresses stay public.

**C. A static host other than Cloudflare.** Also one CNAME. Costs: a second account and
provider, another way to write headers, for nothing the app needs.

## Decision

**B.** One Pages project, `chit-ledger`. Branch `main` is production; branch `preview` is
the preview build for testing on a phone, at its own address. Both are uploaded from a
local build (`pnpm run deploy`, `pnpm run deploy:preview`), not built by Pages from the
repository. The relay stays a Worker.

A loses because it puts the domain's email at risk to give one subdomain an address. C
loses because it adds a provider and gains nothing.

## Consequences

- One DNS record is the whole domain setup, and Pages issues the certificate.
- Browser storage belongs to an origin. `chit.ilerioluwa.com`, the project's `pages.dev`
  address and each deployment's own address are separate apps to a phone, with separate
  groups. Only `chit.ilerioluwa.com` is ever given to people.
- The preview no longer needs its own config file; a deploy names its branch, and the
  branch alone decides whether it is production. Both scripts name it explicitly, as
  without it Pages takes the branch checked out.
- A top-level `404.html` must never be added to the build: it turns the fallback off, and
  invite links and reloads inside a group would fail before the service worker is installed.
- The relay stays on `workers.dev`. Cloudflare's zone features (rate-limiting rules, a
  custom domain for the relay) stay unavailable; limits in the Worker's own code do not.

## Revisit if

- The domain's DNS moves to Cloudflare for another reason. A then costs nothing.
- The web app needs code at the edge.
- Cloudflare retires Pages, or Workers accept a subdomain by CNAME. Cloudflare now steers new
  static projects to Workers, so expect new features there first. The build is plain static
  files, so moving back is a config file and a deploy command.

## Amendment, 2026-12-16: production deploys from CI

Production is now deployed by the CI workflow, not from a laptop: a push to `main` deploys
once every test job has passed, the relay first and then the web app. The upload stays a
direct upload of our own build; the hosting does not change. The preview is still deployed
by hand.

**Alternative: connect the Pages project to the repository,** so Cloudflare builds every
push. It lost because it would not wait for our tests, would deploy the web app without the
relay it depends on, and needs a new project, as a direct-upload project cannot be
converted.

- **Order.** The relay serves older apps, but an older relay refuses a newer app
  (ADR-0009), so a run that stops between the two leaves a working pair.
- **One at a time.** Deploys queue and a running one is never cancelled. A commit that is no
  longer the head of `main` is not deployed, so a slow or re-run older run cannot undo a
  newer one. The cost: re-running an old run is not a way to roll back.
- **After it,** the run waits until the domain serves the build just uploaded, then checks
  the policy header and has two phones join and sync through the real app. A failure marks
  the run failed; it does not roll back, as the relay may already hold newer records.
- **The sync check leaves one small group on the relay per deploy.** The relay has no way to
  delete a group in production, and gaining one for a test would be worse than the group.
