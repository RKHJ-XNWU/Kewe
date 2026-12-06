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

test('reconnect queue keeps six seconds so long sentences are not truncated', () => {
    V.pendingChunks = [];
    V.droppedPending = 0;
    for (let i = 0; i < 340; i++) T.queuePending('p' + i);
    assert.strictEqual(V.pendingChunks.length, 300);
    assert.strictEqual(V.pendingChunks[0], 'p40');
    assert.strictEqual(V.pendingChunks[299], 'p339');
    assert.strictEqual(V.droppedPending, 40);
});

test('continuous mode mutes uplink while TTS plays, so echo cannot loop back', () => {
    V.echoMode = 'stable';
    V.ttsOn = true;
    V.playUntilWall = 4000;
    V.duckOn = false;
    V.duckCooldown = 0;
    V.bargeMs = 0;
    V.echoFloor = 0.02;
    V.noiseFloor = 0.004;
    V.pend = [0.1, 0.2];
    const input = frame(0.2);
    assert.strictEqual(T.filterEcho(input, 1000), null);
    // 播报中的任何音量都不上行，先清掉残留半帧，避免播完后拼出旧句子。
    assert.strictEqual(V.pend.length, 0);
    for (let i = 0; i < 31; i++) assert.strictEqual(T.filterEcho(input, 1010 + i * 10), null);
    assert.strictEqual(V.duckOn, false);
    // 播报（含 359 结束）后立刻恢复，不靠 1.2s 冷却拖延。
    V.ttsOn = false;
    assert.strictEqual(T.filterEcho(input, 4300), input);
    assert.strictEqual(V.echoGateActive, false);
    V.ttsOn = false;
});

test('uplink gate covers the 200ms TTS tail and only applies to continuous mode', () => {
    assert.strictEqual(T.uplinkGated('stable', true, 0, 1000), false);
    assert.strictEqual(T.uplinkGated('stable', false, 900, 1000), true);
    assert.strictEqual(T.uplinkGated('stable', false, 700, 1000), false);
    assert.strictEqual(T.uplinkGated('stable', false, 1500, 1000), true);
    assert.strictEqual(T.uplinkGated('smart', true, 9999, 1000), false);
    assert.strictEqual(T.uplinkGated('off', true, 9999, 1000), false);
});

test('headphone mode bypasses software gate', () => {
    V.echoMode = 'off';
    V.playUntilWall = Date.now() + 5000;
    const input = frame(0.01);
    assert.strictEqual(T.filterEcho(input, Date.now()), input);
});

test('short noise cannot trigger ducking', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.bargeUntil = 0;
    V.duckOn = false;
    V.bargeMuteUntil = 0;
    V.echoFloor = 0.02;
    V.noiseFloor = 0.004;
    for (let i = 0; i < 10; i++) {
        // 播报期一律先本地缓冲，不上行；短噪声不足以打断。
        assert.strictEqual(T.filterEcho(frame(0.02), 1000 + i * 10), null);
    }
    assert.strictEqual(V.duckOn, false);
    assert.strictEqual(V.bargeMs, 0);
});

