// ============================================================
// main.dart —— 入口（Go: main.go）
//   目录初始化 → 路由注册 → 启动 HTTP 服务
//
// 编译/运行：
//   1) 语法与静态检查：dart analyze
//   2) 直接运行（JIT）：dart run bin/main.dart
//   3) 编译原生可执行文件（AOT）：dart compile exe bin/main.dart -o app
//   4) 交叉/体积优化：dart compile exe bin/main.dart --target-os=android -o app
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:kewe/src/android_aaudio.dart';
import 'package:kewe/src/anthropic_gate.dart';
import 'package:kewe/src/announcements.dart';
import 'package:kewe/src/displaymodels.dart';
import 'package:kewe/src/backup.dart';
import 'package:kewe/src/backend_tts.dart';
import 'package:kewe/src/chat_handlers.dart';
import 'package:kewe/src/chat_send.dart';
import 'package:kewe/src/cosplay.dart';
import 'package:kewe/src/deepseek_api.dart';
import 'package:kewe/src/devtools.dart';
import 'package:kewe/src/doubao.dart';
import 'package:kewe/src/doubao_search.dart';
import 'package:kewe/src/doubao_ast.dart';
import 'package:kewe/src/doubao_tools.dart';
import 'package:kewe/src/doubao_realtime.dart';
import 'package:kewe/src/realtime_screen.dart';
import 'package:kewe/src/files.dart';
import 'package:kewe/src/forum.dart';
import 'package:kewe/src/globals.dart';
import 'package:kewe/src/vocab.dart';
import 'package:kewe/src/httpsrv.dart';
import 'package:kewe/src/knowledge.dart';
import 'package:kewe/src/media_proxy.dart';
import 'package:kewe/src/kewe_auth.dart';
import 'package:kewe/src/model_router.dart';
import 'package:kewe/src/relay.dart';
import 'package:kewe/src/search.dart';
import 'package:kewe/src/session_ref.dart';
import 'package:kewe/src/sessions.dart';
import 'package:kewe/src/tools.dart';
import 'package:kewe/src/xtweet.dart';
import 'package:kewe/src/doubao_translate.dart';

// ------------------------------------------------------------
// .env 加载（Go: dotenv.go）
// Dart 无法写进程环境变量 → 解析进 dotEnv，由 getEnv() 统一读取
// ------------------------------------------------------------
void loadDotEnv() {
  final paths = <String>[
    '$BASE_DIR/.env',
    '${Directory.current.path}/.env',
  ];
  for (final p in paths) {
    if (parseDotEnvFile(p)) return;
  }
}

