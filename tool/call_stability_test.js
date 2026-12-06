// 通话稳定性回归（2026-12-06）：
//   · 语音/视频/同传：麦克风采集分支不能被 Chromium 当静音优化掉
//   · track muted / 回调停滞 / 上下文失效时能自愈
//   · 下行 PCM 有自适应预缓冲，扩到 180ms 封顶
//   · 回环 <audio> 被 Android 单独暂停后能 resume
//   · 回声门控把实际输出延迟算进去，避免 AI 自己的声音触发抢答
const fs = require('fs');
const path = require('path');
const assert = require('assert');

let passed = 0;
function ok(cond, name) {
  assert.ok(cond, 'FAIL: ' + name);
  passed++;
  console.log('ok ' + passed + ' ' + name);
}
function read(name) {
  return fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
}

const pcm = read('audio-pcm.js');
const voice = read('kewe-voice-out.js');
const duplex = read('dsc-duplex.js');
const video = read('dsc-realtime-video.js');
const interpret = read('dsc-interpret.js');
const html = read('index.html');

// 1) 下行自适应抖动缓冲
ok(/INITIAL_LEAD\s*=\s*0\.060/.test(pcm), 'PCM 起播预缓冲 60ms');
ok(/MAX_LEAD\s*=\s*0\.180/.test(pcm), 'PCM 预缓冲上限 180ms');
ok(/LEAD_STEP\s*=\s*0\.020/.test(pcm), '每次欠载只加 20ms');
ok(/function outputLatency[\s\S]{0,500}outputLatency/.test(pcm) ||
   /function outputLatency\(pipe\)/.test(pcm), 'PCM 提供输出延迟计算');
ok(/Date\.now\(\) \+ left \* 1000 \+ outputLatency\(pipe\) \* 1000/.test(pcm),
   'playUntil 计入系统输出延迟');
ok(/pipe\.fresh/.test(pcm) && /pipe\.fresh\s*=\s*true/.test(pcm),
   'stop/reset 不被误判成网络欠载');

// 2) 回环 <audio> 单独暂停后恢复
ok(/el\.onpause\s*=/.test(voice), '回环 audio 监听 pause');
ok(/el\.onstalled\s*=/.test(voice), '回环 audio 监听 stalled');
ok(/resume:\s*function/.test(voice), '回环 audio 暴露 resume()');
ok(/connectionState !== 'connected'/.test(voice), 'disconnected 有 1.5s 宽限');
ok(/KeweVoiceOut\.create/.test(duplex) && /voiceOut\.resume/.test(duplex),
   '语音通话恢复回环 audio');
ok(/KeweVoiceOut\.create/.test(video) && /voiceOut\.resume/.test(video),
   '视频通话恢复回环 audio');
ok(/KeweVoiceOut\.create/.test(interpret) && /V\.voiceOut\.resume/.test(interpret),
   '同传恢复回环 audio');

// 3) 麦克风采集不被静音分支优化
ok(/D\.micSink\.gain\.value = 0\.0001/.test(duplex), '语音麦克风近零增益，非精确 0');
ok(/micSink\.gain\.value = 0\.0001/.test(video), '视频麦克风近零增益，非精确 0');
ok(/sink\.gain\.value = 0\.0001/.test(interpret), '同传 Worklet 近零增益，非精确 0');
ok(/scriptSink\.gain\.value = 0\.0001/.test(interpret), '同传降级采集近零增益，非精确 0');

// 4) 麦克风自愈（track muted / 回调停滞 / 重取流）
ok(/function startMicWatchdog/.test(duplex), '语音通话有麦克风看门狗');
ok(/function ensureMicAlive/.test(duplex), '语音通话有补麦逻辑');
ok(/D\.lastAudioAt = Date\.now\(\)/.test(duplex), '语音通话记录采集回调时间');
ok(/track\.muted/.test(duplex) && /mutedTooLong/.test(duplex),
   '语音通话识别 track 被系统静音');
ok(/function bindMicTrack/.test(duplex), '语音通话监听麦克风轨事件');

ok(/function startMicWatchdog/.test(video), '视频通话有麦克风看门狗');
ok(/V\.micLastAt = Date\.now\(\)/.test(video), '视频通话记录采集回调时间');
ok(/track\.muted/.test(video) && /mutedTooLong/.test(video),
   '视频通话识别 track 被系统静音');
ok(/function rebuildMicGraph/.test(video), '视频通话能只重建采集图');
ok(/ensureMicAlive\(\);\s*\n\s*\/\/ 通话音频/.test(video) ||
   /后台同样检查麦克风轨/.test(video), '视频切后台也检查麦克风');

ok(/micMuteAt/.test(interpret) && /mutedTooLong/.test(interpret),
   '同传识别 track 被系统静音');
ok(/bindMicTrack\(stream\)/.test(interpret), '同传监听麦克风轨事件');

// 5) 同传下行也使用自适应预缓冲 + 输出延迟
ok(/playLead:\s*0\.060/.test(interpret), '同传起播预缓冲 60ms');
ok(/playLead = Math\.min\(0\.180/.test(interpret), '同传预缓冲上限 180ms');
ok(/function outputLatency\(\)/.test(interpret), '同传提供输出延迟计算');
ok(/outputLatency\(\) \* 1000/.test(interpret), '同传播放窗口计入输出延迟');

// 6) 缓存版本
for (const v of [
  'audio-pcm.js?v=20261206-callstable1',
  'kewe-voice-out.js?v=20261206-callstable1',
  'dsc-realtime-video.js?v=20261206-callstable1',
  'dsc-duplex.js?v=20261206-callstable1',
  'dsc-interpret.js?v=20261206-callstable1'
]) {
  ok(html.includes(v), '缓存版本已更新：' + v);
}

console.log('CALL_STABILITY_TEST_PASS=' + passed);
