// content.js の「どの要素にラベルを付けるか」「ラベルをどこに置くか」の判定ロジック
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');
const { fakeEl } = require('./helpers');

// 要素スタブ（ページ側の要素）
function pageEl({ tag = 'DIV', classes = [], id = '', rect = { left: 0, top: 0, width: 100, height: 100 }, style = {}, contains } = {}) {
  const e = fakeEl({ tag, classes, id, rect, contains });
  e._style = style;
  return e;
}

function setup() {
  const c = load('content.js');
  const body = fakeEl({ tag: 'BODY' });
  c.document.body = body;
  c.document.createElement = () => fakeEl();
  c.window.getComputedStyle = (e) => Object.assign({ display: 'block', visibility: 'visible', opacity: '1' }, e._style || {});
  c.enable = () => c.get('isOverlayEnabled = true');
  c.setMode = (m) => c.get(`currentDisplayMode = '${m}'`);
  return c;
}

// ラベル自身を見分けるクラス名は実装から取る（名前の変更に左右されない）
const labelClass = (c) => c.createOverlayElement(pageEl()).className;

// ---------- shouldSkipElement ----------

test('shouldSkipElement: 普通の要素は対象、非表示・極小・自分のラベルは対象外', () => {
  const c = setup();
  assert.equal(c.shouldSkipElement(pageEl({ classes: ['a'] })), false);
  assert.equal(c.shouldSkipElement(pageEl({ style: { display: 'none' } })), true);
  assert.equal(c.shouldSkipElement(pageEl({ style: { visibility: 'hidden' } })), true);
  assert.equal(c.shouldSkipElement(pageEl({ style: { opacity: '0' } })), true);
  assert.equal(c.shouldSkipElement(pageEl({ rect: { left: 0, top: 0, width: 9, height: 50 } })), true);
  assert.equal(c.shouldSkipElement(pageEl({ rect: { left: 0, top: 0, width: 50, height: 9 } })), true);
  // 境目：ちょうど10pxは対象
  assert.equal(c.shouldSkipElement(pageEl({ rect: { left: 0, top: 0, width: 10, height: 10 } })), false);
  // 半透明(0.5)は隠れていないので対象
  assert.equal(c.shouldSkipElement(pageEl({ style: { opacity: '0.5' } })), false);
  // 自分のラベルにはラベルを付けない（無限に増える）
  assert.equal(c.shouldSkipElement(pageEl({ classes: [labelClass(c)] })), true);
});

// ---------- showAllOverlays ----------

function labelsOf(c) {
  return [...c.get('overlayElements').values()].map((o) => o.children.map((s) => s.textContent).join(' '));
}

test('showAllOverlays: 大きい要素から順にラベルを付け、非表示・極小は付けない', () => {
  const c = setup();
  const small = pageEl({ tag: 'P', classes: ['small'], rect: { left: 500, top: 300, width: 50, height: 50 } });
  const big = pageEl({ tag: 'SECTION', classes: ['big'], rect: { left: 0, top: 0, width: 300, height: 200 } });
  const mid = pageEl({ tag: 'DIV', id: 'mid', rect: { left: 400, top: 0, width: 100, height: 100 } });
  const hidden = pageEl({ tag: 'DIV', classes: ['hidden'], style: { display: 'none' } });
  const tiny = pageEl({ tag: 'I', classes: ['tiny'], rect: { left: 0, top: 0, width: 5, height: 5 } });
  c.document.querySelectorAll = () => [small, hidden, big, tiny, mid];
  c.enable();
  c.showAllOverlays();
  assert.deepEqual(labelsOf(c), ['section .big', 'div #mid', 'p .small']);
  assert.equal(c.document.body.children.length, 3, 'DOM に足されたラベルも3つ');
});

test('showAllOverlays: 呼び直してもラベルが積み上がらない（前のを消す）', () => {
  const c = setup();
  const a = pageEl({ classes: ['a'] });
  c.document.querySelectorAll = () => [a];
  c.enable();
  c.showAllOverlays();
  c.showAllOverlays();
  c.showAllOverlays();
  assert.equal(c.document.body.children.length, 1);
  assert.equal(c.get('overlayElements').size, 1);
});

