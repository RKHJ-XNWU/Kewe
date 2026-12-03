// 语音通话（Seeduplex）音频链路静态回归：
// 1) 麦克风 ScriptProcessor 必须接零增益负载，不能把干声漏进扬声器；
// 2) 播放链路不能满刻度直连，必须有温和限峰与 45ms 调度提前量；
// 3) 后台/保活振荡器必须是极低电平，避免低频嗡声。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'dsc-duplex.js'), 'utf8');
assert(src.includes('D.micSink'), 'duplex mic sink must exist');
assert(/D\.micSink\.gain\.value = 0/.test(src), 'duplex mic sink must be zero gain');
assert(!/D\.proc\.connect\(D\.ctx\.destination\)/.test(src), 'duplex mic must never monitor to speakers');
assert(src.includes('ensurePlayGraph'), 'duplex playback graph must exist');
assert(/threshold\.value = -8/.test(src), 'duplex limiter threshold must be gentle');
assert(/ratio\.value = 3/.test(src), 'duplex limiter ratio must be gentle');
assert(src.includes('ctx.currentTime + 0.045'), 'duplex playback must schedule 45ms ahead');
assert(!src.includes('0.00002'), 'duplex background anchor must not hum');
assert(!src.includes('0.000001'), 'duplex keepalive must not hum');

console.log('DUPLEX_AUDIO_TEST_PASS=1');
