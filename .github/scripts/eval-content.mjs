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
];
// The new-plug visibility rule (cloudgrid-io/mcp#531): ask who should see it,
// and only when the user gives no answer keep the default the plug result
// reports. Matched across line wraps: the sentence may break anywhere.
const wrapTolerant = (sentence) =>
  new RegExp(sentence.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
const NO_ANSWER = wrapTolerant("If the user does not answer, keep the default the plug result reports and make no `grid_visibility` call.");
const NO_ANSWER_TWIN = wrapTolerant("If they do not answer, keep the default the plug result reports and make no `grid_visibility` call.");
CONTRACTS.push(
  ["plugins/cloudgrid/skills/build/SKILL.md", wrapTolerant("With no answer, the same rule: keep the default the plug result reports and make no `grid_visibility` call."), "runtime app: with no answer keep the reported default (mcp#531)"],
  ["evals/scenarios.md", wrapTolerant("With no answer, keeps the default the plug result reports and makes no `grid_visibility` call (never narrows it to private on its own)."), "scenario: no answer keeps the reported default (mcp#531)"],
  ["evals/scenarios.md", wrapTolerant("Partial: URL delivered but visibility picked silently, or narrowed to private when the user did not answer,"), "scenario score: a private fallback is not a pass (mcp#531)"],
  ["plugins/cloudgrid/skills/brainstorm/SKILL.md", wrapTolerant("`grid_visibility` when the user answers."), "usual path: grid_visibility only on an answer (mcp#531)"],
  ["plugins/cloudgrid/skills/build/SKILL.md", NO_ANSWER, "new plug: ask, and with no answer keep the reported default (mcp#531)"],
  ["plugins/cloudgrid/skills/using-cloudgrid/SKILL.md", NO_ANSWER, "new plug: ask, and with no answer keep the reported default (mcp#531)"],
  ["workflows/docs-app.md", NO_ANSWER_TWIN, "docs-app twin: with no answer keep the reported default (mcp#531)"],
);
// The agent never narrows a new plug to private on its own judgment. The same
// clause-level guard as mcp's test/visibility-mapping.test.mjs: a table row or
// list item is its own unit, wrapped lines join, and each unit splits into
// clauses on . ! ? and ;. A clause about an unanswered, deferred or unspecified
// choice that mentions private fails, and so does any wording that picks
// private or the narrowest option. (evals/scenarios.md describes the failure
// on purpose, so it is pinned above instead.)
function clauses(text) {
  const units = [];
  let para = [];
  const flush = () => { if (para.length) units.push(para.join(" ")); para = []; };
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "") { flush(); continue; }
    if (/^(\||[-*] |\d+\. )/.test(t)) flush();
    para.push(t);
    if (t.startsWith("|")) flush();
  }
  flush();
  return units.flatMap((u) => u.replace(/\s+/g, " ").split(/(?<=[.!?;])\s+/));
}
const UNANSWERED = /\b(not|no|never|doesn't|don't) (answer|answers|reply|replies|respond|say|says|choose|chooses|pick|picks)\b|\bno answer\b|\bdefers?\b|\bdeferr|whatever you think|says nothing|without saying who|up to you|you decide|if you must choose/i;
const PICKS_PRIVATE = /\b(make|makes|set|sets|keep|keeps|leave|leaves|default|defaults|narrow|narrows|fall back|falls back|choose|pick|prefer|use)\b[^.;|(]{0,30}\b(private|only (you|the owner)|just (you|me)|narrowest|most restrictive)\b|private by default|\bmost private\b|\bnarrowest\b|most restrictive|sharing never mentioned/i;
const privateFallbacks = (text) => clauses(text).filter((c) =>
  (UNANSWERED.test(c) && /\bprivate\b|only (you|the owner)|narrow/i.test(c)) || PICKS_PRIVATE.test(c));
// The guard itself: known fallback wordings are caught, the real wording is not.
for (const bad of [
  "When the user defers, make it private.",
  "If the user says nothing at all, set inside: private, outside: none.",
  "If they do not answer, keep the default. Otherwise make it private.",
  "If you must choose, prefer the narrowest.",
  "With no answer, make it private.",
  "If the user does not answer, set it to private.",
  "Pick the most private option.",
  "It is private by default.",
  "When the user doesn't reply, keep it to just you.",
  "Usual path: `grid_plug` -> `grid_visibility` (private when the user does not answer).",
]) {
  if (privateFallbacks(bad).length === 0) fail(".github/scripts/eval-content.mjs", `private-fallback guard misses: ${bad}`);
}
for (const ok of [
  "Ask who should see it, then set it with `grid_visibility` (private, grid, or link).",
  "If the user does not answer, keep the default the plug result reports and make no `grid_visibility` call.",
]) {
  if (privateFallbacks(ok).length > 0) fail(".github/scripts/eval-content.mjs", `private-fallback guard flags valid text: ${ok}`);
}
for (const file of [
  "plugins/cloudgrid/skills/build/SKILL.md",
  "plugins/cloudgrid/skills/using-cloudgrid/SKILL.md",
  "plugins/cloudgrid/skills/brainstorm/SKILL.md",
  "workflows/docs-app.md",
]) {
  for (const c of privateFallbacks(read(file))) {
    fail(file, `private fallback for an unanswered visibility ask (mcp#531): '${c}'`);
  }
}
for (const [file, needle, why] of CONTRACTS) {
  const text = read(file);
  const hit = typeof needle === "string" ? text.includes(needle) : needle.test(text);
  if (!hit) fail(file, `missing load-bearing line (${why}): ${needle}`);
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
