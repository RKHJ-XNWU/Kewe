// ============================================================
// audio_format.dart —— 音频真实格式识别（扩展名/MIME 的唯一真源）
//
// 背景：
//   豆包 Seed Audio / OpenSpeech 在不同版本、不同参数下可能返回 WAV，
//   但旧代码把落盘名和 MIME 一律写死成 mp3。扩展名与真实容器不符时，
//   Android 播放器会按 mp3 解码 RIFF/WAVE 数据，表现为无声或识别失败。
//
// 原则：
//   · 以文件头为准，不猜、不改写音频编码；
//   · 识别不出来时才使用调用方声明的 fallback；
//   · 该文件不依赖 Flutter / dart:io 之外的任何库，便于单元测试。
// ============================================================

import 'dart:io';

const Set<String> kKnownAudioFormats = <String>{
  'wav',
  'mp3',
  'ogg',
  'opus',
  'flac',
  'm4a',
  'aac',
  'pcm',
  'webm',
};

bool _startsWithAscii(List<int> b, int offset, String s) {
  if (b.length < offset + s.length) return false;
  for (var i = 0; i < s.length; i++) {
    if (b[offset + i] != s.codeUnitAt(i)) return false;
  }
  return true;
}

/// 根据文件头识别真实音频格式。
/// 返回小写扩展名（wav/mp3/ogg/flac/m4a/webm/pcm）；无法识别时返回 [fallback]。
String audioFormatFromBytes(List<int> bytes, {String fallback = ''}) {
  final fb = fallback.trim().toLowerCase();
  if (bytes.length >= 12 &&
      _startsWithAscii(bytes, 0, 'RIFF') &&
      _startsWithAscii(bytes, 8, 'WAVE')) {
    return 'wav';
  }
  if (bytes.length >= 4 && _startsWithAscii(bytes, 0, 'fLaC')) return 'flac';
  if (bytes.length >= 4 && _startsWithAscii(bytes, 0, 'OggS')) return 'ogg';
  // ID3v2 标签或 MPEG 音频帧同步字（0xFFEx / 0xFFFx）。
  if (bytes.length >= 3 && _startsWithAscii(bytes, 0, 'ID3')) return 'mp3';
  // ADTS AAC 的 layer bits 为 00，必须先于 MP3 判断，否则会被误判成 mp3。
  if (bytes.length >= 2 &&
      bytes[0] == 0xFF &&
      (bytes[1] & 0xF6) == 0xF0) {
    return 'aac';
  }
  if (bytes.length >= 2 &&
      bytes[0] == 0xFF &&
      (bytes[1] & 0xE0) == 0xE0) {
    return 'mp3';
  }
  if (bytes.length >= 12 && _startsWithAscii(bytes, 4, 'ftyp')) return 'm4a';
  if (bytes.length >= 4 &&
      bytes[0] == 0x1A &&
      bytes[1] == 0x45 &&
      bytes[2] == 0xDF &&
      bytes[3] == 0xA3) {
    return 'webm';
  }
  return fb;
}

/// 同步读取文件头并识别格式；只读前 64 字节，不会把大文件读进内存。
String audioFormatOfFileSync(String path, {String fallback = ''}) {
  RandomAccessFile? raf;
  try {
    raf = File(path).openSync(mode: FileMode.read);
    final n = raf.lengthSync();
    final take = n < 64 ? n : 64;
    final bytes = raf.readSync(take);
    return audioFormatFromBytes(bytes, fallback: fallback);
  } catch (_) {
    return fallback.trim().toLowerCase();
  } finally {
    try {
      raf?.closeSync();
    } catch (_) {}
  }
}

String audioMimeForFormat(String format) {
  switch (format.trim().toLowerCase()) {
    case 'wav':
      return 'audio/wav';
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
      return 'audio/ogg';
    case 'opus':
      return 'audio/opus';
    case 'flac':
      return 'audio/flac';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'webm':
      return 'audio/webm';
    case 'pcm':
      return 'audio/L16';
    default:
      return 'application/octet-stream';
  }
}

String audioExtForMime(String mime) {
  final m = mime.trim().toLowerCase();
  if (m.contains('wav')) return 'wav';
  if (m.contains('mpeg') || m.contains('mp3')) return 'mp3';
  if (m.contains('ogg')) return 'ogg';
  if (m.contains('opus')) return 'opus';
  if (m.contains('flac')) return 'flac';
  if (m.contains('mp4') || m.contains('m4a')) return 'm4a';
  if (m.contains('aac')) return 'aac';
  if (m.contains('webm')) return 'webm';
  if (m.contains('pcm') || m.contains('l16')) return 'pcm';
  return '';
}

/// 去掉用户文件名末尾的已知音频扩展名，避免出现 `foo.mp3.wav`。
/// 不是音频扩展名时原样返回；空名回退到 [fallback]。
String audioBaseName(String name, String fallback) {
  var n = name.trim();
  if (n.isEmpty) n = fallback.trim();
  if (n.isEmpty) n = 'audio_${DateTime.now().millisecondsSinceEpoch}';
  final lower = n.toLowerCase();
  for (final ext in kKnownAudioFormats) {
    final suffix = '.$ext';
    if (lower.endsWith(suffix) && n.length > suffix.length) {
      return n.substring(0, n.length - suffix.length);
    }
  }
  return n;
}
