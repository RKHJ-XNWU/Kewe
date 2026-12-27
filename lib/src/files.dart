// ============================================================
// files.dart —— DeepSeek 文件管理（分片上传 / 下载 / 元数据 .sts）
// 100% 对齐 Go 版 ds-files.go，元数据格式保持不变：
//   metadata: data/ds_files/meta/ds_file_YYYY-MM.sts
//   line: id|name|size|mime|category|createdAt|relPath|source|prompt
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'globals.dart';
import 'httpsrv.dart';
import 'kewe_secrets.dart';
import 'audio_format.dart';

String get DSFilesDir => '$DATA_DIR/ds_files';
String get DSFilesMetaDir => '$DSFilesDir/meta';
String get DSFilesBlobDir => '$DSFilesDir/blob';
String get DSFilesChunksDir => '$DSFilesDir/chunks';

const int DS_MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5GB
const int DS_MAX_VIDEO_SIZE = 2 * 1024 * 1024 * 1024; // 2GB（视频硬上限）
// ★ 8MB 而不是 64MB：手机上行带宽下，64MB 单块很容易超过 HttpServer 的
//   idleTimeout，表现为「传到一半就失败、视频永远上传不完」。8MB/块还能
//   降低服务端单次读入内存的峰值。
const int DS_CHUNK_SIZE = 8 * 1024 * 1024; // 8MB
const Duration DS_UPLOAD_SESSION_TTL = Duration(hours: 1);
const Duration DS_ORPHAN_GRACE_PERIOD = Duration(minutes: 30);

Timer? _uploadCleaner;

void initDsFilesDir() {
  for (final d in [DSFilesDir, DSFilesMetaDir, DSFilesBlobDir, DSFilesChunksDir]) {
    ensureDir(d);
  }
  cleanupStaleUploadSessions();
  _uploadCleaner ??= Timer.periodic(
      const Duration(minutes: 10), (_) => cleanupStaleUploadSessions());
}

void cleanupStaleUploadSessions() {
  List<FileSystemEntity> entries;
  try {
    entries = Directory(DSFilesChunksDir).listSync();
  } catch (_) {
    return;
  }
  final cutoff = DateTime.now().subtract(DS_UPLOAD_SESSION_TTL);
  var cleaned = 0;
  for (final e in entries) {
    try {
      final st = FileStat.statSync(e.path);
      if (st.modified.isBefore(cutoff)) {
        if (e is Directory) {
          e.deleteSync(recursive: true);
        } else {
          e.deleteSync();
        }
        cleaned++;
      }
    } catch (_) {}
  }
  if (cleaned > 0) logp('🧹 已清理 $cleaned 个过期的上传会话');
}

/// 视频扩展名白名单：mimeType 可能为空（部分 Android 文件选择器会给
/// application/octet-stream），所以必须同时看扩展名，不能漏掉 2GB 校验。
const Set<String> _dsVideoExts = <String>{
  'mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'flv', 'wmv', 'mpeg', 'mpg', 'ts',
  'm2ts', '3gp', 'ogv', 'rm', 'rmvb', 'asf', 'vob'
};

bool dsIsVideoUpload(String mimeType, String fileName) {
  final m = mimeType.trim().toLowerCase();
  if (m.startsWith('video/')) return true;
  final n = fileName.trim().toLowerCase();
  final dot = n.lastIndexOf('.');
  if (dot < 0 || dot == n.length - 1) return false;
  return _dsVideoExts.contains(n.substring(dot + 1));
}

String sanitizeFileName(String name) {
  var n = name.split('/').last.split('\\').last;
  n = n
      .replaceAll('..', '_')
      .replaceAll('/', '_')
      .replaceAll('\\', '_')
      .replaceAll('|', '_')
      .replaceAll('\x00', '_');
  if (n.isEmpty || n == '.') n = 'file';
  if (n.length > 200) n = n.substring(0, 200);
  return n;
}

/// 递归删除空父目录（不越过 rootDir）
void removeEmptyParentDirs(String startPath, String rootDir) {
  String norm(String p) {
    var parts = p.split('/').where((s) => s.isNotEmpty).toList();
    return '/${parts.join('/')}';
  }

  final cleanRoot = norm(rootDir);
  var dir = norm(startPath);
  if (dir == cleanRoot || !dir.startsWith('$cleanRoot/')) return;
  while (dir != cleanRoot && dir.startsWith(cleanRoot)) {
    try {
      Directory(dir).deleteSync(); // 非空会抛异常
      logp('🗑️ 已删除空目录: $dir');
    } catch (_) {
      break;
    }
    final idx = dir.lastIndexOf('/');
    if (idx <= 0) break;
    dir = dir.substring(0, idx);
  }
}

// ------------------------------------------------------------
// 元数据
// ------------------------------------------------------------
class DsFileMeta {
  String id;
  String name;
  int size;
  String mimeType;
  String category;
  String createdAt;
  String relPath;
  String source;
  String prompt;

  DsFileMeta({
    required this.id,
    required this.name,
    required this.size,
    required this.mimeType,
    required this.category,
    required this.createdAt,
    required this.relPath,
    required this.source,
    this.prompt = '',
  });

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{
      'id': id,
      'name': name,
      'size': size,
      'mimeType': mimeType,
      'category': category,
      'createdAt': createdAt,
      'relPath': relPath,
      'source': source,
    };
    if (prompt.isNotEmpty) m['prompt'] = prompt;
    return m;
  }
}

String dsFileMetaFile(DateTime t) => 'ds_file_${fmtYearMonth(t)}.sts';

