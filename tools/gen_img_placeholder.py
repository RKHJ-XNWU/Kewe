#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kewe 图片加载失败占位图生成器（六语 × 明暗 = 12 张 SVG）

背景：聊天正文里的图片加载失败时，旧实现只留一行「图片加载失败」纯文字；
图搜结果一屏十几张全挂时，满屏重复灰字，观感单调。改成占位图：
一张带相片图标 + 失败徽标的卡片，文案跟界面语言走，底色跟系统深浅色走。

产物（提交进仓库，由静态目录 /img/ 提供）：
  img/img-placeholder-<lang>.svg        浅色
  img/img-placeholder-<lang>-dark.svg   深色
  lang = zh / en / ja / ko / ru / fr

用法：
  python3 tools/gen_img_placeholder.py            # 生成（覆盖）全部 12 张
  python3 tools/gen_img_placeholder.py --check    # 只校验现有文件与生成结果一致
  python3 tools/gen_img_placeholder.py --out DIR  # 输出到别的目录

退出码：0 成功；1 --check 发现缺失或内容不一致。
"""
from __future__ import annotations

import argparse
import os
import sys
from xml.sax.saxutils import escape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, 'img')

LANGS = ('zh', 'en', 'ja', 'ko', 'ru', 'fr')

# 六语「图片加载失败」：与 i18n/locales/dsc-doubao.js 里同名键的译文一致
LABELS = {
    'zh': '图片加载失败',
    'en': 'Image failed to load',
    'ja': '画像を読み込めませんでした',
    'ko': '이미지를 불러오지 못했습니다',
    'ru': 'Не удалось загрузить изображение',
    'fr': 'Échec du chargement de l’image',
}

FONT = 'Noto Sans SC, Noto Sans CJK SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif'

THEMES = {
    'light': {
        'bg0': '#ffffff', 'bg1': '#eef2f7', 'border': '#dbe3ee',
        'blob1': '#e0e7ff', 'blob2': '#dbeafe',
        'card': '#ffffff', 'card_border': '#dfe6ef',
        'sun': '#fbbf24', 'hill': '#c7d2fe',
        'badge_bg': '#fee2e2', 'badge_bd': '#fecaca', 'badge_fg': '#ef4444',
        'title': '#475569', 'sub': '#94a3b8',
    },
    'dark': {
        'bg0': '#0f172a', 'bg1': '#1e293b', 'border': '#334155',
        'blob1': '#312e81', 'blob2': '#0c4a6e',
        'card': '#1e293b', 'card_border': '#475569',
        'sun': '#f59e0b', 'hill': '#4f46e5',
        'badge_bg': '#7f1d1d', 'badge_bd': '#b91c1c', 'badge_fg': '#fca5a5',
        'title': '#cbd5e1', 'sub': '#64748b',
    },
}

# 画布固定 480×270（16:9），和正文里 max-height:360px 的图位对得上
W, H = 480, 270


def build_svg(lang: str, theme: str) -> str:
    """按语种 + 配色拼出一张占位图。纯确定性输出：同一入参永远同一字节。"""
    label = escape(LABELS[lang], {'"': '&quot;'})
    c = THEMES[theme]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
        f'viewBox="0 0 {W} {H}" role="img" aria-label="{label}">\n'
        '  <defs>\n'
        '    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">\n'
        f'      <stop offset="0" stop-color="{c["bg0"]}"/>\n'
        f'      <stop offset="1" stop-color="{c["bg1"]}"/>\n'
        '    </linearGradient>\n'
        '    <clipPath id="clip"><rect x="1.5" y="1.5" width="477" height="267" rx="16"/></clipPath>\n'
        '  </defs>\n'
        '  <g clip-path="url(#clip)">\n'
        '    <rect x="1.5" y="1.5" width="477" height="267" fill="url(#bg)"/>\n'
        f'    <circle cx="402" cy="42" r="62" fill="{c["blob1"]}" opacity=".55"/>\n'
        f'    <circle cx="70" cy="238" r="46" fill="{c["blob2"]}" opacity=".60"/>\n'
        '  </g>\n'
        '  <rect x="1.5" y="1.5" width="477" height="267" rx="16" fill="none" '
        f'stroke="{c["border"]}" stroke-width="3" stroke-dasharray="10 8"/>\n'
        '  <g transform="translate(240 100)">\n'
        f'    <rect x="-62" y="-46" width="124" height="92" rx="14" fill="{c["card"]}" '
        f'stroke="{c["card_border"]}" stroke-width="3"/>\n'
        f'    <circle cx="20" cy="-20" r="8" fill="{c["sun"]}"/>\n'
        f'    <path d="M-48 34 L-14 -4 L8 20 L24 0 L48 34 Z" fill="{c["hill"]}"/>\n'
        '    <g transform="translate(54 -40)">\n'
        f'      <circle r="16" fill="{c["badge_bg"]}" stroke="{c["badge_bd"]}" stroke-width="3"/>\n'
        f'      <path d="M0 -8 L0 1" stroke="{c["badge_fg"]}" stroke-width="4" stroke-linecap="round"/>\n'
        f'      <circle cy="8" r="2.6" fill="{c["badge_fg"]}"/>\n'
        '    </g>\n'
        '  </g>\n'
        f'  <text x="240" y="197" text-anchor="middle" font-family="{FONT}" font-size="20" '
        f'font-weight="700" fill="{c["title"]}">{label}</text>\n'
        f'  <text x="240" y="224" text-anchor="middle" font-family="{FONT}" font-size="10" '
        f'font-weight="600" letter-spacing="2.2" fill="{c["sub"]}">IMAGE UNAVAILABLE</text>\n'
        '</svg>\n'
    )


def filename(lang: str, theme: str) -> str:
    return f'img-placeholder-{lang}{"" if theme == "light" else "-dark"}.svg'


def targets():
    """(文件名, 内容) 列表，顺序固定。"""
    for lang in LANGS:
        yield filename(lang, 'light'), build_svg(lang, 'light')
        yield filename(lang, 'dark'), build_svg(lang, 'dark')


def main() -> int:
    ap = argparse.ArgumentParser(description='生成图片加载失败占位图（六语 × 明暗）')
    ap.add_argument('--check', action='store_true', help='只校验，不写文件')
    ap.add_argument('--out', default=DEFAULT_OUT, help='输出目录（默认 <repo>/img）')
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    bad = 0
    for name, svg in targets():
        path = os.path.join(args.out, name)
        data = svg.encode('utf-8')
        if args.check:
            cur = b''
            if os.path.exists(path):
                with open(path, 'rb') as f:
                    cur = f.read()
            if cur != data:
                print(f'✗ {name} 与生成结果不一致（现存 {len(cur)} 字节，应为 {len(data)} 字节）')
                bad += 1
            continue
        with open(path, 'wb') as f:
            f.write(data)
        print(f'✓ {name}  {len(data)} 字节')

    if args.check:
        if bad:
            print(f'✗ {bad} 个文件不一致，请重新运行生成器')
            return 1
        print(f'✓ 12 张占位图与生成结果一致（{args.out}）')
        return 0
    print(f'✓ 已写出 12 张占位图到 {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
