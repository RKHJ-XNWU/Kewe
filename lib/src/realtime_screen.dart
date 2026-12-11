// ============================================================
// realtime_screen.dart —— 手机屏幕共享（ADB screencap → JPEG）
//
// 背景：
//   官方 Web 屏幕共享只支持 PC 浏览器；手机浏览器没有 getDisplayMedia。
//   Kewe 运行在 Termux，adb 通道已可用，因此用
//   `adb exec-out screencap -p` 抓当前手机屏幕，再由 ffmpeg 缩到 720p
//   JPEG。通话内的正式链路在 doubao_realtime.dart 里由服务端直接注入
//   Realtime `input_image_buffer.append`：即使用户切到别的 App、浏览器
//   被后台冻结，屏幕仍会持续上行。本文件同时提供独立 WebSocket 预览
//   路由，便于排障与不接通话时查看采集效果。
//
// 依赖：
//   · Termux 内可执行的 adb（android-tools）
//   · ffmpeg（pkg install ffmpeg），可用 KEWE_FFMPEG_BIN 覆盖路径
//
// 协议（预览路由 /api/doubao/realtime-video/screen）：
//   客户端 → 服务端：{"type":"stop"}
//   服务端 → 客户端：{"type":"ready","source":"adb","format":"jpeg","fps":2}
//                    {"type":"error","code":"...","message":"..."}
//                    二进制帧：JPEG 原始字节
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'globals.dart';
import 'httpsrv.dart';
import 'tools.dart';

/// 手机只有一块屏幕，同一时刻只允许一路采集，避免重复 screencap 把 CPU 打满。
bool _adbScreenBusy = false;

/// 最近一次采集/编码失败原因。
String _screenErr = '';

String screenEncodeError() => _screenErr;

/// 通话内服务端注入与独立预览路由共用同一把采集锁。
bool acquireAdbCaptureSlot() {
  if (_adbScreenBusy) return false;
  _adbScreenBusy = true;
  return true;
}

void releaseAdbCaptureSlot() {
  _adbScreenBusy = false;
}

String _ffmpegTried = '';
String? _ffmpegCached;
bool _ffmpegProbed = false;

/// 解析 ffmpeg 可执行文件。
///
/// 真机根因：Termux 里 `pkg install ffmpeg` 后，Dart 进程的环境变量 PATH
/// 可能不包含 `$PREFIX/bin`（尤其是从开机脚本/快捷方式启动时），导致
/// `Process.start('ffmpeg')` 报 ENOENT，而用户明明已经安装。
/// 因此这里按「显式覆盖 → Termux 绝对路径 → 系统路径 → PATH 目录 → 裸名」
/// 逐级探测，并把探测过的路径写进错误信息，避免再出现无法定位的“缺少 ffmpeg”。
String _resolveFfmpegBin() {
  if (_ffmpegCached != null && _ffmpegCached!.isNotEmpty) return _ffmpegCached!;
  if (_ffmpegProbed) return _ffmpegCached ?? 'ffmpeg';
  _ffmpegProbed = true;
  final tried = <String>[];
  final override = (getEnv('KEWE_FFMPEG_BIN') ?? '').trim();
  if (override.isNotEmpty) {
    tried.add(override);
    if (File(override).existsSync()) {
      _ffmpegCached = override;
      _ffmpegTried = tried.join(' | ');
      return override;
    }
  }
  final termuxPrefix = (getEnv('PREFIX') ?? '').trim();
  final absoluteCandidates = <String>[
    if (termuxPrefix.isNotEmpty) '$termuxPrefix/bin/ffmpeg',
    '/data/data/com.termux/files/usr/bin/ffmpeg',
    '/data/data/com.termux/files/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/bin/ffmpeg',
    '/system/bin/ffmpeg',
  ];
  for (final p in absoluteCandidates) {
    if (p.isEmpty || !File(p).existsSync()) continue;
    tried.add(p);
    _ffmpegCached = p;
    _ffmpegTried = tried.join(' | ');
    return p;
  }
  final path = (getEnv('PATH') ?? Platform.environment['PATH'] ?? '').trim();
  for (final dir in path.split(':')) {
    final d = dir.trim();
    if (d.isEmpty) continue;
    final p = '$d/ffmpeg';
    if (!File(p).existsSync()) continue;
    tried.add(p);
    _ffmpegCached = p;
    _ffmpegTried = tried.join(' | ');
    return p;
  }
  // 最后让系统 shell 再找一次：某些 Termux 启动方式下 Dart 读到的 PATH
  // 与登录 shell 不同，`command -v` 可以兜住这一层差异。
  try {
    final r = Process.runSync(
        '/bin/sh', const <String>['-c', 'command -v ffmpeg 2>/dev/null']);
    final found = '${r.stdout}'.trim();
    tried.add('shell: command -v ffmpeg -> ${found.isEmpty ? '(空)' : found}');
    if (found.isNotEmpty) {
      _ffmpegCached = found;
      _ffmpegTried = tried.join(' | ');
      return found;
    }
  } catch (_) {}
  tried.add('ffmpeg (PATH 裸名)');
  _ffmpegTried = tried.join(' | ');
  _ffmpegCached = 'ffmpeg';
  return 'ffmpeg';
}

