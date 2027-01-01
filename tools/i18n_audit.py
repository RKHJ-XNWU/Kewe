#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kewe i18n 六语审计（常驻把关脚本）

背景：i18n 核心的 translateCore 有「片段替换」兜底——字典里查不到整句时，
会把句中命中的短标签片段逐段替换，输出中英日混排。该路径只在缺译时触发。
本脚本的作用：把「缺译」在提交前拦下来，让片段替换路径永远不因缺词条而触发。

审计项：
  1. 六语键集合对称（以 ja 为源）
  2. 非 ja 语种的「假名键未译」（kana 键的译文仍等于原文）
  3. 空译文
  4. 占位符 {n} 不一致
  5. 代码实际调用的键是否六语齐全
  6. 静态 HTML 文案是否有日语源词条
  7. 同语种内重复键

用法：
  python3 tools/i18n_audit.py            # 全量审计
  python3 tools/i18n_audit.py --quiet    # 只输出结论
  python3 tools/i18n_audit.py --fix-hint # 额外打印每个缺口的修补提示

退出码：0 全部通过；1 存在失败项。
"""
import argparse
from html.parser import HTMLParser
import os
import re
import sys

LANGS = ['ja', 'zh', 'en', 'ko', 'ru', 'fr']
NON_SRC = ['zh', 'en', 'ko', 'ru', 'fr']
KANA = re.compile(r'[\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff]')
CJK = re.compile(r'[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]')
PH = re.compile(r'\{(\d+)\}')
ADD_HEAD = re.compile(r"I18N\.add\(\s*['\"]([a-z]{2})['\"]\s*,\s*([`{])")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCALES = os.path.join(ROOT, 'i18n', 'locales')


def read_text(path):
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()


def parse_template(body, path, lang, index, out, dups):
    """I18N.add('xx', `...`) —— 行格式 原文|译文"""
    line_no = 0
    for raw in body.split('\n'):
        line_no += 1
        s = raw.strip()
        if not s or s.startswith('//') or s.startswith('#'):
            continue
        if '|' not in s:
            continue
        k, v = s.split('|', 1)
        k = k.strip()
        v = v.strip()
        if not k:
            continue
        prev = out.get(k)
        if prev is not None and prev[1] == os.path.basename(path):
            dups.append((k, os.path.basename(path), line_no))
        out[k] = (v, os.path.basename(path))


def parse_object(body, path, lang, out, dups):
    """I18N.add('xx', { '键': '值', ... }) —— 带引号转义与多行值的对象形式"""
    i = 0
    n = len(body)
    while i < n:
        while i < n and body[i] in ' \t\r\n,':
            i += 1
        if i >= n:
            break
        if body[i] not in '\'"':
            i += 1
            continue
        q = body[i]
        i += 1
        key = []
        while i < n:
            c = body[i]
            if c == '\\' and i + 1 < n:
                key.append(body[i + 1])
                i += 2
                continue
            if c == q:
                i += 1
                break
            key.append(c)
            i += 1
        k = ''.join(key)
        while i < n and body[i] in ' \t\r\n':
            i += 1
        if i >= n or body[i] != ':':
            continue
        i += 1
        while i < n and body[i] in ' \t\r\n':
            i += 1
        if i >= n or body[i] not in '\'"':
            continue
        q2 = body[i]
        i += 1
        val = []
        while i < n:
            c = body[i]
            if c == '\\' and i + 1 < n:
                nxt = body[i + 1]
                val.append({'n': '\n', 't': '\t', 'r': '\r'}.get(nxt, nxt))
                i += 2
                continue
            if c == q2:
                i += 1
                break
            val.append(c)
            i += 1
        v = ''.join(val)
        if not k:
            continue
        prev = out.get(k)
        if prev is not None and prev[1] == os.path.basename(path):
            dups.append((k, os.path.basename(path), 0))
        out[k] = (v, os.path.basename(path))


def load_dicts():
    dicts = {lg: {} for lg in LANGS}
    dups = {lg: [] for lg in LANGS}
    files = sorted(f for f in os.listdir(LOCALES) if f.endswith('.js'))
    order = []
    for fn in files:
        if fn.startswith('fixes'):
            order.append(fn)
    for fn in files:
        if not fn.startswith('fixes'):
            order.append(fn)
    for fn in order:
        path = os.path.join(LOCALES, fn)
        text = read_text(path)
        for m in ADD_HEAD.finditer(text):
            lang = m.group(1)
            if lang not in dicts:
                continue
            start = m.end()
            if m.group(2) == '`':
                end = text.find('`', start)
                if end < 0:
                    continue
                body = text[start:end]
                parse_template(body, path, lang, fn, dicts[lang], dups[lang])
            else:
                depth = 0
                i = start - 1
                while i < len(text):
                    if text[i] == '{':
                        depth += 1
                    elif text[i] == '}':
                        depth -= 1
                        if depth == 0:
                            break
                    i += 1
                body = text[start:i]
                parse_object(body, path, lang, dicts[lang], dups[lang])
    return dicts, dups


CALL_RE = re.compile(
    r"""(?:dscT|I18N\.t|I18N\.tExact)\(\s*(['"])((?:\\.|(?!\1)[^\\])*?)\1""",
    re.S)


CALL_SITE = re.compile(r"(?:dscT|I18N\.t|I18N\.tExact)\(")
HTML_UI_ATTRS = {'placeholder', 'title', 'aria-label', 'alt', 'data-tip',
                 'label', 'data-placeholder'}
HTML_SKIP_TAGS = {'script', 'style', 'pre', 'code', 'textarea', 'noscript'}


class StaticHtmlCopyParser(HTMLParser):
    """Collect static UI strings translated by the DOM i18n layer."""
    def __init__(self, path):
        super().__init__(convert_charrefs=True)
        self.path = path
        self.entries = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        skip = tag in HTML_SKIP_TAGS or 'data-no-i18n' in attrs
        self.stack.append((tag, skip))
        if 'data-no-i18n' in attrs:
            return
        for name in HTML_UI_ATTRS:
            value = attrs.get(name)
            if value and CJK.search(value):
                self.entries.append((value.strip(), self.path, name))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if any(skip for _tag, skip in self.stack):
            return
        value = data.strip()
        if value and CJK.search(value):
            self.entries.append((value, self.path, 'text'))


def extract_static_html_keys():
    keys = {}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames
                       if d not in ('.git', 'app', 'build', 'node_modules',
                                    'locales', '.dart_tool', 'data', 'test')]
        for fn in filenames:
            if not fn.endswith('.html'):
                continue
            path = os.path.join(dirpath, fn)
            parser = StaticHtmlCopyParser(os.path.relpath(path, ROOT))
            parser.feed(read_text(path))
            for key, source, kind in parser.entries:
                keys.setdefault(key, []).append((source, kind))
    return keys


def extract_used_keys():
    used = {}
    stat = {'sites': 0, 'literal': 0}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames
                       if d not in ('.git', 'app', 'build', 'node_modules',
                                    'locales', '.dart_tool', 'data', 'test')]
        for fn in filenames:
            if not (fn.endswith('.js') or fn.endswith('.html')):
                continue
            path = os.path.join(dirpath, fn)
            try:
                text = read_text(path)
            except Exception:
                continue
            stat['sites'] += len(CALL_SITE.findall(text))
            stat['literal'] += len(CALL_RE.findall(text))
            for m in CALL_RE.finditer(text):
                key = m.group(2)
                if not key or '\\' in key or '`' in key or '+' in key:
                    continue
                if len(key) < 2:
                    continue
                used.setdefault(key, []).append(
                    os.path.relpath(path, ROOT))
    return used, stat


