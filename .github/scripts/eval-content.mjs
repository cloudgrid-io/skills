#!/usr/bin/env node
// Behavioral content evals for the skill files.
// Run: npm install --no-save yaml && node .github/scripts/eval-content.mjs
//
// The other CI scripts validate BYTES (frontmatter shape, hashes, version
// strings). This one validates BEHAVIOR at the level CI can reach without an
// LLM: every cloudgrid.yaml example an agent might copy out of a skill is
// checked against the platform contract, and the load-bearing teaching lines
// (the ones that prevent the highest-frequency real-world failures) are
// asserted present. A future edit that adds `path: services/api` to an example
// — the single most common agent mistake — fails here instead of shipping.
//
// Full agent-in-the-loop scenarios live in evals/scenarios.md; this script is
// the deterministic subset that runs on every PR.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

let YAML;
try {
  YAML = (await import("yaml")).default;
} catch {
  console.error("Missing dep: run `npm install --no-save yaml` first (CI does).");
  process.exit(2);
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(repoRoot, p), "utf8");

const failures = [];
const fail = (file, msg) => failures.push(`${file}: ${msg}`);

// ---------------------------------------------------------------------------
// The platform contract the examples must obey (mirrors shared validateConfig
// at the level a skill example exercises; the server re-validates for real).
// ---------------------------------------------------------------------------
const SERVICE_TYPES = new Set(["node", "nextjs", "python", "static", "cron"]);
const NEEDS_VOCAB = new Set(["database", "cache", "kv", "queue", "pubsub", "vector", "disk", "ai"]);
const GATED_NEEDS = new Set(["object_storage"]); // rejected at plug-time (#1678) — never in examples
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,40}[a-z0-9]$/;

/** Extract fenced ```yaml blocks. Blocks containing "WRONG" are deliberate
 *  counter-examples (brainstorm B3 teaches by contrast) and are skipped. */
function yamlBlocks(text) {
  const out = [];
  const re = /```yaml\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!/WRONG/.test(m[1])) out.push(m[1]);
  }
  return out;
}

function checkManifest(file, doc, raw) {
  // Full manifest: name + services. Fragments (needs-only) checked separately.
  if (doc.name !== undefined) {
    if (typeof doc.name !== "string" || !NAME_RE.test(doc.name)) {
      fail(file, `manifest name ${JSON.stringify(doc.name)} violates the 2-42 char lowercase rule`);
    }
  }
  const services = doc.services ?? {};
  let rootMounts = 0;
  for (const [key, svc] of Object.entries(services)) {
    if (svc == null || typeof svc !== "object") {
      fail(file, `service ${key} is not a mapping`);
      continue;
    }
    if (!NAME_RE.test(key)) fail(file, `service key '${key}' is not a valid name`);
    if (!SERVICE_TYPES.has(svc.type)) {
      fail(file, `service ${key} has unknown type ${JSON.stringify(svc.type)} (allowed: ${[...SERVICE_TYPES].join(", ")})`);
    }
    // THE rule: path is a URL mount ('/...') or false — never a filesystem path.
    if ("path" in svc) {
      const ok = svc.path === false || (typeof svc.path === "string" && svc.path.startsWith("/"));
      if (!ok) {
        fail(file, `service ${key} has path ${JSON.stringify(svc.path)} — path is a URL mount ('/...') or false, never a filesystem path`);
      }
      if (svc.path === "/") rootMounts++;
    }
    if (svc.type === "cron") {
      if (!svc.schedule) fail(file, `cron service ${key} is missing required schedule`);
      if (svc.path !== false && svc.path !== undefined) {
        fail(file, `cron service ${key} must be internal (path: false), got ${JSON.stringify(svc.path)}`);
      }
    }
    if ("depends_on" in svc && !Array.isArray(svc.depends_on)) {
      fail(file, `service ${key} depends_on must be a list`);
    }
    // source.path IS a filesystem path (the override) — assert it is NOT
    // URL-shaped, which would mean the example confused the two fields.
    if (svc.source?.path !== undefined && typeof svc.source.path === "string" && svc.source.path.startsWith("/")) {
      fail(file, `service ${key} source.path '${svc.source.path}' looks like a URL mount — source.path is a relative filesystem path`);
    }
  }
  if (rootMounts > 1) fail(file, `more than one service claims path: / (only one may)`);
  checkNeeds(file, doc.needs);
  // needs can also be scoped per service
  for (const [key, svc] of Object.entries(services)) {
    if (svc && typeof svc === "object" && svc.needs) checkNeeds(file, svc.needs, `service ${key} `);
  }
  void raw;
}

function checkNeeds(file, needs, prefix = "") {
  if (needs === undefined) return;
  if (needs === null || typeof needs !== "object" || Array.isArray(needs)) {
    fail(file, `${prefix}needs must be a mapping`);
    return;
  }
  for (const key of Object.keys(needs)) {
    if (GATED_NEEDS.has(key)) fail(file, `${prefix}needs.${key} is gated (#1678) and must not appear in examples`);
    else if (!NEEDS_VOCAB.has(key)) fail(file, `${prefix}needs.${key} is not in the vocabulary (${[...NEEDS_VOCAB].join(", ")})`);
  }
}

