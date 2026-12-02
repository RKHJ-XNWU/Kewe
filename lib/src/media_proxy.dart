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

import 'httpsrv.dart' show dsJSONErr, qp;

/// 单文件上限（512MB）：超过即中断，避免被当成大文件下载器。
const int _maxBytes = 512 * 1024 * 1024;

/// 归一化文件名：去掉路径分隔符与控制字符，限制长度。
String _safeName(String raw, String fallback) {
  var n = raw.trim();
  if (n.isEmpty) n = fallback;
  n = n.replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1F]'), '_');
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

String _extOf(String path) {
  final p = path.toLowerCase();
  final dot = p.lastIndexOf('.');
  if (dot < 0 || dot == p.length - 1) return '';
  final e = p.substring(dot + 1);
  return e.length > 6 ? '' : e;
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
  final ext = _extOf(uri.path);
  final fallbackName = ext.isEmpty ? 'download' : 'download.$ext';
  final name = _safeName(qp(req, 'name'), fallbackName);

  final client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 20)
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
        : _mimeOf(ext);
    out.headers.set(HttpHeaders.contentTypeHeader, mime);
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
