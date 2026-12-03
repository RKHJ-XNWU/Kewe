#!/usr/bin/env node
/* 通话代理错误本地化回归：动态中文错误不得直通非中文界面。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok ' + passed + ' ' + name); }

const doubaoSrc = fs.readFileSync(path.join(root, 'dsc-doubao.js'), 'utf8');
const start = doubaoSrc.indexOf('    function dscCallErrorText(raw)');
const end = doubaoSrc.indexOf('window.dscCallErrorText = dscCallErrorText;', start);
assert(start > 0 && end > start, 'dscCallErrorText must exist in the shared module');

const dict = {
    '无法连接到端到端语音服务：': 'Cannot connect to the end-to-end voice service: ',
    '端到端语音服务的认证信息未设置。请在设置界面输入豆包语音 API Key。':
        'End-to-end voice service credentials are not set.',
};
const window = {
    I18N: {
        t(s) { return dict[s] === undefined ? s : dict[s]; },
    },
};
const ctx = vm.createContext({ window, String, console });
vm.runInContext(doubaoSrc.slice(start, end) + '\nwindow.dscCallErrorText = dscCallErrorText;', ctx);
const localize = window.dscCallErrorText;

test('whole-sentence errors are translated from the dictionary', () => {
    assert.strictEqual(
        localize('端到端语音服务的认证信息未设置。请在设置界面输入豆包语音 API Key。'),
        'End-to-end voice service credentials are not set.');
});

test('prefix plus dynamic reason keeps the reason and translates the prefix', () => {
    assert.strictEqual(
        localize('无法连接到端到端语音服务：Connection refused'),
        'Cannot connect to the end-to-end voice service: Connection refused');
});

test('unknown Chinese errors fall back to the shared error barrier', () => {
    window.dscLocalizeError = () => '⚠️ An error occurred';
    assert.strictEqual(localize('某个未收录的中文错误'), '⚠️ An error occurred');
});

test('empty input stays empty instead of inventing text', () => {
    assert.strictEqual(localize(''), '');
    assert.strictEqual(localize(null), '');
});

test('both call front-ends route backend errors through the localizer', () => {
    const duplex = fs.readFileSync(path.join(root, 'dsc-duplex.js'), 'utf8');
    const video = fs.readFileSync(path.join(root, 'dsc-realtime-video.js'), 'utf8');
    assert(/function errText\(raw\)/.test(duplex) && /window\.dscCallErrorText/.test(duplex),
        'voice call must define the localizer bridge');
    assert(duplex.includes("T('接続に失敗しました：{0}', errText(msg))"), 'voice connect error not localized');
    assert(duplex.includes("T('豆包エラー：{0}', errText(msg))"), 'voice stream error not localized');
    assert(/function callErr\(raw\)/.test(video) && /window\.dscCallErrorText/.test(video),
        'video call must define the localizer bridge');
    assert(video.includes('callErr(V.status.reason)'), 'video config hint not localized');
    assert(video.includes("vcToast(callErr(msg), 'error')"), 'video error toast not localized');
    assert(/callErr\(msg\) : code/.test(video), 'screen-share failure not localized');
});

test('all six languages carry the dynamic call errors', () => {
    const fixes = fs.readFileSync(path.join(root, 'i18n/locales/fixes.js'), 'utf8');
    // 每条词条归属到它前面最近的一个 I18N.add('<lang>') 块，避免整文件 split
    // 因中文 key 与译文同名而重复计数。
    function owners(key) {
        const counts = { zh: 0, ja: 0, en: 0, ko: 0, ru: 0, fr: 0 };
        const token = '"' + key + '":';
        let idx = fixes.indexOf(token);
        while (idx >= 0) {
            const head = fixes.slice(0, idx);
            const add = head.lastIndexOf("I18N.add('");
            const lang = /I18N\.add\('(zh|ja|en|ko|ru|fr)'/.exec(fixes.slice(add, add + 40));
            assert(lang, 'entry must live inside an I18N.add block: ' + key);
            counts[lang[1]]++;
            idx = fixes.indexOf(token, idx + token.length);
        }
        return counts;
    }
    for (const key of ['无法连接到端到端语音服务：', '无法连接到实时音视频服务：',
        '端到端语音服务的认证信息未设置。请在设置界面输入豆包语音 API Key。',
        '端到端实时音视频服务的认证信息未设置。请在设置界面输入豆包语音 API Key。',
        'RTC 的 AccessKey / SecretKey 未设置。请在设置界面输入。',
        'RoomId 未设置（请在设置界面或请求中指定）']) {
        const counts = owners(key);
        for (const lang of ['zh', 'ja', 'en', 'ko', 'ru', 'fr']) {
            assert.strictEqual(counts[lang], 1, lang + ' must define exactly once: ' + key);
        }
    }
});

console.log('CALL_ERROR_I18N_TEST_PASS=' + passed);
