function originToMatchPattern(origin) {
  return origin + "/*";
}

// 旧方式（v1.0.1 まで）：英数字以外を全部 "_" に潰すので、my-site.com と my.site.com が同じ ID になっていた。
// 登録済みスクリプトの移し替え（migrateLegacyScripts）でだけ使う。
const LEGACY_ID_PREFIX = "co-";
const ID_PREFIX = "co2-";

function legacyScriptIdForOrigin(origin) {
  const base = LEGACY_ID_PREFIX + origin.replace(/[^a-zA-Z0-9]/g, "_");
  return base.length > 200 ? base.slice(0, 200) : base;
}

// 新方式：encodeURIComponent は別の文字列を必ず別の文字列にするので、別のオリジンが同じ ID にならない。
// 長すぎるときは先頭＋ハッシュ（2種類の32ビット）にして 200 字以内に収める。
function scriptIdForOrigin(origin) {
  const encoded = ID_PREFIX + encodeURIComponent(origin);
  if (encoded.length <= 200) return encoded;
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < origin.length; i++) {
    const c = origin.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 33) + c) >>> 0;
  }
  return encoded.slice(0, 170) + "~" + h1.toString(16) + h2.toString(16);
}

// 旧 ID で登録されたスクリプトを新 ID へ移す。何度呼んでも安全（旧 ID が残っていなければ何もしない）。
// 新 ID の登録に失敗したら旧 ID は消さない（例外で止まる）ので、設定も登録も失われない。
async function migrateLegacyScripts(siteSettings) {
  const existing = await chrome.scripting.getRegisteredContentScripts();
  const legacy = existing
    .map(function (x) { return x.id; })
    .filter(function (id) { return id.indexOf(LEGACY_ID_PREFIX) === 0; });
  if (legacy.length === 0) return;
  for (const origin in siteSettings) {
    if (!Object.prototype.hasOwnProperty.call(siteSettings, origin)) continue;
    if (!siteSettings[origin] || !isHttpOrigin(origin)) continue;
    if (legacy.indexOf(legacyScriptIdForOrigin(origin)) === -1) continue;
    const ok = await chrome.permissions.contains({ origins: [originToMatchPattern(origin)] });
    if (ok) await registerContentScriptForOrigin(origin);
  }
  await chrome.scripting.unregisterContentScripts({ ids: legacy });
}

function isHttpOrigin(origin) {
  return /^https:\/\//.test(origin) || /^http:\/\//.test(origin);
}

async function registerContentScriptForOrigin(origin) {
  if (!isHttpOrigin(origin)) return;
  const id = scriptIdForOrigin(origin);
  const match = originToMatchPattern(origin);
  const existing = await chrome.scripting.getRegisteredContentScripts();
  if (existing.some(function (x) { return x.id === id; })) return;
  await chrome.scripting.registerContentScripts([
    {
      id: id,
      matches: [match],
      js: ["content.js"],
      css: ["content.css"],
      runAt: "document_idle",
    },
  ]);
}

async function unregisterContentScriptForOrigin(origin) {
  const id = scriptIdForOrigin(origin);
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  } catch (e) {
    /* noop */
  }
}

async function syncRegisteredScriptsFromStorage() {
  const data = await chrome.storage.local.get(["siteSettings"]);
  const siteSettings = data.siteSettings || {};
  await migrateLegacyScripts(siteSettings);
  for (const origin in siteSettings) {
    if (!Object.prototype.hasOwnProperty.call(siteSettings, origin)) continue;
    if (!siteSettings[origin]) continue;
    if (!isHttpOrigin(origin)) continue;
    const ok = await chrome.permissions.contains({ origins: [originToMatchPattern(origin)] });
    if (ok) {
      await registerContentScriptForOrigin(origin);
    }
  }
  for (const origin2 in siteSettings) {
    if (!Object.prototype.hasOwnProperty.call(siteSettings, origin2)) continue;
    if (siteSettings[origin2]) continue;
    if (!isHttpOrigin(origin2)) continue;
    await unregisterContentScriptForOrigin(origin2);
  }
}

async function registerAndInjectTab(origin, tabId) {
  await registerContentScriptForOrigin(origin);
  // すでに content script が入っているタブには二重に入れない
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { action: "ping" });
    if (pong && pong.pong) return;
  } catch (e) {
    /* 未注入。下で入れる */
  }
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tabId }, files: ["content.css"] });
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ["content.js"] });
  } catch (e) {
    /* 注入できないページ（chrome://、ウェブストアなど） */
  }
}

chrome.runtime.onInstalled.addListener(function () {
  syncRegisteredScriptsFromStorage();
});

chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  if (request.action === "registerAndInject") {
    registerAndInjectTab(request.origin, request.tabId).then(function () {
      sendResponse({ success: true });
    }).catch(function (e) {
      console.error("registerAndInject failed:", e);
      sendResponse({ success: false });
    });
    return true;
  }
  if (request.action === "unregisterOrigin") {
    unregisterContentScriptForOrigin(request.origin).then(function () {
      sendResponse({ success: true });
    }).catch(function () {
      sendResponse({ success: false });
    });
    return true;
  }
  if (request.action === "syncRegisteredScripts") {
    syncRegisteredScriptsFromStorage().then(function () {
      sendResponse({ success: true });
    }).catch(function (e) {
      console.error("syncRegisteredScripts failed:", e);
      sendResponse({ success: false });
    });
    return true;
  }
  return undefined;
});
