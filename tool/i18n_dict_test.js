#!/usr/bin/env node
/* 六语完整词典回归（含 -extra / fixes 覆盖层）。
 * 现有 i18n_locales_test 只读主字典；本测试按 index.html 的真实顺序加载，
 * 验证 2300+ 条键集合一致、非中日语无中文/假名残留、术语表不再被 | 截断。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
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

vm.runInThisContext(fs.readFileSync(path.join(root, 'i18n/i18n.js'), 'utf8'));

// 必须和 index.html 的 script 顺序一致：主字典 → extra → 覆盖层。
const order = [
    'ja', 'ja-extra', 'zh', 'zh-extra', 'en', 'en-extra',
    'ko', 'ko-extra', 'ru', 'ru-extra', 'fr', 'fr-extra',
    'ds-devtools', 'download', 'dsc-doubao', 'fixes'
];
for (const name of order) {
    const file = path.join(root, 'i18n/locales', name + '.js');
    assert(fs.existsSync(file), 'missing locale file: ' + name);
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: name + '.js' });
}

const LANGS = ['zh', 'ja', 'en', 'ko', 'ru', 'fr'];
const dicts = Object.fromEntries(LANGS.map(l => [l, I18N.dict(l)]));
const base = Object.keys(dicts.zh);
assert(base.length >= 2300, 'dictionary too small: ' + base.length);
for (const l of LANGS) {
    assert.strictEqual(Object.keys(dicts[l]).length, base.length, l + ' key count differs');
    assert.deepStrictEqual(Object.keys(dicts[l]).sort(), base.slice().sort(), l + ' key set differs');
}

// en/ko/ru/fr 是拉丁/谚文/西里尔文字；值里出现汉字或假名即为未翻译残留。
// 技术标识符（RTC AppId 等）可以为空映射，但不能是中日文句子。
for (const l of ['en', 'ko', 'ru', 'fr']) {
    for (const [k, v] of Object.entries(dicts[l])) {
        assert(!/[\u3400-\u9fff]/.test(v), l + ' has Han text: ' + k + ' => ' + v);
        assert(!/[\u3040-\u30ff]/.test(v), l + ' has Kana text: ' + k + ' => ' + v);
    }
}

const glossary = '用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。';
for (const l of LANGS) {
    assert(dicts[l][glossary], l + ' glossary key missing');
    assert(!dicts[l]['用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id'],
        l + ' has truncated glossary key');
}

console.log('I18N_DICT_TEST_PASS=' + base.length);