bool saveDsFileMeta(DsFileMeta m) {
  var t = DateTime.tryParse(m.createdAt);
  if (t == null) t = DateTime.now();
  final fp = '$DSFilesMetaDir/${dsFileMetaFile(t)}';
  final line = '${m.id}|${escF(m.name)}|${m.size}|${m.mimeType}|${m.category}|'
      '${m.createdAt}|${escF(m.relPath)}|${m.source}|${escF(m.prompt)}\n';
  try {
    ensureDir(DSFilesMetaDir);
    File(fp).writeAsStringSync(line, mode: FileMode.append);
    invalidateDsFileMetaCache();
    return true;
  } catch (e) {
    logp('❌ 文件元数据保存失败: $e');
    return false;
  }
}

List<DsFileMeta> getAllDsFiles() {
  List<FileSystemEntity> files;
  try {
    files = Directory(DSFilesMetaDir).listSync();
  } catch (_) {
    return [];
  }
  final all = <DsFileMeta>[];
  for (final f in files) {
    if (f is! File) continue;
    final name = f.uri.pathSegments.last;
    if (!name.startsWith('ds_file_') || !name.endsWith('.sts')) continue;
    String data;
    try {
      data = f.readAsStringSync();
    } catch (_) {
      continue;
    }
    for (var line in data.split('\n')) {
      line = line.trim();
      if (line.isEmpty) continue;
      final parts = line.split('|');
      if (parts.length < 8) continue;
      all.add(DsFileMeta(
        id: parts[0],
        name: unescF(parts[1]),
        size: int.tryParse(parts[2]) ?? 0,
        mimeType: parts[3],
        category: parts[4],
        createdAt: parts[5],
        relPath: unescF(parts[6]),
        source: parts[7],
        prompt: parts.length >= 9 ? unescF(parts[8]) : '',
      ));
    }
  }
  all.sort((a, b) => b.createdAt.compareTo(a.createdAt));
  return all;
}

Map<String, DsFileMeta>? _metaCache;
DateTime _metaCacheTime = DateTime.fromMillisecondsSinceEpoch(0);
const Duration _META_CACHE_TTL = Duration(seconds: 3);

void invalidateDsFileMetaCache() {
  _metaCache = null;
  _metaCacheTime = DateTime.fromMillisecondsSinceEpoch(0);
}

/// 本轮附件里是否有图片。
///
/// 智能搜索要用它区分「文搜图」和「图搜图」：带图时用户说
/// “帮我找一下相似的图片 / 这是哪 / 这是什么”，必须走 visual，
/// 否则模型只能凭记忆编，拿不到真正的相似结果。
bool dsHasImageAttachment(List<String> ids) {
  for (final id in ids) {
    if (id.trim().isEmpty) continue;
    final m = getDsFileMeta(id);
    if (m == null) continue;
    if (dsIsImageMeta(m)) return true;
  }
  return false;
}

/// 图片文件判定：MIME / 分类 / 扩展名 任一命中即算图片。
///
/// 旧实现两边口径不一致：意图判定（dsHasImageAttachment）认扩展名与分类，
/// buildFileContext 却只看 mimeType.startsWith('image/') —— 上传路径里
/// MIME 缺失/写成 octet-stream 的图片会被判成「本轮带图」却进不了
/// imageFileIds，于是以图搜图拿不到查询图片，直接失败。现在统一用这里。
bool dsIsImageMeta(DsFileMeta m) {
  final mt = m.mimeType.toLowerCase().trim();
  if (mt.startsWith('image/')) return true;
  if (m.category.toLowerCase().trim() == 'image') return true;
  // ★ 用户 2026-12-28：不管什么格式的图片都必须触发图搜图，
  //   把常见「非常规」图片扩展名一并纳入（TIFF / SVG / ICO / JXL / 相机 RAW …）。
  return RegExp(
          r'\.(jpe?g|jfif|png|apng|webp|gif|bmp|dib|heic|heif|heics|heifs|avif|'
          r'tiff?|svg|ico|jxl|tga|psd|ppm|pgm|pbm|pnm|hdr|exr|'
          r'dng|cr2|cr3|nef|arw|raf|rw2|orf|raw)$')
      .hasMatch(m.name.toLowerCase());
}

/// 只看字节的图片类型嗅探（不信文件名与 Content-Type）。
String dsSniffImageMime(Uint8List b) {
  if (b.length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) {
    return 'image/jpeg';
  }
  if (b.length >= 8 &&
      b[0] == 0x89 &&
      b[1] == 0x50 &&
      b[2] == 0x4E &&
      b[3] == 0x47) {
    return 'image/png';
  }
  if (b.length >= 6 && b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46) {
    return 'image/gif';
  }
  if (b.length >= 12 &&
      b[0] == 0x52 &&
      b[1] == 0x49 &&
      b[2] == 0x46 &&
      b[3] == 0x46 &&
      b[8] == 0x57 &&
      b[9] == 0x45 &&
      b[10] == 0x42 &&
      b[11] == 0x50) {
    return 'image/webp';
  }
  if (b.length >= 12 &&
      b[4] == 0x66 &&
      b[5] == 0x74 &&
      b[6] == 0x79 &&
      b[7] == 0x70) {
    return 'image/avif';
  }
  // BMP：「BM」+ 长度字段
  if (b.length >= 14 && b[0] == 0x42 && b[1] == 0x4D) {
    return 'image/bmp';
  }
  // TIFF：II*\0（小端）或 MM\0*（大端）
  if (b.length >= 4 &&
      ((b[0] == 0x49 && b[1] == 0x49 && b[2] == 0x2A && b[3] == 0x00) ||
          (b[0] == 0x4D && b[1] == 0x4D && b[2] == 0x00 && b[3] == 0x2A))) {
    return 'image/tiff';
  }
  return '';
}

