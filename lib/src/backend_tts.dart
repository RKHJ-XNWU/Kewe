// ============================================================
// backend_tts.dart —— 后端朗读（页面切后台时 Edge TTS 的替代播放）
//
// 背景：
//   通话/朗读的 Edge TTS 走页面里的 <audio>。页面一进后台，系统会立刻
//   掐掉这个媒体元素，之后再合成也不响，必须切回前台才恢复。
//   这里把「合成 + 播放」都搬到 Termux 侧：
//     · Edge TTS 合成 MP3 → 临时文件
//     · ffplay（优先）或 termux-media-player 播放
//   播放器进程不归浏览器管，锁屏/切 App 都能继续读完。
//
// 约束：
//   · 同一时刻只播一条，新的朗读先停旧的；
//   · 找不到播放器/合成失败如实返回错误码，绝不假装成功；
//   · 临时文件播完即删，不落用户数据目录。
// ============================================================

import 'dart:async';
import 'dart:io';

import 'globals.dart';
import 'tts_edge.dart';

class BackendTtsResult {
  final bool ok;
  final String code;
  final String message;
  const BackendTtsResult(this.ok, this.code, this.message);
}

class BackendTts {
  static Process? _proc;
  static String _file = '';
  static int _seq = 0;
  static bool _mediaPlayer = false;
  static Timer? _cleanupTimer;

  static Future<String?> _which(String bin) async {
    try {
      final r = await Process.run('sh', <String>['-c', 'command -v $bin']);
      final p = '${r.stdout}'.trim();
      return p.isEmpty ? null : p;
    } catch (_) {}
    return null;
  }

  /// 删除临时音频。Android 上播放器/MediaPlayer 可能还持有文件：
  /// 先截断到 0 字节，保证即使 unlink 一时失败也不会继续占磁盘；
  /// 再尝试删除，失败后短延迟重试，仍失败就如实记日志，留给启动清理。
  static Future<void> _removeFile(String path, {bool cleanDir = true}) async {
    if (path.isEmpty) return;
    final f = File(path);
    try {
      if (await f.exists()) {
        try {
          final raf = await f.open(mode: FileMode.write);
          await raf.truncate(0);
          await raf.close();
        } catch (_) {}
        try {
          await f.delete();
        } catch (_) {
          await Future<void>.delayed(const Duration(milliseconds: 120));
          try { await f.delete(); } catch (e) {
            logp('⚠️ 临时朗读文件删除失败（已截断为 0 字节）：$path ($e)');
          }
        }
      }
    } catch (e) {
      logp('⚠️ 临时朗读文件清理异常：$path ($e)');
    }
    if (cleanDir) await _removeEmptyTempDir();
  }

  static Future<void> _removeEmptyTempDirAt(Directory dir) async {
    try {
      if (!await dir.exists()) return;
      if (await dir.list(followLinks: false).isEmpty) await dir.delete();
    } catch (_) {}
  }

  /// 删除当前账号下空的 .tts_tmp；目录本身不能一直留着。
  static Future<void> _removeEmptyTempDir() =>
      _removeEmptyTempDirAt(Directory('$DATA_DIR/.tts_tmp'));

  /// 所有可能落过朗读临时文件的目录：
  /// 旧全局目录、当前账号目录、data/users 下每个账号目录。
  /// 只在启动清理时使用；运行中的 _file 仍按当前账号路径处理。
  static Future<List<Directory>> _allTtsTempDirs() async {
    final paths = <String>{
      '$BASE_DIR/.tts_tmp',
      '$BASE_DIR/data/.tts_tmp',
      '$DATA_DIR/.tts_tmp',
    };
    try {
      final users = Directory('$BASE_DIR/data/users');
      if (await users.exists()) {
        await for (final ent in users.list(followLinks: false)) {
          if (ent is Directory) paths.add('${ent.path}/.tts_tmp');
        }
      }
    } catch (_) {}
    return paths.map((p) => Directory(p)).toList(growable: false);
  }

  /// 清理 .tts_tmp 里的孤儿临时文件。
  /// [all] 为 true 时用于启动阶段（没有正在播放的文件），扫描所有账号并全部删除；
  /// 否则保留当前正在播放的 _file，只删当前账号目录里的其它残留。
  static Future<void> cleanupStale({bool all = false}) async {
    final dirs = all
        ? await _allTtsTempDirs()
        : <Directory>[Directory('$DATA_DIR/.tts_tmp')];
    for (final dir in dirs) {
      if (!await dir.exists()) continue;
      try {
        await for (final ent in dir.list(followLinks: false)) {
          if (ent is! File) continue;
          if (!all && ent.path == _file) continue;
          await _removeFile(ent.path, cleanDir: false);
        }
        await _removeEmptyTempDirAt(dir);
      } catch (e) {
        logp('⚠️ 清理朗读临时目录失败：${dir.path} ($e)');
      }
    }
  }

