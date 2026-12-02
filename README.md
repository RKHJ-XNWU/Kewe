# Kewe（聚维）

Kewe 是一个以 Android Termux 为主要运行环境的本地大模型工作台。后端使用 Dart，前端使用原生 HTML、CSS 与 JavaScript；会话、配置和文件默认保存在本机，无需单独部署数据库或前端构建工具。

当前可用模型通道为 **DeepSeek（ds）** 与 **豆包 / 火山方舟（db）**。历史中转站通道（st / relay）已在前后端停用，本文不再提供其使用方法。

## ⏸ 部分功能暂停开发（2026-12-03）

多语言语音 / 音视频通话仍暂停新功能开发；**同声传译 AST 2.0 已恢复主动维护**，本轮完成采集、回声、防叠播、缓存、重连与结束顺序的专项稳定性改造。

| 功能 | 状态 | 暂停原因（均为上游硬约束，客户端无法突破） |
| --- | --- | --- |
| 多语言语音 / 音视频通话 | 暂停开发 | 端到端实时语音模型（Seeduplex）官方只保证中文与英语（文档原话：“端到端模型仅对中文有较好支持，其他语种效果暂时还不能保证”）；公版精品音色（Vivi / 小何 / 云舟 / 小天）与语种强绑定，非中英目标语言只能放弃音色指定走复刻。 |

同传的 S2T/S2S 通道、字幕、断线重连、`denoise` 与三种回声模式均保留并持续维护；中英通话不受影响。多语言通话的恢复条件仍是上游开放对应能力。

## 本次版本重点

