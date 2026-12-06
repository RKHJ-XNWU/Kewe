/* TTS 临时文件 / 音频格式回归（静态接线检查）
 * 覆盖：
 *   · 翻译朗读不再落盘（/tts/raw + Blob URL revoke）
 *   · 后端朗读临时文件有清单、启动/运行期巡检、真实删除
 *   · 音频生成输出 WAV，且扩展名以文件头为准
 *   · .backup_tmp 运行期兜底清理
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let n = 0;
const bad = [];
function ok(cond, name) { n++; if (!cond) bad.push(name); }
function has(src, needle, name) { ok(src.includes(needle), name + ' ← ' + needle); }

const backend = read('lib/src/backend_tts.dart');
has(backend, 'static final Set<String> _files', '后端朗读持有临时文件清单');
has(backend, 'static void startJanitor()', '后端朗读运行期巡检');
has(backend, 'final durationMs = (bytes.length / 6)', '按 Edge 48kbps 估算音频时长');
has(backend, '_pollMediaPlayerInfo', '用 termux-media-player info 判断真实播完');
has(backend, 'durationMs + 120000', 'info 不可用时用长兜底，绝不中途 stop');
has(backend, 'static Map<String, dynamic> status()', '后端提供真实播放状态');
ok(backend.indexOf('clean.length >= 40') < 0, '后端朗读不再截断 40 段');
has(backend, "Process.run('rm'", 'unlink 失败时用 rm 兜底');
has(backend, 'cleanupStale(all: true)', '启动/巡检可跨账号清理');
has(backend, "await _removeFile(file.path);\n      return BackendTtsResult(false, 'tmp_write_failed'", '写入失败也清掉半截文件');

const main = read('bin/main.dart');
has(main, 'BackendTts.startJanitor()', '启动朗读巡检');
has(main, 'startBackupTmpJanitor()', '启动备份临时目录巡检');
has(main, "'/api/doubao/tts/raw'", '注册翻译朗读直传接口');
has(main, "'/api/doubao/tts/status'", '注册后端朗读状态接口');

const dsc = read('dsc-doubao.js');
has(dsc, 'async function apiAudio', '翻译朗读使用音频直传');
has(dsc, "apiAudio('/tts/raw'", '翻译/通话朗读不再调用落盘 /tts');
has(dsc, 'typeof src.size ===', '通话朗读可直接播放内存 Blob');
has(dsc, 'function playCallAudio(src)', '通话播放支持 Blob/URL 两种来源');
has(dsc, 'URL.revokeObjectURL', 'Blob URL 播放结束/停止时释放');
has(dsc, "outputFormat: 'wav'", 'Seed Audio 请求 WAV');
has(dsc, 'stopTransAudio();\n            closeModal', '退出翻译页停止朗读');
has(dsc, "if (id === 'dscDbTranslateOverlay') stopTransAudio();", '遮罩/X 关闭翻译页也停止朗读');
has(dsc, 'var token = ++TRANS_AUDIO.token', '翻译朗读用代际号作废迟到请求');
has(dsc, 'if (bump !== false)', '关闭页面时推进代际号');
has(dsc, "T('msg_speak_playing')", '翻译朗读显示“播放中”');
has(dsc, 'function transPlaying', '翻译朗读有独立播放中状态');
ok(!dsc.includes("'/tts/speak'") && !dsc.includes('handTransToBackend'),
    '翻译朗读不再交给 Termux 后端');
const chat = read('deepseek-chat.js');
has(chat, 'var BACKEND_TTS_FIRST = false', '消息朗读固定走浏览器前端');
ok(!/document\.addEventListener\('visibilitychange'[\s\S]{0,500}_bgTtsSpeak/.test(chat),
    '消息朗读切后台不再交给 Termux');
ok(!/document\.hidden && _bgTts\.text/.test(chat),
    '消息朗读页面隐藏时也不再走后端');

const chatPlayStart = chat.indexOf('async function playTTSChunks');
const chatPlayEnd = chat.indexOf('// 把多个 mp3 blob', chatPlayStart);
const chatPlay = chat.slice(chatPlayStart, chatPlayEnd);
has(chatPlay, 'new Audio(url)', '消息朗读用单个 HTMLAudioElement 播放');
ok(!chatPlay.includes('window.AudioContext') && !chatPlay.includes('createBufferSource'),
    '消息朗读不再使用 AudioContext');
has(chatPlay, 'fetchTTSBlob(queue[', '消息按块合成并在前端合并');
has(chatPlay, 'mergeMp3Blobs', '消息多块合并为单个连续音频');

const dart = read('lib/src/doubao.dart');
has(dart, 'handleDbTtsStatus', '后端朗读状态处理器存在');
has(dart, 'BackendTts.status()', '状态接口读取真实播放状态');
has(dart, 'audioFormatFromBytes', '音频落盘前识别真实文件头');
has(dart, 'audioBaseName', '文件名去掉旧扩展名');
has(dart, 'audioMimeForFormat', 'MIME 跟随真实格式');
has(dart, 'String outputFormat = \'wav\'', 'Seed Audio 默认 WAV');

const files = read('lib/src/files.dart');
has(files, 'audioFormatOfFileSync', '历史音频下载时按文件头识别');
has(files, 'mimeOverride', '下载响应允许修正 MIME');

const backup = read('lib/src/backup.dart');
has(backup, 'startBackupTmpJanitor', '备份临时目录运行期巡检');
has(backup, 'opened?.closeSync()', '删除前先关闭临时归档 fd');

const html = read('index.html');
has(html, 'audio-pcm.js?v=20261206-callstable1', '音频管线缓存已刷新');
has(html, 'kewe-voice-out.js?v=20261206-callstable1', '通话回环缓存已刷新');
has(html, 'dsc-doubao.js?v=20261206-callsubs1', '翻译/音频生成脚本缓存已刷新');
has(html, 'deepseek-chat.js?v=20261206-noautofill1', '消息朗读脚本缓存已刷新');
has(read('dsc-duplex.js'), 'forceSpeaker: false', '语音通话先保证默认出声，不强制切外放');
has(read('dsc-realtime-video.js'), 'forceSpeaker: false', '视频通话先保证默认出声，不强制切外放');
has(read('dsc-interpret.js'), 'forceSpeaker: false', '同传先保证默认出声，不强制切外放');
has(read('dsc-duplex.js'), 'dscDuplexBgAnchor', '语音通话保留隐藏媒体锚点');
has(read('dsc-realtime-video.js'), 'dscVcBgAnchor', '视频通话保留隐藏媒体锚点');
has(read('dsc-interpret.js'), 'dscAstBgAnchor', '同传保留隐藏媒体锚点');
has(read('kewe-voice-out.js'), '外放锁定失败，保留默认通话音频输出', '外放失败不再关闭整条回环');

if (bad.length) {
  console.error('FAIL ' + bad.length + '/' + n);
  bad.forEach((b) => console.error(' - ' + b));
  process.exit(1);
}
console.log('TTS_CLEANUP_FORMAT_TEST_PASS=' + n);
