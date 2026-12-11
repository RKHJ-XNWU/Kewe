/* dsc-menu-scroll.js — 上部バー「⋯」で展開するツールメニュー：任意の位置で上下スワイプ
 * ---------------------------------------------------------------------------
 * 背景（なぜ CSS だけでは足りないか）：
 * index.html に document レベルの capture スクリプトがあり、セレクタ SEL が
 *   .dsc-more-item 等ボタン后会 e.preventDefault()，然后把位移只映射到
 * scrollParent() の scrollTop。ところが .dsc-more-menu には元々 overflow-y も
 * max-height もなく、scrollParent() が見つけられないため、移動量は document に渡され、
 * 同時に画面を超えた部分が #deepseekChatApp の overflow-x:clip で切り取られ、
 * その結果、メニューは「スクロールもできず、見えもしない」状態になる。
 *
 * 本スクリプトの方式：
 *   1) 展開時にメニューの実際の位置から max-height を精算し、すべての内容がビューポート内に収まるようにする；
 * 2) window の capture 段階で .dsc-more-menu 内の縦ジェスチャを受け取り、
 * （window は document より早く捕捉フローに入るため、必ず先にイベントを取得できる）、
 * menu.scrollTop を一括で駆動し、慣性も付ける；
 * 3) 横方向のジェスチャーはそのまま通し、他のロジックに影響しない；
 *   4) タップ（移動 < 6px）はまったく遮断せず、メニュー項目のクリックは通常どおり発火する；
 * 5) ドラッグ終了後に click を1回遮断し、スワイプ時の誤タップを防ぐ。
 */
