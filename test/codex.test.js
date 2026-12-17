// Exercise the HTTP contract without a real subscription or Lean installation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');

test('Codex uses ChatGPT for image prompts and Lean', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'scratch-test-'));
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), data, {mode: 0o700});
  fs.mkdirSync(path.join(dir, 'Proof'));
  write('lakefile.toml', '');
  write('check.sh', '#!/bin/sh\nexit 0\n');
  write('codex', `#!/bin/sh
set -eu
test -z "\${OPENAI_API_KEY:-}\${CODEX_API_KEY:-}"
if [ "$1" = login ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi
test "$1" = exec
cat > /dev/null
case "$*" in
  *workspace-write*) echo 'theorem sheet : True := by trivial' > main.lean ;;
  *read-only*) while [ "$1" != --image ]; do shift; done
    test "$(cat "$2")" = ink; echo "$2" > "\${PROJECTS_DIR}/attachment" ;;
  *) exit 1 ;;
esac
echo '{"type":"item.completed","item":{"type":"agent_message","phase":"commentary","text":"thinking"}}'
echo '{"type":"item.completed","item":{"type":"agent_message","phase":"final_answer","text":"NOTE: OK"}}'
`);
  const port = 20000 + process.pid % 20000;
  const server = spawn(process.execPath, [path.resolve(__dirname, '../server.js')], {
    env: {...process.env, PORT: port, PROJECTS_DIR: dir, LEAN_DIR: dir, PATH: dir + ':' + process.env.PATH,
      OPENAI_API_KEY: 'ignored', CODEX_API_KEY: 'ignored'}
  });
  t.after(() => { server.kill(); fs.rmSync(dir, {recursive: true, force: true}); });
  server.stderr.pipe(process.stderr);
  await once(server.stdout, 'data', {signal: AbortSignal.timeout(3000)});
  async function post(route, body) {
    const res = await fetch('http://127.0.0.1:' + port + '/api/' + route, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
    });
    assert.equal(res.status, 200);
    return JSON.parse((await res.text()).trim().split('\n').at(-1));
  }
  const request = {backend: {kind: 'codex'}, prompt: 'test', images: [{type: 'image/png', data: 'aW5r'}]};
  assert.equal((await post('sample', request)).text, 'NOTE: OK');
  assert.equal(fs.existsSync(fs.readFileSync(path.join(dir, 'attachment'), 'utf8').trim()), false);
  const lean = await post('projects/Proof/lean', {backend: 'codex', lines: [{k: 1, tex: 'True'}]});
  assert.equal(lean.result.note, 'OK');
  assert.equal(lean.result.status, 'proved');
  write('check.sh', '#!/bin/sh\nexit 1\n');
  assert.equal((await post('projects/Proof/lean?check=1', {})).status, 'error');
  write('codex', '#!/bin/sh\necho "Logged in using an API key"\n');
  assert.match((await post('sample', request)).message, /codex login/);
});
