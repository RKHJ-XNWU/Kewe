// ============================================================
// media_proxy.dart —— 统一媒体代理 / 下载端点
//
// GET /api/dl?u=<远程地址>&name=<文件名>&inline=1
//
// 为什么必须有它（对应「大幅提升可交互性」的需求）：
//   · 搜索卡片里的视频 / 音频要能在聊天窗口里**直接点击播放**；
//     浏览器 <video>/<audio> 需要正确的 Content-Type 且支持 Range（拖动进度）。
//   · 卡片必须有**下载按钮**；跨域直链下载会被 CDN 的
//     Content-Disposition: inline 或防盗链拦成「在新标签页打开」。
//   · 文档（PDF / DOCX / TXT）同理，预览与下载都要可控文件名。
//
// 安全：
//   · 只允许 http/https；
//   · 拒绝 localhost / 私网 / 链路本地地址（SSRF 防护）；
//   · 限制单文件 512MB，超限直接中断；
//   · 透传 Range，不落盘、不缓存到本地磁盘。
// ============================================================

import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'httpsrv.dart' show dsJSONErr, qp;

/// 单文件上限（512MB）：超过即中断，避免被当成大文件下载器。
const int _maxBytes = 512 * 1024 * 1024;

/// 归一化文件名：去掉路径分隔符与控制字符、折叠 `..`、限制长度。
String _safeName(String raw, String fallback) {
  var n = raw.trim();
  if (n.isEmpty) n = fallback;
  n = n.replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1F]'), '_');
  // 防路径穿越：文件名里 `..` 没有任何正当用途（`../../etc/passwd` 这类
  // 名字会原样进 Content-Disposition，浏览器虽然会清洗，服务端不该输出）。
  n = n.replaceAll(RegExp(r'\.{2,}'), '.');
  n = n.replaceAll(RegExp(r'^\.+'), '');
  if (n.length > 120) {
    final dot = n.lastIndexOf('.');
    if (dot > 0 && n.length - dot <= 8) {
      n = '${n.substring(0, 100)}${n.substring(dot)}';
    } else {
      n = n.substring(0, 120);
    }
  }
  return n.isEmpty ? fallback : n;
}

/// 是否是不允许访问的目标（SSRF 防护）。
bool _blockedHost(String host) {
  final h = host.trim().toLowerCase();
  if (h.isEmpty) return true;
  if (h == 'localhost' || h.endsWith('.localhost')) return true;
  if (h == '0.0.0.0' || h == '::1' || h == '[::1]') return true;
  final ip = InternetAddress.tryParse(h);
  if (ip == null) return false;
  if (ip.isLoopback) return true;
  if (ip.type == InternetAddressType.IPv4) {
    final b = ip.rawAddress;
    if (b.length != 4) return false;
    if (b[0] == 10) return true;
    if (b[0] == 127) return true;
    if (b[0] == 169 && b[1] == 254) return true;
    if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true;
    if (b[0] == 192 && b[1] == 168) return true;
    if (b[0] == 100 && b[1] >= 64 && b[1] <= 127) return true;
  } else {
    final b = ip.rawAddress;
    // fc00::/7（唯一本地）与 fe80::/10（链路本地）
    if (b.length == 16 && (b[0] & 0xFE) == 0xFC) return true;
    if (b.length == 16 && b[0] == 0xFE && (b[1] & 0xC0) == 0x80) return true;
  }
  return false;
}

/// 常见 CDN（字节系 / TikTok / 微博 / 小红书）会用 `.image`、`.img` 之类
/// **占位后缀**，真实格式只能看 Content-Type。这些后缀绝不能当扩展名用，
/// 否则下载下来就是 `download.image` 这种「没有格式」的文件，手机相册/播放器
/// 都无法按图片识别。
const Set<String> _placeholderExts = <String>{
  'image',
  'images',
  'img',
  'imgs',
  'photo',
  'photos',
  'pic',
  'pics',
  'media',
  'file',
  'files',
  'download',
  'downloads',
  'binary',
  'blob',
  'stream',
  'data',
  'asset',
  'assets',
  'resource',
  'origin',
  'raw',
  'src',
  'tmp',
  'temp',
};

