// ============================================================
// android_aaudio.dart —— Android 原生 AAudio 播放（通话后台出声）
//
// 背景：
//   Termux 里的 ffplay / sox 最终都走 PulseAudio。PulseAudio 是独立子进程，
//   Termux 切后台后会被 Android 的 phantom 进程回收 / 音频焦点策略掐断，
//   表现为 sox 播几秒就报：
//     sox_ng: 'default' error writing to audio device:
//     Connection terminated: Operation not permitted
//   之后整通电话只剩字幕。
//
//   这里直接用 NDK 的 AAudio（libaaudio.so）在 Dart 进程内建输出流：
//   · 不依赖 PulseAudio / sox / ffplay，没有额外子进程可被杀；
//   · 24k 单声道 PCM 在进程内重采样到 48k 后写入 AAudio；
//   · 只用非阻塞 write（timeout=0），队列满就丢最旧帧，绝不卡住 WebSocket；
//   · 任何一步失败都如实返回错误，由上层回退到外部播放器。
// ============================================================

import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';

import 'duplex_sink.dart';
import 'globals.dart';

/// 把 24k / 16bit / 单声道 PCM 线性翻倍到 48k（每个采样重复一次）。
/// 纯函数，便于在无 Android 环境做回归。
Uint8List duplexUpsample24kTo48k(Uint8List pcm) {
  final samples = pcm.length ~/ 2;
  if (samples == 0) return Uint8List(0);
  final out = Uint8List(samples * 4);
  for (var i = 0; i < samples; i++) {
    final lo = pcm[i * 2];
    final hi = pcm[i * 2 + 1];
    final o = i * 4;
    out[o] = lo;
    out[o + 1] = hi;
    out[o + 2] = lo;
    out[o + 3] = hi;
  }
  return out;
}

/// libaaudio 的 C 函数表。只在 Android 上加载；加载失败即视为不可用。
class _AaudioApi {
  static _AaudioApi? _instance;

  static _AaudioApi get instance => _instance ??= _AaudioApi._();

  final DynamicLibrary _lib;

  late final int Function(Pointer<Pointer<Void>>) createBuilder;
  late final void Function(Pointer<Void>, int) setDirection;
  late final void Function(Pointer<Void>, int) setSampleRate;
  late final void Function(Pointer<Void>, int) setChannelCount;
  late final void Function(Pointer<Void>, int) setFormat;
  late final void Function(Pointer<Void>, int) setPerformanceMode;
  late final void Function(Pointer<Void>, int) setSharingMode;
  late final void Function(Pointer<Void>, int) setUsage;
  late final void Function(Pointer<Void>, int) setContentType;
  void Function(Pointer<Void>, int)? setBufferCapacityInFrames;
  late final int Function(Pointer<Void>, Pointer<Pointer<Void>>) openStream;
  late final void Function(Pointer<Void>) deleteBuilder;
  late final int Function(Pointer<Void>) requestStart;
  late final int Function(Pointer<Void>) requestStop;
  late final int Function(Pointer<Void>) closeStream;
  late final int Function(Pointer<Void>, Pointer<Uint8>, int, int) write;
  late final int Function(Pointer<Void>) getSampleRate;

  late final Pointer<Void> Function(int) malloc;
  late final void Function(Pointer<Void>) free;

  _AaudioApi._() : _lib = DynamicLibrary.open('libaaudio.so') {
    createBuilder = _lib.lookupFunction<Int32 Function(Pointer<Pointer<Void>>),
        int Function(Pointer<Pointer<Void>>)>('AAudio_createStreamBuilder');
    setDirection = _voidInt('AAudioStreamBuilder_setDirection');
    setSampleRate = _voidInt('AAudioStreamBuilder_setSampleRate');
    setChannelCount = _voidInt('AAudioStreamBuilder_setChannelCount');
    setFormat = _voidInt('AAudioStreamBuilder_setFormat');
    setPerformanceMode = _voidInt('AAudioStreamBuilder_setPerformanceMode');
    setSharingMode = _voidInt('AAudioStreamBuilder_setSharingMode');
    setUsage = _voidInt('AAudioStreamBuilder_setUsage');
    setContentType = _voidInt('AAudioStreamBuilder_setContentType');
    try {
      setBufferCapacityInFrames =
          _voidInt('AAudioStreamBuilder_setBufferCapacityInFrames');
    } catch (_) {
      setBufferCapacityInFrames = null;
    }
    openStream = _lib.lookupFunction<
        Int32 Function(Pointer<Void>, Pointer<Pointer<Void>>),
        int Function(Pointer<Void>,
            Pointer<Pointer<Void>>)>('AAudioStreamBuilder_openStream');
    deleteBuilder = _lib.lookupFunction<Void Function(Pointer<Void>),
        void Function(Pointer<Void>)>('AAudioStreamBuilder_delete');
    requestStart = _lib.lookupFunction<Int32 Function(Pointer<Void>),
        int Function(Pointer<Void>)>('AAudioStream_requestStart');
    requestStop = _lib.lookupFunction<Int32 Function(Pointer<Void>),
        int Function(Pointer<Void>)>('AAudioStream_requestStop');
    closeStream = _lib.lookupFunction<Int32 Function(Pointer<Void>),
        int Function(Pointer<Void>)>('AAudioStream_close');
    write = _lib.lookupFunction<
        Int32 Function(Pointer<Void>, Pointer<Uint8>, Int32, Int64),
        int Function(
            Pointer<Void>, Pointer<Uint8>, int, int)>('AAudioStream_write');
    getSampleRate = _lib.lookupFunction<Int32 Function(Pointer<Void>),
        int Function(Pointer<Void>)>('AAudioStream_getSampleRate');

    final mallocFn = _lookupMalloc();
    malloc = mallocFn.$1;
    free = mallocFn.$2;
  }

