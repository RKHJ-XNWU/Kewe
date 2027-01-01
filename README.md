# Kewe（聚维）

<p align="center">
  <img alt="Dart 3.x" src="https://img.shields.io/badge/Dart-3.x-0175C2?style=for-the-badge&logo=dart&logoColor=white">
  <img alt="Termux" src="https://img.shields.io/badge/Termux-Android-000000?style=for-the-badge&logo=android&logoColor=white">
  <img alt="0 Pub deps" src="https://img.shields.io/badge/Pub-0%20deps-success?style=for-the-badge">
</p>

Kewe 是一个以 Android Termux 为主要运行环境的本地大模型工作台。后端使用 Dart，前端使用原生 HTML、CSS 与 JavaScript；会话、配置和文件默认保存在本机，无需单独部署数据库或前端构建工具。

当前版本：`pubspec.yaml` 声明 `2.1.0`，服务端 `kAppVersion` 为 `2.1.0-dart`，默认监听端口 `9999`。

> **⚠️ 只在本机或个人局域网内使用，不要上云。** Kewe 的账号、备份与恢复接口是按「单机、单人」场景设计的：`POST /api/auth/register` 默认开放，既没有邀请码也没有频率限制；登录后 `GET /api/backup` 会把整个 `data/` 目录打包下载——里面是所有账号的**明文**聊天记录与上传文件（旧版 `KWENC1:` 密文会在首次登录时迁移成明文），外加 `data/auth/master.key` 与加密的会话表。聊天内容不需要解密就能读，`master.key` 的作用是可以伪造任意账号的登录态。**不要部署到云服务器，不要做公网端口映射或内网穿透，不要挂在反向代理后面暴露。** 确需公网访问时，先按「安全说明」里的加固清单逐项处理。

> 重要提醒：首次运行时务必把 Kewe 目录改成 `kewe`（区分大小写），然后运行 `chmod +x kewe/st.py`，再运行 `./kewe/st.py` 启动。`st.py` 只做编译与进程管理，等价于 `dart compile exe bin/main.dart -o app` 后运行 `./app`。安装依赖和工具前，请完整阅读本文档。

当前可用模型通道为 **DeepSeek（ds）** 与 **豆包 / 火山方舟（db）**。历史中转站通道（st / relay）已停用：`lib/src/relay.dart` 里 `RELAY_DISABLED = true`，`/api/relay/*` 一律返回 403；设置页仍保留该标签，但只能看到停用说明，无法再读写端点或 Key。本文不提供其使用方法。

### 密钥与抓取能力边界

- **火山引擎 / 方舟 API Key** 用于调用火山引擎提供的方舟服务（例如豆包视频理解、视频生成等）；它不是 DeepSeek API Key，也不能代替 TOS 对象存储凭据。
- **DeepSeek API Key** 保存在 `$DSH_BASE/data/deepseek_chat/ds_chat_config.sts`（加密配置），只用于 DeepSeek 服务请求。DeepSeek 配置加密主密钥优先读取 `DS_MASTER_KEY`，未设置时使用 `$DSH_BASE/data/deepseek_chat/ds_master.key`；请备份并妥善保护该文件。
- **TOS AccessKey、SecretKey 与可选 STS Security Token** 是独立的对象存储凭据，不是上面两种服务 API Key。TOS 管理页保存的凭据存放在 `$DSH_BASE/data/deepseek_chat/doubao_video_ark.json`，字段使用 DeepSeek 配置加密主密钥加密，也就是说使用的是ds_master.key。
- 工具模式中的 `fetch` 网页全文抓取目前使用 **DeepSeek 官方抓取工具**，豆包维度也支持调用；要取得网页全文，必须配置 DeepSeek API Key。豆包原生搜索不是全文抓取：缺少 DeepSeek Key 时，豆包维度最多回退为搜索摘要（需另配豆包搜索 Key），当前没有豆包网页全文抓取接入能力，因为技术上就不支持我接入豆包抓取的能力。

## Seedance 2.6 视频生成

在聊天界面的「⋯」菜单中选择「豆包で動画生成」，可将文本与多张参考图片、多个视频和音频片段组合输入，也可混用本地文件与公开 HTTPS URL（每行填写一条，并以 `image:`、`video:` 或 `audio:` 标记类型）。本地参考视频单个不超过 200MB（仅 mp4、mov）；图片单张须小于 30MB、音频单段不超过 15MB；图片与音频合计的整个请求体不超过 64MB（Base64 会使体积膨胀约 1/3，素材较多或较大时请改用公网 HTTPS URL）。结果继续通过 `/api/doubao/video` 创建任务、`/api/doubao/video/status` 轮询，并保存到 Kewe 文件库。

参考素材上限按模型区分：Seedance 2.6 Flash、2.5-flash 为 10 张图片、5 个视频、5 段音频；普通 Seedance 2.6 / 2.5 为 30 张图片、10 个视频、10 段音频；2.0 为 9 张、3 个、3 段。2.6 / 2.5 的生成时长为 2–30 秒，2.0 为 2–15 秒；2.0 使用音频参考时还必须提供图片或视频。图片规格：格式 jpeg、png、webp、bmp、tiff、gif（Seedance 2.0 及以上另支持 heic、heif），单张须小于 30MB，宽高均需在 300–6000px 之间，宽高比（宽/高）需在 0.4–2.5 之间；图生视频首帧限 1 张、首尾帧限 2 张，全模态参考生视频按上述模型张数上限。音频规格：格式 wav、mp3，单段不超过 15MB；2.6 / 2.5 单段 2–30 秒且总时长不超过 30 秒，2.0 单段 2–15 秒且总时长不超过 15 秒。视频规格：格式 mp4、mov，单个不超过 200MB；2.6 / 2.5 每段 2–30 秒且合计不超过 30 秒，2.0 每段 2–15 秒且合计不超过 15 秒。图片与音频共用的整个请求体上限为 64MB（Base64 会使体积膨胀约 1/3，多个素材叠加后超限仍会被拒，此时请改用公网 HTTPS URL 或素材 ID 传入）。后端 `dbCreateVideoTask` 与页面会校验本地文件的上述规格（格式、大小、图片宽高与宽高比、音频与视频时长、64MB 请求体）；HTTPS URL 的媒体规格由方舟服务执行。

默认视频模型 ID 为 `doubao-seedance-2-6-261215`，也可在豆包设置中切换到 `doubao-seedance-2-6-flash-261215`（Seedance 2.6 Flash）。请在方舟控制台确认账号已开通对应模型及地域，并配置有效的 Ark API Key。方舟异步生成会受模型可用性、输入媒体规格、内容审核、额度、网络和上游服务状态影响；Kewe 会报告上游错误，无法保证每个请求都生成成功。

## 最新源码同步（2026-12-31 · 图片缓存清理只清过期条目：7 天没访问才算过期，没过期的一张不删）

### 清理图片缓存改为「只清过期」—— 10% / 20% / 50% / 75% / 100% 与自定义比例都一样

- 规则（用户 2026-12-31）：用户清理缓存时，只清理过期的图片，没过期的不要清理；对任何比例（10 / 20 / 50 / 75 / 100 与自定义 1~100）都有效；没有可清理的就不清理，并触发提示文案「没有可清理的图片」；六语文案同步。
- 过期的定义：`search_image_cache/<hash>.url` 的 mtime（`_touchSearchImageEntry` 每次出图 / 304 都会刷新 = 上次访问时间）距今 ≥ `_searchImageEntryTtl`（7 天，与上游临时直链「7 天过期」对齐）才算过期。
- 后端 `lib/src/doubao_search.dart`：
  - 新增 `_searchImageEntryTtl = Duration(days: 7)`；`_touchSearchImageEntry()` 注释改为「mtime = 上次访问时间，超过 7 天算过期」。
  - `handleDbSearchImageCacheClear()`：先按 mtime 把登记条目分成「过期」与「未过期」两组。`expiredTotal == 0` → 一条都不删，直接返回 200 `{"ok":true,"nothingToClear":true,"expiredTotal":0,"freshTotal":N,"removed":{全 0},"remaining":原条目数}`；`expiredTotal > 0` → 只在过期条目里按 mtime 从旧到新删 `ceil(过期条数 × percent / 100)` 条，未过期条目一张都不动。
  - 响应新增 `expiredTotal` / `freshTotal` / `nothingToClear` 三个字段，原有字段（`ok` / `percent` / `entryTotal` / `removed` / `freedBytes` / `memoryEvicted` / `failed` / `remaining` / `remainingEntries`）全部保留。
  - 日志：有删除时 `🗑️ 清理过期搜索图片登记 10%：过期 3 条（共 8 条）、删除 1 条、释放 X 字节、内存踢出 Y 条、剩余 Z 条`；没有过期时 `🗑️ 清理搜索图片登记表 10%：没有过期条目（共 8 条，未过期 8 条），不清理`。
- 前端 `deepseek-chat.js` `dscRunImgCacheClear()`：
  - 返回 `nothingToClear: true`（或 `removed === 0`）→ 不删任何东西、不重刷页面已渲染图片（`dscReloadRenderedSearchImages()` 不调用），toast「没有可清理的图片」（`dscT('消去できる画像はありません')`），状态行同步，关闭弹窗。
  - 清理成功 → toast「✅ 已清理过期的图片缓存：{0}% → 删除过期登记 {1}/{2} 条」（{1}=本次删除数，{2}=过期总数），随后照旧重刷已渲染图片。
  - 弹窗说明改为「期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。…」。
- 六语文案 `i18n/locales/dsc-doubao.js`（zh / ja / en / ko / ru / fr 各 4 条同步）：
  - 新增 `消去できる画像はありません`（zh：没有可清理的图片）；原 `画像キャッシュは空です` 一行原位替换为此键。
  - 改写弹窗说明、成功提示（`✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除`）、`#dscImgCacheNote` 注记。
- `index.html`：`#dscImgCacheNote` 文案改为「割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。」；`i18n/locales/dsc-doubao.js` / `deepseek-chat.js` 版本号 → `?v=20261231-expcache1`。
- 验证：`dart analyze lib/src/doubao_search.dart` → `No issues found!`；`node --check deepseek-chat.js`、`node --check i18n/locales/dsc-doubao.js` 通过；`python3 tools/i18n_audit.py` 全部通过（0 项失败，233 个字面量键 0 缺口）；Node 假 DOM 行为测试 22 项全 PASS（nothingToClear → toast「没有可清理的图片」且不重刷；成功 1/3 提示；HTTP 500 失败提示；六语键与占位符）。未编译、未重启服务器（按项目铁律，源码改动待下次构建 / 重启后生效）。

## 最新源码同步（2026-12-29 · DeepSeek 维度图片搜索：10～50 条智能变化，模型自主决定条数与补充搜索）

### DeepSeek 图搜图 / 文搜图单次最多 50 条、最少 10 条；条数由随机函数与模型共同决定

- 规则（用户 2026-12-29）：DeepSeek 维度的 DeepSeek API 图片搜索（图搜图 `image_to_image` / 文搜图 `text_to_image`）最大 50 条、最低不得低于 10 条；条数不再固定，由函数计算随机数，模型自己决定这次搜多少张；模型有完全自主权判断要不要补充搜索；用户说「帮我找几张」时最终只展示几张（一般个位数），但检索不得少于 10 条，避免漏结果。
- 后端（`lib/src/deepseek_api.dart`）：
  - 新增 `dsImageSearchCountMin = 10`，`dsImageSearchCountMax` 30 → 50，删除固定默认值 `dsImageSearchCountDef = 30`。
  - 新增 `dsImageSearchCountAuto()`：`10 + randInt(50 - 10 + 1)`，每次调用在 10～50 之间随机取一个条数。
  - `deepseekOfficialImageSearch()`：`count` 默认参数 30 → 0（0 = 未指定，走随机函数）；`c <= 0 → dsImageSearchCountAuto()`，`c < 10 → 10`，`c > 50 → 50`（模型传小于 10 会被抬到 10，传大于 50 会被封顶 50）。
  - `deepseekImageSearchContext()`：`maxHits` 默认随 `dsImageSearchCountMax` 变为 50，图片总数封顶 50 张；上下文新增两段指令 —— 【检索条数 · 自主权】（10～50 由模型决定、不填随机）与【补充搜索 · 自主权】（结果不准可再调 web_search 换关键词补充，同样不少于 10 条；够用就作答）。
- 后端（`lib/src/tools.dart`）：`web_search` 工具描述新增【图片条数 · 自己决定】与【补充搜索 · 自己判断】两段；`count` 参数说明改为「文搜文 1-50；图片检索（DeepSeek 维度）10-50，由模型自主决定，不填随机取 10-50」；DeepSeek 图片检索分支 `imgCount` 由 `countArg > 0 ? countArg : dsImageSearchCountAuto()` 得到并夹在 10～50，日志打印 `count=N（模型指定 / 随机函数）`。
- 后端（`lib/src/chat_send.dart`）：自动图搜分支 `count: dsImageSearchCountDef`（固定 30）→ `count: dsImageSearchCountAuto()`（10～50 随机），日志追加 `count=N`。
- 验证：`dart analyze lib/src/deepseek_api.dart lib/src/tools.dart lib/src/chat_send.dart` → `No issues found!`；`grep dsImageSearchCountDef` 无残留引用。未编译、未重启服务器（按项目铁律，源码改动待下次构建 / 重启后生效）。

## 最新源码同步（2026-12-28 · 后台生成文案六语同步 + 永不自动清理 + 百分比按钮重做）

### 1. 「バックグラウンド生成がまだ実行中です。完了をお待ちください」等 4 条 UI 文案补齐六语

- 现象（用户指出）：中文界面仍弹日语「🧵 バックグラウンド生成がまだ実行中です。完了をお待ちください」。根因：`deepseek-chat.js` 的 3 条后台生成文案在六语词典里一条都没有（`toast()` 自己会走 `dscT()`，但查不到整句就落到片段替换，输出中英日混排）。
- 新增 `i18n/locales/dsc-bgjob.js`（六语 × 4 条），`index.html` 加 `<script src="i18n/locales/dsc-bgjob.js?v=20261228-bgjob1"></script>`：
  - `🧵 バックグラウンド生成がまだ実行中です。完了をお待ちください`
  - `✅ バックグラウンド生成が完了しました：# 字`（`#` 数字归一化键，对应 `deepseek-chat.js:3871` 的字符串拼接 toast）
  - `🧵 バックグラウンド生成中… {0} 字（画面を閉じても続きます）`（`deepseek-chat.js:3885` 改成 `dscT(..., j.chars || 0)`，数字交给 `{0}` 插值）
  - `動画は最大 2GB までアップロードできます`（`ds-files.js:291` 漏译，一并补）
- 词典 `i18n/locales/dsc-doubao.js` 与 `index.html` 的 `#dscImgCacheNote` 同步改写成「不会自动清理（只有按按钮才删）」，六语各 1 条。
- 校验：`python3 tools/i18n_audit.py` 0 失败（233 个字面量键 0 缺口）；Chromium 无头 6 语 × 412 / 360px 实测：4 条 `I18N.t` 输出全译、弹窗标题 / 说明 / 按钮 / 占位符 / `#dscImgCacheNote` 在 zh/en/ko/ru/fr 下无假名残留，所有元素 `scrollWidth <= clientWidth`（无截断），5 个百分比按钮 `rows=1`。

### 2. 自动清理缓存 → 永不清理

- `lib/src/doubao_search.dart`：整段删除 `_maybePruneSearchImageRegistry()`（原逻辑：登记超过 4000 条时按 mtime 从旧到新删到 2000 条）与 `_lastRegistryPruneAt`；`dbSearchImageStablePath()` / `handleDbSearchImage()` 里的调用一并去掉 —— 登记表无上限，只有用户手动 `POST /api/doubao/search/image/clear` 才会减少。
- `_purgeLegacyImageBins()` 只在手动清理路径（`handleDbSearchImageCacheClear()`）里跑：登记地址、取图不再自动删任何 `.bin`。
- 内存缓存 `_imageCache` 到 64 条 / 48MB 不再 `_imageCache.clear()`（整表清空 = 自动清理）；改成「满了不新增、已有条目原样保留」，并打日志 `📦 图片内存缓存已满…`。`_imageCache` 只在进程内存里，进程重启即空；磁盘登记表一条都不会被自动删。

### 3. 百分比清理弹窗：5 个百分比都做成按钮，一行排满，带比例填充

- `deepseek-chat.js` `dscOpenImgCacheDialog()`（10647 行起）：5 个按钮由 `dsc-btn ghost`（透明字，看着像纯文本）改成 `dsc-btn dsc-imgcache-pct`，100% 加 `is-all`，每个按钮带 `style="--fill:10%"…`、`title` / `aria-label`（`10% · 割合で消去`），外层 `role="group"`。
- `deepseek-chat.css`：`.dsc-imgcache-pcts` 由 `flex-wrap` 改 `grid-template-columns: repeat(5, minmax(0, 1fr))` —— 5 个按钮一整行等宽，100% 不再掉到第二行孤零零；按钮有边框 + 底色，`linear-gradient(..., var(--fill) ...)` 让填充按比例从左往右长（10% 淡靛蓝 → 100% 红）；`:hover` / `:active` 有反馈；`@media (max-width: 380px)` 缩字号与内距。
- `.dsc-imgcache-custom` 加 `flex-wrap: wrap`、输入框 `flex: 1 1 110px; min-width: 96px`（强语种按钮变宽时换行，360px 下输入框不再被压成 66px）；按钮 `flex: 0 0 auto; max-width: 100%`。
- 实测（Chromium 412 / 360 × 6 语）：5 个按钮同一行（y 相同），每个按钮 / 提交按钮 / 说明文字均不溢出；360px 下 en/fr/ru 的自定义行自动换行，输入框 265px。

### 4. 版本号

- `index.html`：`deepseek-chat.css` / `deepseek-chat.js` / `i18n/locales/dsc-doubao.js` → `?v=20261228-bgjob1`；新增 `i18n/locales/dsc-bgjob.js?v=20261228-bgjob1`。
- `dart analyze lib/src/doubao_search.dart` → `No issues found!`；`node --check deepseek-chat.js` / `i18n/locales/dsc-doubao.js` / `i18n/locales/dsc-bgjob.js` 通过。未编译、未重启服务器（按项目铁律，源码改动待下次构建 / 重启后生效）。

## 最新源码同步（2026-12-28 · 搜索图片：不落盘字节的短链登记表 + 百分比清理 + Anthropic 门禁）

### 1. 不再把图片字节下载到本地：只留「短链哈希 ↔ 原始 URL」登记表

- 后端 `lib/src/doubao_search.dart`：删除 `_writeSearchImageDisk()` / `_readSearchImageDisk()` / `_pruneSearchImageDisk()` 三个函数与 `_searchImageDiskFile()`；`_fetchSearchImage()` 不再读、不再写 `<hash>.bin`（原先 400 张 / 300MB 的磁盘字节缓存整套取消）。留着的是进程内存里 64 条 / 48MB / 6 小时的短期缓存（只防同一次页面加载重复回源，进程重启即清空）。
- 新增 `_purgeLegacyImageBins()`：某个账号目录第一次被访问时（`dbSearchImageStablePath()` 登记、`handleDbSearchImage()` 取图、`handleDbSearchImageCacheClear()` 清理三处入口都会调），把旧版本遗留的 `<hash>.bin` 全部删掉并打日志；`_legacyBinPurgedDirs` 记住已扫过的目录，后续请求不再扫目录。
- 双向映射（查表）：hash → 原始地址 = `<hash>.url` 文件内容（一行 URL，一个 hash 一个文件）；原始地址 → hash = `_searchImageHash(url)`（sha256 前 8 字节 = 16 位 hex，纯函数）。两个方向互为反函数：同一地址永远同一个 hash，同一 hash 永远同一个地址。
- 新增 `_touchSearchImageEntry(hash)`：每次 304 / 200 出图都刷新 `<hash>.url` 的 mtime —— 百分比清理按 mtime 从旧到新删（最久没人看的最先删）。
- 新增 `_maybePruneSearchImageRegistry()`：登记条目超过 4000 条时按 mtime 从旧到新删到 2000 条（10 分钟最多扫一次；沿用旧版 4000 条上限）。

### 2. `POST /api/doubao/search/image/clear` 支持按百分比清理

- 参数 `percent`：query `?percent=20` 优先，其次 JSON body `{"percent":20}`，1~100 整数；省略 = 100（= 全删，与旧行为一致）。非法值 → 400「percent 必须是 1~100 的整数」。
- 语义：把 `search_image_cache/<hash>.url` 按 mtime 从旧到新排序，删掉 `ceil(条目数 × percent / 100)` 条。被删条目的 `?h=` 短链立刻查到不到 → 400「图片地址无效或已失效」；重新搜到同一张图会重新登记（同一个 hash），短链又能用。同时把进程内存里对应 hash 的条目踢掉。
- 返回：`{"ok":true,"percent":20,"entryTotal":N,"removed":{"entries":n,"images":0,"urls":n,"other":0,"total":n},"freedBytes":X,"memoryEvicted":Y,"failed":0,"remaining":R,"remainingEntries":R}`（`entryTotal` = 清理前条目数，`remaining` = 清理后剩余条目数）。
- 前端 `deepseek-chat.js`：`dscOpenImgCacheDialog()` 改成百分比弹窗 —— 10% / 20% / 50% / 75% / 100% 五个按钮 + 自定义输入（1~100 整数）+「割合で消去」；`dscRunImgCacheClear(percent)` 改为 `POST` JSON body `{"percent":N}`，成功提示「✅ 画像キャッシュを消去しました：{0}% → 登録 {1}/{2} 件を削除」；非法输入 toast「割合は 1〜100 の整数で入力してください」。
- 样式 `deepseek-chat.css`：新增 `.dsc-imgcache-pcts` / `.dsc-imgcache-custom` / `.dsc-imgcache-input`。
- 六语文案 `i18n/locales/dsc-doubao.js`：说明文案改为「登记表、不保存图片本身」，新增 5 个键（弹窗说明 / 割合（1〜100）/ 割合で消去 / 非法输入 / 成功提示），六语齐全。
- `index.html`：`#dscImgCacheNote` 文案同步改为登记表说明；`deepseek-chat.css` / `deepseek-chat.js` / `i18n/locales/dsc-doubao.js` / `dsc-settings-acc.js` 版本号 bump 到 `20261228-imgcache3`。

### 3. Anthropic 门禁（MITNC-1.0 第 2 条的技术落地）

- 新文件 `lib/src/anthropic_gate.dart`：`kAnthropicUaMarkers`（anthropic / claude / claudebot / claude-web / claude-user / claude-searchbot / claude-code / anthropic-ai）+ `isAnthropicRequest()`（UA 小写包含判定，另认 `x-anthropic*` / `x-claude*` 自报家门头）→ `replyAnthropicBlocked()` 回 403 JSON；`kRobotsTxt` + `handleRobotsTxt()`：ClaudeBot / Claude-Web / Claude-User / Claude-SearchBot / Claude-Code / anthropic-ai 全部 `Disallow: /`，其余爬虫 `Allow: /`。
- `bin/main.dart`：`dispatch()` 最前面（在一切鉴权与路由之前）加门禁 —— 命中 Anthropic 系 → 403；`/robots.txt` 免登录可读。
- `lib/src/httpsrv.dart`：`corsMiddleware` 统一加响应头 `X-Robots-Tag: noai, noimageai`。

### 4. 验证

- `dart analyze bin/main.dart lib/src/httpsrv.dart lib/src/anthropic_gate.dart lib/src/doubao_search.dart` → `No issues found!`
- `node --check deepseek-chat.js`、`node --check i18n/locales/dsc-doubao.js` 通过。
- `python3 tools/i18n_audit.py --quiet` → 全部通过（0 项失败，232 个字面量键 0 缺口）。
- Node 假 DOM 行为测试 13 项全 PASS（弹窗 5 个百分比按钮 + 自定义输入；点 20% → `POST /api/doubao/search/image/clear` body `{"percent":20}` → success toast；自定义 150 / 1.5 / 空 → error；自定义 37 → body `{"percent":37}`）。
- 未编译、未重启服务器（按项目铁律，源码改动待下次构建 / 重启后生效）。

## 最新源码同步（2026-12-27 · 图片加载失败占位：一行灰字 → 六语 × 明暗的占位图）

### 正文图片挂掉时不再只显示「图片加载失败」文字，改由 `tools/gen_img_placeholder.py` 生成的 SVG 占位卡

- 生成器 `tools/gen_img_placeholder.py`：写出 12 张 480×270 SVG —— `img/img-placeholder-<lang>.svg`（浅色）与 `img/img-placeholder-<lang>-dark.svg`（深色），`lang` 取 `zh / en / ja / ko / ru / fr`。卡片含相片图标 + 红色失败徽标 + 当前语种文案 + `IMAGE UNAVAILABLE` 副标；`--check` 校验磁盘文件与生成结果是否逐字节一致（退出码 1 表示不一致）。
- 前端 `deepseek-chat.js`：新增 `dscImgPlaceholderSrc()`（按 `I18N.getLang()` 选语种，按 `matchMedia('(prefers-color-scheme: dark)')` 选明暗）；`dscImgFallback()` 在「直连原地址重试也失败」后不再插入 `.dsc-md-img-fail` 文字 span，而是把同一个 `<img>` 的 `src` 换成占位图，并清掉 `style` / `data-orig`、把 class 换成 `.dsc-md-img-ph`（脱离点击开灯箱的 `.dsc-md-img` 钩子，避免灯箱去加载已失效的原地址）。`data-ph="1"` 防递归；占位图自己也加载失败时才退回原来的文字 span。
- 样式 `dsc-doubao.css`：`.dsc-md-img-fig` 旁新增 `.dsc-md-img-ph`（`width:100%; max-width:420px; height:auto; border-radius:14px; cursor:default`）。
- 版本号：`index.html` 的 `deepseek-chat.js` → `?v=20261227-imgph1`、`dsc-doubao.css` → `?v=20261227-imgph1`。
- 验证：`python3 tools/gen_img_placeholder.py --check` 通过；`node --check deepseek-chat.js` 通过；Node 假 DOM 行为测试 16 项全 PASS（首挂直连重试 → 再挂换占位图 → 占位图再挂退文字，含 ja/深色与未知语种回退）；Chromium 无头渲染 12 张全出图，文字实测宽度最大 ru 347.5px（画布 480px，未溢出）；`python3 tools/i18n_audit.py --quiet` 通过。未编译、未重启服务器。

## 最新源码同步（2026-12-28 · 图片响应改为协商缓存，浏览器不再用 24 小时强缓存）

### 清空缓存「删了还看得见」的原因：图片响应头 `Cache-Control: public, max-age=86400`

- 原因：`handleDbSearchImage` 原来回 `Cache-Control: public, max-age=86400`（强缓存 24 小时）。图片 URL 是 `?h=<hash>`（hash 由原始地址的 sha256 前 16 位决定，永远不变），24 小时内浏览器对同一张图直接用自己的副本、一次请求都不发；服务端把 `search_image_cache` 删空，它也照样显示。
- 后端 `lib/src/doubao_search.dart`：`Cache-Control` 改为 `private, no-cache, must-revalidate`；200 响应加 `ETag: "<hash>"`；新增 `_etagMatches()`（支持多值与 `W/` 弱校验前缀）解析 `If-None-Match`，命中回 304（不读盘、不出图）。
- 前端 `deepseek-chat.js`：新增 `dscReloadRenderedSearchImages()`，清空成功后把页面上已渲染的 `img.dsc-md-img`（`/api/doubao/search/image` 开头）的 `src` 追加 `&v=<时间戳>` 重新请求 —— 服务端 `.url` 已删，新请求 400 → onerror → 显示「图片加载失败」，清空结果立即可见。
- 版本号：`index.html` 四个资源引用 bump 到 `20261228-imgcache2`。
- 验证：`dart analyze lib/src/doubao_search.dart` → No issues found!；`node --check deepseek-chat.js` 通过。未编译、未重启服务器。

## 最新源码同步（2026-12-28 · 设置 → 缓存：前端一键清空图片缓存）

### 「設定」对话框新增「キャッシュ」标签页，按钮「画像キャッシュを消去」调用同一清空接口

- 前端 `index.html`：設定对话框的 `.dsc-settings-body` 末尾新增 `#dscCacheSec` 区块（`data-acc="cache"`）—— 标题「画像キャッシュ」、说明文字、`#dscImgCacheClearBtn`（画像キャッシュを消去）、状态行 `#dscImgCacheStatus`。
- 前端 `dsc-settings-acc.js`：`TABS` 增加 `{ key: 'cache', src: 'キャッシュ' }`（排在「自動ルーティング」之后、「リレー」之前）；`panelOf('cache')` → `#dscCacheSec`。
- 前端 `deepseek-chat.js`：`dscOpenImgCacheDialog()` 弹二次确认（取消 / 消去する），`dscRunImgCacheClear()` `POST /api/doubao/search/image/clear`（`credentials: same-origin`）；成功 / 空 / 失败三类 toast 与状态行（`.dsc-cache-status ok|err`）。
- 样式 `deepseek-chat.css`：`[data-tab-active="cache"] > [data-tab-key="cache"] { display: block; }`，新增 `.dsc-cache-note` / `.dsc-cache-status`。
- 六语文案（`i18n/locales/dsc-doubao.js`）：`キャッシュ` / `画像キャッシュ` / `画像キャッシュを消去` / 说明 / 确认正文 / `消去する` / 成功・空・失败提示，共 10 个键，六语齐全；`python3 tools/i18n_audit.py --quiet` 全部通过（0 项失败）。
- 验证：chromium 无头 + 本地静态服务器实测（`zh/en/ja/ko/ru/fr`）六语下 tab、标题、说明、按钮文案正确；点 tab 切换 `data-tab-active="cache"` 生效，五个 tab 单行排布；按钮弹确认框并发出 POST（静态服务器返回 501 → 界面显示「⚠️ 清空图片缓存失败（HTTP 501）」，流程走通）。
- 版本号：`index.html` 里 `deepseek-chat.css` / `deepseek-chat.js` / `dsc-settings-acc.js` / `i18n/locales/dsc-doubao.js` 均 bump 到 `20261228-imgcache1`。未编译、未重启服务器（按项目铁律，接口需重建后生效；前端刷新即见入口）。

