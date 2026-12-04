# Kewe 实时通话链路杂音根治报告

日期：2026-12-04　分支：`fix/call-audio-noise`　基线：`main@094ff1d`

## ① 根因（唯一一条）

**通话播放把每一帧下行 PCM 当独立片段硬拼：块尾不做淡出直接切换到下一块，欠载时又把起播点整段往后跳，于是每个块边界都出现一次波形阶跃（实测接缝一阶差分 p95 = 0.182，同传基线 0.004），20ms 一次、每秒 50 次，听感就是持续的"滋滋/颗粒"，跳播的空档则表现为偶发爆音与卡顿。**

同传（AST 2.0）在同一设备、同一网络、同一扬声器上干净，唯一原因就是它每块末尾做 3ms 淡出、并且用连续 `nextTime` 排程、欠载只补 20ms 提前量而从不跳播。

## ② 证据链

### 代码行号（修复前）

| 证据 | 位置 | 内容 |
| --- | --- | --- |
| 块尾无淡出 | `dsc-duplex.js:335-343`、`dsc-realtime-video.js:1353-1362` | 只有块首 5ms 淡入，`lastTail` 记录原始末样本，块尾硬切 |
| 欠载跳播 | `dsc-duplex.js:329-331`、`dsc-realtime-video.js:1347-1349` | `t < now + 0.008` 时 `t = now + playHead`（50→150 / 60→180ms 自适应），时间轴整段前移，留下空档 |
| 同传对照 | `dsc-interpret.js:1052-1053`、`1058-1067` | `next_time < now + 0.02` 只抬 20ms；每块 `fadeOut 3ms` + 跳变时 `fadeIn 6ms` |
| 采样率/位深写死 | `dsc-duplex.js:26,315-324`、`dsc-realtime-video.js:21,1336-1340` | 一律 `OUT_RATE=24000` + int16 解码，忽略消息里的 `rate/bits`；同传 `dsc-interpret.js:1810` 读 `m.rate/m.bits` |
| 双份实现 | 两条通话各一份 `playPcm` | 修复后收敛到 `audio-pcm.js` 单份 |

### 客观指标（离线回放，同源信号、同到达时刻序列）

接缝阶跃是判别根因的直接量：`seam_step_p95` 统计每个块边界 `|x[i]-x[i-1]|`。

| 指标（20ms 帧） | before（旧通话） | ast（同传基线） | after（修复后） |
| --- | --- | --- | --- |
| **seam_step_p95** | **0.182** | 0.004 | 0.004 |
| **seam_step > 0.2 次数** | **5** | 0 | 0 |
| transient_p999（二阶差分） | 0.0646 | 0.0534 | 0.0534 |
| hf_ratio 8k–20k | 1.65e-4 | 0.0 | 0.0 |
| 静音间隙 数量/总时长/单次最大 | 5 / 301.5ms / 100.0ms | 8 / 167.9ms / 61.4ms | 7 / 151.8ms / 61.4ms |
| peak dBFS | -1.40 | -1.40 | -1.40 |
| clipping % | 0.000 | 0.000 | 0.000 |
| DC offset | -0.00059 | -0.00023 | -0.00024 |
| tail_fades（块尾淡出次数） | **0** | 150 | 150 |
| 欠载事件 | 4（跳播） | 0 | 18（补静音） |

50ms / 100ms 帧长复测结论一致（before 的 `seam_step_p95` = 0.198 / 0.247，after = 0.000，`seam_step>0.2` 3 次 vs 0 次）。after 与 ast 在所有音频指标上同值，说明修复后的通话落回了同传基线，且没有把基线改坏。

### 日志

管线首次入声时打印一次来源率→目标率，现场可直接核对：

```
[KEWE/AUDIO] 下行采样率 24000 → 48000（AudioBuffer 声明 · 浏览器多相） / 16bit
```

### 已证伪的假设

| 假设 | 实验 | 结果 |
| --- | --- | --- |
| H1 采样率/位深统一错配 | 三条链路原本都用 `createBuffer(1,n,24000)`；若错配同传也会脏 | 同传干净 → **统一错配不成立**；真实缺陷只是通话不读消息里的 `rate/bits`，已补齐 |
| H2 全双工自激 | 外放 vs 耳机（无真机，离线无法覆盖声学回路） | 采集侧已有 `echoCancellation:true` + 播放期上行门控；离线不评价，列残留风险 |
| H3 调度欠载 | 同一到达时刻序列下比较三种排程 | before 4 次跳播、单次空档 100ms；after 改为补静音，空档 61.4ms，与基线一致 |
| H4 帧间不连续 | 接缝一阶差分直测 | **成立且为唯一根因**：0.182 vs 0.004 |
| H5 实例泄漏 | 读代码：退出走 `cleanup`，新增 `dispose` 统一释放 | 已修：一次通话一个 ctx/一条管线/一个 WS，退出 stop→disconnect→close |
| H6 编码/丢包 | 下行是裸 PCM（`response.output_audio.delta` 里直接 Base64 PCM） | **排除**：无 Opus/DTX/FEC 参与 |
| H7 视频资源竞争 | 采集侧 `ScriptProcessor(2048)` 42.7ms 回主线程 vs 同传 AudioWorklet 10ms | 属结构差异，但被修复后的连续排程吸收；真机未验收 |

## ③ 改动摘要（逐文件）

