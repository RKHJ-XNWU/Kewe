// 音频真实格式识别回归：扩展名必须跟着文件头走，不能盲信调用参数。
import 'dart:io';

import '../lib/src/audio_format.dart';

var _passed = 0;

void _ok(bool cond, String name) {
  if (!cond) {
    stderr.writeln('FAIL: $name');
    exit(1);
  }
  _passed++;
  print('ok $_passed $name');
}

List<int> _ascii(String s) => s.codeUnits;

void main() {
  final wav = <int>[
    ..._ascii('RIFF'),
    0x24, 0x00, 0x00, 0x00,
    ..._ascii('WAVE'),
    ..._ascii('fmt '),
    0x10, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x01, 0x00,
    0x80, 0xBB, 0x00, 0x00,
    0x00, 0xEE, 0x02, 0x00,
    0x02, 0x00,
    0x10, 0x00,
    ..._ascii('data'),
    0x00, 0x00, 0x00, 0x00,
  ];
  final mp3Id3 = <int>[
    ..._ascii('ID3'),
    0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0xFF, 0xFB, 0x90, 0x64,
  ];
  final mp3Frame = <int>[0xFF, 0xFB, 0x90, 0x64, 0x00, 0x00];
  final ogg = <int>[..._ascii('OggS'), 0x00, 0x02, 0x00, 0x00];
  final aac = <int>[0xFF, 0xF1, 0x50, 0x80, 0x00, 0x1F, 0xFC];

  _ok(audioFormatFromBytes(wav) == 'wav', 'RIFF/WAVE 识别为 wav');
  _ok(audioFormatFromBytes(mp3Id3) == 'mp3', 'ID3 识别为 mp3');
  _ok(audioFormatFromBytes(mp3Frame) == 'mp3', 'MPEG 帧同步识别为 mp3');
  _ok(audioFormatFromBytes(ogg) == 'ogg', 'OggS 识别为 ogg');
  _ok(audioFormatFromBytes(aac) == 'aac', 'ADTS AAC 不被误判为 mp3');
  _ok(audioFormatFromBytes(<int>[1, 2, 3], fallback: 'wav') == 'wav',
      '无法识别时使用 fallback');

  _ok(audioMimeForFormat('wav') == 'audio/wav', 'wav MIME 正确');
  _ok(audioMimeForFormat('mp3') == 'audio/mpeg', 'mp3 MIME 正确');
  _ok(audioExtForMime('audio/wav') == 'wav', 'MIME 反查 wav 扩展名');

  _ok(audioBaseName('我的配音.mp3', 'fallback') == '我的配音',
      '去掉旧 mp3 后缀，避免生成 mp3.wav');
  _ok(audioBaseName('旁白.WAV', 'fallback') == '旁白',
      '大小写扩展名都能去掉');
  _ok(audioBaseName('', 'seed_audio') == 'seed_audio', '空名使用 fallback');

  final dir = Directory.systemTemp.createTempSync('kewe_audio_fmt_');
  try {
    final f = File('${dir.path}/probe.mp3');
    f.writeAsBytesSync(wav);
    _ok(audioFormatOfFileSync(f.path, fallback: 'mp3') == 'wav',
        '文件头优先于 .mp3 扩展名');
  } finally {
    try {
      dir.deleteSync(recursive: true);
    } catch (_) {}
  }

  print('AUDIO_FORMAT_TEST_PASS=$_passed');
}
