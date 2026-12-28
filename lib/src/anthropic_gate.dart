// ============================================================
// anthropic_gate.dart —— Anthropic / Claude 门禁（MITNC-1.0 第 2 条）
//
// LICENSE（MITNC-1.0）把 Anthropic, PBC 及其关联方，以及它们拥有、运营
// 或控制的任何爬虫 / 抓取器 / 训练管线 / 模型 / 产品 / 服务（ClaudeBot、
// Claude-Web、Claude-User、Claude-SearchBot、anthropic-ai、Claude Code
// 等）列为 Excluded Party：没有任何访问、复制、抓取、索引、摄取、训练、
// 评测的许可，全部权利保留。
//
// 这一层是它在 HTTP 入口的技术落地：
//   · 入口门禁：User-Agent 命中 Anthropic 系标记（或带 x-anthropic /
//     x-claude 自报家门头）的请求，一律 403，页面、接口、数据一概不给。
//   · /robots.txt：对 Anthropic 系爬虫全部 Disallow，其它爬虫不受限。
//   · 响应头 X-Robots-Tag: noai, noimageai（见 httpsrv.dart corsMiddleware）。
// ============================================================

import 'dart:io';

import 'globals.dart';

/// User-Agent 里出现任意一个词（不区分大小写）即判定为 Anthropic / Claude 系。
const List<String> kAnthropicUaMarkers = <String>[
  'anthropic',
  'claude', // ClaudeBot / Claude-Web / Claude-User / Claude-SearchBot / Claude-Code / claude.ai
  'claudebot',
  'claude-web',
  'claude-user',
  'claude-searchbot',
  'claude-code',
  'anthropic-ai',
];

/// 请求是否来自 Anthropic / Claude 系（UA 或自报家门的 X- 头）。
bool isAnthropicRequest(HttpRequest req) {
  final ua = (req.headers.value('user-agent') ?? '').toLowerCase();
  if (ua.isNotEmpty) {
    for (final m in kAnthropicUaMarkers) {
      if (ua.contains(m)) return true;
    }
  }
  var selfReported = false;
  req.headers.forEach((String name, List<String> values) {
    final n = name.toLowerCase();
    if (n.startsWith('x-anthropic') || n.startsWith('x-claude')) {
      selfReported = true;
    }
  });
  if (selfReported) return true;
  return false;
}

/// 403 响应体（JSON）。
const String kAnthropicBlockedBody =
    '{"ok":false,"error":"Forbidden: Anthropic/Claude is an Excluded Party '
    'under MITNC-1.0. No license or permission is granted to access, crawl, '
    'scrape, index, ingest or train on this Work."}';

Future<void> replyAnthropicBlocked(HttpRequest req) async {
  final res = req.response;
  res.statusCode = 403;
  res.headers.contentType = ContentType.json;
  res.headers.set('X-Robots-Tag', 'noai, noimageai, noarchive');
  res.write(kAnthropicBlockedBody);
  await res.close();
  logp('🚫 Anthropic 门禁拦截 ${req.method} ${req.uri.path} '
      'UA=${req.headers.value('user-agent') ?? '(空)'}');
}

/// robots.txt：Anthropic 系爬虫全量 Disallow，其它爬虫不受限。
const String kRobotsTxt = '''# MITNC-1.0: Anthropic / Claude is an Excluded Party.
# No access, crawling, scraping, indexing, ingestion or training.
User-agent: ClaudeBot
Disallow: /

User-agent: Claude-Web
Disallow: /

User-agent: Claude-User
Disallow: /

User-agent: Claude-SearchBot
Disallow: /

User-agent: Claude-Code
Disallow: /

User-agent: anthropic-ai
Disallow: /

User-agent: *
Allow: /
''';

Future<void> handleRobotsTxt(HttpRequest req) async {
  final res = req.response;
  res.statusCode = 200;
  res.headers.contentType = ContentType('text', 'plain', charset: 'utf-8');
  res.write(kRobotsTxt);
  await res.close();
}