- **同传漏读/不读专项修复**：默认“连续播报”不再把整段播报期的真实人声全部替换为静音；低能量回声仍被抑制，持续人声达到自适应条件后会停止译文并连弱句首一起补发。已接收译文不再因播放积压而删除，1.08～1.16 倍速平滑追回，解决“整句漏读甚至不读”。23 个 AST 语种名称显式适配中/英/日/韩/俄/法六种界面语言，切换 UI 语言即时重建下拉，中文界面不再残留 Deutsch/Türkçe 等原名。
- **同传识别率与连续断句专项修复**：新增低音量语音适度增益与峰值限制，非播放期弱语音不再因能量偏低直接当作静音；新句保留最多 200ms 句首预滚音频。AST 2.0 未开放 VAD 判停时长参数，因此在客户端增加短停顿桥接：1.2 秒内的词间停顿若很快续说，只保留 80ms 间隔再送上游，避免“这是 / 什么意思”被切成两次独立翻译；真实停顿达到 1.2 秒仍完整放行并正常收句。后端把字幕 `start_time/end_time` 传到前端，同一连续发言的多个 `SubtitleEnd` 不再立即换行，而是按音频时间戳合句；英文片段合并自动补空格。
- **同传底层稳定性**：采集使用真实 `AudioWorklet`（旧 WebView 回退 `ScriptProcessor`）；断线与握手缓存只保留最新 2 秒，上行按 80ms/2560B 包经 FIFO 节流发送；12 秒 `SessionStarted` 超时、尾音先排空再结束。真实 Chromium 验证默认模式低能量回声静音、持续人声恢复、两段大积压音频均保留、断线重连和 finish 顺序。
- **超级智能搜索（意图触发，不再逐条强搜）**：DeepSeek 与豆包维度共用同一套六语意图判定。明确“帮我找一下 / 帮我找找 / 查询 / 检索 / 凭什么 / 为什么 / 拿出证据 / 给出依据 / 来源 / 引用”、实时事实、推荐评测等触发搜索；问候、纯定义、创作、代码、普通翻译不搜，也不因“有附件”就自动搜索。总开关为 `DS_SUPER_SEARCH`，旧 `DS_FORCE_WEB_SEARCH` 仅保留兼容并固定为 `false`。
- **360 条显式关键词 + 联网插件强制检索**：新增 `lib/src/super_search_keywords.dart`，中/英/日/韩/俄/法各 60 条，共 360 条唯一关键词；任意命中即触发搜索，“最新 / 查询 / 检索”单独出现也生效，同时仍保留未命中关键词的普通闲聊不乱搜。显式调用抖音百科、墨迹天气、头条图文时强制真实检索；除原有插件按钮外，`抖音百科：`、`墨迹天气：`、`头条图文：`等文本前缀也会映射到 `douyin/moji/toutiao` 信源，不受普通意图排除规则与信源开关拦截。
- **搜索维度能力边界**：两个维度都支持网页检索；**文搜图 `image`、图搜图 `visual` 仍是豆包维度特有**。带图说“找相似/同款/帮我找找”走 visual，无图说“文字搜索图片/找几张图”走 image；DeepSeek 收到同类意图只执行自己的网页搜索，不调用豆包原生图片搜索。
- **每次请求最多预检索一次**：主流程按搜索维度而不是模型通道执行，新增 `searchPrehandled/superSearchHandled` 阻止流式工具、非流式工具和旧前缀兜底重复搜索。Key 缺失或上游失败不堵死对话，会明确要求模型如实说明未能联网核对；工具模式仍可在检索后继续 fetch 正文。
- **回归证据**：`tool/super_search_rules_test.dart` 覆盖 783 项断言，逐项验证 360 个关键词真实触发、归一化后零重复、三类插件前缀与真实信源白名单、非关键词闲聊不搜及双维度图片搜索边界；`tool/search_intent_test.dart` 保持 32 项原回归全通过；`tool/ast_frontend_test.js` 覆盖 19 项，包括默认模式持续人声、弱语音增益、句首预滚、短停顿桥接、真实停顿收句、中英文合句、大积压不取消音频、23 语种×6 界面语言。
- **多语言全面复查**：五语 DOM 全量扫描（登录页 + 已登录 + 17 个预渲染面板 + 26 个动态面板 + `placeholder/title/aria-label/alt/data-tip`）残留 **0**；584 个 CJK key × 5 语词典覆盖 **0 缺失**（六语各 2280 条完全对齐）；补掉 relay 模型名 `[抗截断]gemini-3.8-flash（Gemini Flash）` 的六语映射。`missingReport` 剩余项均为 `＋` 符号、会话标题与英文模型 ID，属专有名词/用户数据，不翻译。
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
- **37 种通话语言**（⏸ 多语言通话已暂停开发，中英双语仍可用）：豆包语音通话与音视频通话内置 37 种语言清单（中文、英语、法语、俄语、日语、韩语、德语、西班牙语、葡萄牙语、意大利语、阿拉伯语、土耳其语、越南语、泰语、印尼语、马来语、荷兰语、波兰语、瑞典语、挪威语、丹麦语、芬兰语、捷克语、罗马尼亚语、匈牙利语、希腊语、希伯来语、印地语、孟加拉语、乌尔都语、乌克兰语、波斯语、斯瓦希里语、菲律宾语、缅甸语、高棉语、老挝语），提示词按所选语言硬约束，避免被模型折叠成英语；前端界面仍为六语。
- **后台通话保活**：语音/音视频通话切出浏览器、回到桌面或切到其他 App 时，不停止麦克风、WebSocket 或 AudioContext；新增静音振荡器保持 AudioContext running、`visibilitychange/pageshow` 自动恢复、上游 WebSocket 20 秒心跳。手机屏幕共享仍由服务端 ADB 注入，后台不收预览帧。
- **气泡区分**：音视频通话用户气泡改为靛蓝底、左侧 3px 强调条、左下 5px 小圆角、右移 12px；与 AI 气泡有约 20% 的明显视觉差异，避免把 admin 的话认成豆包。
- **设置保存无弹窗**：中转站停用提示不再弹模态框/`alert`，设置保存时只保留轻量 toast 或静默，不再被“中转站泄露文字”弹窗打断。
- **通话字幕完整显示且不遮画面**：字幕保留最近 3 条，长消息不再做 3 行截断、不再出现“...”；完整内容放在气泡内滚动，面板最高 36vh，固定在控制条上方，最新一句自动滚到可见位置，既能看到全文也不会铺满视频。
- **以图搜图图片可查看**：按官方字段补 `HostInfo.Hostname`、`Snippet.Image.ThumbnailUrl`，image 模式加 `ImageFilter` 过滤 1x1 图标/极端长宽比；新增同源代理 `/api/doubao/search/image?u=...`；图片/视觉搜索会先预取校验，打不开的 URL 直接剔除，只把可解码的真实图片交给模型。前端 Markdown 外链图片自动走代理，失败退化为“查看原图”文字，而不是破图小图标。
- **同声传译延迟与错误修复**：官方成功码 `20000000`（message=OK）不再被当成错误弹出“同传错误：OK”；目标语种与播报模式写入 localStorage，刷新后保持；首包也统一按 80ms 合包，播放队列不再只改时间轴而遗留旧音频，避免延迟滚动与叠播。
- **后台通话保活**：通话/同传期间由 Termux 持有 wake lock + ongoing 通知；前端新增隐藏 `<audio>` 音频锚点，避免 Android Chrome 把后台标签页判定为安静页冻结。屏幕共享仍由 Dart 服务端 ADB 采集，不依赖前端悬浮窗。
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
- 用户规则优先于上游二进制：角色扮演（charter / character）模型固定 **32K=32,000**；Doubao-Seed-2.0-lite 与 Doubao-Seed-2.0-mini **上限 128K=128,000**；Doubao-Seed-2.0-turbo、GLM-5.2 与 Doubao-Seed-2.1 lite / Pro / turbo / Evolving **上限 256K=256,000**。上限模型实际发送 = min(所选档位, 模型上限)，允许更低。
- 模型特例由「固定值」改为「最大上限」：2.0-lite / 2.0-mini ≤ 128K，2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo / Evolving ≤ 256K，实际发送取所选档位与上限的较小值；角色扮演仍固定 32K。
- Kimi 系列（kimi-k3 / kimi-k3.1-pro 等）强制 temperature=1.0；非 Kimi 模型完全沿用原有温度逻辑。
- 未登录访问任何页面或深链统一返回 404 错误页，仅放行登录页与其最小资源；登录后才可访问全部页面。
- 账号菜单拆分为「退出登录」与「注销账号」：退出登录只清除当前会话 Cookie，账号、聊天、知识库与文件全部保留；注销账号才会删除数据。
- 移动端性能模式：关闭全站持续旋转/粒子/网格动画，仅保留静态氛围；流式正文不再触发逐字符翻译扫描，点击与滑动保持流畅。
- 新增实时上下文控制中心：顶栏紧凑指示器、动态占用环、消息数、字符数、剩余空间、当前模型和上游 usage 展示。
- 全站视觉系统重构：统一色彩、排版、间距、圆角、阴影、卡片、按钮、表单、弹窗与交互动效。
- 针对桌面、平板、手机和窄屏分别优化布局，支持安全区、动态视口和减少动画系统设置。
- 中文、英语、日语、韩语、俄语、法语六语资源全部规范化：键集合一致、无重复注册；本次新增的搜索、同传、37 语言与提示文案已同步六语。
- 新增可复现的六语、输出档位和 HTTP 冒烟测试工具。

