// オーバーレイ表示の状態管理
let isOverlayEnabled = false;
let overlayElements = new Map(); // 要素ごとのオーバーレイを管理
let overlayPositions = new Map(); // オーバーレイの位置情報を管理
let currentUrl = null; // 現在のURLを管理
let mouseOverlayElement = null; // マウスオーバー用のオーバーレイ要素
let isMouseOverlayVisible = false; // マウスオーバーオーバーレイの表示状態

// 表示モードの定義
const DISPLAY_MODES = {
    ALL_AND_MOUSE: 'all_and_mouse', // 全表示 + マウスオーバー
    MOUSE_ONLY: 'mouse_only'        // マウスオーバーのみ
};

let currentDisplayMode = DISPLAY_MODES.ALL_AND_MOUSE; // デフォルトモード

// 自分のオーバーレイに付けるクラス名。ページ側の .mouse-overlay などと衝突しないよう接頭辞を付ける
const OVERLAY_CLASS = '__class-overlay-ext-label';
const MOUSE_OVERLAY_CLASS = '__class-overlay-ext-hover';

// 要素が自分のオーバーレイ（またはその中のspan）かどうか
function isOwnOverlayNode(node) {
    if (!node || node.nodeType !== 1) {
        // テキストノードなどは親で判定
        return !!(node && node.parentElement && isOwnOverlayNode(node.parentElement));
    }
    return !!(node.closest && node.closest('.' + OVERLAY_CLASS + ', .' + MOUSE_OVERLAY_CLASS));
}

// MutationObserver の変化がすべて自分のオーバーレイ由来か（自分の描画で再描画が走り続けるのを防ぐ）
function isOnlyOwnMutations(mutations) {
    for (const m of mutations) {
        if (isOwnOverlayNode(m.target)) continue;
        if (m.type === 'childList') {
            const nodes = Array.from(m.addedNodes).concat(Array.from(m.removedNodes));
            if (nodes.length > 0 && nodes.every(n => n.nodeType === 1 && n.classList &&
                (n.classList.contains(OVERLAY_CLASS) || n.classList.contains(MOUSE_OVERLAY_CLASS)))) {
                continue;
            }
        }
        return false;
    }
    return true;
}

// 再描画を間引く（スクロール・リサイズ・DOM変化が続いても delay ごとに1回だけ描き直す）
let redrawTimer = null;
function scheduleRedraw(delay) {
    if (redrawTimer !== null) return;
    redrawTimer = setTimeout(function () {
        redrawTimer = null;
        if (isOverlayEnabled) showAllOverlays();
    }, delay);
}

// タグ名・クラス名・IDを色分けしたspanとしてoverlayに組み立てる（textContentで入れるのでページ由来の文字はHTMLとして解釈されない）
function renderOverlayLabels(overlay, tagName, classes, id) {
    // 既存の中身をクリア
    overlay.textContent = '';

    const addSpan = (text, style) => {
        const span = document.createElement('span');
        span.style.cssText = style;
        span.textContent = text;
        overlay.appendChild(span);
    };

    // タグ名（青背景、白文字、太字）
    if (tagName) {
        addSpan(tagName, 'background: rgba(33, 150, 243, 0.9); color: white; padding: 1px 4px; border-radius: 2px; font-weight: bold; margin-right: 2px;');
    }

    // クラス名（緑背景、白文字、通常）
    if (classes) {
        addSpan(classes, 'background: rgba(34, 139, 34, 0.9); color: white; padding: 1px 4px; border-radius: 2px; margin-right: 2px;');
    }

    // ID（紫背景、白文字、イタリック）
    if (id) {
        addSpan(id, 'background: rgba(156, 39, 176, 0.9); color: white; padding: 1px 4px; border-radius: 2px; font-style: italic;');
    }
}

// オーバーレイ要素を作成する関数
function createOverlayElement(element) {
    const overlay = document.createElement('div');
    overlay.className = OVERLAY_CLASS;

    // 要素の情報を取得
    const tagName = getElementTagName(element);
    const classes = getElementClasses(element);
    const id = getElementId(element);

    renderOverlayLabels(overlay, tagName, classes, id);

    overlay.style.cssText = `
    position: absolute;
    background: transparent;
    color: white;
    padding: 2px 6px;
    border-radius: 3px;
    font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
    font-size: 10px;
    pointer-events: none;
    z-index: 999999;
    white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    border: none;
    max-width: 200px;
    word-break: break-all;
    line-height: 1.2;
  `;

    return overlay;
}

