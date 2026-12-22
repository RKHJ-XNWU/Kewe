import 'dart:typed_data';

import '../lib/src/audio_format.dart';
import '../lib/src/video_ref_format.dart';

void _expect(bool condition, String message) {
  if (!condition) throw StateError(message);
}

List<int> _b(List<int> head, [int size = 64]) {
  final out = List<int>.filled(size, 0);
  for (var i = 0; i < head.length && i < out.length; i++) {
    out[i] = head[i];
  }
  return out;
}

List<int> _png(int w, int h) {
  final b = _b(<int>[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // signature
    0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, // IHDR
    (w >> 24) & 0xFF, (w >> 16) & 0xFF, (w >> 8) & 0xFF, w & 0xFF,
    (h >> 24) & 0xFF, (h >> 16) & 0xFF, (h >> 8) & 0xFF, h & 0xFF,
  ]);
  return b;
}

List<int> _jpeg(int w, int h) {
  return _b(<int>[
    0xFF, 0xD8, // SOI
    0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00, // APP0 (empty)
    0xFF, 0xC0, 0x00, 0x11, 0x08, // SOF0: len=17, precision=8
    (h >> 8) & 0xFF, h & 0xFF,
    (w >> 8) & 0xFF, w & 0xFF,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ], 48);
}

List<int> _gif(int w, int h) => _b(<int>[
      ...'GIF89a'.codeUnits,
      w & 0xFF, (w >> 8) & 0xFF, h & 0xFF, (h >> 8) & 0xFF,
    ], 24);

List<int> _bmp(int w, int h) {
  final b = List<int>.filled(54, 0);
  b[0] = 0x42;
  b[1] = 0x4D; // BM
  b[14] = 40; // BITMAPINFOHEADER size
  final ww = w >= 0 ? w : w + 0x100000000;
  final hh = h >= 0 ? h : h + 0x100000000;
  for (var i = 0; i < 4; i++) {
    b[18 + i] = (ww >> (8 * i)) & 0xFF;
    b[22 + i] = (hh >> (8 * i)) & 0xFF;
  }
  return b;
}

List<int> _webpVp8x(int w, int h) {
  final b = List<int>.filled(40, 0);
  final hdr = 'RIFF'.codeUnits + <int>[0, 0, 0, 0] + 'WEBP'.codeUnits +
      'VP8X'.codeUnits;
  for (var i = 0; i < hdr.length; i++) {
    b[i] = hdr[i];
  }
  final w1 = w - 1;
  final h1 = h - 1;
  b[24] = w1 & 0xFF;
  b[25] = (w1 >> 8) & 0xFF;
  b[26] = (w1 >> 16) & 0xFF;
  b[27] = h1 & 0xFF;
  b[28] = (h1 >> 8) & 0xFF;
  b[29] = (h1 >> 16) & 0xFF;
  return b;
}

List<int> _tiff(int w, int h) {
  // 小端 II*\0，IFD 偏移 8，两个 LONG 类型条目（256 宽 / 257 高）
  final b = List<int>.filled(8 + 2 + 24 + 4, 0);
  b[0] = 0x49;
  b[1] = 0x49;
  b[2] = 0x2A;
  b[3] = 0x00;
  b[4] = 8;
  // count = 2
  b[8] = 2;
  void entry(int idx, int tag, int value) {
    final e = 10 + idx * 12;
    b[e] = tag & 0xFF;
    b[e + 1] = (tag >> 8) & 0xFF;
    b[e + 2] = 4; // LONG
    b[e + 3] = 0;
    b[e + 4] = 1; // count 1
    for (var i = 0; i < 4; i++) {
      b[e + 8 + i] = (value >> (8 * i)) & 0xFF;
    }
  }

  entry(0, 256, w);
  entry(1, 257, h);
  return b;
}

List<int> _heic(String brand, int w, int h) {
  final ftyp = <int>[
    0, 0, 0, 24, ...'ftyp'.codeUnits, ...brand.padRight(4).substring(0, 4).codeUnits,
    0, 0, 0, 0, ...'mif1'.codeUnits, ...'heic'.codeUnits,
  ];
  final ispe = <int>[
    0, 0, 0, 20, ...'ispe'.codeUnits, 0, 0, 0, 0,
    (w >> 24) & 0xFF, (w >> 16) & 0xFF, (w >> 8) & 0xFF, w & 0xFF,
    (h >> 24) & 0xFF, (h >> 16) & 0xFF, (h >> 8) & 0xFF, h & 0xFF,
  ];
  return <int>[...ftyp, ...ispe];
}

List<int> _wav({int byteRate = 88200, int dataBytes = 176400}) {
  final b = <int>[];
  void u16le(int v) => b.addAll(<int>[v & 0xFF, (v >> 8) & 0xFF]);
  void u32le(int v) => b.addAll(<int>[
        v & 0xFF,
        (v >> 8) & 0xFF,
        (v >> 16) & 0xFF,
        (v >> 24) & 0xFF,
      ]);
  b.addAll('RIFF'.codeUnits);
  u32le(36 + dataBytes);
  b.addAll('WAVE'.codeUnits);
  b.addAll('fmt '.codeUnits);
  u32le(16);
  u16le(1); // PCM
  u16le(1); // channels
  u32le(44100); // sample rate
  u32le(byteRate);
  u16le(2);
  u16le(16);
  b.addAll('data'.codeUnits);
  u32le(dataBytes);
  b.addAll(List<int>.filled(dataBytes, 0));
  return b;
}

