#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""readme_sync.py —— 把当前源码清单同步进 README.md

README.md 里有一段「源码清单（自动同步）」区块，夹在
`<!-- readme-sync:start -->` 与 `<!-- readme-sync:end -->` 之间。
区块里的文件清单、逐文件行数、源码指纹、版本事实全部由当前工作区源码现算：
源码变了而区块没重算，`check` 就会返回退出码 1。

用法：
    python3 tools/readme_sync.py sync     # 重新生成并写回 README.md（缺区块时自动插入）
    python3 tools/readme_sync.py check    # 只校验不写文件，不一致退出码 1
    python3 tools/readme_sync.py diff     # 打印区块差异，不写文件
    python3 tools/readme_sync.py hook     # 安装 .git/hooks/pre-commit（提交前自动 sync）
    python3 tools/readme_sync.py unhook   # 卸载上面安装的 hook

通用开关：--quiet 只输出错误 / 变化提示。

只依赖 Python 3 标准库；文件枚举走 `git ls-files`，自动遵守 .gitignore
（data/、app、pubspec.lock 等被忽略项不会进入清单）。
"""

from __future__ import annotations

import difflib
import hashlib
import re
import stat
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"

START = "<!-- readme-sync:start -->"
END = "<!-- readme-sync:end -->"
HEADING = "### 源码清单（自动同步）"
ANCHOR = "## GitHub 仓库 About 建议"        # 缺区块时插到这个标题之前

HOOK_MARK = "kewe-readme-sync-hook v1"

# 不纳入清单的文件：README 自己（区块由它的内容决定，纳入会自循环）
EXCLUDED_PATHS = {"README.md"}

BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico",
    ".zip", ".gz", ".db", ".so", ".ttf", ".woff", ".woff2",
}

# 根目录下随仓库携带的第三方大文件，归入「第三方资料」而不是前端脚本
VENDOR_FILES = {"tex-chtml-full-speech.js"}

# 分组顺序（也是分组统计表的行顺序）
AREA_ORDER = [
    "backend", "tooling", "tests", "frontend", "i18n",
    "knowledge", "vendor", "docs", "assets",
]

AREA_LABEL = {
    "backend": "后端模块 `lib/src/`",
    "tooling": "入口与工具脚本",
    "tests": "测试 `test/`",
    "frontend": "前端脚本与样式",
    "i18n": "国际化 `i18n/`",
    "knowledge": "内置知识库 `knowledge/`",
    "vendor": "第三方资料",
    "docs": "文档与配置",
    "assets": "图片素材",
}

# 这些分组逐文件列出行数（其余分组只在分组统计表里给合计）
DETAILED_AREAS = ["backend", "tooling", "tests", "frontend", "i18n"]

HOOK_BODY = """#!/bin/sh
# {mark} —— 提交前保证 README.md 的「源码清单（自动同步）」与源码一致
# 由 python3 tools/readme_sync.py hook 安装；卸载：python3 tools/readme_sync.py unhook
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/tools/readme_sync.py" ] || exit 0
command -v python3 >/dev/null 2>&1 || exit 0
python3 "$root/tools/readme_sync.py" check --quiet >/dev/null 2>&1 && exit 0
if ! python3 "$root/tools/readme_sync.py" sync --quiet; then
  echo "readme-sync: 同步失败，提交已中止" >&2
  exit 1
fi
if ! git -C "$root" add -- README.md; then
  echo "readme-sync: git add README.md 失败，提交已中止" >&2
  exit 1
