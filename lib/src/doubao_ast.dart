// ============================================================
// doubao_ast.dart —— 火山引擎「同声传译 AST 2.0」WebSocket 接入
//
// 100% 按官方文档实现：
//   https://docs.volcengine.com/docs/doubao-voice/simultaneous-interpretation2-0-api-access-documentation
//   地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate
//   鉴权：X-Api-Key + X-Api-Resource-Id: volc.service_type.10053
//   协议：WebSocket 二进制 Protobuf（TranslateRequest / TranslateResponse）
//   事件：StartSession=100, TaskRequest=200, FinishSession=102
//         SessionStarted=150, SourceSubtitle*=650/651/652,
//         TranslationSubtitle*=653/654/655, TTSResponse=352,
//         UsageResponse=154, SessionFinished=152, SessionFailed=153
//
// 本项目不引入 protobuf 第三方包，因此这里手写最小 wire-format 编解码，
// 只覆盖官方 proto 中用到的字段，避免额外依赖。
//
// 浏览器侧协议（本地 JSON，便于前端处理）：
//   → {"type":"audio","audio":"<base64 PCM16 16k mono 20ms>"}
//   → {"type":"finish"}
//   ← {"type":"ready","sessionId":"..."}
//   ← {"type":"subtitle","kind":"source|translation","event":651,"text":"..."}
//   ← {"type":"audio","audio":"<base64 Float32 24k>","rate":24000,"bits":32}
//   ← {"type":"error","message":"..."}
//   ← {"type":"finished"}
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'call_languages.dart';
import 'doubao.dart';
import 'gen/ast_proto.dart';
import 'globals.dart';
import 'httpsrv.dart';
import 'termux_keepalive.dart';

const String dbAstDefaultUrl =
    'wss://openspeech.bytedance.com/api/v4/ast/v2/translate';
const String dbAstDefaultResource = 'volc.service_type.10053';
const int dbAstStatusOk = 20000000;

/// 产品名热词：ASR 对“同声传译”的「声」极易吞成「同传传译」。
/// 热词只影响识别偏置，不会替换用户原话；前端可通过 hotwords 追加自己的词。
const List<String> dbAstDefaultHotWords = <String>[
  '同声传译',
  '同声传译大模型',
  '豆包同声传译',
  '同传',
];

/// 浏览器上行帧的二进制分支：裸 PCM16 LE / 16k / 单声道。
/// 返回 null 表示不是可用的整帧 PCM（空、奇数长度或超过 32KB）。
/// 文本帧（JSON）不在这里处理。
Uint8List? astPcmFrame(Object? data, {int maxBytes = 32768}) {
  if (data is! List<int>) return null;
  final bytes = data is Uint8List ? data : Uint8List.fromList(data);
  if (bytes.isEmpty || bytes.length.isOdd || bytes.length > maxBytes) {
    return null;
  }
  return bytes;
}

/// 官方 S2S 公版音色白名单（目标语种为 zh/en/zhen 时可用）。
/// 传白名单外的 speaker_id 会被服务端直接拒绝并中断会话。
const Set<String> dbAstPublicSpeakers = <String>{
  'zh_female_vv_uranus_bigtts',
  'zh_male_jingqiangkanye_emo_mars_bigtts',
};

/// 音色裁决：目标语种不允许公版音色时强制清空（走复刻本音）；
/// 允许时也必须在白名单内，脏参数静默回落默认。
String astEffectiveSpeaker(String speaker, bool publicVoiceOk) {
  if (!publicVoiceOk || speaker.isEmpty) return '';
  return dbAstPublicSpeakers.contains(speaker) ? speaker : '';
}

/// 官方 speech_rate 范围 [-50, 100]（100=2.0x，-50=0.5x）。
int astClampRate(int rate) => rate.clamp(-50, 100);

/// 官方要求：走精品/复刻音色链路时必须带 tts_resource_id，否则服务端
/// 无法确定用哪代 TTS 资源，实测表现为「音色/语速都退回默认 1.0」。
/// Vivi 是 TTS 2.0 音色（seed-tts-2.0），京腔侃爷是多情感 1.0 音色
/// （seed-tts-1.0）——资源 ID 必须和音色代际严格对应。
String astTtsResourceFor(String speaker) {
  switch (speaker) {
    case 'zh_female_vv_uranus_bigtts':
      return 'seed-tts-2.0';
    case 'zh_male_jingqiangkanye_emo_mars_bigtts':
      return 'seed-tts-1.0';
    default:
      return '';
  }
}

/// 回归测试专用：把 ReqParams 真正编码后再解回来，确认音色、TTS 资源 ID
/// 与语速不是只停在 Dart 变量里，而是确实进了上行 protobuf。
Map<String, Object> astReqParamsWireForTest({
  String mode = 's2s',
  String source = 'zh',
  String target = 'en',
  String speaker = '',
  String ttsResourceId = '',
  int speechRate = 0,
}) {
  final m = _decode(_reqParams(
    mode: mode,
    source: source,
    target: target,
    speaker: speaker,
    ttsResourceId: ttsResourceId,
    speechRate: speechRate,
  ));
  return <String, Object>{
    'mode': _s1(m, AstF.ast_ReqParams_mode),
    'speaker': _s1(m, AstF.ast_ReqParams_speaker_id),
    'ttsResourceId': _s1(m, AstF.ast_ReqParams_tts_resource_id),
    'speechRate': _toInt32(_i1(m, AstF.ast_ReqParams_speech_rate)),
  };
}

