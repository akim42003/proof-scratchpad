const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const browser = await chromium.launch();
  const errs = [];
  async function open(stub, vp) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    await page.route('**/*', r => {
      const u = r.request().url();
      if (u.startsWith('file:')) return r.continue();
      let f = null;
      if (u.includes('/KaTeX/0.16.9/')) f = path.resolve(__dirname, '..', 'node_modules/katex/dist') + '/' + u.split('/KaTeX/0.16.9/')[1];
      if (u.includes('mathjs@12.4.1/')) f = path.resolve(__dirname, '..', 'node_modules/mathjs') + '/' + u.split('mathjs@12.4.1/')[1];
      if (f && fs.existsSync(f)) return r.fulfill({ path: f });
      return r.abort();
    });
    await page.addInitScript(stub);
    await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
    return page;
  }
  const sampleStub = `
    const fakeSample = async (prompt, o) => {
      window.__prompts = (window.__prompts||[]); window.__prompts.push(prompt);
      await new Promise(r => setTimeout(r, 150));
      let text;
      if (prompt.includes('VERDICT')) text = 'VERDICT: wrong\\nNOTE: the cross term should be 2xy, not xy\\nLATEX: x^2 + 2xy + y^2\\nA: (x+y)^2\\nB: x^2 + x*y + y^2';
      else if (prompt.includes('Factor')) text = 'LATEX: \\\\sqrt{x^2}\\nNOTE: deliberately positive-only\\nA: sqrt(x^2)\\nB: x';
      else text = 'LATEX: x^4 + 4x^3 y + 6x^2 y^2 + 4x y^3 + y^4\\nNOTE: binomial theorem\\nA: (x+y)^4\\nB: x^4 + 4*x^3*y + 6*x^2*y^2 + 4*x*y^3 + y^4';
      o && o.onText && o.onText({text, delta: text});
      return {text, truncated: false};
    };`;
  // 1. local mode (no db)
  let page = await open(sampleStub + `window.claude = { use: async n => n === 'sample' ? fakeSample : null };`, { width: 390, height: 900 });
  await page.waitForSelector('.row');
  console.log('rows at start:', await page.$$eval('.row', r => r.map(x => x.className + ' | ' + x.querySelector('.meta').textContent)));
  console.log('sync:', await page.textContent('#sync'));
  await page.click('#add');
  await page.keyboard.type('(x+y)^4');
  await page.keyboard.press('Enter');
  await page.click('[data-act="expand"]');
  await page.waitForFunction(() => document.querySelectorAll('.row.claude').length === 2 && !document.querySelector('.pending'));
  console.log('after expand:', await page.$$eval('.row', r => r.map(x => (x.querySelector('.tag').textContent||'you') + ' | ' + x.querySelector('textarea').value + ' | ' + x.querySelector('.meta').textContent)));
  // wrong line + verify
  await page.click('#add');
  await page.keyboard.type('(x+y)^2 = x^2 + xy + y^2');
  await page.click('[data-act="verify"]');
  await page.waitForSelector('.verdict');
  console.log('verify:', await page.$eval('.row.active .rev', e => e.innerText.replace(/\n+/g, ' / ')));
  // bad latex
  await page.click('#add');
  await page.keyboard.type('\\frac{1}{');
  console.log('err:', await page.$eval('.row.active .err', e => e.textContent));
  await page.keyboard.type('x}');
  console.log('err after fix: [' + await page.$eval('.row.active .err', e => e.textContent) + ']');
  await page.click('[data-act="factor"]');
  await page.waitForFunction(() => !document.querySelector('.pending') && document.querySelectorAll('.row.claude').length === 3);
  console.log('pos-only:', await page.$eval('.row.active .meta', e => e.textContent));
  console.log('prompt sample:\n' + (await page.evaluate(() => window.__prompts[0])).slice(0, 700));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.resolve(__dirname, 'shot.png'), fullPage: true });
  await page.context().close();

  // 2. db mode with an in-memory fake
  page = await open(sampleStub + `
    const store = new Map([['s1', {pos:1, tex:'e^{i\\\\pi} + 1 = 0', by:'you'}]]); window.__store = store; let subs = [];
    const fire = () => setTimeout(() => { const docs = [...store].map(([id, d]) => ({id, exists:true, data:()=>d, metadata:{}})).sort((a,b)=>a.data().pos-b.data().pos); subs.forEach(f => f({docs, metadata:{fromCache:false}})); }, 20);
    const colRef = { orderBy(){ return this }, onSnapshot(n){ subs.push(n); fire(); return ()=>{} },
      doc(id){ return { set: async d => { store.set(id, JSON.parse(JSON.stringify(d))); fire(); }, delete: async () => { store.delete(id); fire(); } } } };
    window.claude = { use: async n => n === 'sample' ? fakeSample : n === 'db' ? { collection: () => colRef } : null };`, { width: 820, height: 900 });
  await page.waitForSelector('.row');
  await page.click('.row .math');
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.type('(x+y)^4');
  await page.keyboard.press('Control+Enter');
  await page.waitForFunction(() => document.querySelectorAll('.row.claude').length === 1 && !document.querySelector('.pending'));
  await page.waitForFunction(() => document.querySelector('#sync').textContent === 'Synced');
  console.log('db store:', JSON.stringify(await page.evaluate(() => [...window.__store.values()].map(d => [d.pos, d.by, d.tex, !!d.ck]))));
  console.log('db rows:', await page.$$eval('.row', r => r.map(x => x.querySelector('textarea').value)));
  // remote edit + remote delete arrive
  await page.evaluate(() => { const [id] = [...window.__store.keys()]; window.__store.get(id).tex = 'remote edit'; });
  await page.click('#add'); await page.keyboard.type('z');
  await page.waitForFunction(() => document.querySelector('#sync').textContent === 'Synced');
  console.log('after remote edit:', await page.$$eval('.row', r => r.map(x => x.querySelector('textarea').value)));
  await page.click('#clear'); await page.click('#clear');
  await page.waitForFunction(() => window.__store.size === 0);
  console.log('cleared, empty visible:', await page.$eval('#empty', e => !e.hidden));
  console.log('ERRORS:', JSON.stringify(errs.filter(e => !/ERR_FAILED|net::/.test(e))));
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