// マウスオーバー用のオーバーレイ要素を作成する関数
function createMouseOverlayElement(element) {
    const overlay = document.createElement('div');
    overlay.className = MOUSE_OVERLAY_CLASS;

    // 要素の情報を取得
    const tagName = getElementTagName(element);
    const classes = getElementClasses(element);
    const id = getElementId(element);

    renderOverlayLabels(overlay, tagName, classes, id);

    overlay.style.cssText = `
    position: fixed;
    background: transparent;
    color: white;
    padding: 2px 6px;
    border-radius: 3px;
    font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
    font-size: 10px;
    pointer-events: none;
    z-index: 1000000;
    white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    border: none;
    max-width: 200px;
    word-break: break-all;
    line-height: 1.2;
    display: none;
  `;

    return overlay;
}

// 要素のクラス名を取得する関数
function getElementClasses(element) {
    if (!element || !element.classList) {
        return '';
    }

    const classes = Array.from(element.classList);
    if (classes.length === 0) {
        return '';
    }

    return classes.map(cls => '.' + cls).join(' ');
}

// 要素のIDを取得する関数
function getElementId(element) {
    if (!element || !element.id) {
        return '';
    }

    return '#' + element.id;
}

// 要素のタグ名を取得する関数
function getElementTagName(element) {
    if (!element || !element.tagName) {
        return '';
    }

    return element.tagName.toLowerCase();
}

// 要素の完全な情報を取得する関数
function getElementInfo(element) {
    const tagName = getElementTagName(element);
    const classes = getElementClasses(element);
    const id = getElementId(element);

    // タグ.クラス名.IDの形式で結合
    let info = tagName;
    if (classes) {
        info += classes;
    }
    if (id) {
        info += id;
    }

    return info;
}

// 要素の位置とサイズを取得する関数
function getElementPosition(element) {
    const rect = element.getBoundingClientRect();
    const scrollX = window.pageXOffset || document.documentElement.scrollLeft;
    const scrollY = window.pageYOffset || document.documentElement.scrollTop;

    return {
        left: rect.left + scrollX,
        top: rect.top + scrollY,
        width: rect.width,
        height: rect.height
    };
}

// オーバーレイの可能な位置を定義
const OVERLAY_POSITIONS = {
    TOP_LEFT: 'top-left',
    TOP_RIGHT: 'top-right',
    BOTTOM_LEFT: 'bottom-left',
    BOTTOM_RIGHT: 'bottom-right',
    CENTER: 'center'
};

// 位置に応じたオーバーレイの座標を計算
function calculateOverlayPosition(elementRect, position, overlayWidth, overlayHeight) {
    const margin = 2; // 要素からのマージン

    switch (position) {
        case OVERLAY_POSITIONS.TOP_LEFT:
            return {
                left: elementRect.left + margin,
                top: elementRect.top + margin
            };
        case OVERLAY_POSITIONS.TOP_RIGHT:
            return {
                left: elementRect.left + elementRect.width - overlayWidth - margin,
                top: elementRect.top + margin
            };
        case OVERLAY_POSITIONS.BOTTOM_LEFT:
            return {
                left: elementRect.left + margin,
                top: elementRect.top + elementRect.height - overlayHeight - margin
            };
        case OVERLAY_POSITIONS.BOTTOM_RIGHT:
            return {
                left: elementRect.left + elementRect.width - overlayWidth - margin,
                top: elementRect.top + elementRect.height - overlayHeight - margin
            };
        case OVERLAY_POSITIONS.CENTER:
            return {
                left: elementRect.left + (elementRect.width - overlayWidth) / 2,
                top: elementRect.top + (elementRect.height - overlayHeight) / 2
            };
        default:
            return {
                left: elementRect.left + margin,
                top: elementRect.top + margin
            };
    }
}

// 2つの矩形が重なっているかチェック
function isOverlapping(rect1, rect2) {
    return !(rect1.left + rect1.width < rect2.left ||
        rect2.left + rect2.width < rect1.left ||
        rect1.top + rect1.height < rect2.top ||
        rect2.top + rect2.height < rect1.top);
}

// 要素の親子関係を判定
function isParentChild(parentElement, childElement) {
    return parentElement.contains(childElement) && parentElement !== childElement;
}

// 要素の兄弟関係を判定
function areSiblings(element1, element2) {
    return element1.parentNode === element2.parentNode && element1 !== element2;
}