/// protobuf int32 的负数是 10 字节符号扩展 varint，测试解码时按 32 位回绕。
int _toInt32(int v) {
  final u = v & 0xffffffff;
  return u >= 0x80000000 ? u - 0x100000000 : u;
}

// ------------------------------------------------------------
// 最小 Protobuf 编码器
// ------------------------------------------------------------
void _varint(BytesBuilder b, int v) {
  var x = v;
  if (x < 0) {
    // protobuf int32 的负数必须按 64 位符号扩展编码成 10 字节 varint。
    // 旧实现 `x &= 0xffffffffffffffff` 在 Dart 里等于 `x &= -1`，
    // 结果只发了 3 个字节，服务端解出一个巨大的正数，负语速直接失效。
    for (var i = 0; i < 9; i++) {
      b.addByte((x & 0x7f) | 0x80);
      x >>= 7; // 算术右移，-20 会一路补 1
    }
    b.addByte(0x01);
    return;
  }
  while (x > 0x7f) {
    b.addByte((x & 0x7f) | 0x80);
    x >>= 7;
  }
  b.addByte(x);
}

void _tag(BytesBuilder b, int field, int wire) =>
    _varint(b, (field << 3) | wire);

void _pInt(BytesBuilder b, int field, int v) {
  _tag(b, field, 0);
  _varint(b, v);
}

void _pBool(BytesBuilder b, int field, bool v) => _pInt(b, field, v ? 1 : 0);

void _pBytes(BytesBuilder b, int field, List<int> v) {
  _tag(b, field, 2);
  _varint(b, v.length);
  b.add(v);
}

void _pStr(BytesBuilder b, int field, String v) =>
    _pBytes(b, field, utf8.encode(v));

void _pMsg(BytesBuilder b, int field, List<int> v) => _pBytes(b, field, v);

Uint8List _reqMeta(String sessionId) {
  final b = BytesBuilder(copy: false);
  // 字段号全部取自 third_party/volc_ast/protos/common/rpcmeta.proto
  // （由 tool/gen_ast_proto.dart 自动生成到 gen/ast_proto.dart）。
  _pStr(b, AstF.common_RequestMeta_SessionID, sessionId);
  return b.takeBytes();
}

Uint8List _user(String uid, String did) {
  final b = BytesBuilder(copy: false);
  _pStr(b, AstF.understanding_User_uid, uid);
  _pStr(b, AstF.understanding_User_did, did);
  _pStr(b, AstF.understanding_User_platform, Platform.operatingSystem);
  return b.takeBytes();
}

Uint8List _audio({
  required String format,
  required int rate,
  int bits = 16,
  int channel = 1,
  String codec = 'raw',
  Uint8List? data,
}) {
  final b = BytesBuilder(copy: false);
  _pStr(b, AstF.understanding_Audio_format, format);
  _pStr(b, AstF.understanding_Audio_codec, codec);
  _pInt(b, AstF.understanding_Audio_rate, rate);
  if (bits > 0) _pInt(b, AstF.understanding_Audio_bits, bits);
  if (channel > 0) _pInt(b, AstF.understanding_Audio_channel, channel);
  if (data != null && data.isNotEmpty) {
    _pBytes(b, AstF.understanding_Audio_binary_data, data);
  }
  return b.takeBytes();
}

Uint8List _reqParams({
  required String mode,
  required String source,
  required String target,
  String speaker = '',
  String ttsResourceId = '',
  int speechRate = 0,
  bool detect = false,
  bool customSpeaker = false,
  List<String> hotWords = const <String>[],
}) {
  final b = BytesBuilder(copy: false);
  _pStr(b, AstF.ast_ReqParams_mode, mode);
  _pStr(b, AstF.ast_ReqParams_source_language, source);
  _pStr(b, AstF.ast_ReqParams_target_language, target);
  if (speaker.isNotEmpty) _pStr(b, AstF.ast_ReqParams_speaker_id, speaker);
  // 精品音色必须配套资源 ID，否则服务端会退回默认音色/默认语速。
  if (ttsResourceId.isNotEmpty) {
    _pStr(b, AstF.ast_ReqParams_tts_resource_id, ttsResourceId);
  }
  if (speechRate != 0) _pInt(b, AstF.ast_ReqParams_speech_rate, speechRate);
  if (detect) _pBool(b, AstF.ast_ReqParams_enable_source_language_detect, true);
  // 目标语种不是 zh/en 时，官方不允许指定公版音色播报，
  // 只能复刻说话人本音：用 is_custom_speaker 明确告诉服务端走复刻。
  if (customSpeaker) {
    _pBool(b, AstF.ast_ReqParams_is_custom_speaker, true);
  }
  if (hotWords.isNotEmpty) {
    final c = BytesBuilder(copy: false);
    for (final w in hotWords) {
      if (w.trim().isEmpty) continue;
      _pStr(c, AstF.understanding_Corpus_hot_words_list, w.trim());
    }
    _pMsg(b, AstF.ast_ReqParams_corpus, c.takeBytes());
  }
  return b.takeBytes();
}

