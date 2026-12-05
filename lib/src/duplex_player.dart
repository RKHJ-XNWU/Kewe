// ============================================================
// duplex_player.dart —— 通话后台本地播放（Termux 侧）
//
// 背景：
//   浏览器页面切后台 / 锁屏后，AudioContext 会被系统挂起甚至冻结，
//   页面内播放拿不到任何后台保证（静音锚点也是数字静音，不算“正在发声”）。
//   这里把上游 24k PCM 直接灌给本机播放器（ffplay / sox play），
//   锁屏、切 App、息屏都能继续出声；浏览器回到前台再把播放权交还。
//
// 约束：
//   · 同一时刻只允许一路通话占用本地播放器，避免两路声音叠在一起；
//   · 找不到播放器 / 播放器退出时如实上报，绝不静默假装成功；
//   · 不伪造任何音频：只转发上游真实 PCM。
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'android_aaudio.dart';
import 'duplex_sink.dart';
import 'globals.dart';

/// 与上游输出格式一致：24kHz / 16bit / 单声道
const int duplexPcmRate = 24000;

/// 给 ffplay 的流式 WAV 头：24kHz / 16bit / 单声道。
///
/// Termux 的 ffplay 不支持 `-ac`（部分版本连 `-ar` 也没有），
/// 直接把裸 PCM 用 `-f s16le -ar 24000 -ac 1` 喂进去会在启动时
/// 报 `Option not found` 并退出。WAV 头把采样率/声道/位深写进流里，
/// ffplay 只需要 `-f wav -`，不再依赖这些命令行选项。
/// 数据长度写成 0xFFFFFFFF 表示未知，播放到 stdin EOF 自然结束。
Uint8List duplexWavHeader24kMono() {
  final h = ByteData(44);
  void ascii(int off, String s) {
    for (var i = 0; i < s.length; i++) {
      h.setUint8(off + i, s.codeUnitAt(i));
    }
  }

  ascii(0, 'RIFF');
  h.setUint32(4, 0xFFFFFFFF, Endian.little);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  h.setUint32(16, 16, Endian.little); // fmt chunk size
  h.setUint16(20, 1, Endian.little); // PCM
  h.setUint16(22, 1, Endian.little); // mono
  h.setUint32(24, duplexPcmRate, Endian.little);
  h.setUint32(28, duplexPcmRate * 2, Endian.little); // byte rate
  h.setUint16(32, 2, Endian.little); // block align
  h.setUint16(34, 16, Endian.little); // bits per sample
  ascii(36, 'data');
  h.setUint32(40, 0xFFFFFFFF, Endian.little); // unknown/streaming
  return h.buffer.asUint8List();
}

/// 对 24k/16bit/单声道 PCM 做数字增益 + 与前台一致的限峰。
/// 外部播放器（ffplay/sox）本身没有 KewePcm 的 1.35 增益，这里补齐。
Uint8List duplexApplyGain24k(Uint8List pcm, double gain) {
  if (gain == 1.0 || pcm.length < 2) return pcm;
  final out = Uint8List(pcm.length);
  for (var i = 0; i + 1 < pcm.length; i += 2) {
    final lo = pcm[i];
    final hi = pcm[i + 1];
    var v = lo | (hi << 8);
    if (v >= 0x8000) v -= 0x10000;
    final g = v * gain;
    final a = g.abs();
    final limited = a <= 24576 ? a : 24576 + (a - 24576) / 20;
    final iv = limited >= 32767 ? 32767 : limited.round();
    v = g < 0 ? -iv : iv;
    out[i] = v & 0xFF;
    out[i + 1] = (v >> 8) & 0xFF;
  }
  return out;
}