## 最新源码同步（2026-12-28 · 上传图片即图搜图 / 提到图片即文搜图 / 图搜上限 30）

### 只要上传了图片就无条件图搜图；只要话里提到图就走文搜图；命中尽量多但不超过 30

- 规则（用户 2026-12-28 明确）：① 本轮只要上传了图片（任何格式、任何大小、任何类型），必须触发图搜图并返回结果；② 只要用户话里提到图 / 图片（含「帮我找找图片」「再找一下」这类上下文续问），必须触发文搜图。
- 后端（`lib/src/search_intent.dart`）：
  - `dbSearchModeIntent()` 在 `forced` 之后、**负向门控之前**新增硬分支：`hasImage == true` → 直接 `need=true / mode='visual' / intent='visual_request'`。原来只有命中「相似 / 同款 / 这是哪 / 这张图」或「找一下」才走 visual，带图说「这个角色是谁」会被判成不需要检索。
  - `_imageModeOf()` 改为：`hasImage` 无条件 `visual`；无图时命中 `_imageWords` 或文本里出现单字「图」→ `image`（新增 `_mentionsImageChar()`，先剔掉 试图 / 意图 / 地图 / 蓝图 / 构图 / 图表 / 绘图 / map / chart / diagram 等非图片词）。旧的 `_visualRe` / `_thisImageRe` 门槛正则删除（被硬规则取代）。
  - `SearchContext` 新增 `previousSearchMode`、`previousHadImage`；`dbSearchModeIntent()` 新增 3.5 步上下文续查：上一轮是 image / visual 或上一轮上传过图片时，「再找一下 / 还有吗 / 再来几张 / 换一批」→ `image`。该分支排在「明确要求去找」之前（否则「帮我再找一下」先被 `_searchVerbRe` 的「找一下」判成 web）。
- 后端（`lib/src/chat_send.dart`）：
  - `effectiveWebSearch` 新增 `imageForcedSearch = hasImageAttachment && searchIntent.mode == 'visual'`：上传图片即强制检索，**不再要求「联网搜索」按钮打开**（`webSearch`）。
  - 检索上下文里补 `previousSearchMode` / `previousHadImage`（读上一轮 user 消息的 attachments，用 `dsHasImageAttachment` 判图）。
  - 豆包分支：visual 但拿不到图片字节（读取/压缩失败）→ 退回 `image` 文搜图，不再让整轮空搜；图片检出数取满豆包上限 20 条（`DocCount` 最大 20，已核对官方文档），文本保持 10；`dbSearchContext(sr, maxDocs: 20)`。
  - DeepSeek 分支：图片检索 `count = dsImageSearchCountDef`（30）。
  - 【本轮附带图片】系统提示：本轮图搜已自动执行（`imageSearchInjected`）时改为「结果已附在用户消息，直接作答，别再调 web_search / fetch」。
- 后端（`lib/src/deepseek_api.dart`）：`dsImageSearchCountDef` 10 → 30，新增 `dsImageSearchCountMax = 30` 并把 `count` 封顶从 50 改为 30；`deepseekImageSearchContext()` 的 `maxHits` 默认 8 → 30；上下文里图片总数封顶 30 张。
- 后端（`lib/src/doubao_search.dart`）：`dbSearchModeOfQuery()` 带图即 `visual`；无图时新增单字「图」判定（`_mentionsImageCharDb()`）→ `image`；`/api/doubao/search` 带图没传 mode 时按 `visual`；文搜图 `MaxImageCountPerDoc` 5 → 10（官方上限 10）；`dbSearchContext()` 图片类检索最多展开 20 条、图片总数封顶 30；`dbSearchToolText()` 图片类最多 20 条 / 每条第 10 张图。
- 后端（`lib/src/tools.dart`）：`web_search` 的 `count` 未指定时按类型取默认 —— `image` / `visual` → 20（豆包）/ 30（DeepSeek），`web` → 10。
- 后端（`lib/src/files.dart`）：`dsIsImageMeta()` 扩展名判定扩到 jfif / apng / tif / tiff / svg / ico / jxl / tga / psd / ppm / hdr / exr / dng / cr2 / cr3 / nef / arw / raf / rw2 / orf / raw 等（「任何格式」都算图片）；`dsSniffImageMime()` 补 BMP（`BM`）与 TIFF（`II*\0` / `MM\0*`）字节嗅探。
- 验证：`dart analyze lib/src/search_intent.dart lib/src/chat_send.dart lib/src/deepseek_api.dart lib/src/doubao_search.dart lib/src/tools.dart lib/src/files.dart` → `No issues found!`；`dart analyze lib` 只剩 `lib/src/doubao.dart` 两条与本次无关的历史告警（`deprecated_export_use`、`_parsePodcastSse` 未引用）。未编译、未重启服务器（按项目铁律，源码改动待下次构建/重启生效）。

## 最新源码同步（2026-12-27 · 搜索图片缓存清空 API）

### `POST /api/doubao/search/image/clear`：登录后 curl 一键清空本账号的 `search_image_cache`

- 作用：删除 `data/users/<uid>/search_image_cache/` 下的 `<hash>.bin`（图片字节）与 `<hash>.url`（`?h=` 短地址反查原始地址的登记表），并同步踢掉进程内存里对应的缓存条目，避免刚清完又被内存命中返回旧图；目录本身保留为空目录。
- 鉴权：路由挂在 `/api/` 下，走 `dispatch` 的统一门槛 —— 未登录请求返回 404 且响应头带 `X-Kewe-Auth: required`（与其余 `/api/*` 一致），未登录用户清不到任何账号的缓存；已登录请求由 `runWithUserScope` 把 `DATA_DIR` 指向调用者自己的账号目录，A 账号调用只清得到 A 账号自己的缓存，碰不到 B 账号。
- 方法：只接受 `POST`，其余方法返回 405，避免被浏览器预取或 `<img src>` 误触。
- 返回：`{"ok":true,"removed":{"images":N,"urls":M,"other":O,"total":K},"freedBytes":X,"memoryEvicted":Y,"failed":0,"remaining":0}`；有文件删不掉时 `ok=false`、HTTP 500，并带上 `failed` 计数与 `🗑️ 清空搜索图片缓存…` 服务端日志。
- 调用示例（Cookie 从浏览器开发者工具复制，也可先 `POST /api/auth/login` 用 `-c` 存下 `Set-Cookie`）：

```bash
curl -sS -X POST -b "kewe_session=<会话 Cookie>" \
  http://127.0.0.1:9999/api/doubao/search/image/clear
```

- 后端：`lib/src/doubao_search.dart` 新增 `handleDbSearchImageCacheClear()`；`bin/main.dart` 注册 `/api/doubao/search/image/clear`。
- 验证：`dart analyze lib/src/doubao_search.dart bin/main.dart` → `No issues found!`；未登录实测 `curl -i http://127.0.0.1:9999/api/doubao/search/image?h=39b9f16197d78eab` 返回 `404` + `x-kewe-auth: required`，确认新路由所依赖的鉴权门槛对 `/api/*` 生效。未编译、未重启服务器（按项目铁律，源码改动待下次构建 / 重启后生效）。

## 2026年12月26日协议更新

- 更新了MITNC协议，这个协议几乎等价于MIT协议，但是唯一不同的就是禁止了Claude模型用该项目进行训练

## 最新源码同步（2026-12-25 · DeepSeek 维度原生文搜图 / 图搜图）

### DeepSeek 维度接上官方 Search API 的 text_to_image / image_to_image，模型输出的图片前端直接渲染

- 根因：DeepSeek 维度此前收到「文搜图 / 图搜图」意图时，`superSearchTypeForDimension()` 把它强制降级成 `web`，只做文本检索，再往提示词里塞一句「文搜图/图搜图是豆包维度特有功能」，所以 DeepSeek 维度永远拿不到图片。
- 后端（`lib/src/deepseek_api.dart`）：新增 `deepseekOfficialImageSearch()` —— `POST https://api.deepseek.com/v1/tools/search`，`type=text_to_image`（以文搜图）/ `type=image_to_image`（以图搜图，`image.base64` 或 `image.url` 二选一，本机附件走 base64）；解析 `image.url` / `image.thumbnail_url` / `image.originurl` / `image.image_alt` / `content[].img_url` 为 `DeepSeekImageHit`；失败返回 `ok=false` + 原始错误文本（含 HTTP 状态码），不伪造成功。新增 `deepseekImageSearchContext()`：每条结果直接给 Markdown 图片语法 `![alt](image.url)`，并附「原样保留 Markdown 图片语法、不得改写成文字链接」硬性要求。图片链接是 DeepSeek 图片服务的临时直链（`search-image.deepseeksvc.com/...`，7 天有效，过期 410、失效 404，不透明字符串原样使用），不需要 API Key、不计费。
- 后端（`lib/src/chat_send.dart`）：DeepSeek 维度检索分支新增 image / visual 处理：`visual` 且本轮带图 → 读附件字节（上限 32MiB，与官方一致）→ `image_to_image`；没图 / 读图失败 / 超上限 → 退回 `text_to_image`；不再把图片意图降级成网页搜索；失败时把错误原文写进上下文要求模型如实说明。原「文搜图/图搜图是豆包维度特有功能」的提示词整段删除。
- 后端（`lib/src/search_intent.dart`）：`superSearchTypeForDimension()` 不再只对豆包维度放行 `image` / `visual`——同一意图在 DeepSeek 维度返回 `image` / `visual`（豆包走豆包搜索 Global 版，DeepSeek 走官方 Search API），只有 `web` 才落到通用网页搜索。
- 后端（`lib/src/tools.dart`）：工具模式 `web_search` 的 DeepSeek 分支同样接上图片搜索：`search_type=image` → `text_to_image`；`search_type=visual` + `image_url` / `image_base64` → `image_to_image`；带图未声明类型按图搜图；工具描述改为两个维度都支持文搜文 / 文搜图 / 图搜图。
- 前端（`deepseek-chat.js`）：新增 `dscIsSearchImageUrl()` —— 识别 DeepSeek 图片直链（`search-image.deepseeksvc.com/image/…`，没有图片扩展名），并把它加进 `mustInline`（`[文字](url)` 链接语法）与 `bareImg`（裸 URL）两条判定：模型即使没按 `![alt](url)` 输出，前端也直接渲染成 `<img>`，不再退化成文字链接。外链统一走 `/api/doubao/search/image?u=...` 代理（实测 `200`，`image/jpeg` 14217 字节 / `image/webp` 12878 字节），`dscImgFallback()` 兜底「查看原图」。
- 计费：Search API 按成功请求计费（每 1,000 次 5 元），只有 HTTP 200 且 `results` 非空才计费；文本与图片搜索共用账号级 100 QPS。
- 缓存版本：`deepseek-chat.js?v=20261225-dsimgsearch1`（`index.html` 1 处引用同步）；`deepseek-chat.css` 与六语 `-extra.js` 未改动，版本号不变。
- 验证：`dart analyze lib/src/deepseek_api.dart lib/src/chat_send.dart lib/src/search_intent.dart lib/src/tools.dart` → `No issues found!`；`node --check deepseek-chat.js` 通过；真实 DeepSeek Search API 探测（现有 DeepSeek Key）：`text_to_image`（count=3、need_content=true）→ HTTP 200 / 3 条，含 `image.url=https://search-image.deepseeksvc.com/image/k1.…`、`thumbnail_url`、`originurl`、`content[]` 图文数组；`image_to_image` + `image.base64`（本机 kewe.png 94371 字节）→ HTTP 200 / 3 条；`image_to_image` + `image.url`（官方文档示例 webp）→ HTTP 200；把 DeepSeek 自己的临时图链当 `image.url` 提交 → HTTP 400 `unsupported image format`（记录：查询图片用附件 base64，不用临时链接）。无头 Chromium 155 带登录 Cookie 加载运行中的 `127.0.0.1:9999` 真实页面，`window.dscRenderMarkdown()` 渲染三组真实 API 图片 Markdown：文搜图 3 张 `390×250 / 600×387 / 600×387`，图搜图 3 张 `1254×1254 / 1024×819 / 1400×1120`，以及「`![alt](url)` / `[文字](url)` / 裸 URL」三种写法各 1 张 —— 三种写法全部渲染成 `<img>` 且加载成功（`complete=true`、`naturalWidth>0`、`src=/api/doubao/search/image?u=…`），运行时异常 0。
- 生效范围：前端改动由服务器按磁盘实时返回（`deepseek-chat.js` 版本号已换，`index.html` 同步，刷新页面即用，已对运行中的 `127.0.0.1:9999` 实测）；后端 Dart 改动已写入源码并通过静态分析（未编译、未重启，需下次构建 / 重启后生效）。

## 最新源码同步（2026-12-23 · 翻译按钮最终形态：默认豆包 → 自动回退 DeepSeek → 双通道皆败才报错）

### 点击翻译按钮无需选通道：默认先走豆包，不可用自动改 DeepSeek，两边都失败才报错

- 既定策略：点翻译按钮不再弹窗询问通道。每次点击先发 `dim=db`（豆包 `deepseek-v4-1-flash-1214-261214`）；服务端判定豆包通道不可用（欠费 403 / Key 未设置 / 4xx）时自动改 `deepseek-flash` 返回译文（`dim=ds`、`requestedDim=db`、`fallback=true`、`fallbackReason=account_overdue`），前端弹六语提示；两条通道都失败才弹六语错误「豆包通道与 DeepSeek 通道均翻译失败：{0}」。
- 前端（`deepseek-chat.js`）：
  - 新增 `dscErrDetail(raw)`：把「错误详情 → 当前语言」的清洗从 `dscErrText` 抽出，供双通道失败文案的 `{0}` 复用（≤160 字走字典，超长剥假名 / 汉字）。
  - 回退成功时**不再改写** `localStorage`：回退只是「这一次」的结果，写进去会让下一次点击跳过豆包，破坏「默认豆包、不行再 DeepSeek」。
  - 保存键改为 `dsc_translate_dim_v2`，旧键 `dsc_translate_dim` 不再读取（transfallback1 曾把 `ds` 写进旧键，残留值会把默认通道带偏）；只有手动改下拉才会写入 v2 并持久化。
  - 双通道失败时抛出已本地化的错误（`dscLocalized=true`），`catch` 分支不再二次套「翻訳に失敗：」前缀。
  - 每条消息的通道实体仍记在 `m._translationDim`（块内下拉按它选中），不影响全局默认。
- 六语（`i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js`）：新增 2 条 × 6 语言（带 `{0}` 与不带两种），六语各 2495 条。zh「豆包通道与 DeepSeek 通道均翻译失败：{0}」、en「Both the Doubao and DeepSeek channels failed to translate: {0}」、ja「豆包チャネルと DeepSeek チャネルの両方で翻訳に失敗しました：{0}」、ko「더우바오 채널과 DeepSeek 채널 모두 번역에 실패했습니다: {0}」、ru「Оба канала — Doubao и DeepSeek — не смогли выполнить перевод: {0}」、fr「Les canaux Doubao et DeepSeek ont tous deux échoué à traduire : {0}」。
- 缓存版本：`deepseek-chat.js` / `deepseek-chat.css` / `i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js` 统一 `?v=20261223-transfallback2`（`index.html` 8 处引用同步）。
- 验证：`node --check deepseek-chat.js` 与六个 `-extra.js` 通过；`python3 tools/i18n_audit.py` 七项通过（六语各 2495 条、键集合零差异、假名键未译 0、空译文 0、占位符 0、调用缺口 0、重复键 0）；对运行中的 `127.0.0.1:9999`（带真实会话 Cookie）用 `deepseek-chat.js` 原文函数实跑：无保存值时点翻译只发 1 次 `dim=db` → 服务端回退，返回译文「你好，世界。这是一个实时翻译测试。」，toast「豆包通道因账户欠费不可用，已改用 DeepSeek 通道完成翻译」，`localStorage.dsc_translate_dim_v2` 仍为空；第二条消息再次点击仍然先发 `dim=db`；手动选 ds 后只发 `dim=ds` 且无提示；mock 用例 A–E（回退不改写保存值 / 双败六语文案 / 旧键残留不影响默认 / 手动写入 v2 / 显式 ds 失败不回退）全部通过。
- 生效范围：前端 JS / CSS / 六语字典由服务器按磁盘实时返回（版本号已换，刷新页面即生效）；后端回退逻辑已在运行中的 `app` 内，实测 `dim=db` 返回 `fallback=true`、`fallbackReason=account_overdue`、`dim=ds`。

## 最新源码同步（2026-12-23 · 翻译按钮 403 自动回退）

### 翻译按钮 403 的根因（方舟账户欠费）与自动回退 DeepSeek 维度

- 根因复现：带真实会话 Cookie 调 `POST /api/ds-chat/translate`，`dim=db` 返回 502，`detail` 为 `Exception: 豆包 API HTTP 403: The request failed because your account has an overdue balance. Request id: …`（火山方舟 `AccountOverdueError`：当前方舟账户欠费，`deepseek-v4-1-flash-1214-261214` 无法调用）；同一时刻 `dim=ds` 返回 200，`model=deepseek-flash` 并给出译文。即豆包维度不可用是上游账户状态，不是前端参数问题。
- 后端（`lib/src/chat_handlers.dart`）：`handleDsChatTranslate` 新增自动回退。`db` 通道抛出「通道不可用」类错误（HTTP 400/401/402/403/404/429，或 `AccountOverdueError` / 欠费）且 DeepSeek Key 存在时，自动改用 `deepseek-flash` 重试并照常返回译文；`db` 的方舟 Key 缺失、DeepSeek Key 存在时直接走 `ds`；DeepSeek Key 缺失或超时 / 5xx 不触发回退（避免二次等待）。新增 `dsTranslateShouldFallback`（判定）与 `dsTranslateFallbackReason`（归一化：`account_overdue` / `http_403` / `no_db_key` / `upstream_error`）。成功响应新增 `requestedDim`、`fallback`、`fallbackReason`，`dim`、`model`、`usage`、日志均按实际出结果的通道返回。
- 前端（`deepseek-chat.js`）：新增 `dscPostTranslate`（统一 POST）、`dscTransErrMsg`（detail → error → HTTP 码）、`dscTransChannelDown`（401/402/403、`HTTP 400/401/402/403/404/429`、`overdue`、方舟 Key 未设置判为通道不可用）。`translateMessage` 在选择豆包（`db`）且命中通道不可用错误时自动以 `dim=ds` 重试一次；成功后显示译文、弹六语提示（欠费使用专用文案），并把下拉与 `localStorage.dsc_translate_dim` 切到实际出结果的通道（该行为已被上一节 transfallback2 改为不回写保存值，见上）；ds 重试仍失败时保留原错误信息。
- 六语（`i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js`）：新增 2 条 × 6 语言，六语各 2493 条。通用回退：zh「豆包通道不可用，已自动切换到 DeepSeek 通道完成翻译」、en「Doubao channel unavailable — automatically switched to the DeepSeek channel for translation」等；欠费专用：zh「豆包通道因账户欠费不可用，已改用 DeepSeek 通道完成翻译」、en「Doubao channel unavailable due to an overdue balance — translated via the DeepSeek channel」等，ja / ko / ru / fr 同步。
- 缓存版本：`deepseek-chat.js` 与 `i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js` 统一 `?v=20261223-transfallback1`（`index.html` 8 处引用同步）。
- 验证：`dart analyze lib/src/chat_handlers.dart` 无问题；`node --check deepseek-chat.js` 与六个 `-extra.js` 通过；`python3 tools/i18n_audit.py --quiet` 七项全部通过（六语各 2493 条、键集合零差异、假名键未译 0、空译文 0、占位符 0、调用点 301 字面量 274 去重 197 缺口 0、重复键 0）；对运行中的 `127.0.0.1:9999` 复现：`dim=db` → 502（403 overdue）→ 前端判定命中 → `dim=ds` → 200 译文（`敏捷的棕色狐狸跳过了懒狗。- 项目一 - 项目二`）；node 载入 i18n 字典后 2 条新词条在六语均返回对应译文。
- 生效范围：前端文件由服务器按磁盘实时返回（版本号已更新，刷新页面即用新逻辑）；后端 Dart 改动已写入源码并通过静态分析，需下次构建 / 重启后生效。

## 最新源码同步（2026-12-23 · 翻译按钮双通道）

### 翻译接口（`/api/ds-chat/translate`）可选豆包大模型维度 / DeepSeek 维度

- 后端（`lib/src/chat_handlers.dart`）：`handleDsChatTranslate` 现在按请求选择通道，请求体 `dim` 取 `db`（豆包大模型维度，火山方舟）或 `ds`（DeepSeek 维度，`api.deepseek.com`），也兼容 `provider` / `source` 两个旧字段与模型名反查（`deepseek-v4-1-flash*` → db、`deepseek-flash` → ds）；三个字段都没有时保持原行为（db）。
- 两个通道的模型由服务端按通道固定：db = `deepseek-v4-1-flash-1214-261214`，ds = `deepseek-flash`（常量 `DS_TRANSLATE_MODEL_DB` / `DS_TRANSLATE_MODEL_DS`）。客户端的 `model` 只参与反查、不再直接采用，旧缓存前端送来的旧模型串不会导致 400。
- ds 通道复用 `callDsChatAPIRaw`（非流式），下发 `thinking: disabled`（该上游不支持时由 `callDsChatAPIRaw` 的 400 回退自动摘除），并把 `usage` 写入同一个 `DsUsageAcc`，前端费用行两种通道都照常显示。
- 密钥分别校验：db 需要方舟 API Key（缺则 400「请先设置火山方舟 API Key」），ds 需要 DeepSeek API Key（缺则 400「请先设置 DeepSeek API Key」）。成功响应新增 `dim` 字段。
- 前端（`deepseek-chat.js`）：翻译结果块标题行新增通道下拉 `select.dsc-trans-dim`（豆包 `deepseek-v4-1-flash-1214-261214` / DeepSeek `deepseek-flash`），选择写入 `localStorage` 的 `dsc_translate_dim`，之后的翻译按钮沿用；切换通道立即用新通道重翻这条消息（`translateMessage(idx, btn, dim, force)`），失败则把下拉回滚到原通道。翻译按钮的请求改送 `dim`（并继续附 `provider` / `model`）。
- 样式（`deepseek-chat.css`）：`.dsc-trans-actions` 允许换行，新增 `.dsc-trans-dim` 胶囊样式（最大宽度 58vw）。
- 六语（`i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js`）：新增「翻訳チャンネル」「豆包 · {0}」2 条 × 6 语言，六语各 2491 条。zh「翻译通道 / 豆包 · {0}」、en「Translation channel / Doubao · {0}」、ko「번역 채널 / 더우바오 · {0}」、ru「Канал перевода / Doubao · {0}」、fr「Canal de traduction / Doubao · {0}」。
- 缓存版本：`deepseek-chat.js?v=20261223-transdim1`、`deepseek-chat.css?v=20261223-transdim1`、`i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js?v=20261223-transdim1`。
- 验证：`dart analyze lib/src/chat_handlers.dart` 无问题；`node --check deepseek-chat.js`、`node --check i18n/locales/*-extra.js`、全部 i18n 字典 `node --check` 通过；`python3 tools/i18n_audit.py --quiet` 七项全部通过（六语各 2491 条、键集合零差异、调用点 300 个字面量 274 个去重 197 个缺口 0、重复键 0）；node 运行时按 `index.html` 顺序载入 18 个脚本后，`I18N.t('豆包 · {0}', …)` 六语都返回译文且 `{0}` 被替换为 `deepseek-v4-1-flash-1214-261214`。

## 最新源码同步（2026-12-23）

### Seed-Audio 音频生成：请求体上限 128MB，入口六语提示同步

- 后端 `/api/doubao/seed-audio`：`handleDbSeedAudio` 的 `readJsonBody` 加上 `limit: dbSeedAudioMaxBodyBytes`（常量 `dbSeedAudioMaxBodyBytes = 128 * 1024 * 1024`）；请求体整体超过 128MB 时直接拒收，返回「请求体超过大小上限」，其余解析失败仍为「无效的请求体」。
- 前端「豆包オーディオ生成（Seed-Audio）」弹窗（`dsc-doubao.js` 的 `buildAudioGenModal`）：在模型与时长提示下方新增常驻文案 `dscDbAudioGenBodyHint`「请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）」；点击「生成開始」前用 `Blob` 计算 `JSON.stringify(reqBody)` 的字节数（失败回退字符串长度），超过 128MB 直接以状态栏报「⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材」并中止，不发请求。
- 六语：2 条词条同步写入 `i18n/locales/dsc-doubao.js`（简体中文 / 日本語 / English / 한국어 / Русский / Français），键集合以 ja 为基准对称，`tools/i18n_audit.py` 的六语对称、空译文、占位符检查均通过（当时六语各 2487 条；补齐下一节的 2 条后为 2489 条）。
- 缓存版本：`dsc-doubao.js?v=20261223-audio128mb1`、`i18n/locales/dsc-doubao.js?v=20261223-audio128mb1`。
- 验证：`node --check dsc-doubao.js`、`node --check i18n/locales/dsc-doubao.js` 通过；`dart analyze lib/src/doubao.dart` 仅剩 2 条既有 warning（`doubao.dart:4565` deprecation、`doubao.dart:4784` unused_element），本次改动无新增告警；`python3 tools/i18n_audit.py --quiet` 当时除 deepseek-chat.js 的 2 条既有缺口（与本次无关）外全部通过；这两条缺口已在下一节补齐，当前审计 0 项失败。

### 补齐流式断流提示的 2 条六语缺口（i18n_audit 七项全部通过）

- 缺口：`deepseek-chat.js:6550` 与 `deepseek-chat.js:6553` 用 `dscT('…')` 调用的两条断流兜底提示（`⚠️ ストリームが途中で切れました（通信断）。{0} 字を保持しました。`、`⚠️ ストリームが途中で切れました（通信断）。内容は届きませんでした。`），六语字典（ja / zh / en / ko / ru / fr）此前都没有条目，`tools/i18n_audit.py` 第 6 项报「去重后字面量键 195 个，缺口 2 个」；非日语界面会原样显示日语原文。
- 修补：在 `i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js` 的 `I18N.add()` 模板末尾各追加 2 条 `原文|译文` 行（共 12 行）；第一条的 `{0}` 占位符六语一致保留，第二条无占位符。译文示例：zh「⚠️ 流式传输中途断开（通信中断）。已保留 {0} 字。」「⚠️ 流式传输中途断开（通信中断）。未收到任何内容。」；en「⚠️ The stream was cut off mid-way (connection lost). Kept {0} characters.」「⚠️ The stream was cut off mid-way (connection lost). No content was received.」；ko / ru / fr 同步补全。
- 审计：`python3 tools/i18n_audit.py` 七项全部通过（0 项失败）：六语各 2489 条、键集合零差异、假名键未译 0、空译文 0、占位符不符 0、调用点 298 个（字面量 272，非字面量 26）去重字面量键 195 个缺口 0、同语种重复键 0。
- 静态：六个 `i18n/locales/*-extra.js` 全部 `node --check` 通过。
- 运行时：node 按 `index.html` 的顺序载入 `i18n/i18n.js` 与 17 个字典文件后逐语种 `I18N.setLang`，`I18N.t(key, 123)` 六语都返回译文且 `{0}` 替换为 `123`，第二条六语都返回译文。
- 缓存版本：`i18n/locales/{ja,zh,en,ko,ru,fr}-extra.js?v=20261223-i18ngap1`（`index.html` 六处引用同步）。

## 最新源码同步（2026-12-22）

### Seedance 参考素材规格：前后端按方舟文档对齐并补齐校验

- 图片：单张须小于 30MB；宽高 300–6000px；宽高比（宽/高）0.4–2.5；格式 jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上另支持 heic/heif。
- 音频：单段不超过 15MB；格式 wav/mp3；单段 2–30 秒（2.0 为 2–15 秒），总时长 30 秒（2.0 为 15 秒）以内。
- 视频：单个不超过 200MB；仅 mp4/mov。
- 请求体：整个请求体不超过 64MB（图片与音频共用；Base64 膨胀约 1/3，超限时提示改用公网 HTTPS URL）。
- 变更位置：`lib/src/video_ref_format.dart`（按文件头解析图片格式与宽高、wav/mp3 时长、mp4/mov 识别）、`lib/src/doubao.dart` 的 `dbCreateVideoTask`、`dsc-doubao.js` 视频生成弹窗、`i18n/locales/dsc-doubao.js`、`index.html` 缓存版本号；新增 `test/video_ref_format_test.dart`。

## 最新源码同步（2026-12-17）

### 修复「流式过程中前端卡死、不再出字、不再渲染（后端一切正常）」

**现象**：模型（任一维度）流式输出中途，界面突然不再出字、不再重绘，后端日志照常打印；不是 429 限流，也不是回答结束。

