// 音频成品落盘命名实测：WAV 内容即使调用方仍传 .mp3 名字，也必须落成 .wav。
// 运行：DSH_BASE=/tmp/kewe_audio_blob_test dart run tool/save_db_blob_audio_test.dart
import 'dart:io';

import '../lib/src/doubao.dart';
import '../lib/src/files.dart';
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

void main() {
  final base = Directory(BASE_DIR);
  if (base.existsSync()) base.deleteSync(recursive: true);
  base.createSync(recursive: true);

  final wav = <int>[
    ...'RIFF'.codeUnits,
    0x24, 0x00, 0x00, 0x00,
    ...'WAVE'.codeUnits,
    ...'fmt '.codeUnits,
    0x10, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x01, 0x00,
    0x44, 0xAC, 0x00, 0x00,
    0x88, 0x58, 0x01, 0x00,
    0x02, 0x00, 0x10, 0x00,
    ...'data'.codeUnits,
    0x00, 0x00, 0x00, 0x00,
  ];

  final meta = saveDbBlob(wav, '旧名字.mp3', 'audio/wav', 'audio',
      source: 'test', prompt: 'naming');
  _ok(meta != null, 'saveDbBlob 返回元数据');
  _ok(meta!.name.endsWith('.wav'), '文件名改成 .wav：${meta.name}');
  _ok(meta.mimeType == 'audio/wav', 'MIME 是 audio/wav');
  final f = File('$DSFilesBlobDir/${meta.relPath}');
  _ok(f.existsSync(), '文件已落盘');
  _ok(f.readAsBytesSync().take(4).join(',') == wav.take(4).join(','),
      '文件内容仍是原始 WAV，未被转码');

  print('SAVE_DB_BLOB_AUDIO_TEST_PASS=$_passed');
}
