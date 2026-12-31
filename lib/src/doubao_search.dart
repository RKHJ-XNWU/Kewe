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
import 'sha256.dart';

const String dbGlobalSearchUrl =
    'https://open.feedcoopapi.com/search_api/global_search';

class DbSearchSnippet {
  final String type;
  final String text;
  final String imageUrl;
  final String alt;
  final String thumbnailUrl;
  final int width;
  final int height;
  const DbSearchSnippet({
    this.type = 'text',
    this.text = '',
    this.imageUrl = '',
    this.alt = '',
    this.thumbnailUrl = '',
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

  /// 原始图片地址（未代理），用于服务端自己取图 / 校验可达性。
  ///
  /// ★ 一张图只给一个地址：搜索服务对同一张图会同时返回「缩略图」和
  ///   「原图」（同一资产的不同尺寸 URL）。两个都给模型，模型就会在正文
  ///   里输出两张几乎一样的图，用户看到的就是「图片重复」。
  List<String> get rawImages {
    final out = <String>[];
    final seen = <String>{};
    for (final s in snippets) {
      if (s.type != 'image') continue;
      for (final raw in <String>[s.thumbnailUrl.trim(), s.imageUrl.trim()]) {
        if (raw.isEmpty ||
            !(raw.startsWith('http://') || raw.startsWith('https://'))) {
          continue;
        }
        if (!seen.add(dbImageFingerprint(raw))) continue;
        out.add(raw);
        break;
      }
    }
    return out;
  }

  /// 同源代理路径（前端直接用作 <img src>）。
  ///
  /// 走本机稳定短地址 `?h=<hash>`（见 `dbSearchImageStablePath`）：豆包图搜
  /// 返回的是绑定出口 IP + 有效期的签名 CDN 链接，而聊天记录长期保留，
  /// 地址与字节都得在本机留得住。登记失败时它会自己退回旧的 `?u=` 长地址，
  /// 所以这里拿到的永远不会是一条解析不出来的死链。
  List<String> get images =>
      rawImages.map(dbSearchImageStablePath).toList(growable: false);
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

/// 用户是否在「要生成图片」而不是「要找图片」。
/// 生图意图不该触发图搜，否则会把「画一张猫」当成搜图。
bool dbIsImageGenIntent(String q) {
  final s = q.toLowerCase();
  const genWords = <String>[
    // 中文
    '生成图片', '生成图像', '生成一张', '画一张', '画一幅', '画个', '画一个',
    '绘制', '做一张图', '帮我画', '帮我生成', '出图', '文生图',
    // 英文
    'draw ', 'generate an image', 'generate a picture', 'create an image',
    'make an image', 'text to image', 'text-to-image',
    // 日文
    '画像を生成', '絵を描', 'イラストを描', '生成して',
    // 韩文
    '이미지 생성', '그려', '그림 그려',
    // 俄文
    'нарисуй', 'сгенерируй изображение',
    // 法文
    'génère une image', 'dessine',
  ];
  for (final w in genWords) {
    if (s.contains(w)) return true;
  }
  return false;
}

/// 按关键词意图判定豆包原生搜索类型：
///   visual（图搜图，仅当本轮带图且要求找相似/识别）、image（文搜图）、web。
/// [hasImage] 由调用方传入「本轮是否带图片附件」。
String dbSearchModeOfQuery(String q, {bool hasImage = false}) {
  // ★ 用户硬规则（2026-12-28）：带图就无条件图搜图（visual），
  //   不再看文字里有没有「相似 / 同款 / 这是哪」这类信号。
  if (hasImage) return 'visual';
  if (dbIsImageGenIntent(q)) return 'web';
  final s = q.toLowerCase();
  for (final w in _imageQueryWords) {
    if (s.contains(w)) return 'image';
  }
  // 单字「图」也算提到图片（排除 试图 / 意图 / 地图 / 构图 这类非图片词）。
  if (_mentionsImageCharDb(q)) return 'image';
  return 'web';
}

/// 单字「图」的误判词：这些词里的「图」不是“要图片”。
final RegExp _imageCharNoiseDbRe = RegExp(
  r'试图|意图|贪图|妄图|地图|蓝图|版图|构图|图书|图表|图谱|图解|绘图|制图|图谋|'
  r'\bmap\b|\bchart\b|\bdiagram\b',
  caseSensitive: false,
);

/// 文本里是否真的提到了「图」（删掉非图片词后仍有「图」）。
bool _mentionsImageCharDb(String q) {
  if (!q.contains('图')) return false;
  return q.replaceAll(_imageCharNoiseDbRe, '').contains('图');
}

/// 文搜图的图片词（六语）。
const List<String> _imageQueryWords = <String>[
  // 中文
  '图片', '照片', '图像', '壁纸', '头像', '海报', '插画', '插圖', '插图',
  '找图', '搜图', '搜图片', '图搜', '配图', '素材', '截图', '长什么样',
  '来点图', '给我图', '看图', '找几张', '相似图', '同款图', '高清图',
  '这张图', '这个图', '这幅图', '图里是什么', '图中是什么',
  '相似图片', '类似图片', '相似的图', '类似的图', '差不多的图', '像这样的图',
  '这种图', '那种图', '找张图', '来张图', '发张图', '给我张图', '高清大图',
  '无版权图', '免版权', '素材图', '参考图', '示意图', '实物图', '细节图',
  // 英文
  'image', 'photo', 'picture', 'wallpaper', 'poster', 'illustration',
  'look like', 'show me', 'thumbnail', 'avatar', 'similar image',
  // 日文
  '画像', '写真', '壁紙', 'アイコン', 'イラスト', 'ポスター', '似ている画像',
  // 韩文
  '이미지', '사진', '배경화면', '아이콘', '일러스트',
  // 俄文
  'картинк', 'изображени', 'фото', 'обои',
  // 法文
  'fond d’écran', "fond d'ecran",
];

Map<String, dynamic> _asMap(Object? v) => v is Map
    ? v.map((Object? k, Object? e) => MapEntry<String, dynamic>('$k', e))
    : <String, dynamic>{};
List<dynamic> _asList(Object? v) => v is List ? v : const <dynamic>[];
String _s(Object? v) => v == null ? '' : '$v';
int _i(Object? v) => int.tryParse('${v ?? ''}') ?? 0;

/// 把外部图片地址转成本机同源代理，避免浏览器直连被防盗链拦成破图。
String dbSearchImageProxyPath(String raw) {
  final u = raw.trim();
  if (u.isEmpty) return '';
  if (u.startsWith('/api/doubao/search/image')) return u;
  return '/api/doubao/search/image?u=${Uri.encodeComponent(u)}';
}

// ------------------------------------------------------------
// 搜索结果图片 · 短链登记表（只登记地址，不落盘图片字节）
//
// 图搜返回的图片是「临时直链」：官方文档写明 7 天过期（410），链接被改写
// 或失效返回 404（body 是 {"error":{"message":"Image not found", ...}}）。
// 聊天记录会长期保留，靠临时直链迟早裂图；模型抄写 300+ 字符的长链也
// 容易错一个字符，浏览器只会看到一段 404 JSON。
//
// 做法：把「原始地址 → 16 位 hash」登记一次，聊天正文只写短地址
// `/api/doubao/search/image?h=<hash>`。
//
// 双向映射（查表）：
//   · hash → 原始地址：`<hash>.url` 文件（一个 hash 一个文件，内容一行 URL）
//   · 原始地址 → hash：`_searchImageHash(url)` —— sha256 前 8 字节的纯函数
//   两个方向互为反函数：同一地址永远同一个 hash，同一 hash 永远同一地址。
//
// ★ 不把图片字节下载到本地（不写 `<hash>.bin`）：浏览器来取图时现场回源
//   取一次，只在进程内存里短期留一份转发；旧版本遗留的 `.bin` 在第一次
//   访问时全部清掉。清掉登记条目后 `?h=` 短链立即失效（查表查不到 → 400），
//   重新搜到同一张图会重新登记，短链又能用。旧的 `?u=<原始地址>` 形式
//   继续兼容。
// ------------------------------------------------------------
String get _searchImageCacheDir => '$DATA_DIR/search_image_cache';

String _searchImageHash(String url) {
  final d = sha256(utf8.encode(url.trim()));
  final sb = StringBuffer();
  for (var i = 0; i < 8; i++) {
    sb.write(d[i].toRadixString(16).padLeft(2, '0'));
  }
  return sb.toString();
}

bool _isSearchImageHash(String s) => RegExp(r'^[0-9a-f]{16}$').hasMatch(s);

String _searchImageUrlFile(String hash) => '$_searchImageCacheDir/$hash.url';

/// 搜索图片登记条目的「过期」判定：上次被访问（mtime，`_touchSearchImageEntry`
/// 每次出图 / 304 都会刷新）距今超过这个时长就算过期。与上游临时直链的
/// 「7 天过期」（DeepSeek 临时直链 7 天有效、过期 410）对齐。
/// 清理只删过期条目，没过期的一张都不删。
const Duration _searchImageEntryTtl = Duration(days: 7);

/// 旧版本把图片字节落盘在 `<hash>.bin`（上限 400 张 / 300MB）。
/// 现在不落盘字节：遗留 `.bin` 只在用户手动点「按比例清除」时由
/// `handleDbSearchImageCacheClear()` 顺手清掉（自动清理已关闭：
/// 打开图片 / 登记地址都不会再自动删任何文件）。记录已清过的目录，
/// 后续不再扫目录。
final Set<String> _legacyBinPurgedDirs = <String>{};

void _purgeLegacyImageBins() {
  final dirPath = _searchImageCacheDir;
  if (_legacyBinPurgedDirs.contains(dirPath)) return;
  _legacyBinPurgedDirs.add(dirPath);
  try {
    final dir = Directory(dirPath);
    if (!dir.existsSync()) return;
    var n = 0;
    var freed = 0;
    for (final e in dir.listSync()) {
      if (e is! File || !e.path.endsWith('.bin')) continue;
      try {
        freed += e.lengthSync();
        e.deleteSync();
        n++;
      } catch (_) {}
    }
    if (n > 0) {
      logp('🧹 清理旧版图片字节缓存：$n 个 .bin，释放 $freed 字节（新方案不落盘字节）');
    }
  } catch (_) {}
}

// ★ 自動削除はしない（用户 2026-12-28 裁定：自动清理缓存/自动清理图片缓存机制不用了）。
//   旧版这里有个「登记超过 4000 条按 mtime 删到 2000 条」的自动清理
//   `_maybePruneSearchImageRegistry()`，已整段删除：登记条目只在用户
//   手动按百分比清理（POST /api/doubao/search/image/clear）时才减少，
//   永不自动删除（登记表无上限，条目每行只有一条 URL 文本）。

/// 每次有浏览器来取这张图，就刷新登记条目的 mtime —— mtime 就是「上次
/// 访问时间」：超过 `_searchImageEntryTtl`（7 天）没被访问的条目算过期，
/// 只有过期条目才会被按比例清理删掉。
void _touchSearchImageEntry(String hash) {
  try {
    final f = File(_searchImageUrlFile(hash));
    if (f.existsSync()) f.setLastModifiedSync(DateTime.now());
  } catch (_) {}
}

/// 把外部图片地址登记成本地稳定地址 `/api/doubao/search/image?h=<hash>`。
///
/// 同一地址重复登记结果不变（hash 由地址决定）；登记表只存一行原始地址，
/// 不落盘任何图片字节。
String dbSearchImageStablePath(String raw) {
  final u = raw.trim();
  if (u.isEmpty) return '';
  if (u.startsWith('/api/doubao/search/image')) return u;
  if (!RegExp(r'^https?://', caseSensitive: false).hasMatch(u)) return u;
  final hash = _searchImageHash(u);
  try {
    ensureDir(_searchImageCacheDir);
    final f = File(_searchImageUrlFile(hash));
    if (!f.existsSync() || f.lengthSync() == 0) {
      f.writeAsStringSync(u, flush: true);
    }
    // 登记表必须真的读得回来：`?h=` 全靠它反查原始地址，写不进去就等于
    // 给了模型一条永远解析不出的死链。宁可退回旧的 `?u=` 长地址。
    final back = f.existsSync() ? f.readAsStringSync().trim() : '';
    if (back != u) return dbSearchImageProxyPath(u);
  } catch (_) {
    return dbSearchImageProxyPath(u);
  }
  return '/api/doubao/search/image?h=$hash';
}

/// `?h=<hash>` → 登记的原始地址（没有登记过返回空串）。
String _searchImageUrlOfHash(String hash) {
  if (!_isSearchImageHash(hash)) return '';
  try {
    final f = File(_searchImageUrlFile(hash));
    if (!f.existsSync()) return '';
    return f.readAsStringSync().trim();
  } catch (_) {
    return '';
  }
}

String _imageExtOf(String mime) {
  switch (mime) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/gif':
      return '.gif';
    case 'image/webp':
      return '.webp';
    case 'image/avif':
      return '.avif';
    case 'image/svg+xml':
      return '.svg';
    default:
      return '.img';
  }
}

/// 图片 URL 指纹：判断两个地址是不是「同一张图的不同尺寸」。
///
/// 字节系 CDN 会把同一份资产挂上不同的变换段：
///   .../831930a0dc184ca5...~tplv-xv4ileqgde-cpq:q30.image        （压缩预览）
///   .../831930a0dc184ca5...~tplv-xv4ileqgde-resize:800:800.image  （大图）
/// 去掉 `~tplv-*` 变换段、`_800x800` / `-300x300` / `@2x` 这类尺寸后缀、
/// 查询串与图片扩展名之后，同一张原图的指纹完全一致。
///
/// 注意：只做「同图不同尺寸」的归并，不同资产 ID 的图（哪怕是同一道菜的
/// 不同角度）指纹不同，不会被误删。
String dbImageFingerprint(String url) {
  var s = url.trim().toLowerCase();
  if (s.isEmpty) return '';
  // 已经是同源代理路径：先把内嵌的真实地址解出来
  final m = RegExp(r'^/api/doubao/search/image\?u=([^&]+)').firstMatch(s);
  if (m != null) {
    try {
      s = Uri.decodeComponent(m.group(1)!);
    } catch (_) {
      s = m.group(1)!;
    }
  } else {
    final hm =
        RegExp(r'^/api/doubao/search/image\?h=([0-9a-f]+)').firstMatch(s);
    if (hm != null) return 'imghash:${hm.group(1)}';
  }
  final q = s.indexOf('?');
  if (q >= 0) s = s.substring(0, q);
  final h = s.indexOf('#');
  if (h >= 0) s = s.substring(0, h);
  s = s.replaceAll(RegExp(r'~tplv-[^/]*'), '');
  s = s.replaceAll(RegExp(r'[_\-@]\d{2,4}[x×]\d{2,4}'), '');
  s = s.replaceAll(RegExp(r'\.(image|img|jpe?g|png|webp|gif|avif|heic)$'), '');
  return s;
}

bool _isPrivateImageHost(String host) {
  final h = host.toLowerCase();
  if (h == 'localhost' || h.endsWith('.local') || h == '0.0.0.0') return true;
  final ip = InternetAddress.tryParse(h);
  if (ip == null) return false;
  if (ip.isLoopback || ip.isLinkLocal) return true;
  final raw = ip.address;
  if (ip.type == InternetAddressType.IPv6) {
    return raw.startsWith('fc') ||
        raw.startsWith('fd') ||
        raw.startsWith('fe80');
  }
  final p = raw.split('.').map((e) => int.tryParse(e) ?? 0).toList();
  if (p.length != 4) return false;
  if (p[0] == 10) return true;
  if (p[0] == 127) return true;
  if (p[0] == 169 && p[1] == 254) return true;
  if (p[0] == 192 && p[1] == 168) return true;
  if (p[0] == 172 && p[1] >= 16 && p[1] <= 31) return true;
  return false;
}

class _ImageCacheEntry {
  final Uint8List bytes;
  final String mime;
  final DateTime at;
  const _ImageCacheEntry(this.bytes, this.mime, this.at);
}

final Map<String, _ImageCacheEntry> _imageCache = <String, _ImageCacheEntry>{};
const int _imageCacheMaxEntries = 64;
const int _imageCacheMaxBytes = 48 * 1024 * 1024;

String _imageMimeOf(Uint8List b, String headerMime) {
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
  if (headerMime.startsWith('image/')) return headerMime;
  return '';
}

/// 拉取并校验外部图片。只接受真正的图片字节，HTML/JSON/防盗链页面一律拒绝。
/// 公开：验证图片地址是否真的能取到字节（同时预热 6 小时内存缓存）。
///
/// 豆包图片搜索返回的签名 CDN（`p11-volcsearch-d-sign.byteimg.com`）会把
/// URL 绑定签发时的出口 IP / 有效期。服务端直接把它写进卡片，前端再取
/// 很可能就是 403 —— 表现就是「后端日志配图成功，界面一片空白」。
/// 配图前先用这里验证一次：只有真正取到字节的地址才写进卡片；同时取到的
/// 字节进了缓存，前端这次加载直接命中，不会再多打一次上游。
Future<bool> dbSearchImageReachable(String url) async {
  final u = url.trim();
  if (u.isEmpty) return false;
  try {
    final (bytes, _, _) = await _fetchSearchImage(u);
    return bytes != null && bytes.isNotEmpty;
  } catch (_) {
    return false;
  }
}

Future<(Uint8List?, String, String)> _fetchSearchImage(String rawUrl) async {
  Uri uri;
  try {
    uri = Uri.parse(rawUrl);
  } catch (_) {
    return (null, '', '图片地址无效');
  }
  if (!(uri.isScheme('http') || uri.isScheme('https')) || uri.host.isEmpty) {
    return (null, '', '图片地址必须是 HTTP/HTTPS');
  }
  if (_isPrivateImageHost(uri.host)) return (null, '', '不允许访问内网图片地址');
  final cached = _imageCache[rawUrl];
  if (cached != null) {
    final fresh =
        DateTime.now().difference(cached.at) < const Duration(hours: 6);
    if (fresh) return (cached.bytes, cached.mime, '');
  }
  // ★ 不落盘图片字节：本机只留登记表（hash ↔ 原始地址）。上面这层内存
  //   缓存（64 条 / 48MB / 6 小时）只用于同一次页面加载不重复回源，
  //   进程重启即清空。

  var lastErr = '图片不可查看';
  // ★ 网络路径顺序很关键：豆包图片搜索的签名 CDN 把 URL 绑定到「发起
  //   搜索请求时的出口 IP」。搜索走 globalHTTPClient（系统代理），如果
  //   取图只走 DIRECT，出口 IP 一变签名立刻失效 —— 这就是「后端日志里
  //   配图成功、前端一片空白 / 图裂」的根因。先按与搜索相同的路径取，
  //   失败再退直连（图片 CDN 多数可直连，Termux 坏代理不至于把图全判死）。
  final routes = <HttpClient>[globalHTTPClient, directHTTPClient];
  try {
    // 很多图床对“带站内 Referer”做防盗链，但对空 Referer 放行；
    // 先不带 Referer，失败再用源站根路径重试一次。
    final headerVariants = <Map<String, String>>[
      const <String, String>{},
      <String, String>{'Referer': '${uri.scheme}://${uri.host}/'},
    ];
    for (final client in routes) {
      for (final extra in headerVariants) {
        try {
          final req =
              await client.getUrl(uri).timeout(const Duration(seconds: 8));
          req.headers.set('Accept',
              'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8');
          req.headers.set('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.8');
          req.headers.set('User-Agent', 'Mozilla/5.0 (Linux; Android 13) '
              'AppleWebKit/537.36 (KHTML, like Gecko) '
              'Chrome/124.0 Mobile Safari/537.36');
          extra.forEach(req.headers.set);
          final res = await req.close().timeout(const Duration(seconds: 15));
          if (res.statusCode < 200 || res.statusCode >= 300) {
            lastErr = '图片源返回 HTTP ${res.statusCode}';
            try {
              await res.drain<void>();
            } catch (_) {}
            continue;
          }
          final headerMime =
              (res.headers.contentType?.mimeType ?? '').toLowerCase().trim();
          final builder = BytesBuilder(copy: false);
          await for (final chunk in res.timeout(const Duration(seconds: 15))) {
            builder.add(chunk);
            if (builder.length > 12 * 1024 * 1024) {
              lastErr = '图片超过 12MB';
              break;
            }
          }
          if (builder.length > 12 * 1024 * 1024) continue;
          final bytes = builder.takeBytes();
          if (bytes.length < 16) {
            lastErr = '图片内容为空';
            continue;
          }
          final mime = _imageMimeOf(bytes, headerMime);
          if (mime.isEmpty) {
            lastErr = '返回内容不是可识别图片';
            continue;
          }
          // ★ 永不清理：以前超过上限（64 条 / 48MB）会把整张表 _imageCache.clear()，
          //   属 «自动清理缓存» 行为，已按用户裁定取消。现在到上限就不再新增，
          //   已有条目原样保留（不再整表清空）；内存缓存本就只在进程内存里，
          //   进程重启即空，磁盘上的登记表一条也不会被自动删掉。
          final usedBytes =
              _imageCache.values.fold<int>(0, (a, e) => a + e.bytes.length);
          if (!_imageCache.containsKey(rawUrl) &&
              (_imageCache.length >= _imageCacheMaxEntries ||
                  usedBytes + bytes.length > _imageCacheMaxBytes)) {
            logp('📦 图片内存缓存已满（${_imageCache.length} 条 / $usedBytes 字节），'
                '本次不缓存（自动清理已关闭）');
          } else {
            _imageCache[rawUrl] = _ImageCacheEntry(bytes, mime, DateTime.now());
          }
          return (bytes, mime, '');
        } catch (e) {
          lastErr = '拉取图片失败：$e';
        }
      }
    }
    return (null, '', lastErr);
  } finally {
    // globalHTTPClient / directHTTPClient 都是全局共享实例，不能在这里关。
  }
}

/// `If-None-Match` 里是否包含 [etag]（允许多个值、`W/` 弱校验前缀）。
bool _etagMatches(String inm, String etag) {
  for (final part in inm.split(',')) {
    var p = part.trim();
    if (p.startsWith('W/')) p = p.substring(2).trim();
    if (p == etag || p == '*') return true;
  }
  return false;
}

/// GET /api/doubao/search/image?u=...
/// 把搜索结果图片转成本机可显示的字节，解决防盗链/跨域/Content-Type 错误。
Future<void> handleDbSearchImage(HttpRequest req) async {
  if (req.method != 'GET') {
    await dsJSONErr(req.response, 405, 'Method not allowed');
    return;
  }
  var raw = qp(req, 'u').trim();
  final hash = qp(req, 'h').trim();
  if (raw.isEmpty && hash.isNotEmpty) raw = _searchImageUrlOfHash(hash);
  if (raw.isEmpty) {
    await dsJSONErr(req.response, 400,
        hash.isNotEmpty ? '图片地址无效或已失效' : '缺少图片地址');
    return;
  }
  // 浏览器缓存：这张图是「清空图片缓存」要删的用户数据，不能给
  // max-age 强缓存 —— 那样浏览器 24 小时内根本不发请求，服务端把登记
  // 删光了它也照样用本地副本。改成 no-cache 每次协商，未变化回 304。
  final etag = '"${_searchImageHash(raw)}"';
  final inm = req.headers.value('if-none-match');
  if (inm != null && _etagMatches(inm, etag)) {
    try {
      _touchSearchImageEntry(_searchImageHash(raw));
      req.response.statusCode = 304;
      req.response.headers.set('ETag', etag);
      req.response.headers
          .set('Cache-Control', 'private, no-cache, must-revalidate');
      await req.response.close();
    } catch (_) {}
    return;
  }
  final (bytes, mime, err) = await _fetchSearchImage(raw);
  if (bytes == null) {
    await dsJSONErr(req.response, 404, err.isEmpty ? '图片不可查看' : err);
    return;
  }
  try {
    _touchSearchImageEntry(_searchImageHash(raw));
    req.response.statusCode = 200;
    req.response.headers.contentType = ContentType.parse(mime);
    req.response.headers.set('ETag', etag);
    req.response.headers
        .set('Cache-Control', 'private, no-cache, must-revalidate');
    req.response.headers.set('X-Content-Type-Options', 'nosniff');
    // 下载（灯箱里的「下载」按钮走 <a download>）要有个像样的文件名。
    req.response.headers.set(
        'Content-Disposition',
        'inline; filename="kewe-image-${_searchImageHash(raw)}'
            '${_imageExtOf(mime)}"');
    req.response.add(bytes);
    await req.response.close();
  } catch (_) {}
}

/// POST /api/doubao/search/image/clear —— 按百分比清理当前账号的搜索图片登记表。
///
/// 参数 `percent`（query `?percent=20` 或 JSON body `{"percent":20}`），
/// 1~100 的整数，省略默认 100。
///
/// ★ 只清理「过期」的登记条目（用户 2026-12-31 裁定）：清的是
/// `search_image_cache/<hash>.url` 登记条目（不存图片字节），其中 mtime
/// （`_touchSearchImageEntry` 每次出图 / 304 都会刷新 = 上次访问时间）距今
/// 超过 `_searchImageEntryTtl`（7 天）的才算过期。没过期的条目一张都不删 ——
/// percent 不管选 10 还是 100，都只在过期条目里按 mtime 从旧到新删掉
/// ceil(过期条数 × percent / 100) 条。
/// 一条过期的都没有时：什么都不删，返回 `nothingToClear: true`。
/// 被删条目的 `?h=` 短链立刻查不到 → 400「图片地址无效或已失效」；
/// 重新搜到同一张图会重新登记（同一个 hash），短链又能用。
///
/// 权限：路由挂在 `/api/` 下，未登录请求在 dispatch 层就返回 404
/// （响应头 `X-Kewe-Auth: required`）；已登录请求由 runWithUserScope 把
/// DATA_DIR 指到调用者自己的账号目录，A 账号只能清到 A 自己的登记表。
Future<void> handleDbSearchImageCacheClear(HttpRequest req) async {
  if (req.method != 'POST') {
    await dsJSONErr(req.response, 405, 'Method not allowed');
    return;
  }
  // percent：query 优先，其次 JSON body；都没有 = 100。
  var percent = 100;
  final qPercent = qp(req, 'percent').trim();
  if (qPercent.isNotEmpty) {
    final p = int.tryParse(qPercent);
    if (p == null || p < 1 || p > 100) {
      await dsJSONErr(req.response, 400, 'percent 必须是 1~100 的整数');
      return;
    }
    percent = p;
  } else {
    try {
      final body = await readJsonBody(req, limit: 4096);
      if (body['percent'] != null) {
        final p = int.tryParse('${body['percent']}');
        if (p == null || p < 1 || p > 100) {
          await dsJSONErr(req.response, 400, 'percent 必须是 1~100 的整数');
          return;
        }
        percent = p;
      }
    } catch (_) {
      // 请求体不是 JSON：当没传 percent，按 100% 处理。
    }
  }

  _purgeLegacyImageBins();
  final dir = Directory(_searchImageCacheDir);
  final entries = <File>[];
  if (dir.existsSync()) {
    try {
      for (final e in dir.listSync()) {
        if (e is File && e.path.endsWith('.url')) entries.add(e);
      }
    } catch (_) {}
  }
  entries.sort((a, b) => a.lastModifiedSync().compareTo(b.lastModifiedSync()));
  final total = entries.length;
  // ★ 只清理「过期」的登记条目（用户 2026-12-31 裁定）：mtime 距今超过
  //   _searchImageEntryTtl 的才算过期；没过期的条目一张都不删，percent 选
  //   10 还是 100 都只在过期条目里按比例删。
  final now = DateTime.now();
  final expired = <File>[];
  var fresh = 0;
  for (final f in entries) {
    DateTime m;
    try {
      m = f.lastModifiedSync();
    } catch (_) {
      continue;
    }
    if (now.difference(m) >= _searchImageEntryTtl) {
      expired.add(f);
    } else {
      fresh++;
    }
  }
  final expiredTotal = expired.length;
  if (expiredTotal == 0) {
    logp('🗑️ 清理搜索图片登记表 $percent%：没有过期条目'
        '（共 $total 条，未过期 $fresh 条），不清理');
    await jsonResponse(req.response, 200, <String, dynamic>{
      'ok': true,
      'percent': percent,
      'entryTotal': total,
      'expiredTotal': 0,
      'freshTotal': fresh,
      'nothingToClear': true,
      'removed': <String, dynamic>{
        'entries': 0,
        'images': 0,
        'urls': 0,
        'other': 0,
        'total': 0,
      },
      'freedBytes': 0,
      'memoryEvicted': 0,
      'failed': 0,
      'remaining': total,
      'remainingEntries': total,
    });
    return;
  }
  final target = ((expiredTotal * percent) / 100).ceil();
  var removedEntries = 0;
  var freed = 0;
  var failed = 0;
  final removedHashes = <String>{};
  for (var i = 0; i < target && i < expired.length; i++) {
    final f = expired[i];
    final name = f.uri.pathSegments.last;
    if (name.length <= 4) continue;
    final hash = name.substring(0, name.length - 4);
    var size = 0;
    try {
      size = f.lengthSync();
    } catch (_) {}
    try {
      f.deleteSync();
    } catch (e) {
      failed++;
      logp('⚠️ 搜索图片登记删除失败: ${f.path}（$e）');
      continue;
    }
    freed += size;
    removedEntries++;
    removedHashes.add(hash);
  }
  // 内存缓存的 key 是原始地址，换成 hash 再比对；只踢本次删掉的那些，
  // 没删到的图留在内存里的条目不连坐。
  var memoryEvicted = 0;
  for (final k in _imageCache.keys.toList()) {
    if (removedHashes.contains(_searchImageHash(k))) {
      _imageCache.remove(k);
      memoryEvicted++;
    }
  }
  var remaining = 0;
  try {
    if (dir.existsSync()) {
      for (final e in dir.listSync()) {
        if (e is File && e.path.endsWith('.url')) remaining++;
      }
    }
  } catch (_) {}
  logp('🗑️ 清理过期搜索图片登记 $percent%：过期 $expiredTotal 条（共 $total 条）、'
      '删除 $removedEntries 条、释放 $freed 字节、内存踢出 $memoryEvicted 条、'
      '剩余 $remaining 条');
  await jsonResponse(req.response, failed == 0 ? 200 : 500, <String, dynamic>{
    'ok': failed == 0,
    'percent': percent,
    'entryTotal': total,
    'expiredTotal': expiredTotal,
    'freshTotal': fresh,
    'nothingToClear': false,
    'removed': <String, dynamic>{
      'entries': removedEntries,
      'images': 0,
      'urls': removedEntries,
      'other': 0,
      'total': removedEntries,
    },
    'freedBytes': freed,
    'memoryEvicted': memoryEvicted,
    'failed': failed,
    'remaining': remaining,
    'remainingEntries': remaining,
  });
}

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
        ok: false, searchType: type, query: q, error: '以图搜图需要图片（Base64 或 URL）');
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
    // 文搜图：单条结果最多取 10 张图（官方上限 10，默认 3）。
    body['MaxImageCountPerDoc'] = 10;
    // 过滤掉 1x1 统计图、超小图标和极端长宽比，避免“点开只有一个图标”。
    body['ImageFilter'] = <String, dynamic>{
      'ShortEdgePixelMin': 256,
      'ShortEdgePixelMax': 4096,
      'AspectRatioMin': 0.35,
      'AspectRatioMax': 2.8,
    };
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
        error:
            '豆包搜索返回非 JSON（HTTP $code）：${text.length > 500 ? text.substring(0, 500) : text}',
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
        final thumbs = _asMap(im['ThumbnailUrl']);
        snippets.add(DbSearchSnippet(
          type: _s(sm['Type']).isEmpty ? 'text' : _s(sm['Type']),
          text: _s(sm['Text']),
          imageUrl: _s(im['ImageUrl']),
          alt: _s(im['Alt']),
          thumbnailUrl: _s(thumbs['Large']).isNotEmpty
              ? _s(thumbs['Large'])
              : (_s(thumbs['Medium']).isNotEmpty
                  ? _s(thumbs['Medium'])
                  : _s(thumbs['Small'])),
          width: _i(im['Width']),
          height: _i(im['Height']),
        ));
      }
      docs.add(DbSearchDoc(
        rank: _i(d['Rank']),
        title: _s(d['Title']),
        url: _s(d['Url']),
        host: _s(hostInfo['Hostname']).isNotEmpty
            ? _s(hostInfo['Hostname'])
            : (_s(hostInfo['Host']).isEmpty
                ? _s(hostInfo['SiteName'])
                : _s(hostInfo['Host'])),
        snippets: snippets,
      ));
    }
    final out = DbSearchResult(
      ok: true,
      searchType: type,
      query: q,
      requestId: requestId,
      total: _i(result['TotalDocCount']),
      docs: docs,
      httpStatus: code,
    );
    // 图片/视觉搜索先预取一遍：只把真正能解码成图片的 URL 交给模型和前端。
    // 这样模型不会拿到防盗链/404 地址，前端也就不会出现破图小图标。
    if (type == 'image' || type == 'visual') {
      return await _filterUnviewableImages(out);
    }
    return out;
  } catch (e) {
    return DbSearchResult(
      ok: false,
      searchType: type,
      query: q,
      error: '$e',
    );
  }
}

