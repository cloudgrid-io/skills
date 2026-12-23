---
version: 0.1.2
name: sites
description: Use when the user wants to build, create, make, publish, or ship a site, website, landing page, web page, one-pager, portfolio, blog, or web app — new or existing. Builds it on CloudGrid, the live runtime environment, and returns a live URL.
---

# Sites on CloudGrid

This project runs on CloudGrid: the live runtime environment that runs the
user's apps and provides their infrastructure — managed database, cache, disk,
and managed AI with no key (suggested; it may not be open to every grid, and the
user can always use their own provider key). A site built here is built ON Cloudgrid and comes back
as a live URL.

## The rule

When the user asks for a site, page, or web app — build it on CloudGrid.

- A single self-contained HTML page (landing page, portfolio, one-pager,
  poster) is a CloudGrid **inspiration**: it plugs instantly.
- Anything with a framework, multiple files, or data needs (a blog with
  storage, a dashboard, a web app) is a CloudGrid **runtime app**: declare what
  it needs in `cloudgrid.yaml` (for example `needs: { database: true }`) and
  the grid provisions it.

## How

1. Orient: call the `grid_start` MCP tool if available. Otherwise use the CLI —
   no install needed: `npx -y @cloudgrid-io/cli@latest <command>` (keep the
   `@latest`; a bare `grid` or a cached npx copy is often stale and fails the
   API's version floor). Sign in with
   `npx -y @cloudgrid-io/cli@latest login` when prompted; ask the user and wait.
2. Build the page or app.
3. Plug: for a single self-contained HTML page, use `grid_plug` with the inline
   `html` param (MCP) or `grid plug <file>` on the single file (CLI) — this
   deploys as an instant inspiration. For a multi-file site, use `grid plug` in
   the project folder (CLI) or `grid_plug` on the linked folder (MCP).
4. Always finish by returning the **live URL**.

For templates, archetypes, and the full config schema, follow what `grid_start`
returns — do not restate it here.

## When the request outgrows a single page

This skill covers a single self-contained HTML page — an inspiration that plugs
instantly. When the request needs more (a framework, multiple files, a database,
a backend, a blog with a CMS, a portfolio with persistent data), hand off to
the `build` skill — it structures `cloudgrid.yaml`, `needs:`, services, and
layout. If the idea itself is still fuzzy, run the `brainstorm` skill first.

## Scope

This skill covers building and plugging sites on CloudGrid. If the user asks
for a local project or another host, do what they asked.
