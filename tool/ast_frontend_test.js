#!/usr/bin/env node
/* AST front-end regression tests. Run: node tool/ast_frontend_test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const document = {
    getElementById() { return null; },
    addEventListener() {},
    createElement() { return { style: {}, setAttribute() {} }; },
    body: { appendChild() {} },
    hidden: false,
};
const window = { addEventListener() {} };
const context = vm.createContext({
    window, document, navigator: {}, location: { protocol: 'http:', host: 'localhost' },
    localStorage: { getItem() { return null; }, setItem() {} },
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Float32Array, Int16Array, Uint8Array, ArrayBuffer, Date, Math, JSON,
    btoa(s) { return Buffer.from(s, 'binary').toString('base64'); },
    atob(s) { return Buffer.from(s, 'base64').toString('binary'); },
});
const file = path.join(__dirname, '..', 'dsc-interpret.js');
vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
const api = window.dscInterpret;
const V = api._debug();
const T = api._test;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok', passed, name); }
function frame(rms, n = 160) { return new Float32Array(n).fill(rms); }
function isSilent(x) { return x.every(v => v === 0); }

test('rolling reconnect queue keeps the newest 2 seconds in order', () => {
    V.pendingChunks = [];
    V.droppedPending = 0;
    for (let i = 0; i < 140; i++) T.queuePending('p' + i);
    assert.strictEqual(V.pendingChunks.length, 100);
    assert.strictEqual(V.pendingChunks[0], 'p40');
    assert.strictEqual(V.pendingChunks[99], 'p139');
    assert.strictEqual(V.droppedPending, 40);
});

test('continuous playback suppresses echo and only opens after tail', () => {
    V.echoMode = 'stable';
    V.playUntilWall = 2000;
    const input = frame(0.2);
    assert(isSilent(T.filterEcho(input, 1000)));
    assert(isSilent(T.filterEcho(input, 2100)));
    assert.strictEqual(T.filterEcho(input, 2201), input);
});

test('headphone mode bypasses software gate', () => {
    V.echoMode = 'off';
    V.playUntilWall = Date.now() + 5000;
    const input = frame(0.01);
    assert.strictEqual(T.filterEcho(input, Date.now()), input);
});

test('short noise cannot trigger smart barge-in', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.bargeFrames = [];
    V.barging = false;
    V.echoFloor = 0.008;
    V.noiseFloor = 0.004;
    for (let i = 0; i < 10; i++) assert(isSilent(T.filterEcho(frame(0.12), 1000 + i * 10)));
    assert.strictEqual(V.barging, false);
});

test('sustained speech triggers once and replays the sentence onset', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.bargeFrames = [];
    V.barging = false;
    V.echoFloor = 0.008;
    V.noiseFloor = 0.004;
    V.sources = [];
    let out;
    for (let i = 0; i < 16; i++) {
        const candidate = T.filterEcho(frame(0.12), 1000 + i * 10);
        if (V.barging) { out = candidate; break; }
    }
    assert.strictEqual(V.barging, true);
    assert.strictEqual(out.length, 13 * 160);
    assert(out.every(v => Math.abs(v - 0.12) < 1e-6));
    assert.strictEqual(V.playUntilWall, 0);
});

test('ordinary microphone audio is untouched with no playback', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 0;
    V.barging = false;
    const input = frame(0.03);
    assert.strictEqual(T.filterEcho(input, 3000), input);
});

test('subtitle merge supports cumulative and overlapping deltas', () => {
    assert.strictEqual(T.mergeText('你好', '你好世界'), '你好世界');
    assert.strictEqual(T.mergeText('你好世', '世界'), '你好世界');
    assert.strictEqual(T.mergeText('你好', '你'), '你好');
});

test('finish drains every queued audio packet before finish can be sent', () => {
    const sent = [];
    V.pendingChunks = ['a1', 'a2', 'a3'];
    V.pendingFlushTimer = null;
    V.ws = { readyState: 1, send(x) { sent.push(x); } };
    T.drainPendingNow();
    assert.deepStrictEqual(sent, ['a1', 'a2', 'a3']);
    assert.strictEqual(V.pendingChunks.length, 0);
    V.ws = null;
});

test('default continuous mode preserves sustained speech instead of muting it', () => {
    V.echoMode = 'stable';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.bargeFrames = [];
    V.barging = false;
    V.echoFloor = 0.008;
    V.noiseFloor = 0.004;
    V.sources = [];
    let out;
    for (let i = 0; i < 17; i++) {
        const candidate = T.filterEcho(frame(0.12), 1000 + i * 10);
        if (V.barging) { out = candidate; break; }
    }
    assert.strictEqual(V.barging, true);
    assert.strictEqual(out.length, 17 * 160);
    assert(out.every(v => Math.abs(v - 0.12) < 1e-6));
});

test('barge-in replay includes quiet onset and loud speech together', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.bargeFrames = [];
    V.barging = false;
    V.echoFloor = 0.008;
    V.noiseFloor = 0.004;
    V.sources = [];
    let out;
    for (let i = 0; i < 5; i++) assert(isSilent(T.filterEcho(frame(0.005), 1000 + i * 10)));
    for (let i = 0; i < 13; i++) {
        const candidate = T.filterEcho(frame(0.12), 1050 + i * 10);
        if (V.barging) { out = candidate; break; }
    }
    assert.strictEqual(out.length, 18 * 160);
    assert(Math.abs(out[0] - 0.005) < 1e-6);
    assert(Math.abs(out[out.length - 1] - 0.12) < 1e-6);
});

test('large playback backlog never cancels queued audio', () => {
    assert.strictEqual(T.playbackRateFor(0.2), 1);
    assert.strictEqual(T.playbackRateFor(0.5), 1.08);
    assert.strictEqual(T.playbackRateFor(5), 1.16);
    let oldStopped = false;
    const oldSource = { stop() { oldStopped = true; } };
    let newSource;
    V.sources = [oldSource];
    V.nextTime = 15;
    V.playUntilWall = Date.now() + 5000;
    V.playCtx = {
        currentTime: 10,
        destination: {},
        createBuffer() { return { duration: 1, getChannelData() { return new Float32Array(1); } }; },
        createBufferSource() {
            newSource = { connect() {}, start() {}, stop() {}, playbackRate: { value: 1 } };
            return newSource;
        }
    };
    const pcm = Buffer.alloc(4); pcm.writeFloatLE(0.1, 0);
    T.playPcm(pcm.toString('base64'), 24000, 32);
    assert.strictEqual(oldStopped, false);
    assert.strictEqual(V.sources[0], oldSource);
    assert.strictEqual(newSource.playbackRate.value, 1.16);
    V.sources = [];
    V.playCtx = null;
});

test('all 23 AST language names are localized in six UI languages', () => {
    const codes = Object.keys(T.langNames);
    assert.strictEqual(codes.length, 23);
    assert.strictEqual(T.uiLangs.length, 6);
    for (const code of codes) {
        const names = T.langNames[code];
        assert.strictEqual(names.length, 6, code);
        for (let i = 0; i < T.uiLangs.length; i++) {
            window.I18N = { getLang() { return T.uiLangs[i]; } };
            assert.strictEqual(T.localizedLangName(code), names[i]);
            assert(names[i].trim().length > 0);
        }
    }
    delete window.I18N;
});

console.log(`AST_FRONTEND_TESTS_PASS=${passed}`);