test('showAllOverlays: オフなら何もしない／マウスのみモードなら全表示のラベルを消す', () => {
  const c = setup();
  const a = pageEl({ classes: ['a'] });
  c.document.querySelectorAll = () => [a];
  c.showAllOverlays(); // 無効のまま
  assert.equal(c.document.body.children.length, 0);

  c.enable();
  c.showAllOverlays();
  assert.equal(c.document.body.children.length, 1);
  c.setMode('mouse_only');
  c.showAllOverlays();
  assert.equal(c.document.body.children.length, 0, 'マウスのみに切り替えたら全表示は消える');
  assert.equal(c.get('overlayPositions').size, 0);
});

test('showAllOverlays: 同じ角に重なるラベルは別の位置に逃げる（全体の流れ）', () => {
  const c = setup();
  // 大きい要素の左上(2,2)に40x12のラベルが付く。小さい要素も左上は同じ → 右上へ逃げるはず
  // 大きい方は1段深い所、小さい方は body 直下（重なった相手が自分より深い・兄弟でもない → 動かさず逃げる）
  const big = pageEl({ classes: ['big'], rect: { left: 0, top: 0, width: 300, height: 200 } });
  const small = pageEl({ classes: ['small'], rect: { left: 0, top: 0, width: 100, height: 100 } });
  big.parentNode = { parentNode: c.document.body };
  small.parentNode = c.document.body;
  c.document.querySelectorAll = () => [small, big];
  c.enable();
  c.showAllOverlays();
  const [bigLabel, smallLabel] = [...c.get('overlayElements').values()];
  assert.equal(bigLabel.style.left, '2px');
  assert.equal(bigLabel.style.top, '2px');
  assert.equal(smallLabel.style.left, '58px', '右上: 100-40-2');
  assert.equal(smallLabel.style.top, '2px');
  assert.equal(smallLabel.style.visibility, 'visible');
});

test('showAllOverlays: 親子で同じ角なら、親のラベルを24px上げて子が左上に入る', () => {
  const c = setup();
  const child = pageEl({ classes: ['child'], rect: { left: 0, top: 100, width: 100, height: 100 } });
  const parent = pageEl({ classes: ['parent'], rect: { left: 0, top: 100, width: 300, height: 200 }, contains: (x) => x === child });
  child.parentNode = parent;
  parent.parentNode = c.document.body;
  c.document.querySelectorAll = () => [child, parent];
  c.enable();
  c.showAllOverlays();
  const labels = [...c.get('overlayElements').values()];
  const parentLabel = labels[0];
  const childLabel = labels[1];
  assert.equal(childLabel.style.top, '102px', '子は左上');
  assert.equal(parentLabel.style.top, '78px', '親は 102 - 24');
  assert.equal(c.get('overlayPositions').get(parent).top, 78, '位置の記録も更新される');
});

// ページ先頭(top:0)の親のラベルを24px上げると負の座標になり、ページの外に出て見えなくなっていた
test('親のラベルを上げても画面外(負の座標)に出ない', () => {
  const c = setup();
  const child = pageEl({ classes: ['child'], rect: { left: 0, top: 0, width: 100, height: 100 } });
  const parent = pageEl({ classes: ['parent'], rect: { left: 0, top: 0, width: 300, height: 200 }, contains: (x) => x === child });
  child.parentNode = parent;
  parent.parentNode = c.document.body;
  c.document.querySelectorAll = () => [child, parent];
  c.enable();
  c.showAllOverlays();
  for (const r of c.get('overlayPositions').values()) assert.ok(r.top >= 0, `top=${r.top}`);
});

// ---------- findBestPosition / shouldMoveElementUp ----------

test('findBestPosition: どの位置も重なるなら左上に戻す', () => {
  const c = setup();
  const ov = c.get('overlayPositions');
  ov.clear();
  // 要素を覆う大きな既存ラベル（親子関係なし＝動かせない）
  ov.set({ parentNode: null, contains: () => false }, { left: 0, top: 0, width: 400, height: 400 });
  const cur = { parentNode: {}, contains: () => false };
  const r = c.findBestPosition({ left: 10, top: 10, width: 200, height: 100 }, 50, 12, cur);
  assert.equal(r.position, 'top-left');
  assert.equal(r.rect.left, 12);
  ov.clear();
});

