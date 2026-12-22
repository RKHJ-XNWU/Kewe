// ============================================================
// video_ref_format.dart —— Seedance 参考素材格式 / 尺寸 / 时长探测
//
// 火山方舟对视频生成参考素材的规格要求（详见 README「Seedance 2.6 视频生成」）：
//   · 图片：jpeg、png、webp、bmp、tiff、gif；Seedance 2.0 及以上另支持 heic、heif
//   · 音频：wav、mp3
//   · 视频：mp4、mov
// 本文件只相信文件内容（magic bytes / 容器头），不相信扩展名、MIME
// 或 data URL 里声明的类型；不依赖第三方包、不依赖 dart:io，便于单元测试。
// ============================================================

import 'dart:math' as math;

/// Seedance 参考图片通用格式（Seedance 2.0 以下只允许这些）。
const Set<String> kVideoRefImageFormats = <String>{
  'jpeg',
  'png',
  'webp',
  'bmp',
  'tiff',
  'gif',
};

/// 仅 Seedance 2.0 系列及以上额外支持的图片格式。
const Set<String> kVideoRefHeifFormats = <String>{'heic', 'heif'};

/// Seedance 参考音频支持格式。
const Set<String> kVideoRefAudioFormats = <String>{'wav', 'mp3'};

/// Seedance 参考视频支持格式。
const Set<String> kVideoRefVideoFormats = <String>{'mp4', 'mov'};

const Set<String> _heicBrands = <String>{
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
};

const Set<String> _heifBrands = <String>{
  'heif',
  'mif1',
  'mif2',
  'msf1',
};

const Set<String> _mp4Brands = <String>{
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'mp71',
  'avc1',
  'm4v ',
  'dash',
  'f4v ',
  'mmp4',
  'hvc1',
  'hev1',
  'av01',
  'msnv',
  'ndas',
  'ndsc',
  'ndsh',
  'ndsm',
  'ndsp',
  'ndss',
  'ndxc',
  'ndxh',
  'ndxm',
  'ndxp',
  'ndxs',
};

bool _hasAscii(List<int> b, int offset, String s) {
  if (offset < 0 || offset + s.length > b.length) return false;
  for (var i = 0; i < s.length; i++) {
    if (b[offset + i] != s.codeUnitAt(i)) return false;
  }
  return true;
}

int _u16be(List<int> b, int i) => (b[i] << 8) | b[i + 1];
int _u32be(List<int> b, int i) =>
    (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];
int _u16le(List<int> b, int i) => b[i] | (b[i + 1] << 8);
int _u32le(List<int> b, int i) =>
    b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
int _i32le(List<int> b, int i) {
  final v = _u32le(b, i);
  return v >= 0x80000000 ? v - 0x100000000 : v;
}

// ------------------------------------------------------------
// 图片：格式识别
// ------------------------------------------------------------
String _heifBrandKind(List<int> b) {
  if (b.length < 16 || !_hasAscii(b, 4, 'ftyp')) return '';
  final major = String.fromCharCodes(b.sublist(8, 12)).toLowerCase();
  var isHeic = _heicBrands.contains(major);
  var isHeif = _heifBrands.contains(major);
  if (!isHeic && !isHeif) {
    final boxSize = _u32be(b, 4);
    var end = boxSize == 0 ? b.length : boxSize;
    if (end > b.length) end = b.length;
    if (end > 256) end = 256;
    for (var i = 16; i + 4 <= end; i += 4) {
      final brand = String.fromCharCodes(b.sublist(i, i + 4)).toLowerCase();
      if (_heicBrands.contains(brand)) isHeic = true;
      if (_heifBrands.contains(brand)) isHeif = true;
    }
  }
  if (isHeic) return 'heic';
  if (isHeif) return 'heif';
  return '';
}

/// 按文件头识别参考图片的真实格式。
/// 返回 jpeg / png / webp / bmp / tiff / gif / heic / heif；无法识别时返回 ''。
String sniffVideoRefImageFormat(List<int> b) {
  if (b.length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) {
    return 'jpeg';
  }
  if (b.length >= 8 &&
      b[0] == 0x89 &&
      b[1] == 0x50 &&
      b[2] == 0x4E &&
      b[3] == 0x47 &&
      b[4] == 0x0D &&
      b[5] == 0x0A &&
      b[6] == 0x1A &&
      b[7] == 0x0A) {
    return 'png';
  }
  if (b.length >= 6 &&
      (_hasAscii(b, 0, 'GIF87a') || _hasAscii(b, 0, 'GIF89a'))) {
    return 'gif';
  }
  if (b.length >= 12 && _hasAscii(b, 0, 'RIFF') && _hasAscii(b, 8, 'WEBP')) {
    return 'webp';
  }
  if (b.length >= 2 && b[0] == 0x42 && b[1] == 0x4D) {
    return 'bmp';
  }
  if (b.length >= 4) {
    final le = b[0] == 0x49 && b[1] == 0x49 && b[2] == 0x2A && b[3] == 0x00;
    final be = b[0] == 0x4D && b[1] == 0x4D && b[2] == 0x00 && b[3] == 0x2A;
    if (le || be) return 'tiff';
  }
  final heif = _heifBrandKind(b);
  if (heif.isNotEmpty) return heif;
  return '';
}

