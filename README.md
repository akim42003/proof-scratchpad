# Proof scratchpad

Work out a proof on a free-form canvas, by hand with a pen or tablet or in
typed LaTeX, and ask Claude for the small parts: an expansion, a
simplification, a check. You choose which work goes onto the sheet, a
numbered, read-only outline of the proof that feeds the objects table, the
graph and Lean. Claude's rewrites are tested at random numbers where possible.

Open `index.html` in a browser for the canvas and sheet. Claude steps and
syncing work when the page runs as a claude.ai artifact; see `CLAUDE.md` for
why, and for the project notes.

To get Claude steps on your own computer with your Claude subscription, sign in
to Claude Code once and run the local server:

    claude auth login
    node server.js

Then open http://127.0.0.1:8765/.

**As an app.** `npm install`, then `npm run app` runs it in its own window, or
`npm run package` builds `dist/Proof Scratchpad-darwin-arm64/Proof Scratchpad.app`
(drag it to Applications). The app starts the server itself, keeps its own
storage apart from your browser, works offline (KaTeX and math.js are bundled),
and uses this repo's `projects/`, `lean/` and `mcp.json`, so rebuild it if the
repo moves. Quitting it stops everything it started. File → Open Server Log
shows what the server printed.

Work is kept in **projects**. Pick one from the menu next to the title, or
choose New project… or Rename this project… there. Each project is a folder
under `./projects` with its sheet (`sheet.json`, saved as you type) and its
own context files (`context/`). To keep the projects somewhere else, for
example next to your thesis:

    PROJECTS_DIR=~/thesis/scratchpad node server.js

Reference material for a project (papers, earlier chapters, your own lemmas)
goes in its context folder. Open **Context** in the header and drop PDFs or
.tex files on the page, or paste LaTeX there, or put files in
`projects/<name>/context/` yourself. Claude reads the files that bear on each
step before answering. Deleting a project means deleting its folder.

Opened straight from disk (no server), the page keeps one sheet in the browser.

**Other models.** **Model** in the header switches the steps from Claude to a
model on an Ollama server or any OpenAI-compatible server (llama.cpp, vLLM,
LM Studio, …) at any address, for example `http://127.0.0.1:11434` or
`http://192.168.1.20:8080`. Load list fetches the server's models. With
another model, the project's context files go into the prompt: text files as
they are, and PDFs as text extracted with `pypdf` (run through `uv`, which must
be installed; without it PDFs are only named). That suits what a small local
model is good for: granular steps like expanding or factoring, using the
definitions in your files.

Tools for those models come from MCP servers, configured the way Claude Desktop
does it. Copy `mcp.example.json` to `mcp.json` (git-ignored, since it may hold
keys) and edit it. The example has Brave web search (needs a free Brave Search
API key) and page fetching. Restart the server; the Model dialog lists the tools it found and can
turn them off. Only stdio servers (`command`, `args`, `env`) are supported.
The model decides whether to use a tool, and small models often do not:
qwen2.5 (7B) never called one in testing. Models trained for tool use
(qwen3, llama3.1 and up) are the ones to try.

**Lean.** With a Lean + Mathlib workspace in `lean/` (see below), **Lean** in
the header opens its own page (`#lean`) that formalizes the sheet: Claude
writes a theorem with one step per sheet line, compiling against Mathlib until
it checks, and the server compiles the result again so the verdict (proved,
some steps `sorry`, or errors) is Lean's. The page lists the sheet's lines
with a badge each, next to the Lean file. The file is
`projects/<name>/formal/main.lean`; edit it in your editor and press
**Check again**. Always read the theorem statement: it is what Lean cannot
check for you. Setting up the workspace (about 7.5 GB):

    mkdir lean && cd lean
    lake +leanprover-community/mathlib4:lean-toolchain init Proofpad math
    printf '#!/bin/sh\ncd "$(dirname "$0")" && exec lake env lean "$@"\n' > check.sh && chmod +x check.sh

**The sheet** is read-only. Lines get there from the canvas (below), and here
you only curate: hover a line to move it up or down, take it off the sheet
(its work stays on the canvas), or jump to its work on the canvas. A line made
from a typed block follows that block when you edit it. A line written out
from handwriting says so when that handwriting changes, and offers
**Re-read**. Projects from before this change that had set-aside attempts show
a bar that moves them onto the canvas.

**Objects** in the header opens the object table beside the sheet: what the
proof names and comes back to. That covers the givens, what is to be shown,
what it defines, the constants it chooses (ε, δ, N), the bounds it proves along
the way, and the theorems it uses. Claude fills the table in as you go. A step
Claude writes brings its own updates, and a line you write is read a few
seconds after you stop typing (on the fast model). When a line changes an
object, for example by tightening δ, that becomes part of the object's history.
It does not create a new object. Each object links to the lines that introduced
and changed it. The table is read-only: to change an object, change the work
on the canvas. **Rebuild** reads the whole sheet again.

**Scratch** is the working page, and the only place you write: an unbounded canvas where you write with the
pen and type LaTeX anywhere (Text tool, click and type), in any order. Ask
Claude in the box at the bottom. It looks at what is on screen, or at what you
selected with the Select tool, and answers on the canvas itself: short LaTeX
blocks placed beside your work, and circles and arrows in its own color. Any
explanation goes to the **Chat** panel, not the canvas, and if a request can't
be answered briefly Claude asks you a question instead of guessing. A rewrite
Claude writes is checked at random numbers, shown under the block. You can
move, edit or delete anything it writes. To put work on the sheet, drag a box
around it with Select and press **Add to sheet**: typed blocks go as they are,
and Claude writes handwriting out exactly as written. Work on one row becomes
one line, so handwritten `U_1U_1^T =` with Claude's answer next to it is a
single line, tagged **You + Claude**. Ask Claude to finish something that ends
in "=" and it writes just the right side, on that line. Undo with ⌘Z. Space +
drag or two-finger scroll pans, and ⌘ + scroll zooms. Questions about
handwriting need `node server.js`, since Claude reads it as a picture (cropped
to the work and at most 1000 px a side); questions about typed work only are
sent as text.

**Graph** shows the objects as boxes on a canvas. An arrow means "built from"
and is labelled with the line where that happened; arrows from theorems are
dashed. Drag boxes to place them; the links come from the sheet. Scroll or drag to pan; pinch, or
Ctrl/⌘ + scroll, to zoom. Double-click a box to find it in the table and on the
sheet. ⌘-click the Graph link to keep it open in its own tab next to the sheet.