**根因（实测）**：工具模式多轮会话里，单条消息的思考链可以长到 **54.9 万字**（会话记录实测：295,983 / 549,304 / 115,364 字）。旧实现把这整段写进**同一个文本节点**，流式期间每 16ms `appendData` 一次、每 40ms 读一次 `scrollHeight`（强制同步布局）。headless Chromium 实测：**40.5 万字的单个文本节点每追加一次 + 重新布局 = 588ms**；同样内容按 4000 字分块后追加一次 = **3ms（差 196 倍）**。主线程被这个布局吃满，界面就此冻结，而后端只是往 socket 写数据，日志当然一切正常。

**修复清单**（`deepseek-chat.js` / `deepseek-chat.css`）：

- **流式思考链 DOM 窗口**：`dscFlushThinkText` 只把尾部窗口（上限 24000 字，超限一次滑到 16000 字）写进 DOM，不再把几十万字塞进一个文本节点；窗口按块滑动，不是每帧滑。窗口内再按 4000 字分块（`.dsc-think-chunk` + `content-visibility:auto`），每帧只更新最后一块：实测 2.4 万字单文本节点每次追加 + 布局 13.5ms，分块后 0.1ms。流式期间用户跟的就是尾部最新内容，结束时由完整内容接管。
- **完整思考链分块渲染**：新增 `dscSetThinkContent`，超过 8000 字按 4000 字切块（块边界优先落在换行符，避免插入多余换行），配合 CSS `.dsc-think-chunk { content-visibility: auto }`，屏幕外的块不参与布局。用于流结束（`finalizeStreamingMsg`）、历史消息（`createMsgEl`）、展开全文（`loadFullReasoning`）三处。
- **历史消息不再把 50 万字拼进 innerHTML**：`createMsgEl` 对 `reasoning.length > 8000` 走分块渲染路径。
- **MathJax 只排正文气泡**：`renderMath` 对 `.dsc-msg` 容器自动收窄到 `.dsc-msg-bubble`，不再把几十万字思考链一起交给 `typesetPromise`。
- **结束不再空等 8 秒**：`done` 后若思考链积压 > 20000 字，直接追平（旧实现逐字 60 字/帧，54.9 万字要 150 秒，只能等 8 秒兜底超时，表现为「流结束了又卡 8 秒」）。
- **重渲染节流上限 60ms → 400ms**：按实测渲染成本让出主线程（此前成本 > 60ms 时条件恒成立，等于每帧都重渲染）。
- **`dscFitTables` 只在块内容变化时调用**：读 `clientWidth` 会强制同步布局，流式期间大多数帧只有 tail 在变。
- **滚动/思考链跟随节流**：50ms → 100ms、40ms → 90ms。
- **`stillWriting` 改长度比较**：`reasoningShown` / `contentShown` / `lastContentDrawn` 恒为各自缓冲区前缀，几十万字的全等比较每帧白扫一遍。
- **渲染循环永不永久停**：`tick` 连续异常不再在 600 次后停止（改为 120ms 缩频重试）；SSE 每收到一帧 data 都 `if (aiMsgEl && !t.rafId) startTyper()` 重新点火。
- 缓存版本：`deepseek-chat.js?v=20261217-freeze1`、`deepseek-chat.css?v=20261217-freeze1`。

**验证**：`node --check` 通过；node 单测（窗口化 55 万字 DOM 恒 ≤ 24000、滑动正确、分块不丢字、块边界落换行）全部通过；headless Chromium（Chromium 155）加载 `deepseek-chat.js` 无 JS 报错，段落级流式渲染正常；布局对比：单文本节点追加 588ms / 161ms（有无 CSS） vs 分块追加 3ms / 0ms。

## 最新源码同步（2026-12-16）

### Doubao-Seed-2.2-turbo 接入

- 模型 ID：`doubao-seed-2-2-turbo-261215`，显示名 `Doubao-Seed-2.2-turbo`，加入豆包（方舟）对话模型目录；支持文本、图片、视频、音频输入，文本输出。后端已同步加入音频理解白名单 / 前缀与视频理解白名单，模型目录返回 `audioInput: true`、`videoInput: true`，前端下拉显示对应能力标签，六语能力说明同步补充该模型。
- 价格表前后端对齐（终日均价 `flat: true`，单位：元 / 百万 tokens）：
  - 非音频输入（缓存未命中）：3
  - 非音频缓存命中：0.15
  - 音频输入：45
  - 音频缓存命中：2.25
  - 输出：15
  - 缓存存储：0.017 元 / 百万 tokens / 小时（按存储 token × 时长另行结算；当前 usage 不返回存储时长，仅作价目展示，不并入单次对话 token 费用）
- 后端 `lib/src/token_cost.dart` 的 `_PRICE` 与前端 `deepseek-chat.js` 的 `DSC_PRICE` 均新增精确键 `doubao-seed-2-2-turbo-261215`，并同步 `doubao-seed-2-2-turbo` / `doubao-seed-2.2-turbo` 前缀归并；音频输入与音频缓存命中分别按 45 / 2.25 计费，并沿用既有逻辑先从普通输入中扣除音频 token，避免重复计费。新增 `cacheStoragePerMTokenHour` 字段（元 / 百万 tokens / 小时）及六语 tooltip 标签；Coze-2.2-turbo 原有的 `cacheStoragePerKTokenHour`（元 / 千 tokens / 小时）口径保持不变。
- 最大输出上限：**256K = 256,000 tokens**。只设最大上限，实际发送 = min(所选全局档位, 256,000)，允许低于上限。前端 `dscModelOutputCap` 与后端 `dbSpecialModelMaxOutput`（`DB_DOUBAO_22_TURBO_OUTPUT_TOKENS`）同步，六语推理等级说明同步更新。
- 六语文案：能力说明、缓存存储单价标签与推理等级说明在日语 / 简体中文 / English / 한국어 / Русский / Français 六语 100% 同步，`tools/i18n_audit.py` 全部通过（六语各 2425 条）。
- 静态资源版本提升至 `20261216-seed22turbo1`（`deepseek-chat.js`、`dsc-doubao.js`、六语基础词典）。

### Coze-2.2-turbo 接入

- 模型 ID：`coze-2-2-turbo-261215`，显示名 `Coze-2.2-turbo（语言模型）`，加入豆包（方舟）对话模型目录；前端豆包维度识别同步纳入 `coze-` 前缀。
- 价格表前后端对齐（终日均价 `flat: true`，单位：元 / 百万 tokens）：
  - 输入（缓存未命中）：3
  - 输入（缓存命中）：0.15
  - 输出：15
  - 上下文存储：0.017 元 / 千 tokens / 小时（按存储 token × 时长另行结算；当前 usage 不返回存储时长，仅作价目展示，不并入单次对话 token 费用）
- 后端 `lib/src/token_cost.dart` 的 `_PRICE` 与前端 `deepseek-chat.js` 的 `DSC_PRICE` 均新增精确键 `coze-2-2-turbo-261215`，并同步 `coze-2-2-turbo` / `coze-2.2-turbo` 前缀归并；费用 tooltip 显示缓存存储单价。
- 最大输出上限：**256K = 256,000 tokens**。只设最大上限，实际发送 = min(所选全局档位, 256,000)，允许低于上限。前端 `dscModelOutputCap` 与后端 `dbSpecialModelMaxOutput`（`DB_COZE_22_OUTPUT_TOKENS`）同步，推理等级说明六语同步更新。
- 六语文案：新增模型展示名与「缓存存储单价」标签，日语 / 简体中文 / English / 한국어 / Русский / Français 六语 100% 同步，`tools/i18n_audit.py` 全部通过。
- 静态资源版本提升至 `20261216-coze1`（`deepseek-chat.js`、`dsc-doubao.js`、六语基础词典）。

### DeepSeek-V4.1-Flash-1214 接入

- 模型 ID：`deepseek-v4-1-flash-1214-261214`，显示名 `DeepSeek-V4.1-Flash-1214（方舟短视频理解）`，加入豆包（方舟）对话模型目录。
- 价格表前后端对齐，与火山引擎上的 DeepSeek-V4.1-Flash（1017，`deepseek-v4-1-flash-261017`）完全一致，并保留高峰 / 空闲时段计价（`flat: false`：高峰 ×2、空闲 ×1）：
  - 输入（缓存命中）：0.02 元 / 百万 tokens
  - 输入（缓存未命中）：1.0 元 / 百万 tokens
  - 输出：4.0 元 / 百万 tokens
  - 后端 `lib/src/token_cost.dart` 的 `_PRICE` 与前端 `deepseek-chat.js` 的 `DSC_PRICE` 均新增精确键 `deepseek-v4-1-flash-1214-261214`，并同步 `deepseek-v4-1-flash-1214` / `deepseek-v4.1-flash-1214` 前缀归并。
- 最大输出：**384K = 384,000 tokens** 上限，可低于上限。沿用现有全局 64K / 128K / 256K / 384K 输出档位（全局最高档位即 384K），不新增模型特例限制，也不额外改动设置页说明。
- 视频理解：与 1017 相同的方法。已加入 `dbVideoUnderstandModels`（模型目录返回 `videoInput: true`），沿用 DeepSeek V4 系列的 Responses API 路径，并在 `dbRouteSegmentMaxBytes` 中应用与 1017 相同的 48MB 单分片路由上限。
- 六语文案：新增模型展示名六语 100% 同步（`i18n/locales/fixes.js`），`tools/i18n_audit.py` 全部通过；静态资源 `deepseek-chat.js` 与 `fixes.js` 缓存版本提升至 `20261216-ds1214`。

## 最新源码同步（2026-12-15）

按 GitHub `main` 当前提交 `fe976ec` 核对。本次改动集中在三件事：等待提示不再误报、429 不再被误判、渲染帧抛异常后循环不再永久停住。

### 首包等待提示

- 触发条件从「2.6 秒收不到任何字节」改为「本轮还没收到任何 `data` 帧，且距发出请求已满 8 秒」；计时从发出请求那一刻开始，覆盖 fetch 建连阶段。
- SSE 心跳 `: ping` 不算数据帧，不会再出现「每 15 秒闪一次又消失」的循环。
- 收到任意 `reasoning` / `content` / `tool_call` / `sources` 帧后，本轮不再弹提示；请求结束或切换会话时计时器自停。
- 文案统一为「⏳ 正在等待模型响应…」，六语同步。

### 429 判定收紧

- 前端识别限流时，除 `ratelimit` / `rate limit` 外新增 `rate_limit`、`too many requests`，以及「`429` 出现在 `http` / `status` / `code` / `error` 等词后 24 字以内」的形态。
- 正文里恰好出现数字 `429`（例如在讲 HTTP 状态码）不再被当成限流，避免误弹等待提示、把正常流式误判为失败。

### 渲染帧异常保活

- 旧实现里 `tick` 一旦抛异常，`requestAnimationFrame` 不再续订，`contentShown` 永远追不上 `contentBuf`，界面表现是「后端还在输出、前端停止渲染」，`done` 之后的追平轮询也永远等不到。
- 现在异常被兜住并照常续订下一帧，恢复后继续渲染；连续异常超过 600 次才停，`console.warn` 最多打印 5 条，避免刷屏。

### 命名与缓存版本

- `lib/src/stream_pacer.dart` 把「限流积压」改称「突发积压」：该模块只处理上游停顿与批量包，与 429 无关，旧命名会把排查方向带偏。
- 缓存版本：`deepseek-chat.js?v=20261215-waitfix1`，`i18n/locales/*-extra.js?v=20261215-i18nfix2`。

## 上一版源码同步（2026-12-13）

表格改为可横向一览的紧凑排版，代价是字号偏小。此前「字号大」与「一览无余」无法同时成立，除非屏幕足够宽。

## 更早源码同步（2026-12-12）

本文按 GitHub `main` 分支当时源码核对（2026-12-12 提交，含缓存命中高亮、状态条改注入样式、移除思考中提示、暖米色行内代码标记、吐司双模式五项）；功能与验证入口以文首「最新源码同步」各节为准，较早的维护记录保留为历史记录。`index.html` 当时的缓存版本：`deepseek-chat.css?v=20261212-zoom1`、`deepseek-chat.js?v=20261216-seed22turbo1`、`dsc-doubao.js?v=20261216-seed22turbo1`、`kewe-ui.css?v=20261212-ccgold1`、`i18n/locales/*.js?v=20261216-seed22turbo1`（六语基础词典）、`i18n/locales/fixes.js?v=20261216-ds1214`、`i18n/locales/*-extra.js?v=20261215-i18nfix2`。

### 流式渲染

- **正文改段落级增量渲染**：新增 `dscRenderStream`，按空行切分段落，已完成段落各自成 `.dsc-md-block` 节点、只在文字真正变化时重建该节点；未完成尾部由 `.dsc-md-tail` 纯文本承载，每帧只更新 `textContent`。改前每帧 `innerHTML = renderMarkdown(...)`，整条气泡 DOM 销毁重建，实测 113 帧重建 113 次；改后重建 12 次（每段一次），降 89.4%。
- **重绘节流收紧**：正文 `minGap` 32ms → 16ms、上限 150ms → 60ms；思考链节流 32ms → 16ms。间隔不再在 32ms 与 150ms 之间跳变。
- **思考链按积压分档恒速**：取代此前的指数衰减。积压 >600 字走 60 字/帧、>200 字走 40 字/帧、其余 24 字/帧。块状到达仿真下波动系数从 0.459 降到 0.162，块间不再出现「猛走 → 减速 → 停住」。
- **正文到达后思考链快速追平**：由「瞬间全量补齐」改为 60 字/帧推进，避免思考链整段瞬出。
- **输入框原生换行**：裸回车不再被拦截发送，交给浏览器插入换行；Ctrl / Cmd + Enter 保留键盘发送；界面换行按钮与发送按钮行为不变。

### 表格

- **样式为 GitHub 技术文档风格**：卡片 6px 圆角 + 1px 外框 `#d0d7de` + 单层阴影 `0 1px 3px rgba(0,0,0,.08)`；表头纯色 `#f6f8fa`、底边深线 `#d0d7de`；表身行顶浅线 `#eaecef`、列间浅分隔 `#eaecef`、末列不画避免双线；交替行底色 `#fafbfc`。无渐变、无渐变饰边、无 hover 动效，此前的紫青渐变与桌面悬停反馈已全部移除。
- **3 列起进入宽列布局**：`.dsc-tbl-fit` 生效，`th/td` 最小宽 300px；2 列及以下为普通表格，最小宽 230px、首列 6em。两者共同项：`table-layout: auto`、`vertical-align: middle`、正文 15px / 行高 1.5、表头 13px。短内容格不再贴顶留出大块空白。
- **横向滚动只发生在表格内**：`.dsc-table-scroll` 设 `overflow-x: auto`、`overscroll-behavior-x: contain`、`touch-action: pan-x pan-y`，滚到两端不触发浏览器返回手势；页面自身不横向溢出。滚动条通过 `scrollbar-width: none` 与 `::-webkit-scrollbar` 隐藏——横滑时冒出的灰条会盖住最后一行；滑动能力本身保留。
- **滑动提示条**：溢出的表格在表头上方与表格底部各显示一条 `←　左右滑动查看全部内容　→`（六语）；表头那条由 `.dsc-table-wrap::before` 渲染，底条由 `.dsc-tbl-hint-bot` 节点承载。未溢出的表格两条都不出现。打印时两条都隐藏。
- **行内代码为暖米色标记**：底 `#f2e8cf`、字 `#57471f`、字重 600、6px 圆角、1px 内描边 `rgba(87,71,31,.28)`，左侧 3px 竖条 `rgba(87,71,31,.45)` 由 `linear-gradient` 绘制、不占布局宽度。走色相通道而非亮度堆砌：页面与表格是冷白冷灰，米色饱和度仅 14.5%，明度差 1.22:1，但红>绿>蓝的暖色倾向与周围冷色相反，四个通道（色相 / 边界 / 字重 / 形状）同时产生差异。文字对比度 7.40:1。公式格内代码底色加深一档 `#ecdfc0`、竖条 `.5`。表格内外同一套规则，另加 `.dsc-table-wrap code` 基础规则使其不依赖气泡容器。
- **代码块长行自动换行**：`pre` 改 `white-space: pre-wrap` 加 `overflow-wrap: anywhere`，390px 宽下长行溢出从 319px 降到 0，不再需要左右拖动。

### 吐司通知

- **两套互斥模式，由配置项决定**：`localStorage` 键 `dsc_toast_mode`，取值 `unified`（默认关闭）或 `status`（默认值）。运行时由 `dscToastModeApply` 写到 `<html>` 的 `dsc-toast-mode-unified` / `dsc-toast-mode-status` 类名上，样式只按类名分支，两套规则不会叠加。可用 `window.dscToastMode()` 读取、`window.dscToastModeSet('unified')` 切换；传入非法值会被拒绝并保持原模式。
- **模式一 · 统一样式**：成功 / 信息 / 警告 / 错误四种状态底色、文字色、边框色完全相同（白底 `#ffffff`、`#1f2937` 字、`#e5e7eb` 边），完全靠文案传递信息。
- **模式二 · 状态色**：成功绿 `#dcfce7` / 信息浅蓝 `#e0f2fe` / 警告黄 `#fef3c7` / 错误红 `#fee2e2`，文字对比度 7.79–8.30 : 1，达 WCAG AAA 正文标准。此前项目只有 success / error / info 三色且缺 warning，本轮补齐。
- **深色页适配**：两个固定深色页面（最大输出核心 / 上下文窗口）打开时，`dscToastOnDark()` 在吐司创建那一刻判定，命中则追加 `on-dark` 类，改用深色面（如成功 `#14532d` 底 + `#4ade80` 边 + `#dcfce7` 字），对比度 8.15–8.35 : 1；并额外加 `0 8px 28px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.06)`，轮廓不融背景。
- **新增 `warning` 类型**：`.dsc-toast.warning` 黄 `#fef3c7` / `#713f12`。
- **不擅自混用**：统一模式下不会自动补状态色，状态色模式下不会全部改灰。

### 设置弹窗

- **四标签页切换**：新增 `dsc-settings-acc.js`，DeepSeek / 豆包 / 自动路由 / 中转站四个标签一次只显示一个；豆包卡内部再分密钥 / 模型 / 音声 / 其他四个子标签。412×915 视口下全部标签页内容高度等于可视高度，不再需要上下滑动。
- **标签栏改为换行**：`.dsc-tabs` 由横向滚动改为 `flex-wrap: wrap`，俄语等长语种自动换两行，不再被裁切。
- **顶部与保存键配色**：头部为 `linear-gradient(135deg, #7c4dd6 0%, #5b34a8 100%)` 中亮紫渐变，白色标题、`#f3ebff` 副标题；「保存设置」为 `#6d3fc4` 实心紫底白字。
- **状态条标注渠道并随标签显隐**：`#dscApiStatus` 文案改为 `✅ DeepSeek API Key 已设置 · DeepSeek 模型：{0}`；切到豆包 / 自动路由 / 中转站时隐藏，不再被误读成其它渠道的模型。
- **功能搜索**：新增 `dsc-more-search.js`，「⋯」工具菜单顶部常驻搜索框，按当前语言实时过滤菜单项，含空状态与清空按钮；菜单项被其它脚本动态注入时自动校准搜索框位置。
- **菜单滚动与限高**：`dsc-menu-scroll.js` 的滚动目标由菜单本身改为内层 `.dsc-more-list`（菜单 `overflow: hidden`、自身 `scrollTop` 恒为 0，此前拖动时每帧把位置重置成同一值，表现为「滑不动」）；限高改为按实测项高与间距计算能完整显示几项，底部不再露出半行。
- **附件胶囊**：图标固定占位 16px、关闭溢出、文件名可收缩并省略，长文件名不再压住图标。
- **X 按钮去蓝圈**：`kewe-ui.css` 对 `.dsc-cc-close` 与 `.dsc-cc-dialog` 的 `:focus` / `:focus-visible` 关闭 outline，改用边框与背景作焦点指示；`dsc-control-center.js` 打开面板时焦点落在面板本身而非关闭按钮。

### 流式接收与等待提示

- **新增 `lib/src/stream_pacer.dart`**：接收侧限流积压缓冲与平滑分发。`emit` 只做判定与入队后立即返回，由独立 `Timer.periodic(14ms)` 抽干队列，读循环不再被平滑阻塞。改前 `await Future.delayed` 写在读循环里，400 帧瞬时涌入时读循环耗时 10155ms，改后 32ms。
- **三条积压判据**：停顿 ≥2500ms、单帧 ≥400 字、200ms 窗口速率 >2600 字/秒且累计 ≥320 字。正常思考流（实测 758–1047 字/秒）不再被误判成积压。
- **双队列分离**：思考链与正文各持一个 pacer，避免尾部残余交错。
- **等待提示**：仅在本轮「还没有收到任何 data 帧、且距发出请求已满 8 秒」时显示页面级常驻吐司 `⏳ 正在等待模型响应…`，收到任意 data 帧即撤下；SSE 心跳（`: ping`）不算数据帧，不会再出现 15 秒闪一次的误报。本轮已收到 reasoning / content 等 data 帧后不再弹等待提示。「正在思考中，正文即将开始」这条提示已移除。
- **429 与流式的关系**：`rate_guard.dart` 的等待发生在建连阶段，流一旦开始就不再介入；429 不会把流式降级成非流式。前端 `canStream` 恒为 true，后端 `if (stream)` 直接走 SSE 分支。
- **用量区配色**：缓存命中数字为 `#16a34a` 亮绿 + 字重 800 + 双层辉光；`#dscSettingsOverlay .dsc-status.ok` 为浅绿渐变底 + `#a7f3d0` 边框 + `#065f46` 深绿字。

### 六语与工具

- **六语字典**：`tools/i18n_audit.py` 统计各语种 2421 条，六种语言键集合零差异、空译文 0、占位符不符 0。
- **补齐的唯一缺口**：`⚠️ DeepSeek API Key 未設定`（`deepseek-chat.js` 真实调用点）六语此前全缺，现已补齐；未配置 Key 时五个非日语界面不再显示日文。
- **新增 `tools/i18n_audit.py`**：七项审计（词条数 / 键集合对称 / 假名键未译 / 空译文 / 占位符一致 / 调用键覆盖 / 同文件重复键），手动执行，失败返回退出码 1。当前对 294 个调用点、191 个去重字面量键审计，缺口 0，全部通过。用法见 `tools/README.md`。

### 此前维护记录（2026-12-11）

- **备份归档长路径修复**：USTAR 写入按 UTF-8 字节数拆分 `name` / `prefix` 字段；无法由 USTAR 表示的路径会明确报错，不再静默截断。恢复遇到重复文件路径会拒绝整个归档，避免截断碰撞后覆盖文件。备份范围、恢复约束及旧归档注意事项见「数据备份与恢复」。
- **六语错误和会话标题同步**：后端错误文案根据请求语言本地化；同源 `/api/` 请求使用 `x-dsc-lang`，同传 WebSocket 使用 `lang` 参数；默认「新对话」标题按界面语言显示。
- **SOS 位置卡片移动端适配**：定位与复制按钮在窄屏及长译文下可折行，320 / 360 / 414px 三档屏宽及六种界面语言不再溢出。

2026-12-10（429 限流护栏：用户侧不再看到限流报错）：

- 新增 `lib/src/rate_guard.dart`，职责单一：判定 429、计算等待、执行重发、维护全局节流。接入点在 `deepseek_api.dart` 六处发送函数内部，参数、返回类型、调用方签名全部未变，因此 400 参数降级后的重发也自动被覆盖。
- 等待策略：优先读 `Retry-After`，支持纯秒数与 HTTP-date 两种格式，解析失败退回指数退避；无提示时 1s → 2s → 4s → 8s → 16s，第六次起封顶 30s；每次叠加 0–500ms 随机抖动，避免同时重试形成二次冲击。
- 收敛与预算：单次等待硬上限 120s，`Retry-After` 超过该值即收敛；单次请求总等待预算默认 900s，可用环境变量 `DS_RATE_MAX_WAIT_SEC` 覆盖，耗尽后抛 `DsRateLimitExhausted`。
- 节流：发生 429 后进入 20s 冷却，冷却期内相邻请求间隔不小于 800ms；非冷却期零额外延迟。冷却状态全局共享，六条链路共用同一份。
- 429 响应体主动丢弃，避免连接池被挂起的连接占满。
- **不做任何模型路由**：重发闭包复用原请求，`model` 字段逐字节不变，不会因为某个模型限流就切到另一个模型。
- 报错文案不含 429 字样，写成「上游持续限流，已等待 X 秒、重试 N 次仍未通过」。
- 验证：本地 mock 服务前两次返回 429（`Retry-After: 1`）第三次返回 200，实测重试 2 次、耗时 2.01s、服务端命中 3 次，三者自洽；退避与 `Retry-After` 解析 25 项断言全过；控制流矩阵 8 个抛错点全部有护栏前置；新增代码行中 `model` / `route` / `fallback` 命中 0 处。
- 边界：服务端下发的 429 无法消除，只能吸收。若上游连续限流超过预算，仍会报错，但文案可读、不含状态码。
- 未覆盖链路（各自独立 HttpClient，仍可能把 429 抛给用户）：播客 SSE `doubao.dart`、搜索 `doubao_search.dart`（自带 global/direct 双路由重试）、实时语音 `doubao_realtime.dart`、视频理解 `doubao_video_ark.dart`、翻译 `doubao_translate.dart`、抖音百科 `doubao_wiki.dart`、媒体代理 `media_proxy.dart`、TTS `tts_edge.dart`、图片下载 `chat_handlers.dart`、X 推文 `xtweet.dart`。

2026-12-10（聊天图片去掉重复按钮）：

- 移除消息内图片下方的「放大 / 下载」两个按钮：点击图片本体本来就会打开灯箱，灯箱里已有预览、下载、关闭，图下再放一遍属于重复，还让每张图多占一行高度。
- `mdImageHtml()` 只输出 `<span class="dsc-md-fig">` + `<img>`，保留 `data-orig` 原图地址供灯箱取原图；同消息内图片去重、图片代理、点图放大事件委托全部不变。
- `dsc-doubao.css` 删除 `.dsc-md-figbar` / `.dsc-md-act` 两块规则，保留 `.dsc-md-fig` 与 `.dsc-md-img { cursor: zoom-in }`。
- 静态资源版本提升到 `20261210-nofigbar1`（CSS）与 `20261210-nofigbar2`（JS）。

2026-12-10（计费表补齐 + 编译修复）：

- 修复 `lib/src/token_cost.dart` 中 `doubao-seed-character-260628` 的 `TokenPrice` 缺 `hit` / `miss` / `out` 三个必填参数导致的编译错误（`dart analyze` 报 3 个 error，整包无法编译）。补入的值与 ≤32K 段一致（`hit: 0.16, miss: 0.8, out: 2.0`）；`costOf` 在 tier 非空时只取 `tierRate`，顶层三值对该模型是死值，金额零变化。
- 新增 GLM-5.3-Flash 计费：`glm-5-3-flash-260828`，`hit: 0.23, miss: 0.8, out: 2.8`，`flat: true`，火山方舟刊例价，前后端逐项一致。
- 新增 DeepSeek-V4-Flash 正式版计费：`deepseek-v4-flash-ga-260731`，`hit: 0.1, miss: 3.0, out: 9.0`，`flat: true`。
- 补齐 `deepseek-v4-1-flash-261017` 精确键，此前靠 deepseek 回落规则命中同价，金额从未出错。
- 两表前缀归并同步：`glm-5-3-flash`、`deepseek-v4-flash-ga` 裸名与未来版本号都归并到同一条单价。
- `dart analyze lib/` 输出 `No issues found!`。

2026-12-07（音频场景修复）：

- 修复了音频场景的已知问题，四个场景测试通过
- 分别测试了参考音频场景，参考视频场景，参考图片场景，直接文生音频场景
- 四种场景我全都正常，但是全部需要带上台词，因为1.5最新情况就是不支持不带台词的

2026-12-07（通话喇叭声 / 滋滋 / 电流声 修复）：

- 该问题已得到修复，并且测试正常

2026-12-07（思考链自动滚动）：

- 修复了思考链无法自动滚动的bug
- 并且作者建议你使用Chrome浏览器或者Edge浏览器进行运行该项目

2026-12-07（同传：一句一行）：

- 修复同传“说了好几句、原文和译文都只有一行”：旧规则只要上一行没有句末标点、下一个分片在 300ms 内到达就整段并回上一行；客户端又把 0.6 秒内的停顿压成 80ms，于是每一句都满足条件，`豆包 / 大模型 / 大语言模型 / 你好` 被永久拼成一行。
- 换行判据改为「有没有停顿」：两个分片之间音频完全连续（< 60ms）才并句，只要有停顿（含被桥接成 80ms 的短停顿）就另起一行；中文不再走粘连分支，英文只在小写/续接标点开头且上一行停在未收句状态时才续写。
- 时间戳不可用（上游没给 `start_time`，整场为 0）时不再默认“同段”：`beginLine()` 改用“上一行是否已收句”判断新句，`appendToLastLine()` 缺时钟时不把新句并回最后一行，去重规则只在拿到真实 `startTime` 时才启用后缀/子序列比对。
- 同一句被上游再发一遍（含分片边界与上一行末尾完全一致）由 `appendToLastLine()` 的归一化等值判断拦下，不会在下一行重复出现。
- 渲染快照的同文去重从“整块只留第一次”收成“最近 4 行窗口”：上游重发通常只隔一两行，而用户隔几句真的又说一遍（“好的。”）必须照常上屏，不能变成“语音读两遍、字幕只有一遍”。
- 新增回归：四句原文四行、三句译文三行、无停顿硬切仍并回一行、全程时间戳为 0 仍逐句分行、近处重复压掉/远处重复保留；`AST_FRONTEND_TESTS_PASS=60`，缓存版本提升到 `20261207-onesentence1`。
- Seed Audio 音频生成弹窗：翻译目标语言改为可选、默认「自动」。仅在带参考视频或参考音频时才携带翻译字段，两者都不传时不发翻译；视频参照留空（自动）由上游决定语种，音频参照留空默认中文。弹窗标签、占位与时长选项补齐中/英/日/韩/法/俄六语文案，静态资源版本提升到 `20261207-langsync1`。

