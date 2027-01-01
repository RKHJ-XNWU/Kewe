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
| 7 | 静态 HTML 文案（文本节点和可翻译属性） | 缺少日语源词条即失败 |
| 8 | 同语种同文件重复键 | 有即失败 |

### 覆盖边界

第 6 项只审计**字面量**键（`dscT('…')` / `I18N.t('…')` / `I18N.tExact('…')`）。
传变量、模板字符串、字符串拼接的调用点无法静态求出键值，脚本会在输出里报出
「非字面量 N 个不可静态审计」，不把它们算进覆盖也不假装通过。
第 7 项检查 HTML 中的静态 CJK 文案及 `title`、`placeholder`、`aria-label`、
`alt` 等可翻译属性；动态 JavaScript 文案仍由第 6 项和对应组件的语言表负责。

### 新增词条的规矩

1. 先在 `i18n/locales/ja.js` 或 `ja-extra.js` 里加日语源文（行格式 `原文|译文`）。
2. 同一次提交里，把 `zh / en / ko / ru / fr` 五个 `-extra.js` 的对应行补齐。
3. 跑一遍 `python3 tools/i18n_audit.py`，退出码为 0 再提交。

含 `|` 或换行的原文无法用行格式表达，放进 `fixes.js` 的对象形式。

## gen_img_placeholder.py —— 图片加载失败占位图生成

聊天正文的 `<img>` 加载失败时，`deepseek-chat.js` 的 `dscImgFallback()` 会把 `src` 换成这里生成的占位图
（`/img/img-placeholder-<lang>[-dark].svg`，浅色 6 张 + 深色 6 张）。

### 产物

| 文件 | 说明 |
| --- | --- |
| `img/img-placeholder-<lang>.svg` | 浅色占位卡（480×270） |
| `img/img-placeholder-<lang>-dark.svg` | 深色占位卡（480×270） |

`lang` ∈ `zh / en / ja / ko / ru / fr`，与 `i18n/locales/dsc-doubao.js` 的「图片加载失败」六语译文一致。
卡片内容：相片图标 + 红色失败徽标 + 语种文案 + `IMAGE UNAVAILABLE` 副标；纯手工拼的 SVG，无外部依赖。

### 用法

```bash
python3 tools/gen_img_placeholder.py            # 生成（覆盖）12 张到 <repo>/img/
python3 tools/gen_img_placeholder.py --check    # 校验磁盘文件与生成结果逐字节一致（不一致退出码 1）
python3 tools/gen_img_placeholder.py --out DIR  # 输出到别的目录
```

改文案 / 改配色只需改脚本里的 `LABELS` / `THEMES`，再跑一次生成器；**不要手改 `img/*.svg`**，
否则 `--check` 会报不一致。
