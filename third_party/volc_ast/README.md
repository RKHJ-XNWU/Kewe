# 火山引擎同声传译（AST 2.0）官方协议依赖

本目录是 Kewe「同声传译」功能的**协议源码依赖**，随仓库一起版本控制，
运行期不再从网络或临时目录拉取。

## 目录结构

```
third_party/volc_ast/
├── protos/                               # 官方 .proto 定义
│   ├── HOWTO.md                          # 官方编译说明
│   ├── build_go.sh                       # 官方 Go 代码生成脚本
│   ├── common/
│   │   ├── events.proto                  # 事件类型（100/150/152/153/154/250/350/650…）
│   │   └── rpcmeta.proto                 # 请求元信息（RequestMeta）
│   └── products/understanding/
│       ├── ast/ast_service.proto         # 同传主协议（TranslateRequest / TranslateResponse）
│       └── base/au_base.proto            # 音频基础结构
└── python/                               # 官方 Python Demo（可作为回归参照）
    ├── ast_demo.py                       # 端到端示例（WebSocket + protobuf 分帧）
    ├── readme.md                         # 官方说明
    ├── test_audio.wav                    # 官方测试音频（16kHz/16bit/单声道）
    └── python_protogen/                  # 由上面 proto 生成好的 pb2 代码
```

## 来源

- 官方文档：<https://www.volcengine.com/docs/6561/1756902>（同声传译 AST 2.0）
- `protos.tar.gz` 与 Python Demo 由该文档页的官方附件下载
- 落库日期：2026-12-02

## 用途

1. **字段号的唯一权威 + 代码生成源**：`lib/src/gen/ast_proto.dart` 由
   `tool/gen_ast_proto.dart` **直接解析本目录的 `.proto`** 自动生成，
   Dart 侧编解码只引用生成出来的常量（`AstF` / `AstEvent` / `AstW`），
   不再有任何手抄字段号。proto 改了不重新生成，
   `dart tool/gen_ast_proto.dart --check` 会直接失败。
2. **回归测试**：`python_protogen/` 可直接构造/解析官方报文，
   用于端到端假上游（校验 Kewe 发出的帧能被官方 pb2 正确解析）。
3. **可复现**：新环境 checkout 后无需联网下载依赖即可复现协议层测试。

## 关键协议要点（摘自官方 proto / demo）

| 项 | 值 |
| --- | --- |
| WebSocket | `wss://openspeech.bytedance.com/api/v4/ast/v2/translate` |
| 鉴权（官方 demo） | `X-Api-App-Key` + `X-Api-Access-Key` + `X-Api-Resource-Id: volc.service_type.10053` |
| 鉴权（简化） | `X-Api-Key` |
| 成功码 | `20000000` |
| 会话 | `100 StartSession` → `150 SessionStarted` → 音频 → `102 FinishSession` → `152 Finished` |
| 原文/译文 | `650-652` 原文，`653-655` 译文 |
| TTS | `350-352` |
| 计费 | `154 Usage` |
| 失败 | `153 Failed` |
| 静音 | `250 AudioMuted` |

## 版权与边界

- proto 定义与 pb2 生成代码版权归火山引擎所有，此处仅作为**协议对接依据**随仓库分发。
- 本目录**不包含任何密钥**：`ast_demo.py` 的 `app_key` / `access_key` 均为运行时配置项。
- 修改上游协议时请整体替换本目录，不要逐文件手改。