// ------------------------------------------------------------
// 图片：宽高读取
// ------------------------------------------------------------
({int width, int height})? _jpegSize(List<int> b) {
  final n = b.length;
  var pos = 2;
  while (pos + 4 <= n) {
    if (b[pos] != 0xFF) {
      pos++;
      continue;
    }
    while (pos < n && b[pos] == 0xFF) {
      pos++;
    }
    if (pos >= n) break;
    final marker = b[pos];
    pos++;
    // 无长度字段的标记：SOI / TEM / RST0..RST7
    if (marker == 0xD8 ||
        marker == 0x01 ||
        (marker >= 0xD0 && marker <= 0xD7)) {
      continue;
    }
    // EOI / SOS 之后不会再有 SOF
    if (marker == 0xD9 || marker == 0xDA) break;
    if (pos + 2 > n) break;
    final len = _u16be(b, pos);
    if (len < 2) break;
    final isSof = marker >= 0xC0 &&
        marker <= 0xCF &&
        marker != 0xC4 &&
        marker != 0xC8 &&
        marker != 0xCC;
    if (isSof && pos + 7 <= n) {
      final h = _u16be(b, pos + 3);
      final w = _u16be(b, pos + 5);
      if (w > 0 && h > 0) return (width: w, height: h);
      return null;
    }
    pos += len;
  }
  return null;
}

({int width, int height})? _webpSize(List<int> b) {
  if (b.length < 30) return null;
  if (_hasAscii(b, 12, 'VP8X')) {
    final w = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1;
    final h = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
    return (width: w, height: h);
  }
  if (_hasAscii(b, 12, 'VP8 ')) {
    if (b[23] != 0x9D || b[24] != 0x01 || b[25] != 0x2A) return null;
    final w = _u16le(b, 26) & 0x3FFF;
    final h = _u16le(b, 28) & 0x3FFF;
    return (width: w, height: h);
  }
  if (_hasAscii(b, 12, 'VP8L')) {
    if (b.length < 25 || b[20] != 0x2F) return null;
    final bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    final w = (bits & 0x3FFF) + 1;
    final h = ((bits >> 14) & 0x3FFF) + 1;
    return (width: w, height: h);
  }
  return null;
}

({int width, int height})? _tiffSize(List<int> b) {
  if (b.length < 8) return null;
  final little = b[0] == 0x49;
  int u16(int i) => little ? _u16le(b, i) : _u16be(b, i);
  int u32(int i) => little ? _u32le(b, i) : _u32be(b, i);
  final ifd = u32(4);
  if (ifd < 8 || ifd + 2 > b.length) return null;
  final count = u16(ifd);
  int? w;
  int? h;
  for (var i = 0; i < count; i++) {
    final e = ifd + 2 + i * 12;
    if (e + 12 > b.length) break;
    final tag = u16(e);
    if (tag != 256 && tag != 257) continue;
    final type = u16(e + 2);
    final n = u32(e + 4);
    if (n < 1) continue;
    int? val;
    if (type == 3) {
      val = u16(e + 8);
    } else if (type == 4) {
      val = u32(e + 8);
    } else if (type == 1) {
      val = b[e + 8];
    }
    if (tag == 256) w = val;
    if (tag == 257) h = val;
    if (w != null && h != null) break;
  }
  if (w == null || h == null || w <= 0 || h <= 0) return null;
  return (width: w, height: h);
}

({int width, int height})? _heifSize(List<int> b) {
  // ispe 盒子：[size(4)]['ispe'(4)][version+flags(4)][width(4)][height(4)]
  for (var i = 4; i + 16 <= b.length; i++) {
    if (b[i] == 0x69 &&
        b[i + 1] == 0x73 &&
        b[i + 2] == 0x70 &&
        b[i + 3] == 0x65) {
      final w = _u32be(b, i + 8);
      final h = _u32be(b, i + 12);
      if (w > 0 && h > 0 && w <= 65536 && h <= 65536) {
        return (width: w, height: h);
      }
    }
  }
  return null;
}

