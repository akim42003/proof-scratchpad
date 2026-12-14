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
- `test/smoke.js`: Playwright smoke test with Claude and storage stubbed.
- No build step. KaTeX 0.16.9 loads from cdnjs, math.js 12.4.1 from jsDelivr.

## The platform dependency (read this first)

The page was written to run as a published claude.ai artifact. It uses three
artifact capabilities through `window.claude.use(name)`:

- `sample`: asks Claude on the viewer's own Claude account. This is the
  "sign in with your Claude account" part. No API key is involved.
- `db`: a realtime document store. Lines live in collection `lines`, one
  document per line: `{pos, tex, by: "you"|"claude", note?, ex?, ck?, rev?}`.
- `ui`: lets the page draw the share/people controls in its own header.

Outside claude.ai there is no `window.claude`. The page then runs in local
mode: lines are kept in `localStorage`, and the Claude buttons are disabled.
So opening `index.html` from disk gives live LaTeX and the numeric checker, but
no Claude steps. To get Claude steps in a locally hosted build, `runAct()` needs
a different backend, for example a small server that calls the Anthropic API
with an API key. That is an open design decision, not yet made.

The published artifact: https://claude.ai/artifact/R3pwyk58xajFVnuW1dwN54
(slug `c2c05d44-5b5d-46ab-85d8-8c9654d583cf`, declared capabilities
`{sample: {}, db: {}, ui: {claims: "all"}}`).

## How the script is organised (`index.html`)

- `renderTex`: KaTeX render. On a parse error it keeps the last good render,
  dimmed, and shows the error under the source.
- `numericCheck(a, b)`: evaluates two math.js expressions at 6 positive and 6
  mixed-sign random points. Results: `pass`, `pos` (holds for positive values
  only), `fail` (with a counterexample), `na`. Uses a math.js instance with
  `import`, `evaluate`, `parse`, `simplify`, `derivative` disabled.
- Lines: `makeRow`, `paint`, `activate`, `addLine`, `removeLine`. The toolbar
  is one DOM node that moves into the active line.
- Saving: `touch` debounces, `flush` writes one whole document per line,
  `enqueue` keeps one write at a time per document. `onSnap`/`applyRemote`
  merge remote changes and never overwrite a focused or unsaved field.
- Claude: `buildPrompt` sends the sheet plus a task. The reply is line-based
  (`LATEX:`, `NOTE:`, `A:`, `B:`, and `VERDICT:` for checks), not JSON, because
  LaTeX backslashes break JSON escaping. `A` and `B` are the math.js
  expressions the page then tests.
- `ck.f` and `rev.f` store the LaTeX a check was made for, so a check is hidden
  once the line is edited.

## Testing

    npm install
    npx playwright install chromium
    npm test

The test serves KaTeX and math.js from `node_modules`, stubs `window.claude`,
and covers local mode, a fake database, a Claude step, a failed check and
clearing the sheet. It was passing when this file was written. Real Claude
calls and real cross-device sync had not been exercised at handoff.

## Known gaps and next steps

1. Handwriting: a pen area whose strokes Claude reads into LaTeX. In the
   artifact this needs `sample` declared with `images: true`.
2. The sheet is a vertical list of lines, not a free-form canvas.
3. The numeric check trusts that `A`/`B` match the displayed LaTeX. A
   LaTeX-to-math.js converter would close that gap.
4. One sheet only. No named sheets or history.
5. Sums, integrals, limits and derivatives are not numerically checked.