/// 图片 MIME：字节嗅探优先 → 元数据 MIME → 扩展名 → 兜底 jpeg。
String dsImageMimeOf(DsFileMeta m, Uint8List bytes) {
  final sniffed = dsSniffImageMime(bytes);
  if (sniffed.isNotEmpty) return sniffed;
  final mt = m.mimeType.trim();
  if (mt.toLowerCase().startsWith('image/')) return mt;
  final byExt = mimeByExt(m.name);
  if (byExt.toLowerCase().startsWith('image/')) return byExt;
  return 'image/jpeg';
}

/// 解析 ffmpeg 可执行文件（图片压缩用）。
/// 与 realtime_screen.dart 同一套探测顺序：显式覆盖 → Termux 绝对路径 →
/// PATH 目录 → 裸名。
String _resolveFfmpegForImage() {
  final override = (getEnv('KEWE_FFMPEG_BIN') ?? '').trim();
  if (override.isNotEmpty && File(override).existsSync()) return override;
  final prefix = (getEnv('PREFIX') ?? '').trim();
  final candidates = <String>[
    if (prefix.isNotEmpty) '$prefix/bin/ffmpeg',
    '/data/data/com.termux/files/usr/bin/ffmpeg',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
  ];
  for (final p in candidates) {
    if (p.isNotEmpty && File(p).existsSync()) return p;
  }
  final path = (getEnv('PATH') ?? Platform.environment['PATH'] ?? '').trim();
  for (final dir in path.split(':')) {
    final d = dir.trim();
    if (d.isEmpty) continue;
    final p = '$d/ffmpeg';
    if (File(p).existsSync()) return p;
  }
  return 'ffmpeg';
}

/// 把图片压到 [maxBytes] 以内（逐级降分辨率 + 提高 JPEG 压缩）。
/// 返回 null 表示 ffmpeg 缺失或全部档位都压不下去，由调用方决定怎么报错。
Future<Uint8List?> _ffmpegShrinkImage(
    Uint8List raw, String name, int maxBytes) async {
  final stamp = DateTime.now().microsecondsSinceEpoch;
  final tmpDir = Directory('$DSFilesDir/tmp_imgfit_$stamp');
  try {
    tmpDir.createSync(recursive: true);
  } catch (_) {
    return null;
  }
  try {
    var ext = '';
    final dot = name.lastIndexOf('.');
    if (dot > 0 && dot < name.length - 1) {
      final e = name.substring(dot + 1).toLowerCase();
      if (RegExp(r'^[a-z0-9]{2,5}$').hasMatch(e)) ext = '.$e';
    }
    final src = File('${tmpDir.path}/in$ext');
    src.writeAsBytesSync(raw);
    final bin = _resolveFfmpegForImage();
    // 逐级：长边 1600 → 640，JPEG 质量 4 → 12（q 越大压缩越狠）。
    const plan = <List<int>>[
      <int>[1600, 4],
      <int>[1280, 6],
      <int>[1024, 8],
      <int>[800, 10],
      <int>[640, 12],
    ];
    for (final p in plan) {
      final side = p[0];
      final q = p[1];
      final out = File('${tmpDir.path}/out_${side}_$q.jpg');
      try {
        final r = await Process.run(bin, <String>[
          '-y',
          '-v',
          'error',
          '-i',
          src.path,
          '-vf',
          'scale=$side:$side:force_original_aspect_ratio=decrease',
          '-frames:v',
          '1',
          '-q:v',
          '$q',
          out.path,
        ]).timeout(const Duration(seconds: 30));
        if (r.exitCode != 0 || !out.existsSync()) continue;
        final b = out.readAsBytesSync();
        if (b.isNotEmpty && b.length <= maxBytes) return b;
      } catch (_) {
        continue;
      }
    }
    return null;
  } finally {
    try {
      tmpDir.deleteSync(recursive: true);
    } catch (_) {}
  }
}

/// 读取图片字节用于「以图搜图」，必要时自动压缩到 [maxBytes] 以内。
///
/// 以图搜图失败的真实路径：手机拍的 JPEG 常见 5~12MB，超过豆包搜索 8MB
/// 的 Base64 限制后旧代码直接把图丢掉 → 图搜图必然报「以图搜图需要图片」。
/// 这里超限或格式非 jpeg/png/webp（heic/gif/bmp/avif）时用 ffmpeg 转成
/// JPEG 并逐级压低，保证原图能送出去。返回 null 表示读不到/压不下来。
Future<Uint8List?> dsLoadImageBytesFit(String fileID,
    {int maxBytes = 8 * 1024 * 1024}) async {
  final meta = getDsFileMeta(fileID);
  if (meta == null || meta.relPath.isEmpty) return null;
  final absPath = '$DSFilesBlobDir/${meta.relPath}';
  if (!File(absPath).existsSync()) return null;
  // 压缩必须拿完整字节（截断的 JPEG 解不开），所以这里按“整个文件”读；
  // 超过 96MB 的图片直接放弃，避免把主 isolate 内存打爆。
  if (meta.size > 96 * 1024 * 1024) return null;
  Uint8List raw;
  try {
    raw = dsReadPlainFileBytes(absPath, maxBytes: 96 * 1024 * 1024);
  } catch (_) {
    return null;
  }
  if (raw.isEmpty) return null;
  final mime = dsSniffImageMime(raw);
  final common = mime == 'image/jpeg' || mime == 'image/png' || mime == 'image/webp';
  if (common && raw.length <= maxBytes) return raw;
  final shrunk = await _ffmpegShrinkImage(raw, meta.name, maxBytes);
  if (shrunk != null) return shrunk;
  return raw.length <= maxBytes ? raw : null;
}