def audit(quiet=False, fix_hint=False):
    dicts, dups = load_dicts()
    used, stat = extract_used_keys()
    html_keys = extract_static_html_keys()
    fails = 0
    print('=' * 60)
    print('Kewe i18n 六语审计')
    print('=' * 60)

    print('\n[1] 各语种词条数')
    base = set(dicts['ja'].keys())
    for lg in LANGS:
        print('    %-3s %5d' % (lg, len(dicts[lg])))

    print('\n[2] 键集合对称性（基准 ja）')
    for lg in NON_SRC:
        s = set(dicts[lg].keys())
        missing = sorted(base - s)
        extra = sorted(s - base)
        mark = 'OK' if not missing and not extra else 'FAIL'
        if missing or extra:
            fails += 1
        print('    %-3s 缺 %-3d 多 %-3d  %s' % (lg, len(missing), len(extra), mark))
        if missing and not quiet:
            for k in missing[:8]:
                print('         缺: %s' % k[:60])
            if len(missing) > 8:
                print('         ... 另 %d 条' % (len(missing) - 8))

    print('\n[3] 假名键未译（非 ja 语种中译文仍等于日语原文）')
    for lg in NON_SRC:
        bad = [k for k, (v, _f) in dicts[lg].items()
               if KANA.search(k) and v == k]
        mark = 'OK' if not bad else 'FAIL'
        if bad:
            fails += 1
        print('    %-3s %-3d %s' % (lg, len(bad), mark))
        if bad and not quiet:
            for k in bad[:8]:
                print('         %s' % k[:60])

    print('\n[4] 空译文')
    for lg in LANGS:
        bad = [k for k, (v, _f) in dicts[lg].items() if v is None or v == '']
        mark = 'OK' if not bad else 'FAIL'
        if bad:
            fails += 1
        print('    %-3s %-3d %s' % (lg, len(bad), mark))

    print('\n[5] 占位符一致性')
    for lg in NON_SRC:
        bad = []
        for k, (v, _f) in dicts[lg].items():
            if k not in dicts['ja']:
                continue
            a = sorted(set(PH.findall(dicts['ja'][k][0])))
            b = sorted(set(PH.findall(v)))
            if a != b:
                bad.append(k)
        mark = 'OK' if not bad else 'FAIL'
        if bad:
            fails += 1
        print('    %-3s %-3d %s' % (lg, len(bad), mark))
        if bad and not quiet:
            for k in bad[:5]:
                print('         %s' % k[:60])

    print('\n[6] 代码实际调用键覆盖')
    hole = []
    for k, where in used.items():
        miss = [lg for lg in LANGS if k not in dicts[lg]]
        if miss:
            hole.append((k, miss, where[0]))
    mark = 'OK' if not hole else 'FAIL'
    if hole:
        fails += 1
    print('    调用点 %d 个（字面量 %d，非字面量 %d 不可静态审计）'
          % (stat['sites'], stat['literal'], stat['sites'] - stat['literal']))
    print('    去重后字面量键 %d 个，缺口 %d 个  %s'
          % (len(used), len(hole), mark))
    for k, miss, where in hole[:10]:
        print('         %s' % k[:40])
        print('           缺: %s   调用点: %s' % (','.join(miss), where))
        if fix_hint:
            print('           修法: 在 %s 的 extra 末尾按行格式追加' %
                  '/'.join(miss))

    print('\n[7] 静态 HTML 文案覆盖（文本节点及可翻译属性）')
    html_holes = [(k, where) for k, where in html_keys.items()
                  if k not in dicts['ja']]
    if html_holes:
        fails += 1
    print('    文案 %d 个，缺少 ja 源词条 %d 个  %s'
          % (len(html_keys), len(html_holes),
             'FAIL' if html_holes else 'OK'))
    if html_holes and not quiet:
        for key, where in html_holes[:20]:
            print('         缺: %s (%s: %s)' %
                  (key[:60], where[0][0], where[0][1]))

    print('\n[8] 同语种重复键')
    total_dup = 0
    for lg in LANGS:
        total_dup += len(dups[lg])
    if total_dup:
        fails += 1
    print('    %d 处  %s' % (total_dup, 'OK' if not total_dup else 'WARN'))
    if total_dup and not quiet:
        for lg in LANGS:
            for k, fn, ln in dups[lg][:5]:
                print('        %-3s %-28s %s' % (lg, fn, k[:40]))

    print('\n' + '=' * 60)
    if fails == 0:
        print('结论：全部通过（0 项失败）')
    else:
        print('结论：%d 项失败' % fails)
    print('=' * 60)
    return 0 if fails == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--quiet', action='store_true')
    ap.add_argument('--fix-hint', action='store_true')
    a = ap.parse_args()
    return audit(a.quiet, a.fix_hint)


if __name__ == '__main__':
    sys.exit(main())
