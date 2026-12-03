#!/usr/bin/env node
/* 搜索状态文案回归：没有真实搜索事件时，绝不能先写“正在联网搜索”。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'deepseek-chat.js'), 'utf8');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok', passed, name); }

test('pre-fetch placeholder never claims web search from the user toggle', () => {
    // 旧写法：payload.webSearch ? '正在联网搜索…' : '正在思考…'
    assert(!/payload\.webSearch\s*\?\s*dscT\('🔍 正在联网搜索…'\)/.test(src),
        'placeholder still keys off payload.webSearch');
    assert(/var phLine = dscT\('🧠 正在思考…'\);/.test(src),
        'placeholder should stay neutral');
    assert(/phLabel\.textContent = dscT\('🧠 正在思考…'\);/.test(src),
        'panel title should not claim web search before an event');
});

test('real search events still surface searching / result counts', () => {
    assert(/currentEvent === 'search_progress'/.test(src));
    assert(/thinkLabel\.textContent = dscT\('🔎 联网搜索'\)/.test(src));
    assert(/dscT\('🔍 正在搜索「\{0\}」…'/.test(src));
    assert(/dscT\('✅ 已检索 \{0\} 个网页，正在阅读…'/.test(src));
});

console.log('SEARCH_STATUS_TESTS_PASS=' + passed);
