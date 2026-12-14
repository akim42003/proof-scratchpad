// Builds dist/Proof Scratchpad-darwin-<arch>/Proof Scratchpad.app. The app keeps using this repo's
// projects/, lean/ and mcp.json (written into app/paths.json), so rebuild it if the repo moves.
'use strict';
const { packager } = require('@electron/packager');
const fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..');
const paths = {root, projects: path.join(root, 'projects'), lean: path.join(root, 'lean'), mcp: path.join(root, 'mcp.json')};
fs.writeFileSync(path.join(__dirname, 'paths.json'), JSON.stringify(paths, null, 2) + '\n');

packager({
  dir: root,
  name: 'Proof Scratchpad',
  appBundleId: 'local.proof-scratchpad',
  icon: path.join(__dirname, 'icon.icns'),   // \mathfrak{P} in KaTeX's Fraktur font; source: icon.png
  out: path.join(root, 'dist'),
  overwrite: true,
  // server.js runs as a plain Node script and must be able to read its own folder.
  asar: false,
  ignore: [/^\/(lean|projects|context|dist|\.pp-test|\.git)(\/|$)/, /^\/mcp\.json$/, /^\/\.DS_Store$/],
}).then(out => console.log('Built', out.join(', ')), e => { console.error(e); process.exit(1); });
