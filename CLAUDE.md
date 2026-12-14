# Proof scratchpad

A shared math scratch sheet. The person types LaTeX on numbered lines, each line
compiles live with KaTeX, and Claude writes or checks the next step on request.
Every step Claude writes is tested numerically with math.js where possible.

This file is the handoff from the claude.ai chat where the prototype was built.
It replaces the chat history: a new session needs nothing else.

## Where it came from

The person does proofs by hand on an iPad and wants to check an expansion or
identity without typing a full prompt. The long-term goal is a workspace where
they handwrite and Claude fills in the next line. Handwriting recognition was
set aside; version 1 is typed LaTeX.

## Layout

- `index.html`: the whole app in one self-contained file (markup, CSS, script).
- `app/`: the Electron app. `main.js` starts `server.js` (Electron's binary run
  as Node, in its own process group so quitting kills claude, Lean and MCP
  children), takes PATH from the login shell (Dock launches get a bare PATH),
  uses port 8766 (8765 stays free for `node server.js`), and opens one window.
  `package.js` writes `app/paths.json` (the repo's projects/, lean/, mcp.json,
  git-ignored) and runs @electron/packager with `asar: false`, ignoring the big
  folders. Server log: ~/Library/Application Support/Proof Scratchpad/server.log.
  The icon is \mathfrak{P} in KaTeX's Fraktur font, cream on the app's ink color:
  `app/icon.png` (1024 px, rendered from HTML) and `app/icon.icns` (via `iconutil`).
  The app and a browser tab on `node server.js` share the projects folder but
  not live sync, so edit a project in one place at a time.
- `server.js`: optional local host. Serves the page, answers Claude requests
  through the Claude Code CLI, and manages the context folder. Node only, no
  dependencies.
- No build step for the page and no automated tests. `package.json` holds
  KaTeX and math.js (served at `/vendor/…` by the server, which rewrites the
  CDN links in the page it serves; the file keeps them for the artifact) and
  Electron for the app. KaTeX 0.16.9 loads from cdnjs, math.js 12.4.1 from jsDelivr.

## The platform dependency (read this first)

The page was written to run as a published claude.ai artifact. It uses three
artifact capabilities through `window.claude.use(name)`:

- `sample`: asks Claude on the viewer's own Claude account. This is the
  "sign in with your Claude account" part. No API key is involved.
- `db`: a realtime document store. Lines live in collection `lines`, one
  document per line: `{pos, tex, by: "you"|"claude", via?, note?, ex?, ck?, rev?, g?, dep?, br?}`.
  Attempts (branches) are documents in the same collection:
  `{kind: "branch", pos: -1, name, from, state: "open"|"dead"|"good"}`.
- `ui`: lets the page draw the share/people controls in its own header.

Outside claude.ai there is no `window.claude`. The page then runs in local
mode: lines are kept in `localStorage`. Opened from disk, the Claude buttons
are disabled.

