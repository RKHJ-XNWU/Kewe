// 后端朗读临时文件清理实测：跨账号 .tts_tmp 必须在启动清理后归零。
// 运行：DSH_BASE=/tmp/kewe_tts_test dart run tool/backend_tts_cleanup_test.dart
import 'dart:io';

import '../lib/src/backend_tts.dart';
import '../lib/src/globals.dart';

var _passed = 0;
void _ok(bool cond, String name) {
  if (!cond) {
    stderr.writeln('FAIL: $name');
    exit(1);
  }
  _passed++;
  print('ok $_passed $name');
}

Future<Directory> _seed(String rel, String file, List<int> bytes) async {
  final d = Directory('${BASE_DIR}/$rel');
  await d.create(recursive: true);
  await File('${d.path}/$file').writeAsBytes(bytes, flush: true);
  return d;
}

void main() async {
  final base = Directory(BASE_DIR);
  if (base.existsSync()) base.deleteSync(recursive: true);
  base.createSync(recursive: true);

  final d1 = await _seed('data/users/u1/.tts_tmp', 'tts-1.mp3', List<int>.filled(4096, 1));
  final d2 = await _seed('data/users/u2/.tts_tmp', 'tts-2.mp3', List<int>.filled(4096, 2));
  final d3 = await _seed('data/.tts_tmp', 'tts-old.mp3', List<int>.filled(1024, 3));
  final d4 = await _seed('.tts_tmp', 'tts-legacy.mp3', List<int>.filled(1024, 4));

  await BackendTts.cleanupStale(all: true);

  _ok(!d1.existsSync(), 'u1 .tts_tmp 已删除');
  _ok(!d2.existsSync(), 'u2 .tts_tmp 已删除');
  _ok(!d3.existsSync(), 'data/.tts_tmp 已删除');
  _ok(!d4.existsSync(), '.tts_tmp 已删除');

  final left = <String>[];
  if (base.existsSync()) {
    for (final e in base.listSync(recursive: true)) {
      if (e.path.contains('.tts_tmp')) left.add(e.path);
    }
  }
  _ok(left.isEmpty, '清理后无任何 .tts_tmp 残留：$left');

  print('BACKEND_TTS_CLEANUP_TEST_PASS=$_passed');
}