2026-12-06（通话稳定性）：

- 修复语音通话、视频通话、同声传译“AI 说两句就断/完全没声”：隐藏的 WebRTC 回环 `<audio>` 会被 Android 单独 pause，而 AudioContext 仍是 running；现在 `KeweVoiceOut` 暴露 `resume()`，监听 `pause/stalled/ended`，三条链路在切前后台、focus/pageshow 时都会拉回媒体元素；`disconnected` 给 1.5 秒宽限再判定失败。
- 修复麦克风采集回调被 Chromium 当静音分支优化：采集负载从精确 `0` 增益改为 `1e-4`（约 -80dBFS，不可闻），并补 track `muted`、回调停滞、AudioContext 失效的看门狗；语音/视频/同传都能重取麦克风并只重建采集图。
- 下行 PCM 从固定 20ms 提前量改为自适应 60–180ms 预缓冲：每次真实欠载只加 20ms，稳定 2.5 秒后缓慢回退；`stop/reset` 造成的主动空档不计入欠载。
- 回声门控把 `AudioContext.outputLatency/baseLatency` 计入播放终点，避免 AI 自己的外放被当成用户抢答，导致回复被反复取消。
- 新增 `tool/call_stability_test.js` 38 项；全量 `tool/*_test.js` 通过。静态资源版本提升到 `20261206-callstable1`。
- 修复同传“一句话变两行、译文也跟着重复”：上游把同一句拆成“麦克风。小米之家。”后再发一次尾句“小米之家。”时，按句末标点后的完整后缀判定为重复，保留当前行不再另起一行；逗号/空格后的独立短句（Hello, Doubao. → Dou bao.）仍然分句。新增 3 个真机序列回归，`AST_FRONTEND_TESTS_PASS=53`。
- 2026-12-06 追加修复同传截图中的两类漏网重复：① 中文尾句没有句末标点（“豆包你好，同传译大模型语言”后再来“大模型语言”）；② 英文只是空格/断词被修订（“Hello, Doubao. Sim ult aneous interpretation”后再来“Simultaneous interpretation”）。去重改为归一化后缀比对，中文≥3 字、英文≥8 字符且优先多词，并用 `startTime` 与上一段 `finalEnd` 限制在 1.6 秒内，避免吞掉隔很久真的重复说的话；当前行和已收行历史两处都拦截，渲染前再用 `visibleSubtitle()` 做一次快照归一化，连续重复行/断词尾句不会进入 DOM。新增真机截图回归（含 3 字“自动化。”尾句），`AST_FRONTEND_TESTS_PASS=56`，缓存版本提升到 `20261206-astdedup4`。
- 语音/视频通话字幕去掉“展开/收起”：语音字幕默认按内容完整展开，不再限制为 240px 小窗，长对话交给外层通话舞台滚动；视频通话删除顶栏 `↕` 按钮和 `24vh` 限高，字幕默认占到上下控件之间，只有超长内容才在容器内滚动。静态资源版本提升到 `20261206-callsubs1` / `20261206-videosubs1`，`PIP_TEST_PASS=74`、`REALTIME_VIDEO_UI_TESTS_PASS=12`。
- 修复视频通话原生画中画字幕：进入 PiP 后同时绘制「用户刚说的」和「豆包正在流式回复的」两行，豆包不再等整轮说完才出现；字幕 delta 每 100ms 主动刷新 PiP，不依赖被后台节流的 260ms tick。
- 修复视频通话回复音频卡顿/无声：下行 PCM 单独加厚到 120–300ms 抖动缓冲；PiP 打开时不再清空正在播放的音频队列；播放异常会计数并在连续 25 块失败后重锚时间轴；播放上下文被系统 close 后自动重建；会话建立时强制后端回到 remote 播放，避免 `output_audio.delta` 被 Termux 本地播放器吞掉；PiP 期间每秒恢复一次 AudioContext/回环 `<audio>`。
- 静态资源版本提升到 `20261206-videopip1`；`AUDIO_PCM_TEST_PASS=74`、`PIP_TEST_PASS=77`、`REALTIME_VIDEO_UI_TESTS_PASS=16`，全量 `tool/*_test.js` 通过。

## ⚡ 先装这些（30 秒）

> **只装 Dart 不够。** 后台通话/朗读要 `ffplay`，屏幕共享要 `ffmpeg + adb`，自动化要 `Python + ADBKeyboard`。

```bash
pkg update && pkg upgrade -y
pkg install -y git dart python ffmpeg android-tools termux-api
```

装完先自检，**每一项都要有输出**：

```bash
for c in dart python3 ffmpeg ffplay adb; do
  command -v "$c" >/dev/null 2>&1 && echo "✅ $c" || echo "❌ 缺 $c"
done
```

> [!WARNING]
> 如果 `ffplay` 显示 ❌：**先执行 `pkg install -y ffmpeg`**；仍然没有就执行 `pkg install -y ffplay`。没有 ffplay 时后台通话会回退 AAudio/sox，而 sox 在后台会被 PulseAudio 掐断，日志就是 `Connection terminated: Operation not permitted`。
>
> 装完依赖后**重启 Kewe**；后台通话日志应出现 `🔊 本地播放器已启动（ffplay，owner=video-...）`，不再出现 `sox-play`。

Android 还必须装两个 App：

- **Termux:API**（F-Droid）→ 再执行 `pkg install termux-api`
- **ADBKeyboard**（中文/emoji 自动化）→ 下载 APK 并启用 `com.android.adbkeyboard/.AdbIME`

详细步骤见下方「环境要求与安装（详细）」。

## 环境要求与安装（详细）

### 依赖清单

| 依赖 | 是否必需 | 用途 | 安装与验证 |
| --- | --- | --- | --- |
| **Dart SDK 3.x** | 必需 | 运行后端 `bin/main.dart` | `pkg install dart`；`dart --version` |
| **Python 3** | 自动化必需 | `auto.py` / `doubao_auto.py` 的 ADB 自动化 | `pkg install python`；`python3 --version` |
| **ffmpeg** | 后台音频、屏幕共享必需 | 屏幕共享编码、TTS 备用转码 | `pkg install ffmpeg`；`ffmpeg -version` |
| **ffplay** | 后台通话播放必需 | 后台本地播放首选；走 SDL / OpenSL ES，不依赖 PulseAudio | 随 `ffmpeg` 安装；独立包用 `pkg install ffplay`；`ffplay -version` |
| **ADB（android-tools）** | 屏幕共享、自动化必需 | 本机无线调试、点击/输入、截图 | `pkg install android-tools`；`adb version` |
| **Termux:API + termux-api** | 后台保活、朗读需要 | `termux-wake-lock`、`termux-media-player` | F-Droid 装 Termux:API App；`pkg install termux-api`；`termux-wake-lock` |
| **ADBKeyboard** | 中文/emoji 自动化需要 | 通过广播向其他 App 输入 Unicode 文本 | 下载 APK 安装并启用，见下 |
| **git** | 拉代码 | `git clone` / `git pull` | `pkg install git`；`git --version` |
| **sox** | 可选旧回退 | 没有 ffplay / AAudio 时兜底 | `pkg install sox`；不推荐长期依赖 |

Python 脚本只使用标准库，不需要 `pip install` 任何包。

### Termux 一次装完

```bash
pkg update && pkg upgrade -y
pkg install -y git dart python ffmpeg android-tools termux-api
```

`ffmpeg` 包正常会同时提供 `ffmpeg` / `ffplay` / `ffprobe`。如果 `ffplay -version` 提示找不到命令，再补装：

```bash
pkg install -y ffplay
```

### ADBKeyboard（中文 / emoji 输入）

ADB 自带的 `input text` 只能稳定输入 ASCII；中文、日文、emoji 需要 ADBKeyboard 作为输入法接收广播。项目里的 `auto.py` / `doubao_auto.py` 会优先走 ADBKeyboard，失败再回退剪贴板或逐个 keyevent。

> 下面的 `adb install` / `ime` 命令要求 adb 已连上本机（见下一节「ADB 无线调试」）；还没连上时，直接在手机浏览器下载 APK 安装，再手动到「设置 → 系统 → 语言和输入法」启用 ADBKeyboard。

1. 下载并安装 APK（也可以在手机浏览器里下载后点击安装）：

```bash
curl -L -o ~/ADBKeyboard.apk \
  https://raw.githubusercontent.com/senzhk/ADBKeyBoard/master/ADBKeyboard.apk
adb install -r ~/ADBKeyboard.apk
```

2. 在手机上启用并切换输入法：

```bash
adb shell ime enable com.android.adbkeyboard/.AdbIME
adb shell ime set com.android.adbkeyboard/.AdbIME
```

3. 验证：

```bash
adb shell ime list -s | grep com.android.adbkeyboard
```

看到 `com.android.adbkeyboard/.AdbIME` 即可。项目脚本执行自动化时会保存并恢复原输入法；也可以手动在「设置 → 系统 → 语言和输入法」切回常用键盘。

### ADB 无线调试

屏幕共享和自动化需要本机 adb 以 `uid=2000(shell)` 连接：

```bash
adb connect 127.0.0.1:5555
adb devices
adb -s 127.0.0.1:5555 shell id   # 应包含 uid=2000(shell)
```

Android 11+ 先在「开发者选项 → 无线调试」里配对；`adb connect` 失败时，用无线调试页显示的配对端口执行 `adb pair 127.0.0.1:<配对端口>`，再 `adb connect 127.0.0.1:5555`。项目自带 `./adb_up.sh`，可做一次检查与重连。

### Termux:API

1. 从 F-Droid 安装 **Termux:API**（必须与 Termux 同签名、同来源）。
2. 安装命令行工具：

```bash
pkg install termux-api
```

3. 验证：

```bash
termux-wake-lock
termux-media-player info
```

后台通话/朗读依赖 `termux-wake-lock`；后端 TTS 优先用 `termux-media-player`，没有它才用 ffplay。

### 桌面环境

Linux / macOS 只需 **Dart 3.x + Python 3 + ffmpeg（含 ffplay）**。ADB、ADBKeyboard、Termux:API 仅在 Android 的屏幕共享、自动化和后台保活场景需要。启动时把 `DSH_BASE` 指向仓库目录即可。

## ⏸ 部分功能暂停开发（2026-12-03）

多语言语音 / 音视频通话仍暂停新功能开发；**同声传译 AST 2.0 已恢复主动维护**，本轮完成上游会话无缝续接、日语目标语种、音视频字幕透明化、媒体音量与后台音频保活改造。

| 功能 | 状态 | 暂停原因（均为上游硬约束，客户端无法突破） |
| --- | --- | --- |
| 多语言语音 / 音视频通话 | 暂停开发 | 端到端实时语音模型（Seeduplex）官方只保证中文与英语（文档原话：“端到端模型仅对中文有较好支持，其他语种效果暂时还不能保证”）；公版精品音色（Vivi / 小何 / 云舟 / 小天）与语种强绑定，非中英目标语言只能放弃音色指定走复刻。 |

同传的 S2T/S2S 通道、字幕、断线重连、`denoise` 与三种回声模式均保留并持续维护；中英通话不受影响。多语言通话的恢复条件仍是上游开放对应能力。

## 本次修复（2026-12-05：同传字幕不跟随最新译文）

用户反馈同传连续说话时，页面停在表单/上半屏，最新一行译文在可视区外，看起来像“越说越看不见译文”。根因不是字幕没生成，而是滚动层级错了：

- `.dsc-ast-text` 只负责字幕框内部滚动；手机端整张 `.dsc-ast-card` 自己也在滚动。`renderText()` 仅设置 `textEl.scrollTop = textEl.scrollHeight`，没有移动卡片，所以译文框底部永远停在卡片可视区之外。
- 修复：新增 `pinSubtitle()`，在每次原文/译文更新后同时做两件事——字幕框内部滚到最后一行；按字幕框与卡片的 `getBoundingClientRect()` 计算位移，把字幕框底部滚进卡片可视区。上方溢出时反向校正，已完整可见时不动。
- 写入文本后布局可能尚未完成，`requestAnimationFrame` 再校正一次；桌面端双栏和手机端单栏共用同一逻辑。
- 验证：`node tool/ast_frontend_test.js` 47 项通过，新增“卡片跟随最新译文”与“上/下溢出位移”两项；`node tool/voice_out_test.js` 57 项通过。缓存版本升到 `dsc-interpret.js?v=20261205-astscroll1`。

## 本次修复（2026-12-05：长通话「只出字幕不出声」）

用户反馈通话 60～90 分钟后模型仍然出字、却完全没有声音。先排除上游：**文字与音频走同一条 WebSocket、同一份鉴权**，token 或会话过期会同时掐掉字幕和声音，不会只停音频；字幕持续到达说明上游会话与鉴权都还活着。根因在本地播放管线：

- **根因（可复现）**：`audio-pcm.js` 用 `pipe.nextTime` 当补静音的长度基准。正常排程时它是绝对播放时钟；但 `stop()`（用户打断 / 抢答取消）与 `reset()`（切后台回来）会把 `nextTime` 归零。下一次 `push` 便按 `now + 20ms - 0` 申请静音缓冲 —— 等于把**整通电话已经过去的时长**当成要补的静音。90 分钟时申请 **259,200,960 样本 ≈ 989 MB**，`createBuffer` 直接抛错；`nextTime` 仍停在 0，之后每一帧都在同一处抛错，于是字幕照常、声音永久消失。设备内存越小，触发越早（30 分钟处已需 330 MB）。
- **修复**：补静音以「播放时钟」为锚点（最多 20ms），并给单次补白加 0.5s 硬上限；`stop()` / `reset()` 后时间轴对齐当前 `currentTime`，不再归零；主缓冲申请失败如实返回 false，不再把异常抛进消息回调。
- **不伪造声音**：播放失败时 `gotAudio` 保持 false，交给既有的 Edge TTS 兜底把这一句读出来；同时弹出「音频播放失败」提示（六语词条复用，不新增）。连续 25 块失败自动重排时间轴，避免一处异常永久卡死。
- **验证**：`node tool/audio_pcm_test.js` 61 项（含 90 分钟逐分钟打断、8 小时逐小时切后台，补白始终 960 样本）；`node tool/duplex_audio_test.js` 25 项；`dart analyze` 全仓 No issues found。修复前 90 分钟处 `push` 失败且异常为 `NotSupportedError`，修复后同一场景 960 样本 / 3.8 KB、持续出声。

## 本次修复（2026-12-05：切后台 / 锁屏通话继续出声 · 方案 A）

补完上一条之后还有一个独立问题：**通话中切到别的 App 或锁屏，声音会停**。这不是同一条根因——页面在前台时一切正常，一旦隐藏就哑。

- **原因**：浏览器只对**媒体元素**（`<audio>` / `<video>`，含 MediaStream、配 Media Session）承诺后台播放；`AudioContext.destination` 直出 PCM 没有任何后台保证，页面隐藏后上下文会被挂起甚至冻结。原来的「静音锚点」也救不了：`gain = 0.0000001`（-140 dBFS）转 16bit 正好量化成 0，振荡器 40 Hz 手机扬声器根本放不出——Chrome 判定「有没有在发声」看的是实际信号能量，全零等于静音，不享受后台豁免。
- **为什么不改回媒体元素**：`dsc-realtime-video.js` 里记过一条教训——`MediaStreamDestination → <audio>` 两条时钟互相漂移，会持续滋滋/爆音。为了后台出声把已经修好的杂音问题放回去，不划算。
- **方案 A（已落地）**：页面隐藏时，把上行 24k PCM **交给 Termux 侧播放器出声**（`ffplay`；没有则进程内 AAudio；再没有则 `sox play`），浏览器只收文字/字幕；回到前台立刻收回播放权，恢复页面内播放。进程级播放不受浏览器后台策略约束，锁屏、切 App、息屏都能继续说话。
- **交接协议**（自定义控制帧，不转发上游）：浏览器 → `{type:'kewe.playback',mode:'local'|'remote'}`；服务端 → `{type:'kewe.playback',mode,ok,code,message}`。本地播放期间服务端只把 `response.output_audio.delta` 喂给播放器、**不再下发浏览器**（否则两端同时出声＝回声）；同时每轮第一块音频回一条 `{type:'kewe.playback.audio'}`，让前端确知「本轮确实由本机出声」，从而跳过 Edge 兜底——不依赖上游是否发送 `output_audio.started`。
- **不假装成功**：找不到播放器返回 `local_playback_unavailable` 并提示 `pkg install ffmpeg`（或 `pkg install sox`）；播放器中途退出返回 `local_playback_stopped` 并把播放权交还浏览器，前端照旧弹「音频播放失败」。页面仍在后台时对「启动成功后意外退出」最多自动重启 3 次（回到前台重置额度），不会无限重试，也不会用假音频顶替。
- **不会叠音**：后台本地播放期间，语音通话记录 `localAudioStarted`，`sayNow()` 跳过 Edge TTS 兜底，避免服务端播放器与浏览器 Edge 同时读同一句。
- **开关**：`KEWE_CALL_PLAYER` 自定义播放器命令（`@RATE@` 占位采样率），`KEWE_LOCAL_PLAYER=0` 关闭后台本地播放。
- **一个设备相关的前提**：后台外放时，声音由 ffplay 进程输出，Chrome 的软件回声消除只参考它自己的播放流，可能把这部分声音当成「用户说话」。多数手机的硬件 AEC（VOICE_COMMUNICATION 采集）能连系统混音一起消掉，个别机型/外放音量很大时可能出现自问自答。**戴耳机或回到前台即恢复页面内播放与原有回声消除**；这是方案 A 的固有取舍，不是新增 bug。
- **验证**：`dart run tool/duplex_player_test.dart` 34 项（探测顺序 / 环境变量覆盖 / 音频帧解析 / `cat` 代播放器的真实启停与灌数据 / 前端接线）；`node tool/audio_pcm_test.js` 61 项、`node tool/duplex_audio_test.js` 25 项、其余 14 个前端回归全绿；`dart analyze` 全仓 No issues found。

## 本次修复（2026-12-05：后台播放被 sox/PulseAudio 掐断）

用户反馈音视频通话切后台几秒后本地播放器退出，日志为：

```text
本地播放器意外退出（code=0：play FAIL sox_ng: 'default' error writing to audio device: Connection terminated: Operation not permitted)
```

字幕仍在增长，说明上游 WebSocket、Dart 主进程都活着，死的只是「出声」这一段。

- **根因**：`sox play` 的输出走 Termux 的 PulseAudio。PulseAudio 是 Termux 拉起的**独立子进程**；浏览器/通话切后台后，Android 会按后台进程/音频焦点策略回收或断开它。SoX 把「PulseAudio 连接被终止」当成写设备失败，打印 `Connection terminated: Operation not permitted` 后正常退出（所以 `code=0`）。Dart 主进程不受影响，于是出现「一直有字幕、没有声音」。
- **修复顺序（2026-12-05 晚更新）**：后台本地播放改为 **ffplay → AAudio → sox**。ffplay 走 SDL / OpenSL ES，不依赖 PulseAudio，优先使用；没有 ffplay 时才用新增的进程内 **AAudio**；sox 只做最后兜底。AAudio 的细节：
  - 不依赖 PulseAudio，没有额外子进程可被回收；
  - 上行 24k 单声道 PCM 在进程内 2 倍重采样到 48k（`duplexUpsample24kTo48k`）；
  - 只用 `AAudioStream_write(timeout=0)` 非阻塞写，250ms 队列上限，满了丢最旧帧，绝不卡住 WebSocket；
  - 建流失败、采样率不是 48k、写入报错都会**如实回退**到 ffplay/sox，不会假装成功；
  - `KEWE_AAUDIO=0` 可关闭；`KEWE_CALL_PLAYER` 自定义播放器仍最先；有 ffplay 时 ffplay 优先于 AAudio。
- **修复（语音朗读）**：`backend_tts.dart` 的后端朗读改为**优先 `termux-media-player`**（Termux:API 的 Android MediaPlayer），`ffplay` 降为第二选择。这样即使 ffplay 存在，也不会再因为 PulseAudio 被回收而中断朗读。
- **同声传译**：沿用页面隐藏 `<audio>` 媒体流 + WebRTC 回环 + 8 秒音频上下文心跳，不经过 PulseAudio 子进程，本轮不改协议；通话/同传的 Termux wake lock 保持不变。
- **验证**：`tool/aaudio_player_test.dart` 用 Linux `libaaudio.so` 桩跑通建流/写入/停止 12 项（先 `gcc -shared -fPIC -O2 -o /tmp/aaudio-stub/libaaudio.so tool/aaudio_stub.c`，再 `LD_LIBRARY_PATH=/tmp/aaudio-stub KEWE_AAUDIO_TEST=1 dart run tool/aaudio_player_test.dart`）；`tool/duplex_player_test.dart` 扩到 60 项（含 ffplay/AAudio 回退顺序、24k→48k、外部播放器增益、朗读优先 MediaPlayer）；全量 9 个 Dart 回归与 `dart analyze` 全绿。

## 本次修复（2026-12-05：外部提示词注入改为一条一文件）

- **旧实现**：开发者工具里的注入提示词全部存在 `deepseek_chat/devtools/inject_prompts.sts`，一行一条。外部编辑时所有提示词挤在一个文档里，改一条容易串行/误删，也无法一条一条单独备份。
- **新实现**：改为 `deepseek_chat/devtools/prompts/` 目录，**每条提示词一个独立 `.md` 文档**。文档用 front matter 保存 `id` / `title` / `createdAt`，分隔线后的正文就是提示词内容；改一条只动它自己的文件。
- **兼容旧数据**：首次启动自动把旧 `inject_prompts.sts` 拆成独立文件，原文件重命名为 `inject_prompts.sts.migrated.bak`，不丢内容、id 不变（前端已注入状态继续有效）。清空全部后不会因为重启又回种初始两条。
- **外部直接放文件**：往 `prompts/` 里放 `.md` / `.txt` 即可被读取；有 front matter 按元数据读，没有时第一行 `# 标题` 作标题、其余作正文，连标题行都没有就用文件名作标题。
- **接口不变**：`GET/POST/DELETE /api/ds-devtools/prompts` 仍按 `id` 操作；前端注入协议、聊天侧 `injectedPrompts` 拼接逻辑完全没动。
- **验证**：`tool/devtools_prompt_files_test.dart` 26 项（初始化两条独立文件、增删改只动单文件、外部文档读取、清空不回种、旧文件迁移与备份）；全量 Dart/JS 回归与 `dart analyze` 全绿。

## 本次修复（2026-12-05：通话音量 · Edge TTS 后台存活 · 顶栏留白）

这一轮解决三件互相独立的事，都能在不改上游协议的前提下落地。

### 1. 通话与同传改走「电话音量」

- **现象**：通话和同传的声音按媒体音量走，媒体音量已经拉满，人声还是偏小；把媒体音量调大会连音乐一起炸耳朵。
- **做法**：新增 `kewe-voice-out.js`，把页内播放流接进一条本机 WebRTC 回环——`MediaStreamDestination → RTCPeerConnection（本机 offer/answer 互换）→ 隐藏 <audio> 播远端音轨`。系统会把这条远端音轨按 **USAGE_VOICE_COMMUNICATION / STREAM_VOICE_CALL** 处理，音量键调的就是通话音量，和打电话同一条链路。
- **接入点**：语音通话 `ensurePlayGraph()`、视频通话 `setupPlaybackGraph()` 都把 `KewePcm` 的 sink 指向回环；同传 `dsc-interpret.js` 用 `V.playDest.stream` 建回环。三处默认 `forceSpeaker: false`，先保证回环的默认通话音频输出一定有声；`forceSpeaker: true` 只作为确认机型 `setSinkId` 可用时的外放增强开关，不再把 `setSinkId` 失败当成整条回环失败。三处同时保留极低音量隐藏 `<audio>` 锚点，避免部分 Android WebView 把纯 Web Audio 判成无媒体而整通静音。
- **失败必回退**：SDP 失败、`play()` 被自动播放策略拒绝、连接 `failed` 任一发生，立刻 `setSink(D.play, ctx.destination)` 接回扬声器，不会变哑；`onFail` 在运行中也能触发回退。
- **开关**：`localStorage['kewe_voice_stream'] = '0'`，或地址栏加 `?voice=0`（会自动持久化），整体退回媒体音量直连。
- **防杂音**：回环 SDP 把 opus 调成 `maxaveragebitrate=128000;stereo=0;sprop-stereo=0;useinbandfec=1`（默认码率偏低，经通话链路重采样后高频先被砍，听感是持续沙沙声）；`close()` 会停掉源音轨，避免重建后两条通路同时出声形成梳状滤波。
- **已知取舍**：`MediaStreamDestination → <audio>` 曾因两条时钟漂移产生滋滋声（`dsc-realtime-video.js` 有记录），WebRTC 的 NetEq 自适应缓冲理论上能吸收漂移，但本环境无法真机验证；真机上若出现杂音，用上面的开关先退回媒体音量，确认是否回环引起。

### 2. 朗读固定走浏览器前端（2026-12-06 回退）

- **结论**：Termux 后端播放器在后台会被系统杀死，无法保证完整读完；消息朗读、翻译朗读、通话朗读全部固定由浏览器前端播放，运行期不再调用 `/api/doubao/tts/speak`、`/tts/status`、`/tts/stop`。
- **消息朗读**：`deepseek-chat.js` 的 `BACKEND_TTS_FIRST = false`，`speakMessage` 只走 `playTTSChunks`；仍按语言逐块合成（保留多语言音色与失败补试），但前端会剥掉每块的 ID3v2 / Xing(Info) 时长头后合并成一份连续 MP3，只创建一个 `<audio>` 播放。旧实现用 `AudioContext`（Web Audio）排程，Android WebView 切后台会挂起上下文，这是「读到一半停住」的根因。
- **翻译/通话朗读**：`window.dscSpeakTrans`、通话人声只走 `POST /api/doubao/tts/raw` 拿 Blob，前端 `<audio>` 播放；播完/停止/切换/退出时 `revokeObjectURL`。
- **切后台**：不再把剩余正文交给 Termux；消息/翻译都只用一个 HTML 媒体元素（`<audio>`）播放，切后台由系统继续原生播放，不依赖页面定时器或 AudioContext。`BackendTts` 服务端代码保留用于旧版本兼容与临时文件清理，但当前前端链路不再调用。

### 3. 打开页面时顶栏下滑、上方留白

- **真正根因**：`#deepseekChatApp .dsc-topbar` 的 `padding-top: calc(8px + env(safe-area-inset-top))`。App 内置浏览器的 WebView 已经把页面整体下移过（页面并不在状态栏下面），却仍然上报了一个约 46px 的 `safe-area-inset-top`，顶栏再让一次，就多出一条 46px 的白色空带——截图上那条白边就是顶栏自己的 padding，颜色和顶栏背景一致，所以看起来像页面被推下去了。
- **修复**：基础规则只留 `padding: 8px`（桌面 10px），安全区只在 `@media (display-mode: standalone)` / `(display-mode: fullscreen)` 下才叠加——那是真的全屏、内容确实压在状态栏下面。普通标签页、App 内置 WebView 一律不让。
- **附带**：`keweTopbarIn` 去掉 `translateY(-12px)` 改纯淡入 0.22s、移动端禁动画（这一段是第二个、更小的抖动来源），顶栏 `nowrap + overflow:hidden` 防止按钮换行撑高。

### 4. 多语言
顶栏、面板、新增提示全部复用既有词条：`セッション一覧` / `新規セッション` / `その他の機能` / `言語を切り替え` / `音声の再生に失敗しました` / `音声生成に失敗：{0}` 等在 ja/zh/en/ko/ru/fr 六份 locale 中均已存在，`i18n/locales/fixes.js` 也已覆盖 `全モデルの最大出力を選択`、`リアルタイムコンテキストを表示`。**本轮没有新增词条**，`node tool/i18n_dict_test.js`（2321 项）、`node tool/i18n_locales_test.js`（1597 项）、`node tool/i18n_inline_tables_test.js`（78 项）与各面板专项回归全绿。

### 回归

- `node tool/voice_out_test.js` 67 项：无 WebRTC / 开关关闭 / `?voice=0` / SDP 失败 / 自动播放被拒 / `ontrack` 接线 / `close()` 清理与停源轨 / `setSink()` 三次切换 / opus 参数 / 顶栏安全区规则。
- `dart run tool/duplex_player_test.dart` 69 项：通话音频回环、前端播放、朗读接口与 AAudio 回归。
- 全量：19 个 JS 脚本与 Dart 回归全绿；`dart analyze` 全仓 No issues found。

### 5. 朗读临时文件与音频扩展名（同轮补充）