/// 通话 PCM 的响度补偿：先按当前块峰值自适应，再叠加调用方增益。
/// 上游模型人声经常只有 -20dBFS 左右，固定 1.0/1.35 听起来非常小；
/// 这里把峰值拉到约 -1dBFS（最高 4 倍），并用后面的软限峰防止削波。
Uint8List duplexBoost24k(Uint8List pcm, double gain) {
  if (pcm.length < 2) return pcm;
  var peak = 0;
  for (var i = 0; i + 1 < pcm.length; i += 2) {
    var v = pcm[i] | (pcm[i + 1] << 8);
    if (v >= 0x8000) v -= 0x10000;
    final a = v.abs();
    if (a > peak) peak = a;
  }
  if (peak < 32) return pcm;   // 纯静音/底噪，不放大
  const targetPeak = 30146;    // 约 0.92 FS
  // 只有语音通话（gain>=2）才启用自适应；视频链路保持 1.35 的既有响度，
  // 避免把视频 TTS/环境声也一起推爆。
  final auto = gain >= 2.0 ? targetPeak / peak : 1.0;
  var g = gain > auto ? gain : auto;
  if (g > 6.0) g = 6.0;
  if (g <= 1.01) return pcm;
  return duplexApplyGain24k(pcm, g);
}

/// 本地播放队列上限：约 10 秒音频。超过就丢帧，宁可断一下也不让内存涨。
const int duplexMaxQueuedBytes = 512 * 1024;

/// 一条可执行的播放器命令
class DuplexPlayerSpec {
  final String exe;
  final List<String> args;
  final String note;
  const DuplexPlayerSpec(this.exe, this.args, this.note);
}

/// 播放权申请结果（ok=false 时 code/message 会原样送到前端显示）
class DuplexPlaybackResult {
  final bool ok;
  final String code;
  final String message;
  const DuplexPlaybackResult(this.ok, this.code, this.message);
}

Future<String?> _whichBinary(String bin) async {
  try {
    final r = await Process.run('sh', <String>['-c', 'command -v $bin']);
    final p = '${r.stdout}'.trim();
    return p.isEmpty ? null : p;
  } catch (_) {
    return null;
  }
}

/// 探测可用播放器：环境变量 KEWE_CALL_PLAYER 优先，其次 ffplay、sox play。
/// 环境变量里用 @RATE@ 占位采样率，例如：
///   export KEWE_CALL_PLAYER="mpv --no-video --demuxer=rawaudio \
///     --demuxer-rawaudio-format=s16le --demuxer-rawaudio-rate=@RATE@ \
///     --demuxer-rawaudio-channels=1 -"
Future<DuplexPlayerSpec?> resolveDuplexPlayer({
  Future<String?> Function(String bin)? which,
  String? override,
}) async {
  final probe = which ?? _whichBinary;
  final env =
      (override ?? Platform.environment['KEWE_CALL_PLAYER'] ?? '').trim();
  if (env.isNotEmpty) {
    final parts = env.split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    if (parts.isNotEmpty) {
      final exe = parts.removeAt(0);
      final args =
          parts.map((a) => a.replaceAll('@RATE@', '$duplexPcmRate')).toList();
      return DuplexPlayerSpec(exe, args, '自定义:$exe');
    }
  }
  final ffplay = await probe('ffplay');
  if (ffplay != null && ffplay.isNotEmpty) {
    return DuplexPlayerSpec(
        ffplay,
        <String>[
          '-hide_banner',
          '-loglevel',
          'error',
          '-nodisp',
          '-autoexit',
          '-fflags',
          'nobuffer',
          '-infbuf',
          // Termux 的 ffplay 不认 -ac/-ar；采样率与声道写进 WAV 头，
          // 这里只告诉它按 WAV 解，避免启动即报 Option not found。
          '-f',
          'wav',
          // 不要用裸 '-'：Termux 的 ffplay 会把它解析成 fd: 并报
          // Failed to open file 'fd:'。pipe:0 明确指向标准输入。
          'pipe:0',
        ],
        'ffplay');
  }
  final play = await probe('play');
  if (play != null && play.isNotEmpty) {
    return DuplexPlayerSpec(
        play,
        <String>[
          '-q',
          '-t',
          'raw',
          '-r',
          '$duplexPcmRate',
          '-e',
          'signed-integer',
          '-b',
          '16',
          '-c',
          '1',
          '-',
        ],
        'sox-play');
  }
  final sox = await probe('sox');
  if (sox != null && sox.isNotEmpty) {
    return DuplexPlayerSpec(
        sox,
        <String>[
          '-q',
          '-t',
          'raw',
          '-r',
          '$duplexPcmRate',
          '-e',
          'signed-integer',
          '-b',
          '16',
          '-c',
          '1',
          '-',
          '-d',
        ],
        'sox');
  }
  return null;
}

