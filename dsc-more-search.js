/* dsc-more-search.js — 上部「⋯」ツールメニュー内の機能検索
 * ---------------------------------------------------------------------------
 * 背景：メニュー項目が増え、一覧を目視で探す必要が出ていた。
 * 方針：
 *   1) 検索欄はメニュー上部に独立した一行として常駐し、下の一覧だけが .dsc-more-list 内で
 *      スクロールする（検索欄と一覧は別のレイアウト領域なので内容が検索欄を通過しない）；
 *      入力に応じて .dsc-more-item をテキストマッチで絞り込む；
 *   2) 他スクリプトが後から追加する項目（SOS / 知識庫 / 豆包系）も
 *      実行時に生の DOM から集めるので対象に入る；
 *   3) 既存のクリック／スワイプ挙動は変更しない（項目のクリックはそのまま発火）；
 *   4) 表示言語は i18n の現在言語をそのまま使う（placeholder / 空状態も六語）。
 */
(function () {
  'use strict';

  var MENU_ID = 'dscMoreMenu';
  var INPUT_ID = 'dscMoreSearchInput';
  var EMPTY_ID = 'dscMoreEmpty';
  var CLEAR_ID = 'dscMoreSearchClear';
  var BTN_ID = 'dscMoreBtn';
  var LIST_CLASS = 'dsc-more-list';
  var HIDE = 'dsc-more-hide';

  function $(id) { return document.getElementById(id); }

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\u3000\s]+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function haystack(item) {
    var tx = item.querySelector('.tx');
    return norm([
      tx ? tx.textContent : '',
      item.textContent || '',
      item.getAttribute('title') || ''
    ].join(' '));
  }

  function items(menu) {
    return menu.querySelectorAll('.dsc-more-item');
  }

  function apply() {
    var menu = $(MENU_ID), input = $(INPUT_ID), empty = $(EMPTY_ID);
    if (!menu || !input) return;
    var q = norm(input.value);
    var terms = q ? q.split(' ') : [];
    var list = items(menu);
    var shown = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i], hit = true;
      if (terms.length) {
        var hay = haystack(it);
        for (var j = 0; j < terms.length; j++) {
          if (hay.indexOf(terms[j]) < 0) { hit = false; break; }
        }
      }
      if (hit) it.classList.remove(HIDE);
      else it.classList.add(HIDE);
      if (hit) shown++;
    }
    var wrap = input.parentNode;
    if (wrap && wrap.classList) wrap.classList.toggle('has-value', !!input.value);
    if (empty) {
      if (terms.length > 0 && shown === 0) empty.classList.add('show');
      else empty.classList.remove('show');
    }
  }

  function reset() {
    var menu = $(MENU_ID), input = $(INPUT_ID), empty = $(EMPTY_ID);
    if (input) input.value = '';
    if (menu) {
      var list = items(menu);
      for (var i = 0; i < list.length; i++) list[i].classList.remove(HIDE);
    }
    if (empty) empty.classList.remove('show');
    var wrap = input && input.parentNode;
    if (wrap && wrap.classList) wrap.classList.remove('has-value');
  }

  /* メニューを「検索欄（常駐行）」＋「.dsc-more-list（独立スクロール領域）」の二段構成に整える。
     背景：dsc-doubao.js / dsc-forum.js / dsc-vocab.js / dsc-announcements.js は
     `var first = menu.firstChild; ... menu.insertBefore(b, first)` の形で項目を追加するため、
     そのままでは項目が検索欄より前に差し込まれ、レイアウトが崩れる。
     ここで毎回、検索欄以外の直接の子（項目・空状態）をすべて .dsc-more-list へ移し、
     検索欄を必ず第 1 要素、リストを第 2 要素に固定する。 */
  function listOf(menu) {
    var list = menu.querySelector('.' + LIST_CLASS);
    if (list && list.parentNode === menu) return list;
    list = document.createElement('div');
    list.className = LIST_CLASS;
    menu.appendChild(list);
    return list;
  }

  function ensureHeader() {
    var menu = $(MENU_ID), input = $(INPUT_ID);
    var wrap = input ? input.parentNode : null;
    if (!menu || !wrap || wrap.parentNode !== menu) return;
    if (menu.firstElementChild !== wrap) menu.insertBefore(wrap, menu.firstElementChild);
    var list = listOf(menu);
    if (wrap.nextElementSibling !== list) menu.insertBefore(list, wrap.nextSibling);
    var kids = Array.prototype.slice.call(menu.children);
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el === wrap || el === list) continue;
      list.appendChild(el);
    }
  }

  function onOpen() {
    var menu = $(MENU_ID);
    if (!menu || !menu.classList.contains('open')) return;
    ensureHeader();
    reset();
  }

  function bind() {
    var menu = $(MENU_ID), input = $(INPUT_ID), clearBtn = $(CLEAR_ID), btn = $(BTN_ID);
    if (!menu || !input) return;

    input.addEventListener('input', apply);
    input.addEventListener('search', apply);
    input.addEventListener('change', apply);
    input.addEventListener('click', function (e) { e.stopPropagation(); });
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); return; }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (input.value) { input.value = ''; apply(); }
        else {
          menu.classList.remove('open');
          if (btn) btn.classList.remove('more-active');
        }
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        input.value = '';
        apply();
        try { input.focus(); } catch (err) { }
      });
    }

    if (btn) btn.addEventListener('click', function () { setTimeout(onOpen, 0); });

    ensureHeader();

    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () {
        ensureHeader();
        if (document.activeElement === input && input.value) apply();
      });
      mo.observe(menu, { childList: true, subtree: true, characterData: true });
    }

    window.addEventListener('dsc:langchange', function () { apply(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
