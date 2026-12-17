// テスト共通の小道具：最小の DOM 風スタブ
function fakeEl(opts = {}) {
  const el = {
    style: {},
    className: '',
    tagName: opts.tag,
    id: opts.id || '',
    classList: Object.assign(opts.classes || [], {
      contains(c) { return (opts.classes || []).includes(c) || el.className === c; },
    }),
    nodeType: 1,
    closest(sel) {
      // '.a, .b' 形式だけ対応（自分と親をたどる）
      const names = sel.split(',').map((x) => x.trim().replace(/^\./, ''));
      for (let n = el; n; n = n.parentNode) if (names.some((c) => n.classList && n.classList.contains(c))) return n;
      return null;
    },
    children: [],
    parentNode: opts.parentNode || null,
    _text: '',
    appendChild(ch) { el.children.push(ch); ch.parentNode = el; return ch; },
    removeChild(ch) { el.children = el.children.filter((x) => x !== ch); ch.parentNode = null; return ch; },
    contains: opts.contains || (() => false),
    getBoundingClientRect: () => opts.rect || { left: 0, top: 0, width: 40, height: 12 },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return el._text; },
    set(v) { el._text = v; if (v === '') el.children.length = 0; },
  });
  Object.defineProperty(el, 'isConnected', { get() { return !!el.parentNode; } });
  return el;
}

module.exports = { fakeEl };
