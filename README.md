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
another model, text files in the project's context go into the prompt; PDFs
are listed by name only, since a local model cannot open them.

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