// ---------------------------------------------------------------------------
// 1. Every yaml example in the skill files obeys the contract.
// ---------------------------------------------------------------------------
const YAML_SOURCES = [
  "plugins/cloudgrid/skills/using-cloudgrid/SKILL.md",
  "plugins/cloudgrid/skills/brainstorm/SKILL.md",
  "plugins/cloudgrid/skills/build/SKILL.md",
  "project-skills/sites/SKILL.md",
];

let blockCount = 0;
for (const file of YAML_SOURCES) {
  for (const block of yamlBlocks(read(file))) {
    blockCount++;
    let doc;
    try {
      doc = YAML.parse(block);
    } catch (e) {
      fail(file, `yaml block does not parse: ${e.message.split("\n")[0]}`);
      continue;
    }
    if (doc == null || typeof doc !== "object") continue; // prose-ish block
    if (doc.services !== undefined) checkManifest(file, doc, block);
    else if (doc.needs !== undefined) checkNeeds(file, doc.needs);
    // other fragments (vault:, etc.) have no contract to enforce here
  }
}
if (blockCount === 0) fail("(corpus)", "no yaml blocks found at all — extraction regex is broken");

// ---------------------------------------------------------------------------
// 2. Load-bearing teaching lines. Each maps to a real failure seen in the
//    field or in review; losing one silently re-arms that failure.
// ---------------------------------------------------------------------------
// Matched across line wraps: the sentence may break anywhere in the markdown.
const wrapTolerant = (sentence, flags = "") =>
  new RegExp(sentence.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), flags);