List<String> _snippetImageCandidates(DbSearchSnippet s) {
  final out = <String>[];
  for (final raw in <String>[s.thumbnailUrl.trim(), s.imageUrl.trim()]) {
    if (raw.isEmpty ||
        !(raw.startsWith('http://') || raw.startsWith('https://'))) {
      continue;
    }
    if (!out.contains(raw)) out.add(raw);
  }
  return out;
}

Future<DbSearchResult> _filterUnviewableImages(DbSearchResult r) async {
  final raws = <String>{};
  for (final d in r.docs) {
    for (final s in d.snippets) {
      if (s.type != 'image') continue;
      raws.addAll(_snippetImageCandidates(s));
    }
  }
  if (raws.isEmpty) return r;
  final ok = <String, bool>{};
  await Future.wait(raws.map((u) async {
    try {
      final (bytes, _, _) = await _fetchSearchImage(u);
      ok[u] = bytes != null;
    } catch (_) {
      ok[u] = false;
    }
  }));
  final docs = <DbSearchDoc>[];
  for (final d in r.docs) {
    final snippets = <DbSearchSnippet>[];
    for (final s in d.snippets) {
      if (s.type == 'image') {
        final valid = _snippetImageCandidates(s)
            .where((u) => ok[u] ?? false)
            .toList(growable: false);
        if (valid.isEmpty) continue;
        // 只保留验证成功的地址，并让缩略图排第一：前端第一眼看到的是
        // 真正能解码的图片，而不是可能的详情页/防盗链原图。
        snippets.add(DbSearchSnippet(
          type: 'image',
          text: s.text,
          alt: s.alt,
          imageUrl: valid.length > 1 ? valid[1] : '',
          thumbnailUrl: valid.first,
          width: s.width,
          height: s.height,
        ));
        continue;
      }
      snippets.add(s);
    }
    // 图片搜索/以图搜图的结果如果一张可看图都没有，就不再交给模型，
    // 避免它引用一个打不开的地址。
    if ((r.searchType == 'image' || r.searchType == 'visual') &&
        !snippets.any((s) => s.type == 'image')) {
      continue;
    }
    docs.add(DbSearchDoc(
      rank: d.rank,
      title: d.title,
      url: d.url,
      host: d.host,
      snippets: snippets,
    ));
  }
  final out = DbSearchResult(
    ok: r.ok,
    searchType: r.searchType,
    query: r.query,
    requestId: r.requestId,
    total: r.total,
    docs: docs,
    error: r.error,
    httpStatus: r.httpStatus,
  );
  // ★ 兜底：预取校验把整批结果都剔光时（图床临时 403/超时/限流），
  //   宁可把未经校验的原始结果交回去（模型至少能拿到标题/来源页/文本），
  //   也不能让模型与用户看到“一张图都没搜到”。前端的同源代理还会再取一次，
  //   换条网络路径往往就通了。
  if ((r.searchType == 'image' || r.searchType == 'visual') &&
      out.docs.isEmpty &&
      r.docs.isNotEmpty) {
    logp('⚠️ 图片预取全部失败（${r.docs.length} 条）：退回未经校验的原始搜索结果');
    return r;
  }
  return out;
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
  final isImageKind = r.searchType == 'image' || r.searchType == 'visual';
  // 图片类检索：总图数封顶 30 张（用户 2026-12-28：越多越好，最多不超过 30 个）。
  var shownImages = 0;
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
    final perDocLimit = isImageKind ? 10 : 4;
    for (var j = 0; j < imgs.length && j < perDocLimit; j++) {
      if (isImageKind && shownImages >= 30) break;
      // 直接给模型 Markdown 图片语法，避免它把图片改写成“查看原图”文字链接。
      final alt = d.title.isEmpty ? '搜索结果图片' : d.title;
      sb.writeln('   图片: ![$alt](${imgs[j]})');
      shownImages++;
    }
    if (isImageKind && shownImages >= 30) break;
  }
  sb.writeln('【图片展示硬性要求】图片搜索结果必须原样保留上面的 Markdown 图片语法，'
      '让前端直接显示图片；禁止把图片改写成“查看原图”或其他文字链接；'
      '上面的图片地址已换成本机同源短地址（/api/doubao/search/image?h=…），'
      '原样照抄即可，禁止改写、截断或重新拼接。');
  if (r.total > n) sb.writeln('……另有 ${r.total - n} 条结果未展开。');
  return sb.toString();
}

