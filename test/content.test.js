const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

const c = load('content.js');
const J = (o) => JSON.parse(JSON.stringify(o));

test('getElementClasses: .付きでスペース区切り、空・null は空文字', () => {
  assert.equal(c.getElementClasses({ classList: ['a', 'b'] }), '.a .b');
  assert.equal(c.getElementClasses({ classList: [] }), '');
  assert.equal(c.getElementClasses(null), '');
  assert.equal(c.getElementClasses({}), '');
});

test('getElementId / getElementTagName', () => {
  assert.equal(c.getElementId({ id: 'x' }), '#x');
  assert.equal(c.getElementId({ id: '' }), '');
  assert.equal(c.getElementId(null), '');
  assert.equal(c.getElementTagName({ tagName: 'DIV' }), 'div');
  assert.equal(c.getElementTagName({}), '');
});

test('getElementInfo: タグ+クラス+ID を結合', () => {
  assert.equal(c.getElementInfo({ tagName: 'DIV', classList: ['a', 'b'], id: 'z' }), 'div.a .b#z');
  assert.equal(c.getElementInfo({ tagName: 'P', classList: [], id: '' }), 'p');
});

const rect = { left: 100, top: 50, width: 200, height: 100 };
test('calculateOverlayPosition: 5位置とデフォルト', () => {
  const f = (p) => c.calculateOverlayPosition(rect, p, 40, 10);
  assert.deepEqual(J(f('top-left')), { left: 102, top: 52 });
  assert.deepEqual(J(f('top-right')), { left: 258, top: 52 });
  assert.deepEqual(J(f('bottom-left')), { left: 102, top: 138 });
  assert.deepEqual(J(f('bottom-right')), { left: 258, top: 138 });
  assert.deepEqual(J(f('center')), { left: 180, top: 95 });
  assert.deepEqual(J(f('nonsense')), { left: 102, top: 52 });
});

test('isOverlapping: 重なり・離れ・辺が接する場合', () => {
  const a = { left: 0, top: 0, width: 10, height: 10 };
  assert.equal(c.isOverlapping(a, { left: 5, top: 5, width: 10, height: 10 }), true);
  assert.equal(c.isOverlapping(a, { left: 20, top: 0, width: 10, height: 10 }), false);
  assert.equal(c.isOverlapping(a, { left: 0, top: 20, width: 10, height: 10 }), false);
  assert.equal(c.isOverlapping(a, { left: 2, top: 2, width: 3, height: 3 }), true); // 内包
});

test('getElementPosition: スクロール量を足す', () => {
  const e = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 30, height: 40 }) };
  c.window.pageXOffset = 5; c.window.pageYOffset = 100;
  assert.deepEqual(J(c.getElementPosition(e)), { left: 15, top: 120, width: 30, height: 40 });
  c.window.pageXOffset = 0; c.window.pageYOffset = 0;
});

test('isParentChild / areSiblings', () => {
  const parent = { contains: (x) => x === child || x === parent, parentNode: null };
  const child = { parentNode: parent };
  const sib = { parentNode: parent };
  assert.equal(c.isParentChild(parent, child), true);
  assert.equal(c.isParentChild(parent, parent), false);
  assert.equal(c.areSiblings(child, sib), true);
  assert.equal(c.areSiblings(child, child), false);
});

test('getElementLevel: body の直下は 0、深いほど増える', () => {
  const body = c.document.body;
  const a = { parentNode: body };
  const b = { parentNode: a };
  const d = { parentNode: b };
  assert.equal(c.getElementLevel(a), 0);
  assert.equal(c.getElementLevel(b), 1);
  assert.equal(c.getElementLevel(d), 2);
});

test('findBestPosition: 空なら左上、画面外の候補は飛ばす', () => {
  c.get('overlayPositions').clear();
  const r = c.findBestPosition({ left: 10, top: 10, width: 200, height: 100 }, 50, 12, null);
  assert.equal(r.position, 'top-left');
  // 要素の左上が画面外(負)なら次の候補へ
  const r2 = c.findBestPosition({ left: -5, top: 10, width: 200, height: 100 }, 50, 12, null);
  assert.notEqual(r2.position, 'top-left');
  assert.ok(r2.rect.left >= 0);
});

test('findBestPosition: 既存オーバーレイと重なる左上は避ける', () => {
  const ov = c.get('overlayPositions');
  ov.clear();
  ov.set({}, { left: 12, top: 12, width: 50, height: 12 });
  const r = c.findBestPosition({ left: 10, top: 10, width: 200, height: 100 }, 50, 12, null);
  assert.notEqual(r.position, 'top-left');
  ov.clear();
});

test('getSiteKey: origin を返す。不正な URL はそのまま', () => {
  assert.equal(c.getSiteKey('https://a.com:8080/x?y#z'), 'https://a.com:8080');
  assert.equal(c.getSiteKey('not a url'), 'not a url');
});

