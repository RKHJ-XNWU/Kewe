// 内置词典六语对齐校验。
//
// 各模块（视频通话 / 主聊天 / 登录 / 控制中心）在 JS 里内嵌
//   zh: { ... }, ja: { ... }, en: { ... }, ko: { ... }, ru: { ... }, fr: { ... }
// 六张表。全局 i18n_dict_test 只覆盖 i18n/locales/*.js，覆盖不到这些内嵌表，
// 本脚本补齐：
//   1) 六语键集合必须与 zh 完全一致（不允许某语言少键）；
//   2) en / ko / ru / fr 的值不得残留中文（品牌词 豆包/聚维/KEWE 除外）；
//   3) ja 不得混入简体特有字（语/译/网/络/说/话/视/频/设/认/错/误）；
//   4) ko / ja 不得出现中文公司名「火山引擎」，统一写 Volcengine。
//
// 运行：node tool/i18n_inline_tables_test.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const LANGS = ['zh', 'ja', 'en', 'ko', 'ru', 'fr'];
const FILES = [
    'dsc-realtime-video.js',
    'deepseek-chat.js',
    'kewe-auth.js',
    'dsc-control-center.js',
    'kewe-empire.js',
    'kewe-toplang.js'
];
const BRAND = /豆包|聚维|KEWE/g;
const CJK = /[一-鿿]/;
const SIMPLIFIED = /[语译网络说话视频设认识错误]/;

let passed = 0;
function check(ok, name) {
    if (!ok) throw new Error('FAIL: ' + name);
    passed++;
    console.log('ok ' + passed + ' ' + name);
}

function stripComments(s) {
    return s.replace(/\/\*[\s\S]*?\*\//g, m => ' '.repeat(m.length));
}

// 提取 `lang: { ... }` 段，括号配对时跳过字符串与转义，避免嵌套对象截断。
function segments(src, lang) {
    const out = [];
    const re = new RegExp('(?<![\\w$])' + lang + '\\s*:\\s*\\{', 'g');
    let m;
    while ((m = re.exec(src))) {
        const start = m.index + m[0].length - 1;
        let depth = 0, quote = null, esc = false, j = start;
        for (; j < src.length; j++) {
            const c = src[j];
            if (quote) {
                if (esc) esc = false;
                else if (c === '\\') esc = true;
                else if (c === quote) quote = null;
            } else if (c === "'" || c === '"' || c === '`') {
                quote = c;
            } else if (c === '{') {
                depth++;
            } else if (c === '}') {
                depth--;
                if (depth === 0) break;
            }
        }
        out.push(src.slice(start + 1, j));
    }
    return out;
}

function tableOf(src, lang) {
    const table = {};
    const kv = /(\w+)\s*:\s*'((?:[^'\\]|\\.)*)'|(\w+)\s*:\s*"((?:[^"\\]|\\.)*)"/g;
    for (const seg of segments(src, lang)) {
        let m;
        while ((m = kv.exec(seg))) {
            const key = m[1] || m[3];
            if (LANGS.includes(key)) continue;   // 嵌套的语种名表不算 UI 词条
            table[key] = m[2] !== undefined ? m[2] : m[4];
        }
    }
    return table;
}

for (const file of FILES) {
    const src = stripComments(fs.readFileSync(path.join(root, file), 'utf8'));
    const tables = {};
    for (const lang of LANGS) tables[lang] = tableOf(src, lang);
    const base = Object.keys(tables.zh);
    check(base.length > 0, file + ': inline zh table found (' + base.length + ' keys)');
    for (const lang of LANGS.slice(1)) {
        const missing = base.filter(k => !(k in tables[lang]));
        check(missing.length === 0,
            file + ': ' + lang + ' covers all ' + base.length + ' keys' +
            (missing.length ? ' (missing ' + missing.slice(0, 6).join(',') + ')' : ''));
    }
    for (const lang of ['en', 'ko', 'ru', 'fr']) {
        const bad = Object.keys(tables[lang]).filter(k =>
            CJK.test((tables[lang][k] || '').replace(BRAND, '')));
        check(bad.length === 0,
            file + ': ' + lang + ' has no Chinese residue' +
            (bad.length ? ' (' + bad.slice(0, 6).map(k => k + '=' + tables[lang][k]).join(' | ') + ')' : ''));
    }
    const jaBad = Object.keys(tables.ja).filter(k => SIMPLIFIED.test(tables.ja[k] || ''));
    check(jaBad.length === 0,
        file + ': ja has no simplified-Chinese characters' +
        (jaBad.length ? ' (' + jaBad.slice(0, 6).join(',') + ')' : ''));
    for (const lang of ['ja', 'ko']) {
        const bad = Object.keys(tables[lang]).filter(k => (tables[lang][k] || '').includes('火山引擎'));
        check(bad.length === 0,
            file + ': ' + lang + ' uses Volcengine instead of the Chinese company name');
    }
}

console.log('I18N_INLINE_TABLES_PASS=' + passed);
