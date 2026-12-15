# Proof scratchpad

A proof workspace. The person works on a free-form Scratch canvas (handwriting
and typed LaTeX), asks Claude for granular help there, and chooses which work
goes onto the sheet: a read-only, numbered, linear skeleton of the proof that
feeds the object table, the graph and Lean. Claude's rewrites are tested
numerically with math.js where possible.

This file is the handoff from the claude.ai chat where the prototype was built.
It replaces the chat history: a new session needs nothing else.

## Where it came from

The person does proofs by hand on an iPad and wants to check an expansion or
identity without typing a full prompt. The long-term goal is a workspace where
they handwrite and Claude fills in the next line. Handwriting recognition was
set aside at first; version 1 was typed LaTeX. Handwriting came back with a
Wacom tablet, and the canvas became the one place the person writes. The
person's design rules: Claude is a calculator and checker, not the author
(terse, request-scoped answers; words in a side chat); the canvas is the only
place to edit; the sheet only curates (order, what stays) and is what Lean and
the object table read; handwriting is read by Claude, not a separate OCR or
stroke-based recognizer (the person's handwriting is untidy).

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
other websites cannot spend the subscription. A request may carry
`images: [{type: "image/png", data: base64}]` (up to 4; the body limit is
8 MB): the server then runs the CLI with `--input-format stream-json` and
sends one user message with image blocks before the text. That is how
handwriting reaches Claude. Ollama gets them as `images` on the message, and
OpenAI-style servers as `image_url` content parts. Both need a vision model.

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
sheet / flow / lean): a read-only copy of the sheet with per-line badges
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
- Lines (read-only): `makeRow`, `paint`, `addLine`, `removeLine`. A row shows
  its line and, on hover (always on touch), curation tools in `.rtools`: move
  up/down (`moveLine` swaps `pos`), Canvas (`scShowSrc`: selects the line's
  work on the canvas and centres it) and × (take off the sheet; the canvas
  keeps the work). There is no textarea, toolbar, Enter/⌘Enter handling or
  sheet-side Claude step any more; that all happens on the canvas. There are
  no preset action or symbol buttons, by request. Blank lines left by the old
  editor are removed when the sheet opens. Clear sheet removes every line and
  object but not the canvas.
- Line `src`: `{ids, g, sig, ink?}`, the canvas items it was made from. A
  line made only from typed blocks (`isBlockLine`: one block, or a row of
  them) follows them: `srcSync` (queued by `saveSc`/`dropSc`/merges) rebuilds
  it with `rowLine` (`mergeTex` joins a row: all-math pieces into one
  `\[…\]`, else text with inline math; a single block keeps its numeric
  check) and queues an objects read. `both: true` marks a line that is partly
  the person's and partly Claude's, tagged "You + Claude". Lines transcribed
  from handwriting share `g`; when any of their items change (`srcSig`, a
  translation-invariant signature) or vanish, `paintSrc` shows a notice with
  Re-read, which runs `scToSheet(ids, g)` and replaces the group's lines in
  place. Changed ink is not re-read automatically, to avoid a read per stroke.
- Saving: `touch` debounces, `flush` writes one whole document per line,
  `enqueue` keeps one write at a time per document. `onSnap`/`applyRemote`
  merge remote changes and never overwrite a focused or unsaved field.
- Claude: prompts tell Claude to write in the sheet's text-plus-math format.
  `asLine` wraps a bare-math reply in `\[…\]`. Replies are line-based, not
  JSON, because LaTeX backslashes break JSON escaping. `parseReply` reads
  `LATEX:`/`NOTE:`/`A:`/`B:` and object ops; `AB_RULES` describes the math.js
  `A`/`B` pair the page tests. Old lines may still carry `rev` (an earlier
  check), shown read-only with Dismiss.
- `ck.f` and `rev.f` store the LaTeX a check was made for, so a check is hidden
  once the line is edited.