Uint8List _translateRequest({
  required String sessionId,
  required int event,
  required String mode,
  required String source,
  required String target,
  Uint8List? audioData,
  String speaker = '',
  String ttsResourceId = '',
  int speechRate = 0,
  bool customSpeaker = false,
  bool denoise = true,
  List<String> hotWords = const <String>[],
}) {
  final b = BytesBuilder(copy: false);
  _pMsg(b, AstF.ast_TranslateRequest_request_meta, _reqMeta(sessionId));
  _pInt(b, AstF.ast_TranslateRequest_event, event);
  _pMsg(b, AstF.ast_TranslateRequest_user, _user('kewe_web', 'kewe_termux'));
  _pMsg(
      b,
      AstF.ast_TranslateRequest_source_audio,
      _audio(
        format: 'wav',
        codec: 'raw',
        rate: 16000,
        bits: 16,
        channel: 1,
        data: audioData,
      ));
  if (mode == 's2s') {
    _pMsg(b, AstF.ast_TranslateRequest_target_audio,
        _audio(format: 'pcm', codec: 'raw', rate: 24000, bits: 32, channel: 1));
  }
  _pMsg(
      b,
      AstF.ast_TranslateRequest_request,
      _reqParams(
        mode: mode,
        source: source,
        target: target,
        speaker: speaker,
        ttsResourceId: ttsResourceId,
        speechRate: speechRate,
        customSpeaker: customSpeaker,
        hotWords: hotWords,
      ));
  // 生产环境外放场景必有回声：不开 denoise 时，服务端 VAD 会把播出来的
  // 译文当成"用户又说话了"，直接打断当前译文（表现为"翻译一句就被掐断"）。
  if (denoise) _pBool(b, AstF.ast_TranslateRequest_denoise, true);
  return b.takeBytes();
}

// ------------------------------------------------------------
// 最小 Protobuf 解码器
// ------------------------------------------------------------
class _PbReader {
  final Uint8List b;
  int i = 0;
  _PbReader(this.b);

  bool get has => i < b.length;

  int varint() {
    var shift = 0;
    var out = 0;
    while (i < b.length && shift <= 63) {
      final x = b[i++];
      out |= (x & 0x7f) << shift;
      if ((x & 0x80) == 0) return out;
      shift += 7;
    }
    return out;
  }

  Uint8List bytes(int n) {
    final end = i + n;
    if (end > b.length) {
      final v = b.sublist(i);
      i = b.length;
      return v;
    }
    final v = b.sublist(i, end);
    i = end;
    return v;
  }
}

/// field -> values。wire type 0 存 int，type 2 存 Uint8List。
Map<int, List<Object>> _decode(Uint8List data) {
  final out = <int, List<Object>>{};
  final r = _PbReader(data);
  while (r.has) {
    final tag = r.varint();
    if (tag == 0) break;
    final field = tag >> 3;
    final wire = tag & 7;
    switch (wire) {
      case 0:
        out.putIfAbsent(field, () => <Object>[]).add(r.varint());
        break;
      case 1:
        r.bytes(8);
        break;
      case 2:
        final n = r.varint();
        out.putIfAbsent(field, () => <Object>[]).add(r.bytes(n));
        break;
      case 5:
        r.bytes(4);
        break;
      default:
        return out;
    }
  }
  return out;
}

int _i1(Map<int, List<Object>> m, int f, [int fallback = 0]) {
  final v = m[f];
  if (v == null || v.isEmpty) return fallback;
  final x = v.first;
  return x is int ? x : fallback;
}

String _s1(Map<int, List<Object>> m, int f) {
  final v = m[f];
  if (v == null || v.isEmpty) return '';
  final x = v.first;
  if (x is Uint8List) {
    try {
      return utf8.decode(x, allowMalformed: true);
    } catch (_) {
      return '';
    }
  }
  return x is int ? '$x' : '';
}

Uint8List? _b1(Map<int, List<Object>> m, int f) {
  final v = m[f];
  if (v == null || v.isEmpty) return null;
  final x = v.first;
  return x is Uint8List ? x : null;
}

String _randomId() {
  final r = Random.secure();
  final b = List<int>.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  String h(int x) => x.toRadixString(16).padLeft(2, '0');
  final s = b.map(h).join();
  return '${s.substring(0, 8)}-${s.substring(8, 12)}-'
      '${s.substring(12, 16)}-${s.substring(16, 20)}-${s.substring(20)}';
}

