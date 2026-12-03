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

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert(html.includes('kewe-auth.js?v=20261203-i18n3'), 'auth cache version not bumped');
assert(html.includes('i18n/locales/en.js?v=20261203-i18n3'), 'locale cache version not bumped');
assert(html.includes('i18n/locales/fixes.js?v=20261203-astfix10'), 'fixes cache version not bumped');
assert(html.includes('dsc-model-route.js?v=20261203-i18n1'), 'model route cache version not bumped');

console.log('I18N_UI_REGRESSION_PASS=1');
