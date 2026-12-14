// Local host for the proof scratchpad. Serves index.html and answers Claude requests by running
// the Claude Code CLI (`claude -p`), so steps use the Claude subscription you signed in to with
// `claude auth login`. No API key and no dependencies:  node server.js  then open the printed URL.
// Work is kept in projects: one folder each under ./projects (or PROJECTS_DIR), holding the sheet
// (sheet.json) and the project's reference files (context/). When a project's context folder has
// files, Claude may read them with the Read tool while it works on a step.
// Instead of Claude, the page can choose another model: an Ollama server or any OpenAI-compatible
// server, at any address. This server makes those calls too, so the browser needs no CORS access.
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

const PORT = +process.env.PORT || 8765;
const PAGE = path.join(__dirname, 'index.html');
const PROJECTS_DIR = path.resolve(process.env.PROJECTS_DIR || path.join(__dirname, 'projects'));
const TIERS = {quick: ['--model', 'sonnet', '--effort', 'low'], default: ['--model', 'opus', '--effort', 'high']};
const SYSTEM = 'Reply exactly in the format the message asks for, with nothing before or after it.';

// Only this server's own page may call it: a request from any other site, or through a
// rebound DNS name, would otherwise spend the subscription.
function sameOrigin(req) {
  const host = req.headers.host;
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return false;
  return !req.headers.origin || req.headers.origin === `http://${host}`;
}

/* ---------- projects ---------- */
// A project name is its folder name, so it must be a safe single path segment.
const validName = n => typeof n === 'string' && n === n.trim() && /^[^/\\\0<>:"|?*]{1,60}$/.test(n) && !n.startsWith('.');
function projectDir(name) {
  if (!validName(name)) return null;
  const dir = path.join(PROJECTS_DIR, name);
  return path.dirname(dir) === PROJECTS_DIR && fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? dir : null;
}
function createProject(name) {
  fs.mkdirSync(path.join(PROJECTS_DIR, name, 'context'), {recursive: true});
  const sheet = path.join(PROJECTS_DIR, name, 'sheet.json');
  if (!fs.existsSync(sheet)) fs.writeFileSync(sheet, '[]\n');
}
function listProjects() {
  let entries = [];
  try { entries = fs.readdirSync(PROJECTS_DIR, {withFileTypes: true}); } catch (e) {}
  return entries.filter(d => d.isDirectory() && validName(d.name)).map(d => {
    const dir = path.join(PROJECTS_DIR, d.name);
    let mtime = 0;
    try { mtime = fs.statSync(path.join(dir, 'sheet.json')).mtimeMs; } catch (e) { try { mtime = fs.statSync(dir).mtimeMs; } catch (e2) {} }
    return {name: d.name, mtime};
  }).sort((a, b) => b.mtime - a.mtime);
}
// First run: make the projects folder, and carry an older single ./context folder into a first project.
function setUp() {
  fs.mkdirSync(PROJECTS_DIR, {recursive: true});
  if (listProjects().length) return;
  const old = path.join(__dirname, 'context'), first = path.join(PROJECTS_DIR, 'Untitled');
  fs.mkdirSync(first, {recursive: true});
  // Only the default projects folder takes over ./context; a PROJECTS_DIR elsewhere leaves it alone.
  if (!process.env.PROJECTS_DIR && fs.existsSync(old) && fs.statSync(old).isDirectory()) {
    try { fs.renameSync(old, path.join(first, 'context')); console.log(`Moved ${old} into ${first}`); } catch (e) { console.log(`Could not move ${old}: ${e.message}`); }
  }
  createProject('Untitled');
}

// Files in a project's context folder, as paths relative to it. Hidden files and dependency folders are skipped.
function listContext(ctx) {
  const out = [];
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, {withFileTypes: true}); } catch (e) { return; }
    for (const d of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= 300 || d.name.startsWith('.') || d.name === 'node_modules') continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory() && depth < 4) walk(full, depth + 1);
      else if (d.isFile()) { try { out.push({name: path.relative(ctx, full), size: fs.statSync(full).size}); } catch (e) {} }
    }
  };
  walk(ctx, 0);
  return out;
}
// Resolves a name from the page to a path inside a context folder, or null.
function contextPath(ctx, name, flat) {
  if (typeof name !== 'string' || !name) return null;
  if (flat) name = path.basename(name).replace(/[^\w.\- ()+,]/g, '_');
  const full = path.resolve(ctx, name);
  if (!full.startsWith(ctx + path.sep) || path.basename(full).startsWith('.')) return null;
  return full;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
const json = (res, code, data) => res.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}).end(JSON.stringify(data));

