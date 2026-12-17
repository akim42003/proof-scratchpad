const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn, spawnSync} = require('node:child_process');
const {once} = require('node:events');

test('Typst previews reject scripts and render math as SVG', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'typst-test-'));
  const port = 40000 + process.pid % 10000;
  const server = spawn(process.execPath, [path.resolve(__dirname, '../server.js')], {
    env: {...process.env, PORT: port, PROJECTS_DIR: dir}
  });
  t.after(() => { server.kill(); fs.rmSync(dir, {recursive: true, force: true}); });
  server.stderr.pipe(process.stderr);
  await once(server.stdout, 'data', {signal: AbortSignal.timeout(3000)});
  const post = source => fetch('http://127.0.0.1:' + port + '/api/typst', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({source})
  });
  assert.equal((await post('#read("file")')).status, 400);
  const res = await post('$ frac(1, 2) $');
  if (spawnSync('typst', ['--version']).error?.code === 'ENOENT') {
    assert.match((await res.json()).error, /Install Typst/);
    return;
  }
  assert.equal(res.status, 200);
  const {image} = await res.json();
  assert.match(image, /^data:image\/svg\+xml;base64,/);
  assert.match(Buffer.from(image.split(',')[1], 'base64').toString(), /<svg/);
  // Inline previews must grow to include marks above and below the baseline.
  async function height(source) {
    const reply = await post(source);
    assert.equal(reply.status, 200);
    const {image} = await reply.json();
    const svg = Buffer.from(image.split(',')[1], 'base64').toString();
    return Number(svg.match(/height="([\d.]+)pt"/)[1]);
  }
  const plain = await height('$x$');
  assert(await height('$x_i$') > plain);
  assert(await height('$x_(i_j)$') > await height('$x_i$'));
  assert(await height('$frac(x_i, y_j)$') > await height('$frac(1, 2)$'));
  assert(await height('gypsum') > await height('mum'));
  assert.equal((await post('$ x')).status, 422);
});