(function () {
  'use strict';

  var MENU = '.dsc-more-menu';
  var LIST = '.dsc-more-list';
  var SCROLLING = 'dsc-menu-scrolling';
  var THRESH = 6;

  var st = { menu: null, y: 0, x: 0, lastY: 0, lastT: 0, vel: 0, drag: false, raf: 0 };
  var suppressClick = false;
  var suppressTimer = 0;

  function now() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }
  function menuOf(el) {
    return (el && el.closest) ? el.closest(MENU) : null;
  }
  /* 実際のスクロール対象。メニューは「検索欄（常駐行）」＋「.dsc-more-list（スクロール領域）」
     の二段構成なので、スクロールは内側のリストが担う。リストが無ければ従来どおりメニュー自身。 */
  function scrollEl(m) {
    if (!m) return null;
    var l = m.querySelector(LIST);
    return (l && l.parentNode === m) ? l : m;
  }
  function maxScroll(m) {
    var e = scrollEl(m);
    if (!e) return 0;
    var v = e.scrollHeight - e.clientHeight;
    return v > 0 ? v : 0;
  }
  function canScroll(m) {
    return !!m && maxScroll(m) > 2;
  }
  /* 明示的にクランプし、scrollTop 代入時のブラウザの暗黙クランプに依存しない */
  function setScroll(m, v) {
    var e = scrollEl(m);
    if (!e) return 0;
    var max = maxScroll(m);
    if (v < 0) v = 0;
    if (v > max) v = max;
    e.scrollTop = v;
    updateHint(m);      /* ジェスチャ/慣性スクロールの各ステップで下部ヒントを更新 */
    return v;
  }
  function stopInertia() {
    if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  }
  function suppressNextClick() {
    suppressClick = true;
    if (suppressTimer) clearTimeout(suppressTimer);
    suppressTimer = setTimeout(function () { suppressClick = false; }, 400);
  }

  /* 最大で7項目までしか表示しない。第7項の**実際の下端**を読んで計算し、ピクセルをハードコードしない：
     縦方向の overflow は子要素のレイアウト位置を変えない（切り取るだけ）ため、たとえ現在
     max-height が有効でメニューがスクロール状態でも、この値は安定して正確である。
     戻る 0 表示项数 <= 7、不要限制。 */
  var VISIBLE_MAX = 7;
  function sevenHeight(m) {
    var e = scrollEl(m);
    if (!e) return 0;
    var items = e.querySelectorAll('.dsc-more-item');
    if (!items || items.length <= VISIBLE_MAX) return 0;
    var i7 = items[VISIBLE_MAX - 1];
    /* レイアウト座標（offsetTop / offsetHeight）で測る。
       getBoundingClientRect は transform の影響を受けるため、メニュー表示アニメ
       dscMenuIn（scale(0.96) → scale(1)、0.16 秒）の最中に fit() が走ると
       高さが約 4% 小さく読まれ、上限が 318 → 306 のように縮んで
       第7項の下端が 11px 切られる（実測）。
       offsetTop / offsetHeight は transform を無視した静的レイアウト値なので安定する。 */
    if (i7.offsetParent === e || i7.offsetParent === m) {
      var h = (i7.offsetTop - e.offsetTop) + i7.offsetHeight;
      return h > 0 ? h : 0;
    }
    var mr = e.getBoundingClientRect();
    var r7 = i7.getBoundingClientRect();
    var h2 = r7.bottom - mr.top + (e.scrollTop || 0);
    return h2 > 0 ? h2 : 0;
  }

  /* リストより上・下にある「高さの固定費」＝ border + padding + 検索行の高さ。
     max-height は border-box なので、この分を足さないとリストの実効高が足りず、
     第7項の下端が数 px 切られる。rect ではなく offset で求めるのでアニメ中でも正確。 */
  function menuOverhead(m) {
    var cs = getComputedStyle(m);
    var bT = parseFloat(cs.borderTopWidth) || 0;
    var bB = parseFloat(cs.borderBottomWidth) || 0;
    var pT = parseFloat(cs.paddingTop) || 0;
    var pB = parseFloat(cs.paddingBottom) || 0;
    var e = scrollEl(m);
    var above = (e && e !== m) ? ((e.offsetTop || 0) - pT) : 0;
    if (!(above > 0)) above = 0;
    return bT + bB + pT + pB + above;
  }

  /* 検索欄（常駐行）が占める高さ。メニュー上端からリスト上端までの距離で求めるので、
     padding や gap の値をハードコードせずに済む。 */
  function headHeight(m) {
    var e = scrollEl(m);
    if (!e || e === m) return 0;
    var mr = m.getBoundingClientRect();
    var er = e.getBoundingClientRect();
    var h = Math.round(er.top - mr.top);
    return h > 0 ? h : 0;
  }

  /* スクロール可能でまだ下端に達していないとき、下端に内側の影を描いて「まだ続きがある」ことを示す。
     注意：ここは必ず data 属性を使い、**class は絶対に使わない** ——
     watch() の MutationObserver が監視しているのはまさに class 属性であり、ここで class を切り替えると、
     observer が再び起動 -> fit() が再実行 -> また class を切替、という揺れが生じ、
     さらに fit のたびに scrollTop が 0 に戻ってしまう（ユーザーがスクロールできない）。 */
  function updateHint(m) {
    var e = scrollEl(m);
    if (!e || !e.setAttribute) return;
    var max = maxScroll(m);
    var more = max > 2 && e.scrollTop < max - 1;
    if (more === (e.getAttribute('data-has-more') === '1')) return;  /* 変化がなければ DOM に触れない */
    if (more) e.setAttribute('data-has-more', '1');
    else e.removeAttribute('data-has-more');
  }

  /* 実測から「完全に表示できる項目数 k」を求め、メニュー高を k 項の下端に合わせる。
     固定 7 項 / 固定 px は使わない：item の実高は端末ごとに違い（Chromium 37px、
     実機 WebView では 39〜41px）、固定値だと最後の 1 項が必ず半端に切られる
     （ユーザー報告「下端が突兀・半端な行が見える」の正体）。実測から k を出せば、
     下端は常に項目の切れ目に落ち、半端な行は原理的に出ない。 */
  function itemMetrics(m) {
    var e = scrollEl(m);
    if (!e) return null;
    var items = e.querySelectorAll('.dsc-more-item');
    if (!items.length) return null;
    var ih = items[0].offsetHeight;
    if (!(ih > 0)) return null;
    var gap = 0;
    if (items.length > 1) {
      var d = items[1].offsetTop - items[0].offsetTop - ih;
      if (d > 0) gap = d;
    }
    return { e: e, n: items.length, ih: ih, gap: gap };
  }

  function fit(m) {
    if (!m) return;
    var r = m.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var avail = vh - r.top - 12;
    if (avail < 120) avail = 120;

    var mm = itemMetrics(m);
    if (!mm) { m.style.maxHeight = Math.floor(avail) + 'px'; updateHint(m); return; }

    var cs = getComputedStyle(m);
    var pT = parseFloat(cs.paddingTop) || 0;
    var pB = parseFloat(cs.paddingBottom) || 0;
    var bT = parseFloat(cs.borderTopWidth) || 0;
    var bB = parseFloat(cs.borderBottomWidth) || 0;
    var e = mm.e;
    /* リスト上端までの固定高（メニュー上端→リスト上端）。offsetTop が取れない環境では
       上 padding + 上 border にフォールバックする。 */
    var listTop = (e !== m) ? (e.offsetTop || 0) : (pT + bT);
    if (!(listTop > 0)) listTop = pT + bT;
    /* offsetTop は offsetParent の border を含まないため、上 border を別途足す。
       これを落とすと max-height がちょうど border 分 1px 足りず、最後の項目が
       1px 切れてリストに 1px のスクロールが残る（実測 cutBottom=1）。 */
    var fixed = bT + listTop + pB + bB;
    var step = mm.ih + mm.gap;
    /* 表示項数は「実項数」と「上限 7 項」の小さい方。
       ここを mm.n のままにすると、画面が高い端末で一覧が全項ぶん縦に伸びきる。 */
    var shown = Math.min(mm.n, VISIBLE_MAX);
    var all = shown * mm.ih + (shown - 1) * mm.gap;
    var total = fixed + all;

    if (total <= avail) {
      m.style.maxHeight = Math.ceil(total) + 'px';
    } else {
      var k = Math.floor((avail - fixed + mm.gap) / step);
      if (k < 1) k = 1;
      if (k > shown) k = shown;
      m.style.maxHeight = Math.ceil(fixed + k * mm.ih + (k - 1) * mm.gap) + 'px';
    }
    updateHint(m);
  }

  /* 展開時に高さを一度精算する。
     [リグレッション修正] ユーザー報告「上スワイプできたのにすぐ弾き戻される」の根本原因はここにある：
     observer が監視しているのは class 属性で、スクロール中に本スクリプトが
     SCROLLING（.dsc-menu-scrolling）を付け外しする——これも class の変更であり、
     observer を起動してしまう。元の実装はコールバックで**無条件に** m.scrollTop = 0 を実行し、
     そのため touchend の remove(SCROLLING) が再び observer を起動し、
     次のフレームで scrollTop を強制的にゼロにする（遅延約 16ms。まさにユーザーが感じる
     「上にスワイプしたのにすぐ戻る」現象）。
     修正法：「open が閉→開」になる本当の展開の瞬間にだけ初期化し、
     スクロールによる class 変化は一律無視する。 */
  function watch(m) {
    if (!m || m.__dscMenuWatch) return;
    m.__dscMenuWatch = true;
    if (typeof MutationObserver !== 'function') return;
    var lastOpen = m.classList.contains('open');
    new MutationObserver(function () {
      var isOpen = m.classList.contains('open');
      if (isOpen === lastOpen) return;   /* SCROLLING などの class 変化：展開/収納ではないので無視 */
      lastOpen = isOpen;
      if (!isOpen) return;               /* 收起：不做任何事 */
      requestAnimationFrame(function () {
        fit(m);
        var e = scrollEl(m);
        if (e) e.scrollTop = 0;           /* 「展開直後」のこの瞬間だけ先頭へ */
        updateHint(m);
      });
    }).observe(m, { attributes: true, attributeFilter: ['class'] });
    /* 要素レベルの scroll 監視：document 捕捉より直接的で確実。
       実際にスクロールするのは内側のリストなので、そちらに付ける。 */
    var e = scrollEl(m);
    (e || m).addEventListener('scroll', function () { updateHint(m); }, { passive: true });
  }

  function init() {
    var nodes = document.querySelectorAll(MENU);
    for (var i = 0; i < nodes.length; i++) watch(nodes[i]);

    /* フォールバック発火：「⋯」タップ後の次フレームで fit を1回補う。
       MutationObserver は一部の WebView/ヘッドレス環境ではタップ時にコールバックを保証しない。
       これにより「メニューが開かれたら必ず上限を一度計算する」ことを保証する。 */
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('.dsc-more-wrap')) return;
      requestAnimationFrame(function () {
        var m = document.querySelector(MENU);
        if (m && m.classList.contains('open')) fit(m);
      });
    }, true);

    /* 表示アニメ（dscMenuIn, 0.16s）が終わった直後にもう一度精算する。
       測定は offset ベースなのでアニメ中でも値は正しいが、フォント読み込みや
       他スクリプトの後追い挿入で項目高が変わるケースをここで吸収する。 */
    document.addEventListener('animationend', function (e) {
      var t = e.target;
      if (!t || t.id !== 'dscMoreMenu') return;
      if (!t.classList.contains('open')) return;
      fit(t);
    }, true);
  }

  /* ---- ジェスチャ：window の捕捉段階、document 級の遮断スクリプトより先 ---- */

  window.addEventListener('touchstart', function (e) {
    stopInertia();
    if (e.touches.length !== 1) { st.menu = null; return; }
    var m = menuOf(e.target);
    if (!m) { st.menu = null; return; }
    st.menu = m;
    st.drag = false;
    st.vel = 0;
    st.y = st.lastY = e.touches[0].clientY;
    st.x = e.touches[0].clientX;
    st.lastT = now();
    /* stopPropagation しない：元スクリプトに preventDefault とクリック送出を続けさせる */
  }, { passive: true, capture: true });

  window.addEventListener('touchmove', function (e) {
    if (!st.menu) return;
    if (e.touches.length !== 1) { st.menu = null; return; }
    var t = e.touches[0];
    var dy = t.clientY - st.y;
    var dx = t.clientX - st.x;

    if (!st.drag) {
      if (Math.abs(dy) < THRESH && Math.abs(dx) < THRESH) return;      /* まだ方向が判別できない */
      /* 横向きでも放弃しない：st.menu=null にすると以後 stopPropagation をやめ、
         ページ側の模擬クリック用スクリプトが item の既定動作を殺してリストの
         ネイティブスクロールごと止まる（=「滑不动・一走一停」の原因）。 */
      st.drag = true;
      /* 注意：lastY をリセットしない —— 指の起点を保持する。さもないと最初の移動量が失われる */
      st.lastT = now();
      st.menu.classList.add(SCROLLING);
    }

    var d = t.clientY - st.lastY;
    var dt = Math.max(1, now() - st.lastT);
    st.vel = d / dt;
    st.lastY = t.clientY;
    st.lastT = now();

    var m = st.menu;
    /* 読み書きは必ず「実際のスクロール要素」に対して行う。
       .dsc-more-menu は overflow:hidden なので scrollTop は常に 0 のままで、
       menu.scrollTop を基準にすると before=0 が毎フレーム返ってきて
       累積せず、同じ値に戻され続ける（=ユーザーが感じる「回弹/一走一停」）。 */
    var se = scrollEl(m);
    if (canScroll(m)) {
      var before = se ? se.scrollTop : 0;
      var after = setScroll(m, before - d);
      if (after === before) st.vel = 0;   /* すでに上端/下端 */
    } else if (se && se !== m && se.scrollTop !== 0) {
      se.scrollTop = 0;
    } else if (m.scrollTop !== 0) {
      m.scrollTop = 0;
    }

    /* このジェスチャを受け取る：元スクリプトが移動量を再計算するのを防ぎ（二重スクロール/逆方向）、
       ネイティブスクロールと JS が同時に効いて速度が倍になるのも防ぐ */
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
  }, { passive: false, capture: true });

  window.addEventListener('touchend', function (e) {
    var m = st.menu;
    if (!m) return;
    var wasDrag = st.drag;
    st.menu = null;
    st.drag = false;
    m.classList.remove(SCROLLING);

    if (!wasDrag) return;   /* 点押す：完全放行，菜单项点击照常 */

    /* ドラッグ終了：元スクリプトに合成 click を送出させず、スワイプの誤タップを防ぐ */
    suppressNextClick();
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();

    var v = st.vel * 16;
    if (Math.abs(v) > 2 && canScroll(m)) {
      (function tick() {
        v *= 0.94;
        if (Math.abs(v) < 0.6) { st.raf = 0; return; }
        var se = scrollEl(m);
        var before = se ? se.scrollTop : 0;   /* 慣性も実際のスクロール要素を基準にする */
        var after = setScroll(m, before - v);
        if (after === before) { st.raf = 0; return; }   /* 境界で停止 */
        st.raf = requestAnimationFrame(tick);
      })();
    }
  }, { passive: false, capture: true });

  window.addEventListener('touchcancel', function () {
    stopInertia();
    if (st.menu) st.menu.classList.remove(SCROLLING);
    st.menu = null;
    st.drag = false;
  }, { capture: true });

  /* ドラッグ後の click は一律遮断（二重の保険） */
  window.addEventListener('click', function (e) {
    if (suppressClick) {
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }
  }, { passive: false, capture: true });

  /* メニュー自身のスクロール時に下部ヒントを更新（scroll はバブルしないため capture で捕捉） */
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (t && t.classList) {
      if (t.classList.contains('dsc-more-menu')) updateHint(t);
      else if (t.classList.contains('dsc-more-list') && t.parentNode) updateHint(t.parentNode);
    }
  }, true);

  window.addEventListener('resize', function () {
    var m = document.querySelector(MENU + '.open');
    if (m) fit(m);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* デバッグ入口 */
  window.dscMenuScroll = {
    state: function () {
      var m = document.querySelector(MENU);
      if (!m) return null;
      return {
        scrollTop: m.scrollTop,
        scrollHeight: m.scrollHeight,
        clientHeight: m.clientHeight,
        maxScroll: maxScroll(m),
        canScroll: canScroll(m),
        maxHeight: m.style.maxHeight || '',
        scrollEl: (scrollEl(m) === m) ? 'menu' : 'list',
        headHeight: headHeight(m),
        visibleMax: VISIBLE_MAX,
        sevenHeight: sevenHeight(m),
        hasMore: m.getAttribute('data-has-more') === '1'
      };
    },
    fit: function () { fit(document.querySelector(MENU + '.open') || document.querySelector(MENU)); },
    measure: function () {
      var m = document.querySelector(MENU + '.open') || document.querySelector(MENU);
      if (!m) return null;
      return { sevenHeight: sevenHeight(m), visibleMax: VISIBLE_MAX };
    }
  };
})();