> 全站统一使用自定义十进制 K：**1K = 1000 tokens**。上下文窗口为 **1024K = 1,024,000 tokens**；输出档位为 **64K / 128K / 256K / 384K**。输出档位表示应用发送给上游的 `max_tokens` 请求上限，不代表上游一定返回该长度。用户自定义的角色扮演 32K、2.0-lite / 2.0-mini 上限 128K、2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo・Evolving 上限 256K 规则优先（取档位与上限的较小值）；其余情况服务商自身的模型限制、额度和截断规则仍然有效。上下文占用估算不用于计费；真实用量只采用上游响应中的 usage 数据。

## 功能概览

| 类别 | 能力 |
| --- | --- |
| 对话 | 流式输出、深度思考、会话管理、历史消息、跨会话引用、消息搜索 |
| 模型 | DeepSeek 官方接口、豆包 / 火山方舟、预设与自定义对话模型 |
| 输出控制 | 四档全局最大输出、1024K 应用上下文窗口、实时上下文统计 |
| 搜索 | 豆包搜索 Global 版（独立 API Key，文搜文/文搜图/图搜图，500 次/月免费） |
| 多模态 | 图片、音频、视频理解与生成；具体能力取决于所配置的上游模型 |
| 语音 | 语音识别、语音合成、实时语音相关模块 |
| 翻译 | 消息翻译、机器翻译、术语表与六语界面 |
| 工具 | 工具调用、ADB 自动化、虚拟显示及相应安全闸门 |
| 文件 | 文件上传、下载、分片处理、元数据管理 |
| 数据 | 本地会话、按账号目录明文存储、备份与恢复 |
| 扩展 | 单词本、论坛、角色扮演、公告等现有模块 |