test('smart mode buffers quiet speech during playback without ducking', () => {
    V.echoMode = 'smart';
    V.ttsOn = true;
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.duckOn = false;
    V.duckCooldown = 0;
    V.bargeMuteUntil = 0;
    V.echoFloor = 0.02;
    V.noiseFloor = 0.004;
    for (let i = 0; i < 30; i++) {
        assert.strictEqual(T.filterEcho(frame(0.006), 1000 + i * 10), null);
    }
    // 播报期先缓冲，轻声不足以触发 240ms 抢话，也不会被当成上行原文。
    assert.strictEqual(V.duckOn, false);
    assert.strictEqual(V.playUntilWall, 10000);
    assert(V.bargeBuf.length > 0);
    V.bargeBuf = [];
    V.bargeBufSamples = 0;
    V.ttsOn = false;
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

test('smart mode stops playback on sustained loud speech to cut echo', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.bargeMs = 0;
    V.duckOn = false;
    V.duckCooldown = 0;
    V.echoFloor = 0.008;
    V.noiseFloor = 0.004;
    V.playGain = { gain: { value: 1 } };
    V.playCtx = { currentTime: 0 };
    let stopped = false;
    V.bargeMuteUntil = 0;
    V.sources = [{ stop() { stopped = true; } }];
    for (let i = 0; i < 32; i++) T.filterEcho(frame(0.12), 1000 + i * 10);
    // 智能抢话确认后必须真停播：留 12% 回声也够麦克风再识别一轮。
    assert.strictEqual(stopped, true);
    assert.strictEqual(V.sources.length, 0);
    assert.strictEqual(V.playUntilWall, 0);
    assert(V.bargeMuteUntil >= 2000);
    V.sources = [];
    V.playGain = null;
    V.playCtx = null;
});

test('breathing noises never trigger ducking or a speech claim', () => {
    V.echoMode = 'smart';
    V.playUntilWall = 10000;
    V.duckOn = false;
    V.duckCooldown = 0;
    V.bargeMs = 0;
    V.bargeMuteUntil = 0;
    V.echoFloor = 0.02;
    V.noiseFloor = 0.004;
    V.playGain = { gain: { value: 1 } };
    V.playCtx = { currentTime: 0 };
    // 叹气/呼气是宽带气息：每个采样都过零，周期性接近 0。
    // 音量可以很大，但绝不能被判成“有人在说话”。
    const breath = new Float32Array(160);
    for (let i = 0; i < 160; i++) breath[i] = (i % 2 ? -1 : 1) * 0.08;
    for (let i = 0; i < 120; i++) {
        assert.strictEqual(T.filterEcho(breath, 1000 + i * 10), null);
    }
    assert.strictEqual(V.duckOn, false);
    assert.strictEqual(V.bargeMs, 0);
    assert(V.voiceZcr > 0.8);
    V.playGain = null;
    V.playCtx = null;
});

test('upstream source subtitle never attenuates the translated voice', () => {
    V.echoMode = 'smart';
    V.ttsOn = false;
    V.playUntilWall = 10000;
    V.duckOn = false;
    V.duckConfirmed = false;
    V.duckCooldown = 0;
    V.playBaseGain = 1.28;
    V.playGain = { gain: { value: 1.28 } };
    V.playCtx = { currentTime: 0 };
    T.confirmUserSpeech(5000);
    // 旧实现这里会 duckPlayback(0.12)，把整段译文压到 12%，对方听不见。
    assert.strictEqual(V.duckOn, false);
    assert.strictEqual(V.playGain.gain.value, 1.28);
    assert.strictEqual(V.duckConfirmed, true);
    V.playUntilWall = 0;
    T.filterEcho(frame(0), 5500);
    T.filterEcho(frame(0), 6000);
    assert.strictEqual(V.playGain.gain.value, 1.28);
    V.playGain = null;
    V.playCtx = null;
});

test('product-name ASR repair restores the swallowed 声 character', () => {
    assert.strictEqual(T.repairAstText('source', '同传传译大模型'), '同声传译大模型');
    assert.strictEqual(T.repairAstText('source', '这是同传传译，不是同传。'), '这是同声传译，不是同传。');
    assert.strictEqual(T.repairAstText('source', '同传 传译大模型'), '同声传译大模型');
    assert.strictEqual(T.repairAstText('source', '同传-传译大模型'), '同声传译大模型');
    assert.strictEqual(T.repairAstText('source', '同声传译大模型'), '同声传译大模型');
    // 目标语字幕不强行改写，避免把用户原话中的正常“同传”改掉。
    assert.strictEqual(T.repairAstText('translation', '同传传译'), '同传传译');
});

test('no local energy path claims the user is speaking', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'dsc-interpret.js'), 'utf8');
    assert(!/setStatus\(T\('检测到你说话/.test(src));
    assert(!/setStatus\(T\('检测到持续人声/.test(src));
});

test('large playback backlog never cancels queued audio', () => {
    assert.strictEqual(T.playbackRateFor(0.2), 1);
    assert.strictEqual(T.playbackRateFor(0.5), 1.02);
    // ★ 2026-12-04：上限从 1.14 再降到 1.06，14% 的提速已经明显变调
    assert.strictEqual(T.playbackRateFor(5), 1.06);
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
    assert.strictEqual(newSource.playbackRate.value, 1.06);
    V.sources = [];
    V.playCtx = null;
});

test('smart barge-in is the default and old in-flight TTS is never replayed', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'dsc-interpret.js'), 'utf8');
    assert(/echoMode: 'smart'/.test(src), 'runtime default must be smart barge-in');
    assert(/dsc_ast_echo'\) \|\| 'smart'/.test(src), 'first-open selector must default to smart');
    assert(!/function (deferAudio|flushDeferred)/.test(src), 'old audio must not have a replay queue');
    let buffersCreated = 0;
    V.playCtx = {
        currentTime: 0,
        destination: {},
        createBuffer() { buffersCreated++; throw new Error('old audio reached the decoder'); }
    };
    V.bargeMuteUntil = Date.now() + 500;
    V.sources = [];
    const pcm = Buffer.alloc(4); pcm.writeFloatLE(0.2, 0);
    T.playPcm(pcm.toString('base64'), 24000, 32);
    assert.strictEqual(buffersCreated, 0, 'old in-flight audio must be discarded before decoding');
    assert.strictEqual(V.sources.length, 0, 'interrupted round must leave an empty playback queue');
    V.bargeMuteUntil = 0;
    V.playCtx = null;
});

test('dropped uplink audio is reported instead of disappearing silently', () => {
    const fe = fs.readFileSync(path.join(__dirname, '..', 'dsc-interpret.js'), 'utf8');
    const be = fs.readFileSync(path.join(__dirname, '..', 'lib', 'src', 'doubao_ast.dart'), 'utf8');
    assert(/void _noteDropped\(int bytes\)/.test(be), 'backend must log every dropped frame');
    assert(/logp\('⚠️ 同传上行丢弃/.test(be), 'drop must be visible in Termux logs');
    assert(/'type': 'uplink_drop'/.test(be), 'backend must notify the browser');
    assert(!/droppedStaleAudioBytes \+= dropped\.length/.test(be),
        'raw counter increments must go through _noteDropped');
    assert(/m\.type === 'uplink_drop'/.test(fe), 'panel must explain possible missed translation');
});

test('loudness is locked per sentence and silence is never boosted', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'dsc-interpret.js'), 'utf8');
    // 逐块跟随峰值会把句中气声/底噪放大 → 持续滋滋声；必须句级冻结 + 噪声门。
    assert(/sentActive/.test(src), 'loudness must be locked per sentence');
    assert(/rms >= 0\.0035 && pk >= 0\.01/.test(src), 'silence must not enter the loudness path');
    assert(/if \(voiced && !V\.sentActive/.test(src), 'gain may only be set at sentence start');
    assert(/V\.sources\.shift\(\);/.test(src), 'overflow must drop references only');
    assert(/event === 350[\s\S]{0,320}V\.sentActive = false/.test(src),
        'each TTS sentence must re-arm the loudness decision');
    assert(!/V\.sources\.shift\(\)\.stop\(\)/.test(src), 'overflow must never stop queued audio');
});

test('quiet speech is boosted without changing its duration or clipping', () => {
    const input = frame(0.004);
    const out = T.boostQuietSpeech(input);
    assert.strictEqual(out.length, input.length);
    assert(Math.abs(out[0]) > Math.abs(input[0]) * 2);
    assert(out.every(v => Math.abs(v) <= 1));
});

test('quiet continuous voice is sent immediately instead of becoming silence', () => {
    T.resetContinuousSpeech();
    const out = T.continuousSpeechFrames(frame(0.004));
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].length, 160);
    assert.strictEqual(V.speechActive, true);
});

test('short pause is bridged so speech resumes in the same upstream utterance', () => {
    T.resetContinuousSpeech();
    T.continuousSpeechFrames(frame(0.03));
    for (let i = 0; i < 40; i++) {
        assert.strictEqual(T.continuousSpeechFrames(frame(0)).length, 0);
    }
    const out = T.continuousSpeechFrames(frame(0.03));
    const samples = out.reduce((n, f) => n + f.length, 0);
    assert.strictEqual(samples, 9 * 160); // 80ms bridge + 10ms new voice
    assert.strictEqual(V.speechActive, true);
});

