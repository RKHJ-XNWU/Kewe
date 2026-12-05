/* 豆包音频生成（Seed-Audio 1.0 / 1.5）静态校验
 * 入口只有一个：顶栏 ⋯ →「豆包オーディオ生成」，不再有独立 Seed Audio 菜单。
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
const dsc = read('dsc-doubao.js');
const css = read('kewe-ui.css');

// ---- 后端 ----
has(dart, "DB_SEED_AUDIO_MODEL = 'doubao-seed-audio-1-5-261128'", '1.5 模型常量');
has(dart, "DB_SEED_AUDIO_V10_MODEL = 'seed-audio-1.0'", '1.0 模型常量');
has(dart, 'https://openspeech.bytedance.com', '1.0 走 OpenSpeech');
has(dart, '/api/v3/tts/create', '1.0 生成端点');
has(dart, "'X-Api-Key': key", '1.0 使用 X-Api-Key');
has(dart, "'model': DB_SEED_AUDIO_MODEL", '1.5 模型写死');
has(dart, '不支持的音频模型版本', '版本白名单');
has(dart, '参考图片不能与参考音频同时传入', '图片与音频互斥');
has(dart, '单个参考音频不能超过', '参考音频体积上限');
ok(/refs\.length\s*>\s*maxRefs/.test(dart), '参考音频段数按模型限制');
has(dart, '时长约', '1.5 用提示词表达目标时长');
has(dart, "if (durationSec > 0) 'duration': durationSec", '1.0 原生 duration');
has(dart, 'name.trim().isEmpty', '支持自定义文件名');
has(dart, 'Future<Map<String, dynamic>> dbSeedAudioGenerate(', '生成函数存在');
has(dart, 'Future<void> handleDbSeedAudio(', 'HTTP 处理器存在');
has(main, "'/api/doubao/seed-audio'", '路由已注册');

// ---- 入口唯一：旧的「豆包オーディオ生成」 ----
has(dsc, 'dscDbAudioGenBtn', '沿用既有音频生成入口');
ok(!html.includes('dscSeedAudioBtn'), 'index.html 不再有独立 Seed Audio 菜单');
ok(!html.includes('dsc-seed-audio.js'), '不再加载独立脚本');
ok(!fs.existsSync(path.join(root, 'dsc-seed-audio.js')), '独立脚本文件已删除');
has(html, 'dsc-doubao.js?v=', '既有脚本仍加载');

// ---- 弹窗能力 ----
has(dsc, "select('dscDbAudioGenModel'", '模型选择器');
has(dsc, "{ value: '1.5'", '1.5 选项');
has(dsc, "{ value: '1.0'", '1.0 选项');
has(dsc, "'Seed Audio 1.5（最大6分）'", '1.5 标签');
has(dsc, "'Seed Audio 1.0（最大2分）'", '1.0 标签');
has(dsc, "api('/seed-audio'", '调用统一音频生成接口');
has(dsc, 'version: ver', '请求携带模型版本');
has(dsc, 'dscDbAudioGenImageFile', '参考图选择');
has(dsc, 'dscDbAudioGenAudioFile', '参考音声选择');
has(dsc, 'dscDbAudioGenAudioList', '参考音声列表');
has(dsc, 'maxFiles: 6', '1.5 音频最多 6 段');
has(dsc, 'maxFiles: 3', '1.0 音频最多 3 段');
has(dsc, 'maxBytes: 15 * 1024 * 1024', '1.5 单段 15MB');
has(dsc, 'maxBytes: 10 * 1024 * 1024', '1.0 单段 10MB');
has(dsc, 'totalSec: 180', '1.5 合计 180 秒');
has(dsc, 'totalSec: 90', '1.0 合计 90 秒');
has(dsc, '180秒（3分）', '1.5 时长选项到 3 分钟');
has(dsc, '360秒（6分）', '1.5 支持 6 分钟');
has(dsc, '画像と音声は同時に指定できません', '图片/音频互斥提示');

// ---- 样式与六语 ----
has(css, '.dsc-seed-preview', '参考图预览样式');
has(css, '.dsc-seed-audio-item', '参考音声条目样式');

const langs = ['ja', 'zh', 'en', 'ko', 'ru', 'fr'];
for (const l of langs) {
  const s = read('i18n/locales/' + l + '.js');
  ok(s.split('\n').some(x => x.trim().startsWith('Seed Audio 1.5（最大6分）|')), l + ' 含 1.5 标签');
  ok(s.split('\n').some(x => x.trim().startsWith('Seed Audio 1.0（最大2分）|')), l + ' 含 1.0 标签');
  ok(s.split('\n').some(x => x.trim().startsWith('360秒（6分）|')), l + ' 含 6 分钟选项');
  ok(s.split('\n').some(x => x.trim().startsWith('生成中…（最大6分ほどかかる場合があります）|')), l + ' 含 6 分钟生成提示');
}

if (bad.length) {
  console.error('FAIL ' + bad.length + '/' + n);
  bad.forEach(b => console.error(' - ' + b));
  process.exit(1);
}
console.log('SEED_AUDIO_TEST_PASS=' + n);