/// 从下行 JSON 里取音频增量（base64）。非音频帧返回 null。
/// 兼容 1.2.6.1 的 response.output_audio.delta 与 1.3.0.0 的 response.audio.delta。
String? duplexAudioDeltaB64(String raw) {
  if (raw.length < 24) return null;
  if (!raw.contains('output_audio.delta') &&
      !raw.contains('response.audio.delta')) {
    return null;
  }
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return null;
    final t = '${decoded['type']}';
    if (t != 'response.output_audio.delta' && t != 'response.audio.delta') {
      return null;
    }
    final d = decoded['delta'] ?? decoded['audio'];
    if (d is String && d.isNotEmpty) return d;
  } catch (_) {}
  return null;
}

/// 浏览器 → 服务端的播放交接指令；不是该指令返回 null。
Map<String, dynamic>? duplexPlaybackControl(String raw) {
  if (raw.length < 16 || !raw.contains('kewe.playback')) return null;
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return null;
    if ('${decoded['type']}' != 'kewe.playback') return null;
    return decoded.map((k, v) => MapEntry('$k', v));
  } catch (_) {}
  return null;
}

/// 浏览器 → 服务端的后台朗读指令；不是该指令返回 null。
Map<String, dynamic>? duplexTtsControl(String raw) {
  if (raw.length < 12 || !raw.contains('kewe.tts')) return null;
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return null;
    if ('${decoded['type']}' != 'kewe.tts') return null;
    return decoded.map((k, v) => MapEntry('$k', v));
  } catch (_) {}
  return null;
}

/// 一个本地播放器进程：启动 → 灌 PCM → 停止。
class DuplexLocalPlayer implements DuplexAudioSink {
  DuplexLocalPlayer({
    required this.tag,
    required this.spec,
    this.onExit,
    this.gain = 1.0,
  });

  @override
  final String tag;
  final DuplexPlayerSpec spec;
  final void Function(String reason)? onExit;
  final double gain;

  Process? _proc;
  IOSink? _sink;
  bool _ready = false;
  bool _disposed = false;
  int _queued = 0;
  int _bytes = 0;
  int _dropped = 0;
  String _lastErr = '';

  @override
  String get note => spec.note;

  @override
  bool get ready => _ready;

  @override
  int get bytes => _bytes;

  int get dropped => _dropped;

  /// 启动成功返回 null，失败返回可展示的错误原因。
  @override
  Future<String?> start() async {
    if (_disposed) return '已取消';
    if (_ready) return null;
    Process p;
    try {
      p = await Process.start(spec.exe, spec.args, runInShell: false);
    } catch (e) {
      _lastErr = '$e';
      return '本地播放器启动失败（${spec.exe}）：$e';
    }
    // 启动期间可能已经被 disable（切回前台）：绝不能留下孤儿进程
    if (_disposed) {
      try {
        p.kill(ProcessSignal.sigkill);
      } catch (_) {}
      return '已取消';
    }
    _proc = p;
    _sink = p.stdin;
    // ffplay 按 WAV 解码：先把 44 字节头写进去，后面的裸 PCM 才能被正确
    // 识别为 24k/16bit/单声道。头不计入 bytes，统计仍只算真实音频。
    if (spec.note == 'ffplay') {
      try {
        _sink!.add(duplexWavHeader24kMono());
        unawaited(_sink!.flush().catchError((_) {}));
      } catch (_) {}
    }
    _ready = true;
    _bytes = 0;
    _dropped = 0;
    _queued = 0;
    unawaited(p.stdout.drain<void>().catchError((_) {}));
    p.stderr.transform(utf8.decoder).listen((s) {
      final t = s.trim();
      if (t.isEmpty) return;
      _lastErr = t.length > 300 ? t.substring(t.length - 300) : t;
    }, onError: (_) {});
    unawaited(p.exitCode.then((code) {
      if (!identical(_proc, p)) return; // 主动 stop，不算异常
      _ready = false;
      _proc = null;
      _sink = null;
      final detail = _lastErr.isEmpty ? '' : '：$_lastErr';
      logp('🔇 本地播放器意外退出（code=$code$detail）');
      try {
        onExit?.call('本地播放器退出（code=$code$detail）');
      } catch (_) {}
    }));
    // 找不到音频设备/参数错误时进程会立刻退出，等一小会儿确认
    final early = await p.exitCode.timeout(
      const Duration(milliseconds: 300),
      onTimeout: () => -999,
    );
    if (early != -999) {
      _ready = false;
      _proc = null;
      _sink = null;
      final detail = _lastErr.isEmpty ? '' : '：$_lastErr';
      return '本地播放器启动后立即退出（code=$early$detail）';
    }
    return null;
  }

