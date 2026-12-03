// 同传面板新增文案（音色/语速/计费/播报）的六语覆盖回归。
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

const src = fs.readFileSync(path.join(root, 'dsc-interpret.js'), 'utf8');
const required = ['音色', '默认（服务端）', '语速', '译文播报中…', '本次计费 {0} 秒',
    '同传已自动恢复 · {0} → {1}', '同传链路自动恢复中…',
    '非中英目标语种下，音色固定为服务端实时复刻本人音色；公版音色不可选，语速仍可调整。'];
for (const key of required) {
  if (src.indexOf("T('" + key + "'") < 0 && src.indexOf('T("' + key + '"') < 0) {
    console.error('KEY_NOT_USED_IN_AST_PANEL: ' + key);
    process.exit(1);
  }
}

const langs = ['zh', 'en', 'ja', 'ko', 'ru', 'fr'];
const missing = [];
for (const lang of langs) {
  for (const key of required) {
    if (!(key in (dict[lang] || {}))) missing.push(lang + ' :: ' + key);
  }
}
if (missing.length) {
  console.error(missing.join('\n'));
  process.exit(1);
}

// 值也要检查：中文界面不能显示英文整句，英/韩/俄/法不能残留中日文。
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff]/;
const valueErrors = [];
for (const key of required) {
  const zh = dict.zh[key];
  if (!CJK_RE.test(zh)) valueErrors.push('zh value is not Chinese: ' + key + ' => ' + zh);
  for (const lang of ['en', 'ko', 'ru', 'fr']) {
    const v = dict[lang][key];
    if (CJK_RE.test(v)) valueErrors.push(lang + ' value has CJK: ' + key + ' => ' + v);
  }
}
if (valueErrors.length) {
  console.error(valueErrors.join('\n'));
  process.exit(1);
}
console.log(`AST_PANEL_I18N_PASS=${langs.length};KEYS=${required.length};MISSING=0;VALUES=0`);
