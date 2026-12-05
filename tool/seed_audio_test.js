/* Seed Audio 1.5 接入静态校验
 * 覆盖：后端模型常量/端点/互斥校验/台词必填、路由注册、
 *      前端菜单与弹窗、脚本接线、六语词条。
 * 仅做源码级断言，不发起网络请求。
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let n = 0, bad = [];
function ok(cond, name) { n++; if (!cond) bad.push(name); }
function has(src, needle, name) { ok(src.includes(needle), name + ' ← ' + needle); }

const dart = read('lib/src/doubao.dart');
const main = read('bin/main.dart');
const html = read('index.html');
const js = read('dsc-seed-audio.js');
const css = read('kewe-ui.css');

// ---- 后端 ----
has(dart, "DB_SEED_AUDIO_MODEL = 'doubao-seed-audio-1-5-261128'", '模型 ID 固定为 1.5');
has(dart, '/contents/generations', '走方舟内容生成端点');
has(dart, "'role': 'reference_image'", '图片以 reference_image 传入');
has(dart, '提示词不能为空', '空提示词拒绝');
has(dart, '纯音乐', '错误信息说明不支持纯音乐');
has(dart, '参考图片不能与参考音频同时传入', '图片与参考音频互斥');
has(dart, '单个参考音频不能超过', '参考音频体积上限');
has(dart, 'DB_SEED_AUDIO_V10_MODEL = \'seed-audio-1.0\'', '1.0 模型常量');
has(dart, 'https://openspeech.bytedance.com', '1.0 走 OpenSpeech');
has(dart, '/api/v3/tts/create', '1.0 生成端点');
has(dart, "'X-Api-Key': key", '1.0 使用 X-Api-Key 鉴权');
ok(/cfg\.duplexApiKey\.trim\(\)/.test(dart), '1.0 回退语音 Key');
has(dart, '不支持的音频模型版本', '版本白名单，拒绝未知模型');
has(dart, "'model': DB_SEED_AUDIO_MODEL", '1.5 模型写死');
ok(/refs\.length\s*>\s*maxRefs/.test(dart), '参考音频段数按模型限制');
has(dart, "{'wav', 'mp3', 'pcm', 'ogg_opus'}.contains(outputFormat)", '输出格式白名单');
has(dart, '[8000, 16000, 24000, 32000, 44100, 48000].contains(sampleRate)', '采样率白名单');
has(dart, 'speechRate', '支持语速参数');
has(dart, 'subtitles.srt', '可选 srt 字幕');
has(dart, 'saveDbBlob', '生成音频落盘复用既有存储');
has(dart, 'Future<Map<String, dynamic>> dbSeedAudioGenerate(', '存在生成函数');
has(dart, 'Future<void> handleDbSeedAudio(', '存在 HTTP 处理器');

has(main, "'/api/doubao/seed-audio'", '路由已注册');

// ---- 前端 ----
has(html, 'id="dscSeedAudioBtn"', '菜单项存在');
has(html, 'id="dscSeedAudioOverlay"', '弹窗存在');
has(html, 'id="dscSeedPrompt"', '提示词输入框');
has(html, 'id="dscSeedImageFile"', '参考图选择');
has(html, 'id="dscSeedAudioFile"', '参考音声选择');
has(html, 'id="dscSeedAudioList"', '参考音声列表');
has(html, 'id="dscSeedVersion"', '模型选择器');
ok(/value=\"1\.0\"/.test(html) && /value=\"1\.5\"/.test(html), '两个模型都可选');
ok(/最大6分/.test(html), '界面标注单次最多 6 分钟');
has(html, 'id="dscSeedGo"', '生成按钮');
has(html, /dsc-seed-audio\.js\?v=/.test(html), '脚本带版本号引入');

ok(!js.includes('ark.cn-beijing.volces.com'), '前端不直连方舟（密钥只在后端）');
has(js, "'/api/doubao/seed-audio'", '前端调后端接口');
ok(/if \(!prompt\)/.test(js), '前端拦截空台词');
ok(/ratio < 0\.4/.test(js) && /ratio > 2\.5/.test(js), '图片比例裁到 0.4~2.5');
ok(/1600/.test(js), '图片最长边压到 1600');
ok(/accept="image\/\*"/.test(html), '文件选择限制为图片');
has(js, 'data.audioUrl', '渲染返回的音频 URL');
has(js, 'maxFiles: 6', '1.5 音频最多 6 段');
has(js, 'maxFiles: 3', '1.0 音频最多 3 段');
has(js, 'maxBytes: 15 * 1024 * 1024', '1.5 单段 15MB 上限');
has(js, 'maxBytes: 10 * 1024 * 1024', '1.0 单段 10MB 上限');
has(js, 'MAX_AUDIO_SEC = 30', '单段 30 秒上限');
has(js, 'totalSec: 180', '1.5 合计 180 秒上限');
has(js, 'totalSec: 90', '1.0 合计 90 秒上限');
has(js, 'version: currentVersion()', '请求携带所选模型版本');
has(js, "audios: state.audios.map", '参考音频随请求上传');
has(js, '画像と音声は同時に指定できません', '图片与音频互斥提示');
ok(js.includes("seed-audio.' + (data.format || 'mp3')"), '下载保留扩展名');
has(css, '.dsc-seed-preview', '预览样式');
has(css, '.dsc-seed-status.error', '错误态样式');

// ---- 六语 ----
const langs = ['ja', 'zh', 'en', 'ko', 'ru', 'fr'];
for (const l of langs) {
  const s = read('i18n/locales/' + l + '.js');
  ok(s.split('\n').some(x => x.trim().startsWith('生成結果|')), l + ' 含「生成結果」');
  ok(s.split('\n').some(x => x.trim().startsWith('台詞を入力してください|')), l + ' 含「台詞を入力してください」');
  ok(s.split('\n').some(x => x.trim().startsWith('参考音声（任意・最大6件）|')), l + ' 含参考音声文案');
  ok(s.split('\n').some(x => x.trim().startsWith('1回の生成は最大6分です|')), l + ' 含 6 分钟提示');
}

if (bad.length) {
  console.error('FAIL ' + bad.length + '/' + n);
  bad.forEach(b => console.error(' - ' + b));
  process.exit(1);
}
console.log('SEED_AUDIO_TEST_PASS=' + n);