  /// 写入一帧 PCM；未就绪或积压过多返回 false（不阻塞调用方）。
  @override
  bool feed(Uint8List pcm) {
    final s = _sink;
    if (!_ready || s == null || pcm.isEmpty) return false;
    if (_queued > duplexMaxQueuedBytes) {
      _dropped++;
      return false;
    }
    try {
      final data = duplexBoost24k(pcm, gain);
      s.add(data);
      _bytes += data.length;
      _queued += data.length;
      final n = data.length;
      void done(Object? _) {
        _queued -= n;
        if (_queued < 0) _queued = 0;
      }

      unawaited(s.flush().then(done).catchError(done));
      return true;
    } catch (e) {
      _lastErr = '$e';
      _ready = false;
      return false;
    }
  }

  @override
  Future<void> stop() async {
    _disposed = true;
    final p = _proc;
    final s = _sink;
    _proc = null;
    _sink = null;
    _ready = false;
    _queued = 0;
    if (s != null) {
      try {
        await s.close();
      } catch (_) {}
    }
    if (p == null) return;
    try {
      p.kill(ProcessSignal.sigterm);
    } catch (_) {}
    final code = await p.exitCode.timeout(const Duration(milliseconds: 400),
        onTimeout: () {
      try {
        p.kill(ProcessSignal.sigkill);
      } catch (_) {}
      return -1;
    }).catchError((_) => -1);
    logp('🔇 本地播放器已停止（code=$code，共 $bytes 字节'
        '${_dropped > 0 ? '，丢弃 $_dropped 帧' : ''}）');
  }
}

/// 全局单例：同一时刻只允许一路通话占用本地播放器。
class DuplexLocalAudio {
  static DuplexAudioSink? _player;
  static String _tag = '';
  static bool _enabling = false;

  /// 当前「希望」本地播放的 tag。enable/disable 都以它为准：
  /// 启动是异步的，只有它能在启动途中表达「已经切回前台了」。
  static String _wanted = '';

  static bool isActiveFor(String tag) =>
      _player != null && _tag == tag && _player!.ready && _wanted == tag;

  /// 优先进程内 AAudio（不依赖 PulseAudio），失败/不可用时回退外部播放器。
  static Future<DuplexAudioSink?> _createSink(
    String tag,
    void Function(String reason)? onExit, {
    double gain = 4.0,
  }) async {
    final custom = (Platform.environment['KEWE_CALL_PLAYER'] ?? '').trim();
    if (custom.isNotEmpty) {
      logp('⚠️ 已设置 KEWE_CALL_PLAYER，后台播放跳过 AAudio：$custom');
    }
    // 先探测外部播放器：ffplay 走 SDL/OpenSL ES，不依赖 PulseAudio，
    // 后台存活比 sox 稳；有 ffplay 时不再让 AAudio 抢优先。
    final spec = await resolveDuplexPlayer();
    if (spec != null && (custom.isNotEmpty || spec.note == 'ffplay')) {
      return DuplexLocalPlayer(
          tag: tag, spec: spec, onExit: onExit, gain: gain);
    }
    if (custom.isEmpty && AaudioPlayer.supported) {
      final native = AaudioPlayer(tag: tag, onExit: onExit, gain: gain);
      final err = await native.start();
      if (err == null) return native;
      logp('⚠️ AAudio 启动失败，回退外部播放器：$err');
      await native.stop();
    }
    if (spec == null) return null;
    return DuplexLocalPlayer(tag: tag, spec: spec, onExit: onExit, gain: gain);
  }