DsFileMeta? getDsFileMeta(String id) {
  if (id.isEmpty) return null;
  final now = DateTime.now();
  if (_metaCache == null || now.difference(_metaCacheTime) > _META_CACHE_TTL) {
    final all = getAllDsFiles();
    final m = <String, DsFileMeta>{};
    for (final f in all) {
      m[f.id] = f;
    }
    _metaCache = m;
    _metaCacheTime = now;
  }
  return _metaCache![id];
}

/// 删除元数据 + 物理文件 + 递归清理空目录
void deleteDsFileMeta(String id) {
  if (id.isEmpty) return;
  List<FileSystemEntity> files;
  try {
    files = Directory(DSFilesMetaDir).listSync();
  } catch (_) {
    return;
  }
  var anyDeleted = false;
  for (final f in files) {
    if (f is! File) continue;
    final name = f.uri.pathSegments.last;
    if (!name.startsWith('ds_file_') || !name.endsWith('.sts')) continue;
    String data;
    try {
      data = f.readAsStringSync();
    } catch (_) {
      continue;
    }
    final lines = data.split('\n');
    final newLines = <String>[];
    var found = false;
    for (var line in lines) {
      final trimmed = line.trim();
      if (trimmed.isEmpty) continue;
      final parts = trimmed.split('|');
      if (parts.isNotEmpty && parts[0] == id) {
        found = true;
        if (parts.length >= 7) {
          final relPath = unescF(parts[6]);
          if (relPath.isNotEmpty) {
            final absPath = '$DSFilesBlobDir/$relPath';
            try {
              final file = File(absPath);
              if (file.existsSync()) {
                file.deleteSync();
                logp('🗑️ 已删除文件: $relPath');
              }
            } catch (e) {
              logp('❌ 文件删除失败: $e');
            }
            final dir = absPath.substring(0, absPath.lastIndexOf('/'));
            removeEmptyParentDirs(dir, DSFilesBlobDir);
          }
        }
        continue;
      }
      newLines.add(trimmed);
    }
    if (found) {
      anyDeleted = true;
      try {
        if (newLines.isEmpty) {
          f.deleteSync();
        } else {
          f.writeAsStringSync('${newLines.join('\n')}\n');
        }
      } catch (_) {}
    }
  }
  if (anyDeleted) invalidateDsFileMetaCache();
}

// ------------------------------------------------------------
// 分类
// ------------------------------------------------------------
const Set<String> _codeExts = {
  '.go', '.js', '.ts', '.py', '.java', '.c', '.cpp', '.h', '.hpp', '.cs',
  '.rb', '.php', '.swift', '.kt', '.rs', '.html', '.css', '.scss', '.less',
  '.xml', '.yaml', '.yml', '.toml', '.sh', '.bat', '.ps1', '.sql',
  '.clang', '.cxx', '.cc', '.m', '.mm', '.dart',
};

const Set<String> _docExts = {
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md',
  '.csv', '.json', '.rtf', '.odt', '.epub', '.ini', '.conf', '.cfg', '.log',
};

const Set<String> _mcExts = {
  '.litematic', '.nbt', '.schematic', '.mcstructure',
};

String _extOf(String filename) {
  final i = filename.lastIndexOf('.');
  if (i < 0) return '';
  return filename.substring(i).toLowerCase();
}

String categorizeFile(String mimeType, String filename) {
  final ext = _extOf(filename);
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (_codeExts.contains(ext)) return 'code';
  if (_docExts.contains(ext)) return 'document';
  if (_mcExts.contains(ext)) return 'minecraft';
  return 'other';
}

// ------------------------------------------------------------
// HTTP：分片上传
// ------------------------------------------------------------
Future<void> handleDsFileUploadStart(HttpRequest req) async {
  if (req.method != 'POST') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await errJson(req.response, 400, '无效的请求体');
    return;
  }
  final fileName = sanitizeFileName(mStr(body, 'fileName'));
  final fileSize = intArgDefault(body, 'fileSize', 0);
  final mimeType = mStr(body, 'mimeType');
  if (fileName.isEmpty) {
    await errJson(req.response, 400, '文件名为必填项');
    return;
  }
  if (fileSize <= 0) {
    await errJson(req.response, 400, '文件大小无效');
    return;
  }
  if (fileSize > DS_MAX_FILE_SIZE) {
    await errJson(req.response, 413,
        '文件超过 5GB 上限（当前 ${(fileSize / (1 << 30)).toStringAsFixed(2)} GB）');
    return;
  }
  if (dsIsVideoUpload(mimeType, fileName) && fileSize > DS_MAX_VIDEO_SIZE) {
    await errJson(
        req.response,
        413,
        '视频文件超过 2GB 上限（当前 '
        '${(fileSize / (1 << 30)).toStringAsFixed(2)} GB）');
    return;
  }

  final uploadID = 'up_${fmtStamp14(DateTime.now())}_${randomHex(6)}';
  var totalChunks = (fileSize + DS_CHUNK_SIZE - 1) ~/ DS_CHUNK_SIZE;
  if (totalChunks < 1) totalChunks = 1;

  final chunkDir = '$DSFilesChunksDir/$uploadID';
  ensureDir(chunkDir);
  final sess = {
    'uploadId': uploadID,
    'fileName': fileName,
    'fileSize': fileSize,
    'mimeType': mimeType,
    'totalChunks': totalChunks,
    'createdAt': DateTime.now().millisecondsSinceEpoch ~/ 1000,
  };
  if (!writeTextFile('$DSFilesChunksDir/$uploadID.json', jsonEncode(sess))) {
    try {
      Directory(chunkDir).deleteSync(recursive: true);
    } catch (_) {}
    await errJson(req.response, 500, '会话写入失败');
    return;
  }
  await jsonResponse(req.response, 200, {
    'success': true,
    'uploadId': uploadID,
    'totalChunks': totalChunks,
    'chunkSize': DS_CHUNK_SIZE,
  });
}

