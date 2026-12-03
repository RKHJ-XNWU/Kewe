#!/usr/bin/env node
/* 全站六语语言包回归：键集合一致、无重复键、关键中文残留为 0。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const LANGS = ['zh', 'ja', 'en', 'ko', 'ru', 'fr'];
const roots = path.join(__dirname, '..', 'i18n', 'locales');

function readPack(lang) {
    const file = path.join(roots, lang + '.js');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const map = new Map();
    for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('//') || !line.includes('|')) continue;
        const i = line.indexOf('|');
        const key = line.slice(0, i).trim();
        const val = line.slice(i + 1).trim();
        assert(!map.has(key), lang + ' duplicate key: ' + key);
        map.set(key, val);
    }
    return map;
}

const packs = Object.fromEntries(LANGS.map(l => [l, readPack(l)]));
const baseKeys = [...packs.zh.keys()].sort();

assert(baseKeys.length >= 1500, 'unexpectedly small dictionary: ' + baseKeys.length);
for (const l of LANGS) {
    assert.strictEqual(packs[l].size, baseKeys.length, l + ' key count differs from zh');
    assert.deepStrictEqual([...packs[l].keys()].sort(), baseKeys, l + ' key set differs from zh');
}

// 这些是明确的简体中文句子，不应出现在日语/英语/韩语/俄语/法语值里。
// 日语里的汉字（設定/接続/画像等）是正常写法，不能一概而论。
const leftovers = ['缺少会话ID', '未找到要更新的消息', '内容不能为空', '公告不存在', '豆包语音通话', '豆包生图'];
for (const l of ['ja', 'en', 'ko', 'ru', 'fr']) {
    for (const [k, v] of packs[l]) {
        for (const bad of leftovers) {
            assert(!v.includes(bad), l + ' still contains Chinese: ' + bad + ' <- ' + k);
        }
    }
}

console.log('I18N_LOCALES_TESTS_PASS=' + baseKeys.length);
