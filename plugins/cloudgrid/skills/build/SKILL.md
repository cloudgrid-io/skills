---
version: 0.4.3
name: build
description: |
  Use when the user wants to create, build, scaffold, or put live an app, web
  app, website, game, API, static HTML page, landing page, presentation, demo,
  or prototype on CloudGrid, or take an existing project live there. Trigger on
  requests such as build me, create, make, scaffold, plug, deploy, publish, go
  live, put it online. Do not trigger on bare nouns (app, site, html, game)
  without creation or go-live intent - "fix the bug in my app" or "refactor the
  site module" are not build requests. CloudGrid runs the app at a public URL
  and provides managed database, cache, disk, and managed AI with no key where
  available on the grid.
  This skill structures the project (cloudgrid.yaml, services, needs) and plugs
  it into a grid.
---

# Build on CloudGrid

This skill takes a request from idea to a live URL on CloudGrid. The app runs
on the grid with the infrastructure it declares (managed database, cache, disk,
managed AI with no key where available on the grid), in any language or stack,
with no container file
or Kubernetes to write.

Every step goes through the CloudGrid connector's `grid_*` tools (`grid_start`,
`grid_plug`, and the others).

If the idea itself is still fuzzy, run the `brainstorm` skill first, then come
back here.

## Step 0: Pick the route and orient

**Route by what you are plugging.**

- **One self-contained HTML page** (written in chat or read from a file): use
  `grid_plug` with `html`.
- **A multi-file or framework app, or anything with `needs:`**: use `grid_plug`
  with `artifact_files` (the files inline, plus a `cloudgrid.yaml`). Plugging
  again with `target_entity_id` updates it in place and keeps its URL.
- **Account and grid actions** (who can see an app, collaborators, listing or
  creating grids): `grid_visibility`, `grid_collab`, `grid_list_grids`,
  `grid_create_grid`.

**Large projects.** The connector plugs files inline. A small text-only project
goes through `grid_plug` with `artifact_files`. A large project, or one with
binary assets such as images and fonts, is better plugged from a terminal with
the CloudGrid command-line tool; say so plainly and let the user do it there.
If large files had to be left out of an inline plug, tell the user.

**Orient.** Call `grid_start` before writing files. It returns the workflow
index; `grid_get_template` loads the workflow and template you pick.

**Sign in.** Creating anything needs a signed-in CloudGrid account. The
connector asks the user to sign in when a tool needs it; ask the user to finish
it, then call the tool again. Do not invent another sign-in flow.

## Step 1: Pick the shape

Two questions decide everything that follows.

**Is this a quick static thing or a real app?**

- A one-page static thing (a deck, a landing page, an HTML page, a demo, a game
  prototype that runs in the browser) is fastest as an **inspiration**: plug it
  with `grid_plug` and the inline `html` param. It goes live in seconds; do not
  add a `cloudgrid.yaml` or a `services/` folder for it. Ask who should see it,
  then set it with `grid_visibility` (private, grid, or link - anyone with the
  link; add require_signin for signed-in accounts only, or indexed to be
  findable by search engines. Finer control: the inside/outside axes -
  inside: private|spaces|grid, outside: none|link|public. 'authenticated' is
  retired; 'org' is gone). If the user does not answer, keep the default the
  plug result reports and make no `grid_visibility` call.
- A real app (a backend, a dashboard, an API, anything with infrastructure or
  more than one service) is an **owned runtime**: files plus a
  `cloudgrid.yaml` that declares `needs`, plugged with `grid_plug` and
  `artifact_files`. The build is async - poll until it returns the live URL.
  Once live, set who can open it with `grid_visibility` - ask the user rather
  than choosing for them. With no answer, the same rule: keep the default the
  plug result reports and make no `grid_visibility` call.

**Runtime apps need files and a build.** A small text-only runtime app goes
through `grid_plug` with `artifact_files`. A large one, or one with binary
assets, is better plugged from a terminal with the CloudGrid command-line tool.
When that is not an option for the user, say so plainly and offer a
single-page version now.

