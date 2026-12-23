---
version: 0.3.2
name: using-cloudgrid
description: Use when the user asks to put an app, page, game, dashboard, or tool live at a public URL on CloudGrid, to give it a database, cache, disk, or AI model, or to change who can see an app on their grid. Explains what CloudGrid does and which CloudGrid connector tool serves which request.
---

# Using CloudGrid

CloudGrid runs the user's web apps at a live public URL and provides the
infrastructure they need: managed MongoDB, Redis (cache, queues, pub/sub),
pgvector, persistent disk, and managed AI that needs no key (suggested; it may
not be open to every grid, and the user can always use their own provider key). An app
declares what it needs in `cloudgrid.yaml`; the grid provisions it and injects
the connection details as env vars. "Plug" is the CloudGrid word for putting a
thing live on a grid.

## Which tool serves which request

Every action goes through the CloudGrid connector's `grid_*` tools.

| The request | Tool |
|---|---|
| One self-contained HTML page, written in chat or read from a file | `grid_plug` with `html` |
| A multi-file or framework app, or anything with `needs:` | `grid_plug` with `artifact_files` (the files inline, plus a `cloudgrid.yaml`) |
| Update an app in place and keep its URL | `grid_plug` with `target_entity_id`; `grid_get_app_source` fetches the current HTML when it is not in context |
| Get the source of an app the user owns or collaborates on | `grid_pull` |
| Their own copy of someone else's app | `grid_pickup` |
| Who can see an app (private, grid, link, public) | `grid_visibility` |
| Add a collaborator | `grid_collab` |
| List or create grids | `grid_list_grids`, `grid_create_grid` |
| Did a runtime build come live | `grid_check_deploy` |
| Find a workflow, template, or reference doc | `grid_start`, `grid_get_template` |
| Send the CloudGrid team a note or a bug report, with the user's consent | `grid_note`, `grid_report` |

**Large projects.** The connector plugs files inline. A small text-only project
goes through `grid_plug` with `artifact_files`. A large project, or one with
binary assets such as images and fonts, is better plugged from a terminal with
the CloudGrid command-line tool; say so plainly and let the user do it there.
If large files had to be left out of an inline plug, tell the user.

**Sign-in.** Creating anything needs a signed-in CloudGrid account. The connector
asks the user to sign in when a tool needs it; ask the user to finish the
sign-in, then call the tool again.

**What CloudGrid does not do.** It is not a shell, a container or VM host, or a
Kubernetes target; it does not deploy a git repository from a URL; it does not
run desktop or mobile apps. Say so plainly when asked.

## A substantial app: align first

Before building more than a single page, take one short step to align:

1. Confirm the idea in a sentence: what it does and who it is for.
2. Name the 3-5 core features.
3. Check for a template or workflow (`grid_start`, `grid_get_template`) before
   building from scratch.