test('findBestPosition: 画面の右端・下端からはみ出す候補は選ばない', () => {
  const c = setup();
  c.get('overlayPositions').clear();
  // 画面 1000x800。要素が右にはみ出している → top-right は 1000 を超えるので選ばれない
  const r = c.findBestPosition({ left: 900, top: 10, width: 400, height: 100 }, 50, 12, null);
  assert.equal(r.position, 'top-left');
  const r2 = c.findBestPosition({ left: 990, top: 10, width: 8, height: 100 }, 50, 12, null);
  // 左上は右にはみ出す(992+50>1000)ので、収まる右上(946)を選ぶ
  assert.equal(r2.position, 'top-right');
  assert.equal(r2.rect.left, 946);
});

test('shouldMoveElementUp: 兄弟は階層が同じか浅い方、無関係なら浅い方だけ動かす', () => {
  const c = setup();
  const body = c.document.body;
  const root = { parentNode: body, contains: () => false };
  const wrap = { parentNode: root, contains: () => false };
  const deep = { parentNode: wrap, contains: () => false };
  const sibA = { parentNode: wrap, contains: () => false };
  const sibB = { parentNode: wrap, contains: () => false };
  // 兄弟（同じ階層）→ 動かす
  assert.equal(c.shouldMoveElementUp(sibA, sibB), true);
  // 無関係：重なった相手が自分より浅い → 動かす。自分より深い → 動かさない
  const other = { parentNode: body, contains: () => false }; // level 0
  assert.equal(c.shouldMoveElementUp(deep, other), true);
  assert.equal(c.shouldMoveElementUp(other, deep), false);
  // 同じ階層で兄弟でもない → 動かさない
  const cousin = { parentNode: { parentNode: body, contains: () => false }, contains: () => false };
  const cousin2 = { parentNode: { parentNode: body, contains: () => false }, contains: () => false };
  assert.equal(c.shouldMoveElementUp(cousin, cousin2), false);
});

test('moveElementUp: ラベルが無い／位置の記録が無い要素では何も起きない', () => {
  const c = setup();
  assert.doesNotThrow(() => c.moveElementUp({}, 24));
  const el = {};
  const overlay = fakeEl();
  c.get('overlayElements').set(el, overlay); // 位置の記録なし
  c.moveElementUp(el, 24);
  assert.equal(overlay.style.top, undefined);
  c.get('overlayElements').clear();
});

// ---------- 表示モードの切替とマウスのラベル ----------

// addEventListeners で登録されるハンドラを捕まえて動かす
function withHandlers() {
  const c = load('content.js', {
    MutationObserver: class { observe() {} },
  });
  const body = fakeEl({ tag: 'BODY' });
  const handlers = {};
  c.document.body = body;
  c.document.createElement = () => fakeEl();
  c.document.addEventListener = (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); };
  c.window.addEventListener = (type, fn) => { (handlers['w:' + type] = handlers['w:' + type] || []).push(fn); };
  c.window.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
  c.document.querySelectorAll = () => [];
  c.handlers = handlers;
  return c;
}

test('マウスのラベル: 要素に乗ると右上に出て、外れると消え、自分のラベルの上では出ない', () => {
  const c = withHandlers();
  c.get('isOverlayEnabled = true');
  c.addEventListeners();
  const mouseEl = c.get('mouseOverlayElement');
  assert.equal(mouseEl.parentNode, c.document.body, 'マウス用のラベルが body に入る');

  const target = fakeEl({ tag: 'DIV', classes: ['card'] });
  c.handlers.mouseover[0]({ target, clientX: 100, clientY: 200 });
  assert.equal(mouseEl.style.display, 'block');
  assert.equal(mouseEl.style.left, '110px');
  assert.equal(mouseEl.style.top, '170px');
  assert.equal(mouseEl.children.map((s) => s.textContent).join(' '), 'div .card');

  // 動くとついてくる
  c.handlers.mousemove[0]({ clientX: 300, clientY: 400 });
  assert.equal(mouseEl.style.left, '310px');
  assert.equal(mouseEl.style.top, '370px');

  c.handlers.mouseout[0]({});
  assert.equal(mouseEl.style.display, 'none');
  // 隠れている間は動いても位置を更新しない
  c.handlers.mousemove[0]({ clientX: 1, clientY: 1 });
  assert.equal(mouseEl.style.left, '310px');

  // 自分のラベルの上ではラベルを出し直さない
  const own = fakeEl({ tag: 'DIV', classes: [mouseEl.className] });
  c.handlers.mouseover[0]({ target: own, clientX: 5, clientY: 5 });
  assert.equal(mouseEl.style.display, 'none');
});