- **翻译朗读不再落盘**：`window.dscSpeakTrans` 的页内路径从 `/api/doubao/tts` 改为 `/api/doubao/tts/raw`，后端直接返回音频字节，不 `saveDbBlob`、不进 `ds_files`；前端 Blob URL 在播完/停止/切换文本/退出翻译页/播放失败时全部 `revokeObjectURL`。页面已隐藏时也不再走 `/api/doubao/tts/speak`，固定由浏览器播放。
- **消息朗读临时文件零残留**：`BackendTts` 增加 `_files` 清单、每 5 分钟 `startJanitor()` 巡检、`stop()` 批量删除；`_removeFile()` 在 unlink 失败时按 0/120/300/700ms 退避重试并 `rm -f` 兜底，最后才截断 0 字节；清理定时从 16kbps 的 `bytes/2000` 修正为 48kbps 的 `bytes/6000 + 3s`，读完不会再多留约 3 倍时长。写入失败产生半截文件也会立即删除。
- **`.backup_tmp` 运行期清理**：启动仍整目录删除，新增每 10 分钟清理超过 1 小时的临时归档与空 staging 目录；备份 `finally` 先关 `RandomAccessFile` 再删 tar；恢复过程的活动 staging 目录不会被巡检误删。
- **音频扩展名按真实文件头**：新增 `lib/src/audio_format.dart`，按 `RIFF/WAVE`、`ID3`、MPEG 帧同步、`OggS`、`fLaC`、`ftyp`、ADTS AAC 识别真实格式。Seed Audio 默认请求 WAV，落盘前用文件头复核文件名/MIME/返回 `format`；`saveDbBlob` 对 `category='audio'` 强制扩展名服从 MIME，避免再把 WAV 写成 `.mp3`。历史 `ds_files` 音频下载时也会读前 64 字节，真实 WAV 则以 `audio/wav` 和 `.wav` 下载，不重编码、不改原文件。

## 本次修复（2026-12-06 第 4 轮：Edge 账号数据未渲染 · 快照串号）

用户反馈 Edge 打开后“账号数据全部没有了”，截图里会话搜索 `admin` 显示“没有匹配的会话”，但聊天区仍残留一条旧消息。根因不是服务器删了数据，而是：

- `localStorage` 会话快照没有按账号隔离，Edge 里上一个账号的快照会先被画到屏幕上；后端随后返回当前账号的空列表，列表虽然清了，但消息区没有清，于是出现“列表空、聊天还在”的假象。
- 会话搜索框只过滤**会话标题**，输入 `admin` 不会搜索聊天正文；没有标题含 `admin` 的会话时必然显示“没有匹配的会话”，不代表账号数据丢失。

修复：

- `dsc_snap_sessions_v1` / `dsc_snap_msgs_v1` / `dsc_snap_lastSession_v1` 全部追加 `:<userId>` 后缀；未确认账号时完全不读不写快照。
- `loadSessions()` 改用 `cache:'no-store'`；后端返回空列表或当前会话不在列表时，立即清空消息区、当前会话和对应快照，不再把上一账号的聊天留在屏幕上。
- 登录、注册、跨浏览器迁移、退出登录时清理快照；账号菜单顶部新增「当前账号」显示，方便确认 Edge 是否登录了另一个账号。
- 增加六语提示“当前账号没有会话，请确认登录的是同一个账号；换浏览器请用「登录到其他浏览器」”。
- 会话搜索为空时新增「清空搜索，显示全部」按钮，并在空状态显示当前账号 `@用户名`；侧栏从 `translateX(-100%)` 打开后延迟强制重绘一次，避免 Edge 移动端 ResizeObserver 不触发时列表空白。
- 会话搜索框由 `<input>` 改为 `contenteditable` 搜索区：浏览器的密码管理器/表单恢复只认表单控件，不再把当前账号名自动灌入搜索框；同时删除“填充后延时清空”的兜底，搜索内容完全由用户控制。
- i18n 翻译器跳过 `.dsc-session-search-input`，用户正在输入的搜索词不会被语言包改写；占位符与无障碍标签随六语切换（`搜索会话...` / `Search sessions...` / `セッションを検索...` 等）。六语语言包版本统一升到 `20261206-i18n5`，修复中文界面残留日文按钮。
- 输入框初始占位从省略式「发送消息，或长按…」改为完整句「发送消息，或长按说话」，六语同步补齐；窄屏实测文本宽度均小于输入框宽度，不会再被 CSS 省略。

验证：全量 `tool/*_test.js` 通过；`i18n_ui_regression_test.js` 新增快照隔离与账号菜单静态断言；`i18n_locales_test.js` 1642 条通过。

## 本次修复（2026-12-06 第 3 轮：HTTP 画中画误判 · Edge/OPPO 跨浏览器登录）

- **HTTP 局域网画中画被误杀**：根因不是浏览器不支持，而是 `dsc-pip.js` 用 `isSecureContext` 做了一票否决。实测 `http://局域网IP` 页面在 Chromium/Edge 中 `isSecureContext=false`，但 `document.pictureInPictureEnabled=true`、`requestPictureInPicture()` 真实可打开 PiP。现已删除安全上下文门禁。
- **厂商浏览器 `pictureInPictureEnabled=false` 不再误报**：该属性只是提示位，部分 OPPO/厂商浏览器有真实 `requestPictureInPicture()` 却返回 false。现在只信真实方法是否存在；标准 API 是空壳抛错时继续回退 `webkitSetPresentationMode('picture-in-picture')`。
- **PiP 状态跟踪补齐**：新增 `__kewePipActive` 事件标记，兼容不实现 `document.pictureInPictureElement` 的厂商浏览器；`leavepictureinpicture` 与 `webkitpresentationmodechanged` 都会清理状态，避免按钮一直显示“退出画中画”。
- **Edge 打开没有账号数据**：不是服务器数据被删，而是浏览器的 HttpOnly 登录 Cookie 互不共享。账号菜单新增「登录到其他浏览器」：旧浏览器生成 2 分钟、一次性迁移链接，Edge/OPPO 打开后自动兑换成自己的会话 Cookie，账号聊天、知识库、文件原样回来，不需要重新输入密码。
- **登录 Cookie 改为 `SameSite=Lax`**：从 OPPO 浏览器/其他 App 直接跳转打开 Edge 时，顶层导航也能带上已有会话；HttpOnly 保持不变。
- **验证**：`tool/pip_test.js` 74 项、`tool/ast_frontend_test.js` 50 项通过；全量 `tool/*_test.js` 全绿；`dart analyze lib bin` 零问题。真实 Chromium 在 `http://9.120.231.180:8088`（非安全上下文）实测 `KewePip.supported()=true`、打开/关闭 PiP 成功；本地起的 Dart 服务实测注册 → 生成迁移链接 → 新无 Cookie 浏览器打开链接 → `/api/auth/status` 返回已登录、URL 自动清掉 `kewe_handoff`。

## 本次修复（2026-12-06 第 2 轮：同传字幕错位 · 通话字幕展开 · OPPO 画中画兼容）

- **同传字幕“慢一句/显示上一句”**：删除 `flushCurrent()` 里“译文行数不能超过原文”的强制合并。旧逻辑在译文行数追平原文字数后，会把下一句全新译文并进上一行；一旦被相似度规则误判成尾部修订，就会出现语音已经读了 `hello`、屏幕还停在上一句。现在原文/译文各自按 `startTime` 分行，允许短暂行数不一致，绝不吞新句。
- **新句不被旧行吞掉**：`sameSentenceRevision()` 的后缀、前缀包含、子序列规则只在同一 `startTime` 内生效；不同 `startTime` 的新句即使碰巧是上一行的结尾（`Hello, Doubao.` 后的独立 `Hello.`/`Dou bao.`）也独立成行。迟到的同句分片仍通过 `appendToLastLine()` 并回最后一行。
- **画中画字幕同步**：`astPipLines()` 不再只读 `srcHist/tgtHist`，而是把当前正在说的 `srcText/tgtText` 也算进去；`renderText()` 每收到一条字幕就调用 `KewePip.refresh('ast')`，切后台定时器被冻结时悬浮窗也不会停在上一句。
- **视频/语音通话字幕默认完整展开**：视频通话删除顶栏 `↕` 按钮和 `24vh` 紧凑限高，字幕区默认占到上下控件之间，只有超长内容才内部滚动；语音通话同样去掉「展开字幕 / 收起字幕」，字幕区按内容完整展开，长对话交给外层舞台滚动。六语文案已补齐，320px 窄屏顶栏与四键工具栏实测不溢出。
- **OPPO/厂商浏览器 PiP 兼容**：能力检测改为用真实 `<video>` 实例探测，不再强依赖 `document.pictureInPictureEnabled`；同时支持标准 `requestPictureInPicture()` 和 WebKit `webkitSetPresentationMode('picture-in-picture')` 回退。原生关闭监听同时覆盖 `leavepictureinpicture` 与 `webkitpresentationmodechanged`。
- **Android 屏幕共享不再一刀切 ADB**：优先调用浏览器 `getDisplayMedia()`（OPPO 自带浏览器/Edge 可用时直接原生共享），`video:true` 作为约束不兼容时的第二次尝试；只有 API 不存在或明确不支持时才回退 Termux ADB。`pointerdown` 预热 PiP、`click` 再 `getDisplayMedia` 的手势拆分保持不变，避免抢走屏幕选择器激活。
- **验证**：`tool/pip_test.js` 74 项、`tool/ast_frontend_test.js` 50 项通过；全量 `tool/*_test.js` 全绿。桌面 Chromium 实测 PiP 打开/关闭/640×360 视频轨、同传当前句进入 PiP、视频与语音字幕展开/收起、320px 布局。Android 真机与 OPPO 自带浏览器的 PiP 生命周期仍需在设备上最终验收。

## 本次新增（2026-12-06：三端原生画中画）

- **入口**：实时音视频通话顶栏右侧 `⧉`；豆包语音通话底部「画中画」；同声传译操作区「⧉ 画中画」。三处都用浏览器原生 `HTMLVideoElement.requestPictureInPicture()`，不伪造悬浮窗。
- **统一模块**：新增 `dsc-pip.js`。纯音频的语音通话/同传没有视频元素，用 `640×360` canvas 画状态卡（标题、状态、最后一行字幕、波形、计时），`canvas.captureStream(6)` 生成视频轨后交给隐藏 `<video>` 请求画中画；视频通话把 `#dscVcVideo` 的摄像头/屏幕共享帧复制到画中画画布，画中画自身始终使用稳定的 canvas 流，避免切换 `srcObject` 时退出。
- **屏幕共享手势**：`requestPictureInPicture()` 会消耗一次 transient activation，和 `getDisplayMedia()` 抢同一个 click 会让屏幕选择器打不开。因此共享按钮改为 **pointerdown 先预热 PiP、click 再 `getDisplayMedia`**；两次独立手势各用各的激活。屏幕流拿到后画中画自动从“准备共享”切成真实画面；取消选择、无视频轨、共享结束都会自动收掉本模块开的 PiP，用户手动开的 PiP 不误关。
- **清理**：原生 PiP 窗口被用户/系统关闭时监听 `leavepictureinpicture`，停掉 canvas 流、移除隐藏 video、恢复按钮状态；语音通话挂断、视频通话结束、同传停止/关闭也会主动退出。
- **限制（不夸大）**：旧版本误以为需要 HTTPS；实测 Chromium/Edge 在 HTTP 局域网也可用 PiP，当前以真实 API 为准。浏览器确实不暴露网页 PiP API 时按钮会给出明确原因；Android 的 ADB 屏幕共享没有本地屏幕视频流，画中画只显示“手机屏幕共享中”状态卡，不显示真实屏幕；PC 共享整个屏幕时同样保持状态卡，只有共享单个窗口/标签页才显示真实画面——整屏捕获会把 PiP 窗口自己抓进去形成递归镜像；PiP 是可见媒体锚点，不是麦克风权限，不能保证系统绝不回收麦克风，最终仍取决于机型/系统后台策略。
- **验证**：`node tool/pip_test.js` 44 项通过；全量 `tool/*_test.js` 全绿；桌面 Chromium 真实执行了打开/原生关闭/重开/画布像素/视频源 PiP。Android 真机与目标 WebView 的 PiP 生命周期、后台麦克风表现尚未实测。

## 本次热修（2026-12-05 第 3 轮：菜单被裁 · 朗读后台）

- **「点不开」的真正原因**：上一轮给 `.dsc-topbar` 加 `overflow: hidden` 想防换行撑高，结果把顶栏里的 `.dsc-more-menu`（⋯ 菜单，`position:absolute; top:46px`）整块裁掉了——它从 topbar 底边往下展开，超出 60px 的部分全被裁，用户只能看到 4px 白边，表现就是「点了没反应 / 面板不出来」。已删除该 `overflow: hidden`，保留 `flex-wrap: nowrap`。CDP 实测：修复前菜单 rect `245×303` 但 `overflow:hidden`，截图只剩一条白边；修复后同样 rect，菜单 7 项完整可见。☰ 侧边栏本身实测正常（x=0 / 宽 310 / overlay open），未被此改动影响。
- **主聊天朗读固定前端播放**：消息里的「🔊 朗读」走 `deepseek-chat.js` 的 `playTTSChunks`，逐块合成后剥离 MP3 元数据合并、单个 `<audio>` 播放；页面隐藏也不再交给 Termux 后端，后台播放由媒体元素负责，不再使用会被挂起的 AudioContext。
- **音色映射**：前端朗读仍按语种选 Edge 标准音色（ja→Nanami / en→Aria / ko→SunHi / ru→Svetlana / fr→Denise / 其余 Xiaoxiao），避免中文音色读日语。

## 本次新增（2026-12-05 第 5 轮：Seed Audio 1.0 / 1.5 可选）

- **模型自选**：沿用原有唯一入口「⋯ → 豆包オーディオ生成（Seed-Audio）」，弹窗内新增「モデル」下拉，可选 `Seed Audio 1.5`（默认）或 `Seed Audio 1.0`；不再有独立的 Seed Audio 菜单。切换时时长选项、提示、参考音频数量/体积上限同步变化。
- **能力差异**：1.5 单次最长 6 分钟、提示词 10000 字符、参考音频最多 6 段（单段 2~30 秒 / ≤15MB / 合计 ≤180 秒）、支持 srt 字幕；1.0 单次最长 2 分钟、提示词 3000 字符、参考音频最多 3 段（单段 ≤30 秒 / ≤10MB）、无 srt。
- **两套接口彻底隔离**：1.5 走方舟 `POST /api/v3/contents/generations`（Bearer 方舟 Key）；1.0 走 OpenSpeech `POST https://openspeech.bytedance.com/api/v3/tts/create`（`X-Api-Key`）：优先「豆包オーディオ生成キー」，未填则回退「豆包音声 API Key（Seeduplex 用）」，两者都是 OpenSpeech 控制台的语音 Key，不需要重复维护。1.5 不再回退使用 OpenSpeech Key，1.0 也不会拿方舟 Key 去试，额度与鉴权不会串。
- **版本白名单**：后端只接受 `1.0` / `1.5`，其他值直接报「不支持的音频模型版本」，不存在隐式回退。
- **返回归一**：1.0 的 `url` / base64 `audio` 两种返回都兼容，统一落本地音频库并返回 `/api/ds-files/download?id=…`；`duration` 秒换算成 `durationMs`。
- **测试**：`tool/seed_audio_test.js` 扩到 77 项（双端点、双模型常量、版本白名单、两套限额、Key 隔离），i18n 2351 / 1627 通过，`dart analyze` 零问题。

## 本次新增（2026-12-05 第 4 轮：Seed Audio 1.5 音频生成）

- **接入方舟新模型**：火山方舟音频生成 1.5（`doubao-seed-audio-1-5-261128`），走 `POST /api/v3/contents/generations`，不再走旧版 OpenSpeech。后端新增 `dbSeedAudioGenerate()` 与路由 `/api/doubao/seed-audio`。
- **1.5 独立通道**：`model` 在函数内部写死为 `DB_SEED_AUDIO_MODEL`，入参已删除，调用方无法传 1.0 或其他音频模型；不存在任何降级/重试到别的模型的路径，额度只记音频生成 1.5。API Key 读方舟配置，`apiKey` 为空时回退 `audioGenApiKey`。
- **三种输入形态**：纯提示词、提示词 + 参考图（`role: reference_image`）、提示词 + 参考音频（`role: reference_audio`，1~6 段）。图片与音频互斥，前端加入一侧会清空另一侧并提示 3 秒，后端也会直接拒绝同时传入。
- **参考图预处理**：裁到宽高比 0.4–2.5、最长边压到 1600px 再转 JPEG，避开 10MB / 比例不合格导致的 400。
- **参考音频约束**：单段 2~30 秒、≤15MB，最多 6 段，合计 ≤180 秒；前端读到时长后再上传，超限逐条提示。单次生成上限 6 分钟，弹窗常驻提示。
- **提示词限制只保留模型侧**：前端不再拦截「纯音乐」类提示词，也不再用横幅提示；提示词原样发给 1.5，若上游因缺少台词拒绝，错误原文回显。模型不会自动补台词，这一点由服务端决定，客户端无法改写。
- **可选参数**：`output_format`（mp3/wav/pcm/ogg_opus，非法值回落 mp3）、`audio_config`（采样率白名单、语速 −50~100、音量 −50~100、音调 −12~12，越界自动夹取）、`include: subtitles.srt`（pcm 不带字幕）。生成结果落本地音频库并返回 `/api/ds-files/download?id=…`。
- **入口与多语言**：并入既有「豆包オーディオ生成」弹窗（唯一的音频生成入口），包含提示词、文件名、生成时长、参考图、参考音频、结果播放器与下载；六语 UI 词条同步补齐（`i18n_dict_test` 2343 项、`i18n_locales_test` 1619 项通过）。`tool/seed_audio_test.js` 66 项静态断言，全部 JS/Dart 测试与 `dart analyze` 通过。

## 多语言能力边界（2026-12-03 核对）

- **界面 / 交互语言：六语 100% 覆盖**：简体中文、日本語、English、한국어、Русский、Français。登录页、主界面、设置、模型选择、附件、公告、论坛、单词本、豆包通话/同传面板全部走同一套词条；当前完整词典 2308 条，六语键集合一致、无汉字/假名残留（en/ko/ru/fr；登录页品牌「KEWE / 聚维」除外）。登录页已支持 `?lang=` 首屏直达，不会先闪中文/日文。回归：`node tool/i18n_dict_test.js`（2308 条）+ `node tool/i18n_ui_regression_test.js` 均通过。
- **豆包端到端通话：只支持中文（含中文方言）与英语**：豆包语音通话（Seeduplex）和音视频通话（Seed-Realtime）是端到端、全双工音频链路，上游不开放日语、法语、韩语、俄语、德语、西班牙语等目标语言。**强行选择或传入这些语言会被上游拒绝/降级，客户端无法绕过**。代码里的 37 项是产品层提示词目录，不是上游能力承诺；“界面六语”和“通话语言”是两套独立能力。
- **同声传译 AST 是另一条链路**：AST 2.0 按官方语种工作（S2T 20 外语 + 2 方言；S2S 8 语种），所以日语、法语、韩语等同传不受端到端通话限制。
- **以图搜图：当前正常**：上传/粘贴图片 → 豆包 `visual` 搜索 → 同源代理取图；已按官方字段补 `HostInfo.Hostname`、`Snippet.Image.ThumbnailUrl`，过滤 1x1 图标和极端长宽比，不可解码图片直接剔除，不再出现卡片空白或破图。

## 全双工通话：只有四种音色，且不支持多语言音色

语音通话（Seeduplex）与实时音视频通话（Seed-Realtime）是**全双工端到端**链路：收音、识别、理解、回复、语音合成在上游**同一条会话**里实时完成，客户端拿不到一个可以拆出来另送 TTS 的“回复文本”环节。因此音色只能使用上游模型内置的公版精品音色，目前**四种**，语音与视频两条链路完全一致：

| 音色 | 性别 | 音色 ID |
| --- | --- | --- |
| Vivi 2.0（默认） | 女 | `zh_female_vv_uranus_bigtts` |
| 小何 2.0 | 女 | `zh_female_xiaohe_uranus_bigtts` |
| 云舟 2.0 | 男 | `zh_male_m191_uranus_bigtts` |
| 小天 2.0 | 男 | `zh_male_taocheng_uranus_bigtts` |

- **不支持多语言音色**：这四个音色与语种强绑定，上游只保证中文（含中文方言）与英语。设置里普通 TTS 音色标注的“30+ 语种”是**非端到端 TTS** 的能力，不能套到全双工通话上。
- 目标语言不是中/英时，代码的处理是**移除 `voice` 字段**、改走上游默认的实时音色复刻；这不是“新增了多语言音色”，而是放弃指定公版音色，客户端无法绕过上游限制。
- 想要多语言的声音，请用**同声传译 AST**：那是另一条链路（S2S 8 语种、S2T 20 外语 + 2 方言），支持公版音色与实时复刻，不受本节约束。

## 数据保存边界：同传与机器翻译不保存内容

- **同声传译：原文、译文、音频一律不保存。** 后端 `doubao_ast.dart` 没有任何文件写入；前端 `localStorage` 只保存**设置项**——源/目标语种（`dsc_ast_src` / `dsc_ast_tgt`）、回声模式（`dsc_ast_echo`）、音色（`dsc_ast_speaker`）、语速（`dsc_ast_rate` / `dsc_ast_rate_schema`）。字幕只存在于当前页面内存，刷新或关闭即消失。**没有通话记录、没有音频文件、没有可回看的历史。**
- **机器翻译（`/api/doubao/translate`）：不保存翻译内容。** 只转发文本与术语表，不生成历史记录、不写入会话数据库。唯一落盘的是你**主动创建**的术语表文件（`$DATA_DIR/body_text/*.sts`），删除术语表即删除对应文件。
- **不要和这两项混淆**：语音/音视频通话**有**通话记录（`$DATA_DIR/jilmtshx/*.sts`，通话结束时一次性写入，仅当前账号目录）；普通聊天会话也会保存。它们不属于同传与机器翻译。
- 以上是 **Kewe 本地**的保存行为；上游服务商侧的数据政策以火山引擎官方说明为准。

## 实时音视频通话现在接收人设提示词

此前视频通话的 `session.create` 从不携带 `instructions`，只能靠后端配置兜底，面板看不到也无法按场景区分。现已接上，与语音通话使用同一套人设：

- **读取顺序**：视频独立人设框（`dscDbVideoInstr`，若面板提供）→ 语音通话「通话人设」输入框（`dscDbDuplexInstr`）→ 已保存的 `duplexInstructions` 配置。在语音通话里写的人设，视频通话直接生效，不用填两次。
- **下发方式**：`ws.onopen` 的 `session.create.session.instructions` 显式携带，优先级高于后端 `dbPrepareVideoUpstream` 的配置兜底（后端只在该字段为空时才填配置）。显式值**原样下发**，不再自动追加语言后缀——需要指定回复语言就直接写进人设。
- **生效时机**：通话开始时取一次快照；通话中途修改面板不影响正在进行的一通，下一通生效。

## 同传后端核查（2026-12-03 深夜补：上行丢音可观测）

针对“只改前端够不够”的核查结论：**下行不用改**——字幕、TTS 句事件、音频帧在 `doubao_ast.dart` 里全部原样转发，没有去重、没有丢弃，播放链的修复因此有效。**上行有隐性问题**：重连缓存（2 秒）与实时发送队列（4 秒）超出上限时会丢弃最旧语音，而 `droppedStaleAudioBytes` 只累加、从不输出——既无日志也无事件，弱网时“这句没译”完全无迹可寻。

- 新增 `_noteDropped()`：每次丢弃写一条 Termux 日志（本次/累计毫秒数），并最多每 3 秒向浏览器发一次 `uplink_drop`；面板收到后提示「网络波动，部分语音未能送达（可能漏译）」（六语词条已补，词典 2310 条六语一致）。两处丢弃点已全部改走该函数。
- **缓存阈值刻意不动**：2 秒/4 秒是作者有意的权衡，调大会变成“重连后翻译上一句过时内容”、并干扰上游 VAD 对当前说话人的判定。这里要的是可观测，不是把延迟换成完整性。
- 验证：云电脑补装 Dart SDK 3.14.2，`dart analyze lib/src/doubao_ast.dart` → **No issues found**；`ast_frame_test` 7 项、`ast_params_test` 25 项全绿；前端 `ast_frontend_test` 38 项全绿（新增上行丢音上报一项）。

## 同传专项整治（2026-12-03 深夜：漏译 / 底噪 / 变调 / 爆音）

**关于“五千字同传调教提示词”**：AST 2.0 协议里**没有提示词字段**。`TranslateRequest` / `SessionUpdate` 只接受语种、`speaker_id`、`tts_resource_id`、`speech_rate`、`hot_words`、`denoise`，没有 `instructions` / `prompt` 入口，写进去上游也不会读；音量、电流声、底噪属于音频链路，文字指令无法改变波形。因此本轮把条款逐项翻译成可执行的代码修改，模型侧能用的抓手只有热词（专名、术语、易识别错的词）。

- **漏译根因已修**：抢话确认后的 800ms 窗口内，旧代码 `if (now < bargeMuteUntil) return;` 把在途 TTS 帧**直接丢弃**，那半句译文永远不会再出声（字幕却还在）。现改为进入 `deferred` 队列，窗口结束由 `flushDeferred` 按原顺序补播，队列上限 8 秒、超限时丢最旧一帧且字幕完整保留。另外 `sources` 积压超过 512 时的 `shift().stop()` 会掐掉未播音频，已改为只丢弃节点引用、绝不 `stop()`。
- **滋滋底噪根因已修**：上一版自适应响度**逐块**跟随峰值，句中的气声、停顿、静音间隙会被判成“太轻”而放大，底噪随之被抬高。现改为**句级响度锁定**：`tts event=350`（本句 TTS 开始）重置判定，一句只定一次增益，句内冻结；加噪声门（`rms >= 0.0035 && pk >= 0.01`），非语音块不参与响度计算。目标峰值 0.90，补偿倍率 0.5～1.6，含底增益的总增益上限 4 倍，末端仍是 -1.5dB / 20:1 限峰器，响而不破。
- **音色杂乱/电音感根因已修**：积压追回倍速从 **1.35 降到 1.14**（1.0 / 1.05 / 1.10 / 1.14），不再把译文音调明显抬高；`playbackRate` 用 `setTargetAtTime` 平滑过渡，避免相邻块速率突变。
- **句尾爆音/接缝杂音已修**：块首与上一块末样本不连续或存在空档时做 6ms 淡入，每块末尾 3ms 淡出；`stopAudio` 改为 25ms 淡出再硬停，并复位句级响度状态。
- **边界说明**：`denoise` 只作用于**上行源语音**（影响识别准确率），不是输出杂音来源，保持默认开启；上游识别错误、网络丢包导致的缺字不在客户端控制范围内，不作“绝对零漏译、物理零底噪”的虚假承诺。回归：`node tool/ast_frontend_test.js` 37 项全绿，含新增的「抢话窗口不丢译文」「句级响度与噪声门」两项。

## 本次修复（2026-12-03 晚间：抢答 / 同传音量 / 唱歌杂音）

- **话没说完不许开口（语音 + 视频通话）**：Seed 端到端只按「静音时长」判停，读长句或有句中停顿时会被当成说完，豆包抢在用户前面开口。前端新增本地人声判定（麦克风 RMS + 自适应噪声底，门限 `max(0.010, floor×2.8)`）：`response.created` 到达时若用户最近 240ms 内还在出声，先把音频压进观察窗 **320ms**，窗内累计人声 ≥130ms 就判定抢答 → 丢弃本轮音频/字幕并向上游发 `response.cancel`；1.5 秒冷却期内再次抢答直接取消，不再二次观察。自己外放期间（`playUntilWall` + 180ms）不参与判定，避免把回声当成用户说话；观察窗只压在「疑似抢答」的轮次，正常对话零额外延迟。`tool/realtime_video_i18n_test.js`、`tool/duplex_audio_test.js` 已加回归断言。
- **同传译文听不见（音量过小）**：根因是播放链路上的 `-14dB / 10:1` 压缩器——它把整段译文压到约 -13dBFS，2.1 倍底增益几乎被抵消。现改为「固定底增益 2.1 × 自适应响度（按块峰值把输出拉到 0.86，倍率 0.55～1.75，200ms 平滑）→ 限峰器（-1.5dB / 20:1）」，峰值贴近满刻度但不过载，外放音量显著提升且不破音。
- **唱歌时豆包有杂音**：两处修根。① 视频通话 `-10dB / 4:1`、语音通话 `-8dB / 3:1` 的压缩器对持续音乐会把整段反复压起压落，听感就是嗡动杂音/破音；改为只削峰值的限峰器（`-2.5dB / 20:1 / 2ms attack / 120ms release`），音乐动态完整保留。② 播放改为抖动缓冲：提前量 60ms 起、遇欠载自适应升到 180ms（语音 150ms），块间跳变或空档自动做 5ms 淡入，停止播放走 30ms 淡出，消除拼接爆音与打断时的「咔哒」声。

## 本次版本重点