## 技术限制与已知问题

以下限制来自上游服务、设备音频管线与 Android 后台策略，不是配置项能完全消除的；遇到问题时可先按对应说明降级使用。

- **同声传译**：协议层已与官方 proto 逐字段对齐并全链路自动化回归，实时逐句传译、多语言、断线重连、尾音保留均已覆盖。极端情况（Android 厂商激进省电直接杀死浏览器音频线程、上游服务本身长时间故障）下仍可能断流，但音频回调停滞看门狗会在 3 秒内自动重建采集链，回前台自动恢复，无需手动重启。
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
| DeepSeek `ds` | DeepSeek 官方搜索 | 原有 DeepSeek Key，行为不变 |

- **以文搜文**：`SearchType=web`，返回网页标题、URL、Host、文本摘要与文中图片。
- **以文搜图**：`SearchType=image`，返回图片结果与图片 URL。
- **以图搜图**：`SearchType=visual`，支持 `ImageQuery.Url` 与 `ImageQuery.ImageBase64`；聊天中带图片且开启联网搜索时自动走视觉搜索。
- **计费**：火山账号每月 500 次免费（Global/Custom 共用），超出 Global 版 web 搜索 **0.020 元/次**，按量日结。
- **失败策略**：Key 缺失、鉴权失败、额度/参数错误均以明确错误返回；豆包维度不会回退到 DeepSeek 搜索，也不会偷偷附加方舟 `web_search_options` 造成双重计费。
- **官方文档**：[融合信息搜索 Global 版](https://docs.volcengine.com/docs/networked-search/doubao-search-global-edition?lang=zh)、[产品介绍](https://docs.volcengine.com/docs/networked-search/online-search-product-introduction?lang=zh)。

## 同声传译 AST 2.0

- **后端**：`lib/src/doubao_ast.dart` 直连官方 WebSocket，最小 Protobuf wire-format 编解码（不引入第三方 Pub 依赖），字段号**全部来自官方 proto 自动生成的常量**（见下条），不再手抄。
- **协议真源**：`third_party/volc_ast/protos/` 是随仓库版本控制的官方 `.proto`；`tool/gen_ast_proto.dart` 直接解析它生成 `lib/src/gen/ast_proto.dart`（`AstF` 字段号 / `AstEvent` 事件码 / `AstW` wire type）。改 proto 后跑 `dart tool/gen_ast_proto.dart`，CI 用 `--check` 校验同步；生成物已入仓，运行期不需要 protoc、Python 或联网。
- **回调与取消**：`151 SessionCanceled` 与 `153 SessionFailed` 同级处理（官方 Demo 语义），被上游取消会显式失败并触发前端重连，不再出现「界面显示同传中、实际已断流」。
- **回声与防漏读**：建会话即开 `TranslateRequest.denoise`。默认“连续播报”和“智能抢话”都使用自适应底噪阈值 + 持续人声确认：短回声发送等长静音，持续人声会停止译文并补发包含弱句首的候选语音，不再无条件吞掉播报期整句话；“耳机模式”关闭软件门控。选择持久化到 `dsc_ast_echo`。
- **音色与语种**：只有目标语种为 `zh`/`en`/`zhen` 才允许公版音色播报；`ja`/`ko`/`fr`/`de`/`es`/`pt`/`id` 等目标语种自动不传 `speaker_id` 并置 `is_custom_speaker=true`，走官方「复刻说话人本音」路径。
- **鉴权**：默认 `X-Api-Key` + `X-Api-Resource-Id: volc.service_type.10053` + `X-Api-Connect-Id`；Key 优先使用“同声传译 API Key”，留空时回退豆包音声/全双工 Key。Key 填 `APPID|AccessToken`（竖线分隔）时自动改用官方 Demo 鉴权头 `X-Api-App-Key` + `X-Api-Access-Key`，两种控制台凭据形态均兼容。
- **协议**：建连后 `StartSession(100)` → 等 `SessionStarted(150)` → `TaskRequest(200)` 送 16k PCM16 → `FinishSession(102)`；解析源字幕 `650/651/652`、译文字幕 `653/654/655`、TTS `352`、用量 `154`、结束 `152`、失败 `153`、静音 `250`（静默吞掉）。
- **音频**：上行 16kHz/16bit/单声道，首包也统一按 80ms/2560B 合包；握手缓存和实时发送队列均只保留最新 2 秒，建连补发与实时音频经统一 FIFO 按 15ms/包节流，FinishSession 严格排在全部尾音之后。前端优先用 `AudioWorklet` 输出 10ms 帧，旧 WebView 回退 512 帧 `ScriptProcessor`。S2S 下行 24kHz PCM（官方默认 32float）；播放积压只按 1.08～1.16 倍速平滑追回，**不再取消任何已接收的排队音频**，避免整句漏读。
- **语种**：S2T 20 外语 + 2 方言（粤语、上海话）；S2S 8 种（中/英/日/法/德/西/葡/印尼）；另支持官方特殊值 `zhen` 中英反转互译（源和目标同时选「中英互译」，逐句自动判定中↔英方向）。S2S 官方要求源或目标至少一个是中文/英语，前端与后端都会校验。
- **入口**：豆包工具栏 →「豆包同声传译」。六语界面、字幕双栏、开始/结束、后台恢复。
- **可复现验证**：`node tool/ast_frontend_test.js` 覆盖 19 项前端回归；`dart run tool/search_intent_test.dart` 覆盖 32 项搜索意图；`dart run tool/super_search_rules_test.dart` 覆盖 783 项关键词与插件规则断言；`dart analyze` 全仓零问题；同传 35 个 `T()` 文案的六语覆盖零缺失。真实 Chromium + 模拟麦克风验证默认模式回声/持续人声、大积压不删音频、六语语种切换和结束顺序；真实 Kewe WebSocket + 官方 Protobuf 模拟上游验证 ready/字幕/TTS/finished、80ms 包、最新 2 秒缓存和 12 秒握手超时。模拟验证不替代真实火山账号与手机外放验收。
- **官方文档**：[同声传译 2.0 API 接入文档](https://docs.volcengine.com/docs/doubao-voice/simultaneous-interpretation2-0-api-access-documentation?lang=zh)。

## 通话语言与后台运行

- 语音通话（Seeduplex）与音视频通话（Seed-Realtime）共用 37 种语言目录；视频通话开始页可直接选语言，语音通话在设置中选择；`auto` 为跟随用户。
- 通话中切到其他 App / 桌面不会主动停止麦克风、WebSocket 或 AudioContext；`visibilitychange` 与 `pageshow` 只做恢复，不销毁会话。Termux 侧持有 `termux-wake-lock` 并发 ongoing 通知；前端用隐藏 `<audio>` 播放近乎无声的 MediaStream，降低 Chrome 后台冻结概率。
- 静音振荡器让 AudioContext 在没有下行音频时也保持 running；Dart 代理与上游 WebSocket 设置 20 秒 ping，降低后台空闲断连概率。
- 屏幕共享由服务端 ADB 采集并注入上游，浏览器切走、不开悬浮窗也会继续采集；受 Android 浏览器后台冻结/厂商杀后台影响，极端情况下 Chrome 进程仍可能被系统终止，这是系统限制，不是应用主动挂断。

## 技术栈

- Dart SDK：`>=3.0.0 <4.0.0`
- 后端：`dart:io` HTTP 服务，无第三方 Pub 依赖
- 前端：原生 HTML / CSS / JavaScript，无 npm 构建步骤
- 自动化与测试：Python 3、Node.js、Bash
- 主要运行环境：Android Termux；也可在具备 Dart SDK 的桌面环境运行

## 快速开始

### 1. 获取源码

```bash
git clone https://github.com/RKHJ-XNWU/Kewe
mv Kewe kewe
cd kewe
```

### 2. 安装依赖

```bash
dart pub get
```

项目没有第三方 Pub 包依赖，该步骤用于生成 Dart 工具所需的包配置。

### 3. 启动服务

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

### 4. AOT 编译（可选）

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
5. 模型特例优先：角色扮演固定 32K；2.0-lite / 2.0-mini 上限 128K；2.0-turbo / GLM-5.2 / 2.1 lite/Pro/turbo/Evolving 上限 256K。上限模型实际取「所选档位」与「模型上限」的较小值，允许更低。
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

语言资源位于 `i18n/locales/`。每种语言由主字典和扩展字典组成，均为 2042 个唯一键。日语不再绕过字典，而是和其他语言一样经过完整查找与校验路径。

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
```

新增界面文案时，应同步补齐六种语言。`tools/i18n_rewrite.py` 可对现有字典进行保序去重和缺项校验；`tools/validate_i18n.js` 会加载真实运行时，逐键验证精确翻译和插值。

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

## 配置与数据

常用环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DSH_BASE` | `/data/data/com.termux/files/home/kewe` | 静态文件与数据的基础目录 |
| `DSH_PORT` | `9999` | HTTP 监听端口 |

运行数据位于 `$DSH_BASE/data/`。API Key、会话、上传文件和用户配置不应提交到 Git。分享源码前请检查运行数据、日志和备份文件。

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

### 配置接口中的能力字段

- `GET /api/ds-chat/config`：返回 `maxOutput`、`maxOutputLabel`、`contextWindow`、`outputOptions`。
- `GET /api/doubao/config`：`catalog.forcedMaxOutputTokens` 和每个对话模型的 `maxOutput` 随全局档位实时变化。

## 质量验证

以下测试不调用付费模型，不生成 AI 内容。

### Dart 静态分析

```bash
dart analyze
```

### 六语运行时校验

```bash
node tools/validate_i18n.js
```

测试六种语言共 12,252 次精确查找，并检查键集合、占位符和插值。

### 输出档位单元测试

```bash
tmp="$(mktemp -d)"
DSH_BASE="$tmp" dart run tools/validate_output_limits.dart
rm -rf "$tmp"
```

覆盖四档 × 五类对话模型、持久化、默认值、非法输入与损坏文件回退。

### HTTP 冒烟测试

先启动服务，再执行：

```bash
python3 tools/smoke_test.py --base http://127.0.0.1:9999
```

测试首页资源、输出 API、DeepSeek 配置、全部豆包对话模型和上下文 API。测试结束后会恢复原始档位。

### 字典维护

```bash
python3 tools/i18n_rewrite.py
```

该命令会重写六语字典文件，适用于维护和提交前规范化；日常启动无需执行。

## 项目结构

```text
kewe/
  bin/main.dart                 # 服务入口与路由注册
  lib/src/                     # Dart 后端模块
    chat_handlers.dart          # 会话、输出档位、上下文等 HTTP handler
    chat_send.dart              # 聊天请求与统一 max_tokens 注入
    db_limits.dart              # 四档输出、持久化与模型能力限制
    doubao.dart                 # 豆包接口与模型能力目录
  index.html                    # 单页入口
  deepseek-chat.js              # 主聊天逻辑
  deepseek-chat.css             # 既有组件样式
  dsc-control-center.js         # 输出选择器与实时上下文面板
  kewe-ui.css                   # 全站视觉、响应式和动画层
  dsc-*.js / dsc-*.css           # 豆包、论坛、词汇等扩展模块
  i18n/                         # 六语运行时与字典
  tools/                        # 可复现验证与字典维护工具
  adb_up.sh / auto.py           # 自动化相关脚本
  pubspec.yaml                  # Dart 项目配置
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

## 已知问题（Known Issues）

编号规则：`KI-xxx` 只增不改；修复后在本条补「已修复 + 提交号」，不删除条目。等级：**P0** 静默错误 / 数据损坏，**P1** 崩溃或 500，**P2** 组合态报错（可用前端禁用绕过），**P3** 体验与显示，**P4** 低危功能缺陷（特定组合下失效），**P5** 交互反馈缺失（功能可用、仅缺提示）。

### KI-001 加载更多历史消息后，滚动位置异常，需要多次上滑才能到达顶部

- **状态**：已定位，未修复（2026-11-25 登记）
- **等级**：P3（体验与显示；但复现率 100%，非偶发）
- **触发条件**：会话消息总数超过渲染窗口（`MSG_RENDER_WINDOW = 10`），连续点击「加载更多」直到 `renderedStart` 归零并触发后端分页
- **现象**：点击加载更多后，画面不向前停留，反而跳向更晚的消息；用户需要连续上滑多次才能回到顶部看到刚加载的内容。打开会话时也会出现数次位置跳动。
- **复现路径（必现）**：
  1. 打开会话：后端返回 40 条（`MSG_PAGE_SIZE = 40`），前端只渲染最后 10 条，`renderedStart = 30`
  2. 连续点击 3 次加载更多：`renderedStart` 由 30 → 20 → 10 → 0
  3. 第 3 次点击触发后端分页，`older` 的 40 条 `concat` 后 `total = 80`
  4. `renderMessages()` 重算 `start = 80 - 10 = 70`，刚加载的 40 条不进入 DOM
- **定位**：
  - `deepseek-chat.js:2724-2725`：`renderMessages()` 无条件重算 `start = total - MSG_RENDER_WINDOW`，覆盖了加载更多时维护的 `renderedStart`
  - `deepseek-chat.js:2740-2741`：`scrollTop = pendingScrollTop + (新 scrollHeight - 旧 scrollHeight)`，在 `innerHTML = ''` 之后语义失效；新渲染节点少于旧节点时 delta 为负
  - `deepseek-chat.js:2754-2760`：渲染后于 120 / 320 / 650ms 四次强制 `scrollToBottom(true)`，用户此时手动上滑会被拽回底部
  - `deepseek-chat.js:2790-2791`：`prependMsgs` 用 scrollHeight 差值补位，公式 / 图片 / 字体在补位之后继续改变高度，补偿值失效
- **修复方向（未实施）**：
  1. 加载更多时保留窗口起点（`state.prepending` 为真时 `start = 0`），不要重算
  2. 用「可见锚点元素 id + 其 top」在重排前后还原 `scrollTop`，替代 scrollHeight 差值
  3. `createMsgEl` 写入 `dataset.mid = msg.id`，以消息 id 而非数组索引作为 DOM 身份
  4. 强制回底的定时器保存 id，在 `wheel` / `touchstart` / 点击 sentinel 时全部清空
- **风险**：改动涉及渲染窗口与滚动锚定，可能出现消息重复渲染或新的滚动抖动，需分别在「打开会话 / 加载更多 / 流式追加」三个场景验证

### KI-002 点击「深度思考」「联网搜索」按钮后，不再出现吐司提示

- **状态**：已修复（2026-11-26）
- **等级**：P5（交互反馈缺失：开关本身正常，仅缺操作确认）
- **触发条件**：对话页点击「深度思考」或「联网搜索」按钮（`dscDeepThinkBtn` / `dscWebSearchBtn`）
- **现象**：按钮高亮与状态切换均正常，`localStorage` 也写入成功，但屏幕上方不再出现吐司；此前版本会显示「🧠 深度思考已开启 / 🌐 联网搜索已开启」这类提示。用户无法确认是否点上，容易重复点击。
- **已核对（排除“漏写调用”）**：
  - `deepseek-chat.js:7642-7647` 联网搜索绑定内确实调用了 `toast(...)`
  - `deepseek-chat.js:7649-7659` 深度思考绑定内同样调用了 `toast(...)`
  - 容器存在：`index.html:246` `<div class="dsc-toast-wrap" id="dscToastWrap"></div>`
  - 样式存在：`deepseek-chat.css:575` `position:fixed; top:70px; z-index:100002`
  - `toast()` 实现：`deepseek-chat.js:657`，容器缺失时只 `console.log` 后 return；文案经 `dscT()` 翻译
- **实际根因（2026-11-26 复核）**：`toast()` 内调用的 `T()` 定义在主 IIFE 之外的另一个 IIFE；主 IIFE 内 9 处 `T(...)` 全部触发 `ReferenceError: T is not defined`。工具模式 / 联网 / 深度思考三处是 state 先改、toast 后调，所以按钮正常、吐司没有；其余调用在 `try` 内被吞掉。**与层叠 / 裁剪无关**，原 README 的层叠假设不成立。
- **修复（2026-11-26 已实施）**：9 处 `T(` → `dscT(`；`#dscToastWrap` 移到 `body` 顶层并升到 `z-index:2147482600`；`kewe-ui.css` 的 toast 选择器改为 `.dsc-toast-wrap .dsc-toast`，避免宿主移出 app 后丢样式。
- **二分定位（30 秒可判定，复现时先做这一步）**：
  1. 点击按钮后查 `#dscToastWrap` 是否新增 `.dsc-toast` 节点；
  2. **有节点但看不见** → 层叠/裁剪问题：祖先容器新增 `transform` / `filter` / `overflow:hidden` 会把 `position:fixed` 改为相对该祖先定位，直接推出可视区；
  3. **没有节点** → `toast()` 内部提前抛错，或 `dscT()` 命中空译文（会渲染出零高度空吐司，视觉上等于没有）。
  - 本次复核：点击后 `#dscToastWrap` **没有**新增节点，属第 3 类；控制台可见 `T is not defined`。
- **修复方向（原假设，已被上方实际根因取代）**：按上一步结论二选一——修层叠（把 `#dscToastWrap` 提到 `body` 直属或去掉祖先 `transform`），或给 `toast()` 加空文案兜底（`dscT` 返回空时回落到原文）。实际修复采用「移宿主 + 改 `T` 作用域」。
- **风险**：调整层叠可能影响其它浮层（`dsc-modal-overlay` / `dsc-sidebar`）的遮挡顺序，需同时验证设置弹窗与侧边栏。

### KI-003 开启智能联网搜索时，以图搜图失效

- **状态**：已登记，原因待抓包确认（2026-11-26 登记）
- **等级**：P4（低危功能缺陷：仅「图搜图 + 智能搜索」组合下失效，单独使用正常）
- **触发条件**：同时开启「智能联网 / 智能搜索」并触发起图搜图（上传或引用图片后要求检索相似图）
- **现象**：图搜图不生效，退化为普通图文回答或直接无检索结果；关闭智能搜索后，同一张图可正常检索。
- **疑似原因（推测，未证实）**：不是图搜图本身不可用，而是本轮通道被智能搜索占用。仓库内已有同类明确记录：
  - `lib/src/doubao.dart:416` 注释：`tools` 与 `web_search_options` 同时传入时，方舟只执行自定义工具、联网搜索不生效（反向同理，插件通道会挤掉工具）
  - `dsc-doubao.js:166-168` 注释：联网内容插件必须独占本轮请求，后端会在插件可用时自动暂停工具模式
- **确认方法**：对比「智能搜索开 / 关」两次请求体——开启时是否带了 `web_search_options`，且图搜工具是否被剔除或未下发。
- **修复方向（未实施）**：图搜图请求走独立通道；或本轮识别到图片检索意图时置 `web_search_options: disabled`，两者互斥而非叠加。
- **验收**：智能搜索开启状态下图搜图仍返回检索结果，且不重复消耗搜索额度。

### KI-004 删除确认弹窗被全屏页遮挡（点删除后像没反应）

- **状态**：已修复（2026-11-26）
- **等级**：P0（可导致误删：确认框不可见时全屏页仍可点击，连续点多个删除后一次 OK 会执行多条 `onOk`）
- **触发条件**：在单词本 / 帖子广场里删除条目或帖子
- **现象**：确认框其实已经生成，但被白底全屏面板整块盖住；用户必须先点返回，才能看到确认按钮，看起来像“点删除没反应”。
- **根因**：`#dscConfirmOverlay` 是 `#deepseekChatApp` 的子节点，app 在 `deepseek-chat.css:3` 形成 `z-index:100000` 的堆叠上下文；普通 `.dsc-modal-overlay` 只有 `100001`。`fedaccd`（2026-11-23）把单词本 / 论坛全屏页提到 `z-index:100080 !important`，`100001 < 100080`，确认框被整块盖住。**此前没有**：旧版全屏页也是 `100001`，确认框在 DOM 最后、同层后绘制胜出。
- **修复**：`deepseek-chat.js` 启动时把 `#dscConfirmOverlay` 移到 `body` 顶层，脱离 app 的 100000 堆叠上下文；`kewe-ui.css` 增加全局 `#dscConfirmOverlay { z-index:100200 !important; }`（高于全屏页 100080 / 普通弹窗 100001，低于全局吐司 2147482600 / 门禁 2147483000）；`dsc-vocab.js`、`dsc-forum.js` 的确认框加“已打开则取消第二次请求”的单飞守卫与 OK 文案复位，避免连点多个删除后一次确认执行多条；`dsc-forum.js` 修正 `'OK要' + ... + 'この投稿ですか？'` 的拼接错句。

## 安全说明
- 不要在源码、README、Issue 或提交历史中写入 API Key、GitHub Token、Cookie 或个人隐私数据。
- 中转站维度已停用，不应通过修改前端隐藏状态重新开放不可信转发通道。
- ADB 与工具模式具有高权限，应仅在明确授权和可信环境中使用。
- 上游模型可用性、额度和内容限制由对应服务商决定。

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