/* ---------- Claude ---------- */
function errorCode(text) {
  if (/not logged in|log ?in|authenticat|oauth|credential/i.test(text)) return 'not_logged_in';
  if (/rate.?limit|usage limit|limit reached|overloaded/i.test(text)) return 'rate_limited';
  if (/prompt is too long|context/i.test(text)) return 'prompt_too_large';
  return 'failed';
}

function sample(req, res, prompt, tier, project) {
  res.writeHead(200, {'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store'});
  const send = o => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
  const dir = projectDir(project), ctx = dir && path.join(dir, 'context');
  const files = ctx ? listContext(ctx) : [];
  if (files.length) prompt += `\n\nPROJECT FILES\nThe person keeps reference material for this project in the current directory: ${files.slice(0, 100).map(f => f.name).join(', ')}. Before answering, read the files that bear on the task (PDFs can be read directly; read only the pages you need) and follow their definitions, notation and earlier results. Your final reply must still be exactly in the form asked for above, with nothing else.`;
  const tools = files.length ? ['--tools', 'Read', '--allowedTools', 'Read'] : ['--tools', ''];
  const args = ['-p', ...(TIERS[tier] || TIERS.default), ...tools, '--setting-sources', '', '--strict-mcp-config',
    '--disable-slash-commands', '--no-session-persistence', '--system-prompt', SYSTEM,
    '--output-format', 'stream-json', '--include-partial-messages', '--verbose'];
  // With no context files, a scratch directory as cwd keeps this repo and its CLAUDE.md out of the prompt.
  const child = spawn('claude', args, {cwd: files.length ? ctx : os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe']});
  let buf = '', text = '', stderr = '', finished = false, limited = false;
  const finish = o => { if (finished) return; finished = true; send(o); res.end(); };
  child.on('error', e => finish(e.code === 'ENOENT' ? {error: 'not_installed'} : {error: 'failed', message: e.message}));
  child.stderr.on('data', c => { stderr += c; });
  child.stdout.on('data', c => {
    buf += c;
    for (let k; (k = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, k); buf = buf.slice(k + 1);
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      const ev = m.type === 'stream_event' && m.event;
      if (ev && ev.type === 'message_start') { text = ''; send({reset: true}); }  // a new turn after reading files
      else if (ev && ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { text += ev.delta.text; send({t: ev.delta.text}); }
      else if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
        for (const c of m.message.content) if (c.type === 'tool_use' && c.input && c.input.file_path) send({read: path.relative(ctx, c.input.file_path)});
      }
      else if (m.type === 'rate_limit_event' && m.rate_limit_info && m.rate_limit_info.status === 'rejected') limited = true;
      else if (m.type === 'result') {
        if (m.is_error) finish(limited ? {error: 'rate_limited', reason: 'usage_limit'} : {error: errorCode(String(m.result || '')), message: String(m.result || '').slice(0, 300)});
        else finish({done: true, text: typeof m.result === 'string' ? m.result : text, truncated: m.stop_reason === 'max_tokens'});
      }
    }
  });
  child.on('close', code => finish(limited ? {error: 'rate_limited', reason: 'usage_limit'}
    : {error: errorCode(stderr), message: (stderr.trim() || 'claude exited with code ' + code).slice(0, 300)}));
  res.on('close', () => { if (!finished) child.kill(); });  // the page pressed Stop
  child.stdin.end(prompt);
}

/* ---------- other models: Ollama or OpenAI-compatible ---------- */
// Text files from the context folder go into the prompt (a local model cannot open files itself).
const TEXT_EXT = /\.(tex|txt|md|markdown|bib|sty|cls|lean|v|thy|org|rst|json|csv)$/i;
function inlineContext(ctx) {
  const files = ctx ? listContext(ctx) : [];
  if (!files.length) return '';
  let budget = 60000, out = '';
  const skipped = [];
  for (const f of files) {
    if (!TEXT_EXT.test(f.name) || budget <= 0) { skipped.push(f.name); continue; }
    let t = ''; try { t = fs.readFileSync(path.join(ctx, f.name), 'utf8'); } catch (e) { skipped.push(f.name); continue; }
    if (t.length > budget) t = t.slice(0, budget) + '\n[… cut here …]';
    budget -= t.length; out += `--- ${f.name} ---\n${t}\n`;
  }
  return `PROJECT FILES\nReference material for this project. Use its definitions, notation and earlier results where they bear on the task.\n${out}` +
    (skipped.length ? `(Not included here: ${skipped.slice(0, 40).join(', ')}.)\n` : '') + '\n';
}
function baseUrl(u) {
  let url; try { url = new URL(String(u).trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  return url.href.replace(/\/+$/, '').replace(/\/(v1|api)$/, '');
}
const authHeaders = b => Object.assign({'Content-Type': 'application/json'}, b.key ? {Authorization: 'Bearer ' + b.key} : {});
// Thinking models (deepseek-r1, qwen3, …) write <think>…</think> before the answer; that part is not the reply.
const visible = raw => raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/^\s+/, '');

async function otherSample(req, res, prompt, b, project) {
  res.writeHead(200, {'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store'});
  const send = o => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
  const finish = o => { send(o); res.end(); };
  const base = baseUrl(b.url);
  if (!base || !b.model) { finish({error: 'backend_error', message: 'Set a server address and a model in Model settings.'}); return; }
  const dir = projectDir(project);
  prompt = inlineContext(dir && path.join(dir, 'context')) + prompt;
  const messages = [{role: 'system', content: SYSTEM}, {role: 'user', content: prompt}];
  const ollama = b.kind === 'ollama';
  // Ollama's default context window is small; size it to the prompt (about 3 characters a token).
  const numCtx = Math.min(32768, Math.max(8192, Math.ceil(prompt.length / 3 / 1024) * 1024 + 4096));
  const body = ollama ? {model: b.model, messages, stream: true, options: {num_ctx: numCtx}} : {model: b.model, messages, stream: true};
  const ctl = new AbortController();
  res.on('close', () => ctl.abort());  // the page pressed Stop
  let r;
  try { r = await fetch(base + (ollama ? '/api/chat' : '/v1/chat/completions'), {method: 'POST', headers: authHeaders(b), body: JSON.stringify(body), signal: ctl.signal}); }
  catch (e) { if (!ctl.signal.aborted) finish({error: 'backend_unreachable', message: base}); return; }
  if (!r.ok) { const t = await r.text().catch(() => ''); finish({error: 'backend_error', message: `${r.status} ${t.slice(0, 200)}`}); return; }
  let raw = '', sent = 0, buf = '', truncated = false;
  const push = piece => { raw += piece; const v = visible(raw); if (v.length > sent) { send({t: v.slice(sent)}); sent = v.length; } };
  try {
    const dec = new TextDecoder();
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, {stream: true});
      for (let k; (k = buf.indexOf('\n')) >= 0;) {
        let line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
        if (!ollama) { if (!line.startsWith('data:')) continue; line = line.slice(5).trim(); if (line === '[DONE]') continue; }
        if (!line) continue;
        let m; try { m = JSON.parse(line); } catch (e) { continue; }
        if (m.error) { finish({error: 'backend_error', message: String(m.error.message || m.error).slice(0, 200)}); return; }
        if (ollama) { if (m.message && m.message.content) push(m.message.content); if (m.done && m.done_reason === 'length') truncated = true; }
        else { const c = m.choices && m.choices[0]; if (c && c.delta && c.delta.content) push(c.delta.content); if (c && c.finish_reason === 'length') truncated = true; }
      }
    }
  } catch (e) { if (ctl.signal.aborted) return; finish({error: 'backend_error', message: e.message}); return; }
  finish({done: true, text: visible(raw), truncated});
}
async function listModels(b) {
  const base = baseUrl(b.url); if (!base) throw new Error('bad address');
  const ollama = b.kind === 'ollama';
  const r = await fetch(base + (ollama ? '/api/tags' : '/v1/models'), {headers: authHeaders(b), signal: AbortSignal.timeout(5000)});
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  return ollama ? (j.models || []).map(m => m.name) : (j.data || []).map(m => m.id);
}

/* ---------- routes ---------- */
async function projectRoute(req, res, url, name, part) {
  const dir = projectDir(name);
  if (!part && req.method === 'PATCH') {  // rename
    if (!dir) { res.writeHead(404).end(); return; }
    let body; try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch (e) { res.writeHead(400).end(); return; }
    const to = body && typeof body.name === 'string' ? body.name.trim() : '';
    if (!validName(to)) { json(res, 400, {error: 'bad_name'}); return; }
    if (to !== name && fs.existsSync(path.join(PROJECTS_DIR, to))) { json(res, 409, {error: 'exists'}); return; }
    try { fs.renameSync(dir, path.join(PROJECTS_DIR, to)); } catch (e) { res.writeHead(500).end(); return; }
    json(res, 200, {name: to}); return;
  }
  if (!dir) { res.writeHead(404).end(); return; }
  if (part === 'sheet') {
    const file = path.join(dir, 'sheet.json');
    if (req.method === 'GET') {
      let lines = [];
      try { lines = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') { res.writeHead(500).end(); return; } }
      json(res, 200, Array.isArray(lines) ? lines : []); return;
    }
    if (req.method === 'PUT') {
      let lines;
      try { lines = JSON.parse((await readBody(req, 8 * 1024 * 1024)).toString('utf8')); } catch (e) { res.writeHead(400).end(); return; }
      if (!Array.isArray(lines)) { res.writeHead(400).end(); return; }
      // Write a temporary file and rename it, so a crash mid-write never leaves half a sheet.
      const tmp = file + '.tmp';
      try { fs.writeFileSync(tmp, JSON.stringify(lines, null, 1) + '\n'); fs.renameSync(tmp, file); } catch (e) { res.writeHead(500).end(); return; }
      res.writeHead(204).end(); return;
    }
  }
  if (part === 'context') {
    const ctx = path.join(dir, 'context');
    fs.mkdirSync(ctx, {recursive: true});
    if (req.method === 'GET') { json(res, 200, {dir: ctx, files: listContext(ctx)}); return; }
    if (req.method === 'PUT') {  // upload or paste: the body is the file, saved at the top of the folder
      const full = contextPath(ctx, url.searchParams.get('name'), true);
      if (!full) { res.writeHead(400).end(); return; }
      let body;
      try { body = await readBody(req, 50 * 1024 * 1024); } catch (e) { res.writeHead(413).end(); return; }
      try { fs.writeFileSync(full, body); } catch (e) { res.writeHead(500).end(); return; }
      res.writeHead(204).end(); return;
    }
    if (req.method === 'DELETE') {
      const full = contextPath(ctx, url.searchParams.get('name'), false);
      if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404).end(); return; }
      try { fs.unlinkSync(full); } catch (e) { res.writeHead(500).end(); return; }
      res.writeHead(204).end(); return;
    }
  }
  res.writeHead(405).end();
}