  /// termux-media-player 的 play 命令会立刻返回，没有播放结束回调；
  /// 按码率保守估算时长后定时删除，避免 .tts_tmp 里留下最后一条朗读。
  static void _scheduleCleanup(String path, int bytes) {
    _cleanupTimer?.cancel();
    // 按 16kbps 保守估算（Edge 常见 48kbps），再加 20 秒余量。
    // 宁可晚删，也不能在 MediaPlayer 还在读文件时提前删掉。
    final secs = (bytes / 2000).ceil() + 20;
    _cleanupTimer = Timer(Duration(seconds: secs.clamp(15, 7200)), () async {
      if (_file != path) return;
      _file = '';
      await _removeFile(path);
    });
  }

  /// 停止当前朗读（用户打断、切回前台、通话结束都要调）。
  static Future<void> stop() async {
    _seq++;
    _cleanupTimer?.cancel();
    _cleanupTimer = null;
    final p = _proc;
    _proc = null;
    if (p != null) {
      try {
        p.kill(ProcessSignal.sigterm);
      } catch (_) {}
      try {
        await p.exitCode.timeout(const Duration(milliseconds: 400));
      } catch (_) {
        try {
          p.kill(ProcessSignal.sigkill);
        } catch (_) {}
      }
    }
    if (_mediaPlayer) {
      _mediaPlayer = false;
      try {
        await Process.run('termux-media-player', const <String>['stop'])
            .timeout(const Duration(seconds: 3));
      } catch (_) {}
    }
    final f = _file;
    _file = '';
    await _removeFile(f);
  }

  /// 合成并播放一段文本。返回的错误码会原样送到前端显示。
  static Future<BackendTtsResult> speak({
    required String text,
    required String voice,
  }) {
    return speakSegments(<BackendTtsSegment>[
      BackendTtsSegment(text: text, voice: voice),
    ]);
  }