test('shouldMoveElementUp: 親と重なったら親を動かす', () => {
  const body = c.document.body;
  const parent = { parentNode: body, contains: (x) => x === child };
  const child = { parentNode: parent, contains: () => false };
  assert.equal(c.shouldMoveElementUp(child, parent), true);
  assert.equal(c.shouldMoveElementUp(parent, child), false);
});

// ---- 修正した欠陥の回帰テスト ----

// 最小のDOM風スタブ（textContent / appendChild / style）
function fakeEl() {
  const el = {
    style: {},
    classList: { contains: () => false },
    children: [],
    _text: '',
    appendChild(ch) { el.children.push(ch); return ch; },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return el._text; },
    set(v) { el._text = v; if (v === '') el.children.length = 0; },
  });
  return el;
}

test('createOverlayElement は id/class/tag を innerHTML ではなく textContent で入れる（XSS防止）', () => {
  c.document.createElement = () => fakeEl();
  const payload = '<img src=x onerror=alert(1)>';
  const e = { tagName: 'DIV', classList: ['<b>x</b>'], id: payload };
  const made = c.createOverlayElement(e);
  assert.equal(made.innerHTML, undefined, 'innerHTML を使っていない');
  const texts = made.children.map((s) => s.textContent);
  assert.ok(texts.includes('#' + payload), 'id が文字としてそのまま入る');
  assert.ok(texts.some((t) => t.includes('<b>x</b>')), 'class も文字としてそのまま入る');
  assert.ok(texts.includes('div') || texts.includes('DIV'), 'タグ名が入る');
});

test('メッセージリスナー: toggleOverlay は true を返し、保存後に sendResponse する', async () => {
  const listener = c.__listeners[0];
  let resp = null;
  const ret = listener({ action: 'toggleOverlay', enabled: false }, {}, (r) => { resp = r; });
  assert.equal(ret, true, '非同期応答を宣言する true を返す');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.stringify(resp), '{"success":true}');
});

test('メッセージリスナー: ping / getStatus は同期で応答する', () => {
  const listener = c.__listeners[0];
  let r1 = null, r2 = null;
  listener({ action: 'ping' }, {}, (r) => { r1 = r; });
  listener({ action: 'getStatus' }, {}, (r) => { r2 = r; });
  assert.equal(JSON.stringify(r1), '{"pong":true}');
  assert.equal(typeof r2.enabled, 'boolean');
});

// ---- 2026-12-17 総点検で直した欠陥の回帰テスト ----

function ownNode(cls) {
  return { nodeType: 1, classList: { contains: (x) => x === cls }, closest: (sel) => (sel.includes('.' + cls) ? {} : null) };
}
function pageNode() {
  return { nodeType: 1, classList: { contains: () => false }, closest: () => null };
}

test('isOnlyOwnMutations: 自分のオーバーレイを足した・消しただけなら true（描き直しのループを防ぐ）', () => {
  const label = c.get('OVERLAY_CLASS');
  const hover = c.get('MOUSE_OVERLAY_CLASS');
  const body = pageNode();
  assert.equal(c.isOnlyOwnMutations([{ type: 'childList', target: body, addedNodes: [ownNode(label)], removedNodes: [ownNode(label)] }]), true);
  // マウス用オーバーレイの中身の書き換え（target が自分の中）
  assert.equal(c.isOnlyOwnMutations([{ type: 'childList', target: ownNode(hover), addedNodes: [], removedNodes: [] }]), true);
  // ページの要素が増えたら false
  assert.equal(c.isOnlyOwnMutations([{ type: 'childList', target: body, addedNodes: [pageNode()], removedNodes: [] }]), false);
  // ページの class 変更は false
  assert.equal(c.isOnlyOwnMutations([{ type: 'attributes', target: pageNode(), addedNodes: [], removedNodes: [] }]), false);
});

test('オーバーレイのクラス名はページ側とぶつからない接頭辞付き', () => {
  assert.match(c.get('OVERLAY_CLASS'), /^__class-overlay-ext-/);
  assert.match(c.get('MOUSE_OVERLAY_CLASS'), /^__class-overlay-ext-/);
});

test('findBestPosition: 画面より下（スクロールした先）の要素でも重なりを避ける', () => {
  const ov = c.get('overlayPositions');
  ov.clear();
  c.document.documentElement.scrollWidth = 1000;
  c.document.documentElement.scrollHeight = 3000;
  // 画面の高さ(800)より下の要素。左上にはもう別のラベルがある
  ov.set({}, { left: 12, top: 1512, width: 50, height: 12 });
  const r = c.findBestPosition({ left: 10, top: 1510, width: 200, height: 100 }, 50, 12, null);
  assert.notEqual(r.position, 'top-left');
  ov.clear();
  delete c.document.documentElement.scrollWidth;
  delete c.document.documentElement.scrollHeight;
});