- **同传断连修根 + 日语目标语种修复**：上游 `SessionCanceled/SessionFailed/WS close/SessionStarted 超时` 不再关闭浏览器 WebSocket，后端在同一条浏览器连接内重建上游会话，前端只显示「同传链路自动恢复中…」，麦克风与音频缓存不中断；新增 20 秒静音上行 + 下行应用层心跳、90 秒假活检测、110 分钟主动轮换（官方单连接上限 2 小时）。日语等非中英目标不再错误设置 `is_custom_speaker`，保持官方「不传 speaker_id 的默认实时音色克隆」；本地真实 WebSocket mock 已验证：上游强制断开后浏览器连接不关闭，第二条上游会话自动接上，请求体仍携带 `source=zh&target=ja`。
- **音视频通话字幕透明化**：顶部消息/字幕整体上移，容器和每条字幕取消背景、边框、阴影与 `backdrop-filter`，只保留文字阴影；顶部视频遮罩从 55% 降到 18%，不再像一块黑卡片压住画面。豆包回复无论多长都直接完整渲染，不再折叠、不再显示“展开/收起”按钮；只在超过屏幕安全高度时由透明容器自身滚动。
- **同传默认值**：默认语速固定为 `1.0x`，旧版本写入的 `0.8` 缓存会一次性迁移；默认音色是“实时复刻我的音色（服务端）”，即不传 `speaker_id` 的官方默认克隆链路，不再让用户误以为要先选音色。音色和语速两行在 S2S 所有目标语种下都显示；非中英目标语种下音色锁定为服务端实时复刻、公版音色不可选，语速仍可调。
- **通话音质（语音 + 视频）**：视频播放增益从 2.0 降到 1.35，压缩器改为温和限峰（-10dB / 4:1 / 20ms attack）；语音通话播放加 1.0 增益 + 3:1 温和限峰，调度提前量统一到 45ms。两条链路都把麦克风 ScriptProcessor 的监听负载改为 0 增益，避免 Android WebView 把麦克风干声漏回扬声器造成电流声/啸叫；保活振荡器电平同步降到 1e-7，避免低频嗡声。
- **同传/视频通话音量链路**：同传底增益 2.1、视频通话 2.0，后接限峰压缩器；输出经 `MediaStreamDestination` 挂到隐藏 `<audio>`，手机媒体音量键可调。**2026-12-05 更新**：语音通话与同传已改为 WebRTC 回环输出，走系统通话音量（见上一节）；视频通话仍为媒体音量。
- **后台音频保活**：8 秒音频脉冲、AudioContext `onstatechange`、`pageshow/focus/resume` 恢复、隐藏媒体流持续播放，并补一条 8 秒应用层心跳，避免后台 WebSocket 被代理当空闲连接掐掉；视频通话麦克风看门狗不再因 `document.hidden` 直接跳过。
- **同传外放音量与“同声传译”吞字修复**：译文播放不再被 `duckPlayback(0.12)` 压到 12%，改为 2.1 底增益 + `DynamicsCompressor` 限峰，并把输出挂到持续播放的 `<audio>` 媒体流，手机媒体音量键可直接控制；收到原文 Subtitle 时只记录“用户在说话”，不再压低译文。ASR 热词新增 `同声传译/同声传译大模型/豆包同声传译/同传`，前后端双份下发；前端对原文层做确定性 `同传传译 → 同声传译` 修复，显示层不再少“声”字。
- **抖音百科/墨迹天气/头条图文短前缀**：`抖音百科：`、`墨迹天气 九江`、`头条图文` 这类不带“检索”二字的写法现在直接命中信源；支持中英文冒号、空格、方括号与 `douyin wiki` / `moji weather` / `toutiao news` 英文别名。手写前缀优先级高于工具栏一次性插件按钮，不再出现“正文剥离了、信源却没了”，并在提示词前置“用户确实输入了前缀”的系统事实，禁止模型反过来说用户没写。
- **超级智能搜索升级**：65 条意图、70 条六语规则、660 条关键词（去重 611），支持上下文追问（“还有呢/多少钱/在哪”沿用上一轮主题）和负向门控（写代码、写作文、纯翻译、纯数学、问候不搜）；`写个 Dart 函数来查询天气` 不会因“查询”误搜，`搜索一下最新天气` 仍会搜。
- **同传回授与语速修复**：① 「连续播报（不打断）」在译文真正播放期间直接门控麦克风上行（首包入队起，播放结束再留 200ms，进入门控时清掉残留半帧），从源头切断「外放 → 麦克风 → 再次识别 → 再翻译」的循环，解决一句话被读十遍；「智能抢话」改为播报期本地缓冲、持续人声 240ms 才真打断，并补发打断前 0.5 秒，既不收回声也不吞掉抢话开头。② 精品音色补上官方必填的 `tts_resource_id`：Vivi → `seed-tts-2.0`、京腔侃爷 → `seed-tts-1.0`。缺这个字段时服务端无法确定 TTS 代际，会退回默认音色/默认语速（现象就是“只有 1.0x”）。③ 修掉 int32 负数 varint 只发 3 字节的编码 bug：0.8x/0.9x 原会被服务端解成一个巨大的正整数，现在按官方 10 字节符号扩展发送；会话进行中锁住音色/语速下拉，避免“改了没反应”。
- **搜索状态不再抢跑**：`webSearch` 只是用户的联网开关，不代表模型真的会搜。fetch 前思考面板统一显示「正在思考…」，只有收到真实 `search_progress` 事件才显示「正在搜索「…」…」和「已检索 N 个网页」，避免没搜索却写“正在联网搜索”造成误解。
- **同传五项修正**：① 面板新增公版音色（Vivi 女声 / 京腔侃爷 男声）与语速（0.8x～1.2x，对应官方 -20～20）；只在 S2S 且目标为 zh/en/zhen 时下发，后端按白名单与 [-50,100] 再兜一层，脏参数静默回落默认。② 接住 `UsageResponse` 与 TTS 句级事件，面板显示「本次计费 X 秒」与「译文播报中…」，计费取累计最大值不重复累加，文案六语齐全。③ 修正「80ms/2560B」的错误注释与 README，实际上行包是 40ms/1280B。④ 本地代理接受裸 PCM16 二进制帧（偶数长度、≤32KB），不再静默丢弃，非法帧回一条非 fatal 错误。⑤ 跨段重复同一短句不再被当成修订覆盖：间隔 >1.4s 且字面完全相同判为两句；同段修订、只差空格/连字符的晚到修订仍只保留一行。
- **联网来源交互卡片三项修复**：① 插件卡片不再自动配图——后端删掉 `dsPatchSourceImages` 整条图片补丁链路，前端不再从正文抓图当封面，卡片统一用插件图标占位，也没有「放大」按钮；② 点标题栏折叠只切换本卡 `collapsed`，不再用全局 `state.srcOpenAll + state.typer.srcItems` 整块重绘（历史卡片的 host 被灌进别的消息的 items，点一下整块卡片就消失）；「收起摘要」只折叠摘要，卡片仍在；③ 卡片只在本会话内保留：服务端消息、`localStorage` 快照与更早分页在装载时统一打 `_restored` 标记，渲染时跳过卡片，刷新后不再从落库数据里复活。
- **同传漏读/不读专项修复**：低能量回声仍被抑制，持续人声达到自适应条件后会停止译文并连弱句首一起补发；「连续播报」只在译文真正播报期间门控上行（见上条），其余时间人声完整上行。已接收译文不再因播放积压而删除，1.08～1.16 倍速平滑追回，解决“整句漏读甚至不读”。23 个 AST 语种名称显式适配中/英/日/韩/俄/法六种界面语言，切换 UI 语言即时重建下拉，中文界面不再残留 Deutsch/Türkçe 等原名。
- **联网搜索思考链**：豆包搜索是同步等待，旧实现从点击到出首字之间没有任何事件，界面看起来像卡死。现在会依次推送并展示「正在搜索「…」→ 已检索 N 个网页，正在阅读 → 检索完成」，失败也会显示原因；关闭深度思考时同样保留这条轨迹，不会再出现“没有任何思考结果”的黑箱。
- **非中英目标语种的数字读法（已知上游限制）**：官方文档规定 S2S 只在目标语种为中文/英文时允许公版音色，日语、韩语、俄语、法语、德语、西语、葡语、印尼语一律走「复刻说话人本音」。数字读法由上游复刻音色决定，客户端拿不到 TTS 文本输入，无法改写；要彻底改成目标语种原生读法，只能改用本地原生音色 TTS（会换声线、并增加一段合成延迟），属于需要用户确认的产品取舍。
- **同传字幕重复两遍专项修复**：上游会对同一句先发初稿、再发修订稿（如 `loop hole` → `loophole`），而语音只合成一次。旧逻辑按字面拼接，于是字幕显示两遍、语音只读一遍。现在按“同一句修订”归一化比对（忽略大小写、空白、标点、连字符，并兼容少量虚词增删），修订版直接覆盖原行，不再新增一行；晚到 1.4 秒以上的修订也在换行前先行比对，不会先切行再重复。
- **同传延迟与后半句丢失专项修复**：播报期不再用静音替换麦克风，也不再因误判“抢话”清空整段待播译文（旧版曾把译文压到 12%，本轮已改为不压低并给 2.1 底增益），用户的长句后半段和轻声始终完整上行；真停顿判定从 1.2 秒缩短到 0.6 秒，确认停顿后静音改为实时直通，收句延迟不再叠加；上行补发按真实经过时间批量补齐，后台定时器被系统降频时也不会积压；回放积压超过 2 秒时追赶上限提高到 1.35 倍，起播提前到 20ms。发送队列与断线缓存上限提高，长时间说话不再裁掉尾部。
- **同传识别率与连续断句专项修复**：新增低音量语音适度增益与峰值限制，非播放期弱语音不再因能量偏低直接当作静音；新句保留最多 200ms 句首预滚音频。AST 2.0 未开放 VAD 判停时长参数，因此在客户端增加短停顿桥接：0.6 秒内的词间停顿若很快续说，只保留 80ms 间隔再送上游，避免“这是 / 什么意思”被切成两次独立翻译；真实停顿达到 0.6 秒仍完整放行并正常收句。后端把字幕 `start_time/end_time` 传到前端，同一连续发言的多个 `SubtitleEnd` 不再立即换行，而是按音频时间戳合句；英文片段合并自动补空格。
- **同传底层稳定性**：采集使用真实 `AudioWorklet`（旧 WebView 回退 `ScriptProcessor`）；断线与握手缓存只保留最新 2 秒，上行按 40ms/1280B 包经 FIFO 节流发送；12 秒 `SessionStarted` 超时、尾音先排空再结束。真实 Chromium 验证默认模式低能量回声静音、持续人声恢复、两段大积压音频均保留、断线重连和 finish 顺序。
- **超级智能搜索（意图触发，不再逐条强搜）**：DeepSeek 与豆包维度共用同一套六语意图判定。明确“帮我找一下 / 帮我找找 / 查询 / 检索 / 凭什么 / 为什么 / 拿出证据 / 给出依据 / 来源 / 引用”、实时事实、推荐评测等触发搜索；问候、纯定义、创作、代码、普通翻译不搜，也不因“有附件”就自动搜索。总开关为 `DS_SUPER_SEARCH`，旧 `DS_FORCE_WEB_SEARCH` 仅保留兼容并固定为 `false`。
- **660 条显式关键词 + 65 意图 / 70 规则 + 联网插件强制检索**：新增 `lib/src/super_search_keywords.dart`，中/英/日/韩/俄/法六语各 110 条，共 660 条（去重 611）；`lib/src/search_intent.dart` 提供 65 条意图、70 条六语规则，并接入 `SearchContext` 判断上一轮主题与是否真的检索过。任意命中即触发搜索，“最新 / 查询 / 检索”单独出现也生效，同时仍保留未命中关键词的普通闲聊不乱搜。显式调用抖音百科、墨迹天气、头条图文时强制真实检索；`抖音百科：`、`抖音百科检索：`、`墨迹天气`、`头条图文：` 等前缀（含无“检索”短写、英文别名、方括号）都会映射到 `douyin/moji/toutiao` 信源，不受普通意图排除规则与信源开关拦截；手写前缀优先于插件按钮。
- **搜索维度能力边界**：两个维度都支持网页检索 / 文搜图 `image` / 图搜图 `visual`（2026-12-25 起 DeepSeek 维度也原生支持）。带图说“找相似/同款/帮我找找”走 visual，无图说“文字搜索图片/找几张图”走 image；豆包维度走豆包搜索 Global 版（`image` / `visual`），DeepSeek 维度走官方 Search API（`text_to_image` / `image_to_image`），互不串通道。
- **每次请求最多预检索一次**：主流程按搜索维度而不是模型通道执行，新增 `searchPrehandled/superSearchHandled` 阻止流式工具、非流式工具和旧前缀兜底重复搜索。Key 缺失或上游失败不堵死对话，会明确要求模型如实说明未能联网核对；工具模式仍可在检索后继续 fetch 正文。
- **回归证据**：`tool/super_search_rules_test.dart` 覆盖 1423 项断言，逐项验证 660 条关键词表（泛时间词需配合新闻/天气/价格等外部对象）、去重 611、65 条意图/70 条规则、三类插件短前缀（含 `抖音百科检索：`）与真实信源白名单、手写前缀优先于插件按钮、上下文追问与负向门控；`tool/search_intent_test.dart` 保持 55 项回归全通过；`tool/ast_frontend_test.js` 覆盖 35 项，包括同一句修订不重复显示、晚到修订不另起一行、短句重译只保留一版、不吞麦克风、**不再压低译文（2.1 底增益）**、`同传传译 → 同声传译` 吞字修复、长句尾部不裁切、弱语音增益、句首预滚、短停顿桥接、真实停顿实时直通、中英文合句、大积压不取消音频、23 语种×6 界面语言，以及“叹气/呼吸绝不触发压低、也不提示说话”“试探性压低 1.5 秒拿不到上游原文就恢复音量”“只有上游 SourceSubtitle 才算确认说话”；`tool/i18n_search_progress_test.js` 校验联网搜索思考链 7 条文案六语齐全；`tool/ast_recovery_integration_test.dart` 用真实 WebSocket mock 上游验证「断开→同连接恢复→第二条上游会话」（运行：`KEWE_AST_UPSTREAM=ws://127.0.0.1:19876 dart run tool/ast_recovery_integration_test.dart`）；`tool/realtime_video_i18n_test.js` 10 项覆盖字幕上移、全透明、无模糊、顶部遮罩透明度、媒体音量与后台音频脉冲；`tool/src_card_regression_test.js` 覆盖 15 项来源卡片回归（折叠不重绘、保留用户折叠态、刷新不复活、插件不配图）；`tool/ast_frontend_test.js` 扩到 35 项，新增音色/语速 URL、计费取最大值、跨段重复两句、晚到修订仍合并、播报期上行门控与 200ms 尾音；`tool/ast_frame_test.dart` 7 项覆盖二进制帧，`tool/ast_params_test.dart` 25 项覆盖音色白名单、语速钳位、TTS 资源 ID 映射与负语速的 10 字节 varint 编码，`tool/search_status_test.js` 2 项守住“没搜到事件就不写正在搜索”，`tool/i18n_ast_panel_test.js` 校验面板 8 条文案六语零缺失；`tool/termux_keepalive_test.js` 断言通话保活只持有 wake lock、不再创建 Termux:API 通知，避免通话中额外响铃；`tool/duplex_audio_test.js` 验证语音通话零增益监听、温和限峰与 45ms 调度。
- **多语言全面复查（2026-12-03）**：登录页 `?lang=` 六语、主界面、设置与模型自动路由、同传、视频通话、论坛、单词本、公告面板的运行时 DOM 扫描均为 **0** 条中文/日文残留（登录页品牌 `KEWE / 聚维` 除外）；完整词典 2308 条六语键集合一致，`en/ko/ru/fr` 值中无汉字/假名；登录页首屏语言与模型路由动态文案已补 `?lang=` / `mrT()` 修复；同传面板中文提示误填英文整句的问题已修正，`i18n_ast_panel_test` 新增值语言断言。`missingReport` 剩余项仅为 `＋` 符号与英文模型 ID，属符号/专有名词，不翻译。
- **插件配图在前端不显示**：后端日志里「插件配图 1/3 → URL」明明成功，界面却一片空白。根因是豆包图片搜索返回的签名 CDN（`p11-volcsearch-d-sign.byteimg.com`）把 URL 绑定到**签发搜索请求时的出口 IP**，而取图只走 `DIRECT`：搜索走系统代理、取图走直连，出口 IP 一变签名立刻 403，`<img>` 就退化成插件占位图标。现在取图先走与搜索完全相同的 `globalHTTPClient`，失败再退直连；并且**配图前先自取一次校验**，只有真正拿到字节的地址才写进卡片（取到的字节进 6 小时缓存，前端加载直接命中，不再多打一次上游）。
- **刷新后卡片与配图全部消失（真凶）**：`/api/ds-chat/messages` 的出口 `_msgWithReasoningPreview()` 在重建 `DsMessage` 时漏传 `sources`，消息一离开流式状态，引用卡片和配图就再也回不到前端 —— 用户看到的就是「刚生成时有图，刷新/切会话后一片空白」。已补 `sources: m.sources`；同时修好 `parseDsMessageLine()` 读第 10 字段时多找一个 `|` 导致 sources 永远读空的问题，并把 sources 以 base64 写进 `.sts` 第 10 字段（纯 ASCII，不破坏旧数据行格式；续写正文时原样保留）。
- **配图必须在正文里就能看见**：引用卡片在长回答下方，用户滚到结尾往往只看到正文。新增正文末尾配图条（最多 4 张、76px、按资产指纹去重、正文已画图则不追加），点一下直接进灯箱放大；流式结束与历史重绘两条路径都生效。
- **搜索结果图片重复**：豆包搜索对同一张图会同时返回缩略图和大图（同一资产的不同尺寸 URL），旧实现把两个地址都塞进给模型的上下文，模型又被「图片必须原样保留」的硬性要求逼着全部输出，用户就看到两张几乎一样的图。现在每个 snippet 只取一个地址，并按图片资产指纹跨 snippet 去重（`~tplv-*` 变换段、`_800x800` 尺寸后缀、查询串都归一）；前端 `renderMarkdown` 再兜一层同消息内去重，模型输出 `![](url)` 后又贴裸 URL 也只渲染一张。不同资产 ID 的图不会被误删。
- **登录页整页未翻译**：未登录时只放行 `kewe-auth.*` / `kewe-toplang.*`，`/i18n/**` 被 404 拦掉，而登录页复用的正是 `index.html` 这层壳（文案是作为源语言的日语），于是未登录用户看到一整页日文。现已放行 `/i18n/**`（只有词条与提示词模板，不含账号/密钥/数据），登录页五语残留归零。
- **下载图片没有格式后缀**：`/api/dl` 不再拿 URL 后缀当扩展名。字节系 CDN 用 `.image` / `.img` 之类**占位后缀**，旧实现会原样产出 `download.image`，手机相册和播放器都不认。现在扩展名按「文件头嗅探 → 上游 `Content-Type` → 上游 `Content-Disposition` 文件名 → URL 后缀（已过滤占位）」的优先级推导，并纠正矛盾后缀（`photo.png` 实际是 JPEG → `photo.jpg`）；`data:` URI 图片由前端按 MIME 补 `download` 值，灯箱与正文图一致。顺带修好两处代理缺陷：带账号密码的 HTTP 代理不再被简化成 `PROXY host:port`（丢认证导致 407），密码为空的畸形代理不再让所有请求抛 `Invalid proxy configuration` 而整体不可用。
- **放大按钮修复**：灯箱 `z-index` 从 `99999` 提到 `100300`。旧值低于 `#deepseekChatApp`（`100000`），`display:flex` 其实已经生效却被整块聊天面板盖住，用户看到的就是「点放大完全没反应」。顺带补上打开时锁底层滚动，点图片 / 点背景 / 点关闭都能收起。
- **多语言残差清零**：六语 DOM 全量扫描（含预渲染面板、placeholder/title/aria-label/alt）+ 774 个 `dscT` / `T` / `I18N.t` key 对 5 种目标语言做词典覆盖比对，残留 0 条；补齐 `DeepSeek チャット · モデル: `（带尾空格）与提示词 toast 短句两处形态差异词条。
- **豆包搜索 Global 版**：豆包维度新增独立的“豆包搜索 API Key”（不是方舟 Key、不是 DeepSeek Key）。支持以文搜文 `web`、以文搜图 `image`、以图搜图 `visual`；官方价每月 500 次免费，超出 **0.020 元/次**（Global 版 web 搜索，按量日结）。豆包维度开启联网搜索后只走此通道，搜索失败会明确报错，**绝不静默回退到 DeepSeek 搜索**；抓取工具仍按原约定使用 DeepSeek 官方抓取，未改动。
- **火山引擎同声传译 AST 2.0**（已恢复主动维护）：新增 `wss://openspeech.bytedance.com/api/v4/ast/v2/translate` 接入，使用官方 `TranslateRequest/TranslateResponse` Protobuf（已与官方 `protos.tar.gz` 源码及官方 Demo 生成代码逐字段校验）、`X-Api-Key` / `X-Api-Resource-Id` 鉴权（Key 填 `APPID|AccessToken` 可切换官方 `X-Api-App-Key` + `X-Api-Access-Key`）、StartSession → TaskRequest → FinishSession 事件序列；前端提供 S2T/S2S、22 个官方语种 + 中英反转互译（zhen）、原文/译文字幕与 24k 32float PCM 播放。
- **37 项通话语言目录（仅产品层，不等于上游可用）**：豆包语音通话与音视频通话内置 37 项目录（中文、英语、法语、俄语、日语、韩语、德语、西班牙语、葡萄牙语、意大利语、阿拉伯语、土耳其语、越南语、泰语、印尼语、马来语、荷兰语、波兰语、瑞典语、挪威语、丹麦语、芬兰语、捷克语、罗马尼亚语、匈牙利语、希腊语、希伯来语、印地语、孟加拉语、乌尔都语、乌克兰语、波斯语、斯瓦希里语、菲律宾语、缅甸语、高棉语、老挝语），提示词按所选语言硬约束；但端到端上游实际只支持中文（含方言）与英语，日语/法语/韩语等会被拒绝，详见「多语言能力边界」。前端界面仍为六语。
- **后台通话保活**：语音/音视频通话切出浏览器、回到桌面或切到其他 App 时，不停止麦克风、WebSocket 或 AudioContext；新增静音振荡器保持 AudioContext running、`visibilitychange/pageshow` 自动恢复、上游 WebSocket 20 秒心跳。手机屏幕共享仍由服务端 ADB 注入，后台不收预览帧。
- **气泡区分**：音视频通话用户气泡改为靛蓝底、左侧 3px 强调条、左下 5px 小圆角、右移 12px；与 AI 气泡有约 20% 的明显视觉差异，避免把 admin 的话认成豆包。
- **设置保存无弹窗**：中转站停用提示不再弹模态框/`alert`，设置保存时只保留轻量 toast 或静默，不再被“中转站泄露文字”弹窗打断。
- **通话字幕完整显示且不遮画面**：字幕保留最近 3 条，豆包回复不再做 2 行折叠、不再出现“展开/收起”按钮；完整内容放在透明气泡内，面板最高 24vh / 220px，固定在顶部，超过时由容器滚动，既能看到全文也不会铺满视频。
- **以图搜图图片可查看（当前状态：正常）**：按官方字段补 `HostInfo.Hostname`、`Snippet.Image.ThumbnailUrl`，image 模式加 `ImageFilter` 过滤 1x1 图标/极端长宽比；新增同源代理 `/api/doubao/search/image?u=...`；图片/视觉搜索会先预取校验，打不开的 URL 直接剔除，只把可解码的真实图片交给模型。前端 Markdown 外链图片自动走代理，失败退化为“查看原图”文字，而不是破图小图标。
- **同声传译延迟与错误修复**：官方成功码 `20000000`（message=OK）不再被当成错误弹出“同传错误：OK”；目标语种与播报模式写入 localStorage，刷新后保持；首包也统一按 80ms 合包，播放队列不再只改时间轴而遗留旧音频，避免延迟滚动与叠播。
- **后台通话保活**：通话/同传期间由 Termux 持有 wake lock，不再调用 Termux:API 发 ongoing 通知（避免通话中额外响铃）；前端新增隐藏 `<audio>` 音频锚点，避免 Android Chrome 把后台标签页判定为安静页冻结。屏幕共享仍由 Dart 服务端 ADB 采集，不依赖前端悬浮窗。
- **ffmpeg 修复**：`ffmpeg` 解析从“只看环境变量/PATH”改为逐级探测 Termux 绝对路径 `/data/data/com.termux/files/usr/bin/ffmpeg`、常见系统路径与 PATH；只有真正找不到可执行文件时才提示安装，编码失败、超时、PNG 解码失败会显示真实原因，不再因为错误文本里带 `ffmpeg` 就误报“未安装”。
- **插件交互卡片**：抖音百科、墨迹天气、头条图文的结果不再是一段裸文本；引用卡片带缩略图（无图时用内联 SVG 封面）、来源标签、查看/收起摘要、复制摘要、打开原文按钮；没有 citations 时也会生成一张带图的插件结果卡，保证三类插件都有图、可交互。
- **递归镜像修复**：手机 ADB 屏幕共享期间不再把服务端预览帧画到页面（ADB 会抓到页面自身，预览会形成无限套娃）；改为静态“预览已隐藏”提示。
- **上下文回退修复**：此前“加载更早消息时回退到最晚消息”的问题已完美修复；现在加载更早历史只扩展上下文，不会把视图或请求上下文跳回最新消息。

- 推理等级在高级模式下支持 **Lv.1-999 真实拖动**，保存后写入本地持久层，刷新、重启后仍按保存值生效；滑块不再回弹或锁定。
- 豆包维度全部对话模型支持多轮反思（按推理等级执行 1-4 轮）；工具模式不进入反思循环，与 DeepSeek 行为一致。
- 机器人模型按钮常驻显示当前模型名（如 `deepseek-flash`），无需点开选择器即可确认；切换模型后即时更新，完整名称保留在悬停提示中。
- 推理弹窗两端说明随中文、英语、日语、韩语、俄语、法语实时切换，不再残留“固定 Lv.999”。
- 左上角新增游戏化最大输出选择器：**64K / 128K / 256K / 384K**。
- 默认 **384K（384,000）**；选择结果由后端持久化，并应用到对话模型、续写请求与模型能力目录；模型上限优先（取档位与上限的较小值）。
- 用户规则优先于上游二进制：角色扮演（charter / character）模型固定 **32K=32,000**；Doubao-Seed-2.0-lite 与 Doubao-Seed-2.0-mini **上限 128K=128,000**；Doubao-Seed-2.0-turbo、GLM-5.2、Doubao-Seed-2.1 lite / Pro / turbo / Evolving、Doubao-Seed-2.2-turbo 与 Coze-2.2-turbo **上限 256K=256,000**。上限模型实际发送 = min(所选档位, 模型上限)，允许更低。
- 模型特例由「固定值」改为「最大上限」：2.0-lite / 2.0-mini ≤ 128K，2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo / Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo ≤ 256K，实际发送取所选档位与上限的较小值；角色扮演仍固定 32K。
- Kimi 系列（kimi-k3 / kimi-k3.1-pro 等）强制 temperature=1.0；非 Kimi 模型完全沿用原有温度逻辑。
- 未登录访问任何页面或深链统一返回 404 错误页，仅放行登录页与其最小资源；登录后才可访问全部页面。
- 账号菜单拆分为「退出登录」与「注销账号」：退出登录只清除当前会话 Cookie，账号、聊天、知识库与文件全部保留；注销账号才会删除数据。
- 移动端性能模式：关闭全站持续旋转/粒子/网格动画，仅保留静态氛围；流式正文不再触发逐字符翻译扫描，点击与滑动保持流畅。
- 新增实时上下文控制中心：顶栏紧凑指示器、动态占用环、消息数、字符数、剩余空间、当前模型和上游 usage 展示。
- 全站视觉系统重构：统一色彩、排版、间距、圆角、阴影、卡片、按钮、表单、弹窗与交互动效。
- 针对桌面、平板、手机和窄屏分别优化布局，支持安全区、动态视口和减少动画系统设置。
- 中文、英语、日语、韩语、俄语、法语六语资源全部规范化：键集合一致、无重复注册；本次新增的搜索、同传、37 语言与提示文案已同步六语。
- 新增可复现的六语、输出档位和 HTTP 冒烟测试工具。

> 全站统一使用自定义十进制 K：**1K = 1000 tokens**。上下文窗口为 **1024K = 1,024,000 tokens**；输出档位为 **64K / 128K / 256K / 384K**。输出档位表示应用发送给上游的 `max_tokens` 请求上限，不代表上游一定返回该长度。用户自定义的角色扮演 32K、2.0-lite / 2.0-mini 上限 128K、2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo・Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo 上限 256K 规则优先（取档位与上限的较小值）；其余情况服务商自身的模型限制、额度和截断规则仍然有效。上下文占用估算不用于计费；真实用量只采用上游响应中的 usage 数据。

## 功能概览

| 类别 | 能力 |
| --- | --- |
| 对话 | 流式输出、深度思考、会话管理、历史消息、跨会话引用、消息搜索 |
| 模型 | DeepSeek 官方接口、豆包 / 火山方舟、预设与自定义对话模型 |
| 输出控制 | 四档全局最大输出、1024K 应用上下文窗口、实时上下文统计 |
| 搜索 | 豆包搜索 Global 版（独立 API Key，文搜文/文搜图/图搜图，500 次/月免费）；DeepSeek 官方 Search API（文本 / text_to_image / image_to_image） |
| 多模态 | 图片、音频、视频理解与生成；具体能力取决于所配置的上游模型 |
| 语音 | 语音识别、语音合成、实时语音相关模块 |
| 翻译 | 消息翻译、机器翻译、术语表与六语界面 |
| 工具 | 工具调用、ADB 自动化、虚拟显示及相应安全闸门 |
| 文件 | 文件上传、下载、分片处理、元数据管理 |
| 数据 | 本地会话、按账号目录明文存储、备份与恢复 |
| 扩展 | 单词本、论坛、角色扮演、公告等现有模块 |

## 技术限制与已知问题

以下限制来自上游服务、设备音频管线与 Android 后台策略，不是配置项能完全消除的；遇到问题时可先按对应说明降级使用。

