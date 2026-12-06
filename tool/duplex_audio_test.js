// 语音通话（Seeduplex）音频链路静态回归：
// 1) 麦克风 ScriptProcessor 必须接零增益负载，不能把干声漏进扬声器；
// 2) 播放链路不能满刻度直连，必须有温和限峰与 45ms 调度提前量；
// 3) 后台/保活振荡器必须是极低电平，避免低频嗡声。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'dsc-duplex.js'), 'utf8');
assert(src.includes('D.micSink'), 'duplex mic sink must exist');
assert(/D\.micSink\.gain\.value = 0\.0001/.test(src), 'duplex mic sink must be near-zero, not exact zero');
assert(!/D\.proc\.connect\(D\.ctx\.destination\)/.test(src), 'duplex mic must never monitor to speakers');
assert(src.includes('ensurePlayGraph'), 'duplex playback graph must exist');
// ★ 2026-12-03：-8dB / 3:1 压缩器在唱歌时会把音乐反复压起压落（杂音），
//   改为只削峰值的限峰器；播放改用自适应抖动缓冲，不再固定 45ms 硬塞。
// ★ 2026-12-04：播放链路已收敛到 audio-pcm.js 单一实现，限峰参数搬到公共模块，
//   两条通话链路共用一份，避免各自调数字。
const pcmSrc = fs.readFileSync(path.join(__dirname, '..', 'audio-pcm.js'), 'utf8');
assert(/threshold: -1\.2/.test(pcmSrc), 'limiter threshold must only catch peaks');
assert(/ratio: 12/.test(pcmSrc), 'limiter ratio must be high enough to stop clipping');
assert(src.includes('KewePcm.push'), 'duplex playback must go through the shared PCM pipeline');
assert(!/t = now \+ D\.playHead/.test(src), 'duplex must not jump the playhead on underrun');
assert(!/createBuffer\(1, n, OUT_RATE\)/.test(src), 'duplex must not hardcode 24k/int16 decoding');
assert(/echoCancellation: true[\s\S]{0,180}noiseSuppression: true[\s\S]{0,220}autoGainControl: false/.test(src),
    'keep hardware AEC/ANS but disable gain pumping');
assert(!/autoGainControl: true/.test(src), 'capture AGC must stay disabled');
assert(/function noteMicLevel/.test(src), 'duplex call must detect local speech before answering');
assert(/function resolveHold/.test(src), 'duplex call must hold premature responses');
assert(/type: 'response\.cancel'/.test(src), 'duplex premature response must be cancelled');
assert(!src.includes('0.00002'), 'duplex background anchor must not hum');
assert(!src.includes('0.000001'), 'duplex keepalive must not hum');

// 文本流必须兼容增量、累计全文和重叠修订；重复片段不能进入气泡或兜底 TTS。
const mergeStart = src.indexOf('    function transcriptKey(s)');
const mergeEnd = src.indexOf('    // ------------------------------------------------------------\n    // 下行事件', mergeStart);
assert(mergeStart >= 0 && mergeEnd > mergeStart, 'duplex transcript merge must exist');
const mergeContext = vm.createContext({});
vm.runInContext(src.slice(mergeStart, mergeEnd), mergeContext);
const merge = mergeContext.mergeTranscript;
assert.strictEqual(merge('Goodbye. ', 'See you next time.'), 'Goodbye. See you next time.');
assert.strictEqual(merge('Goodbye. ', 'Goodbye. See you next time.'), 'Goodbye. See you next time.');
assert.strictEqual(merge('Goodbye. See ', 'See you next time.'), 'Goodbye. See you next time.');
assert.strictEqual(merge('Goodbye. See you next time.', 'See you next time.'), 'Goodbye. See you next time.');
assert.strictEqual(merge('Goodbye. See you next time.', ''), 'Goodbye. See you next time.');
assert(src.includes('D.curText = mergeTranscript(D.curText, dl)'), 'output deltas must use dedup merge');
assert(src.includes('D.pendingSay = mergeTranscript(D.pendingSay, tx)'), 'fallback TTS must use dedup merge');

// ★ 2026-12-05 长通话「只出字幕不出声」：
//   1) 播放失败必须保持 gotAudio=false，让既有 Edge 兜底出声；
//   2) 播放失败必须显示出来，不能静默吞掉；
//   3) 公共管线必须给补静音设上限（audio-pcm.js 的 MAX_PAD_SEC）。
assert(/if \(playPcm\(audioB64, m\.rate, m\.bits\)\) D\.gotAudio = true;/.test(src),
    'gotAudio must only be set after the frame is actually queued');
// 2026-12-05 方案 A：后台本地播放（D.localAudio && D.localAudioStarted）另行视为「已出声」，
// 其余情况仍以「本轮是否真的排进过音频」为准，零帧必须放行 Edge 兜底。
assert(/var nativePlaying = !!D\.gotAudio && D\.audioOk > 0;/.test(src) ||
    src.includes('D.audioOk === 0'),
    'a round with zero queued frames must still allow fallback TTS');
assert(src.includes("T('音声の再生に失敗しました')"), 'playback failure must be surfaced, never silent');
assert(/if \(D\.audioFail >= 25/.test(src), 'repeated playback failure must re-anchor the pipeline');
assert(/MAX_PAD_SEC/.test(pcmSrc) && /padLen > maxPad/.test(pcmSrc),
    'shared pipeline must cap silence padding regardless of call duration');
assert(!/D\.nextTime = 0;[\s\S]{0,40}KewePcm/.test(src), 'duplex must not reset the shared timeline by hand');

console.log('DUPLEX_AUDIO_TEST_PASS=' + 25);