4. Infer the data and runtime needs from the features and state them ("I'll add
   a database so entries are saved").

A single page (a landing page, a poster, a quick tool) skips this. The
`brainstorm` skill has the full flow; the `build` skill takes it live.

## The usual path

1. **Orient.** `grid_start` returns a short orientation and the workflow index.
2. **Match intent.** Map the request to a workflow in that index (for example,
   "build me a presentation" -> the `presentation` workflow).
3. **Load.** `grid_get_template(kind, name)` pulls the workflow, then the
   template it names, then optionally the closest example.
4. **Build.** Fill the template with the user's content.
5. **Plug.** One self-contained page: `grid_plug` with `html`. A runtime app
   (multiple files, or a `cloudgrid.yaml` with `needs:`): `grid_plug` with
   `artifact_files`. Plugging again with `target_entity_id` updates it in place
   and keeps its URL. A runtime build is asynchronous; poll `grid_check_deploy`
   with its entity id until it reports success.
6. **Share.** Ask who should see it, then set it with `grid_visibility`.
   If the user does not answer, keep the default the plug result reports and
   make no `grid_visibility` call. Return the live URL.

## Notes

- Most builds are static inspirations: a single self-contained HTML file that
  plugs in seconds. The static archetypes: `landing-page`,
  `saas-marketing`, `docs-site`, `api-docs`, `status-page`, `changelog`,
  `portfolio`, `waitlist`, `web-app`, `dashboard`, `report`, and `presentation`.
  Match the request to one via its workflow `when:` (see the `capability-map`
  reference).
- When an app needs persistence (a database or cache), declare it in
  `cloudgrid.yaml` with the canonical `needs:` shape, `needs: { database: true }`.
- **Existing data / bring-your-own database.** If the user already uses a database
  (Postgres, MySQL, MongoDB, Supabase, Neon, PlanetScale, Firebase, ...), CloudGrid
  supports both. Two shapes: **managed**:
  `needs: { database: true }` provisions Mongo and injects `DATABASE_MONGODB_URL`;
  **bring-your-own** is not a `needs:` form: the connection string goes in an
  app secret such as `MY_DB_URL` (the user sets it with the Cloudgrid
  command-line tool) or in a vault item mapped in `vault:`, and the app reads
  that env var with the database's own driver. It is never committed. The
  database must accept connections from the grid. A database that listens on
  a non-standard port may not be reachable from an app today. Pick the shape from
  what they have, set the matching `needs:`/`services:`, and wire the secret.
  See the `cloudgrid-yaml` reference.
- **AI: suggest a path, then say which and why.** Managed AI (no key needed) is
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
  Persistent archetypes: `app-with-data` (a web UI), `api-service` (a plain
  Node/JSON backend API), and `ai-app` (a chatbot; adds `needs: { ai: true }`
  and calls the grid AI gateway through the Cloudgrid runtime SDK,
  `@cloudgrid-io/runtime`, as the template shows; the SDK ships recipes for
  chat, embeddings, search, and database connections, which the Cloudgrid
  command-line tool prints). The DB-CRUD family
  (`crm`, `kanban`, `task-manager`, `admin-dashboard`, `invoice`, `inventory`,
  `job-board`, `ticket-system`) shares the `app-with-data` shape, differing only
  by domain schema + UI. All are runtime apps, plugged with `artifact_files`.
- The library spans several template families. Static (inspiration): a
  `product-launch` and `company-website` page alongside the other static
  archetypes. Runtime DB apps (`needs: { database: true }`):
  dashboards (`analytics-dashboard`, `monitoring-dashboard`, `financial-dashboard`,
  `revenue-dashboard`, `api-dashboard`), business/CRUD (`blog-cms`,
  `product-catalog`, `expense-tracker`, `time-tracking`, `directory`,
  `project-management`, `property-listings`), community (`event-board`,
  `feature-request-board`), education (`quiz-platform`), and vector search
  (`simple-semantic-search`: one node service on `needs: { vector: pgvector,
  ai: true }`, embeds a document and serves search-by-meaning; verified live).
  Match by the workflow
  `when:` in the `capability-map` reference.
- **Blueprints** are heavier archetypes (`kind: blueprint`) that ship structure
  plus a correct `cloudgrid.yaml` plus a build guide, not fill-in-the-blanks
  app code. Fetch the template, read its guide for the file tree,
  collections, and CloudGrid wiring (DB injection, a `vault:` block for auth /
  Stripe secrets, plug), then build the app under `services/web/`. Blueprints
  cover e-commerce (`online-store`, `marketplace`), operations
  (`internal-tools-portal`, `approval-workflow`, `hr-portal`, `erp`), community
  (`forum`), education (`course-platform`, `lms`), finance (`membership-site`,
  `subscription-management`, `billing-dashboard`), booking (`booking-system`,
  `calendar-scheduler`, `appointment-booking`, `restaurant-reservations`,
  `travel-booking`), and a RAG `ai-knowledge-base`. All are runtime apps; a
  blueprint build is usually large, so it is often better plugged from a terminal
  with the CloudGrid command-line tool. Scheduled `type: cron` services (Python
  and Node) work; the booking family's reminder cron and the semantic-search refresh cron are
  supported. The knowledge base's ideal `vector: pgvector` need is available
  (#1545 shipped; injects `VECTOR_PGVECTOR_URL`); the shipped blueprint still
  uses Mongo embeddings until it is updated to pgvector.
  See the `cloudgrid-yaml` reference for the full config schema, the `needs:`
  vocabulary, service types, and the environment variables the grid injects
  (`DATABASE_MONGODB_URL`, plus the legacy `MONGODB_URL` alias). The
  `capability-map` reference maps a user's intent to the workflow, plug
  path it needs.
- Every template ships its `cloudgrid.yaml` in the **full-annotated reference
  form**: every platform field is present
  as a comment, and only the archetype's needed fields (`name` + `services`, plus
  `needs:` for runtime apps) are uncommented. Comments are ignored by the parser,
  so the file plugs to exactly its active fields; the scaffold documents the
  whole schema inline without changing what plugs.
