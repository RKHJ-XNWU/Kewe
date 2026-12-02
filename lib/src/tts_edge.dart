// ============================================================
// tts_edge.dart —— Microsoft Edge TTS（WebSocket 流式合成）
// 对齐 Go 版使用的 github.com/difyz9/edge-tts-go（communicate.Stream）
//   - 24kHz/48kbps mono mp3 输出
//   - 文本分块后逐块合成、边收边写，客户端可渐进播放
// 说明：edge-tts-go 的 chunk 类型只区分 "audio"，这里等价实现为
//       二进制帧（Path:audio）→ 音频数据；Path:turn.end → 结束本块。
//
// 2026 修复两处导致朗读无声的问题：
//   1) 微软把 Sec-MS-GEC 从 v1（仅 SHA256）升级为 v2（CS64 + SHA256
//      双摘要），旧签名返回 403 → 签名算法见 tts_drm.dart。
//   2) Dart 的 WebSocket.connect 默认在 User-Agent 前拼接
//      "Dart/3.x (dart:io)"，被 speech.platform.bing.com 判定为非浏览器
//      客户端而返回 403 → 用 customClient（userAgent=null）规避，
//      只发送真实的浏览器 UA。
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'tts_drm.dart';
import 'tts_lang.dart';

const String _trustedToken = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const String _outputFormat = 'audio-24khz-48kbitrate-mono-mp3';
const String _wsBase =
    'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';

final math.Random _rnd = math.Random.secure();

/// 共享 HttpClient：userAgent 置空，避免 Dart 默认在 UA 前拼接
/// "Dart/3.x (dart:io)"（会被 Edge TTS 服务 403 拒绝）。
final HttpClient _ttsHttpClient = HttpClient()..userAgent = null;

String _hex(int n) {
  final sb = StringBuffer();
  for (var i = 0; i < n; i++) {
    sb.write(_rnd.nextInt(16).toRadixString(16));
  }
  return sb.toString();
}

String _uuid() =>
    '${_hex(8)}-${_hex(4)}-${_hex(4)}-${_hex(4)}-${_hex(12)}';

/// 随机 MUID（32 位大写 hex，对齐 edge-tts 的 Cookie: muid=）
String _muid() => _hex(32).toUpperCase();

String _ts() {
  // Edge 要求 JS 风格时间戳：EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'
  final now = DateTime.now().toUtc();
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];
  final d = days[now.weekday - 1];
  final m = months[now.month - 1];
  String p2(int v) => v < 10 ? '0$v' : '$v';
  return '$d $m ${p2(now.day)} ${now.year} '
      '${p2(now.hour)}:${p2(now.minute)}:${p2(now.second)} '
      'GMT+0000 (Coordinated Universal Time)';
}

String _xmlEscape(String s) => s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

/// 合成单块文本，音频字节通过 onAudio 回调流出。
/// 带有最多 3 次自动重试机制，防止网络波动导致无声。
/// 返回是否成功收到音频。
Future<bool> synthesizeEdgeTts(
  String text,
  String voice,
  Future<void> Function(List<int> audio) onAudio, {
  Duration timeout = const Duration(seconds: 60),
  String pitch = '+0Hz',
  String rate = '+0%',
  String volume = '+0%',
}) async {
  for (var attempt = 0; attempt < 3; attempt++) {
    final ok = await _synthesizeEdgeTtsOnce(
      text,
      voice,
      onAudio,
      timeout: timeout,
      pitch: pitch,
      rate: rate,
      volume: volume,
    );
    if (ok) return true;
    if (attempt < 2) {
      await Future.delayed(const Duration(milliseconds: 500));
    }
  }
  return false;
}