  /// libc 的 malloc/free：Android 上优先进程符号表，失败再显式开 libc.so。
  (Pointer<Void> Function(int), void Function(Pointer<Void>)) _lookupMalloc() {
    final libs = <DynamicLibrary>[];
    try {
      libs.add(DynamicLibrary.process());
    } catch (_) {}
    try {
      libs.add(DynamicLibrary.open('libc.so'));
    } catch (_) {}
    for (final lib in libs) {
      try {
        final m = lib.lookupFunction<Pointer<Void> Function(IntPtr),
            Pointer<Void> Function(int)>('malloc');
        final f = lib.lookupFunction<Void Function(Pointer<Void>),
            void Function(Pointer<Void>)>('free');
        return (m, f);
      } catch (_) {}
    }
    throw UnsupportedError('libc malloc/free 不可用');
  }

  void Function(Pointer<Void>, int) _voidInt(String name) =>
      _lib.lookupFunction<Void Function(Pointer<Void>, Int32),
          void Function(Pointer<Void>, int)>(name);
}

/// 进程内 AAudio 播放器；接口与 [DuplexLocalPlayer] 保持一致。
class AaudioPlayer implements DuplexAudioSink {
  AaudioPlayer({required this.tag, this.onExit});

  static const int _outRate = 48000;
  static const int _bytesPerFrame = 2;
  static const int _maxQueuedBytes = _outRate * _bytesPerFrame ~/ 4; // 250ms

  static bool? _supported;

  /// 是否满足使用条件（Android + libaaudio 可加载 + 未用 KEWE_AAUDIO=0 关闭）。
  static bool get supported {
    final cached = _supported;
    if (cached != null) return cached;
    // KEWE_AAUDIO_TEST=1 仅用于 Linux 上用 libaaudio.so 桩验证 FFI 接线。
    final testHook =
        (Platform.environment['KEWE_AAUDIO_TEST'] ?? '').trim() == '1';
    if (!Platform.isAndroid && !testHook) return _supported = false;
    if ((Platform.environment['KEWE_AAUDIO'] ?? '').trim() == '0') {
      return _supported = false;
    }
    try {
      _AaudioApi.instance;
      logp('🔊 AAudio 可用：后台播放走进程内输出（不依赖 PulseAudio）');
      return _supported = true;
    } catch (e) {
      logp('⚠️ AAudio 不可用：$e');
      return _supported = false;
    }
  }

  @override
  final String tag;
  final void Function(String reason)? onExit;

  Pointer<Void> _stream = nullptr;
  Pointer<Uint8> _buf = nullptr;
  int _bufCap = 0;
  bool _ready = false;
  bool _closed = false;
  bool _notified = false;
  int _bytes = 0;
  int _stallWrites = 0;

  final List<Uint8List> _queue = <Uint8List>[];
  int _queuedBytes = 0;

  @override
  String get note => 'aaudio-48k';

  @override
  bool get ready => _ready;

  @override
  int get bytes => _bytes;

  Pointer<T> _alloc<T extends NativeType>(int bytes) =>
      _AaudioApi.instance.malloc(bytes).cast<T>();

  void _release(Pointer<Void> p) {
    if (p != nullptr) _AaudioApi.instance.free(p);
  }

