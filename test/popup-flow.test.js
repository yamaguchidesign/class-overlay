// popup.js：スイッチを入れる/切る流れの判定（許可が無ければ保存しない、など）
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

function setup({ tabUrl = 'https://a.com/x', store = {}, permGranted = true, permThrows = false, tabReply, tabThrows = false } = {}) {
  const calls = { sent: [], tabMsgs: [], permReq: [], set: [] };
  const toggleSwitch = { classList: { _s: new Set(), add(x) { this._s.add(x); }, remove(x) { this._s.delete(x); }, contains(x) { return this._s.has(x); } }, addEventListener() {}, setAttribute() {}, style: {} };
  const status = { style: {}, textContent: '' };
  const radio = () => ({ addEventListener() {}, checked: false });
  const els = { toggleSwitch, statusText: status, modeAllAndMouse: radio(), modeMouseOnly: radio() };
  const chrome = {
    i18n: { getMessage: (k) => k },
    storage: { local: { get: async () => JSON.parse(JSON.stringify(store)), set: async (v) => { calls.set.push(v); Object.assign(store, v); } } },
    permissions: { request: async (a) => { calls.permReq.push(a); if (permThrows) throw new Error('x'); return permGranted; }, contains: async () => permGranted },
    runtime: { sendMessage: async (m) => { calls.sent.push(m); return { success: true }; } },
    tabs: {
      sendMessage: async (id, m) => { calls.tabMsgs.push(m); if (tabThrows) throw new Error('no receiver'); return tabReply; },
    },
  };
  const p = load('popup.js', { chrome, document: { getElementById: (id) => els[id], addEventListener() {}, readyState: 'loading' } });
  p.get(`currentTab = { id: 3, url: ${JSON.stringify(tabUrl)} }`);
  Object.assign(p, { calls, status, toggleSwitch, store });
  return p;
}

test('canUseSitePermission: http/https だけ true', () => {
  const p = setup();
  assert.equal(p.canUseSitePermission('https://a.com/'), true);
  assert.equal(p.canUseSitePermission('http://localhost:3000/'), true);
  assert.equal(p.canUseSitePermission('chrome://extensions'), false);
  assert.equal(p.canUseSitePermission('file:///a.html'), false);
  assert.equal(p.canUseSitePermission(undefined), false);
  assert.equal(p.canUseSitePermission(''), false);
});

test('toggleExtension: 注入できないページでは何も保存・送信しない', async () => {
  const p = setup({ tabUrl: 'chrome://extensions' });
  await p.toggleExtension(true);
  assert.equal(p.status.textContent, 'statusUnsupported');
  assert.equal(p.calls.set.length, 0);
  assert.equal(p.calls.permReq.length, 0);
  assert.equal(p.calls.sent.length, 0);
});

test('toggleExtension: 許可を断られたら保存せず、スイッチも入れない', async () => {
  const p = setup({ permGranted: false });
  await p.toggleExtension(true);
  assert.equal(p.status.textContent, 'statusPermissionDenied');
  assert.equal(p.calls.set.length, 0);
  assert.equal(p.calls.sent.length, 0);
  assert.equal(p.toggleSwitch.classList.contains('active'), false);
});

test('toggleExtension: 許可の要求が例外でも「許可されなかった」として扱う', async () => {
  const p = setup({ permThrows: true });
  await p.toggleExtension(true);
  assert.equal(p.status.textContent, 'statusPermissionDenied');
  assert.equal(p.calls.set.length, 0);
});

test('toggleExtension: オンにする → 許可を今のサイトの origin だけに求め、保存・注入・切替の順に進む', async () => {
  const p = setup({ tabUrl: 'https://a.com:8443/deep/page?q=1', store: { siteSettings: { 'https://other.com': true } }, tabReply: { success: true } });
  await p.toggleExtension(true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls.permReq)), [{ origins: ['https://a.com:8443/*'] }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.store.siteSettings)), { 'https://other.com': true, 'https://a.com:8443': true });
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls.sent)), [{ action: 'registerAndInject', origin: 'https://a.com:8443', tabId: 3 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls.tabMsgs)), [{ action: 'toggleOverlay', enabled: true }]);
  assert.equal(p.status.textContent, 'statusEnabled');
  assert.equal(p.toggleSwitch.classList.contains('active'), true);
});

test('toggleExtension: オンにしたが content script に届かない → 再読み込みを促す。保存は残る', async () => {
  const p = setup({ tabThrows: true });
  await p.toggleExtension(true);
  assert.equal(p.status.textContent, 'statusSavedReload');
  assert.equal(p.store.siteSettings['https://a.com'], true);
});

test('toggleExtension: オフにする → 許可は求めず、登録を解除し、保存は false', async () => {
  const p = setup({ store: { siteSettings: { 'https://a.com': true } }, tabReply: { success: true } });
  p.toggleSwitch.classList.add('active');
  await p.toggleExtension(false);
  assert.equal(p.calls.permReq.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls.sent)), [{ action: 'unregisterOrigin', origin: 'https://a.com' }]);
  assert.equal(p.store.siteSettings['https://a.com'], false);
  assert.equal(p.toggleSwitch.classList.contains('active'), false);
  assert.equal(p.status.textContent, 'statusDisabled');
});

test('toggleExtension: オフにしたとき content script がいなくてもエラーにしない', async () => {
  const p = setup({ tabThrows: true });
  await p.toggleExtension(false);
  assert.equal(p.status.textContent, 'statusDisabled');
});

test('getExtensionStatus: ページの実際の状態を優先し、届かなければ保存値、保存も読めなければオフ', async () => {
  // ページが「オフ」と答えたら、保存が「オン」でもページを信じる
  let p = setup({ store: { siteSettings: { 'https://a.com': true }, displayMode: 'mouse_only' }, tabReply: { enabled: false, mode: 'all_and_mouse' } });
  assert.deepEqual(JSON.parse(JSON.stringify(await p.getExtensionStatus())), { enabled: false, mode: 'all_and_mouse' });

  // ページがモードを返さなければ保存のモード
  p = setup({ store: { displayMode: 'mouse_only' }, tabReply: { enabled: true } });
  assert.deepEqual(JSON.parse(JSON.stringify(await p.getExtensionStatus())), { enabled: true, mode: 'mouse_only' });

  // 届かない → 保存値（別サイトのオンは拾わない）
  p = setup({ store: { siteSettings: { 'https://a.com': true, 'https://b.com': false } }, tabThrows: true });
  assert.deepEqual(JSON.parse(JSON.stringify(await p.getExtensionStatus())), { enabled: true, mode: 'all_and_mouse' });
  p = setup({ store: { siteSettings: { 'https://b.com': true } }, tabThrows: true });
  assert.equal((await p.getExtensionStatus()).enabled, false);

  // ストレージ自体が読めない → オフ・既定モード
  p = setup({ tabThrows: true });
  p.get('chrome.storage.local.get = async () => { throw new Error("x"); }');
  assert.deepEqual(JSON.parse(JSON.stringify(await p.getExtensionStatus())), { enabled: false, mode: 'all_and_mouse' });
});