/// 鉴权双轨兼容（与官方文档/demo 完全对齐）：
///  · 单密钥 → 简化鉴权 `X-Api-Key`（本项目播客等接口同款，真实 Key 已验证可用，
///    保持字节级不变，绝不引入回归）。
///  · `APPID|AccessToken` → 官方 demo 鉴权 `X-Api-App-Key` + `X-Api-Access-Key`
///    （火山文档 6561/1756902 建连示例头），同时附带 X-Api-Key 兼容 BytePlus 简化鉴权。
/// 仅把竖线 `|` 视为分隔符，避免单个 Key 里出现冒号/逗号被误拆。
Map<String, String> astAuthHeaders(String key, String resourceId) {
  final headers = <String, String>{
    'X-Api-Resource-Id': resourceId,
    'X-Api-Connect-Id': _randomId(),
  };
  final idx = key.indexOf('|');
  if (idx > 0 && idx < key.length - 1) {
    final appId = key.substring(0, idx).trim();
    final access = key.substring(idx + 1).trim();
    if (appId.isNotEmpty && access.isNotEmpty) {
      headers['X-Api-App-Key'] = appId;
      headers['X-Api-Access-Key'] = access;
      headers['X-Api-Key'] = access;
      return headers;
    }
  }
  headers['X-Api-Key'] = key;
  return headers;
}

class _AstSession {
  final WebSocket browser;
  final String mode;
  final String source;
  final String target;
  final String speaker;
  final String ttsResourceId;
  final bool customSpeaker;
  final int rate;
  final List<String> hotWords;
  final String key;
  final String resourceId;
  final String sessionId = _randomId();
  WebSocket? up;
  bool ready = false;
  bool closed = false;
  bool _finished = false;
  final List<Uint8List> pending = <Uint8List>[];
  final BytesBuilder _audioBatch = BytesBuilder(copy: false);

  /// 统一发送队列：音频包 + null 哨兵（=FinishSession）。
  /// 一切上行数据（补发、实时、FinishSession）都走这一个 FIFO，
  /// 由 _drainTick 按 10ms/包节流发出，严格保序、无突发。
  final List<Uint8List?> _outQueue = <Uint8List?>[];
  Timer? _drainTimer;
  Timer? _flushTimer;
  Timer? _startTimer;
  int _queuedAudioBytes = 0;
  int droppedStaleAudioBytes = 0;
  DateTime _lastDrainAt = DateTime.now();

  /// 只保留最新 2 秒待上行音频。重连/卡顿时继续保留最旧音频，会让
  /// 用户一直听到“上几句话”的延迟翻译，也会让上游 VAD 错判当前说话人。
  static const int _maxBufferedAudioBytes = 16000 * 2 * 2;

  /// 实时发送队列允许更多积压：这里丢一包就等于吞掉半句原话。
  /// 断线重连缓存仍只保留 2 秒，避免重连后翻译已经过时的内容。
  static const int _maxQueueAudioBytes = 16000 * 2 * 4;
  // 40ms 一包：比 80ms 少一大截整包等待，排队抖动也更小。
  static const int _packetBytes = 16000 * 2 * 40 ~/ 1000;

  _AstSession({
    required this.browser,
    required this.mode,
    required this.source,
    required this.target,
    required this.speaker,
    required this.ttsResourceId,
    required this.customSpeaker,
    required this.rate,
    required this.hotWords,
    required this.key,
    required this.resourceId,
  });

  void send(Map<String, dynamic> m) {
    if (closed) return;
    try {
      browser.add(jsonEncode(m));
    } catch (_) {}
  }

  Future<void> fail(String msg, {bool fatal = false}) async {
    if (closed) return;
    send(<String, dynamic>{
      'type': 'error',
      'message': msg,
      if (fatal) 'fatal': true,
    });
    await close();
  }

  Future<void> close() async {
    if (closed) return;
    closed = true;
    unawaited(releaseTermuxCallKeepAlive());
    _startTimer?.cancel();
    _startTimer = null;
    _flushTimer?.cancel();
    _flushTimer = null;
    _drainTimer?.cancel();
    _drainTimer = null;
    _audioBatch.clear();
    _outQueue.clear();
    try {
      await up?.close();
    } catch (_) {}
    try {
      await browser.close();
    } catch (_) {}
  }

  void _cachePending(Uint8List pcm) {
    pending.add(pcm);
    var bytes = pending.fold<int>(0, (sum, p) => sum + p.length);
    while (bytes > _maxBufferedAudioBytes && pending.length > 1) {
      final dropped = pending.removeAt(0);
      bytes -= dropped.length;
      droppedStaleAudioBytes += dropped.length;
    }
  }

  void _enqueueAudio(Uint8List bytes, {bool front = false}) {
    if (bytes.isEmpty) return;
    if (front && _outQueue.isNotEmpty && _outQueue.first != null) {
      _outQueue.insert(0, bytes);
    } else {
      _outQueue.add(bytes);
    }
    _queuedAudioBytes += bytes.length;
    // 队列里可能存在 FinishSession 的 null 哨兵；结束阶段绝不为限长
    // 删除音频。正常运行时只丢最旧的语音，保留当前说话内容。
    while (!_finished &&
        _queuedAudioBytes > _maxQueueAudioBytes &&
        _outQueue.length > 1) {
      final idx = _outQueue.indexWhere((p) => p != null);
      if (idx < 0) break;
      final dropped = _outQueue.removeAt(idx)!;
      _queuedAudioBytes -= dropped.length;
      droppedStaleAudioBytes += dropped.length;
    }
  }