fi
echo "readme-sync: README.md 的源码同步区块已刷新并加入本次提交" >&2
exit 0
""".format(mark=HOOK_MARK)


# ----------------------------------------------------------------- 采集源码

class Inventory:
    """一次扫描的结果：路径清单、每个文件的 (sha256 摘要, 行数, 字节数)、指纹与总行数。"""

    def __init__(self, paths, stats):
        self.paths = paths
        self.stats = stats
        self.total_lines = sum(s[1] or 0 for s in stats.values())
        self.fingerprint = self._fingerprint()

    def _fingerprint(self):
        h = hashlib.sha256()
        for p in self.paths:                      # paths 已排序
            h.update(p.encode("utf-8", "surrogateescape"))
            h.update(b"\0")
            h.update(self.stats[p][0])
            h.update(b"\n")
        return h.hexdigest()[:16]


def scan() -> Inventory:
    cp = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "-z", "--cached",
         "--others", "--exclude-standard"],
        capture_output=True,
    )
    if cp.returncode != 0:
        msg = cp.stderr.decode("utf-8", "replace").strip()
        raise SystemExit("readme-sync: git ls-files 失败：" + msg)

    raw = cp.stdout.decode("utf-8", "surrogateescape").split("\0")
    paths = sorted(
        p for p in raw
        if p and p not in EXCLUDED_PATHS and (ROOT / p).is_file()
    )

    stats = {}
    for p in paths:
        data = (ROOT / p).read_bytes()
        digest = hashlib.sha256(data).digest()
        if Path(p).suffix.lower() in BINARY_SUFFIXES:
            lines = None
        else:
            lines = data.count(b"\n")
            if data and not data.endswith(b"\n"):
                lines += 1
        stats[p] = (digest, lines, len(data))
    return Inventory(paths, stats)


def classify(path: str) -> str:
    if path.startswith("lib/src/"):
        return "backend"
    if path.startswith("test/"):
        return "tests"
    if path.startswith("i18n/"):
        return "i18n"
    if path.startswith("knowledge/"):
        return "knowledge"
    if path.startswith("third_party/") or path in VENDOR_FILES:
        return "vendor"
    suffix = Path(path).suffix.lower()
    if path.startswith("tools/") and suffix == ".md":
        return "docs"
    if path.startswith("tools/") or path.startswith("tool/") or path == "bin/main.dart" \
            or suffix in {".py", ".sh"}:
        return "tooling"
    if suffix in {".js", ".css", ".html"}:
        return "frontend"
    if suffix in BINARY_SUFFIXES:
        return "assets"
    return "docs"


def extract_facts():
    """从源码里读三条会被 README 正文引用的事实：(说明, 源码位置, 当前值)。"""
    facts = []

    text = (ROOT / "pubspec.yaml").read_text(encoding="utf-8")
    m = re.search(r"^version:\s*(\S+)\s*$", text, re.M)
    if m:
        facts.append(("pubspec 版本", "`pubspec.yaml` `version:`", m.group(1)))

    text = (ROOT / "bin/main.dart").read_text(encoding="utf-8")
    m = re.search(r"kAppVersion\s*=\s*'([^']+)'", text)
    if m:
        facts.append(("服务版本常量", "`bin/main.dart` `kAppVersion`", m.group(1)))

    text = (ROOT / "lib/src/globals.dart").read_text(encoding="utf-8")
    m = re.search(r"PORT\s*=>\s*getEnv\('DSH_PORT'\)\s*\?\?\s*'([^']+)'", text)
    if m:
        facts.append(("默认端口", "`lib/src/globals.dart` `PORT`", m.group(1)))

    return facts


# ----------------------------------------------------------------- 渲染区块

def md_table(headers, rows):
    out = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
    ]
    for row in rows:
        out.append("| " + " | ".join(row) + " |")
    return out


def build_block(inv: Inventory = None) -> str:
    inv = inv or scan()
    groups = {a: [] for a in AREA_ORDER}
    for p in inv.paths:
        groups[classify(p)].append(p)

    lines = [START, "", HEADING, ""]
    lines.append(
        "> 本区块由 `python3 tools/readme_sync.py sync` 从当前工作区源码自动生成，"
        "不要手工编辑；`python3 tools/readme_sync.py check` 校验它是否仍与源码一致。"
    )
    lines.append("")
    lines += md_table(["统计项", "数值"], [
        ["源码指纹", "`%s`" % inv.fingerprint],
        ["纳入文件", str(len(inv.paths))],
        ["源码总行数", str(inv.total_lines)],
    ])
    lines.append("")
    lines.append("#### 版本事实")
    lines.append("")
    lines += md_table(
        ["事实", "源码位置", "当前值"],
        [[label, src, "`%s`" % value] for label, src, value in extract_facts()],
    )
    lines.append("")
    lines.append("#### 分组统计")
    lines.append("")
    overview = []
    for area in AREA_ORDER:
        ps = groups[area]
        if not ps:
            continue
        area_lines = sum(inv.stats[p][1] or 0 for p in ps)
        only_binary = all(inv.stats[p][1] is None for p in ps)
        overview.append([
            AREA_LABEL[area],
            str(len(ps)),
            "—" if only_binary else str(area_lines),
        ])
    overview.append(["合计", str(len(inv.paths)), str(inv.total_lines)])
    lines += md_table(["分组", "文件数", "行数"], overview)
    lines.append("")

    for area in DETAILED_AREAS:
        ps = groups[area]
        if not ps:
            continue
        area_lines = sum(inv.stats[p][1] or 0 for p in ps)
        lines.append("#### %s（%d 个 / %d 行）" % (AREA_LABEL[area], len(ps), area_lines))
        lines.append("")
        lines += md_table(
            ["文件", "行数"],
            [["`%s`" % p, str(inv.stats[p][1])] for p in ps],
        )
        lines.append("")

    lines.append(END)
    return "\n".join(lines)


# ----------------------------------------------------------------- 读写 README

def marker_span(lines):
    """按「整行等于标记」定位区块，返回 (起始行, 结束行)；没有则返回 None。

    只能整行匹配：README 正文会在行内引用这两个标记的写法，
    按子串去找会切进正文中间。
    """
    start = None
    for i, line in enumerate(lines):
        if line.strip() == START:
            start = i
            break
    if start is None:
        return None
    for j in range(start + 1, len(lines)):
        if lines[j].strip() == END:
            return (start, j)
    return None


def extract_block(text: str):
    """取出 README 里从 START 到 END 的整段（含两个标记）；没有则返回 None。"""
    lines = text.split("\n")
    span = marker_span(lines)
    if span is None:
        return None
    start, end = span
    return "\n".join(lines[start:end + 1])


def strip_block(text: str) -> str:
    lines = text.split("\n")
    span = marker_span(lines)
    if span is None:
        return text
    start, end = span
    return "\n".join(lines[:start] + lines[end + 1:])


def block_diff(old: str, new: str, max_lines: int = 60):
    diff = list(difflib.unified_diff(
        old.splitlines(), new.splitlines(),
        fromfile="README.md（当前区块）", tofile="README.md（源码生成）",
        lineterm="", n=0,
    ))
    if len(diff) > max_lines:
        diff = diff[:max_lines] + ["… 差异过长，已截断（共 %d 行）" % len(diff)]
    return diff


def cmd_sync(quiet: bool) -> int:
    text = README.read_text(encoding="utf-8")
    block = build_block()
    lines = text.split("\n")
    span = marker_span(lines)

    if span is not None:
        start, end = span
        current = "\n".join(lines[start:end + 1])
        if current.strip() == block.strip():
            if not quiet:
                inv = scan()
                print("✓ README 源码同步区块已是最新：指纹 %s，%d 个文件 / %d 行"
                      % (inv.fingerprint, len(inv.paths), inv.total_lines))
            return 0
        new_lines = lines[:start] + block.split("\n") + lines[end + 1:]
        old_for_diff = current
    else:
        idx = next((i for i, l in enumerate(lines) if l.strip() == ANCHOR), None)
        if idx is None:
            new_lines = lines + [""] + block.split("\n") + [""]
        else:
            new_lines = lines[:idx] + block.split("\n") + [""] + lines[idx:]
        old_for_diff = ""

    README.write_text("\n".join(new_lines), encoding="utf-8")
    if not quiet:
        if old_for_diff:
            print("\n".join(block_diff(old_for_diff, block)))
            print()
            print("✓ README.md 的源码同步区块已刷新")
        else:
            print("✓ README.md 里插入源码同步区块（%d 行）" % len(block.splitlines()))
    return 0


def cmd_check(quiet: bool) -> int:
    inv = scan()
    block = build_block(inv)
    text = README.read_text(encoding="utf-8")

    problems = []
    current = extract_block(text)
    if current is None:
        problems.append("README.md 里没有 readme-sync 区块")
    elif current.strip() != block.strip():
        problems.append("「源码清单（自动同步）」区块与当前源码不一致")

    body = strip_block(text)
    for label, src, value in extract_facts():
        if value not in body:
            problems.append("README 正文没有引用当前%s `%s`（源码 %s）" % (label, value, src))

    if not problems:
        if not quiet:
            print("✓ README 源码同步校验通过：指纹 %s，%d 个文件 / %d 行"
                  % (inv.fingerprint, len(inv.paths), inv.total_lines))
        return 0

    print("✗ README 源码同步校验未通过（源码指纹 %s，%d 个文件 / %d 行）："
          % (inv.fingerprint, len(inv.paths), inv.total_lines), file=sys.stderr)
    for item in problems:
        print("  · " + item, file=sys.stderr)
    if current is not None and current.strip() != block.strip():
        print("", file=sys.stderr)
        print("\n".join(block_diff(current, block)), file=sys.stderr)
    print("", file=sys.stderr)
    print("修复：python3 tools/readme_sync.py sync", file=sys.stderr)
    return 1


def cmd_diff() -> int:
    inv = scan()
    block = build_block(inv)
    text = README.read_text(encoding="utf-8")
    current = extract_block(text)
    if current is None:
        print("README.md 里没有 readme-sync 区块；sync 会把它插到「%s」之前。" % ANCHOR)
        return 1
    if current.strip() == block.strip():
        print("一致：指纹 %s，%d 个文件 / %d 行"
              % (inv.fingerprint, len(inv.paths), inv.total_lines))
        return 0
    print("\n".join(block_diff(current, block)))
    return 1


# ----------------------------------------------------------------- 提交钩子

def hook_path() -> Path:
    cp = subprocess.run(
        ["git", "-C", str(ROOT), "rev-parse", "--git-dir"],
        capture_output=True, text=True,
    )
    git_dir = Path(cp.stdout.strip())
    if not cp.returncode == 0 or not git_dir.is_absolute():
        git_dir = ROOT / (git_dir if cp.returncode == 0 else ".git")
    return git_dir / "hooks" / "pre-commit"


def cmd_hook() -> int:
    path = hook_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        content = path.read_text(encoding="utf-8", errors="replace")
        if HOOK_MARK not in content:
            print("已存在不是本工具安装的 pre-commit，未覆盖：%s" % path, file=sys.stderr)
            print("请自行把 tools/readme_sync.py check 接进该钩子。", file=sys.stderr)
            return 1
    path.write_text(HOOK_BODY, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    print("✓ 已安装 %s（提交前自动同步 README 源码区块）" % path)
    return 0


def cmd_unhook() -> int:
    path = hook_path()
    if not path.exists():
        print("没有 pre-commit，无需卸载")
        return 0
    content = path.read_text(encoding="utf-8", errors="replace")
    if HOOK_MARK not in content:
        print("现有 pre-commit 不是本工具安装的，保持原样：%s" % path, file=sys.stderr)
        return 1
    path.unlink()
    print("✓ 已卸载 %s" % path)
    return 0


# ----------------------------------------------------------------- 入口

USAGE = """用法：
  python3 tools/readme_sync.py sync     重新生成 README.md 的「源码清单（自动同步）」区块
  python3 tools/readme_sync.py check    校验区块与源码一致（不一致退出码 1）
  python3 tools/readme_sync.py diff     打印区块差异，不写文件
  python3 tools/readme_sync.py hook     安装 .git/hooks/pre-commit（提交前自动 sync）
  python3 tools/readme_sync.py unhook   卸载上面安装的 hook
通用开关：--quiet 只报错误"""


def main(argv) -> int:
    args = list(argv)
    quiet = "--quiet" in args
    args = [a for a in args if not a.startswith("--")]
    cmd = args[0] if args else "sync"

    if cmd in ("-h", "help", "--help"):
        print(USAGE)
        return 0
    if cmd == "sync":
        return cmd_sync(quiet)
    if cmd == "check":
        return cmd_check(quiet)
    if cmd == "diff":
        return cmd_diff()
    if cmd == "hook":
        return cmd_hook()
    if cmd == "unhook":
        return cmd_unhook()
    print("未知子命令：%s\n%s" % (cmd, USAGE), file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