test('マウスのラベル: オフの間は反応しない／addEventListeners を2回呼んでも二重登録しない', () => {
  const c = withHandlers();
  c.get('isOverlayEnabled = true');
  c.addEventListeners();
  c.addEventListeners();
  assert.equal(c.handlers.mouseover.length, 1);
  assert.equal(c.handlers['w:scroll'].length, 1);

  c.get('isOverlayEnabled = false');
  const mouseEl = c.get('mouseOverlayElement');
  c.handlers.mouseover[0]({ target: fakeEl({ tag: 'DIV', classes: ['x'] }), clientX: 1, clientY: 1 });
  assert.notEqual(mouseEl.style.display, 'block', 'オフなら出ない');
});

test('addEventListeners: マウス用のラベルがページに消されていたら、再度オンにしたとき作り直す', () => {
  const c = withHandlers();
  c.get('isOverlayEnabled = true');
  c.addEventListeners();
  const first = c.get('mouseOverlayElement');
  c.document.body.removeChild(first); // ページ側のスクリプトが body を作り直した想定
  c.addEventListeners();
  const second = c.get('mouseOverlayElement');
  assert.notEqual(second, first);
  assert.equal(second.parentNode, c.document.body);
});

test('removeEventListeners: 全表示のラベルを消し、マウスのラベルも隠す', () => {
  const c = withHandlers();
  const a = pageEl({ classes: ['a'] });
  c.document.querySelectorAll = () => [a];
  c.get('isOverlayEnabled = true');
  c.addEventListeners();
  c.showAllOverlays();
  c.handlers.mouseover[0]({ target: fakeEl({ tag: 'DIV', classes: ['x'] }), clientX: 1, clientY: 1 });
  assert.equal(c.get('overlayElements').size, 1);
  c.removeEventListeners();
  assert.equal(c.get('overlayElements').size, 0);
  assert.equal(c.get('mouseOverlayElement').style.display, 'none');
  assert.equal(c.get('isMouseOverlayVisible'), false);
  // body に残るのはマウス用の1個だけ
  assert.equal(c.document.body.children.length, 1);
});

// ---------- メッセージと初期化 ----------

const L = [];
test('toggleOverlay: 今のサイトのキーだけを書き換え、他のサイトの設定は残す', async () => {
  const stored = { siteSettings: { 'https://other.example': true } };
  const c = load('content.js', {
    chrome: {
      storage: { local: { get(_k, cb) { cb(JSON.parse(JSON.stringify(stored))); }, set(v) { Object.assign(stored, v); } } },
      runtime: { onMessage: { addListener(fn) { L.push(fn); } } },
    },
    MutationObserver: class { observe() {} },
  });
  c.__listeners = L;
  c.document.body = fakeEl({ tag: 'BODY' });
  c.document.createElement = () => fakeEl();
  c.document.querySelectorAll = () => [];
  c.window.location.href = 'https://site.example/page?x=1#y';
  c.window.getComputedStyle = () => ({});
  let resp;
  c.__listeners[0]({ action: 'toggleOverlay', enabled: true }, {}, (r) => { resp = r; });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(resp.success, true);
  assert.deepEqual(JSON.parse(JSON.stringify(stored.siteSettings)), { 'https://other.example': true, 'https://site.example': true });
  assert.equal(c.get('isOverlayEnabled'), true);
});

const L2 = [];
test('toggleOverlay: 保存に失敗したら success:false を返す', async () => {
  const c = load('content.js', {
    chrome: {
      storage: { local: { get() { throw new Error('quota'); }, set() {} } },
      runtime: { onMessage: { addListener(fn) { L2.push(fn); } } },
    },
  });
  c.__listeners = L2;
  let resp;
  c.__listeners[0]({ action: 'toggleOverlay', enabled: false }, {}, (r) => { resp = r; });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(resp)), { success: false });
});