/// 代理选择。
///
/// Dart 的 `HttpClient` 没有显式设置 `findProxy` 时会读 `http_proxy` /
/// `https_proxy` 环境变量；当值形如 `http://user:@host:port`（密码为空）时，
/// 真正的连接阶段会抛 `HttpException: Invalid proxy configuration`，
/// 整条请求直接失败——表现就是「图片/视频下载全挂」。
///
/// 下载只是取公网媒体，任何代理异常都必须退回直连，不能让下载功能瘫痪。
String _proxySelector(Uri uri) {
  final host = uri.host.toLowerCase();
  if (host == '127.0.0.1' || host == 'localhost' || host == '::1') {
    return 'DIRECT';
  }
  try {
    final p = HttpClient.findProxyFromEnvironment(uri).trim();
    if (p.isEmpty) return 'DIRECT';
    final m = RegExp(r'^PROXY\s+(.+)$', caseSensitive: false).firstMatch(p);
    if (m == null) return 'DIRECT';
    final authority = m.group(1)!.trim();
    final at = authority.lastIndexOf('@');
    if (at >= 0) {
      final userinfo = authority.substring(0, at);
      final colon = userinfo.indexOf(':');
      // `user:@host`：密码为空，Dart 判定非法配置
      if (colon < 0 || colon == userinfo.length - 1) return 'DIRECT';
    }
    return 'PROXY $authority';
  } catch (_) {
    return 'DIRECT';
  }
}

/// 从文件头（magic bytes）判断格式，用于上游完全没给 Content-Type 的兜底。
String _extOfMagic(List<int> b) {
  bool at(int i, List<int> sig) {
    if (b.length < i + sig.length) return false;
    for (var k = 0; k < sig.length; k++) {
      if (b[i + k] != sig[k]) return false;
    }
    return true;
  }

  List<int> a(String s) => s.codeUnits;
  if (at(0, <int>[0xFF, 0xD8, 0xFF])) return 'jpg';
  if (at(0, <int>[0x89, 0x50, 0x4E, 0x47])) return 'png';
  if (at(0, a('GIF8'))) return 'gif';
  if (at(0, a('RIFF'))) {
    if (at(8, a('WEBP'))) return 'webp';
    if (at(8, a('WAVE'))) return 'wav';
    return '';
  }
  if (at(0, <int>[0x42, 0x4D])) return 'bmp';
  if (at(0, a('%PDF'))) return 'pdf';
  if (at(0, <int>[0x50, 0x4B, 0x03, 0x04])) return 'zip';
  if (at(0, a('OggS'))) return 'ogg';
  if (at(0, a('fLaC'))) return 'flac';
  if (at(0, a('ID3'))) return 'mp3';
  if (at(0, <int>[0xFF, 0xFB]) ||
      at(0, <int>[0xFF, 0xF3]) ||
      at(0, <int>[0xFF, 0xF2])) {
    return 'mp3';
  }
  if (at(4, a('ftyp'))) {
    if (at(8, a('avif')) || at(8, a('avis'))) return 'avif';
    if (at(8, a('heic')) || at(8, a('heix')) || at(8, a('mif1'))) {
      return 'heic';
    }
    if (at(8, a('qt  '))) return 'mov';
    return 'mp4';
  }
  return '';
}

String _extOf(String path) {
  final p = path.toLowerCase();
  final dot = p.lastIndexOf('.');
  if (dot < 0 || dot == p.length - 1) return '';
  final e = p.substring(dot + 1);
  if (e.length > 6) return '';
  // 占位后缀不是格式，当作「没有后缀」处理
  if (_placeholderExts.contains(e)) return '';
  if (!RegExp(r'^[a-z0-9]+$').hasMatch(e)) return '';
  return e;
}

/// Content-Type → 扩展名。识别不了时返回空串，调用方再退回 URL 后缀。
String _extOfMime(String mime) {
  final m = mime.toLowerCase().split(';').first.trim();
  if (m.isEmpty) return '';
  const map = <String, String>{
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/pjpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
    'image/svg+xml': 'svg',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'image/tiff': 'tiff',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-m4v': 'm4v',
    'video/x-matroska': 'mkv',
    'video/mpeg': 'mpeg',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/flac': 'flac',
    'audio/webm': 'weba',
    'audio/opus': 'opus',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/json': 'json',
    'text/plain': 'txt',
    'text/csv': 'csv',
  };
  final hit = map[m];
  if (hit != null) return hit;
  for (final prefix in <String>['image/', 'video/', 'audio/']) {
    if (m.startsWith(prefix)) {
      final sub = m.substring(prefix.length).replaceAll('x-', '');
      if (RegExp(r'^[a-z0-9]+$').hasMatch(sub) && sub.length <= 6) return sub;
    }
  }
  return '';
}

/// 给文件名补上 / 纠正扩展名。
///
/// - `base` 已带正确后缀 → 原样返回
/// - 带占位或错误后缀（`download.image`、`图.png` 实际是 jpeg）→ 替换
/// - 没有后缀（`图片`、`标题`）→ 追加
String _nameWithExt(String base, String ext) {
  var n = base.trim();
  if (ext.isEmpty) return n;
  if (n.isEmpty) return 'download.$ext';
  final dot = n.lastIndexOf('.');
  if (dot > 0) {
    final cur = n.substring(dot + 1).toLowerCase();
    if (cur == ext) return n;
    final looksReal =
        cur.length <= 6 && RegExp(r'^[a-z0-9]+$').hasMatch(cur);
    if (looksReal) {
      // 形如 download.image / photo.png（实际 jpeg）：用真实格式替换
      return '${n.substring(0, dot)}.$ext';
    }
    return '$n.$ext';
  }
  return '$n.$ext';
}

