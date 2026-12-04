# 音频链路差异矩阵（同传基线 vs 通话故障）

被测三层：AST 2.0 同声传译（对照组，干净）、Seeduplex 实时语音通话、Seed 实时音视频通话。
所有行号对应当前工作区文件，未凭记忆填写。

| 跳 | 同传（干净，基线） | 通话·语音（故障） | 通话·音视频（故障） | 是否一致 | 证据 |
|---|---|---|---|---|---|
| 采集 | AudioWorklet，10ms 单声道 Float32 帧 | ScriptProcessor(2048)，42.7ms 回主线程 | ScriptProcessor(2048)，42.7ms 回主线程 | **否** | AST：`dsc-ast-worklet.js:14`、`dsc-interpret.js:1537`；通话：`dsc-duplex.js:747`、`dsc-realtime-video.js:1150` |
| 采集回退 | 老 WebView 才退 ScriptProcessor(512) | 无回退，固定 2048 | 无回退，固定 2048 | 否 | `dsc-interpret.js:1572` vs `dsc-duplex.js:747` |
| 上行 | 16k / PCM16 / 320 样本 / 20ms 一帧 | 16k / PCM16 / 640 字节 / 20ms 一帧 | 同左 | 是 | `dsc-interpret.js:2003-2014`、`dsc-duplex.js:208-224`、`dsc-realtime-video.js:1315-1323` |
| 下行格式（声明） | 读消息字段 `rate` / `bits`，缺省 24k / 32f | **写死 24k / int16，忽略消息字段** | 同左 | **否** | AST：`dsc-interpret.js:1810`；通话：`dsc-duplex.js:26`、`dsc-realtime-video.js:21` |
| 下行格式（解码） | int16 与 float32 显式分支 | 仅 int16 一条路 | 仅 int16 一条路 | **否** | `dsc-interpret.js:991-1006` vs `dsc-duplex.js:315-324`、`dsc-realtime-video.js:1336-1340` |
| 缓冲 | 恒定最小提前 20ms，`nextTime` 连续 | 自适应 `playHead` 50→150ms | 自适应 `playHead` 60→180ms | **否** | `dsc-interpret.js:1052-1053`、`dsc-duplex.js:93,326-334`、`dsc-realtime-video.js:142,1341-1352` |
| 追播 | 1.05 / 1.10 / 1.14 档，`setTargetAtTime` 平滑 | **无**，积压靠延后 | **无** | **否** | `dsc-interpret.js:972-981,1069-1075` |
| 欠载策略 | 抬提前量后仍连续排程，空隙由块淡变包住 | 直接跳到 `now+playHead`，**不补静音、不计数** | 同左 | **否** | `dsc-duplex.js:329-331`、`dsc-realtime-video.js:1347-1349` |
| 回声控制 | 播放期压低译文音量 + 上行 `filterEcho` 门控 | 播放期（含 180ms 尾）禁止上行 | 同左 | 策略不同 | `dsc-interpret.js:1046-1048,2024`、`dsc-duplex.js:254` |
| 播放节点 | `createBufferSource` → `playGain` → 限峰 → 设备 | 同结构 | 同结构 | 是 | `dsc-interpret.js:1044-1048`、`dsc-duplex.js:352-356`、`dsc-realtime-video.js:1373-1377` |
| 接缝·块首 | 6ms 淡入（`jump` 判定阈值 0.012 / gap 0.03） | 5ms 淡入（阈值 0.015 / gap 0.045） | 同左 | 近似 | `dsc-interpret.js:1058-1063`、`dsc-duplex.js:336-342` |
| 接缝·块尾 | **3ms 淡出，逐块执行** | **无块尾淡出** | **无块尾淡出** | **否** | `dsc-interpret.js:1064-1067`；通话代码内不存在块尾衰减 |
| 块尾记录 | `lastTail` + `prevEnd`（供 gap 判定） | 只记 `lastTail`，无 `prevEnd` | 只记 `lastTail` | 否 | `dsc-interpret.js:1068-1069` vs `dsc-duplex.js:343` |
| AudioContext | 2 个（采集 + 播放） | 2 个（采集 + 播放） | 2 个 | 是（排除双实例假设） | `dsc-interpret.js:1527,1589`、`dsc-duplex.js:744,757`、`dsc-realtime-video.js:1147,1160` |
| 增益链 | 句级响度锁定 + 底增益 2.1 + 限峰 | 固定 1.12 + 限峰 | 固定 1.35 + 限峰 | 否（但已列为失效项） | `dsc-interpret.js:1025-1043`、`dsc-duplex.js:291-307`、`dsc-realtime-video.js:1100` |
| 生命周期 | `cleanup` 统一置空 ctx / proc / stream / ws | 置空 ctx / playCtx | 置空 ac / playCtx | 基本一致 | `dsc-interpret.js:2093`、`dsc-duplex.js:918-920`、`dsc-realtime-video.js:1517-1519` |

## 从矩阵直接读出的三条硬差异

1. **下行不看消息声明**：同传按 `rate`/`bits` 解码，通话写死 24k/int16。一旦上游按 16k 或 32f 下发，通话必然变调 + 高频毛刺，而同传不会。
2. **块尾没有淡变**：同传逐块 3ms 淡出，通话只有块首淡入。接缝是否咔哒取决于块尾样本跳变，通话这条保护缺席。
3. **欠载不补静音**：通话在帧迟到时把起播点直接跳到 `now+playHead`，中间是真空档，不插静音也不计数；空隙两侧都是硬边。

采集线程模型（Worklet vs ScriptProcessor）是第四条差异，但无法用离线 PCM 渲染量化，只能真机验收，报告中单列。

## 修复后（`fix/call-audio-noise`）逐跳归位情况

矩阵记录的是修复前的故障态（行号可追溯）。修复后重新对齐如下：

| 跳 | 修复后状态 | 落点 |
|---|---|---|
| 下行声明 | 读消息 `rate` / `bits`，首次入声打印 `来源率 → 目标率` | `audio-pcm.js` `push()` |
| 下行解码 | int16 / float32 显式分支，禁止隐式假设 | `audio-pcm.js` `decode()` |
| 缓冲 | 恒定最小提前 20ms，`nextTime` 连续，与同传同语义 | `audio-pcm.js` `BASE_LEAD` |
| 欠载策略 | 补静音占住时间轴，不跳播，事件计数 | `audio-pcm.js` `push()` 欠载分支 |
| 接缝·块首 | 6ms 淡入（阈值 0.012），与同传一致 | `audio-pcm.js` `FADE_IN_MS` |
| 接缝·块尾 | **3ms 淡出，逐块执行**（本次根因修复点） | `audio-pcm.js` `FADE_OUT_MS` |
| 块尾记录 | `lastTail` + `prevEnd` | `audio-pcm.js` 管线状态 |
| 增益链 | 单入口增益 + 固定限峰常量，两条通话共用 | `audio-pcm.js` `LIMITER` |
| 生命周期 | `stop → disconnect → close → 清队列` 收敛到 `dispose()` | `audio-pcm.js` `dispose()` |
| 追播 | 仍未接入：通话不做倍速追播，积压靠提前量吸收 | 残留差异，见报告 ⑥ |
| 采集线程 | 仍是 ScriptProcessor(2048) | 残留差异，见报告 ⑥ |
| 视频输出 | 仍是 MediaStreamDestination → `<audio>` | 残留差异，见报告 ⑥ |

同传（AST）这一列本次未改动：`dsc-interpret.js` 的播放链路保持原样，继续作为回归基线逐帧比对。
