const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

const stubEl = () => ({ classList: { add() {}, remove() {} }, addEventListener() {}, style: {} });
const p = load('popup.js', {
  document: { getElementById: stubEl, addEventListener() {}, readyState: 'loading' },
});

test('popup getSiteKey: origin を返す', () => {
  assert.equal(p.getSiteKey('https://a.com:8080/x'), 'https://a.com:8080');
  assert.equal(p.getSiteKey('???'), '???');
});

test('欠陥: chrome:// や about:blank の getSiteKey が "null" になり全部同じキーで衝突する', { todo: 'URL.origin が opaque origin で "null" を返す' }, () => {
  assert.notEqual(p.getSiteKey('chrome://extensions'), p.getSiteKey('about:blank'));
  assert.notEqual(p.getSiteKey('chrome://extensions'), 'null');
});