/// 计算下载文件名（公开纯函数，`/api/dl` 与测试共用同一份逻辑）。
///
/// 扩展名优先级：`forceExt`（文件头嗅探结果）→ 上游 `Content-Type`
/// → 上游 `content-disposition` 里的文件名 → URL 路径后缀（已过滤 `.image`
/// 这类占位后缀）。随后用真实扩展名纠正 `base` 的错误/占位后缀：
/// `download.image` + jpeg → `download.jpg`，`图.png` + 实际 jpeg → `图.jpg`。
({String name, String ext}) dscDownloadName({
  required String rawName,
  required String mime,
  required String urlPath,
  String? upstreamCD,
  String forceExt = '',
}) {
  final cdName = _nameFromCD(upstreamCD);
  var ext = forceExt;
  if (ext.isEmpty) ext = _extOfMime(mime);
  if (ext.isEmpty) ext = _extOf(cdName);
  if (ext.isEmpty) ext = _extOf(urlPath);
  final trimmed = rawName.trim();
  final base = trimmed.isNotEmpty ? trimmed : cdName;
  final fallback = ext.isEmpty ? 'download' : 'download.$ext';
  final name = _safeName(_nameWithExt(base.isEmpty ? fallback : base, ext),
      fallback);
  return (name: name, ext: ext);
}

/// 从上游 `content-disposition` 里抠文件名，用于 Content-Type 缺失时的兜底。
String _nameFromCD(String? cd) {
  if (cd == null || cd.isEmpty) return '';
  // filename*=UTF-8''xxx 优先（可能带百分号编码）
  final star = RegExp(r"filename\*\s*=\s*UTF-8''([^;]+)", caseSensitive: false)
      .firstMatch(cd);
  if (star != null) {
    try {
      final v = Uri.decodeComponent(star.group(1)!.trim());
      if (v.isNotEmpty) return v;
    } catch (_) {}
  }
  final plain =
      RegExp(r'filename\s*=\s*"?([^";]+)"?', caseSensitive: false).firstMatch(cd);
  if (plain != null) {
    final v = plain.group(1)!.trim();
    if (v.isNotEmpty) return v;
  }
  return '';
}

String _mimeOf(String ext) {
  switch (ext) {
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'm4v':
      return 'video/x-m4v';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'ogg':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'pdf':
      return 'application/pdf';
    case 'txt':
      return 'text/plain; charset=utf-8';
    case 'md':
      return 'text/markdown; charset=utf-8';
    case 'csv':
      return 'text/csv; charset=utf-8';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'zip':
      return 'application/zip';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'application/octet-stream';
  }
}