/// 读取参考图片的像素宽高（已识别格式见 [sniffVideoRefImageFormat]）。
/// 无法解析宽高时返回 null。
({int width, int height})? readVideoRefImageSize(String format, List<int> b) {
  switch (format) {
    case 'jpeg':
      return _jpegSize(b);
    case 'png':
      if (b.length >= 24 && _hasAscii(b, 12, 'IHDR')) {
        final w = _u32be(b, 16);
        final h = _u32be(b, 20);
        if (w > 0 && h > 0) return (width: w, height: h);
      }
      return null;
    case 'gif':
      if (b.length >= 10) {
        final w = _u16le(b, 6);
        final h = _u16le(b, 8);
        if (w > 0 && h > 0) return (width: w, height: h);
      }
      return null;
    case 'bmp':
      if (b.length < 26) return null;
      final headerSize = _u32le(b, 14);
      if (headerSize == 12) {
        return (width: _u16le(b, 18), height: _u16le(b, 20));
      }
      final w = _i32le(b, 18).abs();
      final h = _i32le(b, 22).abs();
      if (w > 0 && h > 0) return (width: w, height: h);
      return null;
    case 'webp':
      return _webpSize(b);
    case 'tiff':
      return _tiffSize(b);
    case 'heic':
    case 'heif':
      return _heifSize(b);
    default:
      return null;
  }
}

// ------------------------------------------------------------
// 音频：时长（秒）
// ------------------------------------------------------------
double? _wavDurationSeconds(List<int> b) {
  if (b.length < 12 || !_hasAscii(b, 0, 'RIFF') || !_hasAscii(b, 8, 'WAVE')) {
    return null;
  }
  var pos = 12;
  int? byteRate;
  int? dataBytes;
  while (pos + 8 <= b.length) {
    final id = String.fromCharCodes(b.sublist(pos, pos + 4));
    final size = _u32le(b, pos + 4);
    final body = pos + 8;
    if (id == 'fmt ') {
      if (body + 12 > b.length) break;
      byteRate = _u32le(b, body + 8);
    } else if (id == 'data') {
      final remain = b.length - body;
      dataBytes = (size == 0 || size > remain) ? remain : size;
    }
    if (byteRate != null && dataBytes != null) break;
    if (size == 0) break;
    var step = size;
    final remain = b.length - body;
    if (step > remain) step = remain;
    pos = body + step + (step & 1);
  }
  if (byteRate == null || byteRate <= 0 || dataBytes == null) return null;
  return dataBytes / byteRate;
}

const List<int> _mp3BitrateV1L1 = <int>[
  0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448 //
];
const List<int> _mp3BitrateV1L2 = <int>[
  0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384 //
];
const List<int> _mp3BitrateV1L3 = <int>[
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 //
];
const List<int> _mp3BitrateV2L1 = <int>[
  0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256 //
];
const List<int> _mp3BitrateV2L23 = <int>[
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 //
];

/// 解析 MPEG Audio 帧头；无效时返回 null。
({int length, int samples, int sampleRate})? _mp3FrameAt(List<int> b, int i) {
  if (i < 0 || i + 4 > b.length) return null;
  final h = (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];
  if ((h & 0xFFE00000) != 0xFFE00000) return null; // sync 11 bit
  final verBits = (h >> 19) & 0x3;
  if (verBits == 1) return null; // reserved version
  final layerBits = (h >> 17) & 0x3;
  if (layerBits == 0) return null; // reserved layer
  final bitrateIdx = (h >> 12) & 0xF;
  if (bitrateIdx == 0 || bitrateIdx == 15) return null;
  final srIdx = (h >> 10) & 0x3;
  if (srIdx == 3) return null;
  final padding = (h >> 9) & 0x1;
  final isV1 = verBits == 3;
  const srV1 = <int>[44100, 48000, 32000];
  const srV2 = <int>[22050, 24000, 16000];
  const srV25 = <int>[11025, 12000, 8000];
  final sampleRate = isV1
      ? srV1[srIdx]
      : (verBits == 2 ? srV2[srIdx] : srV25[srIdx]);
  int bitrateKbps;
  int samples;
  int frameLen;
  final bitrateTables = layerBits == 3
      ? (isV1 ? _mp3BitrateV1L1 : _mp3BitrateV2L1)
      : layerBits == 2
          ? (isV1 ? _mp3BitrateV1L2 : _mp3BitrateV2L23)
          : (isV1 ? _mp3BitrateV1L3 : _mp3BitrateV2L23);
  bitrateKbps = bitrateTables[bitrateIdx];
  final bitrate = bitrateKbps * 1000;
  if (layerBits == 3) {
    samples = 384;
    frameLen = ((12 * bitrate ~/ sampleRate) + padding) * 4;
  } else if (layerBits == 2) {
    samples = 1152;
    frameLen = (144 * bitrate ~/ sampleRate) + padding;
  } else {
    samples = isV1 ? 1152 : 576;
    frameLen = ((isV1 ? 144 : 72) * bitrate ~/ sampleRate) + padding;
  }
  if (frameLen < 24) return null;
  return (length: frameLen, samples: samples, sampleRate: sampleRate);
}