  void sendAudio(Uint8List pcm) {
    if (closed || _finished || pcm.isEmpty) return;
    if (!ready) {
      _cachePending(pcm);
      return;
    }
    // 先按 80ms 聚合，再切成 40ms/1280B 包上行：首包只多等不到 80ms，
    // 却避免上游收到一个过短的 20ms 包后立即建立不稳定的 VAD 状态。
    _audioBatch.add(pcm);
    final since = DateTime.now().difference(_lastAudioFlush).inMilliseconds;
    if (since >= 80) {
      _flushAudio();
    } else if (_flushTimer == null) {
      _flushTimer = Timer(Duration(milliseconds: 80 - since), _flushAudio);
    }
  }

  DateTime _lastAudioFlush = DateTime.fromMillisecondsSinceEpoch(0);

  void _flushAudio() {
    _flushTimer?.cancel();
    _flushTimer = null;
    if (closed || !ready) return;
    final bytes = _audioBatch.takeBytes();
    if (bytes.isEmpty) return;
    _lastAudioFlush = DateTime.now();
    // 始终切成 40ms / 1280B 小包，既符合官方建议，也远低于 10KB 上限。
    for (var off = 0; off < bytes.length; off += _packetBytes) {
      final end = (off + _packetBytes < bytes.length)
          ? off + _packetBytes
          : bytes.length;
      _enqueueAudio(Uint8List.sublistView(bytes, off, end));
    }
    _kickDrain();
  }

  /// 队列节流：按真实经过时间补发，每包 40ms 音频。
  /// 后台/低电量时 Dart 定时器可能被系统降频到 1 秒一次，旧实现
  /// 每次只发一包会立刻积压并触发丢音频；现在按经过时间一次补齐。
  void _kickDrain() {
    if (closed || _drainTimer != null) return;
    _drainTimer = Timer(const Duration(milliseconds: 10), _drainTick);
  }

  void _drainTick() {
    _drainTimer = null;
    if (closed) return;
    final now = DateTime.now();
    final elapsed = now.difference(_lastDrainAt).inMilliseconds;
    _lastDrainAt = now;
    var budget = (elapsed / 40).ceil() + 2;
    if (budget > 40) budget = 40;
    var sent = 0;
    while (_outQueue.isNotEmpty && sent < budget) {
      final pkt = _outQueue.removeAt(0);
      if (pkt == null) {
        // FinishSession 哨兵：必须排在全部音频之后才能发。
        _sendEvent(AstEvent.FinishSession, null);
        break;
      }
      _sendEvent(AstEvent.TaskRequest, pkt);
      _queuedAudioBytes -= pkt.length;
      sent++;
    }
    if (_queuedAudioBytes < 0) _queuedAudioBytes = 0;
    if (_outQueue.isNotEmpty) {
      _drainTimer = Timer(const Duration(milliseconds: 10), _drainTick);
    }
  }

  /// 结束会话前把最后不足 80ms 的音频发出去，避免尾音被吞。
  /// FinishSession(102) 必须严格排在所有音频之后，因此走队列哨兵。
  void finish() {
    if (closed || _finished) return;
    _finished = true;
    _flushAudio();
    if (_outQueue.isEmpty && _drainTimer == null) {
      _sendEvent(AstEvent.FinishSession, null);
      return;
    }
    _outQueue.add(null);
    _kickDrain();
  }

  void _sendEvent(int event, Uint8List? audio) {
    final ws = up;
    if (ws == null) return;
    try {
      final msg = _translateRequest(
        sessionId: sessionId,
        event: event,
        mode: mode,
        source: source,
        target: target,
        audioData: audio,
        speaker: speaker,
        ttsResourceId: ttsResourceId,
        speechRate: rate,
        customSpeaker: customSpeaker,
        hotWords: hotWords,
      );
      ws.add(msg);
    } catch (e) {
      unawaited(fail('发送同传音频失败：$e'));
    }
  }

