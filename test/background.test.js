// background.js：どのサイトに content script を登録・解除するかの判定
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

// chrome API の記録つきスタブ
function setup({ siteSettings = {}, granted = [], registered = [], pong = true, execFails = false, registerFails = false } = {}) {
  const log = { register: [], unregister: [], insertCSS: [], exec: [] };
  const regs = registered.map((id) => ({ id }));
  const listeners = {};
  const chrome = {
    storage: { local: { get: async () => ({ siteSettings }) } },
    permissions: { contains: async ({ origins }) => granted.includes(origins[0]) },
    scripting: {
      getRegisteredContentScripts: async () => regs,
      registerContentScripts: async (list) => { if (registerFails) throw new Error('quota'); log.register.push(...list); list.forEach((x) => regs.push({ id: x.id })); },
      unregisterContentScripts: async ({ ids }) => { log.unregister.push(...ids); ids.forEach((id) => { const i = regs.findIndex((x) => x.id === id); if (i >= 0) regs.splice(i, 1); }); },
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

test('別のオリジンが同じスクリプトIDにならない（my-site.com と my.site.com など）', () => {
  const b = setup();
  assert.notEqual(b.scriptIdForOrigin('https://my-site.com'), b.scriptIdForOrigin('https://my.site.com'));
  assert.notEqual(b.scriptIdForOrigin('https://my_site.com'), b.scriptIdForOrigin('https://my-site.com'));
  // 長すぎて短縮されても、最後だけ違うオリジンが同じ ID にならない
  const long = 'https://' + 'a'.repeat(300);
  assert.notEqual(b.scriptIdForOrigin(long + '1.com'), b.scriptIdForOrigin(long + '2.com'));
  // '_' で始まる ID は Chrome が受け付けない
  assert.ok(!b.scriptIdForOrigin('https://a.com').startsWith('_'));
});

test('片方のサイトを解除しても、似た名前の別サイトの登録は外れない', async () => {
  const b = setup({
    siteSettings: { 'https://my-site.com': false, 'https://my.site.com': true },
    granted: ['https://my.site.com/*'],
  });
  await b.syncRegisteredScriptsFromStorage();
  assert.deepEqual(b.log.unregister, [b.scriptIdForOrigin('https://my-site.com')]);
  assert.deepEqual(b.log.register.map((x) => x.id), [b.scriptIdForOrigin('https://my.site.com')]);
  assert.notEqual(b.log.register[0].id, b.log.unregister[0]);
});

test('移し替え: 旧IDで登録済みのサイトを新IDで登録し直し、旧IDは外す（2サイトが旧IDを共有していても両方残る）', async () => {
  const sharedOld = 'co-https___my_site_com'; // my-site.com と my.site.com が潰れて共有していた旧ID
  const b = setup({
    siteSettings: { 'https://my-site.com': true, 'https://my.site.com': true, 'https://other.com': true },
    granted: ['https://my-site.com/*', 'https://my.site.com/*', 'https://other.com/*'],
    registered: [sharedOld, 'co-https___other_com'],
  });
  await b.syncRegisteredScriptsFromStorage();
  const registeredNew = b.log.register.map((x) => x.id).sort();
  assert.deepEqual(registeredNew, ['https://my-site.com', 'https://my.site.com', 'https://other.com'].map(b.scriptIdForOrigin).sort());
  assert.deepEqual(b.log.unregister.slice().sort(), [sharedOld, 'co-https___other_com'].sort());
});

test('移し替え: 許可が取り消されたサイトは新IDで登録せず、旧IDだけ外す。設定（siteSettings）は書き換えない', async () => {
  const b = setup({
    siteSettings: { 'https://revoked.com': true },
    granted: [],
    registered: ['co-https___revoked_com'],
  });
  await b.syncRegisteredScriptsFromStorage();
  assert.equal(b.log.register.length, 0);
  assert.deepEqual(b.log.unregister, ['co-https___revoked_com']);
});

test('移し替えは一度で終わる: 2回目は旧IDがもう無いので何もしない', async () => {
  const b = setup({
    siteSettings: { 'https://a.com': true },
    granted: ['https://a.com/*'],
    registered: ['co-https___a_com'],
  });
  await b.syncRegisteredScriptsFromStorage();
  const regs = b.log.register.length;
  await b.syncRegisteredScriptsFromStorage();
  assert.equal(b.log.register.length, regs);
  assert.equal(b.log.unregister.length, 1);
});

test('移し替え: 新IDの登録に失敗したら旧IDを外さない（登録が失われない）', async () => {
  const b = setup({
    siteSettings: { 'https://a.com': true },
    granted: ['https://a.com/*'],
    registered: ['co-https___a_com'],
    registerFails: true,
  });
  await assert.rejects(b.syncRegisteredScriptsFromStorage());
  assert.equal(b.log.unregister.length, 0);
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
