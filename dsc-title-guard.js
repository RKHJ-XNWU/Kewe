/* ============================================================
 * dsc-title-guard.js —— 页面标题（document.title）兜底守护
 * ------------------------------------------------------------
 * 背景：浏览器在 <title> 为空时会把标签页标题退化成 URL（只剩地址）。
 * 只要标题被任何脚本、翻译层或动态渲染短暂清空，就会出现「浏览器
 * 只显示 127.0.0.1:9999」的观感。
 *
 * 本模块只做一件事：保证 document.title 永远非空。
 *  · 不覆盖已有标题（i18n 翻译出的 KEWE / 聚维 等原样保留）
 *  · 仅在标题为空或全空白时，回填品牌名
 *  · 在 DOMContentLoaded / load / pageshow / 重新可见 / head 变更时复查
 * ============================================================ */
(function () {
    'use strict';

    var BRAND = '聚维';

    function head() {
        return document.head || document.documentElement;
    }

    function titleEl() {
        var h = head();
        if (!h) return null;
        var el = h.querySelector ? h.querySelector('title') : null;
        if (el) return el;
        el = document.createElement('title');
        h.appendChild(el);
        return el;
    }

    function ensure() {
        var cur = '';
        try { cur = document.title || ''; } catch (e) { cur = ''; }
        if (cur.replace(/\s+/g, '') !== '') return false;
        var el = titleEl();
        if (el) el.textContent = BRAND;
        try { document.title = BRAND; } catch (e) { }
        return true;
    }

    // 立即执行一次：脚本位于 <head> 内、<title> 之后，此时已可写入
    ensure();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensure);
    }
    window.addEventListener('load', ensure);
    window.addEventListener('pageshow', ensure);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) ensure();
    });

    // head 内的 title 被替换 / 清空时立即补回
    try {
        var mo = new MutationObserver(function () { ensure(); });
        mo.observe(head(), { childList: true, subtree: true, characterData: true });
    } catch (e) { }

    window.DSC_ENSURE_TITLE = ensure;
})();