- **同声传译**：协议层已与官方 proto 逐字段对齐并全链路自动化回归，实时逐句传译、多语言、断线重连、尾音保留均已覆盖。上游会话抖动会在同一条浏览器连接内无缝续接；极端情况（Android 厂商激进省电直接杀死浏览器音频线程、整机网络中断、上游持续鉴权失败）仍可能断流/停止，音频回调停滞看门狗会在 3 秒内重建采集链，网络恢复后自动续接。
- **音视频通话的多语言边界**：端到端实时语音的公版精品音色（Vivi / 小何 / 云舟 / 小天）官方只保证中文与英语。目标语言是 `ja`/`ko`/`fr` 等其它语种时，后端会自动**不指定 voice**，让服务端复刻说话人本音——这样模型能正常切换语种，也不会再被「当前音色不支持回复该语言」拒绝。若某种语言仍失败，优先用同声传译（S2S 目标语种覆盖 8 种）。
- **豆包共享屏幕可能极其不稳定、容易中断**：手机端共享依赖 ADB + ffmpeg 连续抓屏，受 Android 安全窗口、厂商省电策略、ADB 连接抖动与 ffmpeg 编码负载影响，可能随时中断、黑屏或掉帧。它不适合作为长时间、强实时的唯一共享方式；重要场景请准备截图/录屏或改用 PC 端 `getDisplayMedia`。

## 实时视频通话：手电筒与屏幕共享