// 要素の階層レベルを取得
function getElementLevel(element) {
    let level = 0;
    let current = element.parentNode;
    while (current && current !== document.body) {
        level++;
        current = current.parentNode;
    }
    return level;
}

// オーバーレイの重なりを検出して最適な位置を選択
function findBestPosition(elementRect, overlayWidth, overlayHeight, currentElement) {
    const positions = Object.values(OVERLAY_POSITIONS);
    // 座標はページ全体（スクロール量込み）なので、画面の大きさではなくページの大きさと比べる
    const docEl = document.documentElement || {};
    const pageWidth = Math.max(docEl.scrollWidth || 0, window.innerWidth);
    const pageHeight = Math.max(docEl.scrollHeight || 0, window.innerHeight);

    for (const position of positions) {
        const overlayRect = calculateOverlayPosition(elementRect, position, overlayWidth, overlayHeight);

        // 画面外に出ないかチェック
        if (overlayRect.left < 0 || overlayRect.top < 0 ||
            overlayRect.left + overlayWidth > pageWidth ||
            overlayRect.top + overlayHeight > pageHeight) {
            continue;
        }

        // 既存のオーバーレイとの重なりをチェック
        let hasOverlap = false;
        let overlappingElement = null;

        for (const [existingElement, existingRect] of overlayPositions) {
            if (isOverlapping(overlayRect, existingRect)) {
                hasOverlap = true;
                overlappingElement = existingElement;
                break;
            }
        }

        if (!hasOverlap) {
            return { position, rect: overlayRect };
        }

        // 重なっている場合、親要素または兄要素を上に移動
        if (overlappingElement && currentElement) {
            const shouldMoveUp = shouldMoveElementUp(currentElement, overlappingElement);
            if (shouldMoveUp) {
                // 親要素または兄要素を上に24px移動。ページ上端などで動かせないときは、この位置を諦めて次の候補へ
                if (moveElementUp(overlappingElement, 24)) {
                    return { position, rect: overlayRect };
                }
            }
        }
    }

    // 重ならない位置が見つからない場合は左上を返す
    return {
        position: OVERLAY_POSITIONS.TOP_LEFT,
        rect: calculateOverlayPosition(elementRect, OVERLAY_POSITIONS.TOP_LEFT, overlayWidth, overlayHeight)
    };
}

// 要素を上に移動すべきかどうかを判定
function shouldMoveElementUp(currentElement, overlappingElement) {
    // 親子関係の場合、親要素を移動
    if (isParentChild(overlappingElement, currentElement)) {
        return true;
    }

    // 兄弟関係の場合、兄要素を移動
    if (areSiblings(currentElement, overlappingElement)) {
        const currentLevel = getElementLevel(currentElement);
        const overlappingLevel = getElementLevel(overlappingElement);
        return overlappingLevel <= currentLevel;
    }

    // 階層レベルが低い（親に近い）要素を移動
    const currentLevel = getElementLevel(currentElement);
    const overlappingLevel = getElementLevel(overlappingElement);
    return overlappingLevel < currentLevel;
}

// 要素のオーバーレイを上に移動
// 動かしたら true。動かせない（ラベルがない・上げると画面の外に出る）ときは false
function moveElementUp(element, offset) {
    const overlay = overlayElements.get(element);
    if (overlay) {
        const currentRect = overlayPositions.get(element);
        if (currentRect) {
            if (currentRect.top - offset < 0) return false;
            const newRect = {
                ...currentRect,
                top: currentRect.top - offset
            };

            // オーバーレイの位置を更新
            overlay.style.top = newRect.top + 'px';
            overlayPositions.set(element, newRect);
            return true;
        }
    }
    return false;
}

