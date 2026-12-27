/* ============================================================
 * dsc-settings-acc.js —— 設定ダイアログのタブ切替
 *
 * 背景：設定ダイアログには DeepSeek(ds)・リレー(st)・豆包(db)・
 * モデル自動ルーティング(mr) の四塊が同居しており、一枚の長い
 * スクロールになっていた。塊ごとにタブで切り替え、常に一つだけ表示する。
 *
 * 触るのは表示状態（属性と class）だけ。入力値・保存処理・DOM 順序は変えない。
 * ============================================================ */
(function () {
    'use strict';

    var BAR_ID = 'dscSettingsTabs';
    var BODY_SEL = '#dscSettingsOverlay .dsc-settings-body';

    // key は既存 DOM の識別子、src は日本語の源文（I18N が自動翻訳する）
    // 豆包カード内部の小タブ（カードが縦に長すぎるため三分割）
    var DB_PANELS = [
        { key: 'key', src: 'キー', ids: ['dscDbApiKey', 'dscDbAudioGenKey', 'dscDbSearchKey', 'dscDbAstKey', 'dscDbBaseUrl'] },
        { key: 'model', src: 'モデル', ids: ['dscDbChatModel', 'dscDbImageModel', 'dscDbVideoModel', 'dscDbModelList', 'dscDbCustomModel', 'dscDbAddModel'] },
        { key: 'audio', src: '音声', ids: ['dscDbTtsModel', 'dscDbPodcastModel', 'dscDbAsrModel', 'dscDbTranslateModel', 'dscDbRealtimeModel', 'dscDbTtsRes'] },
        { key: 'ext', src: 'その他', ids: ['dscDbRtcAk', 'dscDbRtcSk', 'dscDbS2sAppId', 'dscDbS2sToken', 'dscDbFastMode', 'dscDbWikiDouyin', 'dscDbAutoRoute', 'dscDbWatermark'] }
    ];

    var TABS = [
        { key: 'ds', src: 'DeepSeek' },
        { key: 'db', src: '豆包' },
        { key: 'mr', src: '自動ルーティング' },
        { key: 'cache', src: 'キャッシュ' },
        { key: 'st', src: 'リレー' }
    ];

    function T(s) {
        try {
            if (window.I18N && typeof window.I18N.t === 'function') return window.I18N.t(s);
        } catch (e) {}
        return s;
    }

    function bodyEl() {
        return document.querySelector(BODY_SEL);
    }

    function known(key) {
        for (var i = 0; i < TABS.length; i++) if (TABS[i].key === key) return true;
        return false;
    }

    function dimKey() {
        var d = 'ds';
        try {
            if (window.dscDimOn) d = window.dscDimOn() || 'ds';
        } catch (e) {}
        if (d !== 'db' && d !== 'st') d = 'ds';
        // st は全面的に停止済みなので既定では開かない
        if (d === 'st') d = 'ds';
        return d;
    }

    function panelOf(key) {
        if (key === 'ds' || key === 'st') {
            return document.querySelector('#dscSettingsOverlay .dsc-settings-sec[data-acc="' + key + '"]');
        }
        if (key === 'db') return document.getElementById('dscDbCard');
        if (key === 'mr') return document.getElementById('dscMrCard');
        if (key === 'cache') return document.getElementById('dscCacheSec');
        return null;
    }

    // 各塊に data-tab-key を付け、旧アコーディオンの折り畳み状態を解除する
    function markPanels() {
        var n = 0;
        for (var i = 0; i < TABS.length; i++) {
            var p = panelOf(TABS[i].key);
            if (!p) continue;
            if (p.getAttribute('data-tab-key') !== TABS[i].key) {
                p.setAttribute('data-tab-key', TABS[i].key);
            }
            if (p.classList.contains('dsc-acc-closed')) p.classList.remove('dsc-acc-closed');
            n++;
        }
        return n;
    }

    function ensureBar() {
        var b = bodyEl();
        if (!b) return null;
        var bar = document.getElementById(BAR_ID);
        if (bar) {
            if (bar.parentNode !== b) b.insertBefore(bar, b.firstChild);
            return bar;
        }
        bar = document.createElement('div');
        bar.id = BAR_ID;
        bar.className = 'dsc-tabs';
        bar.setAttribute('role', 'tablist');

        for (var i = 0; i < TABS.length; i++) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dsc-tab-btn';
            btn.setAttribute('role', 'tab');
            btn.setAttribute('data-tab-btn', TABS[i].key);
            btn.setAttribute('aria-selected', 'false');
            btn.textContent = T(TABS[i].src);
            bar.appendChild(btn);
        }

        b.insertBefore(bar, b.firstChild);

        bar.addEventListener('click', function (ev) {
            var t = ev.target;
            while (t && t !== bar && !(t.getAttribute && t.getAttribute('data-tab-btn'))) {
                t = t.parentNode;
            }
            if (!t || t === bar) return;
            apply(t.getAttribute('data-tab-btn'), true);
        });

        return bar;
    }

    function relabel() {
        var bar = document.getElementById(BAR_ID);
        if (!bar) return;
        var btns = bar.querySelectorAll('[data-tab-btn]');
        for (var i = 0; i < btns.length; i++) {
            var k = btns[i].getAttribute('data-tab-btn');
            for (var j = 0; j < TABS.length; j++) {
                if (TABS[j].key === k) btns[i].textContent = T(TABS[j].src);
            }
        }
    }

    // resetScroll=true のときだけ先頭へ戻す（多量の DOM 変更時に毎回戻さない）
    function apply(key, resetScroll) {
        var b = bodyEl();
        if (!b) return;
        if (!known(key)) key = dimKey();
        if (b.getAttribute('data-tab-active') !== key) {
            b.setAttribute('data-tab-active', key);
            resetScroll = true;
        }
        var bar = document.getElementById(BAR_ID);
        if (bar) {
            var btns = bar.querySelectorAll('[data-tab-btn]');
            for (var i = 0; i < btns.length; i++) {
                var on = btns[i].getAttribute('data-tab-btn') === key;
                if (on) btns[i].classList.add('active');
                else btns[i].classList.remove('active');
                btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
            }
        }
        // ★ 状态条（#dscApiStatus）只属于 DeepSeek 标签。
        //   它常驻在弹窗顶部、不随标签切换，若在「豆包」标签下继续显示
        //   就会把 DeepSeek 模型名误读成豆包模型名。
        var st = document.getElementById('dscApiStatus');
        if (st) st.style.display = (key === 'ds') ? '' : 'none';

        if (resetScroll) b.scrollTop = 0;
    }

    function dbKeep(n) {
        if (!n || !n.classList) return false;
        if (n.classList.contains('dsc-db-head')) return true;      // 見出しは常時表示
        if (n.id === 'dscDbCfgStatus') return true;                // 状態表示は常時
        if (n.classList.contains('dsc-db-row') && n.querySelector && n.querySelector('#dscDbSaveCfg')) return true;
        return false;
    }

    function applyDbSub(card, key) {
        if (!card) return;
        var known = false;
        for (var i = 0; i < DB_PANELS.length; i++) if (DB_PANELS[i].key === key) known = true;
        if (!known) key = card.getAttribute('data-dbsub-active') || 'key';
        if (!known) {
            for (var j = 0; j < DB_PANELS.length; j++) if (DB_PANELS[j].key === key) known = true;
        }
        if (!known) key = 'key';
        card.setAttribute('data-dbsub-active', key);
        var btns = card.querySelectorAll('[data-dbsub-btn]');
        for (var k = 0; k < btns.length; k++) {
            var on = btns[k].getAttribute('data-dbsub-btn') === key;
            if (on) btns[k].classList.add('active');
            else btns[k].classList.remove('active');
        }
    }

    function relabelDbSubs(card) {
        if (!card) return;
        var btns = card.querySelectorAll('[data-dbsub-btn]');
        for (var i = 0; i < btns.length; i++) {
            var k = btns[i].getAttribute('data-dbsub-btn');
            for (var j = 0; j < DB_PANELS.length; j++) {
                if (DB_PANELS[j].key === k) btns[i].textContent = T(DB_PANELS[j].src);
            }
        }
    }

    function buildDbSubs() {
        var card = document.getElementById('dscDbCard');
        if (!card) return false;
        if (card.getAttribute('data-dbsub-built') === '1') {
            relabelDbSubs(card);
            return true;
        }

        var bar = document.createElement('div');
        bar.className = 'dsc-dbsub-bar';
        var panels = {};
        for (var i = 0; i < DB_PANELS.length; i++) {
            var p = DB_PANELS[i];
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'dsc-dbsub-btn';
            b.setAttribute('data-dbsub-btn', p.key);
            b.textContent = T(p.src);
            bar.appendChild(b);
            var d = document.createElement('div');
            d.className = 'dsc-dbsub-panel';
            d.setAttribute('data-dbsub-panel', p.key);
            panels[p.key] = d;
        }

        var kids = [].slice.call(card.children);
        for (var n = 0; n < kids.length; n++) {
            var node = kids[n];
            if (dbKeep(node)) continue;
            var ids = [];
            var tagged = node.querySelectorAll ? node.querySelectorAll('[id]') : [];
            for (var t = 0; t < tagged.length; t++) ids.push(tagged[t].id);
            if (!ids.length && node.id) ids.push(node.id);
            var dest = null;
            for (var g = 0; g < DB_PANELS.length && !dest; g++) {
                for (var q = 0; q < DB_PANELS[g].ids.length; q++) {
                    if (ids.indexOf(DB_PANELS[g].ids[q]) >= 0) { dest = panels[DB_PANELS[g].key]; break; }
                }
            }
            (dest || panels.model).appendChild(node);
        }

        // グリッドは複数項目をまとめて持つので、中の .dsc-field 単位で振り分け直す
        for (var g2 = 0; g2 < DB_PANELS.length; g2++) {
            var host = panels[DB_PANELS[g2].key];
            var grids = host.querySelectorAll('.dsc-db-grid');
            for (var gi = 0; gi < grids.length; gi++) {
                var fields = [].slice.call(grids[gi].children);
                for (var fi = 0; fi < fields.length; fi++) {
                    var f = fields[fi];
                    if (!f.querySelector) continue;
                    var fid = f.querySelector('input[id],select[id]');
                    if (!fid) continue;
                    var target = null;
                    for (var pj = 0; pj < DB_PANELS.length && !target; pj++) {
                        if (DB_PANELS[pj].ids.indexOf(fid.id) >= 0) target = panels[DB_PANELS[pj].key];
                    }
                    if (target && target !== host) target.appendChild(f);
                }
            }
        }

        var head = card.querySelector('.dsc-db-head');
        if (head && head.parentNode === card) card.insertBefore(bar, head.nextSibling);
        else card.insertBefore(bar, card.firstChild);

        var anchorNode = bar.nextSibling;
        for (var w = 0; w < DB_PANELS.length; w++) {
            var pn = panels[DB_PANELS[w].key];
            if (anchorNode) card.insertBefore(pn, anchorNode);
            else card.appendChild(pn);
        }

        bar.addEventListener('click', function (ev) {
            var el = ev.target;
            while (el && el !== bar && !(el.getAttribute && el.getAttribute('data-dbsub-btn'))) el = el.parentNode;
            if (!el || el === bar) return;
            applyDbSub(card, el.getAttribute('data-dbsub-btn'));
        });

        card.setAttribute('data-dbsub-built', '1');
        applyDbSub(card, 'key');
        return true;
    }

    function sync(resetScroll) {
        if (!document.getElementById('dscSettingsOverlay')) return;
        markPanels();
        ensureBar();
        relabel();
        buildDbSubs();
        var b = bodyEl();
        if (!b) return;
        var cur = b.getAttribute('data-tab-active');
        apply(known(cur) ? cur : dimKey(), !!resetScroll);
    }

    var booted = false;

    function boot() {
        if (booted) return;
        booted = true;
        sync(true);

        var openBtn = document.getElementById('dscSettingsBtn');
        if (openBtn) {
            openBtn.addEventListener('click', function () {
                setTimeout(function () { sync(true); }, 60);
                setTimeout(function () { sync(false); }, 320);
            });
        }

        var b = bodyEl();
        if (b && window.MutationObserver) {
            var mo = new MutationObserver(function () {
                markPanels();
                ensureBar();
                buildDbSubs();
                var cur = b.getAttribute('data-tab-active');
                if (!known(cur)) apply(dimKey(), false);
            });
            mo.observe(b, { childList: true });
        }

        if (window.addEventListener) {
            window.addEventListener('dsc:langchange', function () { relabel(); relabelDbSubs(document.getElementById('dscDbCard')); });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.dscSettingsTabsSync = function () { sync(false); };
})();