  Future<void> start() async {
    final url = getEnv('KEWE_AST_UPSTREAM')?.trim().isNotEmpty == true
        ? getEnv('KEWE_AST_UPSTREAM')!.trim()
        : dbAstDefaultUrl;
    final headers = astAuthHeaders(key, resourceId);
    try {
      up = await WebSocket.connect(
        url,
        headers: headers,
        compression: CompressionOptions.compressionOff,
      ).timeout(const Duration(seconds: 15));
    } catch (e) {
      await fail('连接同声传译服务失败：$e');
      return;
    }

    final ws = up!;
    // 官方 demo 用 ping_interval=None 建连：火山网关不响应客户端主动 Ping，
    // 一旦我们按 20s 发 Ping 而对方不回 Pong，dart:io 会在下一个周期
    // 直接判定连接失效并关闭 —— 表现就是「同传说着说着自己断开」。
    // 保活交给业务音频本身（持续上行就不会空闲超时）。
    ws.pingInterval = null;
    ws.listen(
      (Object? data) async {
        if (closed) return;
        if (data is String) {
          // 官方正常返回是二进制 protobuf；文本通常是网关错误。
          if (data.trim().isNotEmpty) {
            await fail(
                '同声传译服务返回文本：${data.length > 400 ? data.substring(0, 400) : data}');
          }
          return;
        }
        if (data is! List<int>) return;
        _onResponse(Uint8List.fromList(data));
      },
      onError: (Object e) => unawaited(fail('同声传译连接错误：$e')),
      onDone: () {
        if (!closed) {
          send(<String, dynamic>{
            'type': 'finished',
            'reason': 'upstream_closed',
          });
          unawaited(close());
        }
      },
      cancelOnError: false,
    );

    // 官方要求：建连后先发 StartSession，等 SessionStarted 后才能发音频。
    _sendEvent(AstEvent.StartSession, null);
    // 上游接受 WS 但不回 SessionStarted 时，旧实现会永远卡在“连接中”。
    // 明确超时并走前端自动重连，麦克风采集与最新音频缓存继续保留。
    _startTimer = Timer(const Duration(seconds: 12), () {
      if (!closed && !ready) unawaited(fail('等待同声传译 SessionStarted 超时'));
    });
  }

  void _onResponse(Uint8List raw) {
    Map<int, List<Object>> m;
    try {
      m = _decode(raw);
    } catch (e) {
      unawaited(fail('解析同传响应失败：$e'));
      return;
    }
    final event = _i1(m, AstF.ast_TranslateResponse_event);
    final meta = _b1(m, AstF.ast_TranslateResponse_response_meta);
    var status = 0;
    var message = '';
    var billingMs = 0;
    if (meta != null) {
      final mm = _decode(meta);
      status = _i1(mm, AstF.common_ResponseMeta_StatusCode);
      message = _s1(mm, AstF.common_ResponseMeta_Message);
      // Billing 是嵌套 message（不是字符串）：
      // { items=1, duration_msec=2, word_count=3 }
      final billingRaw = _b1(mm, AstF.common_ResponseMeta_Billing);
      if (billingRaw != null) {
        billingMs = _i1(_decode(billingRaw), AstF.common_Billing_DurationMsec);
      }
    }
    final text = _s1(m, AstF.ast_TranslateResponse_text);
    final data = _b1(m, AstF.ast_TranslateResponse_data);
    final startTime = _i1(m, AstF.ast_TranslateResponse_start_time);
    final endTime = _i1(m, AstF.ast_TranslateResponse_end_time);
    final detected = _s1(m, AstF.ast_TranslateResponse_detected_language);
    final statusOk = status == 0 || status == dbAstStatusOk;

    if (event == AstEvent.SessionStarted) {
      if (!statusOk) {
        unawaited(fail(
            '同声传译启动失败（$status）：${message.isEmpty ? '服务端拒绝会话' : message}',
            fatal: status == 45000001 || status == 45000151));
        return;
      }
      ready = true;
      _startTimer?.cancel();
      _startTimer = null;
      send(<String, dynamic>{
        'type': 'ready',
        'sessionId': sessionId,
        'mode': mode,
        'source': source,
        'target': target,
      });
      final merged = BytesBuilder(copy: false);
      for (final p in pending) {
        merged.add(p);
      }
      pending.clear();
      final pendingBytes = merged.takeBytes();
      // 建连期间可能攒了 1 秒以上音频，绝不能一次性塞给上游：
      // 小包连发会被网关判非法/丢包。
      // 按 40ms（16k * 2byte * 0.04 = 1280B）切片入队，由 _drainTick
      // 以 10ms/包节流补发（约 4 倍速追赶），且旧音频严格排在实时音频之前。
      final replay = <Uint8List>[];
      for (var off = 0; off < pendingBytes.length; off += _packetBytes) {
        final end = (off + _packetBytes < pendingBytes.length)
            ? off + _packetBytes
            : pendingBytes.length;
        replay.add(Uint8List.sublistView(pendingBytes, off, end));
      }
      _lastAudioFlush = DateTime.now();
      if (replay.isNotEmpty) {
        for (final p in replay.reversed) {
          _enqueueAudio(p, front: true);
        }
        _kickDrain();
      }
      return;
    }
    if (event == AstEvent.SessionFailed) {
      final detail = (!statusOk && message.isNotEmpty && message != 'OK')
          ? message
          : '服务端未返回可读原因';
      unawaited(fail('同声传译会话失败（$status）：$detail',
          fatal: status == 45000001 || status == 45000151));
      return;
    }
    // ★ SessionCanceled=151：官方 demo 把它和 SessionFailed 同级处理。
    //   以前漏了这个分支，会话被上游取消后本地仍以为在跑，
    //   继续往上送音频却再也收不到译文 —— 用户看到的就是「翻译被掐断、
    //   界面还显示同传中」。必须显式失败，让前端走重连。
    if (event == AstEvent.SessionCanceled) {
      final detail =
          message.isNotEmpty && message != 'OK' ? message : '会话被服务端取消';
      unawaited(fail('同声传译会话取消（$status）：$detail'));
      return;
    }
    if (event == AstEvent.SessionFinished) {
      send(<String, dynamic>{'type': 'finished'});
      unawaited(close());
      return;
    }
    if (event == AstEvent.SourceSubtitleStart ||
        event == AstEvent.SourceSubtitleResponse ||
        event == AstEvent.SourceSubtitleEnd ||
        event == AstEvent.TranslationSubtitleStart ||
        event == AstEvent.TranslationSubtitleResponse ||
        event == AstEvent.TranslationSubtitleEnd) {
      final kind = (event == AstEvent.SourceSubtitleStart ||
              event == AstEvent.SourceSubtitleResponse ||
              event == AstEvent.SourceSubtitleEnd)
          ? 'source'
          : 'translation';
      send(<String, dynamic>{
        'type': 'subtitle',
        'kind': kind,
        'event': event,
        'startTime': startTime,
        'endTime': endTime,
        if (text.isNotEmpty) 'text': text,
        if (detected.isNotEmpty) 'detectedLanguage': detected,
        if (!statusOk) 'status': status,
        if (!statusOk && message.isNotEmpty) 'message': message,
      });
      return;
    }
    if (event == AstEvent.TTSSentenceStart ||
        event == AstEvent.TTSSentenceEnd ||
        event == AstEvent.TTSEnded) {
      send(<String, dynamic>{
        'type': 'tts',
        'event': event,
        'startTime': _i1(m, AstF.ast_TranslateResponse_start_time),
        'endTime': _i1(m, AstF.ast_TranslateResponse_end_time),
      });
      return;
    }
    if (event == AstEvent.TTSResponse && data != null && data.isNotEmpty) {
      send(<String, dynamic>{
        'type': 'audio',
        'audio': base64Encode(data),
        'rate': 24000,
        'bits': 32,
      });
      return;
    }
    if (event == AstEvent.UsageResponse) {
      send(<String, dynamic>{
        'type': 'usage',
        'event': event,
        if (billingMs > 0) 'billingDurationMs': billingMs,
        if (data != null) 'raw': base64Encode(data),
      });
      return;
    }
    // AudioMuted=250：VAD 静音事件（首次静音 2s 后、之后约每秒一次），
    // 是正常的节律信号而不是错误，必须静默吞掉，绝不能弹给用户。
    if (event == AstEvent.AudioMuted) return;
    // 官方成功码是 20000000，message 固定为 OK；绝不能把 OK 当错误弹给用户。
    if (!statusOk && message.isNotEmpty && message != 'OK') {
      send(<String, dynamic>{
        'type': 'error',
        'event': event,
        'status': status,
        'message': message,
      });
    }
  }
}