// すべての要素にオーバーレイを表示する関数
function showAllOverlays() {
    if (!isOverlayEnabled) return;
    
    // マウスオーバーのみモードの場合は全要素表示をスキップ
    if (currentDisplayMode === DISPLAY_MODES.MOUSE_ONLY) {
        // 全要素表示のオーバーレイをクリア
        clearAllOverlays();
        return;
    }
    
    // 既存のオーバーレイをクリア
    clearAllOverlays();

    // ページ内のすべての要素を取得
    const allElements = document.querySelectorAll('*');

    // 要素をサイズ順にソート（大きい要素から処理）
    const sortedElements = Array.from(allElements)
        .filter(element => !shouldSkipElement(element))
        .map(element => ({
            element,
            info: getElementInfo(element),
            position: getElementPosition(element)
        }))
        .filter(item => item.info && item.position.width > 0 && item.position.height > 0)
        .sort((a, b) => (b.position.width * b.position.height) - (a.position.width * a.position.height));

    sortedElements.forEach(item => {
        const { element, info, position } = item;

        // オーバーレイ要素を作成（一時的にDOMに追加してサイズを取得）
        const overlay = createOverlayElement(element);
        overlay.style.visibility = 'hidden'; // 一時的に非表示
        document.body.appendChild(overlay);

        // オーバーレイのサイズを取得
        const overlayRect = overlay.getBoundingClientRect();
        const overlayWidth = overlayRect.width;
        const overlayHeight = overlayRect.height;

        // 最適な位置を検索
        const bestPosition = findBestPosition(position, overlayWidth, overlayHeight, element);

        // オーバーレイを最適な位置に配置
        overlay.style.left = bestPosition.rect.left + 'px';
        overlay.style.top = bestPosition.rect.top + 'px';
        overlay.style.visibility = 'visible'; // 表示

        // 位置情報を保存
        overlayPositions.set(element, {
            left: bestPosition.rect.left,
            top: bestPosition.rect.top,
            width: overlayWidth,
            height: overlayHeight
        });

        overlayElements.set(element, overlay);
    });
}

// スキップすべき要素かどうかを判定
function shouldSkipElement(element) {
    // オーバーレイ要素自体（とその中のspan）はスキップ
    if (isOwnOverlayNode(element)) return true;

    // 非表示要素はスキップ
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return true;

    // サイズが極小の要素はスキップ
    const rect = element.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return true;

    // タグ名、クラス名、IDがすべてない要素はスキップ
    const info = getElementInfo(element);
    if (!info || info.trim() === '') return true;

    return false;
}

// すべてのオーバーレイをクリアする関数
function clearAllOverlays() {
    overlayElements.forEach(overlay => {
        if (overlay && overlay.parentNode) {
            overlay.parentNode.removeChild(overlay);
        }
    });
    overlayElements.clear();
    overlayPositions.clear();
}

// マウスオーバー時のオーバーレイ表示
function showMouseOverlay(element, event) {
    if (!isOverlayEnabled || !mouseOverlayElement) return;

    // 要素の情報を更新
    const tagName = getElementTagName(element);
    const classes = getElementClasses(element);
    const id = getElementId(element);

    renderOverlayLabels(mouseOverlayElement, tagName, classes, id);

    // マウス位置にオーバーレイを配置
    const x = event.clientX + 10;
    const y = event.clientY - 30;

    mouseOverlayElement.style.left = x + 'px';
    mouseOverlayElement.style.top = y + 'px';
    mouseOverlayElement.style.display = 'block';
    isMouseOverlayVisible = true;
}

// マウスオーバー時のオーバーレイ非表示
function hideMouseOverlay() {
    if (mouseOverlayElement) {
        mouseOverlayElement.style.display = 'none';
        isMouseOverlayVisible = false;
    }
}

// マウス移動時のオーバーレイ位置更新
function updateMouseOverlayPosition(event) {
    if (!isMouseOverlayVisible || !mouseOverlayElement) return;

    const x = event.clientX + 10;
    const y = event.clientY - 30;

    mouseOverlayElement.style.left = x + 'px';
    mouseOverlayElement.style.top = y + 'px';
}