- `audio-pcm.js`（新增）：唯一播放管线。显式位深解码（16=int16 / 32=float32）、按消息 `rate` 声明采样率、连续 `nextTime` 排程、欠载补静音（不跳播）、块首 6ms 淡入 + 块尾 3ms 淡出、单入口增益 + 固定限峰常量、`stop/dispose` 释放。
- `dsc-duplex.js`：`playPcm` / `ensurePlayGraph` / `stopPlayback` / `cleanup` 改走管线；压住的音频带上 `rate/bits`；删除写死 24k/int16 的解码与跳播分支。
- `dsc-realtime-video.js`：同上；输出拓扑保持 `MediaStreamDestination → <audio>`（跟随媒体音量）不变，只接管排程与解码。
- `dsc-interpret.js`：同传去重口径修复（见下），音频链路一行未改。
- `index.html`：新增 `audio-pcm.js`，通话两个脚本版本号 bump 到 `20261204-audiopipe1`。
- `tool/audio_pcm_test.js`（新增）：47 项，覆盖位深显式解码、排程无重叠、欠载补静音、块尾淡出只覆盖 3ms。
- `tool/audio_offline_bench.py`（新增）：三模式离线回放与指标计算。
- `tool/ast_frontend_test.js` +2 项、`tool/duplex_audio_test.js`、`tool/realtime_video_i18n_test.js`、`tool/i18n_ui_regression_test.js`：断言改为校验公共管线（限峰常量、无跳播、版本号）。

### 同传去重 bug（用户第二条诉求）

现象：源字幕"读一个字，这个字已在屏幕上就不再继续"（吞字）；同一句的多个重译版本被一份份追加（`Is there a display error?  error? Is there an error? .`）；而用户真的念两遍"你好"，源字幕只留一份、译文却留两份。

根因：判"是不是同一句"只看字面，不看音频时间戳，且源/译文两侧用了不同判据 —— 源侧按字面相同直接丢，译文侧按包含关系追加。

修复（最小改动，不动音频）：
- `appendText`：`isFinal` 且字面完全相同、且本遍结尾时间戳比上一遍前进 >150ms → 判定为用户真的重复，收行进历史并允许下一行重复（`srcRepeatArmed/tgtRepeatArmed`）。重译的结尾时间戳不变，仍只留一份。
- `mergeText`：已经完整上屏过的整句（归一化后长度 ≥3 且被当前行包含）不再追加第二遍。
- 只差空格/连字符的版本（`loop hole` → `loophole`）仍按修订稿合并，不拆行。

## ④ before / after 指标对照

见上表；完整 JSON 在 `docs/audio-bench/metrics-{20,50,100}ms.json`，录音在 `docs/audio-bench/render-{before,ast,after}-{20,50,100}ms.wav`，频谱与包络图 `docs/audio-bench/spectrum-{20,50,100}ms.png`。

## ⑤ 回滚

```bash
git revert <本提交 hash>
```

只回滚管线接入、保留同传去重修复时：

```bash
git checkout <hash>^ -- dsc-duplex.js dsc-realtime-video.js index.html
```

（`audio-pcm.js` 与测试可原样保留，不影响被回滚后的旧路径。）

## ⑥ 未验证项与残留风险

- **真机未验收**：当前环境无 Android 真机与扬声器。以上全部指标由 `tool/audio_offline_bench.py` 用真实分支逻辑离线渲染得出，只能证明"排程/接缝/空档"这一层；手机外放的实际声学回声无法离线复现。
- 视频通话多一跳 `MediaStreamDestination → <audio>`（跟随媒体音量），本次保留未动。它不在离线模型里，若真机仍有残留颗粒，应优先怀疑这一跳。
- 采集侧仍是 `ScriptProcessor(2048)`（42.7ms 回主线程），与同传的 AudioWorklet 不同。修复后的连续排程能吸收其抖动，但主线程严重争用时（视频编码 + ASR 同时跑）仍可能迟到。
- 同传去重修复依赖上游提供 `endTime`；缺时间戳的旧后端会退回原有字面判据（行为与修复前一致）。
- 任务书"同传一行不许改"与用户随后要求修同传去重冲突。本次口径：同传**只做该 bug 的最小修复**，音频播放链路（`playPcm`/排程/淡变/追播）一行未改，并继续作为回归基线逐帧比对（after 与 ast 指标同值）。回滚第 ⑤ 节第一条即可整体退回。

## 补充：同传“一句被拆成两行”回归修复（2026-12-04 追加）

现象（真机截图）：只说一句「谢谢。」，原文区出现两行「谢谢。」，译文区出现两行「Thank you.」；同屏 3 句被拆成 7 行。

根因：同传入口缺少“同一句只允许一条”的硬保障。上游对同一段音频会基于同一句反复发 final 修订版，且每次的 `endTime` 会随音频缓冲继续前进；旧逻辑用“结尾时间戳前进了 >150ms”判断用户又念了一遍，于是把重译版判成新句，先收行再起一行，屏幕上就成了两遍。

修复：`appendText` 入口增加归一化文本相等即“同句”的硬拦——只要这一版与当前行归一化后完全一致，就只更新收尾时间（含 `endTime`）并重绘，绝不追加、绝不换行，也不受 `pendingNew`/`sameSeg`/`mergeText` 任何分支影响。取舍是“宁可合并，绝不重复”：同字面句子即使间隔 2.5 秒也只保留一行。

验证：`tool/ast_frontend_test.js` 41 项通过，新增用例覆盖连发 3 次 final、短句（2 字，走不到长句修订阈值）、译文侧重复、以及截图同款序列（3 句 → 收行后 1 行、内容等于「豆包你好。谢谢。你好。大家好。」）。全量 15 个前端用例文件全绿。