/// WebSocket 路由 /api/doubao/interpret
Future<void> handleDbAst(HttpRequest req) async {
  if (!WebSocketTransformer.isUpgradeRequest(req)) {
    await errJson(req.response, 400, '该接口需要 WebSocket 连接');
    return;
  }
  // ★ 先升级 WebSocket，再做参数校验。
  //   原因：浏览器的 WebSocket 无法读取 HTTP 400 的响应体，只会在 onerror
  //   里拿到一个"无原因"的错误，用户看到的是"连接失败"而不是"语种不支持"。
  //   必须把拒绝原因通过 WS 消息送出，前端才能显示可读提示并停止重连。
  WebSocket browser0;
  try {
    browser0 = await WebSocketTransformer.upgrade(req);
  } catch (e) {
    logp('🗣️ 同传浏览器 WebSocket 升级失败: $e');
    return;
  }
  Future<void> reject(String msg) async {
    try {
      browser0.add(jsonEncode(
          <String, dynamic>{'type': 'error', 'message': msg, 'fatal': true}));
      // 留出落盘时间，避免 close 抢在消息前面
      await Future<void>.delayed(const Duration(milliseconds: 120));
      await browser0.close(4001, 'rejected');
    } catch (_) {}
  }

  final cfg = getDbConfig();
  final key = cfg.astApiKey.trim().isNotEmpty
      ? cfg.astApiKey.trim()
      : (cfg.duplexApiKey.trim().isNotEmpty
          ? cfg.duplexApiKey.trim()
          : cfg.audioGenApiKey.trim());
  if (key.isEmpty) {
    await reject('同声传译 API Key 未配置（设置 → 豆包設定 → 同声传译 API Key）');
    return;
  }
  final q = req.uri.queryParameters;
  var mode = (q['mode'] ?? 's2s').trim().toLowerCase();
  if (mode != 's2s' && mode != 's2t') mode = 's2s';
  final source = (q['source'] ?? 'zh').trim();
  final target = (q['target'] ?? 'en').trim();
  final speaker = (q['speaker'] ?? '').trim();
  final rate = int.tryParse(q['rate'] ?? '') ?? 0;
  final hotWords = <String>{
    ...dbAstDefaultHotWords,
    ...(q['hotwords'] ?? '')
        .split(',')
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty),
  }.toList(growable: false);
  if (source.isEmpty || target.isEmpty) {
    await reject('source/target 不能为空');
    return;
  }
  final srcLang = dbAstLanguages.where((l) => l.code == source).toList();
  final tgtLang = dbAstLanguages.where((l) => l.code == target).toList();
  if (srcLang.isEmpty) {
    await reject('官方不支持源语种：$source');
    return;
  }
  if (tgtLang.isEmpty) {
    await reject('官方不支持目标语种：$target');
    return;
  }
  if (target == 'yue-CN' || target == 'sh-CN') {
    await reject('粤语/上海话只能作为源语种');
    return;
  }
  if (mode == 's2s' && !srcLang.first.s2s) {
    await reject('S2S 模式不支持源语种：$source');
    return;
  }
  if (mode == 's2s' && !tgtLang.first.s2s) {
    await reject('S2S 模式不支持目标语种：$target');
    return;
  }
  // 官方特殊值 zhen（中英反转互译）：source 与 target 必须同时传 zhen。
  final isZhen = source == 'zhen' || target == 'zhen';
  if ((source == 'zhen') != (target == 'zhen')) {
    await reject('中英反转互译要求源和目标同时选择「中英互译」');
    return;
  }
  if (!isZhen && source == target) {
    await reject('官方约束：源语种与目标语种不能相同');
    return;
  }
  if (!isZhen &&
      source != 'zh' &&
      source != 'en' &&
      target != 'zh' &&
      target != 'en') {
    await reject('官方 S2T/S2S 约束：源语种或目标语种必须是中文(zh)或英语(en)');
    return;
  }

  final browser = browser0;
  unawaited(retainTermuxCallKeepAlive());

  // ★ 官方 S2S 音色约束（同声传译2.0 文档）：
  //   只有目标语种为 zh/en（含 zhen 中英互译）时才允许用公版音色播报，
  //   可选音色仅 zh_female_vv_uranus_bigtts / zh_male_jingqiangkanye_emo_mars_bigtts。
  //   目标语种是 ja/ko/fr/de/es/pt/id 等时，服务端只支持「复刻说话人本音」，
  //   此时再传 speaker_id 会被直接拒绝并中断会话（现象就是「翻译一句就被打断」）。
  //   因此这里按目标语种决定：能公版播报才带音色，否则显式走 is_custom_speaker。
  final bool publicVoiceOk =
      target == 'zh' || target == 'en' || target == 'zhen';
  // 前端已经按语种隐藏音色，这里再兜一层：脏参数静默回落默认，
  // 不让一个不存在的 speaker 把整场会话打成 fatal。
  final String effectiveSpeaker = astEffectiveSpeaker(speaker, publicVoiceOk);
  final String ttsResourceId = astTtsResourceFor(effectiveSpeaker);
  final int effectiveRate = astClampRate(rate);
  final bool customSpeaker = mode == 's2s' && !publicVoiceOk;

  final s = _AstSession(
    browser: browser,
    mode: mode,
    source: source,
    target: target,
    speaker: effectiveSpeaker,
    ttsResourceId: ttsResourceId,
    customSpeaker: customSpeaker,
    rate: effectiveRate,
    hotWords: hotWords,
    key: key,
    resourceId: cfg.astResourceId.trim().isEmpty
        ? dbAstDefaultResource
        : cfg.astResourceId.trim(),
  );

  browser.listen(
    (Object? data) {
      if (s.closed) return;
      // 裸 PCM16 二进制帧：直接入上行队列（与 JSON base64 等价，少一次编解码）。
      final pcm = astPcmFrame(data);
      if (pcm != null) {
        s.sendAudio(pcm);
        return;
      }
      if (data is! String) {
        // 奇数长度/超长二进制不能静默丢，否则前端会以为“说了没反应”。
        s.send(<String, dynamic>{
          'type': 'error',
          'message': '不支持的音频帧：需要 JSON 文本或偶数长度的 PCM16 二进制（≤32KB）',
        });
        return;
      }
      Map<String, dynamic> m;
      try {
        m = (jsonDecode(data) as Map)
            .map((Object? k, Object? v) => MapEntry<String, dynamic>('$k', v));
      } catch (_) {
        return;
      }
      final type = '${m['type'] ?? ''}';
      if (type == 'audio') {
        final b64 = '${m['audio'] ?? ''}';
        if (b64.isEmpty) return;
        try {
          s.sendAudio(base64Decode(b64));
        } catch (_) {}
      } else if (type == 'finish' || type == 'stop') {
        s.finish();
        // 官方要求发 FinishSession 后等 SessionFinished；过早掐断会吞掉
        // 最后一句译文/TTS。最多再等 10 秒，正常 152 会立即关闭。
        Future<void>.delayed(const Duration(seconds: 10), () {
          if (!s.closed) unawaited(s.close());
        });
      }
    },
    onDone: () => unawaited(s.close()),
    onError: (_) => unawaited(s.close()),
    cancelOnError: false,
  );

  unawaited(s.start());
  logp('🗣️ 同声传译已启动：$mode $source→$target');
}