List<int> _mp3({int frames = 100}) {
  // MPEG1 Layer III, 128kbps, 44100Hz, no padding → 帧长 417 字节，1152 采样/帧
  final b = <int>[];
  for (var i = 0; i < frames; i++) {
    b.addAll(<int>[0xFF, 0xFB, 0x90, 0x00]);
    b.addAll(List<int>.filled(413, 0));
  }
  return b;
}

void main() {
  // ---- 图片格式识别 ----
  _expect(sniffVideoRefImageFormat(_png(1024, 768)) == 'png', 'png sniff');
  _expect(sniffVideoRefImageFormat(_jpeg(1920, 1080)) == 'jpeg', 'jpeg sniff');
  _expect(sniffVideoRefImageFormat(_gif(500, 400)) == 'gif', 'gif sniff');
  _expect(sniffVideoRefImageFormat(_bmp(640, 480)) == 'bmp', 'bmp sniff');
  _expect(sniffVideoRefImageFormat(_webpVp8x(1000, 800)) == 'webp',
      'webp sniff');
  _expect(sniffVideoRefImageFormat(_tiff(800, 600)) == 'tiff', 'tiff sniff');
  _expect(sniffVideoRefImageFormat(_heic('heic', 1200, 900)) == 'heic',
      'heic sniff');
  _expect(sniffVideoRefImageFormat(_heic('mif1', 1200, 900)) == 'heif',
      'heif sniff');
  _expect(sniffVideoRefImageFormat('GIF89a'.codeUnits) == 'gif',
      'short gif is still gif');
  _expect(sniffVideoRefImageFormat(<int>[0, 1, 2, 3, 4, 5, 6, 7]) == '',
      'unknown image');
  _expect(sniffVideoRefImageFormat('RIFF....AVI '.codeUnits) == '',
      'avi is not an image');

  // ---- 图片宽高 ----
  _expect(readVideoRefImageSize('png', _png(1024, 768)) ==
      (width: 1024, height: 768), 'png size');
  _expect(readVideoRefImageSize('jpeg', _jpeg(1920, 1080)) ==
      (width: 1920, height: 1080), 'jpeg size');
  _expect(readVideoRefImageSize('gif', _gif(500, 400)) ==
      (width: 500, height: 400), 'gif size');
  _expect(readVideoRefImageSize('bmp', _bmp(640, 480)) ==
      (width: 640, height: 480), 'bmp size');
  _expect(readVideoRefImageSize('bmp', _bmp(640, -480)) ==
      (width: 640, height: 480), 'bmp top-down height abs');
  _expect(readVideoRefImageSize('webp', _webpVp8x(1000, 800)) ==
      (width: 1000, height: 800), 'webp vp8x size');
  _expect(readVideoRefImageSize('tiff', _tiff(800, 600)) ==
      (width: 800, height: 600), 'tiff size');
  _expect(readVideoRefImageSize('heic', _heic('heic', 1200, 900)) ==
      (width: 1200, height: 900), 'heic size');

  // ---- 音频 ----
  final wav = _wav(byteRate: 88200, dataBytes: 176400); // 2 秒
  final wavFmt = audioFormatFromBytes(wav);
  _expect(wavFmt == 'wav', 'wav sniff via audioFormatFromBytes');
  final wavSec = readVideoRefAudioDurationSeconds(wavFmt, wav);
  _expect(wavSec != null && (wavSec - 2.0).abs() < 1e-6, 'wav duration 2s');

  final mp3 = _mp3(frames: 100); // 100 * 1152 / 44100 = 2.6122s
  final mp3Fmt = audioFormatFromBytes(mp3);
  _expect(mp3Fmt == 'mp3', 'mp3 sniff via audioFormatFromBytes');
  final mp3Sec = readVideoRefAudioDurationSeconds(mp3Fmt, mp3);
  _expect(mp3Sec != null && (mp3Sec - 2.6122).abs() < 0.01, 'mp3 duration');

  // ID3v2 头（10 字节 + 4 字节 tag 内容）后跟同样的 mp3 帧
  final id3Mp3 = <int>[
    ...'ID3'.codeUnits, 3, 0, 0, 0, 0, 0, 4, // synchsafe size = 4
    0, 0, 0, 0,
    ...mp3,
  ];
  final id3Sec = readVideoRefAudioDurationSeconds('mp3', id3Mp3);
  _expect(id3Sec != null && (id3Sec - mp3Sec!).abs() < 1e-6,
      'mp3 with ID3v2 duration');
  _expect(readVideoRefAudioDurationSeconds('wav', mp3) == null,
      'mp3 is not wav');
  _expect(audioFormatFromBytes('RIFF....AVI '.codeUnits) != 'wav', 'avi sniff');
  _expect(sniffVideoRefImageFormat(<int>[]) == '', 'empty');
  _expect(Uint8List.fromList(_png(300, 300)).length == 64, 'sanity');

  // ---- 视频 ----
  List<int> ftyp(String brand) => <int>[
        0, 0, 0, 20, ...'ftyp'.codeUnits, ...brand.codeUnits, 0, 0, 0, 0, 0, 0,
        0, 0,
      ];
  _expect(sniffVideoRefVideoFormat(ftyp('isom')) == 'mp4', 'mp4 isom');
  _expect(sniffVideoRefVideoFormat(ftyp('mp42')) == 'mp4', 'mp4 mp42');
  _expect(sniffVideoRefVideoFormat(ftyp('qt  ')) == 'mov', 'mov qt');
  _expect(sniffVideoRefVideoFormat(_b('RIFF....AVI '.codeUnits)) == '',
      'avi not video supported');
  _expect(sniffVideoRefVideoFormat(_b(<int>[0x1A, 0x45, 0xDF, 0xA3])) == '',
      'mkv/webm rejected');

  print('video_ref_format_test: all assertions passed');
}