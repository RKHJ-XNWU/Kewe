#!/usr/bin/env node
/* 豆包设置面板文案回归：长 URL / 长占位的「越界」问题
 * ------------------------------------------------------------
 * 病象：设置 → Seed-Audio 那一段，同声传译的说明里塞了一条 57 字符的 wss://
 *      地址，中间没有空格可断；搜索框占位是「豆包搜索控制台 > API Key 管理 > 按量后付费」。
 *      窄屏上两者都比容器宽，直接把文字顶出卡片右边 / 被硬切一半。
 *
 * 本测试守住三件事：
 *   1) field() 支持「说明分行」，同传的端点单独占一行（不是挤成一大段）；
 *   2) 六个语言都有这两条说明的译文，且 en/ko/ru/fr 不残留中日文；
 *   3) CSS 给标签 / 说明 / 输入框占位补了断行与省略号规则，
 *      否则再短的文案也架不住长 URL。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'dsc-doubao.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'dsc-doubao.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// ---------------- 1) 抽出真实的 el() / field() 源码来跑 ----------------
function cut(src, sig) {
    const i = src.indexOf(sig);
    assert(i >= 0, 'source not found: ' + sig.trim());
    const j = src.indexOf('\n    }\n', i) + '\n    }\n'.length;
    return src.slice(i, j);
}
const factory = `
    function T(s) { return 'T:' + s; }
    function FakeNode(tag) { this.tagName = tag; this.className = ''; this.children = []; this.textContent = ''; }
    FakeNode.prototype.appendChild = function (n) { this.children.push(n); return n; };
    var document = { createElement: function (tag) { return new FakeNode(tag); } };
` + cut(js, '    function el(tag, cls, text) {') + cut(js, '    function field(labelText, inputEl, hint) {') + `
    module.exports = { field: field, FakeNode: FakeNode };
`;
const mod = { exports: {} };
new Function('module', factory)(mod);
const { field } = mod.exports;

function hintsOf(node) {
    return node.children.filter(c => c.className === 'dsc-db-hint').map(c => c.textContent);
}

// 单行字符串：行为不变
let f = field('标签', null, '一行说明');
assert.deepStrictEqual(hintsOf(f), ['T:一行说明'], 'string hint must stay one line');

// 数组：每项一行，且都过 T()
f = field('标签', null, ['第一行', '第二行']);
assert.deepStrictEqual(hintsOf(f), ['T:第一行', 'T:第二行'], 'array hint must render one div per line');
assert.strictEqual(f.children[0].tagName, 'label', 'label must stay first');
assert.strictEqual(f.children[0].textContent, 'T:标签', 'label must go through T()');

// 空项跳过，避免多出空白行
f = field('标签', null, ['第一行', '', null, '第二行']);
assert.deepStrictEqual(hintsOf(f), ['T:第一行', 'T:第二行'], 'empty hint lines must be skipped');

// 没有说明时不多出空 div
f = field('标签', null, null);
assert.deepStrictEqual(hintsOf(f), [], 'null hint must add nothing');

// ---------------- 2) 调用点必须是「分行」写法 ----------------
const URL = 'wss://openspeech.bytedance.com/api/v4/ast/v2/translate';
assert(js.includes("['接口地址：" + URL + "',"), 'AST endpoint must be its own hint line');
assert(js.includes('资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。'), 'AST resource-id line missing');
assert(!js.includes('官方 ' + URL), 'old single-blob AST hint must be gone');
// 占位必须短到能塞进输入框，而不是整句业务说明
assert(js.includes("input('dscDbAstKey', 'password', 'OpenSpeech API Key')"), 'AST placeholder not shortened');
assert(js.includes("input('dscDbSearchKey', 'password', '豆包搜索 API Key')"), 'search placeholder not shortened');
assert(!js.includes('豆包搜索控制台 > API Key 管理 > 按量后付费'), 'old long search placeholder still present');

// ---------------- 3) 六语词典 ----------------
const store = {};
global.window = global;
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
global.location = { search: '', href: 'http://127.0.0.1/' };
global.document = {
    readyState: 'loading',
    documentElement: { setAttribute() {}, getAttribute() { return ''; } },
    body: {}, addEventListener() {}, createTreeWalker() { return { nextNode() { return null; } }; },
    querySelectorAll() { return []; }
};
global.NodeFilter = { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 };
global.CustomEvent = function () {};
const vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(root, 'i18n/i18n.js'), 'utf8'));
for (const n of ['ja', 'ja-extra', 'zh', 'zh-extra', 'en', 'en-extra', 'ko', 'ko-extra',
    'ru', 'ru-extra', 'fr', 'fr-extra', 'ds-devtools', 'download', 'dsc-doubao', 'fixes']) {
    vm.runInThisContext(fs.readFileSync(path.join(root, 'i18n/locales', n + '.js'), 'utf8'), { filename: n });
}

const LANGS = ['zh', 'ja', 'en', 'ko', 'ru', 'fr'];
const KEYS = [
    '同声传译 API Key（AST 2.0）',
    '接口地址：' + URL,
    '资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。',
    '豆包搜索 API Key',
    '豆包搜索 API Key（Global版）'
];
for (const l of LANGS) {
    const d = I18N.dict(l);
    for (const k of KEYS) {
        assert(d[k], l + ' missing translation: ' + k);
    }
    assert(d['豆包搜索 API Key'] !== '豆包搜索 API Key' || l === 'zh',
        l + ' search placeholder left untranslated');
}

// 拉丁/谚文/西里尔三族不许夹带汉字与假名（序号、单位、专有名词除外）
for (const l of ['en', 'ko', 'ru', 'fr']) {
    const d = I18N.dict(l);
    for (const k of KEYS) {
        if (k.indexOf('wss://') >= 0) continue;
        assert(!/[\u3040-\u30ff]/.test(d[k]), l + ' has Kana: ' + k);
        // 「豆包」这类品牌名允许保留汉字；其余汉字视为漏译
        const stripped = d[k].replace(/豆包/g, '');
        assert(!/[\u4e00-\u9fff]/.test(stripped), l + ' has Han text: ' + k + ' => ' + d[k]);
    }
}

// ---------------- 4) CSS 兜底 ----------------
// 选择器可能是分组写法（.a, .b, .c { ... }），所以直接按「选择器 + 可选的顿号续写 + { ... }」
// 匹配，并要求目标选择器出现在行首位置。这样能抓出 .dsc-db-sub 被写成 ".dsc-db-sub 之类的坏选择器。
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function rule(sel, body) {
    const re = new RegExp('(?:^|\\n)[ \\t]*' + esc(sel) + '\\s*(?:,[^{]*)?\\{[^}]*' + esc(body));
    assert(re.test(css), 'css rule missing: ' + sel + ' { ' + body + ' }');
}

// 花括号配平 + 选择器不许以引号开头（手工编辑最容易手滑成 ".dsc-x {）
assert.strictEqual((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'css braces unbalanced');
assert(!/(?:^|\n)[ \t]*["'][^"'\n]*\{/.test(css), 'css has a selector starting with a quote');

rule('.dsc-db-hint', 'overflow-wrap: anywhere');
rule('.dsc-db-hint', 'word-break: break-word');
rule('.dsc-db-sub', 'overflow-wrap: anywhere');
rule('.dsc-db-field > label', 'overflow-wrap: anywhere');
rule('.dsc-db-status', 'overflow-wrap: anywhere');
rule('.dsc-db-field input', 'text-overflow: ellipsis');
rule('.dsc-db-field input::placeholder', 'text-overflow: ellipsis');

// ---------------- 5) 缓存版本 ----------------
assert(html.includes('dsc-doubao.css?v=20261207-copyfit1'), 'css cache version not bumped');
assert(html.includes('dsc-doubao.js?v=20261207-copyfit1'), 'js cache version not bumped');
assert(html.includes('i18n/locales/dsc-doubao.js?v=20261207-copyfit1'), 'locale cache version not bumped');

console.log('DOUBAO_SETTINGS_COPY_PASS=1;LANGS=' + LANGS.length + ';KEYS=' + KEYS.length);
