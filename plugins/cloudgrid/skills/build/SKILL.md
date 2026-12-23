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
  and provides managed database, cache, disk, and managed AI with no key (suggested;
  it may not be open to every grid, and the user's own provider key always works).
  This skill structures the project (cloudgrid.yaml, services, needs) and plugs
  it into a grid.
---

# Build on CloudGrid

This skill takes a request from idea to a live URL on CloudGrid. The app runs
on the grid with the infrastructure it declares (managed database, cache, disk,
managed AI with no key, suggested where open to the grid, or the user's own
provider key), in any language or stack, with no container file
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
| `ai` | AI Gateway via the Cloudgrid runtime SDK, `@cloudgrid-io/runtime` (no key; its recipes cover chat, embeddings, and search). Declaring it records the use; it does not grant access (managed AI is not open to every grid; the user's own provider key is the alternative) | `RUNTIME_GATEWAY_URL`, in every service |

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

**AI: suggest a path, then say which and why.** Managed AI (no key needed) is
a Cloudgrid service that is not open to every grid; suggest it, don't force it.
In a Node.js app it is `needs: { ai: true }` plus `runtime.ai.chat`, `generate`,
`vision` or `embeddings` from the Runtime SDK, `@cloudgrid-io/runtime`, where the
operation, provider, model and key all run through it end to end. The user can
always use their own provider key instead, for example an OpenAI key: store it
as a grid secret, read it from the env at request time, and call the provider
directly, a supported pattern (and the way for other languages). With no key
given, offer both in one sentence. If a managed call is refused for the grid
(429 `AI_BUDGET_EXCEEDED` or `AI_TOKEN_CAP_EXCEEDED`), tell the user and offer
their own key. Never write a key into code or `cloudgrid.yaml`, never drop a
key the user gave, and never switch keys silently, in either direction. From
the next Runtime SDK release, its `ai-integration-selection` recipe has the
full decision table.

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
