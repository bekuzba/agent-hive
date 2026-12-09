'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { paths } = require('../src/main/paths');

// Временная копия ~/.claude — настоящий settings.json тесты не трогают.
function tmpClaude() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-test-'));
  return { dir, p: paths(dir), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { tmpClaude };
