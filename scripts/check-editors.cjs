// Run with Playwright and Chromium installed. Uses a temporary project and
// intercepts all model requests before they reach the local server.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'proof-editor-'));
const port = 20000 + process.pid % 20000;
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, [path.resolve(__dirname, '../server.js')], {
  env: {...process.env, PORT: port, PROJECTS_DIR: dir}
});
server.stderr.pipe(process.stderr);

async function check(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let reply;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname !== '/api/sample') return route.continue();
    reply = () => route.fulfill({body: JSON.stringify({done: true, text: 'SAY: OK'}) + '\n'});
  });
  page.setDefaultTimeout(4000);
  await page.goto(origin + '/#scratch');
  const press = key => page.keyboard.press(key);
  const type = text => page.keyboard.type(text);
  const setVim = async enabled => {
    await page.click('#modelbtn');
    await page.setChecked('#vim-mode', enabled);
    await page.click('#modelform [type=submit]');
  };
  const openBlock = async y => {
    await page.click('[data-tool=text]');
    await page.click('#scview', {position: {x: 100, y}});
    await page.waitForSelector('.sc-editor .CodeMirror-focused');
  };
  const block = '.sc-editor > textarea';
  const active = async (selector, mode) => {
    assert.equal(await page.evaluate(() => document.activeElement.closest('.CodeMirror')?.dataset.mode), mode);
    assert(await page.locator(selector).evaluate(el => el.nextElementSibling.contains(document.activeElement)));
  };
  const bounds = () => page.evaluate(() => ['.top','.views','#scbtn','#objbtn','#modelbtn'].map(q => {
    const {x,y,width,height} = document.querySelector(q).getBoundingClientRect();
    return [x,y,width,height];
  }));
  await page.waitForSelector('#scratchdock');
  for (const width of [1450,1101,1024,881,801,768,540,375,320]) {
    await page.setViewportSize({width, height: width > 800 ? 780 : 710});
    const initial = await bounds();
    if (await page.isVisible('#objclose')) await page.click('#objclose');
    assert(await page.evaluate(() => {
      const rect = q => document.querySelector(q).getBoundingClientRect();
      const dock = rect('#scratchdock');
      return dock.left >= 0 && dock.right <= rect('#scview').right &&
        document.documentElement.scrollWidth <= innerWidth && rect('#scview').top === rect('.top').bottom;
    }), 'Layout overflow at ' + width);
    await page.click('#objbtn');
    assert.deepEqual(await bounds(), initial);
    await page.click(await page.isVisible('#objclose') ? '#objclose' : '#objbtn');
    for (const id of ['flow','sheet','sc']) {
      await page.click('#' + id + 'btn');
      await page.waitForSelector('#' + id + 'btn[aria-current]');
      assert.deepEqual(await bounds(), initial);
    }
  }
  await page.setViewportSize({width:1280,height:800});
  await setVim(true);
  await page.reload();
  await openBlock(100);
  await press('i');
  await type('first');
  await press('Enter');
  await type('second');
  await press('Escape');
  await press('Escape');
  await active(block, 'normal');
  await type('k0');
  for (const key of ['Shift+KeyA', 'Shift+a']) {
    await press(key);
    await active(block, 'insert');
    await type('!');
    await press('Escape');
    await type('0');
  }
  assert.equal(await page.inputValue(block), 'first!!\nsecond');
  await type('ll');
  await press('Backspace');
  assert.equal(await page.inputValue(block), 'frst!!\nsecond');
  await type('0vl');
  await press('Backspace');
  assert.equal(await page.inputValue(block), 'st!!\nsecond');
  await type('u');
  assert.equal(await page.inputValue(block), 'frst!!\nsecond');
  await press('Control+r');
  assert.equal(await page.inputValue(block), 'st!!\nsecond');
  await type('i');
  await type('tfsehvur ');
  await press('Escape');
  assert.equal(await page.getAttribute('#sctools [aria-pressed=true]', 'data-tool'), 'text');
  await press('Control+Enter');
  await page.waitForSelector('.sc-editor .CodeMirror', {state: 'detached'});

  await page.click('.scrow .CodeMirror');
  await type('ihello');
  await press('Backspace');
  await press('Enter');
  await press('Backspace');
  assert.equal(await page.inputValue('#scq'), 'hell');
  await press('Escape');
  await active('#scq', 'normal');
  await press('Control+Enter');
  await page.waitForSelector('#scgo:text("Stop")');
  await press('Shift+KeyA');
  await type('o again');
  await reply();
  await page.waitForSelector('#scgo:text("Ask")');
  assert.equal(await page.inputValue('#scq'), 'hello again');
  await active('#scq', 'insert');

  await page.click('#ctxbtn');
  await page.click('.ctxpaste .CodeMirror');
  await type('inotes');
  await press('Escape');
  await active('#ctxtext', 'normal');
  await type('0');
  await press('Shift+KeyA');
  await type('!');
  assert.equal(await page.inputValue('#ctxtext'), 'notes!');

  await page.click('#ctxclose');
  await setVim(false);
  await openBlock(280);
  await type('abc');
  await press('Shift+ArrowLeft');
  await press('Backspace');
  await press('Escape');
  await active(block, '');
  assert.equal(await page.inputValue(block), 'ab');
  await press('Control+Enter');
  await page.waitForSelector('.sc-editor .CodeMirror', {state: 'detached'});
  // Two blocks close enough that opening the earlier editor covers the later block.
  await page.click('[data-tool=text]');
  await page.click('#scview', {position:{x:300,y:280}});
  await type('neighbor');
  await press('Control+Enter');
  const tiles = page.locator('.sb');
  const original = tiles.filter({hasText:'ab'}).first();
  const neighbor = tiles.filter({hasText:'neighbor'});
  await original.click();
  await active(block, '');
  const editor = page.locator('.sc-editor .CodeMirror');
  const topLayer = await neighbor.evaluate(n => {
    const r = n.getBoundingClientRect();
    return !!document.elementFromPoint(r.x+10,r.y+5).closest('.sc-editor');
  });
  assert(topLayer, 'An overlapping block covered the editor');
  await press('Control+Enter');
  await page.click('[data-tool=none]');
  await original.click();
  await neighbor.click({modifiers:['Shift']});
  await page.waitForFunction(()=>document.querySelectorAll('.sb.sel').length===2);
  await press('Shift+ArrowRight');
  await press('Control+d');
  await page.waitForFunction(()=>document.querySelectorAll('.sb').length===5);
  await press('Control+z');
  await page.waitForFunction(()=>document.querySelectorAll('.sb').length===3);
  await press('Shift+Digit1');
  await page.waitForTimeout(60);
  await page.click('[data-tool=text]');
  await original.click();
  await press('End');
  await press('Enter');
  await type('testing the caret');
  for(const delta of [-25,-25,25,25,25,25]){
    await page.mouse.move(70,200);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, delta);
    await page.keyboard.up('Control');
    await type('x');
    await page.waitForTimeout(75);
    const pos = await editor.evaluate(el => {
      const line = [...el.querySelectorAll('pre.CodeMirror-line')].at(-1);
      const range = document.createRange();
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let last;
      while (walker.nextNode()) last = walker.currentNode;
      range.setStart(last, last.length);
      range.collapse(true);
      const r=range.getBoundingClientRect(), cursor=el.querySelector('.CodeMirror-cursor').getBoundingClientRect();
      return [r.x,r.y,cursor.x,cursor.y,el.clientWidth,document.querySelector('#sc-pct').textContent];
    });

    assert(Math.abs(pos[0]-pos[2])<2 && Math.abs(pos[1]-pos[3])<5);
  }
  await press('Control+Enter');
  await page.click('[data-tool=none]');
  await page.mouse.move(80,300);
  const transform = () => page.locator('#scworld').evaluate(el=>el.style.transform);
  const before = await transform();
  await page.keyboard.down('Space');
  await page.mouse.down();await page.mouse.move(120,325,{steps:4});await page.mouse.up();
  await page.keyboard.up('Space');
  await page.waitForTimeout(60);
  assert.notEqual(await transform(),before);
  assert.deepEqual(errors, []);
}

(async () => {
  await once(server.stdout, 'data', {signal: AbortSignal.timeout(4000)});
  const browser = await chromium.launch();
  try { await check(await browser.newPage()); }
  finally { await browser.close(); }
  console.log('Editor checks passed');
})().finally(() => {
  server.kill();
  fs.rmSync(dir, {recursive: true, force: true});
});
