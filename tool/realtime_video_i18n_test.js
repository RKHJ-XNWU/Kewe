#!/usr/bin/env node
/* 实时视频通话 UI 回归：六语文案齐全、顶部消息栏、错误 Toast 不铺满屏。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = fs.readFileSync(path.join(__dirname, '..', 'dsc-realtime-video.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'dsc-realtime-video.css'), 'utf8');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok', passed, name); }

function langBlocks() {
    const start = js.indexOf('    var L = {');
    const end = js.indexOf('    };', start);
    assert(start > 0 && end > start, 'L dictionary missing');
    const block = js.slice(start, end);
    const langs = ['zh', 'ja', 'en', 'ko', 'ru', 'fr'];
    const pos = {};
    for (const l of langs) {
        const m = new RegExp('^        ' + l + ': \\{', 'm').exec(block);
        assert(m, 'language block missing: ' + l);
        pos[l] = m.index;
    }
    const out = {};
    for (let i = 0; i < langs.length; i++) {
        const a = pos[langs[i]];
        const b = i + 1 < langs.length ? pos[langs[i + 1]] : block.length;
        const body = block.slice(a, b);
        out[langs[i]] = new Set(Array.from(body.matchAll(/(?:^|[,{]\s*)([A-Za-z][A-Za-z0-9_]*)\s*:/gm), m => m[1]));
    }
    return out;
}

test('six languages expose exactly the same key set', () => {
    const packs = langBlocks();
    const base = packs.zh;
    assert(base.size >= 80, 'unexpectedly small dictionary: ' + base.size);
    for (const l of Object.keys(packs)) {
        assert.deepStrictEqual([...packs[l]].sort(), [...base].sort(), 'key mismatch: ' + l);
    }
});

test('every tr() key is defined in all six languages', () => {
    const packs = langBlocks();
    const used = new Set(Array.from(js.matchAll(/\btr\(\s*'([A-Za-z][A-Za-z0-9_]*)'/g), m => m[1]));
    assert(used.size > 50, 'too few tr() calls found: ' + used.size);
    for (const l of Object.keys(packs)) {
        const missing = [...used].filter(k => !packs[l].has(k));
        assert.deepStrictEqual(missing, [], 'missing tr key in ' + l + ': ' + missing.join(','));
    }
});

test('config-missing hint exists in every language and is not Chinese in ja', () => {
    const a = js.indexOf('        ja: {');
    const b = js.indexOf('        en: {');
    const ja = js.slice(a, b);
    assert(/configMissing: '[^']*API Key/.test(ja), 'ja configMissing missing');
    assert(!/configMissing: '[^']*(配置不完整|请检查)/.test(ja), 'ja configMissing contains Chinese');
});

test('Japanese no longer falls back to Chinese for fatal call errors', () => {
    const a = js.indexOf('        ja: {');
    const b = js.indexOf('        en: {');
    assert(a > 0 && b > a);
    const ja = js.slice(a, b);
    assert(!/upstreamFail: '[^']*无法连接/.test(ja), 'ja upstreamFail still Chinese');
    assert(!/endedRemote: '通话已断开'/.test(ja), 'ja endedRemote still Chinese');
    assert(/upstreamFail: 'リアルタイム映像通話サービスに接続できません/.test(ja));
    assert(/endedRemote: '通話が切断されました'/.test(ja));
});

test('message strip is pinned higher under the top bar, not the bottom controls', () => {
    assert(/\.dsc-vc-subs\s*\{[^}]*top:\s*calc\(56px/.test(css), 'subs should sit higher under the top bar');
    assert(!/\.dsc-vc-subs\s*\{[^}]*bottom:\s*calc\(148px/.test(css), 'subs still pinned to bottom');
    assert(!/\.dsc-vc-sub \.txt\s*\{[^}]*-webkit-line-clamp/.test(css), 'captions must not clamp assistant replies');
    assert(/\.dsc-vc-subs\s*\{[^}]*box-sizing:\s*border-box/.test(css), 'subs max-height must include padding');
});

test('captions are transparent overlays instead of video-blocking cards', () => {
    const start = css.indexOf('.dsc-vc-subs {');
    const end = css.indexOf('.dsc-vc-call.sharing .dsc-vc-subs', start);
    const sub = css.slice(start, end);
    assert(/background:\s*transparent/.test(sub), 'caption container must have no background');
    assert(/backdrop-filter:\s*none/.test(sub), 'caption container must not blur the video');
    assert(/box-shadow:\s*none/.test(sub), 'caption container must not cast a shadow');
    const one = css.slice(css.indexOf('.dsc-vc-sub {'), css.indexOf('.dsc-vc-sub.me {'));
    assert(/background:\s*transparent/.test(one), 'caption bubble must have no background');
    assert(/backdrop-filter:\s*none/.test(one), 'caption bubble must not blur the video');
    assert(/text-shadow:/.test(one), 'caption text needs a shadow to stay readable');
    assert(/max-height:\s*calc\(100dvh - 190px\)/.test(sub), 'caption block must expand to the full available height');
    const scrim = css.slice(css.indexOf('.dsc-vc-scrim {'), css.indexOf('.dsc-vc-camoff {'));
    assert(/linear-gradient\(180deg, rgba\(0,0,0,\.18\)/.test(scrim),
        'top scrim must stay light so captions do not look like a black card');
});

test('video audio avoids clipping and mic bleed', () => {
    assert(/playBaseGain:\s*12\.0/.test(js), 'video gain must be loud enough on phone speaker');
    assert(js.includes('KeweVoiceOut.create'), 'video call must use the voice-call audio stream');
    assert(!/requestLocalPlayback\(true\)/.test(js), 'video call must never hand playback to Termux');
    assert(js.includes('var micSink = V.ac.createGain()'), 'mic processor needs a silent sink');
    assert(/micSink\.gain\.value = 0\.0001/.test(js), 'mic sink must be near-zero, not exact zero');
    assert(!/V\.proc\.connect\(V\.ac\.destination\)/.test(js), 'mic must never monitor to speakers');
    // ★ 2026-12-03 唱歌杂音修复：4:1 压缩器会把持续音乐压出嗡动杂音，
    //   改为只削峰值的限峰器（-2.5dB / 20:1），动态保留、峰值不溢出。
    // ★ 2026-12-04：限峰与淡出搬到 audio-pcm.js 公共管线，两条通话共用。
    const pcmSrc = fs.readFileSync(path.join(__dirname, '..', 'audio-pcm.js'), 'utf8');
    assert(/threshold: -1\.2/.test(pcmSrc), 'limiter threshold must only catch peaks');
    assert(/ratio: 12/.test(pcmSrc), 'limiter ratio must be high enough to stop clipping');
    assert(js.includes('KewePcm.push'), 'video playback must go through the shared PCM pipeline');
    assert(!/start = now \+ V\.playHead/.test(js), 'video must not jump the playhead on underrun');
    assert(/linearRampToValueAtTime\(0\.0001/.test(pcmSrc), 'stopping playback must fade out to avoid pops');
    assert(!/autoGainControl: true/.test(js), 'capture AGC must not pump background noise');
    const agcOff = js.match(/autoGainControl: false/g) || [];
    assert.strictEqual(agcOff.length, 2, 'initial mic and mic recovery must both disable AGC');
});

test('call never answers before the user finishes speaking', () => {
    assert(/function noteMicLevel/.test(js), 'local voice detector must exist');
    assert(/function resolveHold/.test(js), 'premature response must be held then judged');
    assert(/type: 'response\.cancel'/.test(js), 'premature response must be cancelled upstream');
    assert(/HOLD_MS = 320/.test(js), 'hold window must be long enough to confirm speech');
    assert(/HOLD_VOICE_MS = 130/.test(js), 'judgement needs sustained voice, not a cough');
});

test('video call sends the persona prompt like the voice call', () => {
    assert(/function loadVideoInstructions/.test(js), 'video call must load the persona prompt');
    assert(/dscDbVideoInstr/.test(js), 'an optional video-only persona box wins');
    assert(/dscDbDuplexInstr/.test(js), 'voice-call persona box is shared with video');
    assert(/duplexInstructions/.test(js), 'saved duplexInstructions is the fallback');
    assert(/instructions: V\.instructions \|\| ''/.test(js),
        'session.create must carry instructions explicitly');
    assert(/V\.instructions = await loadVideoInstructions\(\)/.test(js),
        'persona is snapshotted when the call starts');
});

test('doubao replies render fully without an expand button', () => {
    assert(!/dsc-vc-more/.test(js), 'no expand/collapse button should be created');
    assert(!/can-expand/.test(js), 'no collapsed row state should remain');
    assert(!/dsc-vc-more/.test(css), 'no expand button CSS should remain');
});

test('long errors cannot cover the video', () => {
    assert(/\.dsc-vc-toast\s*\{[^}]*max-height:\s*min\(24vh, 200px\)/.test(css), 'toast needs a height cap');
    assert(/\.dsc-vc-toast\s*\{[^}]*overflow-y:\s*auto/.test(css), 'toast should scroll instead of growing');
    assert(/full\.length > 360/.test(js), 'front-end should compact huge stderr');
    assert(/\.dsc-vc-toast\.show\s*\{[^}]*pointer-events:\s*auto/.test(css), 'only visible toast should accept taps');
});

test('video audio follows the voice-call stream and survives background', () => {
    assert(js.includes('createMediaStreamDestination'), 'video output must build a media stream for the call path');
    assert(js.includes('KeweVoiceOut.create'), 'video output must use the voice-call stream');
    assert(/sink:\s*sink \|\| undefined/.test(js), 'video output must select the voice sink with a speaker fallback');
    assert(js.includes('startBgPulse'), 'video call needs a background audio pulse');
    assert(js.includes("navigator.mediaSession.playbackState = 'playing'"), 'media session must stay playing');
    assert(/function requestLocalPlayback\(on, force\)/.test(js), 'playback handoff must support a forced remote reset');
    assert(/requestLocalPlayback\(false, true\)/.test(js), 'session start must force the backend back to remote playback');
});

test('PiP captions include the user and the live streaming assistant text', () => {
    const start = js.indexOf('function videoPipLines');
    const end = js.indexOf('function refreshVideoPipSoon', start);
    const fn = js.slice(start, end);
    assert(start > 0 && end > start, 'videoPipLines missing');
    assert(/V\.liveUserTurn/.test(fn), 'PiP must read the live user turn');
    assert(/lastUserTurn\(\)/.test(fn), 'PiP must fall back to the latest user turn');
    assert(/V\.liveAiTurn/.test(fn), 'PiP must read the live assistant delta, not only the finalized text');
    assert(/tr\('you'\)/.test(fn) && /tr\('doubao'\)/.test(fn), 'PiP must label both speakers');
    assert(/refreshVideoPipSoon/.test(js), 'streaming captions must refresh PiP immediately');
    assert(/KewePip\.refresh\('video'\)/.test(js), 'refresh must target the video PiP');
});

test('PiP lines actually render both live turns without waiting for finalize', () => {
    const start = js.indexOf('function videoPipLines');
    const end = js.indexOf('function refreshVideoPipSoon', start);
    const code = js.slice(start, end) + '\nresult = videoPipLines();';
    const sandbox = {
        V: {
            liveUserTurn: { role: 'user', text: '我刚说的这句' },
            liveAiTurn: { role: 'assistant', text: '豆包正在流式回复' },
            turns: [],
            curUserText: '',
            lastUserFinal: '',
            lastAssistantText: '',
            curText: '',
            audioText: ''
        },
        lastUserTurn: () => null,
        tr: (k) => (k === 'you' ? '你' : '豆包')
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    assert.strictEqual(JSON.stringify(sandbox.result),
        JSON.stringify(['你：我刚说的这句', '豆包：豆包正在流式回复']));
});

test('video playback failure is counted, re-anchored, and never silently muted', () => {
    const start = js.indexOf('function playPcm');
    const end = js.indexOf('function stopPlayback', start);
    const fn = js.slice(start, end);
    assert(start > 0 && end > start, 'video playPcm missing');
    assert(/try \{[\s\S]*KewePcm\.push/.test(fn), 'push must be guarded against exceptions');
    assert(/V\.audioFail(?:\+\+| \+= 1)/.test(fn), 'failed chunks must be counted');
    assert(/V\.audioFail >= 25/.test(fn), 'repeated failures must trigger recovery');
    assert(/KewePcm\.reset/.test(fn), 'recovery must re-anchor the PCM timeline');
    assert(/function ensurePlaybackContext/.test(js), 'closed playback contexts must be rebuilt');
    assert(/initialLead:\s*0\.120/.test(js), 'video jitter buffer starts at 120ms');
    assert(/minLead:\s*0\.080/.test(js) && /maxLead:\s*0\.300/.test(js),
        'video jitter buffer stays within 80~300ms');
});

test('PiP opening must not clear the live audio queue', () => {
    assert(/function startVideoPipPulse/.test(js), 'PiP needs its own audio pulse');
    assert(/function stopVideoPipPulse/.test(js), 'PiP pulse must stop with the call');
    assert(/pipOn\s*=\s*V\.pipOpening/.test(js), 'PiP opening must be treated as active media');
    assert(/if \(!pipOn\)[\s\S]{0,180}KewePcm\.reset/.test(js),
        'only a real background exit may discard queued audio');
});

console.log('REALTIME_VIDEO_UI_TESTS_PASS=' + passed);