test('real 0.45 second pause is released so sentences still finalize quickly', () => {
    T.resetContinuousSpeech();
    T.continuousSpeechFrames(frame(0.03));
    for (let i = 0; i < 44; i++) {
        assert.strictEqual(T.continuousSpeechFrames(frame(0)).length, 0);
    }
    const out = T.continuousSpeechFrames(frame(0));
    assert.strictEqual(out.reduce((n, f) => n + f.length, 0), 7200);
    assert.strictEqual(V.speechActive, false);
    assert.strictEqual(V.pauseOpen, true);
});

test('silence after a confirmed pause streams in real time instead of re-buffering', () => {
    T.resetContinuousSpeech();
    T.continuousSpeechFrames(frame(0.03));
    for (let i = 0; i < 60; i++) T.continuousSpeechFrames(frame(0));
    // 之后每一帧静音都立即上行，不再等第二个 0.6 秒，避免收句延迟叠加。
    for (let i = 0; i < 120; i++) {
        const out = T.continuousSpeechFrames(frame(0));
        assert.strictEqual(out.length, 1);
        assert.strictEqual(out[0].length, 160);
    }
    assert.strictEqual(V.silenceSamples, 0);
});

test('new utterance keeps 200ms onset pre-roll instead of eating weak syllables', () => {
    T.resetContinuousSpeech();
    // 40 帧 = 400ms，仍小于 0.45s 真停顿门限，静音仍处于预滚缓存中。
    for (let i = 0; i < 40; i++) T.continuousSpeechFrames(frame(0.001));
    const out = T.continuousSpeechFrames(frame(0.03));
    assert.strictEqual(out.reduce((n, f) => n + f.length, 0), 21 * 160);
});

test('subtitle finals coalesce within continuous speech and split after a real pause', () => {
    V.srcText = V.srcHist = V.tgtText = V.tgtHist = '';
    V.srcEndTime = V.tgtEndTime = -1;
    V.srcFinalAt = V.tgtFinalAt = 0;
    // 协议语义：每个句子只发一次 Start(650)，所以 Start 到了就是新的一句。
    T.beginLine('source', 0);
    T.appendText('source', '这是', true, 300);
    assert.strictEqual(V.srcHist, '');
    T.beginLine('source', 500);      // 起点变了 = 新句
    T.appendText('source', '什么意思', true, 900);
    assert.strictEqual(V.srcHist, '这是\n', '上一句立即收行');
    assert.strictEqual(V.srcText, '什么意思');
    T.beginLine('source', 3000);
    T.appendText('source', '下一句', true, 3200);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '这是\n什么意思\n下一句\n');
});

test('English subtitle fragments receive a space when coalesced', () => {
    V.tgtText = V.tgtHist = '';
    V.tgtEndTime = -1;
    V.tgtFinalAt = 0;
    T.beginLine('translation', 0);
    T.appendText('translation', 'This is.', true, 300);
    T.beginLine('translation', 500);
    T.appendText('translation', 'What does it mean?', true, 900);
    T.flushCurrent('translation');
    // 起点 0 → 500 是两个句子边界，和原文同款用例保持一致：一句一行。
    assert.strictEqual(V.tgtHist, 'This is.\nWhat does it mean?\n');
});

test('same sentence revision is replaced, not displayed twice', () => {
    // 真机复现：上游先发 “loop hole”，再发修订版 “loophole”，语音只合成一次。
    assert.strictEqual(
        T.mergeText('What exactly is this loop hole?',
            'What exactly is this loophole?'),
        'What exactly is this loophole?');
    // 修订顺序反过来时保留空格更少（更正确）的那一版。
    assert.strictEqual(
        T.mergeText('What exactly is this loophole?',
            'What exactly is this loop hole?'),
        'What exactly is this loophole?');
    // 中文删掉个别虚词的修订：保留信息更完整的一版。
    assert.strictEqual(T.mergeText('这到底是什么漏洞？', '这是什么漏洞'),
        '这到底是什么漏洞？');
    // 真正的两句话仍然要合并成一句，不能被误当成重复。
    assert.strictEqual(T.mergeText('这是', '什么意思'), '这是什么意思');
    assert.strictEqual(T.mergeText('今天天气不错', '适合出门'), '今天天气不错适合出门');
});

test('duplicate revision in history replaces the previous line', () => {
    V.srcText = V.srcHist = '';
    V.srcLast = null;
    V.srcEndTime = -1;
    V.srcFinalAt = 0;
    T.pushHistory('source', 'What exactly is this loop hole?');
    T.pushHistory('source', 'What exactly is this loophole?');
    assert.strictEqual(V.srcHist, 'What exactly is this loophole?\n');
    assert.strictEqual(V.srcHist.split('\n').filter(Boolean).length, 1);

    V.srcHist = '';
    V.srcLast = null;
    T.pushHistory('source', '这到底是什么漏洞？');
    T.pushHistory('source', '这是什么漏洞');
    assert.strictEqual(V.srcHist.split('\n').filter(Boolean).length, 1);
    // 修订丢掉了“到底”，保留信息更完整的那一版。
    assert.strictEqual(V.srcHist, '这到底是什么漏洞？\n');
});

test('late revision of the same sentence never creates a second line', () => {
    V.tgtText = V.tgtHist = '';
    V.tgtEndTime = -1;
    V.tgtFinalAt = 0;
    V.tgtLast = null;
    V.tgtPendingNew = false;
    T.beginLine('translation', 0);
    T.appendText('translation', 'What exactly is this loop hole?', true, 900);
    // 2 秒后才到的修订稿：按旧逻辑会先换行，界面上出现两遍。
    T.beginLine('translation', 2000);
    T.appendText('translation', 'What exactly is this loophole?', true, 2100);
    assert.strictEqual(V.tgtHist, '');
    assert.strictEqual(V.tgtText, 'What exactly is this loophole?');
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist, 'What exactly is this loophole?\n');
});

