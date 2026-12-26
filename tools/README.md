# tools/ —— 项目自检脚本

## i18n_audit.py —— 六语词条审计

i18n 核心（`i18n/i18n.js` 的 `translateCore`）有一条「片段替换」兜底：字典里查不到整句时，
会把句中命中的短标签片段逐段替换，结果就是中英日混排（例如
`Built-in web searchをEnabled化した後…`）。

这条路径只在**缺词条**时才会被触发。所以把关点不是运行时，而是提交前：
只要保证「代码里用到的每个键，六种语言都有」，片段替换就不会因为缺词而启用。

### 用法

```bash
python3 tools/i18n_audit.py            # 全量审计，失败退出码 1
python3 tools/i18n_audit.py --quiet    # 只输出结论
python3 tools/i18n_audit.py --fix-hint # 缺口附带修补提示
```

### 审计项

| 序号 | 项目 | 判定 |
| --- | --- | --- |
| 1 | 各语种词条数 | 打印 |
| 2 | 键集合对称性（基准 ja） | 缺或多即失败 |
| 3 | 假名键未译（非 ja 语种译文仍等于日语原文） | 有即失败 |
| 4 | 空译文 | 有即失败 |
| 5 | 占位符 `{n}` 一致性 | 不一致即失败 |
| 6 | 代码实际调用键覆盖 | 有缺口即失败 |
| 7 | 同语种同文件重复键 | 有即失败 |

### 覆盖边界

第 6 项只审计**字面量**键（`dscT('…')` / `I18N.t('…')` / `I18N.tExact('…')`）。
传变量、模板字符串、字符串拼接的调用点无法静态求出键值，脚本会在输出里报出
「非字面量 N 个不可静态审计」，不把它们算进覆盖也不假装通过。

### 新增词条的规矩

1. 先在 `i18n/locales/ja.js` 或 `ja-extra.js` 里加日语源文（行格式 `原文|译文`）。
2. 同一次提交里，把 `zh / en / ko / ru / fr` 五个 `-extra.js` 的对应行补齐。
3. 跑一遍 `python3 tools/i18n_audit.py`，退出码为 0 再提交。

含 `|` 或换行的原文无法用行格式表达，放进 `fixes.js` 的对象形式。


## readme_sync.py —— README 源码同步

README.md 里有一段「源码清单（自动同步）」区块，夹在 `<!-- readme-sync:start -->`
与 `<!-- readme-sync:end -->` 之间，内容由当前工作区源码现算：文件清单、逐文件行数、
源码指纹和三条版本事实。源码一变而区块没重算，`check` 就返回退出码 1。

### 用法

```bash
python3 tools/readme_sync.py sync     # 重新生成区块并写回 README.md（缺区块时插到「## GitHub 仓库 About 建议」之前）
python3 tools/readme_sync.py check    # 只校验：一致退出码 0，不一致退出码 1 并打印区块差异
python3 tools/readme_sync.py diff     # 只打印差异，不写文件
python3 tools/readme_sync.py hook     # 安装 .git/hooks/pre-commit：提交前自动 sync + git add README.md
python3 tools/readme_sync.py unhook   # 卸载上面装的钩子（只删带 kewe-readme-sync-hook 标记的文件）
```

### 口径

| 项目 | 规则 |
| --- | --- |
| 文件范围 | `git ls-files --cached --others --exclude-standard`：已跟踪 + 未跟踪但没被 .gitignore 忽略的文件 |
| 排除 | `README.md` 自身（区块由它承载）、`data/`、`app`、`pubspec.lock` 等 .gitignore 项 |
| 源码指纹 | 纳入文件按路径排序后 `sha256(路径 + 内容 sha256)` 的前 16 位 |
| 行数 | 按 `\n` 计数，末行无换行也计 1 行；二进制（png 等）不计行数 |
| 版本事实 | `pubspec.yaml` `version:`、`bin/main.dart` `kAppVersion`、`lib/src/globals.dart` `PORT` |

### 什么时候必须跑

- 增删 `lib/src`、`test/`、前端 js/css、`i18n/`、`tools/`、`tool/`、根目录脚本之后。
- 改 `pubspec.yaml` 版本号、`bin/main.dart` 的 `kAppVersion`、`globals.dart` 的 `PORT` 之后。
- 装了 pre-commit 钩子则不用记：`sync` 会在提交前自动跑，`check` 在 GitHub Actions 里跑。