const L3 = [];
test('changeMode: モードを保存し、getStatus がその値を返す', () => {
  const stored = {};
  const c = load('content.js', {
    chrome: {
      storage: { local: { get(_k, cb) { cb({}); }, set(v) { Object.assign(stored, v); } } },
      runtime: { onMessage: { addListener(fn) { L3.push(fn); } } },
    },
  });
  c.__listeners = L3;
  let r1, r2;
  c.__listeners[0]({ action: 'changeMode', mode: 'mouse_only' }, {}, (r) => { r1 = r; });
  c.__listeners[0]({ action: 'getStatus' }, {}, (r) => { r2 = r; });
  assert.equal(r1.success, true);
  assert.equal(stored.displayMode, 'mouse_only');
  assert.deepEqual(JSON.parse(JSON.stringify(r2)), { enabled: false, mode: 'mouse_only' });
});

test('initializeExtension: 今のサイトがオンのときだけラベルを出す。モードの既定は全表示+マウス', async () => {
  const mk = (data, href) => {
    const c = load('content.js', {
      chrome: {
        storage: { local: { get(_k, cb) { cb(JSON.parse(JSON.stringify(data))); }, set() {} } },
        runtime: { onMessage: { addListener() {} } },
      },
      MutationObserver: class { observe() {} },
    });
    c.document.body = fakeEl({ tag: 'BODY' });
    c.document.createElement = () => fakeEl();
    c.document.querySelectorAll = () => [pageEl({ classes: ['a'] })];
    c.window.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
    c.window.location.href = href;
    return c;
  };
  // 別サイトだけオン → 今のサイトは何も出ない
  let c = mk({ siteSettings: { 'https://other.example': true } }, 'https://site.example/');
  await c.initializeExtension();
  assert.equal(c.get('isOverlayEnabled'), false);
  assert.equal(c.document.body.children.length, 0);
  assert.equal(c.get('currentDisplayMode'), 'all_and_mouse');

  // 今のサイトがオン（パスやクエリが違っても同じ origin）
  c = mk({ siteSettings: { 'https://site.example': true }, displayMode: 'mouse_only' }, 'https://site.example/deep/page?q=1');
  await c.initializeExtension();
  assert.equal(c.get('isOverlayEnabled'), true);
  assert.equal(c.get('currentDisplayMode'), 'mouse_only');
  // マウスのみモードでは全表示のラベルは無く、マウス用の1個だけ
  assert.equal(c.get('overlayElements').size, 0);
});

test('moveElementUp: 上げると 0 未満になるときは動かさず false、動かせるときは true', () => {
  const c = setup();
  const ov = c.get('overlayPositions');
  const els = c.get('overlayElements');
  const a = {}; const b = {};
  els.set(a, { style: {} }); ov.set(a, { left: 0, top: 10, width: 50, height: 20 });
  els.set(b, { style: {} }); ov.set(b, { left: 0, top: 30, width: 50, height: 20 });
  assert.equal(c.moveElementUp(a, 24), false);
  assert.equal(ov.get(a).top, 10);
  assert.equal(c.moveElementUp(b, 24), true);
  assert.equal(ov.get(b).top, 6);
});

test('ページ先頭の親子: 親のラベルを動かせないときは子のラベルが別の位置に出て、親と重ならない', () => {
  const c = setup();
  const child = pageEl({ classes: ['child'], rect: { left: 0, top: 0, width: 100, height: 100 } });
  const parent = pageEl({ classes: ['parent'], rect: { left: 0, top: 0, width: 300, height: 200 }, contains: (x) => x === child });
  child.parentNode = parent;
  parent.parentNode = c.document.body;
  c.document.querySelectorAll = () => [child, parent];
  c.enable();
  c.showAllOverlays();
  const pos = c.get('overlayPositions');
  assert.equal(pos.size, 2);
  for (const r of pos.values()) assert.ok(r.top >= 0, `top=${r.top}`);
  const [r1, r2] = [...pos.values()];
  const overlap = r1.left < r2.left + r2.width && r2.left < r1.left + r1.width && r1.top < r2.top + r2.height && r2.top < r1.top + r1.height;
  assert.equal(overlap, false);
});
