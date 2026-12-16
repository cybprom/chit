# 0024 — The web app is hosted on Cloudflare Pages, not as a Worker

**Status:** Accepted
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
