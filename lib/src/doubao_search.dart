// ============================================================
// doubao_search.dart —— 豆包搜索 Global 版（融合信息搜索）
//
// 官方文档：
//   https://docs.volcengine.com/docs/networked-search/doubao-search-global-edition
//   接口：POST https://open.feedcoopapi.com/search_api/global_search
//   鉴权：Authorization: Bearer <豆包搜索 API Key>
//
// 能力：
//   · web    —— 以文搜文
//   · image  —— 以文搜图
//   · visual —— 以图搜图（ImageQuery.Url 或 ImageQuery.ImageBase64）
//
// 计费（官方）：
//   · 每个火山账号每月 500 次免费（Global/Custom 共用，不区分 SearchType）
//   · 超出后 Global 版 web 搜索 0.020 元/次，按量日结
//
// 本文件只负责真实调用与结果整形，不伪造成功；任何网络/鉴权/参数错误
// 都会带着官方 RequestId 与错误信息返回。
// ============================================================

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'doubao.dart';
import 'globals.dart';
import 'httpsrv.dart';
import 'net.dart';

const String dbGlobalSearchUrl =
    'https://open.feedcoopapi.com/search_api/global_search';

class DbSearchSnippet {
  final String type;
  final String text;
  final String imageUrl;
  final String alt;
  final int width;
  final int height;
  const DbSearchSnippet({
    this.type = 'text',
    this.text = '',
    this.imageUrl = '',
    this.alt = '',
    this.width = 0,
    this.height = 0,
  });
}

class DbSearchDoc {
  final int rank;
  final String title;
  final String url;
  final String host;
  final List<DbSearchSnippet> snippets;
  const DbSearchDoc({
    this.rank = 0,
    this.title = '',
    this.url = '',
    this.host = '',
    this.snippets = const <DbSearchSnippet>[],
  });

  String get text {
    final parts = <String>[];
    for (final s in snippets) {
      if (s.text.trim().isNotEmpty) parts.add(s.text.trim());
    }
    return parts.join('\n');
  }

  List<String> get images {
    final out = <String>[];
    for (final s in snippets) {
      if (s.type == 'image' && s.imageUrl.trim().isNotEmpty) {
        out.add(s.imageUrl.trim());
      }
    }
    return out;
  }
}

class DbSearchResult {
  final bool ok;
  final String searchType;
  final String query;
  final String requestId;
  final int total;
  final List<DbSearchDoc> docs;
  final String error;
  final int httpStatus;
  const DbSearchResult({
    required this.ok,
    required this.searchType,
    required this.query,
    this.requestId = '',
    this.total = 0,
    this.docs = const <DbSearchDoc>[],
    this.error = '',
    this.httpStatus = 0,
  });
}

String dbSearchModeOfQuery(String q) {
  final s = q.toLowerCase();
  const imageWords = <String>[
    '图片',
    '照片',
    '壁纸',
    '头像',
    '海报',
    '插画',
    '找图',
    '搜图',
    '配图',
    '素材',
    'image',
    'photo',
    'picture',
    'wallpaper',
    'poster',
  ];
  for (final w in imageWords) {
    if (s.contains(w)) return 'image';
  }
  return 'web';
}

Map<String, dynamic> _asMap(Object? v) => v is Map
    ? v.map((Object? k, Object? e) => MapEntry<String, dynamic>('$k', e))
    : <String, dynamic>{};
List<dynamic> _asList(Object? v) => v is List ? v : const <dynamic>[];
String _s(Object? v) => v == null ? '' : '$v';
int _i(Object? v) => int.tryParse('${v ?? ''}') ?? 0;

Future<(int, String)> _postJson(
    String url, Map<String, String> headers, Map<String, dynamic> body) async {
  Future<(int, String)> once(HttpClient client) async {
    final req = await client.postUrl(Uri.parse(url));
    req.headers.contentType = ContentType.json;
    headers.forEach(req.headers.set);
    req.write(jsonEncode(body));
    final res = await req.close();
    final txt = await res.transform(utf8.decoder).join();
    return (res.statusCode, txt);
  }

  try {
    return await once(globalHTTPClient).timeout(const Duration(seconds: 25));
  } catch (e) {
    // 代理失效时直连重试一次。豆包搜索域名在国内可直连。
    try {
      return await once(directHTTPClient).timeout(const Duration(seconds: 25));
    } catch (e2) {
      throw Exception('连接豆包搜索失败：$e2');
    }
  }
}