String ffmpegResolvedPath() => _resolveFfmpegBin();
String ffmpegLookupTried() => _ffmpegTried;

/// 读取 PNG 的 IHDR 宽高（大端序）。
int _pngInt(Uint8List b, int at) =>
    (b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3];

/// 错误信息落库/回前端前压成一行，避免 ffmpeg 多行 stderr 撑爆 Toast。
String _shortErr(String s, [int max = 280]) {
  var t = s.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (t.length > max) t = '${t.substring(0, max)}…';
  return t;
}

/// PNG 必须完整到 IEND；缺尾的截图 ffmpeg 会报 0 bytes left。
bool _completePng(Uint8List b) {
  if (b.length < 20) return false;
  var n = b.length;
  while (n > 0 && (b[n - 1] == 0x0A || b[n - 1] == 0x0D || b[n - 1] == 0x20)) {
    n--;
  }
  if (n < 12) return false;
  return b[n - 12] == 0 &&
      b[n - 11] == 0 &&
      b[n - 10] == 0 &&
      b[n - 9] == 0 &&
      b[n - 8] == 0x49 &&
      b[n - 7] == 0x45 &&
      b[n - 6] == 0x4E &&
      b[n - 5] == 0x44 &&
      b[n - 4] == 0xAE &&
      b[n - 3] == 0x42 &&
      b[n - 2] == 0x60 &&
      b[n - 1] == 0x82;
}

/// 把 `screencap -p` 的 PNG 转成官方推荐的 720p JPEG。
///
/// · 竖屏按短边 720 缩放（720×N），横屏按高 720 缩放（N×720），
///   保持完整画面，不裁掉状态栏/内容；
/// · q:v 5 约等于 JPEG 质量 80，单帧通常 60–150 KB；
/// · 失败返回 null，原因通过 [screenEncodeError] 读取。
Future<Uint8List?> pngToJpeg720(Uint8List png) async {
  _screenErr = '';
  if (png.length < 24 ||
      png[0] != 0x89 ||
      png[1] != 0x50 ||
      png[2] != 0x4E ||
      png[3] != 0x47) {
    _screenErr = '截图不是有效 PNG';
    return null;
  }
  if (!_completePng(png)) {
    _screenErr = '截图不完整（PNG 缺少 IEND，adb 传输被截断）';
    return null;
  }
  final w = _pngInt(png, 16);
  final h = _pngInt(png, 20);
  if (w <= 0 || h <= 0) {
    _screenErr = '截图尺寸无效';
    return null;
  }
  final vf = h >= w ? 'scale=720:-2' : 'scale=-2:720';
  final r = await runProcessBytes(
    _resolveFfmpegBin(),
    <String>[
      '-hide_banner',
      '-loglevel',
      'error',
      // 强制 PNG 管道解码；部分 Termux ffmpeg 对无扩展名 stdin 会误探测。
      '-f',
      'png_pipe',
      // 截图偶发 CRC 小错误时尽量解出可用帧，而不是整帧丢弃。
      '-err_detect',
      'ignore_err',
      '-i',
      'pipe:0',
      '-vf',
      vf,
      '-frames:v',
      '1',
      '-q:v',
      '5',
      '-pix_fmt',
      'yuvj420p',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      'pipe:1',
    ],
    stdinBytes: png,
    timeout: const Duration(seconds: 20),
  );
  final out = r.out;
  if (r.code != 0 || out.length < 4) {
    final detail = r.err.trim();
    _screenErr = detail.isNotEmpty
        ? 'ffmpeg 编码失败：${_shortErr(detail)}'
        : 'ffmpeg 编码失败（退出码 ${r.code}）';
    if (r.timedOut) {
      _screenErr = 'ffmpeg 编码超时';
    } else if (r.code == -1) {
      _screenErr = '未找到 ffmpeg（已探测：$_ffmpegTried）。'
          '若已安装，请把 KEWE_FFMPEG_BIN 指向实际路径；'
          'Termux 默认在 /data/data/com.termux/files/usr/bin/ffmpeg'
          '${detail.isEmpty ? '' : '；系统错误：$detail'}';
    }
    return null;
  }
  // JPEG 魔数：FF D8 FF。
  if (out[0] != 0xFF || out[1] != 0xD8 || out[2] != 0xFF) {
    _screenErr = 'ffmpeg 输出不是有效 JPEG';
    return null;
  }
  return out;
}