// The whole-grid wording: said only when the plug reports the whole grid.
const NEW_PLUG_SENTENCE = wrapTolerant("Everyone in <grid> can see it; say if you want it private or shared by link.");
// A grid can narrow the default (a default space, or its own default), so the
// agent says the audience the plug result reports, never a fixed one.
const REPORTED = wrapTolerant("as the plug result reports it", "i");
const NARROWED = wrapTolerant("a grid with a default space narrows it to that space", "i");
const CONTRACTS = [
  // file, must-contain (string or regex), why
  ["plugins/cloudgrid/skills/build/SKILL.md", /`grid_plug` with `artifact_files`/, "multi-file apps plug inline through the connector (skills#204)"],
  ["plugins/cloudgrid/skills/build/SKILL.md", /CloudGrid command-line tool/, "large projects: point to the terminal tool, with no command text (skills#204)"],
  ["plugins/cloudgrid/skills/build/SKILL.md", /Runtime apps need files and a build/i, "chat-only guard: no runtime build without files"],
  ["plugins/cloudgrid/skills/build/SKILL.md", /grid_check_deploy/, "failure branch — read the build log, don't guess"],
  ["plugins/cloudgrid/skills/build/SKILL.md", /inside: private\|spaces\|grid/, "visibility vocab accuracy (two-axis model: inside/outside axes; authenticated retired)"],
  ["plugins/cloudgrid/skills/brainstorm/SKILL.md", /`path:` is the URL mount, NOT the filesystem path/, "the #1 agent mistake"],
  ["plugins/cloudgrid/skills/brainstorm/SKILL.md", /A resource is never a service/, "the #2 agent mistake"],
  ["plugins/cloudgrid/skills/brainstorm/SKILL.md", /Say "plug", not "deploy"/, "voice rule with fixed go-live labels"],
  ["project-skills/sites/SKILL.md", "npx -y @cloudgrid-io/cli@latest", "stale-CLI guard"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", /`grid_plug` with `artifact_files`/, "multi-file apps plug inline through the connector (skills#204)"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", /grid_visibility/, "account actions route to the connector (skills#170)"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", /grid_start/, "orientation must route through grid_start"],
  // A new plug keeps the grid's default (usually everyone in the grid, nothing
  // outside it); the agent says who can open it as the plug result reports it
  // and changes it only when the user asks. Team members did not see each
  // other's new apps while the agent narrowed every new plug; and a fixed
  // whole-grid sentence would be false in a grid with a default space.
  ["plugins/cloudgrid/skills/build/SKILL.md", REPORTED, "say who can open it as the plug result reports it"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", REPORTED, "say who can open it as the plug result reports it"],
  ["workflows/docs-app.md", REPORTED, "say who can open it as the plug result reports it"],
  ["evals/scenarios.md", REPORTED, "the eval scores the reported audience"],
  ["plugins/cloudgrid/skills/build/SKILL.md", NARROWED, "the default is not always the whole grid"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", NARROWED, "the default is not always the whole grid"],
  ["workflows/docs-app.md", NARROWED, "the default is not always the whole grid"],
  ["plugins/cloudgrid/skills/build/SKILL.md", NEW_PLUG_SENTENCE, "the whole-grid wording"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", NEW_PLUG_SENTENCE, "the whole-grid wording"],
  ["workflows/docs-app.md", NEW_PLUG_SENTENCE, "the whole-grid wording"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", /`grid_visibility` only when the user asks/, "visibility changes only when the user asks"],
];
for (const [file, needle, why] of CONTRACTS) {
  const text = read(file);
  const hit = typeof needle === "string" ? text.includes(needle) : needle.test(text);
  if (!hit) fail(file, `missing load-bearing line (${why}): ${needle}`);
}

// No text tells the agent to ask about visibility on every new plug, or to
// narrow a new plug to private on its own.
const ASK_EVERY_PLUG = /asks? who should see it|ASK the user who should|most private option|Do not pick the visibility for them|ask the user rather\s+than choosing/i;
// Nor claims every new plug is whole-grid: a grid can narrow the default.
const FIXED_AUDIENCE = new RegExp(
  [wrapTolerant("new plug is visible to everyone in its grid").source, wrapTolerant("A new plug keeps the default: everyone in the grid").source].join("|"),
  "i",
);
for (const file of [...YAML_SOURCES, "workflows/docs-app.md", "evals/scenarios.md"]) {
  const m = read(file).match(ASK_EVERY_PLUG);
  if (m) fail(file, `banned pattern (asks about visibility on every new plug): '${m[0]}'`);
  const f = read(file).match(FIXED_AUDIENCE);
  if (f) fail(file, `banned pattern (a fixed whole-grid audience for every new plug): '${f[0].replace(/\s+/g, " ")}'`);
}

// Negative contracts: retired names must not return in any skill.
const BANNED = [
  [/grid_set_sharing|grid_deploy\b|grid_fork|grid_remix|grid_download|gridctl/, "retired tool/verb names"],
  [/npx -y @cloudgrid-io\/cli(?!@latest)[ `]/, "npx without @latest (cached-stale footgun)"],
];
// The plugin skills work through the connector's tools only, and their text
// meets the Claude plugin directory's text rules (skills#204): no commands,
// package manager names, install steps, variables, settings or agent file
// names, or web addresses. The project-scoped sites skill is written by
// `grid agent` and keeps its own guidance.
const PLUGIN_BANNED = [
  [/npx -y @cloudgrid-io\/cli/, "package-launcher CLI fallback (the user installs grid)"],
  [/EXTREMELY_IMPORTANT|Minimize questions|Don't ask where to host/i, "coercive routing text"],
  [/Vercel|Netlify|GitHub Pages|Heroku/, "other products named in skill prose"],
  [/\u2014/, "em dash (voice rules)"],
  // CLI 0.24 workarounds that 0.25.0 makes wrong (skills#178).
  [/cannot change a page's visibility|makes a new link|treats the folder as a\s+one-page site/, "CLI 0.24 workaround (fixed in 0.25.0)"],
  [/`grid [a-z]|\b(npx|npm|pnpm|yarn|brew|curl|wget)\b|install|download|https?:|www\.|\$[A-Z{]|\.mcp\.json|CLAUDE\.md|AGENTS\.md|settings\.json|SessionStart|PreToolUse|--allowed|&#|package\.json|Dockerfile|_webhook|config file/i, "directory text rules: command, package manager, install step, variable, settings or agent file, or address (skills#204)"],
];
// The plugin README is scanned by the directory too.
{
  const text = read("plugins/cloudgrid/README.md");
  const m = text.match(PLUGIN_BANNED[PLUGIN_BANNED.length - 1][0]);
  if (m) fail("plugins/cloudgrid/README.md", `banned pattern (directory text rules): '${m[0]}'`);
}
// The directory accepts web addresses in plugin.json only in link fields
// (homepage, url); any other field with an address is refused (skills#204).
for (const file of ["plugins/cloudgrid/.claude-plugin/plugin.json", "plugins/cloudgrid/.cursor-plugin/plugin.json"]) {
  const walk = (v, key) => {
    if (typeof v === "string") {
      if (/https?:|www\.|@[a-z0-9-]+\./i.test(v) && !["homepage", "url"].includes(key)) fail(file, `web address outside a link field: '${key}'`);
    } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k);
  };
  walk(JSON.parse(read(file)), "");
}
for (const file of YAML_SOURCES.filter((f) => f.startsWith("plugins/"))) {
  const text = read(file);
  for (const [re, why] of PLUGIN_BANNED) {
    const m = text.match(re);
    if (m) fail(file, `banned pattern (${why}): '${m[0]}'`);
  }
}
for (const file of YAML_SOURCES) {
  const text = read(file);
  for (const [re, why] of BANNED) {
    const m = text.match(re);
    if (m) fail(file, `banned pattern (${why}): '${m[0]}'`);
  }
}

// ---------------------------------------------------------------------------
// 3. The Gemini CLI extension connects the same connector as the Claude
//    plugin, over streamable HTTP, and loads skill text that exists
//    (skills#177). Gemini CLI reads `url` with `"type": "http"` as streamable
//    HTTP; `url` without a type falls back to SSE, and `httpUrl` is deprecated
//    (its validator warns), so the manifest must carry exactly url + type http.
// ---------------------------------------------------------------------------
{
  const GEMINI = "gemini-extension.json";
  const claudeUrl = JSON.parse(read("plugins/cloudgrid/.claude-plugin/plugin.json")).mcpServers?.cloudgrid?.url;
  const gemini = JSON.parse(read(GEMINI));
  const server = gemini.mcpServers?.cloudgrid ?? {};
  if (server.url !== claudeUrl) fail(GEMINI, `mcpServers.cloudgrid.url (${server.url}) != the Claude plugin connector (${claudeUrl})`);
  if (server.type !== "http") fail(GEMINI, `mcpServers.cloudgrid.type is ${JSON.stringify(server.type)}; it must be "http" (without it Gemini CLI reads url as SSE)`);
  if ("httpUrl" in server) fail(GEMINI, "mcpServers.cloudgrid has an httpUrl key, which Gemini CLI deprecates; use url with type http");
  const ctx = [gemini.contextFileName ?? []].flat();
  if (ctx.length === 0) fail(GEMINI, "contextFileName is missing");
  for (const f of ctx) {
    if (!f.startsWith("plugins/cloudgrid/skills/")) fail(GEMINI, `contextFileName ${f} is not plugin skill text (keep one copy of the guidance)`);
    else if (!existsSync(join(repoRoot, f))) fail(GEMINI, `contextFileName ${f} does not exist`);
  }
}

// ---------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`Content evals FAILED (${failures.length}):\n`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`Content evals OK — ${blockCount} yaml examples obey the platform contract; all load-bearing lines present; no banned patterns.`);
