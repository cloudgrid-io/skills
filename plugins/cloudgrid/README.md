# CloudGrid

CloudGrid runs web apps and pages at a live public URL and provides the
infrastructure they need: managed MongoDB, Redis, pgvector, persistent disk, and
managed AI that needs no key (suggested; it may not be open to every grid, and the
user can always use their own provider key). This plugin adds Cloudgrid skills to Claude
and connects the CloudGrid connector, so Claude can plan an app, structure it,
plug it into a grid, and hand back the live URL.

## What it does

- **A page or an app** goes live through the connector's `grid_plug` tool: one
  HTML page inline, or a multi-file app as inline files with a `cloudgrid.yaml`.
- **Account and grid actions** go through the connector: who can see an app
  (`grid_visibility`), collaborators (`grid_collab`), copies and source
  (`grid_pickup`, `grid_pull`, `grid_get_app_source`), listing and creating grids
  (`grid_list_grids`, `grid_create_grid`), build status (`grid_check_deploy`),
  templates and workflows (`grid_start`, `grid_get_template`), and notes or
  reports to the CloudGrid team (`grid_note`, `grid_report`).

## Skills

| Skill | What it does |
|---|---|
| `cloudgrid:using-cloudgrid` | What CloudGrid does and which connector tool serves which request. |
| `cloudgrid:brainstorm` | Align on the idea, then decide services, folder layout, and `cloudgrid.yaml`. |
| `cloudgrid:build` | Structure the project and plug it into a grid, ending with the live URL. |

## What the plugin sends and connects to

- **Connects to** the CloudGrid connector, a remote MCP server operated by
  CloudGrid. The plugin starts no local server and runs no local program.
- **Sends** to CloudGrid only what you ask Claude to plug or send: the page or
  app files, the options for an app (visibility, collaborators, grid), and the
  text of a note or report. Nothing from the conversation is sent otherwise.
- **Needs** a CloudGrid account to create anything. The connector asks you to sign
  in the first time it is needed.
- The plugin collects no telemetry.

Documentation, support, privacy policy and terms are linked from the plugin's
listing.

## License

MIT. See [LICENSE](LICENSE).