// イベントリスナーを追加する関数
let listenersAdded = false;
function addEventListeners() {
    // 二重登録を防ぐ（オン→オフ→オンで増えないように）
    if (listenersAdded) {
        if (!mouseOverlayElement || !mouseOverlayElement.isConnected) {
            mouseOverlayElement = createMouseOverlayElement(document.body);
            document.body.appendChild(mouseOverlayElement);
        }
        return;
    }
    listenersAdded = true;
    // マウスオーバー用のオーバーレイ要素を作成
    if (!mouseOverlayElement) {
        mouseOverlayElement = createMouseOverlayElement(document.body);
        document.body.appendChild(mouseOverlayElement);
    }

    // マウスイベントリスナー
    document.addEventListener('mouseover', function (event) {
        if (!isOverlayEnabled) return;

        // オーバーレイ要素自体はスキップ
        if (isOwnOverlayNode(event.target)) return;

        // 要素の情報を取得
        const tagName = getElementTagName(event.target);
        const classes = getElementClasses(event.target);
        const id = getElementId(event.target);

        // タグ名、クラス名、IDがすべてない要素はスキップ
        if (!tagName && !classes && !id) return;

        showMouseOverlay(event.target, event);
    });

    document.addEventListener('mouseout', function (event) {
        if (!isOverlayEnabled) return;
        hideMouseOverlay();
    });

    document.addEventListener('mousemove', function (event) {
        if (!isOverlayEnabled) return;
        updateMouseOverlayPosition(event);
    });

    // スクロール時にオーバーレイを更新
    window.addEventListener('scroll', function () {
        if (isOverlayEnabled) {
            scheduleRedraw(150);
        }
    }, { passive: true });

    // ウィンドウリサイズ時にオーバーレイを更新
    window.addEventListener('resize', function () {
        if (isOverlayEnabled) {
            scheduleRedraw(150);
        }
    });

    // DOM変更を監視してオーバーレイを更新
    const observer = new MutationObserver(function (mutations) {
        if (!isOverlayEnabled) return;
        // 自分のオーバーレイを足した・消しただけの変化は無視する（無視しないと描き直しが止まらない）
        if (isOnlyOwnMutations(mutations)) return;
        // 少し遅延させてから更新（パフォーマンス向上）
        scheduleRedraw(100);
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
    });
}

// イベントリスナーを削除する関数
function removeEventListeners() {
    // 既存のオーバーレイをクリア
    clearAllOverlays();

    // マウスオーバーオーバーレイを非表示
    hideMouseOverlay();
}

// 現在のURLを取得
function getCurrentUrl() {
    return window.location.href;
}

// サイトごとの設定キーを生成
function getSiteKey(url) {
    try {
        const urlObj = new URL(url);
        return urlObj.origin; // プロトコル + ドメイン + ポート
    } catch (error) {
        return url; // URL解析に失敗した場合は元のURLを使用
    }
}

// サイトごとの設定を取得
function getSiteSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['siteSettings'], function (result) {
            resolve(result.siteSettings || {});
        });
    });
}

// サイトごとの設定を保存
function setSiteSettings(siteSettings) {
    chrome.storage.local.set({ siteSettings: siteSettings });
}

// 拡張機能の状態を初期化
async function initializeExtension() {
    currentUrl = getCurrentUrl();
    const siteKey = getSiteKey(currentUrl);

    // サイトごとの設定を取得
    const siteSettings = await getSiteSettings();
    isOverlayEnabled = siteSettings[siteKey] || false;

    // 表示モードの設定を取得
    const modeSettings = await getModeSettings();
    currentDisplayMode = modeSettings.displayMode || DISPLAY_MODES.ALL_AND_MOUSE;

    if (isOverlayEnabled) {
        addEventListeners();
        showAllOverlays();
    }
}

// 表示モードの設定を取得
function getModeSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['displayMode'], function (result) {
            resolve(result);
        });
    });
}

// 表示モードの設定を保存
function setModeSettings(displayMode) {
    chrome.storage.local.set({ displayMode: displayMode });
}

// メッセージリスナー（popupからの制御）
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
    if (request.action === 'toggleOverlay') {
        isOverlayEnabled = request.enabled;
        currentUrl = getCurrentUrl();
        const siteKey = getSiteKey(currentUrl);

        if (isOverlayEnabled) {
            addEventListeners();
            showAllOverlays();
        } else {
            removeEventListeners();
        }

        // サイトごとの設定を保存してから返事する（返事を待たせるので true を返す）
        getSiteSettings().then(function (siteSettings) {
            siteSettings[siteKey] = isOverlayEnabled;
            setSiteSettings(siteSettings);
            sendResponse({ success: true });
        }).catch(function () {
            sendResponse({ success: false });
        });
        return true;
    }

    if (request.action === 'changeMode') {
        currentDisplayMode = request.mode;
        setModeSettings(currentDisplayMode);
        
        // 現在有効な場合は表示を更新
        if (isOverlayEnabled) {
            // 全要素表示のオーバーレイをクリア
            clearAllOverlays();
            // 新しいモードに応じて表示を更新
            showAllOverlays();
        }
        
        sendResponse({ success: true });
    }

    if (request.action === 'getStatus') {
        sendResponse({
            enabled: isOverlayEnabled,
            mode: currentDisplayMode
        });
    }

    if (request.action === 'ping') {
        sendResponse({ pong: true });
    }
});

// ページ読み込み完了後に初期化
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeExtension);
} else {
    initializeExtension();
}