**What service type is it?** One of: `node`, `nextjs`, `python`, `static`, `cron`.

| You are building | type |
|---|---|
| static page, deck, HTML, browser game | `static` |
| dashboard, full-stack React | `nextjs` |
| API, worker, bot, backend | `node` or `python` |
| scheduled job | `cron` |

## Step 2: Structure the project

Code lives under `services/<name>/`, where `<name>` matches the service key in
`cloudgrid.yaml`. Only two fields are required in the manifest: `name` and
`services`.

Minimal static (a deck or HTML page):

```
my-thing/
  cloudgrid.yaml
  services/
    web/
      index.html          # static: index.html at the service ROOT, not in public/
```

```yaml
name: my-thing
services:
  web:
    type: static
    path: /
```

Minimal app (a node API that needs a database):

```
my-api/
  cloudgrid.yaml
  services/
    web/
      index.js            # listen on the PORT env var
```

```yaml
name: my-api
services:
  web:
    type: node
    path: /
needs:
  database: true
```

### When to use more than one service

Use more than one service when the user describes parts that run separately: a
frontend with a backend API, a worker or queue consumer beside a UI, a scheduled
job alongside a web service, or two different languages in one app (a React UI
with a Python API, for example). One service is the default; do not split
without a reason. Each service gets its own folder under `services/<name>/`.

Multi-service app (a static frontend + a Node API with a database):

```
my-app/
  cloudgrid.yaml
  services/
    web/                      # frontend
      index.html
    api/                      # backend
      src/index.js
```

```yaml
name: my-app
services:
  web:
    type: static
    path: /                   # URL mount: serves the frontend at the root
    depends_on: [api]         # start order; no cron targets, no cycles
  api:
    type: node
    path: /api                # URL mount, not the filesystem path; code lives in services/api/
# needs: sit at the app level, shared across all services
needs:
  database: true
```

For a two-service layout (frontend + API), use the `multi-service` template. For
a three-service layout (frontend + backend + cron), use `semantic-search` as a
structural reference.

## Step 3: Declare infrastructure with `needs`

You do not provision anything by hand. Declare what the app needs and the
platform stands it up and injects the connection details as env vars. The
simplest form of any need is `true`. `requires:` is the deprecated v1 alias of
`needs:`. Do not author new yaml with it, and never set both (the validator
hard-rejects the combination).

| need | what it is | injects |
|---|---|---|
| `database` | MongoDB | `DATABASE_MONGODB_URL` (+ legacy `MONGODB_URL`) |
| `cache` | Redis, LRU eviction (derived data) | `CACHE_REDIS_URL` (+ `REDIS_URL`) |
| `kv` | Redis, no eviction (flags, idempotency) | `KV_REDIS_URL` |
| `queue` | Redis job queue (BullMQ) | `QUEUE_REDIS_URL` |
| `pubsub` | Redis broadcast pub/sub | `PUBSUB_REDIS_URL` |
| `vector` | pgvector on Postgres (embeddings, semantic search) | `VECTOR_PGVECTOR_URL` (+ `PGVECTOR_URL`) |
| `disk` | persistent FS mount (pins to 1 replica) | `DISK_PATH` |
| `ai` | AI Gateway via the Cloudgrid runtime SDK, `@cloudgrid-io/runtime` (no key; its recipes cover chat, embeddings, and search). Declaring it records the use; it does not grant access (managed AI may not be available on every grid; see the AI selection section below) | `RUNTIME_GATEWAY_URL`, in every service |

One more exists but is **gated: do not author it yet**:

