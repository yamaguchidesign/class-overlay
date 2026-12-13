// content.js / popup.js はモジュールではないので、スタブを渡した vm で読み込む
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, extra = {}) {
  const listeners = [];
  const ctx = {
    console,
    URL,
    Promise,
    setTimeout,
    window: { innerWidth: 1000, innerHeight: 800, pageXOffset: 0, pageYOffset: 0, location: { href: 'https://example.com/' }, addEventListener() {} },
    document: {
      readyState: 'loading', // 初期化を走らせない
      addEventListener() {},
      documentElement: { scrollLeft: 0, scrollTop: 0 },
      body: {},
      createElement() { return { style: {}, classList: { contains() { return false; } } }; },
    },
    chrome: {
      storage: { local: { get(_k, cb) { cb({}); }, set() {} } },
      runtime: { onMessage: { addListener(fn) { listeners.push(fn); } } },
    },
    ...extra,
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ctx, { filename: file });
  ctx.__listeners = listeners;
  ctx.get = (expr) => vm.runInContext(expr, ctx);
  return ctx;
}
module.exports = { load };
