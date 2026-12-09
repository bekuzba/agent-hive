'use strict';
// Копирует дизайн из ../design в src/renderer/design:
//   tokens.css, widget.css — как есть; SVG-спрайт из mockup.html — в sprite.js.
// Запуск: npm run sync-design (после обновления макетов дизайнером).
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', '..', 'design');
const dst = path.join(__dirname, '..', 'src', 'renderer', 'design');
fs.mkdirSync(dst, { recursive: true });
for (const f of ['tokens.css', 'widget.css']) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
const html = fs.readFileSync(path.join(src, 'mockup.html'), 'utf8');
const m = /<svg[^>]*aria-hidden="true">\s*<defs>[\s\S]*?<\/defs>\s*<\/svg>/.exec(html);
if (!m) throw new Error('SVG sprite not found in mockup.html');
const sprite = m[0].replace(/<!--[\s\S]*?-->/g, '');
fs.writeFileSync(path.join(dst, 'sprite.js'),
  '// Сгенерировано scripts/sync-design.js из design/mockup.html — не редактировать.\n' +
  `document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(sprite)});\n`);
console.log('design synced →', path.relative(process.cwd(), dst));

// Строки интерфейса: design/i18n/*.json → src/renderer/design/i18n.js (window.I18N).
const i18nDir = path.join(src, 'i18n');
const dict = {};
for (const f of fs.readdirSync(i18nDir).filter((x) => x.endsWith('.json')).sort()) {
  dict[path.basename(f, '.json')] = JSON.parse(fs.readFileSync(path.join(i18nDir, f), 'utf8'));
}
fs.writeFileSync(path.join(dst, 'i18n.js'),
  '// Сгенерировано scripts/sync-design.js из design/i18n/*.json — не редактировать.\n' +
  `window.I18N = ${JSON.stringify(dict, null, 1)};\n`);
console.log('i18n:', Object.keys(dict).join(', '));

// Значки трея (D-17) и словари для main-процесса (меню трея, уведомления) → src/main/.
const traySrc = path.join(src, 'tray');
if (fs.existsSync(traySrc)) {
  const trayDst = path.join(__dirname, '..', 'src', 'main', 'assets', 'tray');
  fs.mkdirSync(trayDst, { recursive: true });
  const files = fs.readdirSync(traySrc).filter((f) => /\.(png|ico)$/.test(f));
  for (const f of files) fs.copyFileSync(path.join(traySrc, f), path.join(trayDst, f));
  console.log('tray:', files.length, 'файлов → src/main/assets/tray/');
}
fs.writeFileSync(path.join(__dirname, '..', 'src', 'main', 'i18n-data.json'), JSON.stringify(dict));

// Иконка приложения (D-08) → build/ — ресурсы electron-builder (buildResources).
const iconSrc = path.join(src, 'icon');
if (fs.existsSync(iconSrc)) {
  const buildDir = path.join(__dirname, '..', 'build');
  fs.mkdirSync(buildDir, { recursive: true });
  const icons = ['icon.icns', 'icon.ico', 'icon.png'].filter((f) => fs.existsSync(path.join(iconSrc, f)));
  for (const f of icons) fs.copyFileSync(path.join(iconSrc, f), path.join(buildDir, f));
  console.log('icon:', icons.join(', '), '→ build/');
  // Иконка уведомлений (SPEC §14.5) — внутри src/, чтобы попадала в сборку.
  if (icons.includes('icon.png')) {
    fs.mkdirSync(path.join(__dirname, '..', 'src', 'main', 'assets'), { recursive: true });
    fs.copyFileSync(path.join(iconSrc, 'icon.png'), path.join(__dirname, '..', 'src', 'main', 'assets', 'icon.png'));
  }
}