/// 调用豆包搜索 Global 版。
///
/// [searchType] 为 web / image / visual。
/// visual 时必须提供 [imageBytes] 或 [imageUrl] 之一。
Future<DbSearchResult> dbGlobalSearch({
  required String apiKey,
  required String query,
  String searchType = 'web',
  Uint8List? imageBytes,
  String imageUrl = '',
  int docCount = 10,
  int maxSnippetLength = 800,
}) async {
  final key = apiKey.trim();
  final type = searchType.trim().toLowerCase();
  final q = query.trim();
  if (key.isEmpty) {
    return DbSearchResult(
      ok: false,
      searchType: type,
      query: q,
      httpStatus: 400,
      error: '豆包搜索 API Key 未配置（设置 → 豆包設定 → 豆包搜索 API Key）',
    );
  }
  if (type != 'visual' && q.isEmpty) {
    return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        httpStatus: 400,
        error: '搜索关键词不能为空');
  }
  if (type == 'visual' && imageBytes == null && imageUrl.trim().isEmpty) {
    return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        error: '以图搜图需要图片（Base64 或 URL）');
  }
  if (!const <String>['web', 'image', 'visual'].contains(type)) {
    return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        error: '不支持的 SearchType：$type（仅 web/image/visual）');
  }

  var count = docCount.clamp(1, 20);
  if (type == 'image' && docCount <= 0) count = 5;
  if (type == 'visual' && docCount <= 0) count = 10;
  final snippet = maxSnippetLength.clamp(1, 3000);

  final body = <String, dynamic>{
    'SearchType': type,
    'Query': q.length > 100 ? q.substring(0, 100) : q,
    'DocCount': count,
    'MaxSnippetLength': snippet,
  };
  if (type == 'web') {
    body['MaxImageCountPerDoc'] = 3;
  } else if (type == 'image') {
    body['MaxImageCountPerDoc'] = 5;
  } else {
    final img = <String, dynamic>{};
    if (imageUrl.trim().isNotEmpty) {
      img['Url'] = imageUrl.trim();
    } else {
      img['ImageBase64'] = base64Encode(imageBytes!);
    }
    body['ImageQuery'] = img;
  }

  final endpoint = (getEnv('KEWE_DOUBAO_SEARCH_URL') ?? '').trim().isNotEmpty
      ? getEnv('KEWE_DOUBAO_SEARCH_URL')!.trim()
      : dbGlobalSearchUrl;
  try {
    final (code, text) = await _postJson(
      endpoint,
      <String, String>{'Authorization': 'Bearer $key'},
      body,
    );
    Map<String, dynamic> root = <String, dynamic>{};
    try {
      root = _asMap(jsonDecode(text));
    } catch (_) {
      return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        httpStatus: code,
        error: '豆包搜索返回非 JSON（HTTP $code）：${text.length > 500 ? text.substring(0, 500) : text}',
      );
    }
    final meta = _asMap(root['ResponseMetadata']);
    final requestId = _s(meta['RequestId']);
    final metaErr = _asMap(meta['Error']);
    final resultRaw = root['Result'];
    if (code < 200 || code >= 300) {
      final msg = _s(metaErr['Message']).isNotEmpty
          ? _s(metaErr['Message'])
          : _s(_asMap(resultRaw)['ErrorMsg']);
      return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        requestId: requestId,
        httpStatus: code,
        error: '豆包搜索 HTTP $code${msg.isEmpty ? '' : '：$msg'}',
      );
    }
    if (resultRaw == null) {
      final msg = _s(metaErr['Message']).isNotEmpty
          ? _s(metaErr['Message'])
          : '搜索失败（Result 为空）';
      return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        requestId: requestId,
        httpStatus: code,
        error: msg,
      );
    }
    final result = _asMap(resultRaw);
    final errCode = _i(result['ErrorCode']);
    final errMsg = _s(result['ErrorMsg']);
    if (errCode != 0) {
      return DbSearchResult(
        ok: false,
        searchType: type,
        query: q,
        requestId: requestId,
        httpStatus: code,
        error: '豆包搜索错误 $errCode${errMsg.isEmpty ? '' : '：$errMsg'}',
      );
    }

    final docs = <DbSearchDoc>[];
    for (final raw in _asList(result['Documents'])) {
      final d = _asMap(raw);
      final hostInfo = _asMap(d['HostInfo']);
      final snippets = <DbSearchSnippet>[];
      for (final sr in _asList(d['Snippet'])) {
        final sm = _asMap(sr);
        final im = _asMap(sm['Image']);
        snippets.add(DbSearchSnippet(
          type: _s(sm['Type']).isEmpty ? 'text' : _s(sm['Type']),
          text: _s(sm['Text']),
          imageUrl: _s(im['ImageUrl']),
          alt: _s(im['Alt']),
          width: _i(im['Width']),
          height: _i(im['Height']),
        ));
      }
      docs.add(DbSearchDoc(
        rank: _i(d['Rank']),
        title: _s(d['Title']),
        url: _s(d['Url']),
        host: _s(hostInfo['Host']).isEmpty ? _s(hostInfo['SiteName']) : _s(hostInfo['Host']),
        snippets: snippets,
      ));
    }
    return DbSearchResult(
      ok: true,
      searchType: type,
      query: q,
      requestId: requestId,
      total: _i(result['TotalDocCount']),
      docs: docs,
      httpStatus: code,
    );
  } catch (e) {
    return DbSearchResult(
      ok: false,
      searchType: type,
      query: q,
      error: '$e',
    );
  }
}

String _searchTypeLabel(String type) {
  switch (type) {
    case 'image':
      return '以文搜图';
    case 'visual':
      return '以图搜图';
    default:
      return '以文搜文';
  }
}