/// 抓一帧并编码成 720p JPEG；失败返回 null。
Future<Uint8List?> captureScreenJpeg() async {
  final png = await adbScreencapPng();
  if (png == null) {
    final adbErr = adbLastError().trim();
    _screenErr = adbErr.isEmpty ? 'adb 抓屏失败（截图被截断或 adb 掉线）' : _shortErr(adbErr);
    return null;
  }
  return pngToJpeg720(png);
}

/// 独立预览路由：认证后的浏览器可通过 WebSocket 直接看 JPEG 画面。
///
/// 正式通话不依赖此路由；它只用于确认 ADB/ffmpeg 是否正常。
Future<void> handleRealtimeScreen(HttpRequest req) async {
  if (!WebSocketTransformer.isUpgradeRequest(req)) {
    await errJson(req.response, 400, '该接口需要 WebSocket 连接');
    return;
  }

  WebSocket ws;
  try {
    ws = await WebSocketTransformer.upgrade(req);
  } catch (e) {
    logp('🖥️ 手机屏幕采集升级 WebSocket 失败: $e');
    return;
  }

  void send(Map<String, dynamic> m) {
    try {
      ws.add(jsonEncode(m));
    } catch (_) {}
  }

  if (!acquireAdbCaptureSlot()) {
    send(<String, dynamic>{
      'type': 'error',
      'code': 'busy',
      'message': dbLocalizedError(
          '已有屏幕采集任务在运行', dsUiLangOf(req)),
    });
    await Future<void>.delayed(const Duration(milliseconds: 80));
    try {
      await ws.close(1013, 'busy');
    } catch (_) {}
    return;
  }

  var closed = false;
  var slotHeld = true;

  void releaseSlot() {
    if (!slotHeld) return;
    slotHeld = false;
    releaseAdbCaptureSlot();
  }

  Future<void> finish(String reason) async {
    if (closed) return;
    closed = true;
    releaseSlot();
    logp('🖥️ 手机屏幕采集结束（$reason）');
    try {
      await ws.close();
    } catch (_) {}
  }

  ws.listen(
    (Object? data) {
      if (data is String &&
          (data.contains('"stop"') || data.contains('"close"'))) {
        finish('客户端停止');
      }
    },
    onError: (Object e) => finish('连接错误: $e'),
    onDone: () => finish('连接已关闭'),
    cancelOnError: false,
  );

  // 首次使用可能还没 connect，先确保 adb 通道可用（最多约 8–16 秒）。
  final ok = await ensureAdbChannel();
  if (!ok) {
    final detail = adbLastError();
    send(<String, dynamic>{
      'type': 'error',
      'code': 'adb_unavailable',
      'message': detail.isEmpty
          ? dbLocalizedError(
              '未检测到 ADB 设备', dsUiLangOf(req))
          : detail,
    });
    await Future<void>.delayed(const Duration(milliseconds: 120));
    await finish('adb 不可用');
    return;
  }

  send(<String, dynamic>{
    'type': 'ready',
    'source': 'adb',
    'format': 'jpeg',
    'fps': 2,
  });
  logp('🖥️ 手机屏幕采集已开始（ADB screencap + ffmpeg JPEG，≤2 FPS）');

  var fails = 0;
  while (!closed && ws.readyState == WebSocket.open) {
    final started = DateTime.now();
    final jpg = await captureScreenJpeg();
    if (closed) break;
    if (jpg == null) {
      fails++;
      if (fails == 1) {
        send(<String, dynamic>{
          'type': 'error',
          'code': 'capture_failed',
          'message': dbLocalizedError(
              screenEncodeError(), dsUiLangOf(req)),
        });
      }
      if (fails >= 3) break;
      await Future<void>.delayed(const Duration(milliseconds: 700));
      continue;
    }
    fails = 0;
    try {
      ws.add(jpg);
    } catch (_) {
      break;
    }
    // 官方上限 2 FPS：按帧起点计时，采集+编码超过 500ms 就不再补等。
    final used = DateTime.now().difference(started).inMilliseconds;
    if (used < 500) {
      await Future<void>.delayed(Duration(milliseconds: 500 - used));
    }
  }

  await Future<void>.delayed(const Duration(milliseconds: 60));
  releaseSlot();
  await finish('采集停止');
}