Future<void> handleDsFileUploadChunk(HttpRequest req) async {
  if (req.method != 'POST') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  final uploadID = qp(req, 'uploadId');
  final chunkIdxStr = qp(req, 'chunkIndex');
  if (uploadID.isEmpty || chunkIdxStr.isEmpty) {
    await errJson(req.response, 400, '缺少参数');
    return;
  }
  if (uploadID.contains('/') ||
      uploadID.contains('\\') ||
      uploadID.contains('..') ||
      uploadID.contains('|')) {
    await errJson(req.response, 400, '参数非法');
    return;
  }
  final chunkIdx = int.tryParse(chunkIdxStr);
  if (chunkIdx == null || chunkIdx < 0) {
    await errJson(req.response, 400, '分片索引无效');
    return;
  }

  final sessPath = '$DSFilesChunksDir/$uploadID.json';
  if (!File(sessPath).existsSync()) {
    await errJson(req.response, 404, '上传会话不存在');
    return;
  }
  Map<String, dynamic> sess;
  try {
    sess = asMap(jsonDecode(File(sessPath).readAsStringSync()));
  } catch (_) {
    await errJson(req.response, 500, '会话已损坏');
    return;
  }
  final totalChunks = intArgDefault(sess, 'totalChunks', 0);
  if (chunkIdx >= totalChunks) {
    await errJson(req.response, 400, '分片索引越界');
    return;
  }

  List<int> chunkData;
  try {
    chunkData = await readBodyBytes(req, limit: DS_CHUNK_SIZE + (1 << 16));
  } catch (_) {
    try {
      Directory('$DSFilesChunksDir/$uploadID').deleteSync(recursive: true);
      File(sessPath).deleteSync();
    } catch (_) {}
    await errJson(req.response, 500, '分块读取失败（可能超过大小上限）');
    return;
  }
  if (chunkData.isEmpty) {
    await errJson(req.response, 400, '分块为空');
    return;
  }

  final chunkDir = '$DSFilesChunksDir/$uploadID';
  ensureDir(chunkDir);
  final chunkPath = '$chunkDir/${chunkIdx.toString().padLeft(6, '0')}.part';
  try {
    File(chunkPath).writeAsBytesSync(chunkData);
    // ★ 2GB 视频在慢速网络下可能上传超过 1 小时；清理器按会话 JSON 的
    //   mtime 判断过期，必须每收到一块就刷新，否则传到最后会话被删掉，
    //   表现为「视频永远传不完」。
    try {
      File(sessPath).setLastModifiedSync(DateTime.now());
    } catch (_) {}
  } catch (_) {
    await errJson(req.response, 500, '分块写入失败');
    return;
  }
  await jsonResponse(req.response, 200, {
    'success': true,
    'index': chunkIdx,
    'size': chunkData.length,
  });
}

bool mergeChunks(String absPath, String chunkDir, int totalChunks) {
  // OOM fix: 1MB/chunk streaming copy instead of readAsBytesSync whole file
  RandomAccessFile? outRaf;
  try {
    ensureDir(absPath.substring(0, absPath.lastIndexOf('/')));
    final out = File(absPath).openSync(mode: FileMode.write);
    outRaf = out;
    const blockSize = 1024 * 1024;
    for (var i = 0; i < totalChunks; i++) {
      final partPath = '$chunkDir/${i.toString().padLeft(6, '0')}.part';
      final pf = File(partPath);
      if (!pf.existsSync()) {
        logp('❌ 分片 $i 缺失');
        return false;
      }
      final input = pf.openSync();
      try {
        while (true) {
          final buf = input.readSync(blockSize);
          if (buf.isEmpty) break;
          out.writeFromSync(buf);
        }
      } finally {
        input.closeSync();
      }
    }
    out.flushSync();
    return true;
  } catch (e) {
    logp('❌ 分块合并失败: $e');
    return false;
  } finally {
    try {
      outRaf?.closeSync();
    } catch (_) {}
  }
}