- Objects (the person's design: the proof as objects whose definitions live in a
  table and evolve, not as a chain of lines). Stored in the same collection /
  sheet.json as `{kind: "obj", pos: -1, n, role, sym, hist: [{line, def, why}],
  uses: [{o, at}], by, g?}`. Roles: given, goal, def, choice, theorem, claim.
  `n` is the display key `O<n>`. `hist` is the object's versions: the line
  that introduced it, then each line that changed it (a tightened δ stays one
  object). `uses` are "built from" links, `at` being the line that made the
  link (null when drawn by hand). `objViews(path)` shows each object as the
  current attempt sees it: only entries whose line is on the path, in path
  order, the last one being the current statement; an object with none is
  hidden. Claude keeps the table through line-based ops, fields split by `;;`
  (LaTeX uses `|`): `NEW: O<n> ;; role ;; symbol ;; statement ;; uses … ;; why`,
  `SET: O<n> ;; statement ;; uses … ;; why`, `DROP: O<n>`, `AT: (k)`, or `NONE`,
  parsed by `parseReply` into `ops` and applied by `applyOps` (two passes, so
  a reply can link objects it creates; links that would loop are skipped; a
  NEW theorem whose name is already in the table is reused). Lines that arrive
  on the sheet (or change through `src`) go into `objWait` and are read in one
  request (`pumpObj`, one at a time, Fast tier, prompt from `buildObjPrompt`).
  A line's `ob` is the text it was last read at, so unchanged lines are not
  read again. Every prompt includes the table as OBJECTS. Taking a line off
  calls `forgetLine` (drops its entries and links, and objects only it made).
  The table is read-only (no Add/Edit/Delete): fix the work on the canvas, or
  press Rebuild. Objects with `by: "you"` from the old editor are kept.
  The table is an aside beside the sheet (`#objs`, toggled by Objects, open
  state in `localStorage`; a 300 px column below 1100 px wide, and a drawer
  over the right side, with a close button, below 880 px). `setView` moves the
  same aside into `#fbody` beside the canvas while the graph is shown. Opening
  or closing it rewraps the header, so `placeViews` re-measures where the graph
  and Lean views start.
- Object graph (`#flow`, the Graph/Sheet link in the header): the objects of
  the current attempt as boxes on a pan-and-zoom canvas, arrows for `uses`
  labelled with the line, dashed from theorems. It replaced the earlier
  line-by-line flowchart. A box's `g` is its place once dragged; other boxes go
  under what they are built from (in dependency order), or in the top row,
  shifted right past any overlap (`renderFlow`). Links are Claude's only (no
  drawing or removing them by hand); dragging boxes and Arrange (clears every
  `g`) are layout and stay. `objQueue` re-renders the
  table and `flowQueue` the graph on the next frame. Pointer capture swallows
  `dblclick`, so a double tap is detected in the pointer handler (it calls
  `openObj`). Buttons inside boxes skip the pan/drag handler. The view (pan and
  zoom) is per browser, in `localStorage`. Lines still keep `dep` and `g` from
  the old flowchart; the prompt still marks `dep` as `[person; follows from
  (2), (4)]`, though nothing in the page sets it any more.
- Attempts (branches): retired; the canvas holds alternatives now. The data
  model remains (`br` on lines, `kind: "branch"` records, `pathOf`), but `cur`
  is always `''`, so the sheet shows the main line. A project that still has
  attempts gets a bar (`renderBranchBar`) whose Move to the canvas
  (`attemptsToCanvas`) turns each attempt into a column of typed blocks (a
  title, then its lines) right of the canvas's work, then deletes the
  attempt's lines and records.