test('short sentence retranslation replaces the tail instead of duplicating', () => {
    // 真机：末影龙被错切成 “erm ite”，随后又出一版 “Endermite.”。
    assert.strictEqual(
        T.mergeText('Enderman. Dragon. erm ite.', 'Endermite.'),
        'Enderman. Dragon. Endermite.');
    // 已经完整的短句再收到同一句，绝不能变成两遍。
    assert.strictEqual(T.mergeText('牛乳。乳头。', '乳头。'), '牛乳。乳头。');
    // 真正的下一句仍然要接上，不能被误删。
    assert.strictEqual(T.mergeText('今天下雨。', '记得带伞。'), '今天下雨。记得带伞。');
    // 同一段音频的两次翻译：只保留一版。
    V.tgtText = V.tgtHist = '';
    V.tgtEndTime = -1;
    V.tgtFinalAt = 0;
    V.tgtLast = null;
    V.tgtPendingNew = false;
    V.tgtSegStart = NaN;
    V.tgtSegBase = 0;
    T.beginLine('translation', 1000);
    T.appendText('translation', 'Let us fix it.', true, 1400, 1000);
    T.appendText('translation', 'Please fix it.', true, 1500, 1000);
    assert.strictEqual(V.tgtText, 'Please fix it.');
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


test('s2s url carries public voice and speech rate', () => {
    V.runMode = 's2s'; V.runSource = 'zh'; V.runTarget = 'en';
    V.speaker = 'zh_female_vv_uranus_bigtts'; V.rate = 20;
    const u = T.astWsUrl();
    assert(u.indexOf('mode=s2s') > 0);
    assert(u.indexOf('speaker=zh_female_vv_uranus_bigtts') > 0);
    assert(u.indexOf('rate=20') > 0);
    // 产品名热词必须随连接上行，避免“同声传译”被识别成“同传传译”。
    assert(u.indexOf('hotwords=') > 0);
    assert(decodeURIComponent(u).indexOf('同声传译') > 0);
    V.runMode = 's2t';
    assert(T.astWsUrl().indexOf('speaker=') < 0);
    assert(T.astWsUrl().indexOf('rate=') < 0);
    assert.strictEqual(T.publicVoiceOk('ja'), false);
    V.runMode = 's2s'; V.runTarget = 'ja'; V.speaker = ''; V.rate = 0;
    assert(T.astWsUrl().indexOf('speaker=') < 0);
});

test('usage billing takes max and tts state renders six-language text', () => {
    V.billingMs = 0; V.ttsOn = false;
    T.noteUsage(1200);
    T.noteUsage(800);
    assert.strictEqual(V.billingMs, 1200);
    window.I18N = { t(s, a) { return String(s).replace('{0}', a); } };
    assert.strictEqual(T.usageText(), '本次计费 1.2 秒');
    T.noteTts(350);
    assert.strictEqual(T.usageText(), '译文播报中… · 本次计费 1.2 秒');
    T.noteTts(351);
    assert.strictEqual(T.usageText(), '译文播报中… · 本次计费 1.2 秒');
    T.noteTts(359);
    assert.strictEqual(T.usageText(), '本次计费 1.2 秒');
    delete window.I18N;
    V.billingMs = 0; V.ttsOn = false;
});

test('同字面句子即使隔了 2.5 秒，也只留一条（宁可合并，绝不重复）', () => {
    V.srcText = V.srcHist = '';
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    V.srcPendingNew = false; V.srcSegStart = NaN; V.srcSegBase = 0;
    T.beginLine('source', 0);
    T.appendText('source', '好的。', true, 500, 0);
    T.beginLine('source', 3000); // 间隔 2.5 秒，判为新的一段
    T.appendText('source', '好的。', true, 3500, 3000);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '好的。\n', '同字面只允许一行');
});

test('late spacing-only revision still merges instead of splitting', () => {
    V.srcText = V.srcHist = '';
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    V.srcPendingNew = false; V.srcSegStart = NaN; V.srcSegBase = 0;
    T.beginLine('source', 0);
    T.appendText('source', 'loop hole', true, 900, 0);
    T.beginLine('source', 3000); // 晚到 2.1 秒的修订稿
    T.appendText('source', 'loophole', true, 3100, 3000);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, 'loophole\n');
    assert.strictEqual(V.srcHist.split('\n').filter(Boolean).length, 1);
});

test('voice and rate rows stay visible for non-public targets', () => {
    const src = fs.readFileSync(file, 'utf8');
    assert(!/var show = mode === 's2s' && publicVoiceOk\(tgt\)/.test(src),
        'non-English targets must not hide the whole voice/rate rows');
    assert(src.includes('dscAstVoiceNote'), 'non-public targets need an inline explanation');
    assert(/V\.rate = \(mode === 's2s' && rateEl\)/.test(src),
        'speech rate must be sent for cloned-voice S2S too');
});

test('AST defaults are 1.0x and server-side real-time voice clone', () => {
    const src = fs.readFileSync(file, 'utf8');
    assert(/<option value="0" selected>1\.0x<\/option>/.test(src), 'default rate must be 1.0x');
    assert(src.includes("rateSchema === '2'"), 'old saved 0.8 default must migrate once');
    assert(src.includes("T('默认（服务端）')"), 'default voice must be the server-side clone option');
    assert(/<option value="" selected>/.test(src), 'server-side clone must be selected by default');
});

test('seamless recovery and media-volume output are wired', () => {
    const src = fs.readFileSync(file, 'utf8');
    assert(/playBaseGain:\s*12\.0/.test(src), 'AST output gain must be loud enough on phone speaker');
    // ★ 2026-12-03 同传音量修复：-14dB / 10:1 压缩器把整段译文压到很小，
    //   改为自适应响度 + 限峰器，峰值贴近满刻度但不过载。
    assert(/normGain/.test(src), 'AST output needs adaptive loudness');
    assert(/playComp\.threshold\.value = -1\.2/.test(src), 'AST limiter must sit near full scale');
    assert(/playComp\.ratio\.value = 12/.test(src), 'AST limiter must stop clipping');
    assert(src.includes("m.type === 'reconnecting'"), 'frontend must accept in-place reconnecting status');
    assert(src.includes('createMediaStreamDestination'), 'AST output must use a media stream for hardware volume');
    assert(src.includes('startBgPulse'), 'AST must keep an audio pulse in background');
    assert(/a\.volume = 1/.test(src), 'media element must stay at full user volume');
    assert(src.includes("type: 'ping'"), 'background pulse must keep the browser websocket alive');
    assert(src.includes("mediaSession.playbackState = 'playing'"), 'media session must stay in playing state');
    assert(!src.includes("duckPlayback(0.12)"), 'old 12% ducking must never return');
    assert(!src.includes("proc.connect(ac.destination)"), 'mic fallback must not monitor to speakers');
});