bool parseDotEnvFile(String path) {
  final f = File(path);
  if (!f.existsSync()) return false;
  String data;
  try {
    data = f.readAsStringSync();
  } catch (_) {
    return false;
  }
  for (var raw in data.split('\n')) {
    var line = raw.trim();
    if (line.isEmpty || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.substring(7);
    final eq = line.indexOf('=');
    if (eq <= 0) continue;
    final key = line.substring(0, eq).trim();
    var val = line.substring(eq + 1).trim();
    if (val.length >= 2 &&
        ((val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'")))) {
      val = val.substring(1, val.length - 1);
    }
    if (key.isEmpty) continue;
    if ((Platform.environment[key] ?? '').isNotEmpty) continue;
    dotEnv[key] = val;
  }
  return true;
}

// ------------------------------------------------------------
// 目录初始化
// ------------------------------------------------------------
void initDirs() {
  ensureDir(DATA_DIR);
  ensureDir(BACKUP_TMP_DIR);
}

// ------------------------------------------------------------
// 路由
// ------------------------------------------------------------
final Map<String, Handler> _routes = {};

void _register(String path, Handler h) {
  _routes[path] = loggerMiddleware(corsMiddleware(h));
}

void registerRoutes() {
  // ---------- DeepSeek 聊天 ----------
  _register('/api/ds-chat/config', handleDsChatConfig);
  _register('/api/ds-chat/output-limit', handleDsChatOutputLimit);
  _register('/api/ds-chat/context', handleDsChatContext);
  _register('/api/ds-chat/sessions', handleDsChatSessions);
  _register(
      '/api/ds-chat/sessions/batch-delete', handleDsChatSessionsBatchDelete);
  _register('/api/ds-chat/messages', handleDsChatMessages);
  _register('/api/ds-chat/reasoning', handleDsChatReasoning);
  _register('/api/ds-chat/session-mention', handleDsChatSessionMention);
  _register('/api/ds-chat/search', handleDsChatSearch);
  _register('/api/ds-chat/send', handleDsChatSend);
  _register('/api/ds-chat/model-router', handleDsChatModelRouter);
  _register('/api/ds-chat/abort-save', handleDsChatAbortSave);
  _register('/api/ds-chat/continue', handleDsChatContinue);
  _register('/api/ds-chat/job', handleDsChatJob);
  _register('/api/ds-chat/test', handleDsChatTest);
  _register('/api/ds-chat/tts', handleDsChatTTS);
  _register('/api/ds-chat/stt', handleDsChatSTT);
  _register('/api/ds-chat/translate', handleDsChatTranslate);
  _register('/api/ds-chat/generate-image', handleDsGenerateImage);

  // ---------- 豆包（火山方舟） ----------
  _register('/api/doubao/config', handleDbConfig);
  _register('/api/doubao/models', handleDbModels);
  _register('/api/doubao/search', handleDbSearch);
  _register('/api/doubao/search/image', handleDbSearchImage);
  _register('/api/doubao/search/image/clear',
      handleDbSearchImageCacheClear);
  // ★ 统一媒体代理 / 下载：卡片里的视频、音频、文档直接播放与下载，
  //   支持 Range（视频可拖动）、强制文件名、SSRF 防护。
  _register('/api/dl', handleDl);
  _register('/api/doubao/image', handleDbImage);
  _register('/api/doubao/image-edit', handleDbImageEdit);
  _register('/api/doubao/video', handleDbVideoCreate);
  _register('/api/doubao/video/status', handleDbVideoStatus);
  _register('/api/doubao/video/tasks', handleDbVideoTasks);
  _register('/api/doubao/tts', handleDbTts);
  _register('/api/doubao/tts/raw', handleDbTtsRaw);
  _register('/api/doubao/tts/speak', handleDbTtsSpeak);
  _register('/api/doubao/tts/status', handleDbTtsStatus);
  _register('/api/doubao/tts/stop', handleDbTtsStop);
  _register('/api/doubao/seed-audio', handleDbSeedAudio);
  _register("/api/doubao/audio-generate", handleDbAudioGenerate);
  _register('/api/doubao/podcast', handleDbPodcast);
  _register('/api/doubao/podcast/sse', handleDbPodcastSse);
  _register('/api/doubao/asr', handleDbAsr);
  _register('/api/doubao/voice/turn', handleDbVoiceTurn);
  _register('/api/doubao/chat', handleDbChat);
  _register('/api/doubao/analyze-audio', handleDbAudioAnalyze);
  // 端到端实时语音（Seeduplex）：WebSocket 全双工
  _register('/api/doubao/realtime', handleDbRealtime);
  _register('/api/doubao/realtime/status', handleDbRealtimeStatus);
  _register('/api/doubao/realtime-video', handleDbRealtimeVideo);
  _register('/api/doubao/realtime-video/status', handleDbRealtimeVideoStatus);
  _register('/api/doubao/realtime-video/screen', handleRealtimeScreen);
  _register('/api/doubao/interpret', handleDbAst);
  _register('/api/doubao/realtime-video/save', handleDbVideoRecordSave);
  _register('/api/doubao/realtime-video/list', handleDbVideoRecordList);
  _register('/api/doubao/realtime-video/delete', handleDbVideoRecordDelete);
  _register('/api/doubao/realtime-video/clear', handleDbVideoRecordClear);
  _register('/api/doubao/voice/save', handleDbVoiceSave);
  _register('/api/doubao/voice/list', handleDbVoiceList);
  _register('/api/doubao/voice/delete', handleDbVoiceDelete);
  _register('/api/doubao/voice/clear', handleDbVoiceClear);
  // RTC AI 音视频互动（服务端任务编排）
  _register('/api/doubao/rtc/start', handleDbRtcStart);
  _register('/api/doubao/rtc/stop', handleDbRtcStop);

  // ---------- DeepSeek 文件管理 ----------
  _register('/api/ds-files/upload/start', handleDsFileUploadStart);
  _register('/api/ds-files/upload/chunk', handleDsFileUploadChunk);
  _register('/api/ds-files/upload/complete', handleDsFileUploadComplete);
  _register('/api/ds-files/download', handleDsFileDownload);
  _register('/api/ds-files/list', handleDsFileList);
  _register('/api/ds-files/delete', handleDsFileDelete);
  _register('/api/ds-files/clear-all', handleDsFileClearAll);

  // ---------- 开发者工具 ----------
  _register('/api/ds-devtools/prompts', handleDsDevToolsPrompts);
  _register('/api/ds-devtools/active-prompts', handleDsDevToolsActivePrompts);
  _register(
      '/api/ds-devtools/prompts/batch-delete', handleDsDevToolsBatchDelete);

  // ---------- 角色扮演 ----------
  _register('/api/ds-cosplay', handleDsCosplay);

  // ---------- X (Twitter) ----------
  _register('/api/x/tweet', handleXTweet);
  _register('/api/x/timeline', handleXTimeline);

  // ---------- 公告 ----------
  _register('/api/announcements', handleAnnouncements);
  _register('/api/announcements/active', handleAnnouncementsActive);

  // ---------- 中转站（OpenAI 兼容渠道，如 sta1n.ai）----------
  _register('/api/relay/config', handleRelayConfig);
  _register('/api/relay/models', handleRelayModels);

  // ---------- 自定义模型（displaymodels：一模型一 .sts 文件）----------
  _register('/api/displaymodels', handleDisplayModels);

  // ---------- 论坛帖子 ----------
  _register('/api/forum/posts', handleForumPosts);
  _register('/api/forum/posts/detail', handleForumPostDetail);
  _register('/api/forum/posts/action', handleForumAction);
  _register('/api/forum/posts/delete', handleForumDelete);
  _register('/api/forum/posts/clear', handleForumClear);
  // ---------- 日语单词本 ----------
  _register('/api/vocab', handleVocab);
  _register('/api/vocab/review', handleVocabReview);
  _register('/api/vocab/clear', handleVocabClear);
  _register('/api/vocab/image', handleVocabImage);
  _register('/api/vocab/upload', handleVocabUpload);

  // ---------- 备份 / 恢复 ----------
  _register('/api/backup', handleBackup);
  _register('/api/restore', handleRestore);

  // ---------- 豆包机器翻译 & 术语表 ----------
  _register('/api/doubao/translate', handleDbTranslate);
  _register('/api/doubao/glossary/list', handleGlossaryList);
  _register('/api/doubao/glossary/get', handleGlossaryGet);
  _register('/api/doubao/glossary/save', handleGlossarySave);
  _register('/api/doubao/glossary/delete', handleGlossaryDelete);

  // ---------- 知识库 / 数据库（账号级） ----------
  registerPrefixHandler('/api/knowledge/', handleKnowledgeApi);
}

void registerPrefixHandler(String prefix, Handler h) {
  _prefixRoutes[prefix] = loggerMiddleware(corsMiddleware(h));
}

final Map<String, Handler> _prefixRoutes = {};

/// 未登录也允许访问的「登录页」入口。
bool _isLoginShellPath(String path) =>
    path == '/' || path == '/index.html' || path == '/login';

/// 登录页渲染所需的最小资源；其余资源/页面未登录一律 404。
bool _isLoginPageAsset(String path) {
  const allowed = <String>{
    '/kewe-auth.css',
    '/kewe-auth.js',
    '/kewe-toplang.css',
    '/kewe-toplang.js',
    '/kewe.png',
    '/favicon.ico',
  };
  if (allowed.contains(path)) return true;
  // i18n 词典必须放行：登录页用的就是 index.html 这层壳，HTML 里的文案
  // 是日语原文（源语言）。不放行 /i18n/** 时 i18n.js 会被 404 拦掉，
  // 未登录用户看到的就是一整页没翻译的日文。i18n 目录只有词条与提示词
  // 模板，不含账号、密钥或数据文件。
  if (path == '/i18n' || path.startsWith('/i18n/')) return true;
  return false;
}

bool _isPrivateStaticPath(String path) {
  return path == '/data' ||
      path.startsWith('/data/') ||
      path == '/.env' ||
      path.startsWith('/.env') ||
      path == '/.git' ||
      path.startsWith('/.git/') ||
      path == '/.backup_tmp' ||
      path.startsWith('/.backup_tmp/') ||
      path == '/knowledge' ||
      path.startsWith('/knowledge/') ||
      path == '/skill.md';
}

/// 登录页恢复：未登录时只允许本机回环地址发起，防止局域网其他设备
/// 通过公开接口覆盖整个 data 目录。登录后的恢复仍走正常鉴权。
bool _isLoginRestoreRequest(HttpRequest req) {
  if (req.method != 'POST' || req.uri.path != '/api/restore') return false;
  if (req.uri.queryParameters['login'] != '1') return false;
  final addr = req.connectionInfo?.remoteAddress;
  return addr != null && addr.isLoopback;
}

Future<void> _dispatchAuthed(HttpRequest req) async {
  final path = req.uri.path;
  final exact = _routes[path];
  if (exact != null) {
    await exact(req);
    return;
  }
  for (final entry in _prefixRoutes.entries) {
    if (path.startsWith(entry.key)) {
      await entry.value(req);
      return;
    }
  }
  await serveStatic(req, path);
}

Future<void> dispatch(HttpRequest req) async {
  final path = req.uri.path;
  rememberResponseLang(req);

  // ★ Anthropic / Claude 门禁（MITNC-1.0 第 2 条）：排在一切鉴权与路由之前。
  //   UA 命中 Anthropic 系标记（或带 x-anthropic / x-claude 头）→ 403，
  //   页面、接口、数据一概不给。
  if (isAnthropicRequest(req)) {
    await loggerMiddleware(corsMiddleware(replyAnthropicBlocked))(req);
    return;
  }
  // robots.txt：对 Anthropic 系爬虫全量 Disallow；不登录也可见（爬虫才读得到）。
  if (path == '/robots.txt') {
    await loggerMiddleware(corsMiddleware(handleRobotsTxt))(req);
    return;
  }

  // 登录 / 注册 / 状态本身就是公开入口，但仍走统一的日志 + CORS 中间件。
  if (path == '/api/auth' || path.startsWith('/api/auth/')) {
    await loggerMiddleware(corsMiddleware(handleKeweAuthApi))(req);
    return;
  }

  // 登录页的“从备份恢复”必须在未登录时可用；只放开本机回环请求，
  // 且后续 handleRestore 还会校验备份必须是包含 auth 的整库备份。
  if (_isLoginRestoreRequest(req)) {
    await loggerMiddleware(corsMiddleware(handleRestore))(req);
    return;
  }

  if (path.startsWith('/api/')) {
    // 预检请求不携带 Cookie，交给 CORS 中间件直接应答。
    if (req.method == 'OPTIONS') {
      await loggerMiddleware(corsMiddleware((r) async {}))(req);
      return;
    }
    final user = keweUserFromRequest(req);
    if (user == null) {
      await loggerMiddleware(corsMiddleware(keweReplyUnauthorized))(req);
      return;
    }
    // 关键：把整个请求链路放进用户 Zone。所有旧模块继续读 DATA_DIR，
    // 但实际落到 data/users/<userId>/，账号之间互不可见。
    await runWithUserScope(
      user.id,
      user.dataDir,
      () => _dispatchAuthed(req),
    );
    return;
  }

  // ★ 页面与静态资源必须先通过登录鉴权：
  //   未登录只放行登录页（/、/index.html、/login）与登录页最小资源；
  //   其余任何页面、SPA 深链、私人目录统一返回 404 错误页，不加载应用外壳。
  final pageUser = keweUserFromRequest(req);
  if (pageUser == null) {
    if (_isLoginShellPath(path)) {
      await loggerMiddleware(
          corsMiddleware((r) => serveStatic(r, '/index.html')))(req);
      return;
    }
    if (_isLoginPageAsset(path)) {
      await loggerMiddleware(corsMiddleware((r) => serveStatic(r, path)))(req);
      return;
    }
    await loggerMiddleware(corsMiddleware(keweReplyNotFoundPage))(req);
    return;
  }

  // 私人目录（账号库、data、备份临时目录）即使已登录也不通过静态文件暴露。
  if (_isPrivateStaticPath(path)) {
    await loggerMiddleware(corsMiddleware(keweReplyUnauthorized))(req);
    return;
  }

  // 已登录：正常提供页面与静态资源（不存在则回退 index.html）
  await serveStatic(req, path);
}

// ------------------------------------------------------------
// main
// ------------------------------------------------------------
void main(List<String> args) {
  // 兜底：任何未捕获的异步异常都只记录日志，绝不让进程退出。
  // 否则单次 SSE 写失败（Bad state: StreamSink is bound to a stream）
  // 就会以 255 退出码杀死整个服务。
  runZonedGuarded<void>(() {
    _serveMain(args).catchError((Object e, StackTrace st) {
      logp('❌ サービス本体で例外が発生しました: $e');
      if (Platform.environment['DSH_DEBUG'] == '1') stderr.writeln(st);
    });
  }, (Object e, StackTrace st) {
    logp('⚠️ 捕捉されない非同期例外（無視してサービスを継続します）: $e');
    if (Platform.environment['DSH_DEBUG'] == '1') stderr.writeln(st);
  });
}

Future<void> _serveMain(List<String> args) async {
  loadDotEnv();
  initDirs();
  // 启动时清掉上次进程遗留的朗读临时文件；.tts_tmp 不再永久残留。
  await BackendTts.cleanupStale(all: true);
  BackendTts.startJanitor();
  // 备份/恢复的临时 tar 与 staging 目录也不能跨进程残留。
  cleanupBackupTmpOnStartup();
  startBackupTmpJanitor();

  // 模块初始化（对齐 Go main() 的 init 顺序）
  initDsChatDir();
  initAnnouncementsDir();
  initDisplayModelsDir();
  initForumDir();
  initVocabDir();
  initDsCosplay();
  initDsFilesDir();
  initDsWorkspace();
  initDsDevToolsDir();
  await initKnowledgeDir();
  migrateDsChatToPerSession();

  // 工具模式：注入 schema 提供者与执行器
  dsToolSchemaProvider = buildDsTools;
  // 豆包专属工具模式：按模型档位裁剪工具集（doubao_tools.dart）
  dsDbToolSchemaProvider = buildDbTools;
  dsDbModelDetector = dbIsDoubaoModel;
  dsToolExecutor = (name, args) => executeDsTool(name, args);

  registerRoutes();

  // 上传会话清理定时器在 initDsFilesDir 内已启动

  HttpServer? server;
  Object? lastErr;
  final port = int.parse(PORT);
  // 端口偶发被上一实例占用时不立刻退出：短暂重试（旧进程释放即可接管），
  // 彻底失败才报错退出，避免「程序一启动就死」。
  for (var i = 0; i < 10; i++) {
    try {
      server =
          await HttpServer.bind(InternetAddress.anyIPv4, port, shared: false);
      break;
    } catch (e) {
      lastErr = e;
      if (i == 0) logp('⚠️ ポート $port が使用できません。再試行します: $e');
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }
  }
  if (server == null) {
    logp('❌ サーバーの起動に失敗しました（10 回再試行済み）: $lastErr');
    exit(1);
  }
  // ★ 必须关闭自动 gzip 压缩：Dart 的 autoCompress 会把 SSE 响应也纳入压缩，
  // 字节被 gzip 编码器内部缓冲，前端只收到开头一小段 reasoning，
  // 之后「一直思考、思考链不推进、始终不出回答」。
  // HTTP 层不压缩不影响前端功能，只牺牲一点传输体积。
  server.autoCompress = false;
  // ★ 视频分片上传可能在手机弱网下单块耗时数分钟；120 秒会直接掐断。
  //   按用户要求放宽到 14400 秒（4 小时），SSE 仍有 15 秒心跳，
  //   长连接不受影响，这里只放宽上传/大文件处理的容忍度。
  server.idleTimeout = const Duration(seconds: 14400);

  logp('✅ サーバーが起動しました。http://localhost:$PORT/ でアクセスできます');
  if (Platform.isAndroid) {
    logp('🔊 后台音频后端：${AaudioPlayer.supported ? 'AAudio（进程内）' : 'ffplay/sox（PulseAudio）'}');
  }

  await for (final req in server) {
    // 每个请求独立处理，单请求异常不影响服务
    () async {
      try {
        await dispatch(req);
      } catch (e, st) {
        logp('❌ リクエスト処理で例外が発生しました ${req.method} ${req.uri.path}: $e');
        try {
          await errJson(req.response, 500, 'サーバー内部エラー');
        } catch (_) {
          try {
            await req.response.close();
          } catch (_) {}
        }
        if (Platform.environment['DSH_DEBUG'] == '1') {
          stderr.writeln(st);
        }
      }
    }();
  }
}

/// 供模板/调试使用的常量导出
const String kAppVersion = '2.1.0-dart';
const Map<String, String> kJsonHeaders = {
  'Content-Type': 'application/json; charset=utf-8'
};

/// 便于 `dart run bin/main.dart --version`
String versionInfo() => jsonEncode({'version': kAppVersion});