Future<void> handleDsFileUploadComplete(HttpRequest req) async {
  if (req.method != 'POST') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await errJson(req.response, 400, '无效的请求体');
    return;
  }
  final uploadID = mStr(body, 'uploadId');
  if (uploadID.isEmpty ||
      uploadID.contains('/') ||
      uploadID.contains('\\') ||
      uploadID.contains('..') ||
      uploadID.contains('|')) {
    await errJson(req.response, 400, '参数非法');
    return;
  }

  final sessPath = '$DSFilesChunksDir/$uploadID.json';
  if (!File(sessPath).existsSync()) {
    await errJson(req.response, 404, '上传会话不存在');
    return;
  }
  Map<String, dynamic> sess;
  try {
    sess = asMap(jsonDecode(File(sessPath).readAsStringSync()));
  } catch (_) {
    try {
      Directory('$DSFilesChunksDir/$uploadID').deleteSync(recursive: true);
      File(sessPath).deleteSync();
    } catch (_) {}
    await errJson(req.response, 400, '上传会话已损坏');
    return;
  }

  final chunkDir = '$DSFilesChunksDir/$uploadID';
  final fileName = sanitizeFileName(mStr(sess, 'fileName'));
  final fileSize = intArgDefault(sess, 'fileSize', 0);
  final mimeType = mStr(sess, 'mimeType');
  final totalChunks = intArgDefault(sess, 'totalChunks', 0);

  for (var i = 0; i < totalChunks; i++) {
    final partPath = '$chunkDir/${i.toString().padLeft(6, '0')}.part';
    final pf = File(partPath);
    if (!pf.existsSync()) {
      try {
        Directory(chunkDir).deleteSync(recursive: true);
        File(sessPath).deleteSync();
      } catch (_) {}
      await errJson(req.response, 500, '分片 $i 缺失');
      return;
    }
    if (pf.lengthSync() == 0) {
      try {
        Directory(chunkDir).deleteSync(recursive: true);
        File(sessPath).deleteSync();
      } catch (_) {}
      await errJson(req.response, 500, '分块 $i 为空');
      return;
    }
  }

  final fileID = 'f_${fmtStamp14(DateTime.now())}_${randomHex(6)}';
  final relDir = '${fileID.substring(0, 2)}/$fileID';
  final relPath = '$relDir/$fileName';
  final absPath = '$DSFilesBlobDir/$relPath';

  void cleanup() {
    try {
      final f = File(absPath);
      if (f.existsSync()) f.deleteSync();
    } catch (_) {}
    try {
      Directory(chunkDir).deleteSync(recursive: true);
    } catch (_) {}
    try {
      final f = File(sessPath);
      if (f.existsSync()) f.deleteSync();
    } catch (_) {}
  }

  if (!mergeChunks(absPath, chunkDir, totalChunks)) {
    cleanup();
    await errJson(req.response, 500, '分块合并失败');
    return;
  }

  final stat = FileStat.statSync(absPath);
  if (stat.size != fileSize) {
    cleanup();
    await errJson(req.response, 500, '大小不一致: 期望 $fileSize、实际 ${stat.size}');
    return;
  }

  // 合并校验通过后直接明文落盘；旧版已加密的 KEWEFILE1 文件仍可兼容读取。
  final category = categorizeFile(mimeType, fileName);
  final meta = DsFileMeta(
    id: fileID,
    name: fileName,
    size: fileSize,
    mimeType: mimeType,
    category: category,
    createdAt: rfc3339(DateTime.now()),
    relPath: relPath,
    source: 'upload',
  );
  if (!saveDsFileMeta(meta)) {
    cleanup();
    await errJson(req.response, 500, '元数据保存失败');
    return;
  }

  try {
    Directory(chunkDir).deleteSync(recursive: true);
    File(sessPath).deleteSync();
  } catch (_) {}
  invalidateDsFileMetaCache();

  await jsonResponse(req.response, 200, {
    'success': true,
    'fileId': fileID,
    'name': fileName,
    'size': fileSize,
    'category': category,
    'mimeType': mimeType,
    'url': '/api/ds-files/download?id=$fileID',
  });
}

// ------------------------------------------------------------
// HTTP：下载 / 列表 / 删除
// ------------------------------------------------------------
Future<void> handleDsFileDownload(HttpRequest req) async {
  final id = qp(req, 'id');
  if (id.isEmpty) {
    await errJson(req.response, 400, '缺少 id');
    return;
  }
  final meta = getDsFileMeta(id);
  if (meta == null) {
    await errJson(req.response, 404, '文件不存在');
    return;
  }
  await serveDsFile(req, meta);
}

Future<void> handleDsFileList(HttpRequest req) async {
  if (req.method != 'GET') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  final res = req.response;
  res.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.headers.set('Pragma', 'no-cache');
  res.headers.set('Expires', '0');

  var files = getAllDsFiles();
  final cat = qp(req, 'category');
  if (cat.isNotEmpty && cat != 'all') {
    files = files.where((f) => f.category == cat).toList();
  }
  await jsonResponse(res, 200, {
    'files': files.map((f) => f.toJson()).toList(),
  });
}

Future<void> handleDsFileDelete(HttpRequest req) async {
  if (req.method != 'DELETE') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  final id = qp(req, 'id');
  if (id.isEmpty) {
    await errJson(req.response, 400, '缺少 id');
    return;
  }
  deleteDsFileMeta(id);
  await jsonResponse(req.response, 200, {'success': true});
}

Future<void> handleDsFileClearAll(HttpRequest req) async {
  if (req.method != 'DELETE') {
    await errJson(req.response, 405, 'Method not allowed');
    return;
  }
  // ★ 修复：原先清空接口完全没有日志，前端点了「清空」后端一片沉默，
  //   用户无法判断到底有没有真的清掉。现在清空前统计、清空后逐项回显。
  final sw = Stopwatch()..start();
  final beforeFiles = getAllDsFiles().length;
  logp('🗑️ 受信：清空全部文件（清空前 $beforeFiles 个文件）');
  var removedDirs = 0;
  for (final d in [DSFilesMetaDir, DSFilesBlobDir, DSFilesChunksDir]) {
    try {
      final dir = Directory(d);
      if (dir.existsSync()) {
        dir.deleteSync(recursive: true);
        removedDirs++;
        logp('   ✅ 已删除目録: $d');
      } else {
        logp('   · 目録不存在、跳过: $d');
      }
    } catch (e) {
      logp('   ❌ 删除失败: $d（$e）');
    }
  }
  initDsFilesDir();
  invalidateDsFileMetaCache();
  final afterFiles = getAllDsFiles().length;
  logp('✅ 清空完成：删除 $removedDirs 个目録、$beforeFiles → $afterFiles 个文件、耗时 ${sw.elapsedMilliseconds}ms');
  await jsonResponse(req.response, 200, {
    'success': true,
    'removed': beforeFiles,
    'remaining': afterFiles,
  });
}

