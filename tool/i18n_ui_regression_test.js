#!/usr/bin/env node
/* 多语言 UI 入口/动态面板回归：
 * 1) 未登录登录页必须先读 ?lang=，否则首屏会回落到中文；
 * 2) 模型自动路由卡片的动态文案必须走 mrT()，不能在英文/韩文/俄文/法文界面漏日文；
 * 3) 登录页与主页面包版本已升级，避免旧缓存继续生效。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const auth = fs.readFileSync(path.join(root, 'kewe-auth.js'), 'utf8');
assert(auth.includes('new URLSearchParams(global.location.search).get(\'lang\')'), 'auth page must read ?lang=');
assert(auth.includes('if (q && SUPPORTED.indexOf(q) >= 0) return q;'), 'auth page must prefer ?lang=');

// 2026-12-06 第 3 轮：跨浏览器登录迁移必须完整接线：
// 旧浏览器生成 token、新浏览器从 URL 读取并兑换、菜单注入入口。
assert(auth.includes('function handoffTokenFromUrl'), 'handoff token parser missing');
assert(auth.includes('function redeemHandoff'), 'handoff redeem function missing');
assert(auth.includes("api('/api/auth/handoff/redeem'"), 'handoff redeem API call missing');
assert(auth.includes('function openHandoffDialog'), 'handoff dialog missing');
assert(auth.includes("id = 'keweHandoffBtn'"), 'handoff account-menu button missing');

const route = fs.readFileSync(path.join(root, 'dsc-model-route.js'), 'utf8');
for (const text of [
    "mrT('モデル自動ルーティング')",
    "mrT('ルーティング設定を保存')",
    "mrT('内蔵ビジョンモデル：')",
    "mrT('ルーティング設定の保存に失敗：')"
]) {
    assert(route.includes(text), 'model route text not localized: ' + text);
}
assert(route.includes('mrT(label)') && route.includes('mrT(title)') &&
    route.includes('mrT(desc)') && route.includes('mrT(placeholder'), 'dynamic field/toggle labels must use mrT');

const interpret = fs.readFileSync(path.join(root, 'dsc-interpret.js'), 'utf8');
assert(interpret.includes("T('Vivi（女声）')") && interpret.includes("T('京腔侃爷（男声）')"),
    'AST public voice labels must be localized');

const video = fs.readFileSync(path.join(root, 'dsc-realtime-video.js'), 'utf8');
assert(video.includes('function orbMark()') && video.includes("I18N.getLang() !== 'zh'"),
    'video call orb must switch to K outside Chinese');

// 2026-12-03：页面标题、登录品牌、语言面板计数、视频通话状态/语言名、
// 以及错误文案最终兜底都必须跟随六语，避免回归为中文/英文残留。
const fixes = fs.readFileSync(path.join(root, 'i18n/locales/fixes.js'), 'utf8');
for (const lang of ['ja', 'zh', 'en', 'ko', 'ru', 'fr']) {
    assert(fixes.includes("I18N.add('" + lang + "', { '聚维':"), 'title key missing for ' + lang);
}
assert(auth.includes("lm('brand')") && (auth.match(/\bbrand: 'KEWE/g) || []).length === 6,
    'auth brand must be localized for all six languages');
const toplang = fs.readFileSync(path.join(root, 'kewe-toplang.js'), 'utf8');
assert((toplang.match(/\bcount: '/g) || []).length === 6, 'language panel count missing a language');
assert(toplang.includes("count.textContent = tx('count')") && !toplang.includes("count.textContent = '6 LANGUAGES'"),
    'language panel count must use localized text');
assert(video.includes('id="dscVcCenterStatus" data-vt="connecting"'), 'video connecting status not localized');
assert(video.includes("setAttribute('aria-label', tr('callLang'))"), 'video language aria-label not localized');
assert(video.includes('window.dscLangName') && video.includes('dscLangName(x[0])'), 'video language names not localized');
const doubao = fs.readFileSync(path.join(root, 'dsc-doubao.js'), 'utf8');
assert(doubao.includes('window.dscLangName = dscLangName'), 'shared language-name helper missing');
assert(doubao.includes('label: dscLangName(x[0])'), 'duplex language options not localized');
const chat = fs.readFileSync(path.join(root, 'deepseek-chat.js'), 'utf8');
assert(chat.includes('function dscLocalizeError') && chat.includes("type === 'error' ? dscLocalizeError(msg)"),
    'error toast localization guard missing');
assert(chat.includes('(ss.textContent || \'\').replace(/\\s+/g') && !chat.includes('ss.value'),
    'session search must read contenteditable text, not input value');
const i18n = fs.readFileSync(path.join(root, 'i18n/i18n.js'), 'utf8');
assert(i18n.includes('.dsc-session-search-input'), 'i18n must skip user typing in session search');

// 2026-12-06 第 4 轮：Edge/OPPO 切换账号后，localStorage 会话快照必须按 userId 隔离；
// 后端返回空会话时必须清掉旧账号的消息，不能继续把上一账号的聊天留在屏幕上。
for (const text of [
    'function dscSnapUserId',
    'function dscSnapKey',
    'function dscRemoveSnap',
    "cache: 'no-store'",
    'currentExists',
    'dscRemoveSnap(DSC_SNAP_MSGS)',
    'function dscRemoveSnap',
    'dscSessionEmptyClear',
    'dscSessionEmptyAccount',
    'clearSessionSearch',
    'try { renderSessions(); } catch (e) {}'
]) {
    assert(chat.includes(text), 'account-scoped snapshot guard missing: ' + text);
}
for (const text of [
    "var SNAP_USER_KEY = 'dsc_snap_user_v1'",
    'function clearChatSnapshots',
    'function setSnapshotUser',
    "getElementById('keweAccountInfo')",
    "getItem(SNAP_USER_KEY)"
]) {
    assert(auth.includes(text), 'auth account isolation missing: ' + text);
}
// 「更多」菜单不再注入账号卡片（2026-12 按需求移除），这里反向守住，防止被重新加回来
assert(!auth.includes("id = 'keweAccountInfo'"), 'account card must not be injected into the menu');

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert(html.includes('id="dscSessionSearch" class="dsc-session-search-input" contenteditable="true"'),
    'session search must be contenteditable so Edge cannot autofill it');
assert(html.includes('kewe-auth.js?v=20261206-noaccount1'), 'auth cache version not bumped');
assert(/i18n\/locales\/en\.js\?v=\d{8}-/.test(html), 'locale cache version not bumped');
assert(html.includes('i18n/locales/fixes.js?v=20261203-callfix1'), 'fixes cache version not bumped');
assert(html.includes('dsc-model-route.js?v=20261203-i18nfull3'), 'model route cache version not bumped');
assert(html.includes('dsc-realtime-video.js?v=20261206-videopip1'), 'video cache version not bumped');
assert(/dsc-doubao\.js\?v=\d{8}-/.test(html), 'doubao cache version not bumped');
assert(/deepseek-chat\.js\?v=\d{8}-/.test(html), 'chat cache version not bumped');
assert(html.includes('dsc-control-center.js?v=20261203-i18nfull3'), 'control center cache version not bumped');

console.log('I18N_UI_REGRESSION_PASS=1');