double? _mp3DurationSeconds(List<int> b) {
  var pos = 0;
  // 跳过 ID3v2 标签
  if (b.length >= 10 && _hasAscii(b, 0, 'ID3')) {
    final size = ((b[6] & 0x7F) << 21) |
        ((b[7] & 0x7F) << 14) |
        ((b[8] & 0x7F) << 7) |
        (b[9] & 0x7F);
    pos = 10 + size;
    if (pos < b.length && (b[5] & 0x10) != 0) pos += 10; // footer
  }
  if (pos >= b.length - 4) return null;
  // 找第一帧（容忍少量前导填充）
  var scan = pos;
  final scanEnd = math.min(b.length - 4, pos + 65536);
  while (scan <= scanEnd && _mp3FrameAt(b, scan) == null) {
    scan++;
  }
  if (scan > scanEnd) return null;
  final first = _mp3FrameAt(b, scan)!;
  var sampleRate = first.sampleRate;
  var totalSamples = 0;
  var frames = 0;
  var p = scan;
  var misses = 0;
  while (p + 4 <= b.length) {
    final f = _mp3FrameAt(b, p);
    if (f == null) {
      p++;
      misses++;
      if (misses > 4096) break; // 尾部标签 / 垃圾数据，停止重同步
      continue;
    }
    misses = 0;
    totalSamples += f.samples;
    frames++;
    sampleRate = f.sampleRate;
    if (p + f.length > b.length) break;
    p += f.length;
  }
  if (frames == 0 || totalSamples <= 0 || sampleRate <= 0) return null;
  return totalSamples / sampleRate;
}

/// 按文件头解析本地参考音频的时长（秒）；[format] 为 'wav' / 'mp3'。
/// 解析失败返回 null。
double? readVideoRefAudioDurationSeconds(String format, List<int> b) {
  if (format == 'wav') return _wavDurationSeconds(b);
  if (format == 'mp3') return _mp3DurationSeconds(b);
  return null;
}

// ------------------------------------------------------------
// 视频：格式识别（mp4 / mov）
// ------------------------------------------------------------
/// 按文件头识别参考视频的真实格式：mp4 / mov；其它（含 avi/mkv/webm）返回 ''。
String sniffVideoRefVideoFormat(List<int> b) {
  if (b.length < 12) return '';
  if (_hasAscii(b, 4, 'ftyp')) {
    final major = String.fromCharCodes(b.sublist(8, 12)).toLowerCase();
    if (major == 'qt  ') return 'mov';
    if (_mp4Brands.contains(major) ||
        major.startsWith('mp4') ||
        major.startsWith('iso') ||
        major.startsWith('avc') ||
        major.startsWith('m4v') ||
        major.startsWith('hvc') ||
        major.startsWith('hev') ||
        major.startsWith('dash')) {
      return 'mp4';
    }
    final boxSize = _u32be(b, 4);
    var end = boxSize == 0 ? b.length : boxSize;
    if (end > b.length) end = b.length;
    if (end > 256) end = 256;
    for (var i = 16; i + 4 <= end; i += 4) {
      final brand = String.fromCharCodes(b.sublist(i, i + 4)).toLowerCase();
      if (brand == 'qt  ') return 'mov';
      if (_mp4Brands.contains(brand) ||
          brand.startsWith('mp4') ||
          brand.startsWith('iso') ||
          brand.startsWith('avc') ||
          brand.startsWith('m4v') ||
          brand.startsWith('hvc') ||
          brand.startsWith('hev') ||
          brand.startsWith('dash')) {
        return 'mp4';
      }
    }
    return '';
  }
  // 部分 QuickTime 文件没有 ftyp，直接以 moov / mdat / wide / free 开头
  if (_hasAscii(b, 4, 'moov') ||
      _hasAscii(b, 4, 'mdat') ||
      _hasAscii(b, 4, 'wide') ||
      _hasAscii(b, 4, 'free') ||
      _hasAscii(b, 4, 'skip')) {
    return 'mov';
  }
  return '';
}