  static Future<DuplexPlaybackResult> enable(
    String tag, {
    void Function(String reason)? onExit,
    double gain = 4.0,
  }) async {
    if ((Platform.environment['KEWE_LOCAL_PLAYER'] ?? '').trim() == '0') {
      return const DuplexPlaybackResult(
          false, 'local_playback_disabled', '后台本地播放已被 KEWE_LOCAL_PLAYER=0 关闭');
    }
    // 另一路正在启动：等它落定再判断，避免把「忙」当失败报给用户
    if (_enabling) {
      for (var i = 0; i < 60 && _enabling; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
      if (_enabling) {
        return const DuplexPlaybackResult(
            false, 'local_playback_busy', '本地播放器正在被另一路通话启动');
      }
      if (isActiveFor(tag)) {
        return DuplexPlaybackResult(true, '', _player!.note);
      }
    }
    if (_player != null && _tag != tag && _player!.ready && _wanted == _tag) {
      return const DuplexPlaybackResult(
          false, 'local_playback_busy', '本地播放器已被另一路通话占用');
    }
    _enabling = true;
    _wanted = tag;
    try {
      var p = _player;
      if (p == null || _tag != tag) {
        // 上一个占用者即使已经「不想播」也要收干净，避免换主时留下进程
        final old = _player;
        if (old != null && old.tag != tag) {
          _player = null;
          _tag = '';
          await old.stop();
        }
        final sink = await _createSink(tag, onExit, gain: gain);
        if (_wanted != tag) {
          if (sink != null) await sink.stop();
          return const DuplexPlaybackResult(
              false, 'local_playback_cancelled', '后台播放已取消');
        }
        if (sink == null) {
          _wanted = '';
          return const DuplexPlaybackResult(false, 'local_playback_unavailable',
              '未找到本地播放器：请在 Termux 执行 pkg install ffmpeg（或 pkg install sox）');
        }
        p = sink;
        _player = p;
        _tag = tag;
      }
      if (p.ready) {
        return DuplexPlaybackResult(true, '', p.note);
      }
      final err = await p.start();
      // 启动期间被切回前台/换主：收掉刚拉起的进程，绝不留孤儿
      if (!identical(_player, p) || _wanted != tag) {
        await p.stop();
        if (identical(_player, p)) {
          _player = null;
          _tag = '';
        }
        return const DuplexPlaybackResult(
            false, 'local_playback_cancelled', '后台播放已取消');
      }
      if (err != null) {
        await p.stop();
        if (identical(_player, p)) {
          _player = null;
          _tag = '';
        }
        _wanted = '';
        return DuplexPlaybackResult(false, 'local_playback_unavailable', err);
      }
      logp('🔊 本地播放器已启动（${p.note}，owner=$tag）');
      return DuplexPlaybackResult(true, '', p.note);
    } finally {
      _enabling = false;
    }
  }

  static Future<void> disable(String tag) async {
    if (_wanted == tag) _wanted = '';
    final p = _player;
    if (p == null || _tag != tag) return;
    _player = null;
    _tag = '';
    await p.stop();
  }

  static bool feed(String tag, Uint8List pcm) {
    final p = _player;
    if (p == null || _tag != tag || !p.ready) return false;
    return p.feed(pcm);
  }
}

/// 每条通话连接持有一个会话：绑定自身 tag，避免两路通话互相抢播放器。
class DuplexLocalAudioSession {
  DuplexLocalAudioSession({
    required this.tag,
    required this.notify,
    this.gain = 4.0,
  });

  final String tag;

  /// 仅 AAudio 使用的数字增益；默认 1.0，视频通话传 1.35 对齐前台。
  final double gain;

  /// 播放器异常退出时通知上层（上层负责告知浏览器并交还播放权）
  final void Function(String reason) notify;

  bool get active => DuplexLocalAudio.isActiveFor(tag);

  Future<DuplexPlaybackResult> enable() =>
      DuplexLocalAudio.enable(tag, onExit: notify, gain: gain);

  Future<void> disable() => DuplexLocalAudio.disable(tag);

  /// 写入一帧 base64 PCM；非本地播放状态或解码失败返回 false。
  bool feedBase64(String b64) {
    if (!active) return false;
    try {
      return DuplexLocalAudio.feed(tag, base64Decode(b64));
    } catch (_) {
      return false;
    }
  }
}