Served by `server.js` (`node server.js`, then http://127.0.0.1:8765/), the
Claude buttons use the person's Claude subscription. The page finds
`/api/health` and uses `localSample`, which has the same call shape as the
artifact's `sample`. The server pipes each prompt to the Claude Code CLI
(`claude -p`) with no tools, no settings or MCP servers, and a scratch
directory as cwd, and streams the text back as NDJSON. Sign-in is whatever
`claude auth login` set up. The server runs the CLI on purpose: it must never
read the subscription's OAuth token and call the API with it directly, which
the subscription terms do not allow for other apps. Fast maps to
`sonnet`/`low` effort, Careful to `opus`/`high`. The server listens on
127.0.0.1 only and refuses requests whose Host or Origin is not itself, so
other websites cannot spend the subscription.

Other models (server only): the page's Model dialog stores
`{kind: "ollama"|"openai", url, model, key?}` in `localStorage`
(`proofpad.backend`) and sends it with each `/api/sample` request; the server
then calls Ollama's `/api/chat` (with `num_ctx` sized to the prompt, since
Ollama's default window is small) or `/v1/chat/completions`, streams the text
back in the same NDJSON shape, and strips `<think>…</think>` from thinking
models. Context text files (`TEXT_EXT`, up to 60k characters) are put at the
front of the prompt; other files are named only. `POST /api/models` lists a
server's models. Lines written this way carry `via: <model>`, shown as their
tag instead of "Claude". Fast/Careful is hidden, since it picks Claude models.
The numeric checker reads a multi-letter name whose letters are all one-letter
variables as their product (`3xy^2` → `3x*y^2`, split in the text so the power
stays on the last letter), because small models write loose products.

Lean (server only, when `lean/lakefile.toml` exists, or `LEAN_DIR`): `lean/`
is a git-ignored Lake project with Mathlib and `check.sh FILE` (runs
`lake env lean FILE` there). `POST …/<name>/lean?attempt=<id|main>` runs
`claude -p` (Opus, high effort) with only Read/Grep/Glob/Write/Edit and
`Bash(<lean>/check.sh:*)`, cwd `projects/<name>/formal/`, telling it to write
`<attempt>.lean` with a theorem `sheet` stating the sheet's claim and one
`have`/calc step per line marked `-- (k)`, look names up in the Mathlib
source (Mathlib renames often: e.g. `Mathlib.Data.Real.Basic` is now
`Mathlib.Basic.Real.Basic`), and use `sorry` per step rather than weaken the
statement. It streams progress; then `leanResult` compiles the file itself and
reports `proved` / `sorry` / `error` plus per-step status from the `-- (k)`
marks, saved beside the file as `<attempt>.json` (with the sheet lines it was
made from, so badges hide when a line changes). `?check=1` recompiles
without Claude. In the page Lean is its own view (`#lean`, like `#flow`; `setView` switches
sheet / flow / lean): a read-only copy of the attempt with per-line badges
(`leanBadges`) beside the file and compiler messages. A whole-Mathlib import costs ~30 s per compile here; specific
imports ~5 s. Runs stop after 15 minutes.

MCP tools for other models: `mcp.json` (or `MCP_CONFIG`), same `mcpServers`
shape as Claude Desktop, stdio only. `server.js` has a small MCP client
(newline-delimited JSON-RPC: initialize, tools/list, tools/call); servers start
on first use and stay up. `otherSample` offers their tools as functions named
`server__tool` and runs up to 8 rounds of calls, reporting `{step}` lines the
page shows while it waits. Requests that offer tools are not streamed: Ollama
dropped held-back tokens there (`LATEX:` arrived as `LATE`), and qwen2.5 lost
`X:` even unstreamed, so `parseReply` also accepts `LATE` before math. Models
that reject tools are asked again without them. `GET /api/mcp` lists tools and
broken servers for the Model dialog; `backend.tools === false` turns them off.
`fixPaths` repairs file arguments small models garble (a missing leading `/`,
or a bare file name) when they match a context file. PDFs are not a tool: for
other models `inlineContext` puts their text in the prompt (`pdfText`, pypdf via
`uv run --with pypdf`, cached by size and mtime), because a small model reliably
uses text it is given but not a tool it has to decide to call. The PDF MCP
server tried first (`@sylphlab/pdf-reader-mcp` 0.3.23) refused absolute paths
and failed on relative ones under Node 25 ("provide binary data as
`Uint8Array`").
`DEBUG_TOOLS=1 node server.js` logs every tool call and result. Web search
uses Brave's official server (API key): DuckDuckGo's MCP server is blocked by
DuckDuckGo's bot detection, and its Chrome-impersonating backend is a way
around that detection, so it is not used.

Projects (server only): `./projects`, or the folder named by `PROJECTS_DIR`;
git ignores `projects/`. Each project is a folder `<name>/` holding
`sheet.json` (the lines, as the array local mode would keep) and `context/`.
The folder name is the project name, so names are checked to be one safe path
segment (`validName`). On first start with no projects, the server makes
`Untitled`, and when using the default folder it moves an older `./context`
into it. API: `GET/POST /api/projects` (list, newest first / create),
`PATCH /api/projects/<name>` (rename), `GET/PUT …/<name>/sheet` (PUT writes a
temp file then renames), `GET/PUT/DELETE …/<name>/context` (list recursive with
hidden files skipped / save flat names up to 50 MB / delete, paths kept inside
the folder). There is no delete-project endpoint on purpose.

In the page, `/api/health` reporting `projects` switches local mode to the
project in `?p=` (else the newest): `startProject` loads its sheet, and
`saveLocal` then writes the whole sheet with `putSheet` (debounced, one request
at a time, a keepalive request on `pagehide`). If the sheet cannot be loaded
the page goes read-only rather than overwrite the file. A sheet saved in the
browser before projects existed is moved, once, into the first empty project
opened (`proofpad.carried`). Switching projects reloads the page with another
`?p=`. Tabs on the same project sync through a `BroadcastChannel`.

When a project's context folder has files, `sample` (which gets the project
name) runs the CLI with only the Read tool, cwd set to that folder, and a
PROJECT FILES note listing them, so Claude reads what bears on the step (PDFs
included). The stream then also carries `reset` (a new turn after a tool call)
and `read` (file being read, shown in the pending line). Files dropped anywhere
on the page go to the current project's context folder.

The published artifact: https://claude.ai/artifact/R3pwyk58xajFVnuW1dwN54
(slug `c2c05d44-5b5d-46ab-85d8-8c9654d583cf`, declared capabilities
`{sample: {}, db: {}, ui: {claims: "all"}}`).

## How the script is organised (`index.html`)

- Line format: each line's source is LaTeX text mode, as in a document body.
  Math goes in `$…$`, `\(…\)`, `$$…$$`, `\[…\]` or an equation-type
  environment. `parseSource` splits a line into text and math parts; `addText`
  draws text (paragraph breaks, `\\`, `\emph`, `\textbf`, `\textit`, escaped
  `\$ \% \& \# \_ \{ \}`); `renderMath` draws math with KaTeX. Numbered
  environments render unnumbered, since the sheet numbers its own lines.
- `renderTex`: renders a whole line. A long line wraps inside its cell:
  CSS lets KaTeX's chunks wrap, and `breakable()` rewrites `\left…\right`, bare
  `{…}` and `\text{…}` for display so their contents can wrap too. On an
  error (or an unclosed `$`) it keeps the last good render, dimmed, and shows
  the error under the source.
- `numericCheck(a, b)`: evaluates two math.js expressions at 6 positive and 6
  mixed-sign random points. Results: `pass`, `pos` (holds for positive values
  only), `fail` (with a counterexample), `na`. Uses a math.js instance with
  `import`, `evaluate`, `parse`, `simplify`, `derivative` disabled.
- Lines: `makeRow`, `paint`, `activate`, `addLine`, `removeLine`. The toolbar
  (instruction box and Delete line) is one DOM node that moves into the active
  line. There are no preset action or symbol buttons, by request. Claude is
  asked through the instruction box, Ctrl/⌘+Enter (next step) and
  Ctrl/⌘+Shift+Enter (check this line). The instruction box clears after each
  successful reply. A new sheet starts with one blank line, with no example.
- Saving: `touch` debounces, `flush` writes one whole document per line,
  `enqueue` keeps one write at a time per document. `onSnap`/`applyRemote`
  merge remote changes and never overwrite a focused or unsaved field.
- Claude: `buildPrompt` sends the sheet plus a task, and tells Claude to write
  lines in the same text-plus-math format. `asLine` wraps a bare-math reply in
  `\[…\]`. The reply is line-based
  (`LATEX:`, `NOTE:`, `A:`, `B:`, and `VERDICT:` for checks), not JSON, because
  LaTeX backslashes break JSON escaping. `A` and `B` are the math.js
  expressions the page then tests.
- `ck.f` and `rev.f` store the LaTeX a check was made for, so a check is hidden
  once the line is edited.
- Flowchart (`#flow`, the Flowchart/Sheet link in the header): the same lines
  as boxes on a pan-and-zoom canvas. `dep` lists the ids a line follows from;
  without it, a line follows from the non-empty line above. `g` is a box's
  place once dragged; other boxes go under what they follow from (or at the
  top), shifted right past any overlap (`renderFlow`). Linking refuses loops.
  Arrange clears every `g`. `paint` and `detach` call `flowQueue`, which
  re-renders on the next frame while the view is open. Pointer capture
  swallows `dblclick`, so a double tap is detected in the pointer handler.
  The view (pan and zoom) is per browser, in `localStorage`. The prompt marks
  explicit links as `[person; follows from (2), (4)]`.
- Attempts (branches): a line's `br` names the attempt it belongs to (none is
  the main line); an attempt record says which line it starts `from`. The sheet
  shows one path (`pathOf(cur)`): the main line up to the fork on the way, then
  that attempt's lines, and so on; other rows are hidden, so the CSS counter
  numbers the path. `cur` is per viewer in `localStorage`. Split here
  (`splitAt`) moves the rest of the line's own attempt into a new attempt and
  continues fresh; chips under a fork line switch attempts; the bar above the
  sheet renames, marks (Open / Dead end / Works), promotes (`promote` swaps an
  attempt with the lines it replaced) or deletes an attempt and its
  sub-attempts. A line where attempts start cannot be deleted. `addLine`
  gives a new line the attempt of the line after it on screen, else `cur`.
  Claude gets the shown path as SHEET plus up to 4 set-aside attempts from
  lines above the anchor under OTHER ATTEMPTS. The flowchart shows every
  attempt, numbers each line along its own path, and fades dead ends.
- Local mode stores each line's id with it, so links survive a reload. Changes
  made in another tab (for example the flowchart open in its own tab) are
  merged by `mergeSaved`: through a `storage` listener for the browser sheet,
  and through a `BroadcastChannel` for a project.

## Known gaps and next steps

1. Handwriting: a pen area whose strokes Claude reads into LaTeX. In the
   artifact this needs `sample` declared with `images: true`.
2. The sheet is a vertical list of lines, not a free-form canvas.
3. The numeric check trusts that `A`/`B` match the displayed LaTeX. A
   LaTeX-to-math.js converter would close that gap.
4. Projects exist only with server.js; the artifact and the page opened from disk keep one sheet. No history or undo inside the app.
5. Sums, integrals, limits and derivatives are not numerically checked.