  /// 启动成功返回 null，失败返回可展示的原因（上层会回退外部播放器）。
  @override
  Future<String?> start() async {
    if (_closed) return '已取消';
    if (_ready) return null;
    if (!supported) return 'AAudio 不可用';
    try {
      final api = _AaudioApi.instance;
      final builderOut = _alloc<Pointer<Void>>(sizeOf<Pointer<Void>>());
      if (builderOut == nullptr) return 'AAudio 分配 builder 失败';
      final r = api.createBuilder(builderOut);
      if (r != 0) {
        _release(builderOut.cast<Void>());
        return 'AAudio 创建 builder 失败（code=$r）';
      }
      final builder = builderOut.value;
      _release(builderOut.cast<Void>());
      if (builder == nullptr) return 'AAudio builder 为空';

      api.setDirection(builder, 0); // OUTPUT
      api.setFormat(builder, 1); // PCM_I16
      api.setChannelCount(builder, 1);
      api.setSampleRate(builder, _outRate);
      // NONE 给更大的硬件缓冲，后台/锁屏时更抗抖动；SHARED 不独占设备。
      api.setPerformanceMode(builder, 10);
      api.setSharingMode(builder, 1);
      api.setUsage(builder, 1); // MEDIA
      api.setContentType(builder, 2); // SPEECH
      api.setBufferCapacityInFrames?.call(builder, _outRate ~/ 10); // 100ms

      final streamOut = _alloc<Pointer<Void>>(sizeOf<Pointer<Void>>());
      if (streamOut == nullptr) {
        api.deleteBuilder(builder);
        return 'AAudio 分配 stream 失败';
      }
      final open = api.openStream(builder, streamOut);
      api.deleteBuilder(builder);
      if (open != 0) {
        _release(streamOut.cast<Void>());
        return 'AAudio 打开输出流失败（code=$open）';
      }
      _stream = streamOut.value;
      _release(streamOut.cast<Void>());
      if (_stream == nullptr) return 'AAudio 输出流为空';

      final rate = api.getSampleRate(_stream);
      if (rate != _outRate) {
        await _closeStream();
        return 'AAudio 实际采样率 $rate，不支持 48000';
      }
      final started = api.requestStart(_stream);
      if (started != 0) {
        await _closeStream();
        return 'AAudio 启动失败（code=$started）';
      }
      _ready = true;
      _bytes = 0;
      _stallWrites = 0;
      _queue.clear();
      _queuedBytes = 0;
      return null;
    } catch (e) {
      await _closeStream();
      return 'AAudio 启动异常：$e';
    }
  }

  /// 写入一帧 24k PCM；返回是否接受（队列满会丢最旧帧，不阻塞）。
  @override
  bool feed(Uint8List pcm) {
    if (!_ready || _closed || pcm.isEmpty) return false;
    final out = duplexUpsample24kTo48k(pcm);
    if (out.isEmpty) return false;
    _queue.add(out);
    _queuedBytes += out.length;
    _bytes += pcm.length;
    while (_queuedBytes > _maxQueuedBytes && _queue.length > 1) {
      final dropped = _queue.removeAt(0);
      _queuedBytes -= dropped.length;
    }
    return _drain();
  }

  bool _drain() {
    final api = _AaudioApi.instance;
    while (_queue.isNotEmpty) {
      final chunk = _queue.first;
      final frames = chunk.length ~/ _bytesPerFrame;
      if (frames <= 0) {
        _queue.removeAt(0);
        _queuedBytes -= chunk.length;
        continue;
      }
      _ensureBuf(chunk.length);
      if (_buf == nullptr) {
        _fail('AAudio 缓冲区分配失败');
        return false;
      }
      _buf.asTypedList(chunk.length).setAll(0, chunk);
      var done = 0;
      while (done < frames) {
        final n =
            api.write(_stream, _buf + done * _bytesPerFrame, frames - done, 0);
        if (n > 0) {
          done += n;
          _stallWrites = 0;
          continue;
        }
        // WOULD_BLOCK / 刚 requestStart 尚未进入 STARTED：都不是致命错误，
        // 留到下一次 feed 继续写；连续 2 秒一点都写不进去才判失败。
        if (n == 0 || n == -884 || n == -895) {
          _stallWrites++;
          if (_stallWrites > 100) {
            _fail('AAudio 连续 2 秒无可用输出（code=$n）');
            return false;
          }
          break;
        }
        _fail('AAudio 写入失败（code=$n）');
        return false;
      }
      if (done <= 0) break;
      if (done >= frames) {
        _queue.removeAt(0);
        _queuedBytes -= chunk.length;
      } else {
        final rest = Uint8List.fromList(chunk.sublist(done * _bytesPerFrame));
        _queue[0] = rest;
        _queuedBytes -= chunk.length - rest.length;
        break;
      }
    }
    return true;
  }

  void _ensureBuf(int bytes) {
    if (_bufCap >= bytes && _buf != nullptr) return;
    _release(_buf.cast<Void>());
    _buf = _alloc<Uint8>(bytes);
    _bufCap = _buf == nullptr ? 0 : bytes;
  }

  void _fail(String reason) {
    if (!_ready || _notified) return;
    _ready = false;
    _notified = true;
    logp('🔇 $reason');
    try {
      onExit?.call(reason);
    } catch (_) {}
  }

  Future<void> _closeStream() async {
    final s = _stream;
    _stream = nullptr;
    if (s == nullptr) return;
    final api = _AaudioApi.instance;
    try {
      api.requestStop(s);
    } catch (_) {}
    try {
      api.closeStream(s);
    } catch (_) {}
  }

  @override
  Future<void> stop() async {
    if (_closed) return;
    _closed = true;
    _ready = false;
    _queue.clear();
    _queuedBytes = 0;
    await _closeStream();
    _release(_buf.cast<Void>());
    _buf = nullptr;
    _bufCap = 0;
  }
}
