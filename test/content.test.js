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

// ---- 本物の欠陥（todo） ----

test('欠陥: createOverlayElement が id を HTML として埋め込む（<を含む id でタグが生える）', { todo: 'id/class を innerHTML に生で入れている' }, () => {
  const made = { style: {}, classList: { contains: () => false } };
  c.document.createElement = () => made;
  const e = { tagName: 'DIV', classList: [], id: '<img src=x onerror=alert(1)>' };
  c.createOverlayElement(e);
  assert.ok(!/<img/i.test(made.innerHTML), 'innerHTML に <img が生のまま入っている: ' + made.innerHTML);
});

test('欠陥: メッセージリスナーが非同期で sendResponse するのに true を返さない', { todo: 'toggleOverlay は await 後に sendResponse。return true が無く応答前にポートが閉じる' }, async () => {
  let responded = false;
  const listener = c.__listeners[0];
  const ret = listener({ action: 'toggleOverlay', enabled: false }, {}, () => { responded = true; });
  // 同期で応答するか、true を返して非同期応答を宣言するか、どちらかが必要
  assert.ok(responded || ret === true, '同期応答もせず true も返していない');
});