/// 实际的单次 WebSocket 合成逻辑
Future<bool> _synthesizeEdgeTtsOnce(
  String text,
  String voice,
  Future<void> Function(List<int> audio) onAudio, {
  Duration timeout = const Duration(seconds: 60),
  String pitch = '+0Hz',
  String rate = '+0%',
  String volume = '+0%',
}) async {
  final connectionId = _uuid();
  final gec = ttsSecMsGecV2();
  final url = '$_wsBase?TrustedClientToken=$_trustedToken'
      '&Sec-MS-GEC=$gec&Sec-MS-GEC-Version=$ttsGecVersion'
      '&ConnectionId=$connectionId';
  WebSocket ws;
  try {
    ws = await WebSocket.connect(
      url,
      headers: {
        'Pragma': 'no-cache',
        'Cache-Control': 'no-cache',
        'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                '(KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        'Cookie': 'muid=${_muid()};',
      },
      customClient: _ttsHttpClient,
    ).timeout(const Duration(seconds: 15));
  } catch (e) {
    return false;
  }

  final done = Completer<bool>();
  var gotAudio = false;

  final sub = ws.listen(
    (dynamic frame) {
      if (frame is String) {
        if (frame.contains('Path:turn.end')) {
          if (!done.isCompleted) done.complete(gotAudio);
        }
        return;
      }
      if (frame is List<int>) {
        final bytes = frame is Uint8List ? frame : Uint8List.fromList(frame);
        if (bytes.length < 2) return;
        final headerLen = (bytes[0] << 8) | bytes[1];
        final audioStart = 2 + headerLen;
        if (audioStart >= bytes.length) return;
        final header =
            utf8.decode(bytes.sublist(2, audioStart), allowMalformed: true);
        if (!header.contains('Path:audio')) return;
        gotAudio = true;
        final audio = bytes.sublist(audioStart);
        onAudio(audio);
      }
    },
    onError: (Object e) {
      if (!done.isCompleted) done.complete(gotAudio);
    },
    onDone: () {
      if (!done.isCompleted) done.complete(gotAudio);
    },
    cancelOnError: false,
  );

  final config = 'X-Timestamp:${_ts()}\r\n'
      'Content-Type:application/json; charset=utf-8\r\n'
      'Path:speech.config\r\n\r\n'
      '{"context":{"synthesis":{"audio":{"metadataoptions":'
      '{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},'
      '"outputFormat":"$_outputFormat"}}}}\r\n';

  // ★ bug1 修复：xml:lang 必须与 voice 的主语言严格一致。
  //   旧实现用 voice.substring(0,5) 硬截，非法/非标准音色名会得到 'en-US'
  //   或残缺值，voice 与 xml:lang 不一致时部分音色会退回中文（或英语）发音，
  //   表现就是「明明是日语却读成中文」。这里统一走 tts_lang.dart 的解析。
  final ssmlLang = ttsSsmlLangForVoice(voice);
  final ssml = "<speak version='1.0' "
      "xmlns='http://www.w3.org/2001/10/synthesis' "
      "xml:lang='${_xmlEscape(ssmlLang)}'>"
      "<voice name='${_xmlEscape(voice)}'>"
      "<prosody pitch='${_xmlEscape(pitch)}' rate='${_xmlEscape(rate)}' "
      "volume='${_xmlEscape(volume)}'>"
      '${_xmlEscape(text)}'
      "</prosody></voice></speak>";

  final reqId = _uuid();
  final ssmlFrame = 'X-RequestId:$reqId\r\n'
      'Content-Type:application/ssml+xml\r\n'
      'X-Timestamp:${_ts()}Z\r\n'
      'Path:ssml\r\n\r\n'
      '$ssml';

  try {
    ws.add(config);
    ws.add(ssmlFrame);
    final ok = await done.future.timeout(timeout, onTimeout: () => gotAudio);
    return ok;
  } catch (_) {
    return gotAudio;
  } finally {
    try {
      await sub.cancel();
    } catch (_) {}
    try {
      await ws.close();
    } catch (_) {}
  }
}
// ============================================================
// ★ 跨语言停顿修复：可复用的 Edge TTS 连接（EdgeTtsSession）
//
// 旧链路每读一块就 WebSocket.connect 一次：
//   英语段 → TLS+握手 ≈ 300~1500ms → 合成
//   中文段 → 再握手一次 → 合成
// 用户听到的就是「英语读完停一下、中文才出来」。
// 同一连接可连续发送多个 ssml 帧（各自 X-RequestId、各自 turn.end），
// 因此多语言分段只需一次握手，段与段之间不再有连接建立延迟。
// ============================================================
class EdgeTtsSession {
  WebSocket? _ws;
  StreamSubscription<dynamic>? _sub;
  Completer<bool>? _turn;
  bool _gotAudio = false;
  bool _closed = false;

  bool get isOpen => _ws != null && !_closed;

  Future<bool> _connect() async {
    if (_closed) return false;
    await _teardown();
    final connectionId = _uuid();
    final gec = ttsSecMsGecV2();
    final url = '$_wsBase?TrustedClientToken=$_trustedToken'
        '&Sec-MS-GEC=$gec&Sec-MS-GEC-Version=$ttsGecVersion'
        '&ConnectionId=$connectionId';
    try {
      final ws = await WebSocket.connect(
        url,
        headers: {
          'Pragma': 'no-cache',
          'Cache-Control': 'no-cache',
          'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'Accept-Encoding': 'gzip, deflate, br, zstd',
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                  '(KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
          'Cookie': 'muid=${_muid()};',
        },
        customClient: _ttsHttpClient,
      ).timeout(const Duration(seconds: 15));
      _ws = ws;
      _sub = ws.listen(
        (dynamic frame) {
          if (frame is String) {
            if (frame.contains('Path:turn.end')) {
              final c = _turn;
              if (c != null && !c.isCompleted) c.complete(_gotAudio);
            }
            return;
          }
          if (frame is List<int>) {
            final bytes =
                frame is Uint8List ? frame : Uint8List.fromList(frame);
            if (bytes.length < 2) return;
            final headerLen = (bytes[0] << 8) | bytes[1];
            final audioStart = 2 + headerLen;
            if (audioStart >= bytes.length) return;
            final header =
                utf8.decode(bytes.sublist(2, audioStart), allowMalformed: true);
            if (!header.contains('Path:audio')) return;
            _gotAudio = true;
            final audio = bytes.sublist(audioStart);
            _onAudio?.call(audio);
          }
        },
        onError: (Object e) {
          final c = _turn;
          if (c != null && !c.isCompleted) c.complete(_gotAudio);
          _ws = null;
        },
        onDone: () {
          final c = _turn;
          if (c != null && !c.isCompleted) c.complete(_gotAudio);
          _ws = null;
        },
        cancelOnError: false,
      );
      // 每个连接只需一次 speech.config
      ws.add('X-Timestamp:${_ts()}\r\n'
          'Content-Type:application/json; charset=utf-8\r\n'
          'Path:speech.config\r\n\r\n'
          '{"context":{"synthesis":{"audio":{"metadataoptions":'
          '{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},'
          '"outputFormat":"$_outputFormat"}}}}\r\n');
      return true;
    } catch (_) {
      _ws = null;
      return false;
    }
  }

  void Function(List<int> audio)? _onAudio;

  Future<void> _teardown() async {
    final s = _sub;
    _sub = null;
    final w = _ws;
    _ws = null;
    try {
      await s?.cancel();
    } catch (_) {}
    try {
      await w?.close();
    } catch (_) {}
  }

  /// 在已建立的连接上合成一块文本；连接断了自动重连一次。
  /// 返回是否收到音频。
  Future<bool> speak(
    String text,
    String voice,
    Future<void> Function(List<int> audio) onAudio, {
    Duration timeout = const Duration(seconds: 60),
    String pitch = '+0Hz',
    String rate = '+0%',
    String volume = '+0%',
  }) async {
    if (_closed) return false;
    for (var attempt = 0; attempt < 2; attempt++) {
      if (_ws == null) {
        if (!await _connect()) {
          if (attempt == 1) return false;
          await Future.delayed(const Duration(milliseconds: 200));
          continue;
        }
      }
      final ws = _ws;
      if (ws == null) continue;
      _gotAudio = false;
      _onAudio = onAudio;
      final done = Completer<bool>();
      _turn = done;
      final ssmlLang = ttsSsmlLangForVoice(voice);
      final ssml = "<speak version='1.0' "
          "xmlns='http://www.w3.org/2001/10/synthesis' "
          "xml:lang='${_xmlEscape(ssmlLang)}'>"
          "<voice name='${_xmlEscape(voice)}'>"
          "<prosody pitch='${_xmlEscape(pitch)}' rate='${_xmlEscape(rate)}' "
          "volume='${_xmlEscape(volume)}'>"
          '${_xmlEscape(text)}'
          "</prosody></voice></speak>";
      final ssmlFrame = 'X-RequestId:${_uuid()}\r\n'
          'Content-Type:application/ssml+xml\r\n'
          'X-Timestamp:${_ts()}Z\r\n'
          'Path:ssml\r\n\r\n'
          '$ssml';
      try {
        ws.add(ssmlFrame);
      } catch (_) {
        _ws = null;
        continue;
      }
      final ok = await done.future.timeout(
        timeout,
        onTimeout: () => _gotAudio,
      );
      _turn = null;
      _onAudio = null;
      if (ok) return true;
      // 没拿到音频：连接可能已沉默失效，丢弃它，下一轮重建
      _ws = null;
      await _teardown();
    }
    return false;
  }

  Future<void> close() async {
    _closed = true;
    final c = _turn;
    if (c != null && !c.isCompleted) c.complete(false);
    await _teardown();
  }
}