String dbSearchToolText(DbSearchResult r) {
  if (!r.ok) return '豆包搜索失败：${r.error}';
  final sb = StringBuffer('✅ 豆包搜索 Global 版（${_searchTypeLabel(r.searchType)}）'
      '返回 ${r.docs.length}/${r.total} 条：\n');
  var imgCount = 0;
  final isImageKind = r.searchType == 'image' || r.searchType == 'visual';
  final docLimit = isImageKind ? 20 : 12;
  final imgLimit = isImageKind ? 10 : 5;
  for (var i = 0; i < r.docs.length && i < docLimit; i++) {
    final d = r.docs[i];
    sb.writeln('${i + 1}. ${d.title}');
    if (d.url.isNotEmpty) sb.writeln('   链接：${d.url}');
    if (d.host.isNotEmpty) sb.writeln('   来源：${d.host}');
    if (d.text.isNotEmpty) {
      final t = d.text.length > 1200 ? '${d.text.substring(0, 1200)}…' : d.text;
      sb.writeln('   摘要：${t.replaceAll('\n', ' ')}');
    }
    for (final u in d.images.take(imgLimit)) {
      final alt = d.title.isEmpty ? '搜索结果图片' : d.title;
      sb.writeln('   图片：![$alt]($u)');
      imgCount++;
    }
  }
  if (r.requestId.isNotEmpty) sb.writeln('request_id：${r.requestId}');
  if (imgCount > 0) {
    sb.writeln('\n【图片展示硬性要求】以上 $imgCount 张图片必须原样保留 Markdown 语法 '
        '`![说明](url)` 输出给用户，前端会直接渲染；'
        '禁止改写成“查看原图”或其他纯文字链接，禁止省略图片；'
        '图片地址已换成本机同源短地址（/api/doubao/search/image?h=…），'
        '原样照抄，禁止改写、截断或重新拼接。');
  }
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
  final imgUrlArg = mStr(body, 'imageUrl').trim();
  // 带了图片（Base64 或 URL）却没声明 mode → 一律按图搜图（visual）处理。
  final dbHasImageArg = bytes != null || imgUrlArg.isNotEmpty;
  if (mode.isEmpty) mode = dbSearchModeOfQuery(q, hasImage: dbHasImageArg);
  final r = await dbGlobalSearch(
    apiKey: key,
    query: q,
    searchType: mode,
    imageBytes: bytes,
    imageUrl: imgUrlArg,
    docCount: int.tryParse('${body['docCount'] ?? ''}') ?? 10,
    maxSnippetLength: int.tryParse('${body['maxSnippetLength'] ?? ''}') ?? 800,
  );
  if (!r.ok) {
    await dsJSONErr(
        req.response, r.httpStatus == 0 ? 502 : r.httpStatus, r.error);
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