test('同一句无论上游发几次 final，都只留一条', () => {
    // 场景 A：上游对同一段音频重译，结尾时间戳不变 → 仍是一行。
    V.srcText = '';
    V.srcHist = '';
    V.srcLast = null;
    V.srcFinalEnd = undefined;
    V.srcPendingNew = false;
    T.appendText('source', '你好', true, 300, 0);
    T.appendText('source', '你好', true, 300, 0);
    assert.strictEqual(V.srcText, '你好', '重译版不能变成两行');
    assert.strictEqual(V.srcHist, '', '重译版不能推进历史');

    // 场景 B：结尾时间戳往后推进（真机截图就是这种）→ 仍然只留一条。
    V.srcText = '';
    V.srcHist = '';
    V.srcLast = null;
    V.srcFinalEnd = undefined;
    V.srcPendingNew = false;
    T.appendText('source', '你好', true, 300, 0);
    T.appendText('source', '你好', true, 700, 100);
    T.appendText('source', '你好', true, 1100, 200);
    assert.strictEqual(V.srcHist, '', '重译版绝不能推进历史');
    assert.strictEqual(V.srcText, '你好', '只留一条');

    // 场景 C：短句（2 字）走不到“长句修订”判据，也必须只留一条。
    V.srcText = '';
    V.srcHist = '';
    V.srcLast = null;
    V.srcPendingNew = false;
    T.appendText('source', '谢谢。', true, 500, 200);
    T.appendText('source', '谢谢。', true, 900, 260);
    assert.strictEqual(V.srcText, '谢谢。', '短句重复不能变成“谢谢。谢谢。”');
    assert.strictEqual(V.srcHist, '', '短句重复不能落两行');

    // 场景 D：译文同样只留一条。
    V.tgtText = '';
    V.tgtHist = '';
    V.tgtLast = null;
    V.tgtPendingNew = false;
    T.appendText('translation', 'Thank you.', true, 500, 200);
    T.appendText('translation', 'Thank you.', true, 900, 260);
    assert.strictEqual(V.tgtText, 'Thank you.', '译文重复只留一条');
    assert.strictEqual(V.tgtHist, '', '译文重复不能落两行');
});

test('已上屏的整句不再被重译版本追加第二遍', () => {
    // 真机截图：Is there a display error?  error? Is there an error? .
    assert.strictEqual(
        T.mergeText('Is there a display error? error?', 'Is there a display error?'),
        'Is there a display error? error?',
        '已出现过的整句不能追加');
    assert.strictEqual(
        T.mergeText('Is there an error?', 'Is there an error?'),
        'Is there an error?', '完全相同只留一份');
    // 新内容仍必须追加，不能因为去重把正常续写吞掉
    assert.strictEqual(T.mergeText('Is there an error?', ' Yes, a big one.'),
        'Is there an error? Yes, a big one.');
});


test('真机截图序列：连说一句只出一条，重复 final 不落第二行', () => {
    // 截图事实：一句“谢谢。”被上游发两次 final，屏幕上出现两行。
    V.srcText = ''; V.srcHist = ''; V.srcLast = null; V.srcPendingNew = false;
    V.srcSegStart = -1; V.srcSegBase = 0; V.srcFinalEnd = undefined;
    V.srcFinalAt = 0; V.srcRepeatArmed = false; V.srcEndTime = -1;
    T.beginLine('source', 0);
    T.appendText('source', '豆包你好。', true, 320, 0);
    T.beginLine('source', 600);
    T.appendText('source', '谢谢。', true, 900, 600);
    T.appendText('source', '谢谢。', true, 960, 600);      // 同一句的第二次 final
    T.beginLine('source', 1200);
    T.appendText('source', '你好。', true, 1500, 1200);
    T.appendText('source', '你好。', true, 1560, 1200);     // 同一句的第二次 final
    T.beginLine('source', 1800);
    T.appendText('source', '大家好。', true, 2100, 1800);
    T.appendText('source', '大家好。', true, 2160, 1800);   // 同一句的第二次 final
    // 每句独占一行，同一句的两版 final 只出现一次。
    assert.strictEqual(V.srcText, '大家好。', '当前行是最后一句，实际=' + V.srcText);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '豆包你好。\n谢谢。\n你好。\n大家好。\n',
        '收行后应为 4 行、每句一行，实际=' + V.srcHist.replace(/\n/g, '|'));
});


test('半句分片不会被当成整句重译吞掉', () => {
    // 截图同款：一句被切成“现在开始测试。”+“完毕。”两片，前半句必须保留。
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcSegBase = 0; V.srcPendingNew = false;
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    T.beginLine('source', 0);
    T.appendText('source', '现在开始测试。', true, 400, 0);
    T.appendText('source', '完毕。', true, 600, 0);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '现在开始测试。完毕。\n');
});

test('中文一句话被上游重复尾句切开时只留一条', () => {
    // 真机截图：说一句“麦克风。小米之家。”，上游把后半句又作为新段发了一次，
    // 屏幕上变成“麦克风。小米之家。”+“小米之家。”两行，译文同样重复。
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcSegBase = 0; V.srcPendingNew = false;
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    V.srcRepeatArmed = false;
    T.beginLine('source', 0);
    T.appendText('source', '麦克风。', true, 300, 0);
    T.appendText('source', '小米之家。', true, 600, 500);
    assert.strictEqual(V.srcText, '麦克风。小米之家。', '前半句不能被整句替换吞掉');
    T.beginLine('source', 900);
    T.appendText('source', '小米之家。', true, 1200, 900);
    assert.strictEqual(V.srcText, '麦克风。小米之家。',
        '重复尾句不能另起一行，实际当前行=' + V.srcText);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '麦克风。小米之家。\n',
        '同一句的重复尾句不能另起一行，实际=' + V.srcHist.replace(/\n/g, '|'));

    // 已收行后才迟到的重复尾句也必须并回上一行，不能再起一行。
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcPendingNew = false;
    V.srcLast = null; V.srcFinalAt = 0; V.srcRepeatArmed = false;
    T.beginLine('source', 0);
    T.appendText('source', '麦克风。小米之家。', true, 600, 0);
    T.flushCurrent('source');
    T.beginLine('source', 900);
    T.appendText('source', '小米之家。', true, 1200, 900);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '麦克风。小米之家。\n',
        '已收行后的迟到重复尾句不能另起一行，实际=' + V.srcHist.replace(/\n/g, '|'));
});