- `object_storage` (GCS): rejected at plug-time (#1678). Use `disk` or a
  bring-your-own bucket via a secret.

```yaml
needs:
  database: true
  cache: true
  ai: true
```

`needs` can sit at the app level (shared) or inside a single service to scope it
there. A per-service `needs` merges with the app-level one. Read every injected
var LAZILY (inside a getter or handler, never at module top level).

**AI: choose the path by what the gateway supports.** Existing integrations
stay as they are; never migrate them. For a new one:

1. Prefer the Cloudgrid gateway (`@cloudgrid-io/runtime`) when it supports the
   whole combination: runtime language, operation, provider, model, credential
   mode, and the grid's configuration and authorization.
2. Customer credentials through the gateway exist today for OpenAI embeddings
   only. Running embeddings on the grid's own OpenAI key is a grid-wide
   setting: it changes embeddings for every app in the grid, and only a grid
   admin can change it. The key is kept encrypted in the grid's vault and is
   never shown back. It is not self-service today (no command, Console setting
   or public API), so an agent does not configure it. Never imply customer keys
   for chat, generate, vision or image.
3. Unsupported combination: explain the limitation and offer a direct provider
   integration where permitted, keeping the customer's provider and credential
   choice. Direct calls are outside Cloudgrid AI token metering and AI usage
   analytics; say so.
4. Never silently discard a customer key, replace it with a Cloudgrid-funded
   key, or migrate an existing integration. A key lives in a grid secret, read
   at request time, never in code or `cloudgrid.yaml`.
5. A usage-limit refusal (429 `AI_TOKEN_CAP_EXCEEDED` or `AI_BUDGET_EXCEEDED`)
   is not a reason to change the integration path. Report it; do not suggest
   routing around it.
6. Details: the Runtime SDK's `ai-integration-selection` recipe, in newer SDK
   releases. Where the recipe is missing, use the tables below.

| # | Situation (new integration) | What the gateway supports today | What to do |
|---|---|---|---|
| 1 | Not Node.js | No gateway SDK for other languages; the gateway's HTTP contract is not published | Explain; offer a direct provider integration where permitted (key in a grid secret, read at request time), outside Cloudgrid AI metering and analytics. Do not hand-call gateway endpoints. |
| 2 | Node.js, no customer key; chat, generate, vision or embeddings with a model from `runtime.ai.models()` | Managed AI (Cloudgrid's key), where available on the grid | Suggest managed AI (`needs: { ai: true }`, `runtime.ai.*`). It may not be available on every grid. |
| 3 | Node.js, customer OpenAI key, embeddings | Customer key through the gateway, grid-wide | If the grid already uses its own embeddings key, use the gateway. Otherwise this is not self-service today: explain, and offer managed AI or a direct integration where permitted. Never change grid-wide settings. |
| 4 | Customer key for chat, generate or vision (any provider) | Not available (the gateway uses Cloudgrid's key) | Explain. Offer a direct integration where permitted, keeping the customer's provider and key, outside Cloudgrid AI metering and analytics. Managed AI may be mentioned as an alternative; never switch to it silently. |
| 5 | Provider or model the gateway does not offer (for example an OpenAI chat model) | Not supported (400 `MODEL_NOT_SUPPORTED`) | Same as row 4. |
| 6 | Image generation | Not implemented (`runtime.ai.image()` returns 501 `NOT_IMPLEMENTED`) | Explain; offer a direct integration where permitted. |

Keep these gateway response categories distinct:

| Category | Code | Meaning | What to do |
|---|---|---|---|
| Unsupported | 400 `MODEL_NOT_SUPPORTED`; 501 `NOT_IMPLEMENTED` | The gateway does not offer this | Rows 4 to 6 above. |
| Configuration | 400 `BYO_KEY_MISSING`, `BYO_KEY_UNREADABLE` | The grid is set to use its own embeddings key, and the key is missing or unreadable; the gateway does not fall back to Cloudgrid's key | Tell the user a grid admin must fix the grid's key. Do not switch to managed AI or change the setting. |
| Authorization or identity | 401 `MISSING_IDENTITY`, 401 `IDENTITY_EXPIRED`, 401 `IDENTITY_INVALID`, 400 `INVALID_IDENTITY`, 403 `FORBIDDEN` | The call is not coming from an app on the grid (or a local dev run) with a valid identity | Fix where the code runs; do not change path or keys. |
| Configured limit | 429 `AI_TOKEN_CAP_EXCEEDED` | A configured app or grid monthly limit was reached | Explain that the limit was reached, and point the user to the grid admin who manages limits. Do not suggest switching credentials or a direct integration. |
| Platform allowance | 429 `AI_BUDGET_EXCEEDED` | The Cloudgrid AI allowance for the app is used up, or AI is turned off for the app | Explain. Do not assume a customer key or a direct integration is authorized; mention permitted alternatives only when the user or admin asks and they are permitted. |
| Temporary | 429 `RATE_LIMITED`; 503 or another 5xx `AI_UNAVAILABLE` | Busy or unavailable; treat any 5xx with this code as temporary | Retry later with backoff; do not change path. |

## Step 4: Config that does NOT go in cloudgrid.yaml

Three things live outside the manifest. Teaching this saves the most confusion.

- **Entity identity.** `grid_plug` returns the entity id that ties the app to
  its live URL. Keep it and pass it as `target_entity_id` to update the same
  app; it does not go in `cloudgrid.yaml`.
- **Secrets.** Never put secrets in the manifest or the code. Per-app secrets
  are set by the user from the CloudGrid console or command-line tool; the app
  reads them as env vars.
- **Non-secret env vars.** Either the static `env:` block in a service, or env
  vars set by the user the same way as secrets.
  The platform sets the port, the app and service names, the runtime mode and
  the injected connection details; those names, and any name starting with
  `CLOUDGRID_`, cannot be set.
- **No container file.** Do not write one. The platform generates the container from
  the service `type`.

## Step 5: Take it live

Call `grid_plug` with `artifact_files` (or `html` for a single page).

The build is server-side and async. Poll `grid_check_deploy` with the entity id
until it reports success, then hand the live URL to the user. That is the whole
loop: `grid_start` to orient, structure, plug, live URL.

**Iterating.** To update the live app, edit the source and re-plug the same
entity: call `grid_plug` with `target_entity_id`, and the URL stays the same.
`grid_get_app_source` fetches the current HTML when it is not in context. For a
runtime app the rebuild is async; poll `grid_check_deploy` until it lands, just
like the first plug.

**If the build fails**, do not guess: `grid_check_deploy` returns the failure
with the build-log tail and a suggested fix. Read the log, fix the cause,
re-plug. If it fails in a way that looks like a platform bug,
offer to report it with `grid_report`, only with the user's consent.

## Rules and gotchas

- `name`: 2 to 42 chars, lowercase a-z, 0-9, and hyphens; starts and ends with a
  letter or digit. It becomes part of the app's public URL.
- One service per entity can claim `path: /`. Others use `/api` or `false`
  (internal). Omitting `path` means internal and warns.
- `node`, `nextjs`, `python` services must listen on the port in the `PORT` env
  var (default 8080).
- `nextjs`: build with Next.js `output: 'standalone'`.
- `static`: put `index.html` at the service root. A build step is optional
  (`build.command` + `build.output`).
- `cron`: `schedule` is required; set `timezone` and `run` (a `job` or a web
  address to call).
- `depends_on` orders sibling services; no cron, no cycles.

## Full field reference

The two required fields are `name` and `services`. Everything else is optional.
For the complete manifest, every field commented, fetch the reference only when
a build actually needs it:
`grid_get_template({kind: "doc", name: "cloudgrid-yaml"})`.

It covers custom domains, health probes, scaling, inter-entity `calls` and
`callers`, vault mapping, connectors and triggers, agent metadata, and per-service
persistence. `hooks:`, `triggers:`, and `agent.schedule` are accepted but not
active yet: nothing is sent, delivered, or run. Use a `type: cron` service for
scheduled work.