// ------------------------------------------------------------
// 旧版落盘加密兼容（KEWEFILE1 分块容器）
//   · 新生成的 ds_files 直接明文落盘，不再加密；
//   · 旧版 blob 仍可能是密文分块，读取/下载时按账号密钥还原；
//   · 旧文件无需迁移，下载、预览、转写仍兼容。
// ------------------------------------------------------------
const String KEWE_FILE_MAGIC = 'KEWEFILE1';
const int KEWE_FILE_CHUNK = 512 * 1024;

bool dsIsEncryptedFile(String absPath) {
  final f = File(absPath);
  if (!f.existsSync()) return false;
  RandomAccessFile? raf;
  try {
    raf = f.openSync();
    final head = raf.readSync(10);
    if (head.length < KEWE_FILE_MAGIC.length) return false;
    final text = utf8.decode(head, allowMalformed: true);
    return text.startsWith(KEWE_FILE_MAGIC);
  } catch (_) {
    return false;
  } finally {
    try {
      raf?.closeSync();
    } catch (_) {}
  }
}

/// 读取明文（可选前缀上限，用于大文本抽取）。
Uint8List dsReadPlainFileBytes(String absPath, {int? maxBytes}) {
  final f = File(absPath);
  if (!f.existsSync()) return Uint8List(0);
  if (!dsIsEncryptedFile(absPath)) {
    final raw = f.readAsBytesSync();
    if (maxBytes != null && raw.length > maxBytes) {
      return Uint8List.sublistView(raw, 0, maxBytes);
    }
    return raw;
  }
  if (currentUserId.isEmpty) {
    throw StateError('加密文件需要登录账号密钥');
  }
  final builder = BytesBuilder(copy: false);
  final lines = f.readAsLinesSync();
  for (var i = 1; i < lines.length; i++) {
    final line = lines[i].trim();
    if (line.isEmpty) continue;
    final plain = keweDecryptBytesForUser(currentUserId, base64.decode(line));
    if (maxBytes != null && builder.length + plain.length > maxBytes) {
      final need = maxBytes - builder.length;
      if (need > 0) builder.add(Uint8List.sublistView(plain, 0, need));
      break;
    }
    builder.add(plain);
  }
  return builder.takeBytes();
}

/// 解密到临时文件，供支持 Range 的 serveFile 使用。
/// 返回的文件位于系统临时目录，调用方发送完必须删除。
Future<File> dsDecryptFileToTemp(String absPath, {String? hintName}) async {
  if (!dsIsEncryptedFile(absPath)) return File(absPath);
  if (currentUserId.isEmpty) {
    throw StateError('加密文件需要登录账号密钥');
  }
  final dir = Directory.systemTemp.createTempSync('kewe-file-');
  var safe = (hintName ?? 'file.bin')
      .replaceAll('/', '_')
      .replaceAll('\\', '_')
      .replaceAll('\x00', '_');
  if (safe.length > 120) safe = safe.substring(0, 120);
  final out = File('${dir.path}/$safe');
  final sink = out.openWrite();
  try {
    var first = true;
    var chunk = 0;
    await for (final line in File(absPath)
        .openRead()
        .transform(utf8.decoder)
        .transform(const LineSplitter())) {
      if (first) {
        first = false;
        if (line.startsWith(KEWE_FILE_MAGIC)) continue;
      }
      final t = line.trim();
      if (t.isEmpty) continue;
      sink.add(keweDecryptBytesForUser(currentUserId, base64.decode(t)));
      // ★ AES-GCM + base64 是主 isolate 上的纯 CPU 活。旧版一口气解完整个
      //   文件，几百 MB 的视频会把事件循环堵住十几秒 —— 期间 SSE 心跳、
      //   进度事件、定时器全部停摆，界面上就是「卡住不动」。
      //   每 24 块（约 12MB 密文）让出一次事件循环，进度与心跳不中断。
      chunk++;
      if (chunk % 24 == 0) {
        await Future<void>.delayed(Duration.zero);
      }
    }
    await sink.flush();
    await sink.close();
    return out;
  } catch (e) {
    try {
      await sink.close();
    } catch (_) {}
    try {
      dir.deleteSync(recursive: true);
    } catch (_) {}
    throw StateError('文件解密失败: $e');
  }
}

Future<void> serveDsFile(HttpRequest req, DsFileMeta meta) async {
  final absPath = '$DSFilesBlobDir/${meta.relPath}';
  if (!File(absPath).existsSync()) {
    await errJson(req.response, 404, '文件不存在');
    return;
  }
  if (!dsIsEncryptedFile(absPath)) {
    // 旧版音频生成曾把 WAV 内容命名成 .mp3 并写 audio/mpeg。
    // 这里以真实文件头为准修正响应 MIME 与下载名，历史文件也能正确播放，
    // 不修改用户已有文件、不重编码。
    var downloadName = meta.name;
    String? mimeOverride;
    if (meta.category == 'audio') {
      final actual = audioFormatOfFileSync(
          absPath, fallback: audioExtForMime(meta.mimeType));
      if (actual.isNotEmpty) {
        mimeOverride = audioMimeForFormat(actual);
        final lower = downloadName.toLowerCase();
        if (!lower.endsWith('.$actual')) {
          downloadName = '${audioBaseName(downloadName, 'audio')}.$actual';
        }
      }
    }
    await serveFile(req, File(absPath),
        downloadName: downloadName,
        attachment: req.uri.queryParameters['download'] == '1',
        mimeOverride: mimeOverride);
    return;
  }
  // 加密文件直接流式解密到 HTTP 响应，不再先落临时文件。
  // 这样 HEAD / 图片预览 / 附件下载都能立即收到响应头，不会一直“加载中”。
  await serveEncryptedDsFile(req, meta, absPath);
}