  /// 按顺序合成多段文本，每段可用不同音色（用于中/日/英混排）。
  /// 全部合成完再写入一个 mp3，交给同一个播放器连续播放，
  /// 避免逐段启动播放器造成段间停顿或后段被前段 stop 掉。
  static Future<BackendTtsResult> speakSegments(
      List<BackendTtsSegment> segments) async {
    final clean = <BackendTtsSegment>[];
    for (final seg in segments) {
      final t = seg.text.trim();
      if (t.isEmpty) continue;
      clean.add(BackendTtsSegment(text: t, voice: seg.voice.trim()));
      if (clean.length >= 40) break;   // 防御超长队列，避免一次请求卡太久
    }
    if (clean.isEmpty) {
      return const BackendTtsResult(false, 'empty_text', '没有可朗读的文本');
    }
    await stop();
    final id = _seq;

    final bytes = <int>[];
    var okCount = 0;
    var failCount = 0;
    for (final seg in clean) {
      if (id != _seq) {
        return const BackendTtsResult(false, 'cancelled', '朗读已被新的请求取消');
      }
      final buf = <int>[];
      var ok = false;
      try {
        ok = await synthesizeEdgeTts(seg.text, seg.voice, (chunk) async {
          buf.addAll(chunk);
        });
      } catch (e) {
        logp('⚠️ 后端朗读分段合成异常（voice=${seg.voice}）：$e');
      }
      if (id != _seq) {
        return const BackendTtsResult(false, 'cancelled', '朗读已被新的请求取消');
      }
      if (!ok || buf.length < 200) {
        failCount++;
        logp('⚠️ 后端朗读分段失败（${seg.text.length} 字，voice=${seg.voice}），继续后续段');
        continue;
      }
      // Edge 每段都是独立 mp3，各自带 ID3 头；直接首尾相接会让
      // 部分解码器在流中间重置。只剥标签，不重编码、不丢音频帧。
      bytes.addAll(_stripMp3Id3(buf));
      okCount++;
    }
    if (bytes.length < 200) {
      return BackendTtsResult(
          false, 'edge_synthesis_failed', '语音合成失败（${bytes.length} 字节）');
    }
    if (failCount > 0) {
      logp('⚠️ 后端朗读有 $failCount/${clean.length} 段合成失败，已播放其余段');
    }

    final dir = Directory('$DATA_DIR/.tts_tmp');
    try {
      if (!await dir.exists()) await dir.create(recursive: true);
    } catch (_) {}
    final file = File('${dir.path}/tts-$id.mp3');
    try {
      await file.writeAsBytes(bytes, flush: true);
    } catch (e) {
      return BackendTtsResult(false, 'tmp_write_failed', '临时音频写入失败：$e');
    }
    _file = file.path;

    // 1) termux-media-player：走 Android 原生 MediaPlayer，不依赖
    //    PulseAudio，切后台/锁屏不会被 sox/ffplay 的音频连接错误打断。
    final mp = await _which('termux-media-player');
    if (mp != null) {
      try {
        // 先置位再启动：如果另一条朗读在这几毫秒内进来，stop() 才能
        // 及时给 MediaPlayer 发 stop，避免旧朗读和新朗读叠在一起。
        _mediaPlayer = true;
        final r = await Process.run(mp, <String>['play', file.path])
            .timeout(const Duration(seconds: 6));
        if (id != _seq) {
          // 启动期间已经被更新的请求取代：立刻停掉，绝不把旧文本读完。
          _mediaPlayer = false;
          try {
            await Process.run(mp, const <String>['stop'])
                .timeout(const Duration(seconds: 2));
          } catch (_) {}
          await _removeFile(file.path);
          if (_file == file.path) _file = '';
          return const BackendTtsResult(false, 'cancelled', '朗读已被新的请求取消');
        }
        if (r.exitCode == 0) {
          logp('🔊 后端朗读开始（termux-media-player，${bytes.length} 字节，'
              '$okCount 段）');
          _scheduleCleanup(file.path, bytes.length);
          return const BackendTtsResult(true, '', 'termux-media-player');
        }
        _mediaPlayer = false;
        logp('⚠️ termux-media-player 退出码 ${r.exitCode}：${r.stderr}');
      } catch (e) {
        _mediaPlayer = false;
        try {
          await Process.run(mp, const <String>['stop'])
              .timeout(const Duration(seconds: 2));
        } catch (_) {}
        logp('⚠️ 后端朗读 termux-media-player 失败：$e');
      }
    }

    // 2) ffplay：进程可控，能随时打断；但 Termux 下最终走 PulseAudio，
    //    PulseAudio 子进程被系统回收时会报 Connection terminated。
    final ffplay = await _which('ffplay');
    if (ffplay != null) {
      try {
        final p = await Process.start(ffplay, <String>[
          '-hide_banner',
          '-loglevel',
          'error',
          '-nodisp',
          '-autoexit',
          '-i',
          file.path,
        ]);
        _proc = p;
        if (id != _seq) {
          // 启动期间已被新请求取代：杀掉旧播放器，避免两段声音叠加。
          try {
            p.kill(ProcessSignal.sigterm);
          } catch (_) {}
          if (identical(_proc, p)) _proc = null;
          if (_file == file.path) _file = '';
          await _removeFile(file.path);
          return const BackendTtsResult(false, 'cancelled', '朗读已被新的请求取消');
        }
        p.stdout.drain<void>().catchError((_) {});
        p.stderr.drain<void>().catchError((_) {});
        unawaited(p.exitCode.then((_) async {
          if (!identical(_proc, p)) return;
          _proc = null;
          final f = _file;
          _file = '';
          await _removeFile(f);
        }));
        logp('🔊 后端朗读开始（ffplay，${bytes.length} 字节，$okCount 段）');
        return const BackendTtsResult(true, '', 'ffplay');
      } catch (e) {
        logp('⚠️ 后端朗读 ffplay 启动失败：$e');
      }
    }

    await _removeFile(_file);
    _file = '';
    return const BackendTtsResult(false, 'backend_tts_unavailable',
        '没有可用的后端播放器：请执行 pkg install ffmpeg（或安装 Termux:API）');
  }

  /// 去掉 mp3 开头的 ID3v2 标签，只剥标签，不重编码、不丢音频帧。
  static List<int> _stripMp3Id3(List<int> b) {
    if (b.length <= 10) return b;
    if (b[0] != 0x49 || b[1] != 0x44 || b[2] != 0x33) return b; // 'ID3'
    final size = ((b[6] & 0x7f) << 21) |
        ((b[7] & 0x7f) << 14) |
        ((b[8] & 0x7f) << 7) |
        (b[9] & 0x7f);
    final start = 10 + size;
    if (start <= 0 || start >= b.length) return b;
    return b.sublist(start);
  }
}

class BackendTtsSegment {
  final String text;
  final String voice;
  const BackendTtsSegment({required this.text, required this.voice});
}
