# Proof scratchpad

Type LaTeX on numbered lines and it compiles as you type. Ask Claude for the
next step, an expansion, a simplification, a factorisation or a check of a
line. Each step Claude writes is tested at random numbers where possible.

Open `index.html` in a browser for the editor and checker. Claude steps and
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
the header opens its own page (`#lean`) that formalizes the attempt you are viewing: Claude
writes a theorem with one step per sheet line, compiling against Mathlib until
it checks, and the server compiles the result again so the verdict (proved,
some steps `sorry`, or errors) is Lean's. The page lists the attempt's lines
with a badge each, next to the Lean file. The file is
`projects/<name>/formal/<attempt>.lean`; edit it in your editor and press
**Check again**. Always read the theorem statement: it is what Lean cannot
check for you. Setting up the workspace (about 7.5 GB):

    mkdir lean && cd lean
    lake +leanprover-community/mathlib4:lean-toolchain init Proofpad math
    printf '#!/bin/sh\ncd "$(dirname "$0")" && exec lake env lean "$@"\n' > check.sh && chmod +x check.sh

**Attempts.** When an approach goes wrong, put the cursor on the last good line
and press **Split here**. The lines below are kept as a separate attempt and
you continue from that line. Chips under the line switch between attempts; the
bar above the sheet renames an attempt, marks it as a dead end or as working,
swaps it back in with **Use this attempt**, or deletes it. Claude works on the
attempt you are viewing and is shown the set-aside ones for reference.

**Flowchart** in the header shows the sheet as boxes on a canvas: drag boxes to
arrange a long argument, drag a box's dot onto another box to say it follows
from it, and click a link to remove it. Scroll or drag to pan; pinch, or
Ctrl/⌘ + scroll, to zoom. Double-click a box to edit that line. ⌘-click the
Flowchart link to keep it open in its own tab next to the sheet.
