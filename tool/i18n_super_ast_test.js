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

const astSource = fs.readFileSync(path.join(root, 'dsc-interpret.js'), 'utf8');
const keys = new Set();
const re = /\bT\(\s*((?:'(?:\\.|[^'\\])*')|(?:"(?:\\.|[^"\\])*"))/g;
let match;
while ((match = re.exec(astSource))) keys.add(vm.runInNewContext(match[1]));
for (const key of ['スーパー検索', '🌐 スーパー検索をオンにしました', '🌐 スーパー検索をオフにしました']) keys.add(key);

const langs = ['ja', 'zh', 'en', 'ko', 'ru', 'fr'];
const missing = [];
for (const lang of langs) {
  for (const key of keys) {
    if (!(key in (dict[lang] || {}))) missing.push({ lang, key });
  }
}
if (missing.length) {
  console.error(JSON.stringify(missing, null, 2));
  process.exit(1);
}
console.log(`SUPER_AST_I18N_PASS=${langs.length};KEYS=${keys.size};MISSING=0`);
