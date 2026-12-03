// 联网搜索思考链文案的六语覆盖回归。
// 旧实现搜索阶段没有任何 UI 事件，用户只看到“卡住”；
// 现在阶段会写进思考面板，任何一条缺翻译都会在日语/韩语界面夹中文。
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dict = {};
const context = {
  I18N: {
    add(lang, entries) {
      dict[lang] = dict[lang] || {};
      if (typeof entries === 'string') {
        for (const line of entries.split(/\r?\n/)) {
          const s = line.trim();
          if (!s || !s.includes('|')) continue;
          const i = s.indexOf('|');
          dict[lang][s.slice(0, i)] = s.slice(i + 1);
        }
      } else {
        Object.assign(dict[lang], entries);
      }
    },
    remove(lang, keys) {
      for (const key of keys) delete dict[lang][key];
    }
  }
};
for (const file of fs.readdirSync(path.join(root, 'i18n/locales')).filter(x => x.endsWith('.js'))) {
  vm.runInNewContext(fs.readFileSync(path.join(root, 'i18n/locales', file), 'utf8'), context);
}

const src = fs.readFileSync(path.join(root, 'deepseek-chat.js'), 'utf8');
const start = src.indexOf("currentEvent === 'search_progress'");
if (start < 0) {
  console.error('SEARCH_PROGRESS_BRANCH_MISSING');
  process.exit(1);
}
const end = src.indexOf("currentEvent === 'media_progress'", start);
const branch = src.slice(start, end < 0 ? start + 4000 : end);
const keys = new Set();
const re = /\bdscT\(\s*'((?:\\.|[^'\\])*)'/g;
let m;
while ((m = re.exec(branch))) keys.add(m[1]);

const required = [
  '🔎 联网搜索',
  '🔍 正在搜索「{0}」…',
  '🔍 正在搜索图片…',
  '🔍 正在按图搜索…',
  '✅ 已检索 {0} 个网页，正在阅读…',
  '✅ 检索完成，正在整理…',
  '⚠️ 搜索失败：{0}',
  '🔍 正在联网搜索…',
  '🧠 正在思考…'
];
for (const key of required) {
  if (!keys.has(key) && !src.includes("'" + key + "'")) {
    console.error('KEY_NOT_USED_IN_CODE: ' + key);
    process.exit(1);
  }
}

const langs = ['zh', 'en', 'ja', 'ko', 'ru', 'fr'];
const missing = [];
for (const lang of langs) {
  for (const key of keys) {
    if (!(key in (dict[lang] || {}))) missing.push(lang + ' :: ' + key);
  }
}
if (missing.length) {
  console.error(missing.join('\n'));
  process.exit(1);
}
console.log(`SEARCH_PROGRESS_I18N_PASS=${langs.length};KEYS=${keys.size};MISSING=0`);
