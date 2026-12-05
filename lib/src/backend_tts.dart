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

  static Future<String?> _which(String bin) async {
    try {
      final r = await Process.run('sh', <String>['-c', 'command -v $bin']);
      final p = '${r.stdout}'.trim();
      return p.isEmpty ? null : p;
    } catch (_) {}
    return null;
  }

  static Future<void> _removeFile(String path) async {
    if (path.isEmpty) return;
    try {
      final f = File(path);
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }

  /// 停止当前朗读（用户打断、切回前台、通话结束都要调）。
  static Future<void> stop() async {
    _seq++;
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
  }) async {
    final t = text.trim();
    if (t.isEmpty) {
      return const BackendTtsResult(false, 'empty_text', '没有可朗读的文本');
    }
    await stop();
    final id = _seq;

    final bytes = <int>[];
    bool ok;
    try {
      ok = await synthesizeEdgeTts(t, voice, (chunk) async {
        bytes.addAll(chunk);
      });
    } catch (e) {
      return BackendTtsResult(false, 'edge_synthesis_failed', '语音合成异常：$e');
    }
    if (id != _seq) {
      return const BackendTtsResult(false, 'cancelled', '朗读已被新的请求取消');
    }
    if (!ok || bytes.length < 200) {
      return BackendTtsResult(
          false, 'edge_synthesis_failed', '语音合成失败（${bytes.length} 字节）');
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
          logp('🔊 后端朗读开始（termux-media-player，${bytes.length} 字节）');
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
        logp('🔊 后端朗读开始（ffplay，${bytes.length} 字节）');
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
}
