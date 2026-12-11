/* ============================================================
 * dsc-table-hint.js —— 表格「能否左右滑动」的可见化提示
 * ------------------------------------------------------------
 * 问题：表格有时能横滑、有时不能，用户无从判断，
 *       该滑的不滑、不该滑的乱滑。
 * 做法：运行时实测 scrollWidth 与 clientWidth，
 *       只有真的溢出才挂 .dsc-tbl-scrollable，
 *       由 CSS 画出右侧渐隐 + 底部提示条。
 * 不溢出 → 不加类 → 没有任何提示，看起来就是一张静态表。
 * ============================================================ */
(function () {
    'use strict';
    if (window.__dscTblHintBound) return;
    window.__dscTblHintBound = true;

    // 源语言键（日语，与 i18n 的源文一致）
    var HINT_JA = '←　左右にスワイプで全体を表示　→';
    var BOT_CLASS = 'dsc-tbl-hint-bot';

    function hintText() {
        try {
            if (typeof window.t === 'function') {
                var s = window.t(HINT_JA);
                if (s) return String(s);
            }
        } catch (e) { }
        return HINT_JA;
    }

    // 底部提示节点：不存在就建，建完返回
    function ensureBot(wrap) {
        var b = wrap.querySelector(':scope > .' + BOT_CLASS);
        if (b) return b;
        b = document.createElement('div');
        b.className = BOT_CLASS;
        b.setAttribute('aria-hidden', 'true');
        wrap.appendChild(b);
        return b;
    }

    // 写底部文案；空串即隐藏（CSS 靠 .dsc-tbl-scrollable 控制 display）
    function setBot(wrap, txt) {
        var b = ensureBot(wrap);
        if (!txt) {
            if (b.textContent) b.textContent = '';
            b.removeAttribute('data-i18n');
            return;
        }
        if (b.textContent !== txt) b.textContent = txt;
        // 去掉 data-i18n，避免全局 i18n 二次替换成别的语言
        b.removeAttribute('data-i18n');
    }

    // 单个滚动容器：判定 + 打标
    function update(sc) {
        var wrap = sc.parentNode;
        while (wrap && wrap.nodeType === 1 && !wrap.classList.contains('dsc-table-wrap')) {
            wrap = wrap.parentNode;
        }
        if (!wrap || wrap.nodeType !== 1) return;

        // 2px 容差：避免子像素舍入把「刚好放下」误判成溢出
        var over = sc.scrollWidth - sc.clientWidth;
        if (over <= 2) {
            wrap.classList.remove('dsc-tbl-scrollable', 'dsc-tbl-at-start', 'dsc-tbl-at-end');
            wrap.removeAttribute('data-scroll-hint');
            setBot(wrap, '');
            return;
        }

        var atStart = sc.scrollLeft <= 2;
        var atEnd = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 2;

        wrap.classList.add('dsc-tbl-scrollable');
        wrap.classList.toggle('dsc-tbl-at-start', atStart);
        wrap.classList.toggle('dsc-tbl-at-end', atEnd);

        var txt = hintText();
        if (wrap.getAttribute('data-scroll-hint') !== txt) {
            wrap.setAttribute('data-scroll-hint', txt);
        }
        setBot(wrap, txt);
    }

    function updateAll() {
        var list = document.querySelectorAll('.dsc-table-scroll');
        for (var i = 0; i < list.length; i++) update(list[i]);
    }

    // 滚动位置变化：更新渐隐显示方向
    var rafPending = false;
    var dirty = [];
    function onScroll(ev) {
        var t = ev.target;
        if (!t || !t.classList || !t.classList.contains('dsc-table-scroll')) return;
        if (dirty.indexOf(t) < 0) dirty.push(t);
        if (rafPending) return;
        rafPending = true;
        (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(function () {
            rafPending = false;
            var arr = dirty;
            dirty = [];
            for (var i = 0; i < arr.length; i++) update(arr[i]);
        });
    }

    // 新消息 / 流式渲染：只处理新增节点里含表格的那部分，
    // 不因一条消息插入就把历史里上百张表全量重算。
    var pending = [];
    var scanRaf = false;

    function scanNode(node) {
        if (!node || node.nodeType !== 1) return;
        if (node.classList && node.classList.contains('dsc-table-scroll')) {
            if (pending.indexOf(node) < 0) pending.push(node);
            return;
        }
        if (!node.querySelectorAll) return;
        var inner = node.querySelectorAll('.dsc-table-scroll');
        for (var i = 0; i < inner.length; i++) {
            if (pending.indexOf(inner[i]) < 0) pending.push(inner[i]);
        }
    }

    function flushScan() {
        scanRaf = false;
        var arr = pending;
        pending = [];
        for (var i = 0; i < arr.length; i++) update(arr[i]);
    }

    var mo = null;
    if (window.MutationObserver) {
        mo = new MutationObserver(function (records) {
            var hit = false;
            for (var i = 0; i < records.length; i++) {
                var r = records[i];
                if (r.type !== 'childList') continue;
                for (var k = 0; k < r.addedNodes.length; k++) {
                    scanNode(r.addedNodes[k]);
                    hit = true;
                }
            }
            if (!hit || scanRaf) return;
            scanRaf = true;
            (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(flushScan);
        });
        try {
            mo.observe(document.body, { childList: true, subtree: true });
        } catch (e) { }
    }

    // 旋转屏幕 / 分栏变化：宽度变了，能否滑的结论也要跟着变
    var rt = null;
    window.addEventListener('resize', function () {
        if (rt) clearTimeout(rt);
        rt = setTimeout(updateAll, 160);
    }, { passive: true });

    // 语言切换：重写提示条文案
    window.addEventListener('dsc:langchange', function () {
        var list = document.querySelectorAll('.dsc-table-wrap[data-scroll-hint]');
        var txt = hintText();
        for (var i = 0; i < list.length; i++) {
            list[i].setAttribute('data-scroll-hint', txt);
            setBot(list[i], txt);
        }
    });

    document.addEventListener('scroll', onScroll, true);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            setTimeout(updateAll, 60);
        });
    } else {
        setTimeout(updateAll, 60);
    }

    // 调试入口：控制台可手动重算
    window.dscTableHintRefresh = updateAll;
})();