- **手电筒**：走 W3C Image Capture 的 `MediaStreamTrack.applyConstraints({ advanced: [{ torch: true }] })`。视频通话直接复用摄像头轨；纯音频通话临时打开一路不推流的后置摄像头轨，只点灯、不上行画面，因此仍按音频计费。
- **屏幕共享（PC）**：`getDisplayMedia` 取屏，按火山引擎规范压到 720p JPEG（质量 75，超 100 KB 自动降到 68/60）、≤2 FPS，经 `input_image_buffer.append` 与摄像头共用同一条 Realtime 上行链路。
- **屏幕共享（Android / Termux）**：手机浏览器没有 `getDisplayMedia`，改由服务端 `adb exec-out screencap -p` 抓屏，再用 ffmpeg 转 720p JPEG，**直接由 Dart 服务注入 Realtime 上游**。因此切到微信、游戏或任何别的 App 后仍然持续共享，不依赖浏览器后台定时器；前端只接收预览帧，切后台时自动停预览以免堆积内存。
- **手机端准备**：Termux 内执行 `pkg install android-tools ffmpeg`，开启开发者选项 → 无线调试，然后 `adb connect 127.0.0.1:5555` 并在手机上允许调试。Kewe 启动后会自动 `adb connect`，也可用 `KEWE_ADB_BIN` / `KEWE_FFMPEG_BIN` 指定二进制路径。银行、DRM 等安全窗口会被 Android 标黑，这是系统限制。
- **支持范围**：PC 端 Chrome / Firefox / Edge / Safari；Android 端走 ADB + ffmpeg；iOS 浏览器两者都不支持。手电筒取决于设备是否暴露 `torch` 能力，Android Chrome 后置摄像头通常可用。
- **计费**：视频 ¥0.40/分钟、音频 ¥0.20/分钟、屏幕共享 ¥0.40/分钟，按秒分段累计；中途开关摄像头或屏幕共享只影响之后的时长，不回溯重算。
- **官方文档**：
  - [豆包端到端实时音视频（Seed-Realtime，含 `input_image_buffer.append`）](https://docs.volcengine.com/docs/doubao-voice/seedrealtime?lang=zh)
  - [豆包端到端实时语音接入必读（视频帧采集最佳实践）](https://docs.volcengine.com/docs/doubao-voice/access-must-read?lang=zh)
  - [火山引擎 RTC Web 端屏幕共享](https://docs.volcengine.com/docs/real-time-communication/web-screen-sharing?lang=zh)

## 豆包搜索 Global 版

豆包维度（`db`）与 DeepSeek 维度（`ds`）在搜索上硬隔离：

| 维度 | 联网搜索通道 | Key |
| --- | --- | --- |
| 豆包 `db` | 豆包搜索 Global 版 `https://open.feedcoopapi.com/search_api/global_search` | 设置 → 豆包設定 → 豆包搜索 API Key |
| DeepSeek `ds` | DeepSeek 官方 Search API `https://api.deepseek.com/v1/tools/search`（`text` / `text_to_image` / `image_to_image`） | 原有 DeepSeek Key |

- **以文搜文**：`SearchType=web`，返回网页标题、URL、Host、文本摘要与文中图片。
- **以文搜图**：`SearchType=image`，返回图片结果与图片 URL。
- **以图搜图**：`SearchType=visual`，支持 `ImageQuery.Url` 与 `ImageQuery.ImageBase64`；聊天中带图片且开启联网搜索时自动走视觉搜索。
- **计费**：火山账号每月 500 次免费（Global/Custom 共用），超出 Global 版 web 搜索 **0.020 元/次**，按量日结。
- **失败策略**：Key 缺失、鉴权失败、额度/参数错误均以明确错误返回；豆包维度不会回退到 DeepSeek 搜索，也不会偷偷附加方舟 `web_search_options` 造成双重计费。
- **官方文档**：[融合信息搜索 Global 版](https://docs.volcengine.com/docs/networked-search/doubao-search-global-edition?lang=zh)、[产品介绍](https://docs.volcengine.com/docs/networked-search/online-search-product-introduction?lang=zh)。
- **DeepSeek 维度（2026-12-25 起）**：同一套意图的 `image` / `visual` 不再降级——`text_to_image`（以文搜图）与 `image_to_image`（以图搜图，`image.base64` 或 `image.url`）由 DeepSeek 官方 Search API 原生返回 `image.url` / `image.thumbnail_url` 临时直链（7 天有效、过期 410），前端走 `/api/doubao/search/image?u=` 代理直接 `<img>` 渲染。

## 同声传译 AST 2.0

- **后端**：`lib/src/doubao_ast.dart` 直连官方 WebSocket，最小 Protobuf wire-format 编解码（不引入第三方 Pub 依赖），字段号**全部来自官方 proto 自动生成的常量**（见下条），不再手抄。
- **协议真源**：`third_party/volc_ast/protos/` 是随仓库版本控制的官方 `.proto`；`tool/gen_ast_proto.dart` 直接解析它生成 `lib/src/gen/ast_proto.dart`（`AstF` 字段号 / `AstEvent` 事件码 / `AstW` wire type）。改 proto 后跑 `dart tool/gen_ast_proto.dart`，CI 用 `--check` 校验同步；生成物已入仓，运行期不需要 protoc、Python 或联网。
- **回调与取消**：`151 SessionCanceled` 与 `153 SessionFailed` 同级处理（官方 Demo 语义），被上游取消会显式失败并触发前端重连，不再出现「界面显示同传中、实际已断流」。
- **回声与防漏读**：建会话即开 `TranslateRequest.denoise`。默认“连续播报”和“智能抢话”都使用自适应底噪阈值 + 持续人声确认：短回声发送等长静音，持续人声会停止译文并补发包含弱句首的候选语音，不再无条件吞掉播报期整句话；“耳机模式”关闭软件门控。选择持久化到 `dsc_ast_echo`。
- **音色与语种**：只有目标语种为 `zh`/`en`/`zhen` 才允许公版音色播报；`ja`/`ko`/`fr`/`de`/`es`/`pt`/`id` 等目标语种自动不传 `speaker_id`，也不发送 `is_custom_speaker`（官方默认 `false`），走官方「实时复刻说话人本音」路径。默认音色就是这条服务端克隆链路。
- **鉴权**：默认 `X-Api-Key` + `X-Api-Resource-Id: volc.service_type.10053` + `X-Api-Connect-Id`；Key 优先使用“同声传译 API Key”，留空时回退豆包音声/全双工 Key。Key 填 `APPID|AccessToken`（竖线分隔）时自动改用官方 Demo 鉴权头 `X-Api-App-Key` + `X-Api-Access-Key`，两种控制台凭据形态均兼容。
- **协议**：建连后 `StartSession(100)` → 等 `SessionStarted(150)` → `TaskRequest(200)` 送 16k PCM16 → `FinishSession(102)`；解析源字幕 `650/651/652`、译文字幕 `653/654/655`、TTS `352`、用量 `154`、结束 `152`、失败 `153`、静音 `250`（静默吞掉）。
- **音频**：上行 16kHz/16bit/单声道，首包也统一按 80ms/2560B 合包；握手缓存和实时发送队列均只保留最新 2 秒，建连补发与实时音频经统一 FIFO 按 15ms/包节流，FinishSession 严格排在全部尾音之后。前端优先用 `AudioWorklet` 输出 10ms 帧，旧 WebView 回退 512 帧 `ScriptProcessor`。S2S 下行 24kHz PCM（官方默认 32float）；播放积压只按 1.08～1.16 倍速平滑追回，**不再取消任何已接收的排队音频**，避免整句漏读。
- **语种**：S2T 20 外语 + 2 方言（粤语、上海话）；S2S 8 种（中/英/日/法/德/西/葡/印尼）；另支持官方特殊值 `zhen` 中英反转互译（源和目标同时选「中英互译」，逐句自动判定中↔英方向）。S2S 官方要求源或目标至少一个是中文/英语，前端与后端都会校验。
- **入口**：豆包工具栏 →「豆包同声传译」。六语界面、字幕双栏、开始/结束、后台恢复。
- **可复现验证**：`node tool/ast_frontend_test.js` 覆盖 34 项前端回归（含 2.1 译音增益、1.0x 默认语速、服务端实时克隆音色与吞字修复）；`dart run tool/search_intent_test.dart` 覆盖 55 项搜索意图；`dart run tool/super_search_rules_test.dart` 覆盖 1423 项关键词、65 意图、70 规则与短前缀断言；`dart analyze` 全仓零问题；同传 42 个 `T()` 文案的六语覆盖零缺失。真实 Chromium + 模拟麦克风验证默认模式回声/持续人声、大积压不删音频、六语语种切换和结束顺序；真实 Kewe WebSocket + 官方 Protobuf 模拟上游验证 ready/字幕/TTS/finished、40ms 包、最新 2 秒缓存和 12 秒握手超时。模拟验证不替代真实火山账号与手机外放验收。
- **官方文档**：[同声传译 2.0 API 接入文档](https://docs.volcengine.com/docs/doubao-voice/simultaneous-interpretation2-0-api-access-documentation?lang=zh)。

## 通话语言与后台运行

- 语音通话（Seeduplex）与音视频通话（Seed-Realtime）共用 37 项产品层语言目录；视频通话开始页可直接选语言，语音通话在设置中选择；`auto` 为跟随用户。注意：上游端到端只支持中文（含方言）与英语，选择日语/法语/韩语等会被拒绝，详见「多语言能力边界」。
- 通话中切到其他 App / 桌面不会主动停止麦克风、WebSocket 或 AudioContext；`visibilitychange` 与 `pageshow` 只做恢复，不销毁会话。Termux 侧只持有 `termux-wake-lock`，不再发 Termux:API ongoing 通知；前端用隐藏 `<audio>` 播放近乎无声的 MediaStream，降低 Chrome 后台冻结概率。
- 静音振荡器让 AudioContext 在没有下行音频时也保持 running；Dart 代理与上游 WebSocket 设置 20 秒 ping，降低后台空闲断连概率。
- 屏幕共享由服务端 ADB 采集并注入上游，浏览器切走、不开悬浮窗也会继续采集；受 Android 浏览器后台冻结/厂商杀后台影响，极端情况下 Chrome 进程仍可能被系统终止，这是系统限制，不是应用主动挂断。

## 技术栈

- **Dart SDK**：`>=3.0.0 <4.0.0`，后端只用 `dart:io`，无第三方 Pub 依赖
- **Python 3**：`auto.py` / `doubao_auto.py` 的 ADB 自动化脚本，以及 `tools/i18n_audit.py` 六语审计（均为标准库，无第三方依赖）
- **FFmpeg / ffplay**：屏幕共享编码、后台通话播放、TTS 备用播放
- **ADB（android-tools）**：本机无线调试、屏幕共享、自动化点击/输入
- **ADBKeyboard**：向其他 App 注入中文/日文/emoji（Android 输入法）
- **Termux:API**：`termux-wake-lock`、`termux-media-player`
- **前端**：原生 HTML / CSS / JavaScript，无 npm 构建步骤
- **测试**：Dart（`test/backup_tar_test.dart`、`test/devtools_active_prompts_test.dart`）与 AST 协议生成物校验（`tool/gen_ast_proto.dart`）；六语完整性由 `tools/i18n_audit.py` 手动执行，七项全部通过时退出码 0
- **主要运行环境**：Android Termux；也可在具备 Dart SDK 的桌面环境运行

## 快速开始

> 先按上面的「⚡ 先装这些」和「环境要求与安装（详细）」把 Dart、Python、ffmpeg/ffplay、ADB（以及 Android 上的 Termux:API / ADBKeyboard）装好；只执行下面的 `dart pub get` 不够。

### 1. 检查依赖

```bash
dart --version          # 3.x
python3 --version       # Python 3
ffplay -version         # ffmpeg 包自带；没有就 pkg install ffplay
adb version             # 屏幕共享/自动化需要
```

### 2. 获取源码

```bash
git clone https://github.com/RKHJ-XNWU/Kewe
mv Kewe kewe
cd kewe
```

### 3. 生成 Dart 包配置

```bash
dart pub get
```

项目没有第三方 Pub 包依赖，该步骤只用于生成 Dart 工具所需的包配置。

### 4. 启动服务

在 Termux 的 `~/kewe` 目录中，默认基础路径与源码一致：

```bash
dart run bin/main.dart
```

显式指定基础目录和端口是更通用、也更推荐的方式：

```bash
DSH_BASE="$PWD" DSH_PORT=9999 dart run bin/main.dart
```

启动成功后访问：

```text
http://127.0.0.1:9999/
```

默认配置中的 `DSH_BASE` 为 `/data/data/com.termux/files/home/kewe`。在 Linux、macOS 或其他目录运行时，必须将 `DSH_BASE` 指向实际仓库目录，否则静态文件和数据目录不会落在预期位置。

### 5. AOT 编译（可选）

```bash
dart compile exe bin/main.dart -o app
DSH_BASE="$PWD" DSH_PORT=9999 ./app
```

`app` 已加入 `.gitignore`，不会被提交。

## 最大输出选择器

点击网站左上角的 **MAX / 384K** 按钮即可打开选择器。

| 档位 | tokens | 建议场景 |
| --- | ---: | --- |
| 64K | 64,000 | 短回复、低延迟请求 |
| 128K | 128,000 | 日常对话与中等长度内容 |
| 256K | 256,000 | 长文、复杂推理 |
| 384K | 384,000 | 超长内容、极限输出；默认最大请求上限 |

选择成功后：

1. 前端顶栏、输出核心和推理等级说明立即刷新。
2. 后端将档位原子写入 `$DSH_BASE/data/output_limit.txt`。
3. DeepSeek、豆包、预设和自定义对话模型读取同一档位。
4. 新聊天与续写请求统一使用该值覆盖旧的推理等级输出设置。
5. 模型特例优先：角色扮演固定 32K；2.0-lite / 2.0-mini 上限 128K；2.0-turbo / GLM-5.2 / 2.1 lite/Pro/turbo/Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo 上限 256K。上限模型实际取「所选档位」与「模型上限」的较小值，允许更低。
6. 上游若仍以二进制上限拒绝请求，后端会解析错误并按十进制档位自动收敛后重试。
7. 非法档位会被 HTTP 400 拒绝；配置文件缺失或损坏时回退到 384K。

语音、图片和视频模型不显示无意义的文本 `maxOutput` 字段；四档限制针对对话模型。

## 实时上下文窗口

顶栏上下文按钮每 500ms 更新一次紧凑指示器。点击后可查看：

- 1024K 上下文容量、估算占用、剩余空间和占用百分比；
- 当前模型、消息数量、正文字符数和当前输出上限；
- 最近一次上游返回的 prompt / completion 汇总；
- 当前会话累计的上游 usage 总量；
- 手动刷新和自动定时刷新。

两类数据严格区分：

- **实时估算**：由当前已加载消息、草稿、流式内容和服务端全会话统计得出，仅用于显示上下文压力。
- **上游实测**：仅来自模型响应的 usage 字段，用于展示真实用量；没有上游数据时显示空值，不伪造计费数字。

## 六语国际化

| 代码 | 语言 |
| --- | --- |
| `zh` | 简体中文 |
| `en` | English |
| `ja` | 日本語 |
| `ko` | 한국어 |
| `ru` | Русский |
| `fr` | Français |

语言资源位于 `i18n/locales/`。`tools/i18n_audit.py` 统计六种语言各 **2489 条**（主字典 + `-extra` 扩展 + `fixes.js` + 模块级字典合并后的唯一键），六语键集合零差异、空译文 0、占位符不符 0。日语与其他语言一样经过完整查找与校验路径；开发者工具、下载、豆包、PiP 和精确修正词条另由专用字典模块补充。

```text
i18n/
  i18n.js
  ai-prompts.js
  locales/
    ja.js / ja-extra.js
    zh.js / zh-extra.js
    en.js / en-extra.js
    ko.js / ko-extra.js
    ru.js / ru-extra.js
    fr.js / fr-extra.js
    ds-devtools.js / download.js
    dsc-doubao.js / dsc-pip.js / fixes.js
```

新增界面文案时，应在六种语言中同步维护，并核对 `index.html` 的实际加载顺序。字典通过 `I18N.add()` 加载；当前仓库不包含 README 旧版提及的 `tools/i18n_rewrite.py`、`tools/validate_i18n.js` 等脚本。

## UI 与移动端

`kewe-ui.css` 是统一视觉层，`dsc-control-center.js` 是输出与上下文控制中心。

主要适配包括：

- 统一设计令牌、字体层级、间距梯度、按钮和卡片规范；
- 顶栏玻璃质感、消息进入动画、按钮反馈、弹窗过渡、输出核心轨道动画；
- 支持 `prefers-reduced-motion`，减少动画时不影响功能；
- 支持 `100dvh`、安全区 inset、触屏目标尺寸和移动端正文字号；
- 600px 以下使用独立手机布局，390px 以下进一步压缩控件，330px 以下输出卡片改为单列；
- 表格、代码块和长文本限制在容器内，页面不产生横向滚动；
- 不支持 backdrop-filter 的浏览器自动使用实色背景。

## 视频理解通道（豆包 / 方舟）

视频理解走 `lib/src/doubao_video_ark.dart`，两条通道：

- **TOS 单文件直传**（`useFilesApi=true` 且配置了 `tosBucket`）：原文件二进制直传方舟 Files API，文件落到自己的 TOS 桶，预处理在方舟侧完成。官方对 TOS 通道的单文件上限是 2GB，本项目的 `maxBytes` 默认就是 2GB。
- **无损切片通道**：单文件通道失败时，用 `ffmpeg -c copy` 无损切片（不重编码）成 ≤`segmentMaxBytes` 的段，逐段理解后按时间轴汇总；每段优先走 TOS，失败回退 base64。

真正决定预处理会不会失败的不是文件字节数，而是**抽帧总量**：抽帧量约等于「时长 × fps」，`fps=5` 的 20 分钟视频就是 6000 帧，服务端预处理会以 `InvalidArgumentError("Timeout occurred while processing video")` 超时。因此：

- `frameBudget`（默认 24000 帧）是单文件 / 单段的抽帧预算，超过时自动下调实际 fps（不低于 0.2），配置里的 `fps` 只作为上限；
- 单文件通道失败且属于预处理类错误时，会把 fps 减半再试一轮，仍失败才交给切片通道；
- 只有明确的超时才写入「失败记忆」（`doubao_ark_slowpath.sts`），且只对同一个文件生效，不会因为某个文件失败就把所有大文件判死；
- 预处理等待上限按体积自适应：20 分钟基础 + 每 GB 25 分钟，上限 3 小时；
- `segmentMaxBytes` 只决定切片后每段多大，必须小于 50MB（base64 请求体上限），与单文件 2GB 上限无关；写大了会被钳制回 45MB 并打日志。
- `deepseek-v4-1-flash-261017` 与 `deepseek-v4-1-flash-1214-261214`（DeepSeek-V4.1-Flash 系列）的视频理解走 Responses API，并在路由层叠加 48MB 单分片体积上限。
- **视频理解文件管理**：主界面「更多」中可进入全屏管理页，支持中文、日语、英语、法语、俄语、韩语；可查询方舟文件状态、查看原文件与预处理路径、删除本地管理记录或使用 Ark Key 永久删除 Ark Files API 中的上传文件。TOS 管理设置可直接编辑 Bucket 和「视频对象前缀（父目录）」，页面会预览最终的 `tos://<bucket>/<prefix>/ark_processed/` 路径；这组设置用于后续视频上传、TOS 目录枚举和删除，`ark_processed/` 是 Ark 固定的衍生目录名，会自动追加。修改目录只切换上传与查询/删除目标，不会迁移已有对象。发现 Ark 列表与本地登记之外的历史 TOS 对象需要 ListBucket 权限。彻底删除 TOS 衍生目录时，服务端优先使用 Termux `.env` 中的 `TOS_ACCESS_KEY`、`TOS_SECRET_KEY` 和可选 `TOS_SESSION_TOKEN`，避免页面保存的只读查询凭据覆盖删除授权；删除凭据需要 ListBucket 和 DeleteObject 权限。页面保存的 TOS 凭据会加密存放在 `$DSH_BASE/data/deepseek_chat/doubao_video_ark.json`。Termux 凭据文件路径为 `/data/data/com.termux/files/home/.delete_key/.env`，启动时会自动加载，环境凭据不会复制进账号配置。
- 方舟文件管理记录与上传缓存按条目分片保存：`doubao_ark_managed_files/` 下每个 File ID 一个 `.sts` 文件，`doubao_ark_files/` 下每个上传缓存键一个 `.sts` 文件；原有同名 `.sts` 汇总文件会在升级后迁移到分片目录，迁移成功后删除旧汇总文件。
- Ark Files API 列表与 TOS 对象存储控制台的对象列表是两套查询；控制台能看到 `ark_processed/` 不代表 `GET /api/v3/files` 会返回该目录内容。管理页调用 Ark `GET /api/v3/files?purpose=user_data&limit=100&order=desc` 拉取 File ID 和状态，并按 `has_more`、`last_id` 分页，每页最多重试 3 次。兼容 `data`、`files`、`items` 包装、空列表及二次 JSON 编码响应。列表异常、非 JSON（包括响应体为 `null`）或分页无效时，显示本地登记分片并尝试 TOS 目录枚举；配置 TOS List 凭据后，管理页还会直接调用 TOS `ListObjectsV2`，将 `ark_processed/` 下的 `file-*` 目录与 Ark/本地记录合并，因此没有本地 File ID 的历史目录也能被发现。没有 TOS List 权限或凭据时，只能显示 Ark 列表与本地登记结果，并展示目标 TOS 根路径，不能凭 Ark API Key 推导未登记的对象。正常 Ark 列表展示响应中的 `status`、`tos.bucket`、`tos.object_key` 和 `preprocess_configs.video`；未向浏览器传递可能含临时凭证的 `download_url`。
- TOS 请求按火山官方 SDK 的 TOS4-HMAC-SHA256 规则签名，并支持可选 STS Security Token。删除 TOS 衍生目录时，服务端严格限定在对应 `ark_processed/{file_id}/` 前缀，先完整分页列举对象并校验每个键，再逐个执行 TOS `DELETE Object`，随后重新列举确认目标前缀没有剩余对象才报告成功；失败会报告已完成数量，不会伪报整目录已删。该操作不删除原始视频或 Ark 文件记录。失败详情会包含 TOS 返回的错误码、消息和 RequestId；`SignatureDoesNotMatch` 通常指向凭据、地域、系统时间或缺失/过期的 STS Token，`AccessDenied` 则需授予对应操作所需的 `ListBucket` / `DeleteObject` 权限。只显示“凭据已配置”不代表 TOS 已验证接受它们。
- 原始对象路径以详情响应的 `tos.object_key` 为准；衍生产物路径按视频上传配置的前缀展示为 `tos://<bucket>/<prefix>/ark_processed/{file_id}/`。默认配置下分别位于 `tos://large-video-understand-000/UnderStand_Video/` 和 `tos://large-video-understand-000/UnderStand_Video/ark_processed/{file_id}/`。
- 删除 Ark 文件按官方 `DELETE /api/v3/files/{file_id}` 契约执行，只有响应 `deleted: true`、`id` 匹配且 `object: "file"` 时才报告 Ark 已确认删除；对 Ark 返回结构化 `ResourceNotFound` 的过期/已不存在 ID，则仅清理本地索引并明确提示文件此前已不存在，不声称本次删除成功。TOS 目录有独立的递归彻底删除操作；方舟托管文件默认保留 7 天，过期后本地登记可能仍存在。

## 配置与数据

常用环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DSH_BASE` | `/data/data/com.termux/files/home/kewe` | 静态文件与 `data/` 的根目录；换机器运行必须显式指定 |
| `DSH_PORT` | `9999` | HTTP 监听端口 |
| `DSH_DEBUG` | 未设置 | 设为 `1` 时把未捕获异常的完整堆栈打到 stderr |
| `DS_WORKSPACE` | `$HOME` | 工具模式的工作区根目录 |
| `DS_MASTER_KEY` | 未设置 | 32 字节主密钥，接受 64 位十六进制或 base64；设置后优先于磁盘上的密钥文件 |
| `APP_AES_MASTER_KEY` | 未设置 | API Key 落盘加密（AES-256-GCM）的主密钥：Base64，解码后必须正好 32 字节；缺失或编码/长度不合法时相关加密/解密操作会报错，不会降级为明文 |
| `DS_RATE_MAX_WAIT_SEC` | `900` | 单次请求允许为 429 等待的总预算（秒） |
| `KEWE_ADB_BIN` | 自动探测 | adb 可执行文件路径 |
| `KEWE_FFMPEG_BIN` | 自动探测 | ffmpeg 路径，屏幕共享编码用 |
| `KEWE_AST_UPSTREAM` | 官方 WebSocket 地址 | 同传上游，可指向本地 mock 做端到端验证 |
| `KEWE_DOUBAO_SEARCH_URL` | 官方搜索端点 | 豆包搜索地址，同样可指向本地 mock |
| `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `SOCKS5_PROXY` | 未设置 | 出站代理；媒体下载遇到空密码的非法代理配置会自动退回直连 |

启动时也会加载 Termux 专用 `/data/data/com.termux/files/home/.delete_key/.env`，随后加载 `$DSH_BASE/.env` 与当前工作目录 `.env`；系统环境变量优先，多个 `.env` 中同名变量由先加载的文件优先。`.env` 已写入 `.gitignore`，不要提交。

运行数据位于 `$DSH_BASE/data/`。API Key、会话、上传文件和用户配置不应提交到 Git。分享源码前请检查运行数据、日志和备份文件。

### 数据备份与恢复

界面中的「数据备份」会下载 `.tar.gz` 归档；备份接口要求已登录，恢复接口通过上传归档执行。

| 接口 | 用法 | 内容 |
| --- | --- | --- |
| `GET /api/backup?type=data` | 全库数据备份 | 整个 `data/`，包括所有账号、登录资料、会话、知识库和文件 |
| `GET /api/backup?type=config` | 配置备份 | `models/` 与 `whisper.cpp/`（目录存在时） |
| `GET /api/backup` | 默认综合备份 | `data/`、`models/` 与 `whisper.cpp/`（目录存在时） |
| `POST /api/restore` | 上传 `.tar.gz` | 在临时目录校验并解包后替换数据；登录页仅允许本机回环请求使用 `?login=1` 恢复整库备份 |

- 整库恢复必须包含 `data/auth/users.sts` 和 32 字节的 `data/auth/master.key`；不完整的旧式单账号归档会被拒绝，避免覆盖其他账号数据。
- 恢复会先在临时目录解包并验证路径，再替换目标目录；成功后旧数据目录会被删除，**恢复不可撤销**。恢复前先下载并妥善保存当前数据备份。
- 备份归档包含账号与登录数据，应视同敏感凭据保管，不要公开上传或转发给不可信对象。
- 新版写入支持 USTAR 的 `name` + `prefix` 路径；旧版本曾截断超长路径。若旧归档由受影响版本创建且已有路径碰撞，恢复会因重复文件名而拒绝；即使没有碰撞，已截断路径所对应的原文件名也无法从归档中推回。升级后请重新创建一份备份。
- 外部注入提示词的启用状态按账号保存在 `data/users/<userId>/deepseek_chat/devtools/active_prompt_ids.json`，清除浏览器数据或更换设备不会再清除此状态；整库数据备份也会包含该文件。

## 新增 API

### 获取全局输出档位

```http
GET /api/ds-chat/output-limit
```

### 保存全局输出档位

```http
POST /api/ds-chat/output-limit
Content-Type: application/json

{"tokens": 128000}
```

`tokens` 只接受 `64000`、`128000`、`256000`、`384000`；旧版二进制保存值会在读取时自动迁移。

### 获取会话上下文统计

```http
GET /api/ds-chat/context?sessionId=<会话ID>&dim=ds&model=<模型名>
```

返回消息数、字符数、估算 tokens、上游 usage、累计 usage、当前输出档位和 1024K 上下文容量。

### 翻译按钮接口（双通道，`/api/ds-chat/translate`）

```http
POST /api/ds-chat/translate
Content-Type: application/json

{"text":"...","target":"簡体字中国語（简体中文）","dim":"db"}
```

- `dim`：`db` = 豆包大模型维度（火山方舟 `deepseek-v4-1-flash-1214-261214`）、`ds` = DeepSeek 维度（`deepseek-flash`）。也接受 `provider` / `source`（`doubao` / `deepseek`）以及按 `model` 反查；三者都不传时走 `db`，与旧行为一致。
- 响应：`{"translation":"...","model":"...","dim":"db|ds","requestedDim":"db|ds","fallback":false,"target":"...","streamed":false,"usage":{...}}`；`usage` 是该次翻译的实测用量，不落库、不写会话历史。
- 自动回退：`db` 通道因欠费 / 403 / 401 / 402 / 404 / 429 / Key 未设置而不可用、且 DeepSeek Key 存在时，服务端自动改用 `ds`（`deepseek-flash`）返回译文，此时 `dim` 为 `ds`、`requestedDim` 为请求的 `db`、`fallback` 为 `true`，并带 `fallbackReason`（`account_overdue` / `http_403` / `no_db_key` / `upstream_error` 等）。前端在旧后端（只返回 502 + `detail`）时也会按 `detail` 自动重试 `ds`。
- 缺密钥：`db` 缺方舟 Key 且 `ds` 也缺 DeepSeek Key 时返回 400「请先设置火山方舟 API Key」；`ds` 缺 DeepSeek Key 返回 400「请先设置 DeepSeek API Key」。
- 前端默认策略：不带 `dim` 的点击先走 `db`，服务端回退后返回 `dim=ds` + `fallback=true`；回退不改写本地保存的通道偏好（`localStorage.dsc_translate_dim_v2`），只有手动改下拉才会持久化。

### 配置接口中的能力字段

- `GET /api/ds-chat/config`：返回 `maxOutput`、`maxOutputLabel`、`contextWindow`、`outputOptions`。
- `GET /api/doubao/config`：`catalog.forcedMaxOutputTokens` 和每个对话模型的 `maxOutput` 随全局档位实时变化。

## 质量验证

以下测试不调用付费模型，不生成 AI 内容。

### Dart 静态分析

```bash
dart analyze
```

### 备份归档路径回归

```bash
dart test/backup_tar_test.dart
```

覆盖长 ASCII / UTF-8 路径、长目录、100 字节 name、USTAR prefix 上限、路径校验和、不可表示路径报错及重复文件路径拒绝。

### 外部提示词启用状态回归

```bash
dart test/devtools_active_prompts_test.dart
```

在临时目录里模拟两个账号，校验 `devtools/active_prompt_ids.json` 的启用 id 会去重、过滤不存在的 id、清空后仍以空选择落盘，以及切换账号时状态不会串号。

### AST 协议生成物同步检查

```bash
dart run tool/gen_ast_proto.dart --check
```

比较 `third_party/volc_ast/protos/` 与已跟踪的 `lib/src/gen/ast_proto.dart`；不同步时命令失败。

### 关于历史章节里的测试命令

`test/` 目录当前只有 `backup_tar_test.dart` 与 `devtools_active_prompts_test.dart` 两个文件，`tool/` 目录只有 `gen_ast_proto.dart`。本文 2026-12-11 及更早的维护记录里提到的 `tool/*_test.js`、`tool/*_test.dart`、`tools/i18n_rewrite.py`、`tools/validate_i18n.js`、`tools/validate_output_limits.dart`、`tools/smoke_test.py` 都已不在当前仓库中——那些是当时在本机跑过的验证记录，不能当作现在可执行的命令。仍保留的审计脚本是 `tools/i18n_audit.py`，用法见 `tools/README.md`。

## 项目结构

```text
kewe/
  bin/main.dart                 # 服务入口：.env 加载、目录初始化、路由注册、HTTP 监听
  lib/src/                      # 58 个 Dart 后端模块
    globals.dart                # 路径、环境变量、日志、.sts 转义
    httpsrv.dart                # CORS / 日志中间件 / body 读取 / SSE / 静态文件与 Range
    kewe_auth.dart              # 注册、登录、会话 Cookie、迁移链接
    kewe_secrets.dart           # 账号主密钥与按用户派生的数据密钥
    aes_gcm.dart / sha256.dart  # 纯 Dart 密码学实现，无第三方库
    backup.dart                 # tar.gz 备份与恢复（USTAR name + prefix）
    chat_send.dart              # 聊天请求构造与统一 max_tokens 注入
    chat_handlers.dart          # 会话、输出档位、上下文等 HTTP handler
    deepseek_api.dart           # DeepSeek 各档位模型调用
    rate_guard.dart             # 429 判定、等待与重发
    stream_pacer.dart           # 流式接收侧积压检测与平滑分发
    doubao.dart                 # 豆包接口与模型能力目录
    doubao_ast.dart             # 火山引擎同声传译
    doubao_realtime.dart        # Seeduplex / Seed-Realtime 实时通话
    doubao_video_ark.dart       # 方舟视频理解：切段、转写、续写
    doubao_search.dart / doubao_translate.dart / doubao_wiki.dart
    doubao_tools.dart / tools.dart / tool_gate.dart   # 工具模式 schema 与执行器
    files.dart / sessions.dart / knowledge.dart / forum.dart / vocab.dart
    media_proxy.dart            # 媒体代理与下载，含 SSRF 防护
    realtime_screen.dart / android_aaudio.dart / virtual_display.dart
    gen/ast_proto.dart          # 从官方 AST proto 生成的协议常量
  index.html                    # 单页入口
  deepseek-chat.js / .css       # 主聊天逻辑与既有组件样式
  dsc-*.js / dsc-*.css          # 豆包、同传、画中画、论坛、词汇等扩展模块
  kewe-*.js / kewe-*.css        # 登录、主题、语言切换、全屏等界面层
  i18n/                         # i18n.js 运行时 + locales/ 六语字典
  knowledge/                    # 内置知识库：base/ 文档与 db/ 集合定义
  st.py                         # 一键启动脚本：编译 + 前台 / 后台 / 守护服务
  adb_up.sh / auto.py / doubao_auto.py / ha.py   # ADB 自动化脚本
  tool/gen_ast_proto.dart       # AST 协议生成与 --check 校验
  test/                         # backup_tar_test.dart、devtools_active_prompts_test.dart
  tools/i18n_audit.py           # 六语审计，用法见 tools/README.md
  third_party/volc_ast/         # 随仓库维护的官方 AST proto / Demo 资料
  pubspec.yaml                  # Dart 项目配置，dependencies 为空
```

## GitHub 仓库 About 建议

仓库右上角 **About** 直接复制下面内容即可。

- **Description（简介）**：

```text
Kewe（聚维）— Android Termux 本地大模型工作台。Dart 后端 + 原生 Web，支持 DeepSeek / 豆包实时语音、音视频通话、同声传译与 ADB 自动化。
```

- **Website**：没有独立官网就留空；不要填 `http://127.0.0.1:9999`。
- **Topics**（GitHub 会自动转成标签）：

```text
dart, termux, android, llm, deepseek, doubao, volcengine, realtime-audio, speech-recognition, simultaneous-interpretation, adb, automation, self-hosted, vanilla-js
```

- 勾选 **Include in the home page**，让简介显示在仓库首页。

需要英文简介时用：

```text
Kewe (聚维) — a local-first LLM workbench for Android Termux. Dart backend + vanilla web UI, with DeepSeek/Doubao realtime voice, video calls, live interpretation, and ADB automation.
```

## 故障排查

### 页面或静态资源找不到

确认启动时设置了正确的 `DSH_BASE`：

```bash
DSH_BASE="$PWD" dart run bin/main.dart
```

### 修改后浏览器仍显示旧样式

静态资源带版本查询参数。硬刷新页面，或在二次开发时同步更新 `index.html` 中相应资源的 `?v=` 值。

### 选择档位后上游仍然截断

检查上游模型本身的最大输出、套餐、余额和服务端错误。Kewe 能强制请求参数，但不能解除供应商限制。

### 上下文显示与账单不同

占用环是上下文估算，账单应参考上游 usage 与服务商账单。二者用途不同，不应直接比较。

### 数据目录权限错误

确认 `DSH_BASE` 可读写，并避免使用其他用户的私有目录。不要通过提交密钥或个人数据来“修复”权限问题。

## 安全说明
- 不要在源码、README、Issue 或提交历史中写入 API Key、GitHub Token、Cookie 或个人隐私数据。
- **运行数据默认明文落盘**：聊天正文与上传文件都不加密，旧版 `KWENC1:` 密文会在首次登录时迁移成明文（见 `lib/src/sessions.dart` 的 `encryptLegacyUserDataForCurrentUser`）。磁盘、备份包、云同步目录被拿走，等于内容直接泄露。
- 中转站维度已停用，不应通过修改前端隐藏状态重新开放不可信转发通道。
- ADB 与工具模式具有高权限，应仅在明确授权和可信环境中使用。
- 上游模型可用性、额度和内容限制由对应服务商决定。

### 本地使用边界（默认部署方式）

Kewe 的鉴权模型假设「一台机器、一个使用者」。下面这些设计在单机上是便利，搬到公网就变成入口：

| 能力 | 位置 | 单机时 | 暴露到公网时 |
| --- | --- | --- | --- |
| 注册接口无开关、无限流 | `lib/src/kewe_auth.dart:465` | 方便加账号 | 任何人可注册，继而调用备份接口 |
| 整库备份导出 `data/` | `lib/src/backup.dart:315` | 方便迁移 | 任一登录用户可导出全部账号与 `master.key` |
| 整库恢复覆盖 `data/` | `lib/src/backup.dart:605` | 方便回滚 | 任一登录用户可替换全实例数据 |
| 登录页 `?login=1` 恢复 | `bin/main.dart:282` | 本机可自救 | 反向代理后所有请求都是 127.0.0.1，回环判定失效 |
| 监听 `0.0.0.0` | `bin/main.dart:431` | 局域网内可访问 | 端口直接对公网开放 |
| 静态目录按登录放行 | `bin/main.dart:266` | 使用方便 | 登录后可下载整个仓库源码 |

**结论：默认配置只适合 `127.0.0.1` 或家庭局域网。** 不要把它部署到云服务器，不要做公网端口映射、内网穿透或反向代理对外暴露。

### 确需公网访问时的加固清单

1. 先在本地注册好账号并确认能正常登录，再把注册口关掉：在 `lib/src/kewe_auth.dart` 第 465 行前直接返回 403。
2. 应用只绑回环：把 `bin/main.dart` 第 431 行的 `InternetAddress.anyIPv4` 换成 `loopbackIPv4`。
3. TLS 交给 Caddy / nginx，不要让 Dart 服务直接对外；同时给 `lib/src/kewe_auth.dart` 第 245 行的 Cookie 补上 `Secure`（没有 HTTPS 时别加，否则浏览器不保存 Cookie）。
4. 关闭或限制 `?login=1` 的本机恢复入口（`bin/main.dart:282`），反代场景下它会默认放行。
5. 给 `/api/auth/*` 加频率限制，当前登录与注册都没有任何限流。
6. 把 `/lib/`、`/bin/`、`/tool/`、`/test/`、`*.dart`、`*.py` 加进 `_isPrivateStaticPath` 的黑名单。
7. 云厂商 AK/SK 使用子账号并收窄到最小权限，不要用主账号密钥。
8. 会话有效期是 30 天且不轮换，公网场景建议缩短。

以上做完只代表「可以暴露」，不代表已通过安全审计。个人使用的最优解仍然是不暴露。

## 维护记录

2026-12-02（豆包维度恢复 DeepSeek fetch + 同传拒绝原因可读 + 多语言深度补全）：

- **纠偏：豆包维度重新可以调用 DeepSeek 官方 `fetch`**。上一版把 `execToolFetch` 在 db 维度直接改道成豆包原生搜索，导致“豆包模式下没有真正的网页抓取”。现在无论 db / ds，只要配了 DeepSeek API Key 就走 `deepseekOfficialFetch`（返回 Markdown 全文）；只有**没有** DS Key 时才降级到豆包搜索并在结果里明确标注“仅摘要、非全文抓取”。`fetch` 的 schema 描述同步写明“豆包维度同样可以调用”。逻辑用 Dart 单测覆盖 5 个分支，全部通过。
- **同传拒绝原因不再丢失**：过去参数非法（语种不支持、源=目标、Key 未配置）时后端返回 HTTP 400 JSON，而浏览器的 `WebSocket` 读不到 400 的响应体，用户只看到“连接失败”且**无限自动重连**。现在先升级 WebSocket，再把 `{type:'error', message, fatal:true}` 推给前端并关闭；前端识别 `fatal` 立即停止重连并显示具体原因。
- **同传错误消息全语种化**：后端错误串是中文（如 `官方不支持源语种：xx`）。前端新增 `astErrText()`：先整句精确匹配，失败再拆出「xx：」前缀单独翻译、动态尾部（语言码/状态码）原样保留，日语界面不再出现「同時通訳エラー：官方不支持源语种」。
- **同传音频突发保护**：80ms 合批后若单包超过 12800B（400ms），强制按 2560B 切片入队，防止极端突发被网关判非法。
- **修复 40 条 `T()` 已包裹但字典缺 key 的文案**：缺失时 `I18N.t()` 会原样返回 key，导致其余语言界面残留日文/中文。补入 `fixes.js` 六语共 240 条，覆盖同传面板（原文/译文/模式/源语言/目标语言/开始同传/结束/等待开始/正在结束/标题/约束/错误）、开发者工具（注入/删除/批量操作的全部提示与确认）、豆包配置项（同传 Key、搜索 Key、模块未加载）、文件下载失败。
- **动态拼接文案改模板**：`🤖 思考链…（全 N 轮）`、`📖 已写 N / M 字`、`已添加 N 条：`、`共 N 条结果（滚动加载更多）` 过去是把数字拼进语种字符串，永远匹配不到词条；现统一改成 `{0}` 占位模板 + `dscT(key, args)`，五语可翻。
- **语种下拉本地化**：`中文 / 日本語 / 粤语 / 上海话 / 中英互译（自动）` 跟随 UI 语言；`Français / Deutsch / Español` 等无译名的母语名保持原样（由 DOM 翻译层的部分匹配自动处理，不重复翻译）。
- **验收**：`dart analyze lib` 仅 3 条既有 `tts_lang.dart` 警告；同传端到端（官方 pb2 造假上游）**18/18 通过**——ready、原文/译文字幕、24k32float TTS、usage 计费、finished、S2T 无 TTS、zhen 互译、100 包音频字节零丢失、4 类非法参数被拒且消息带 `fatal`；六语运行时扫描 en/ko/ru/fr 仅剩品牌名 `聚维` 与模型 ID 两个保留项。

2026-12-02（多语言 100% 适配 + 豆包原生图搜 + 协议依赖入仓）：

- **修复长句被片段替换成“半译半原文”的混排**：`i18n.js` 的“部分一致”索引过去把整句也收录进去，导致字典里没有的整句被拆成短语逐段替换，出现 `Built-in web searchをEnabled化した後…` 这类中日英混合文案。现在部分索引只收 2–24 字、非句末标点的短标签；含 `。！？` 的整句一律只走精确匹配。复验后该类混排归零。
- **修正字典 key 与源码原文不一致导致的整句失效**：内置网页搜索提示的 key 过去写成 `開启内蔵ウェブ検索后需配置…`（错字混写），与源码 `内蔵ウェブ検索を有効化した後、…` 不匹配，永远命中不到。现按源码真实原文登记六语词条。
- **补齐新增模块的 26 条六语词条**：同声传译面板（约束说明、重连/连接/结束/错误/断线状态、麦克风恢复与失败、`zhen` 校验、麦克风请求与不可用）、同传 API Key 说明、文件上传重试、以及豆包模型下拉列表 12 个展示名（模型 ID 原样保留，只本地化括号内的中文说明）。`fixes.js` 现为最后加载的精确覆盖层。
- **登录页首屏本地化**：`KEWE / 聚维 · private workspace` 的副标题过去硬编码英文，现走 `brandSub` 六语字典。
- **文件管理上传重试**：`ds-files.js` 里 `'再試行 ' + attempt + '/3'` 是 HTML 拼接、绕过 `t()`，现改为 `dsT('再試行')`。
- **验收**：playwright + 系统 chromium 真登录后逐语言扫描（强制展开 26 个隐藏面板，534–537 条可见文案/属性），en/ko/ru/fr/ja 均为 0 条未适配；唯一保留项是模型 ID `[抗截断]gemini-3.8-flash`（技术标识符，翻译会破坏后端匹配）。登录页 6 语 0 缺口（仅语言名本身保持原语言）。静态资源版本提升到 `20261202-i18n2`。
- **豆包原生图搜大幅增强**：`web_search` 新增显式 `search_type`（`web` / `image` / `visual`）与 `image_base64`，工具描述强制“找图必须走 image/visual，禁止 fetch 抓图片站”；`dbSearchModeOfQuery` 扩充六语图片意图词并新增“生图意图”排除（画一张/生成图片/draw/génère 等不再误判为搜图）。
- **堵死“模型无脑调 fetch”**：豆包维度下 `fetch` 不再落到 DeepSeek 抓取——图片 URL 自动改道豆包原生图搜图（visual），网页 URL 改道豆包原生文搜文（带正文摘要），并显式告知模型改用 `web_search`。
- **工具模式下也保留原生图搜**：`chat_send` 过去只在“未开工具模式”时做豆包预搜索，现在只要本轮带图或命中图片意图，即使开了工具模式也先走原生 visual/image 搜索，并把“已附图搜结果、不要再用 fetch 找图”写进上下文。
- **搜索结果图片强制保留**：`dbSearchToolText` 每篇最多输出 5 张 Markdown 图片，并在末尾加硬性要求“必须原样输出 `![说明](url)`，禁止改写成查看原图文字链接”。
- **同传协议依赖入仓**：官方 `protos.tar.gz`（`ast_service.proto` / `events.proto` / `rpcmeta.proto` / `au_base.proto`）与 Python Demo（`ast_demo.py` + `python_protogen` pb2 + 测试音频）落到 `third_party/volc_ast/`，附来源、协议要点与版权边界说明；运行期不再依赖临时目录或联网下载。逐字段复核：`request_meta=1 / event=2 / user=3 / source_audio=4 / target_audio=5 / request=6 / denoise=7`、`ReqParams.mode=1…corpus=100`、`Audio.binary_data=14`、`RequestMeta.SessionID=6` 与手写 wire-format 完全一致。
- **验证**：`dart analyze lib` 仅 3 条既有 `tts_lang.dart` 警告；搜索意图判定单测 15/15 PASS。

2026-12-02（同传完美化）：

- 协议与官方源码逐字段对齐：下载官方 `protos.tar.gz` 与 `ast_python_client` Demo，用**官方生成的 protobuf 代码**双向校验手写 wire-format（官方 pb2 解析请求零失败、字段号与 `ast_service.proto` 完全一致），并以官方 pb2 构造假上游做端到端回归，16/16 断言通过（ready / 原文 650-652 / 译文 653-655 / TTS 24k 32float / usage 计量 / finished 收尾 / 非法语种组合 400 拒绝），音频字节零乱序、零丢失、单包 ≤2560B。
- 鉴权双轨兼容：单密钥沿用 `X-Api-Key`（与播客等接口同款、真实 Key 已验证，字节级不变不引入回归）；Key 填 `APPID|AccessToken` 时自动切换官方 Demo 鉴权 `X-Api-App-Key` + `X-Api-Access-Key`（火山文档 6561/1756902 建连示例头），两种控制台凭据形态都能连。
- 修复“说两句就断”的最后一类残因——音频回调停滞：`onaudioprocess` 对静音也照常触发，只要回调静默超过 3 秒（`lastAudioAt` 真正接入看门狗）即判定 ScriptProcessor 被安卓 Chrome 停掉，自动重建采集链；回前台时立即体检一次，后台停滞不再靠人手恢复。
- 上行音频统一 FIFO 队列 + 15ms/包节流：SessionStarted 后的积压补发不再突发连发，FinishSession 以哨兵严格排在全部音频之后，尾音与最后一句译文绝不被吞；字幕合并同时兼容累计式/差分式/重叠半句三种上游语义，去重不重复。
- 新增官方特殊值 `zhen` 中英反转互译（源和目标同时选「中英互译」，逐句自动判定中↔英方向）；`AudioMuted=250` 静音事件静默吞掉不再落入错误分支；UsageResponse 的 `billing` 按嵌套 message 正确解析 `duration_msec`。
- `index.html` 静态资源版本提升到 `20261202-astfix1`。

2026-12-02：

- 修复同声传译“说两句就断、后面没声音”的根因：麦克风 `ScriptProcessor` 被接到 0 增益节点后，安卓 Chrome 会把静音分支优化掉，音频回调在首包后停止；现改为直连 `AudioContext.destination`，并保留首句缓冲、80ms 切片、尾音 flush、断线重连与麦克风看门狗。实测假上游连续收到 2560B 音频包，停止后最后一句译文仍保留。
- 修复“目标语言选日语、页面却显示中文”：`i18n.js` 的 UI 自动翻译把 `.dsc-ast-text` 里的日语译文再次翻成中文；已将同传原文/译文加入 `SKIP_SEL`，目标语言完全由 AST 决定。
- 图片搜索改为直接显示：优先使用搜索返回的缩略图，统一走 `/api/doubao/search/image` 代理并校验真实图片字节；模型上下文输出 Markdown 图片语法，前端把历史“查看原图”链接自动转成 `<img>`，不再要求用户点链接。
- 实时音视频通话 AI 字幕按句末标点做视觉分段，保留落库原文不变，解决长段字幕看起来“未分片”的可读性问题。
- `index.html` 静态资源版本提升到 `20261202-callfix3`，避免安卓 WebView/Chrome 继续使用旧 JS。

2026-12-02（插件图片 / 可交互卡片 / 前缀强制 / TTS 跨语言与语言判定）：

- **插件必须返回图片**：新增 `dsPatchSourceImages()`，方舟联网内容插件的 citations 常常只有标题/链接/摘要、没有封面，现在对没有封面的前 3 条引用用豆包图片搜索补一张真实配图，补完后以 `sources` + `patch=1` 增量下发；前端同时从模型正文的 Markdown / `<img>` 中抓图补给无封面卡片。两处叠加后，抖音百科、头条图文、墨迹天气的卡片不再只剩灰底占位。
- **卡片大幅提升可交互性**：`.dsc-src-card` 现在按 URL 后缀自动识别媒体类型——视频内联 `<video controls>`、音频内联 `<audio controls>`、文档给「预览 + 下载」、图片点击进灯箱；每张卡都有真实「下载」按钮。新增 `/api/dl` 统一媒体代理（支持 Range 206、`Content-Disposition` 中文文件名 RFC 5987 双写、SSRF 白名单校验、512MB 上限），解决跨域直链下载被 CDN 拦成「新标签页打开」以及 `<video>` 无法拖动进度的问题。
- **AI 生成的图片直接进聊天窗口**：`mdImageHtml()` 改为 figure 结构，图片下方固定带「放大 / 下载」两个按钮；灯箱支持点图放大、下载、Esc/点遮罩关闭。生成的音频同理可播可下。
- **抖音百科前缀 100% 触发**：非豆包通道不再只写一句「必须联网」交给模型自觉——后端在检测到前缀后**先代为检索**（`dbGlobalSearch`），把结果作为知识上下文注入 system，并把引用转成可交互卡片在建连时立即下发；没有搜索 Key 时明确告知「本次未检索」，禁止模型改口成「你只发了某个词」。新增 `plugin_used` SSE 事件，前端据此判断是否生成插件结果卡。
- **修掉「假插件卡片」**：旧实现只要「抖音百科总开关」是开的，就给每一条普通聊天挂一张「抖音百科·本次结果」卡，导致用户没写前缀也看到百科卡片。现在只认三个真实信号：显式插件按钮、正文前缀、后端 `plugin_used`/`sources` 事件。
- **修复前缀提示的语言泄漏**：`dbIntentToastKey()` 旧实现无条件返回日语「抖音百科を強制適用しました」，中文/英文界面都会看到日语；改为六语。
- **Edge TTS 语言判定（用户报的两个具体错误）**：
  - 中文「日本」被读成 nihon —— 根因是 `日本` 被收进日语汉字词表，而它是日中同形词（中文「去日本旅游」完全正常）。已移除，并补注释禁止再收「日本/料理/学校/新聞/無理」这类同形词。
  - 日语「日記」「毎日」「天気」被读成中文 —— 新增 `_jaStrongWords`（日文特有字形词表，含 `日記/毎日/毎朝/毎晩/毎週/毎月/毎年/大丈夫/病院/元気/天気/時計/眼鏡/飛行機/自転車/映画/音楽/言葉/気持ち/大切/心配/友達/仕事/勉強`），命中即判日语，优先级高于中文单字强标记；前后端（`tts_lang.dart` 与 `deepseek-chat.js`）同一口径，禁止漂移。
- **Edge TTS 跨语言不停顿**：
  - 后端新增 `EdgeTtsSession` 复用同一条 WebSocket：旧链路每读一块就 `WebSocket.connect` 一次，英语段读完切中文段要重新 TLS+握手 300~1500ms，听感就是「卡一下」。实测 3 段总耗时从 3011ms 降到 665ms。
  - 流式 TTS 路径补上跨帧安全的 ID3v2 剥离（旧实现只有非流式路径剥，流中间出现 ID3 会让解码器重新初始化，块与块之间顿一下）。
  - 前端播放改为 Web Audio `AudioBufferSourceNode` 时间轴排程：旧实现每块 `new Audio()`，每次都要重建解码器与输出管线，块间有 80~400ms 真空；现在所有块解码后首尾相接排在同一条时间轴上，样本级连续。Web Audio 不可用时自动回退逐块播放。
- 静态资源版本提升到 `20261202-media1`（`deepseek-chat.js` / `dsc-doubao.css` / `i18n/locales/fixes.js`），避免安卓 WebView 继续使用旧文件。
- 新增媒体交互层六语文案 11 条 × 6 语言（下载/放大/预览/关闭/开始下载/打开官网/打开原文/查看摘要/收起摘要/复制摘要/媒体不可播放提示），运行时逐语言校验零残留。

2026-12-02（插件与稳定性修复）：

- 修复 ffmpeg 误报：前端不再把任何包含 `ffmpeg` 的错误文本都映射成“缺少 ffmpeg”；后端新增 `ffmpeg_missing` 与 `capture_failed` 区分，只有 `Process.start` 真正找不到可执行文件时才提示 `pkg install ffmpeg`，编码失败/超时/输出无效会显示真实错误。
- 修复通话字幕“...”截断：移除 `.dsc-vc-sub .txt` 的 `-webkit-line-clamp: 3` 和 `overflow: hidden`，完整文本改为外层字幕容器统一滚动，面板最高 36vh，并自动滚到最新一句；不再要求点“展开”才能看全，也不会严重遮挡视频。
- 强化提示词注入：除 system 消息外，把外部注入内容同时放到本轮 user 正文最前部，并加“必须遵守、优先级高于历史与角色扮演”的明确边界；工具模式与普通模式都保留，避免多条 system 被上游合并/丢弃后模型像没听到。
- 插件结果改为带图的可交互卡片：后端保留 `image/image_url/thumbnail/cover` 字段并透传插件类型；前端为抖音百科、墨迹天气、头条图文渲染缩略图、来源标签、查看/收起摘要、复制摘要、打开原文按钮；没有 citations 时也会用模型结果生成一张带内联 SVG 封面的结果卡，保证三类插件都有图、可交互。
- README 增加同声传译受限、音视频/实时语音可能导致多语言通话不可用、豆包共享屏幕可能极其不稳定/容易中断的技术限制说明；静态资源版本提升，避免安卓 WebView 继续使用旧文件。

2026-11-26：

- 修复 KI-004（删除确认被单词本 / 论坛全屏页遮挡）：确认框移出 app 堆叠上下文、挂到 `body` 顶层并把 z-index 提到 100200；两个模块的确认框加单飞守卫与 OK 文案复位；修正论坛 `'OK要'` 拼接错句。
- 修复 KI-002（深度思考 / 联网搜索吐司消失）：根因是主 IIFE 内 `T()` 未定义，9 处改为 `dscT()`；吐司宿主移到 `body` 顶层，并修正 KEWE toast 样式选择器。
- 其他堆叠 / 误触修复：文件列表单文件删除补二次确认；通话浮层 z-index 提到 100200，不再依赖 Fullscreen API；悬浮球挂到 app 内并降到 99999，避免压住确认框 / 全屏页；认证门禁出现时清理注销确认层；论坛置顶 / 注目 / 非显示的确认文案改走 `T()`，去掉 `'OK要'` 前缀。

2026-11-25：

- 根治视频分段理解 `HTTP 400 / InvalidParameter / audio_url duration 8ms`：根因是上传时没写 `preprocess_configs.video.model`（该字段缺省时方舟不处理视频音频，只挂约 8ms 占位音频）。现在带音轨的视频一律显式指定该字段：优先复用推理模型，非方舟原生 id 才兜底 `doubao-seed-2-0-lite-260428`；`file_id` 缓存加入预处理模型判定，避免复用旧的无音频产物；服务端仍判音频过短时先换音频模型重传，只有最后一步才降级为纯视频，并在结果里显式标注「降级」。自测脚本 `tool/selftest_audio_gate.dart` 的 34 项断言全部通过，`dart analyze lib tool` 零问题。
- 新增「已知问题（Known Issues）」章节与 `KI-xxx` 编号规则，登记 KI-001（加载更多历史消息后滚动位置异常，需多次上滑才能到达顶部；P3，未修复）。

2026-11-23：

- 新增四档全局最大输出与实时上下文控制中心。
- 完成全站统一视觉、动画和移动端重构。
- 规范化六语资源并补齐运行时测试。
- 重写 README，使其与当前 Dart 源码、接口和目录结构一致。
- Dart 静态分析达到零错误、零警告。