/// 加密文件流式下载：边解密边发送，支持 Range，且不产生明文临时文件。
Future<void> serveEncryptedDsFile(
    HttpRequest req, DsFileMeta meta, String absPath) async {
  final res = req.response;
  final total = meta.size;
  final attachment = req.uri.queryParameters['download'] == '1';
  final mime = meta.mimeType.isNotEmpty ? meta.mimeType : mimeByExt(meta.name);

  res.headers.set(
      HttpHeaders.contentTypeHeader,
      attachment ? 'application/octet-stream' : mime);
  res.headers.set(HttpHeaders.acceptRangesHeader, 'bytes');
  res.headers.set('content-disposition',
      contentDispositionValue(meta.name, attachment));
  res.headers.set('cache-control',
      attachment ? 'no-store' : 'private, max-age=60, must-revalidate');

  var start = 0;
  var end = total - 1;
  final rangeHeader = req.headers.value(HttpHeaders.rangeHeader);
  if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
    final spec = rangeHeader.substring(6).split(',').first.trim();
    final dash = spec.indexOf('-');
    if (dash >= 0) {
      final a = spec.substring(0, dash);
      final b = spec.substring(dash + 1);
      if (a.isEmpty) {
        final suffix = int.tryParse(b);
        if (suffix != null && suffix > 0) {
          start = total - suffix;
          if (start < 0) start = 0;
        }
      } else {
        final s = int.tryParse(a);
        if (s != null) start = s;
        if (b.isNotEmpty) {
          final e = int.tryParse(b);
          if (e != null) end = e;
        }
      }
      if (start < 0) start = 0;
      if (end >= total) end = total - 1;
      if (start > end || total == 0) {
        res.statusCode = HttpStatus.requestedRangeNotSatisfiable;
        res.headers.set(HttpHeaders.contentRangeHeader, 'bytes */$total');
        await res.close();
        return;
      }
      res.statusCode = HttpStatus.partialContent;
      res.headers.set(HttpHeaders.contentRangeHeader, 'bytes $start-$end/$total');
      res.headers.contentLength = end - start + 1;
    }
  } else {
    res.headers.contentLength = total;
  }

  if (req.method == 'HEAD' || total == 0) {
    await res.close();
    return;
  }

  final want = end - start + 1;
  // ★ Range 续传不再从文件头逐块解密。
  //   加密容器是固定 512KB 分块（除最后一块），因此 start 落在第几个块
  //   可以直接算出来；跳过前面的密文行，不必为一次尾部 Range 把整文件解密一遍。
  final startChunk = start ~/ KEWE_FILE_CHUNK;
  var pos = startChunk * KEWE_FILE_CHUNK;
  var skipChunks = startChunk;
  var sent = 0;
  var firstLine = true;
  try {
    if (currentUserId.isEmpty) throw StateError('加密文件需要登录账号密钥');
    final lines = File(absPath)
        .openRead()
        .transform(utf8.decoder)
        .transform(const LineSplitter());
    await for (final raw in lines) {
      var line = raw.trim();
      if (firstLine) {
        firstLine = false;
        if (line.startsWith(KEWE_FILE_MAGIC)) continue;
      }
      if (line.isEmpty) continue;
      if (skipChunks > 0) {
        skipChunks--;
        continue;
      }
      Uint8List plain;
      try {
        plain = keweDecryptBytesForUser(currentUserId, base64.decode(line));
      } catch (e) {
        throw StateError('文件密文损坏: $e');
      }
      final chunkStart = pos;
      final chunkEnd = pos + plain.length - 1;
      pos += plain.length;
      if (chunkEnd < start) continue;
      final from = start > chunkStart ? start - chunkStart : 0;
      final to = end < chunkEnd ? end - chunkStart + 1 : plain.length;
      if (from < to) {
        res.add(Uint8List.sublistView(plain, from, to));
        sent += to - from;
        // 每解密完一块就 flush，让浏览器/下载管理器立刻看到进度，
        // 而不是等整文件解密结束才一次性收到（那会表现为「一直 0 B/s」）。
        await res.flush();
      }
      if (sent >= want) break;
    }
    if (sent < want) {
      logp('⚠️ 加密文件解密输出不足: ${meta.id} ($sent/$want)');
    }
    await res.flush();
  } catch (e) {
    logp('❌ 加密文件流式发送失败: ${meta.id} ($e)');
  } finally {
    try {
      await res.close();
    } catch (_) {}
  }
}

// ------------------------------------------------------------
// 转 base64（视觉模型用，32MiB 上限）
// ------------------------------------------------------------
({String b64, String mime, String? error}) dsFileToBase64(String fileID) {
  final meta = getDsFileMeta(fileID);
  if (meta == null) return (b64: '', mime: '', error: '文件不存在');
  if (meta.size > 32 * 1024 * 1024) {
    return (b64: '', mime: '', error: '图片超过 32MiB 上限（DeepSeek API 的限制）');
  }
  final absPath = '$DSFilesBlobDir/${meta.relPath}';
  Uint8List data;
  try {
    data = dsReadPlainFileBytes(absPath, maxBytes: 32 * 1024 * 1024);
  } catch (e) {
    return (b64: '', mime: '', error: '$e');
  }
  if (data.length > 32 * 1024 * 1024) {
    return (b64: '', mime: '', error: '图片超过 32MiB 上限（DeepSeek API 的限制）');
  }
  // MIME 不能只看元数据：上传时缺失或写成 application/octet-stream 的图片
  // 若原样塞进 data: URL，视觉模型会当成未知二进制拒收。以字节为准。
  final mime = dsImageMimeOf(meta, data);
  return (b64: base64.encode(data), mime: mime, error: null);
}