test('英文一句话被重复尾句切开时同样只留一条', () => {
    V.tgtText = V.tgtHist = '';
    V.tgtSegStart = NaN; V.tgtSegBase = 0; V.tgtPendingNew = false;
    V.tgtEndTime = -1; V.tgtFinalAt = 0; V.tgtLast = null;
    V.tgtRepeatArmed = false;
    T.beginLine('translation', 0);
    T.appendText('translation', 'Microphone.', true, 300, 0);
    T.appendText('translation', 'Xiaomi Home.', true, 600, 500);
    assert.strictEqual(V.tgtText, 'Microphone. Xiaomi Home.');
    T.beginLine('translation', 900);
    T.appendText('translation', 'Xiaomi Home.', true, 1200, 900);
    assert.strictEqual(V.tgtText, 'Microphone. Xiaomi Home.',
        '译文重复尾句不能另起一行，实际当前行=' + V.tgtText);
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist, 'Microphone. Xiaomi Home.\n',
        '译文重复尾句不能另起一行，实际=' + V.tgtHist.replace(/\n/g, '|'));
});

test('真机截图：同传重复尾句和断词修订都不再另起一行', () => {
    // 2026-12-06 真机：原文“豆包你好，同传译大模型语言”后又出现“大模型语言”，
    // 译文“Hello, Doubao. Sim ult aneous interpretation”后又出现
    // “Simultaneous interpretation”。前者没有句末标点，后者只是空格/断词不同。
    V.srcText = V.srcHist = V.tgtText = V.tgtHist = '';
    V.srcSegStart = V.tgtSegStart = NaN;
    V.srcSegBase = V.tgtSegBase = 0;
    V.srcPendingNew = V.tgtPendingNew = false;
    V.srcEndTime = V.tgtEndTime = -1;
    V.srcFinalAt = V.tgtFinalAt = 0;
    V.srcLast = V.tgtLast = null;
    V.srcFinalEnd = V.tgtFinalEnd = -1;
    V.srcRepeatArmed = V.tgtRepeatArmed = false;

    T.beginLine('source', 0);
    T.appendText('source', '豆包你好，同传译', true, 1200, 0);
    T.beginLine('source', 1400);
    T.appendText('source', '大模型语言', true, 3000, 1400);
    // 2026-12-07 产品口径变更：上游给了新的 Start（1400），就是新的一句，
    // 必须另起一行 —— 「用户说一句、屏幕显一行」。旧版把这种无标点续段并回
    // 上一行，真机上就出现「说了好几句、屏幕只有一行」。
    T.beginLine('source', 3400);
    T.appendText('source', '大模型语言', true, 4200, 3400);
    assert.strictEqual(V.srcText, '大模型语言',
        '同一句被重复分片时只保留一条，不能再叠一遍，实际=' + V.srcText);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '豆包你好，同传译\n大模型语言\n',
        '每个 Start 一段、重复片段不重复落行，实际=' + V.srcHist.replace(/\n/g, '|'));
    assert.strictEqual(T.visibleSubtitle('source'), '豆包你好，同传译\n大模型语言\n',
        '渲染快照应为两行且无重复');

    T.beginLine('translation', 0);
    T.appendText('translation', 'Hello, Doubao. Sim ult aneous interpretation', true, 1200, 0);
    T.beginLine('translation', 1400);
    T.appendText('translation', 'Simultaneous interpretation', true, 3000, 1400);
    assert.strictEqual(V.tgtText, 'Hello, Doubao. Simultaneous interpretation',
        '英文断词修订应替换尾部，不能保留“Sim ult aneous”，实际=' + V.tgtText);
    assert.strictEqual(T.visibleSubtitle('translation'),
        'Hello, Doubao. Simultaneous interpretation',
        '渲染快照不能把英文重复尾句带进 DOM');
    T.beginLine('translation', 3400);
    T.appendText('translation', 'large language model', true, 4200, 3400);
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist,
        'Hello, Doubao. Simultaneous interpretation\nlarge language model\n',
        '英文断词重复不能落成第二行，实际=' + V.tgtHist.replace(/\n/g, '|'));
    assert.strictEqual(T.visibleSubtitle('translation'),
        'Hello, Doubao. Simultaneous interpretation\nlarge language model\n',
        '最终渲染快照只能有两条');
});

test('真机截图：三字中文尾句“自动化。”重复不再另起一行', () => {
    // 2026-12-06 16:29 真机：原文“测试。智能系统。自动化。”后面又单独
    // 出现一行“自动化。”。这是 3 个汉字，旧的“中文至少 4 字”门槛正好漏掉。
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcSegBase = 0; V.srcPendingNew = false;
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    V.srcRepeatArmed = false; V.srcFinalEnd = -1;
    T.beginLine('source', 0);
    T.appendText('source', '测试。智能系统。自动化。', true, 3000, 0);
    T.beginLine('source', 3400);
    T.appendText('source', '自动化。', true, 4500, 3400);
    assert.strictEqual(V.srcText, '测试。智能系统。自动化。',
        '三字尾句不能把当前行换成重复片段，实际=' + V.srcText);
    assert.strictEqual(T.visibleSubtitle('source'), '测试。智能系统。自动化。',
        '三字尾句不能进入 DOM，实际=' + T.visibleSubtitle('source'));
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '测试。智能系统。自动化。\n',
        '三字尾句不能落成第二行，实际=' + V.srcHist.replace(/\n/g, '|'));
});