setUp();
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!sameOrigin(req)) { res.writeHead(403).end(); return; }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
    fs.createReadStream(PAGE).pipe(res); return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') { json(res, 200, {ok: true, projects: true, models: true}); return; }
  if (req.method === 'POST' && url.pathname === '/api/models') {
    let b; try { b = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch (e) { res.writeHead(400).end(); return; }
    try { json(res, 200, {models: await listModels(b || {})}); } catch (e) { json(res, 502, {error: e.message}); }
    return;
  }
  if (url.pathname === '/api/projects') {
    if (req.method === 'GET') { json(res, 200, {dir: PROJECTS_DIR, projects: listProjects()}); return; }
    if (req.method === 'POST') {
      let body; try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch (e) { res.writeHead(400).end(); return; }
      const name = body && typeof body.name === 'string' ? body.name.trim() : '';
      if (!validName(name)) { json(res, 400, {error: 'bad_name'}); return; }
      if (fs.existsSync(path.join(PROJECTS_DIR, name))) { json(res, 409, {error: 'exists'}); return; }
      try { createProject(name); } catch (e) { res.writeHead(500).end(); return; }
      json(res, 201, {name}); return;
    }
  }
  const m = url.pathname.match(/^\/api\/projects\/([^/]+)(?:\/(sheet|context))?$/);
  if (m) { let name; try { name = decodeURIComponent(m[1]); } catch (e) { res.writeHead(400).end(); return; } await projectRoute(req, res, url, name, m[2]); return; }
  if (req.method === 'POST' && url.pathname === '/api/sample') {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) { res.writeHead(415).end(); return; }
    let body;
    try { body = JSON.parse((await readBody(req, 512 * 1024)).toString('utf8')); } catch (e) { res.writeHead(400).end(); return; }
    if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) { res.writeHead(400).end(); return; }
    const b = body.backend;
    if (b && typeof b === 'object' && (b.kind === 'ollama' || b.kind === 'openai')) { otherSample(req, res, body.prompt, b, body.project); return; }
    sample(req, res, body.prompt, body.tier, body.project); return;
  }
  res.writeHead(404).end();
}).listen(PORT, '127.0.0.1', () => console.log(`Proof scratchpad: http://127.0.0.1:${PORT}/\nProjects folder: ${PROJECTS_DIR}`));
