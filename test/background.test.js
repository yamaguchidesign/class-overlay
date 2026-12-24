// background.js：どのサイトに content script を登録・解除するかの判定
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

// chrome API の記録つきスタブ
function setup({ siteSettings = {}, granted = [], registered = [], pong = true, execFails = false } = {}) {
  const log = { register: [], unregister: [], insertCSS: [], exec: [] };
  const regs = registered.map((id) => ({ id }));
  const listeners = {};
  const chrome = {
    storage: { local: { get: async () => ({ siteSettings }) } },
    permissions: { contains: async ({ origins }) => granted.includes(origins[0]) },
    scripting: {
      getRegisteredContentScripts: async () => regs,
      registerContentScripts: async (list) => { log.register.push(...list); list.forEach((x) => regs.push({ id: x.id })); },
      unregisterContentScripts: async ({ ids }) => { log.unregister.push(...ids); },
      insertCSS: async (a) => { if (execFails) throw new Error('cannot inject'); log.insertCSS.push(a); },
      executeScript: async (a) => { log.exec.push(a); },
    },
    tabs: { sendMessage: async () => { if (!pong) throw new Error('no receiver'); return { pong: true }; } },
    runtime: {
      onInstalled: { addListener(fn) { listeners.installed = fn; } },
      onMessage: { addListener(fn) { listeners.message = fn; } },
    },
  };
  const b = load('background.js', { chrome });
  b.log = log; b.listeners = listeners;
  return b;
}

test('isHttpOrigin: http / https だけ対象（chrome-extension や ftp は対象外）', () => {
  const b = setup();
  assert.equal(b.isHttpOrigin('https://a.com'), true);
  assert.equal(b.isHttpOrigin('http://localhost:3000'), true);
  assert.equal(b.isHttpOrigin('chrome-extension://abc'), false);
  assert.equal(b.isHttpOrigin('ftp://a.com'), false);
  assert.equal(b.isHttpOrigin('null'), false);
  assert.equal(b.isHttpOrigin('xhttps://a.com'), false);
});

test('scriptIdForOrigin: ポート違い・http/https 違いは別の ID になる。長くても200字まで', () => {
  const b = setup();
  const ids = ['https://a.com', 'http://a.com', 'https://a.com:8080', 'http://localhost:3000', 'http://localhost:3001'].map(b.scriptIdForOrigin);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(b.scriptIdForOrigin('https://' + 'a'.repeat(500) + '.com').length <= 200);
});

// 欠陥の疑い（今は直さない）：記号を全部 _ に潰すので、別のサイトが同じ ID になる
// 例：my-site.com と my.site.com は同じ "co-https___my_site_com"。片方を登録済みだと、もう片方の登録が「登録済み」で飛ばされ、
// 片方を解除すると、もう片方まで解除される。
test('欠陥: 別のオリジンが同じスクリプトIDにならない', { todo: 'scriptIdForOrigin が英数字以外を全部 _ にする（ID 形式を変えると登録済みの旧IDが残るので移行が要る）' }, () => {
  const b = setup();
  assert.notEqual(b.scriptIdForOrigin('https://my-site.com'), b.scriptIdForOrigin('https://my.site.com'));
});

test('registerContentScriptForOrigin: 登録済みなら二重に登録しない／http 以外は何もしない', async () => {
  const b = setup();
  await b.registerContentScriptForOrigin('https://a.com');
  await b.registerContentScriptForOrigin('https://a.com');
  assert.equal(b.log.register.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(b.log.register[0].matches)), ['https://a.com/*']);
  await b.registerContentScriptForOrigin('chrome://extensions');
  assert.equal(b.log.register.length, 1);
});

test('syncRegisteredScriptsFromStorage: オンかつ許可が残っているサイトだけ登録し、オフのサイトは解除する', async () => {
  const b = setup({
    siteSettings: {
      'https://on-granted.com': true,
      'https://on-revoked.com': true, // 許可が取り消されている → 登録しない
      'https://off.com': false,
      'chrome://settings': true, // http 以外 → 無視
    },
    granted: ['https://on-granted.com/*'],
  });
  await b.syncRegisteredScriptsFromStorage();
  assert.deepEqual(b.log.register.map((x) => x.matches[0]), ['https://on-granted.com/*']);
  assert.deepEqual(b.log.unregister, [b.scriptIdForOrigin('https://off.com')]);
});

test('syncRegisteredScriptsFromStorage: 設定が空でも落ちない', async () => {
  const b = setup({ siteSettings: undefined });
  await b.syncRegisteredScriptsFromStorage();
  assert.equal(b.log.register.length, 0);
});

test('registerAndInjectTab: すでに入っているタブには二重に入れない', async () => {
  const b = setup({ pong: true });
  await b.registerAndInjectTab('https://a.com', 7);
  assert.equal(b.log.exec.length, 0);
  assert.equal(b.log.insertCSS.length, 0);
});

test('registerAndInjectTab: 未注入のタブには CSS と JS を入れる。注入できないページでも落ちない', async () => {
  const b = setup({ pong: false });
  await b.registerAndInjectTab('https://a.com', 7);
  assert.deepEqual(JSON.parse(JSON.stringify(b.log.insertCSS)), [{ target: { tabId: 7 }, files: ['content.css'] }]);
  assert.deepEqual(JSON.parse(JSON.stringify(b.log.exec)), [{ target: { tabId: 7 }, files: ['content.js'] }]);

  const b2 = setup({ pong: false, execFails: true });
  await assert.doesNotReject(b2.registerAndInjectTab('https://a.com', 7));
});

test('メッセージ: 既知の action は非同期応答（true）、知らない action は応答しない', async () => {
  const b = setup({ pong: true });
  let resp;
  const ret = b.listeners.message({ action: 'registerAndInject', origin: 'https://a.com', tabId: 1 }, {}, (r) => { resp = r; });
  assert.equal(ret, true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.stringify(resp), '{"success":true}');

  let resp2;
  const ret2 = b.listeners.message({ action: 'unregisterOrigin', origin: 'https://a.com' }, {}, (r) => { resp2 = r; });
  assert.equal(ret2, true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.stringify(resp2), '{"success":true}');
  assert.deepEqual(b.log.unregister, [b.scriptIdForOrigin('https://a.com')]);

  assert.equal(b.listeners.message({ action: 'unknown' }, {}, () => {}), undefined);
});