test('渲染快照会压掉历史里的重复尾句和断词尾句', () => {
    V.srcHist = '麦克风。小米之家。\n小米之家。\n';
    V.srcText = '';
    assert.strictEqual(T.visibleSubtitle('source'), '麦克风。小米之家。\n',
        '历史里连续重复的尾句不能进 DOM');

    V.tgtHist = 'Hello, Doubao. Sim ult aneous interpretation\nSimultaneous interpretation\n';
    V.tgtText = '';
    assert.strictEqual(T.visibleSubtitle('translation'),
        'Hello, Doubao. Simultaneous interpretation\n',
        '历史里的断词修订应替换尾部而不是保留两行');

    V.srcHist = '好的。\n好的。\n';
    V.srcText = '';
    assert.strictEqual(T.visibleSubtitle('source'), '好的。\n',
        '历史里完全相同的两行只能显示一行');

    V.srcHist = '豆包你好，同传译大模型语言\n';
    V.srcText = '大模型语言';
    V.srcSegStart = 3400;
    V.srcLast = { text: '豆包你好，同传译大模型语言', norm: '豆包你好同传译大模型语言', start: 0, end: 3000 };
    assert.strictEqual(T.visibleSubtitle('source'), '豆包你好，同传译大模型语言\n',
        '当前行是历史尾句时也不能再次进入 DOM');
    V.srcHist = V.srcText = V.tgtHist = V.tgtText = '';
    V.srcLast = null;
    V.srcSegStart = NaN;
});

test('真正的独立短句仍然另起一行', () => {
    // 不能为了去重把所有“上一行尾部”都吞掉：Hello, Doubao. 之后
    // 用户独立说 Dou bao.，中间是逗号/空格而不是句末，必须保留两行。
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcSegBase = 0; V.srcPendingNew = false;
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    T.beginLine('source', 0);
    T.appendText('source', 'Hello, Doubao.', true, 300, 0);
    T.beginLine('source', 900);
    T.appendText('source', 'Dou bao.', true, 1200, 900);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, 'Hello, Doubao.\nDou bao.\n',
        '逗号后的独立短句不能误判成重复尾句');
});

test('同一句里的重复分片不再写第二遍', () => {
    V.srcText = V.srcHist = '';
    V.srcSegStart = NaN; V.srcSegBase = 0; V.srcPendingNew = false;
    V.srcEndTime = -1; V.srcFinalAt = 0; V.srcLast = null;
    T.beginLine('source', 1600);
    T.appendText('source', '大家好呀。', true, 1900, 1600);
    T.appendText('source', '好呀。', true, 2000, 1600);
    T.appendText('source', '好呀。', true, 2100, 1600);
    T.flushCurrent('source');
    // 取舍：同句内反复念同一个短句时只保留一次，绝不重复显示。
    assert.strictEqual(V.srcHist, '大家好呀。\n', '重复的“好呀”不再出现');
});


test('新译文不会被上一行尾部吞掉（真机 Hello / Dou bao 场景）', () => {
    V.tgtText = V.tgtHist = '';
    V.tgtLast = null;
    V.tgtSegStart = NaN;
    V.tgtPendingNew = false;
    V.tgtFinalEnd = undefined;
    V.tgtEndTime = -1;
    T.beginLine('translation', 0);
    T.appendText('translation', 'Hello, Doubao.', true, 320, 0);
    T.beginLine('translation', 600);
    T.appendText('translation', 'Dou bao.', true, 900, 600);
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist, 'Hello, Doubao.\nDou bao.\n',
        '第二句译文必须独立成行，不能因为碰巧是上一行结尾而被吞掉');
});

test('新句是上一行前缀时也不能被吞掉（Hello 场景）', () => {
    V.tgtText = V.tgtHist = '';
    V.tgtLast = null;
    V.tgtSegStart = NaN;
    V.tgtPendingNew = false;
    V.tgtFinalEnd = undefined;
    V.tgtEndTime = -1;
    T.beginLine('translation', 0);
    T.appendText('translation', 'Hello, Doubao.', true, 320, 0);
    T.beginLine('translation', 600);
    T.appendText('translation', 'Hello.', true, 900, 600);
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist, 'Hello, Doubao.\nHello.\n',
        '新句即使以上一行开头，也必须独立成行');
});

test('画中画取当前正在说的句子，而不是只取已收行历史', () => {
    V.srcHist = '上一句\n';
    V.srcText = '这一句';
    V.tgtHist = 'Previous.\n';
    V.tgtText = 'Current.';
    const lines = T.astPipLines();
    assert(lines.some(x => x.indexOf('这一句') >= 0), '原文必须包含当前句');
    assert(lines.some(x => x.indexOf('Current.') >= 0), '译文必须包含当前句');
    V.srcHist = V.tgtHist = V.srcText = V.tgtText = '';
});

test('译文行数不会超过原文，多出的碎片并回上一行', () => {
    V.srcHist = V.tgtHist = ''; V.srcText = V.tgtText = '';
    V.srcLast = V.tgtLast = null;
    T.beginLine('source', 0);
    T.appendText('source', '第一句。', true, 400, 0);
    T.flushCurrent('source');
    T.appendText('translation', 'First one.', true, 900, 0);
    T.flushCurrent('translation');

    T.beginLine('source', 1200);
    T.appendText('source', '第二句。', true, 1600, 1200);
    T.flushCurrent('source');
    T.appendText('translation', 'Second one.', true, 2000, 1200);
    T.flushCurrent('translation');
    // 上游把第二句译文又拆了一片，原文只有两行，这一片必须并回上一行。
    T.appendText('translation', "'s wrong?", true, 2200, 1200);
    T.flushCurrent('translation');

    var lines = V.tgtHist.split('\n').filter(function (x) { return x.trim(); });
    assert.strictEqual(lines.length, 2, '译文必须与原文同为两行');
    assert.ok(lines[1].indexOf('Second one.') === 0, '碎片并回上一行尾部');
});


test('被硬切开的半句（音频连续、无停顿）自动并回上一行', () => {
    // 只有「上一片结束 → 这一片开始」之间完全没有停顿（< 60ms）时才合并：
    // 那是服务端在连续语音流里硬切了一刀，不是用户说完了。
    V.srcHist = V.tgtHist = ''; V.srcText = V.tgtText = '';
    V.srcLast = V.tgtLast = null;
    V.srcFinalAt = 0; V.srcFinalEnd = -1;
    T.beginLine('source', 0);
    T.appendText('source', '这是一句还没说完的话', true, 1500, 0);
    T.beginLine('source', 1520);
    T.appendText('source', '后半截到了。', true, 1900, 1520);
    T.flushCurrent('source');
    var lines = V.srcHist.split('\n').filter(function (x) { return x.trim(); });
    assert.strictEqual(lines.length, 1, '连续音频的硬切碎片必须合成一行');
});