/// 整形为送给语言模型的上下文。保留 URL，要求模型按来源引用。
String dbSearchContext(DbSearchResult r, {int maxDocs = 8}) {
  if (!r.ok) return '';
  final sb = StringBuffer();
  sb.writeln('【豆包搜索 Global 版 · ${_searchTypeLabel(r.searchType)}】');
  sb.writeln('query: ${r.query.isEmpty ? '（图片检索）' : r.query}');
  if (r.requestId.isNotEmpty) sb.writeln('request_id: ${r.requestId}');
  sb.writeln('说明：以下内容来自豆包搜索实时结果。回答时优先使用这些结果；'
      '引用事实时保留来源 URL，不要声称来自其他搜索通道。');
  if (r.docs.isEmpty) {
    sb.writeln('（本次没有返回结果。若无法回答，请如实说明没有检索到，不要编造来源。）');
    return sb.toString();
  }
  final n = r.docs.length > maxDocs ? maxDocs : r.docs.length;
  for (var i = 0; i < n; i++) {
    final d = r.docs[i];
    sb.writeln('${i + 1}. ${d.title.isEmpty ? '(无标题)' : d.title}');
    if (d.url.isNotEmpty) sb.writeln('   URL: ${d.url}');
    if (d.host.isNotEmpty) sb.writeln('   来源: ${d.host}');
    final txt = d.text;
    if (txt.isNotEmpty) {
      final t = txt.length > 900 ? '${txt.substring(0, 900)}…' : txt;
      sb.writeln('   摘要: ${t.replaceAll('\n', ' ')}');
    }
    final imgs = d.images;
    for (var j = 0; j < imgs.length && j < 4; j++) {
      sb.writeln('   图片: ${imgs[j]}');
    }
  }
  if (r.total > n) sb.writeln('……另有 ${r.total - n} 条结果未展开。');
  return sb.toString();
}

String dbSearchToolText(DbSearchResult r) {
  if (!r.ok) return '豆包搜索失败：${r.error}';
  final sb = StringBuffer('✅ 豆包搜索 Global 版（${_searchTypeLabel(r.searchType)}）'
      '返回 ${r.docs.length}/${r.total} 条：\n');
  for (var i = 0; i < r.docs.length && i < 12; i++) {
    final d = r.docs[i];
    sb.writeln('${i + 1}. ${d.title}');
    if (d.url.isNotEmpty) sb.writeln('   链接：${d.url}');
    if (d.host.isNotEmpty) sb.writeln('   来源：${d.host}');
    if (d.text.isNotEmpty) {
      final t = d.text.length > 1200 ? '${d.text.substring(0, 1200)}…' : d.text;
      sb.writeln('   摘要：${t.replaceAll('\n', ' ')}');
    }
    for (final u in d.images.take(3)) {
      sb.writeln('   图片：$u');
    }
  }
  if (r.requestId.isNotEmpty) sb.writeln('request_id：${r.requestId}');
  return sb.toString();
}

/// POST /api/doubao/search
/// body: {query, mode?: web|image|visual, imageBase64?, imageUrl?, docCount?}
Future<void> handleDbSearch(HttpRequest req) async {
  if (req.method != 'POST') {
    await dsJSONErr(req.response, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req, limit: 32 * 1024 * 1024);
  } catch (_) {
    await dsJSONErr(req.response, 400, '无效的请求体');
    return;
  }
  final cfg = getDbConfig();
  final key = mStr(body, 'apiKey').trim().isEmpty
      ? cfg.doubaoSearchApiKey
      : mStr(body, 'apiKey').trim();
  final q = mStr(body, 'query').trim();
  var mode = mStr(body, 'mode').trim().toLowerCase();
  if (mode.isEmpty) mode = dbSearchModeOfQuery(q);
  Uint8List? bytes;
  final b64 = mStr(body, 'imageBase64').trim();
  if (b64.isNotEmpty) {
    try {
      bytes = base64Decode(b64);
    } catch (_) {
      await dsJSONErr(req.response, 400, 'imageBase64 不是合法 Base64');
      return;
    }
  }
  final r = await dbGlobalSearch(
    apiKey: key,
    query: q,
    searchType: mode,
    imageBytes: bytes,
    imageUrl: mStr(body, 'imageUrl').trim(),
    docCount: int.tryParse('${body['docCount'] ?? ''}') ?? 10,
    maxSnippetLength: int.tryParse('${body['maxSnippetLength'] ?? ''}') ?? 800,
  );
  if (!r.ok) {
    await dsJSONErr(req.response, r.httpStatus == 0 ? 502 : r.httpStatus,
        r.error);
    return;
  }
  await dsJSONOk(req.response, 200, <String, dynamic>{
    'success': true,
    'searchType': r.searchType,
    'query': r.query,
    'requestId': r.requestId,
    'total': r.total,
    'freeQuota': '每月 500 次免费（Global/Custom 共用）',
    'overagePrice': '0.020 元/次（Global 版 web 搜索，按量日结）',
    'docs': r.docs
        .map((d) => <String, dynamic>{
              'rank': d.rank,
              'title': d.title,
              'url': d.url,
              'host': d.host,
              'text': d.text,
              'images': d.images,
            })
        .toList(),
  });
}
