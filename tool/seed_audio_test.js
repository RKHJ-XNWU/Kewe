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
has(dart, '台词不能为空', '空提示词拒绝');
has(dart, '纯音乐', '错误信息说明不支持纯音乐');
has(dart, '参考图片不能与参考音频同时传入', '图片与参考音频互斥');
ok(/refs\.length\s*>\s*6/.test(dart), '参考音频最多 6 段');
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
has(html, 'id="dscSeedGo"', '生成按钮');
has(html, /dsc-seed-audio\.js\?v=/.test(html), '脚本带版本号引入');

ok(!js.includes('ark.cn-beijing.volces.com'), '前端不直连方舟（密钥只在后端）');
has(js, "'/api/doubao/seed-audio'", '前端调后端接口');
ok(/if \(!prompt\)/.test(js), '前端拦截空台词');
ok(/ratio < 0\.4/.test(js) && /ratio > 2\.5/.test(js), '图片比例裁到 0.4~2.5');
ok(/1600/.test(js), '图片最长边压到 1600');
ok(/accept="image\/\*"/.test(html), '文件选择限制为图片');
has(js, 'data.audioUrl', '渲染返回的音频 URL');
ok(js.includes("seed-audio.' + (data.format || 'mp3')"), '下载保留扩展名');
has(css, '.dsc-seed-preview', '预览样式');
has(css, '.dsc-seed-status.error', '错误态样式');

// ---- 六语 ----
const langs = ['ja', 'zh', 'en', 'ko', 'ru', 'fr'];
for (const l of langs) {
  const s = read('i18n/locales/' + l + '.js');
  ok(s.split('\n').some(x => x.trim().startsWith('生成結果|')), l + ' 含「生成結果」');
  ok(s.split('\n').some(x => x.trim().startsWith('台詞を入力してください|')), l + ' 含「台詞を入力してください」');
  ok(s.split('\n').some(x => x.trim().startsWith('Seed Audio 1.5 は純音楽を生成できません')), l + ' 含纯音乐限制提示');
}

if (bad.length) {
  console.error('FAIL ' + bad.length + '/' + n);
  bad.forEach(b => console.error(' - ' + b));
  process.exit(1);
}
console.log('SEED_AUDIO_TEST_PASS=' + n);