test('说一句显一行：有停顿的下一句必须另起一行', () => {
    // 2026-12-07 真机：连续说「豆包」「大模型」「大语言模型」「你好」，每个
    // 片段都是一个独立 Start、中间都有停顿，屏幕却把它们拼成一行
    // 「豆包大模型大语言模型你好」。现在只要有停顿就分行。
    V.srcHist = V.tgtHist = ''; V.srcText = V.tgtText = '';
    V.srcLast = V.tgtLast = null;
    V.srcSegStart = V.tgtSegStart = NaN;
    V.srcFinalAt = V.tgtFinalAt = 0;
    V.srcFinalEnd = V.tgtFinalEnd = -1;
    V.srcPendingNew = V.tgtPendingNew = false;
    V.srcRepeatArmed = V.tgtRepeatArmed = false;
    var segs = [['豆包', 0, 800], ['大模型', 1000, 1800], ['大语言模型', 2000, 2800], ['你好', 3000, 3600]];
    for (var i = 0; i < segs.length; i++) {
        T.beginLine('source', segs[i][1]);
        T.appendText('source', segs[i][0], true, segs[i][2], segs[i][1]);
    }
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '豆包\n大模型\n大语言模型\n你好\n',
        '四句必须四行，实际=' + V.srcHist.replace(/\n/g, '|'));
});

test('译文同样一句一行，不把多句拼成一行', () => {
    V.srcHist = V.tgtHist = ''; V.srcText = V.tgtText = '';
    V.srcLast = V.tgtLast = null;
    V.srcSegStart = V.tgtSegStart = NaN;
    V.srcFinalAt = V.tgtFinalAt = 0;
    V.srcFinalEnd = V.tgtFinalEnd = -1;
    V.srcPendingNew = V.tgtPendingNew = false;
    V.srcRepeatArmed = V.tgtRepeatArmed = false;
    var segs = [['Doubao large model', 0, 800], ['large language model', 1000, 1800],
        ['Hello', 2000, 2600]];
    for (var i = 0; i < segs.length; i++) {
        T.beginLine('translation', segs[i][1]);
        T.appendText('translation', segs[i][0], true, segs[i][2], segs[i][1]);
    }
    T.flushCurrent('translation');
    assert.strictEqual(V.tgtHist, 'Doubao large model\nlarge language model\nHello\n',
        '译文三句必须三行，实际=' + V.tgtHist.replace(/\n/g, '|'));
});

test('近处重复的整行被压掉，隔了几行真的重复照常显示', () => {
    V.srcHist = '好的。\n打开设置。\n好的。\n';
    V.srcText = '';
    assert.strictEqual(T.visibleSubtitle('source'), '好的。\n打开设置。\n',
        '隔一行重发的同一句不能再上屏');

    V.srcHist = '好的。\n打开设置。\n再点确认。\n继续。\n保存。\n退出。\n好的。\n';
    var shown = T.visibleSubtitle('source').split('\n').filter(function (x) { return x.trim(); });
    assert.strictEqual(shown.length, 7, '隔了五行的同一句是用户真的又说了一遍，必须显示，实际=' + shown.length);
});

test('上游不给 start_time（全程 0）时依然一句一行', () => {
    // 时间戳不可用时，旧逻辑把每个 startTime 都当成“同一句”，于是永远不换行；
    // 现在以“上一行是否已收句”为准，缺时间戳也必须分行。
    V.srcHist = V.tgtHist = ''; V.srcText = V.tgtText = '';
    V.srcLast = V.tgtLast = null;
    V.srcSegStart = V.tgtSegStart = NaN;
    V.srcFinalAt = V.tgtFinalAt = 0;
    V.srcFinalEnd = V.tgtFinalEnd = -1;
    V.srcPendingNew = V.tgtPendingNew = false;
    T.beginLine('source', 0);
    T.appendText('source', '第一句话', true, 0, 0);
    T.beginLine('source', 0);
    T.appendText('source', '第二句话', true, 0, 0);
    T.beginLine('source', 0);
    T.appendText('source', '第三句话', true, 0, 0);
    T.flushCurrent('source');
    assert.strictEqual(V.srcHist, '第一句话\n第二句话\n第三句话\n',
        '缺时间戳也要分行，实际=' + V.srcHist.replace(/\n/g, '|'));
});

test('字幕卡片会把最新译文滚进可视区，而不是只滚文本节点', () => {
    // 手机端卡片自身也有滚动：只设置 .dsc-ast-text.scrollTop 时，
    // 最新的译文行仍在卡片可视区之外，用户看到的是表单/上半屏。
    const card = {
        scrollTop: 0,
        getBoundingClientRect() { return { top: 0, bottom: 800 }; }
    };
    const box = {
        getBoundingClientRect() { return { top: 600, bottom: 900 }; }
    };
    const text = { scrollTop: 0, scrollHeight: 500, parentNode: box };
    const oldGet = document.getElementById;
    document.getElementById = function (id) {
        if (id === 'dscAstOverlay') {
            return { querySelector() { return card; } };
        }
        return oldGet(id);
    };
    V.active = true;
    T.pinSubtitle(text);
    V.active = false;
    document.getElementById = oldGet;
    assert.strictEqual(text.scrollTop, 500, '字幕框内部滚到最后一行');
    assert.strictEqual(card.scrollTop, 108, '卡片跟随下移，露出译文框底部');
});

test('字幕滚动位移计算覆盖下方溢出、上方溢出和已可见三种情况', () => {
    assert.strictEqual(
        T.subtitleScrollDelta({ top: 600, bottom: 900 }, { top: 0, bottom: 800 }, 8),
        108
    );
    assert.strictEqual(
        T.subtitleScrollDelta({ top: -50, bottom: 200 }, { top: 0, bottom: 800 }, 8),
        -58
    );
    assert.strictEqual(
        T.subtitleScrollDelta({ top: 100, bottom: 700 }, { top: 0, bottom: 800 }, 8),
        0
    );
});

console.log(`AST_FRONTEND_TESTS_PASS=${passed}`);