- Scratch canvas (`#scratch`, the Scratch link): the person's real working
  space. The sheet is the linear write-up and the graph the summary; this is
  where non-linear work happens. It is one unbounded page per project. Items
  are stored beside the lines as `{kind: "sc", pos: -1, t: "ink", s: [x, y, p,
  …], by}` (one stroke) or `{kind: "sc", t: "tex", x, y, tex, by, via?}` (a
  typed or Claude block), in world pixels, in the `scr` Map. Ink is drawn on a
  canvas layer redrawn per frame (`scDrawInk`, strokes off screen skipped by
  bounding box). Blocks are KaTeX DOM in `#scworld` (transformed), sized
  `max-content` up to 560 px. Tools: pen (the eraser end or side button
  erases), eraser, text (click to type, ⌘Enter or Esc ends), select (box
  select, move, Delete, double-click to edit; a single selected block gets
  Edit / Add to sheet / Delete), hand, and pointer (`none`: a touch-down does
  nothing, so a Wacom pen that clicks with pressure can just move the cursor). Space+drag, two-finger scroll, touch
  and the middle button pan; ⌘/Ctrl+wheel and pinch zoom. Keys (for a tablet's express keys): V pointer, F pen, E
  eraser, T text, S select, H hand, U undo, R redo. Undo/redo (`scSnap`/`scRestore`) keep up to 60 whole-canvas
  snapshots. The prompt box at the bottom calls `scAskClaude`. The region
  (`scRegion`: the selection box, else the selected items plus a margin, else
  the screen minus the prompt strip) is trimmed to its work by `scCrop`, with
  room right and below for the answer. A PNG goes only when the region holds
  the person's ink; otherwise the blocks travel as text in the same pixel
  frame, and then any `sample` can answer (the artifact too). Pictures are at
  most `SC_MAX` (1000) px a side and never enlarged (Claude bills about
  w·h/750 tokens); `inkBoost` thickens strokes when scaled down. Person ink is
  black and Claude's magenta; typed blocks are outlined
  boxes labelled T1… with their LaTeX listed in the prompt, since KaTeX cannot
  be drawn into the canvas. The prompt also carries the sheet, the objects and
  the last 4 exchanges. The person's rule for this project: Claude is a
  calculator and checker, not the author. On the canvas it writes math only
  (at most a two- or three-word label), does exactly what was asked, and adds
  no steps, examples or directions. Words go in `SAY:` (at most 3 sentences),
  shown in the chat panel above the prompt box (`#sclog`, toggled by Chat; the
  history is kept per project in `localStorage`, last 40). A question in words
  gets an answer in the chat with nothing drawn. If the answer would not fit in
  one short block and 3 sentences, or would need an assumption the canvas does
  not show, Claude replies only `ASK:` with a clarifying question; nothing is
  drawn and the chat opens. A long answer is treated as a sign it is jumping
  ahead. Claude replies with `SAY:` (`NOTE:` is also accepted), `BLOCK: x y`
  (block lines follow), `CHECK: A ;; B` after a block that rewrites an
  expression (stored as the block's `ck` with `f` = its text, and shown as the
  usual check pill under it; it travels to the sheet with the block),
  `MARK: x y w h` (circle) and `ARROW: x1 y1 x2 y2`, all in image pixels. `scParse` reads them; blocks are mapped back to world coordinates
  and pushed down or right past anything they would cover (`scPlace`). Marks
  and arrows become Claude-coloured ink. Uses the header's Fast/Careful tier.
  Canvas → sheet is manual, by the person's choice, since the canvas holds
  dead ends: a box selection holding work gets a bar with Add to sheet /
  Delete (`#scselbar`, screen pixels), and a single block's bar has Add to
  sheet too. `scRows` groups the selection into rows (an item joins the row
  its vertical middle falls in; Claude's marks left out), each sorted left to
  right; one row is one sheet line. This is how a handwritten `U_1U_1^T =`
  and Claude's block after it become a single line. `scToSheet` turns a
  typed-only selection into one linked line per row with no Claude call
  (blocks already on the sheet are skipped). With the person's ink in the
  selection it sends a PNG of only the selected items (Fast) plus the rows as
  text, and asks for a faithful transcription as `LINE [rows]: …` lines (one
  per row; a block that repeats the written left side is not repeated) plus a
  `NOTE:` on doubtful marks. Each line links to its rows' items; Re-read
  redoes the whole group `g`. Ink already on the sheet is refused with a
  pointer to Re-read. The canvas prompt tells Claude to put a completion of
  something ending in "=" on that line, just right of it, without the left
  side.
  `scSheetAppend` adds the lines after the last non-empty line (or in place of
  a Re-read group) and queues them for one objects read, so the objects table
  and the graph pick them up. Merges from elsewhere leave alone the
  block being typed and items being drawn or dragged (`scBusyIds`).
- Local mode stores each line's id with it, so links survive a reload. Changes
  made in another tab (for example the graph open in its own tab) are
  merged by `mergeSaved`: through a `storage` listener for the browser sheet,
  and through a `BroadcastChannel` for a project.

## Known gaps and next steps

1. Reading handwriting works only through server.js. In the artifact it needs
   `sample` declared with `images: true`; typed-only questions work there.
2. Scratch canvas next steps: reading each piece of ink once and reusing the
   text (images only for new or doubtful ink), and Claude answering in
   handwriting-like ink.
3. The numeric check trusts that `A`/`B` match the displayed LaTeX. A
   LaTeX-to-math.js converter would close that gap.
4. Projects exist only with server.js; the artifact and the page opened from disk keep one sheet. Undo exists on the canvas only; the sheet has none.
5. Sums, integrals, limits and derivatives are not numerically checked.