/// GET /api/dl?u=...&name=...&inline=1
///
/// inline=1 → 浏览器内联播放/预览（视频、音频、PDF）
/// 否则     → 强制下载（attachment + 文件名）
Future<void> handleDl(HttpRequest req) async {
  if (req.method != 'GET' && req.method != 'HEAD') {
    await dsJSONErr(req.response, 405, 'Method not allowed');
    return;
  }
  final raw = qp(req, 'u').trim();
  if (raw.isEmpty) {
    await dsJSONErr(req.response, 400, '缺少媒体地址');
    return;
  }
  Uri uri;
  try {
    uri = Uri.parse(raw);
  } catch (_) {
    await dsJSONErr(req.response, 400, '媒体地址无效');
    return;
  }
  if (uri.scheme != 'http' && uri.scheme != 'https') {
    await dsJSONErr(req.response, 400, '只支持 http/https');
    return;
  }
  if (_blockedHost(uri.host)) {
    await dsJSONErr(req.response, 403, '目标地址不允许访问');
    return;
  }

  final inline = qp(req, 'inline') == '1';
  final urlExt = _extOf(uri.path);
  final rawName = qp(req, 'name').trim();

  final client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 20)
    ..findProxy = _proxySelector
    ..userAgent =
        'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) '
            'Chrome/143.0.0.0 Mobile Safari/537.36';

  HttpClientRequest up;
  try {
    up = await client.getUrl(uri).timeout(const Duration(seconds: 20));
    // 透传 Range：视频/音频拖动进度条必须依赖它
    final range = req.headers.value(HttpHeaders.rangeHeader);
    if (range != null && range.isNotEmpty) {
      up.headers.set(HttpHeaders.rangeHeader, range);
    }
    up.headers.set(HttpHeaders.acceptHeader, '*/*');
    // 部分 CDN 校验 Referer，带上源站自身
    up.headers.set(HttpHeaders.refererHeader, '${uri.scheme}://${uri.host}/');
    final resp = await up.close().timeout(const Duration(seconds: 25));

    if (resp.statusCode >= 400) {
      client.close(force: true);
      await dsJSONErr(req.response, resp.statusCode, '媒体源返回 ${resp.statusCode}');
      return;
    }

    final len = resp.contentLength;
    if (len > _maxBytes) {
      client.close(force: true);
      await dsJSONErr(req.response, 413, '文件超过 512MB，已拒绝');
      return;
    }

    final out = req.response;
    out.statusCode = resp.statusCode; // 200 或 206
    final upType = resp.headers.value(HttpHeaders.contentTypeHeader);
    final mime = (upType != null && upType.isNotEmpty)
        ? upType
        : _mimeOf(urlExt);
    out.headers.set(HttpHeaders.contentTypeHeader, mime);

    // ★ 扩展名以「真实格式」为准，而不是 URL 后缀：
    //   1) Content-Type 最可信（image/jpeg → .jpg）；
    //   2) 其次看上游 content-disposition 里的文件名；
    //   3) 最后才退回 URL 后缀（且已过滤 .image 这类占位）。
    //   旧实现直接用 URL 后缀，字节系 CDN 的 `.image` 会原样变成
    //   `download.image`，下载后手机完全不认这是图片。
    final cdRaw = resp.headers.value('content-disposition');
    var dl = dscDownloadName(
      rawName: rawName,
      mime: mime,
      urlPath: uri.path,
      upstreamCD: cdRaw,
    );
    var name = dl.name;

    if (len >= 0) out.headers.contentLength = len;

    // 透传分片相关头，保证 <video> 能 seek
    for (final h in <String>[
      HttpHeaders.acceptRangesHeader,
      HttpHeaders.contentRangeHeader,
      'etag',
      HttpHeaders.lastModifiedHeader,
    ]) {
      final v = resp.headers.value(h);
      if (v != null && v.isNotEmpty) out.headers.set(h, v);
    }
    out.headers.set(
      'content-disposition',
      _contentDisposition(name, inline),
    );
    out.headers.set('X-Content-Type-Options', 'nosniff');
    if (inline) {
      out.headers.set('Cache-Control', 'public, max-age=3600');
    }

    if (req.method == 'HEAD') {
      await out.close();
      client.close(force: true);
      return;
    }

    // 上游既没给 Content-Type、URL 和文件名里也没有可用后缀时（个别 CDN
    // 会把图片挂成 application/octet-stream + 无后缀路径），读文件头嗅探
    // 真实格式。只在体积可控（<= 8MB）时做，避免把大文件整体读进内存。
    //
    // 注意：一旦进入这个分支，上游流会被读空，所以必须用缓冲结果写出；
    // 任何异常都视为「嗅探失败」，直接把已缓冲内容原样交付（不丢字节）。
    if (dl.ext.isEmpty && len >= 0 && len <= 8 * 1024 * 1024) {
      final bb = BytesBuilder(copy: false);
      try {
        await for (final chunk in resp) {
          bb.add(chunk);
        }
      } catch (_) {
        // 上游中断：把已收到的部分照常交付
      }
      final data = bb.takeBytes();
      if (data.isNotEmpty) {
        final sniff = _extOfMagic(data);
        if (sniff.isNotEmpty) {
          dl = dscDownloadName(
            rawName: rawName,
            mime: mime,
            urlPath: uri.path,
            upstreamCD: cdRaw,
            forceExt: sniff,
          );
          name = dl.name;
          out.headers.set(
              'content-disposition', _contentDisposition(name, inline));
        }
        if (len >= 0) out.headers.contentLength = data.length;
        try {
          out.add(data);
          await out.close();
        } catch (_) {}
        client.close(force: true);
        return;
      }
    }

    var sent = 0;
    try {
      await for (final chunk in resp) {
        sent += chunk.length;
        if (sent > _maxBytes) break;
        out.add(chunk);
        await out.flush();
      }
    } catch (_) {
      // 上游中断：不抛出，尽量把已收到的内容交付
    }
    try {
      await out.close();
    } catch (_) {}
    client.close(force: true);
  } catch (e) {
    client.close(force: true);
    try {
      await dsJSONErr(req.response, 502, '获取媒体失败：$e');
    } catch (_) {}
  }
}

/// Content-Disposition：ASCII 文件名 + RFC 5987 的 UTF-8 文件名双写，
/// 中文文件名在 Android WebView / Chrome 下才不会变成乱码。
String _contentDisposition(String name, bool inline) {
  final disp = inline ? 'inline' : 'attachment';
  final ascii = name.replaceAll(RegExp(r'[^\x20-\x7E]'), '_').replaceAll('"', '');
  final encoded = Uri.encodeComponent(name);
  return '$disp; filename="$ascii"; filename*=UTF-8\'\'$encoded';
}
