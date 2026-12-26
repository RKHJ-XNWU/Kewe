// ============================================================
// search/intent_router.dart —— 超级智能搜索 3.0 · 意图分流器
// ------------------------------------------------------------
// 目标：把主判定路径从「关键词/正则表命中」升级为「语义意图分流」。
//
// 设计约束（见 3.0 蓝图 · 阶段 A）：
//   · 主路径优先使用语义分类（由调用方注入 RouteClassifier，模型可用时启用）；
//   · 模型不可用 / 超时 / 返回非法结构 → 回落确定性规则（dbSearchModeIntent 兜底）；
//   · 只保留少量固定硬规则（显式信源强制、空消息、URL、本地资料线索）；
//   · 词表（super_search_keywords.dart）仅作为离线兜底，不再增长；
//   · 图片三分支：understand（默认看图理解）/ visual（溯源原图）/ image（找同类）。
//
// 本文件只做「判定」，不发起任何 HTTP 请求：模型分类器由调用方注入，
// 这样模块可单测、可离线回归，也避免把网络依赖塞进意图层。
// ============================================================

import '../search_intent.dart' show SearchContext, dbSearchModeIntent;

/// 路由来源常量（none | local | external | hybrid）。
class RouteSource {
  static const String none = 'none';
  static const String local = 'local';
  static const String external = 'external';
  static const String hybrid = 'hybrid';

  static const List<String> values = <String>[none, local, external, hybrid];
}

/// 图片分支常量（none | understand | visual | image）。
class ImageBranch {
  static const String none = 'none';
  static const String understand = 'understand';
  static const String visual = 'visual';
  static const String image = 'image';

  static const List<String> values = <String>[none, understand, visual, image];
}

/// 意图分流结果。
class RouteDecision {
  /// 是否需要任何检索（本地或外网）。
  final bool needSearch;

  /// 路由来源：none | local | external | hybrid
  final String source;

  /// 图片分支：none | understand | visual | image
  final String imageBranch;

  /// 0~1，低置信度时走自然语言兜底确认（不自动发起图片检索）。
  final double confidence;

  /// 可读理由（日志 / 前端可读）。
  final String reason;

  /// 稳定意图标识（沿用 2.0 的 intent 取值，便于测试与统计不中断）。
  final String intentId;

  const RouteDecision({
    required this.needSearch,
    required this.source,
    required this.imageBranch,
    required this.confidence,
    required this.reason,
    required this.intentId,
  });

  /// 2.0 兼容：把 imageBranch 映射回旧的 mode 取值（'' | web | image | visual）。
  ///
  /// 现有 `superSearchTypeForDimension(mode: ...)` 与 chat_send 的调用点
  /// 仍按 mode 取 `web / image / visual`，用这个 getter 可零改动对接。
  String get mode {
    if (!needSearch) return '';
    if (imageBranch == ImageBranch.visual) return 'visual';
    if (imageBranch == ImageBranch.image) return 'image';
    return 'web';
  }

  /// 是否需要走外网检索（local-only 不走外网）。
  bool get needsExternal => needSearch && source != RouteSource.local;

  /// 是否需要走本地知识库（local / hybrid）。
  bool get needsLocal => needSearch && source == RouteSource.local ||
      needSearch && source == RouteSource.hybrid;

  Map<String, dynamic> toJson() => <String, dynamic>{
        'needSearch': needSearch,
        'source': source,
        'imageBranch': imageBranch,
        'confidence': confidence,
        'reason': reason,
        'intentId': intentId,
      };

  @override
  String toString() =>
      'RouteDecision(need=$needSearch, source=$source, image=$imageBranch, '
      'conf=$confidence, intent=$intentId, reason=$reason)';
}

/// 语义分类器注入点：返回 null 表示「模型不可用 / 超时 / 返回非法结构」，
/// 此时 router 会回落到确定性规则兜底。
///
/// 传入的 [text] 是用户原始消息；[hasImage] 表示本轮是否带图附件。
typedef RouteClassifier = Future<RouteDecision?> Function(
  String text, {
  required bool hasImage,
  SearchContext? context,
});

/// 本地私有资料线索词（固定小集合，不随用户词量增长）。
///
/// 只有明确指向「我自己的知识库/笔记/本地资料」才算本地线索；
/// 不裸收「我记得」这类日常口语，避免把普通闲聊判成本地检索。
final RegExp dbLocalCueRe = RegExp(
  r'我的知识库|知识库里|知识库中|我的笔记|我的資料|我的资料|本地资料|本地知识|'
  r'个人知识库|我存的知识|我保存的笔记|'
  r'my knowledge base|my knowledge|my notes|my library|'
  r'ナレッジベース|ナレッジ|マイノート|'
  r'내\s*노트|내\s*지식|'
  r'мои\s*заметк|моя\s*база|'
  r'mes\s*notes|ma\s*base',
  caseSensitive: false,
);

String _branchFromMode(String mode, {required bool hasImage}) {
  switch (mode) {
    case 'visual':
      return ImageBranch.visual;
    case 'image':
      return ImageBranch.image;
    default:
      // 带图但没说「搜」→ 默认看图理解，不自动发起图片检索。
      return hasImage ? ImageBranch.understand : ImageBranch.none;
  }
}

/// 确定性路由（不调模型）：把 2.0 的 dbSearchModeIntent 结果映射成 3.0 的
/// [RouteDecision]，并补上 source / imageBranch / confidence。
///
/// 这是「模型不可用 / 未启用语义分类」时的兜底路径，行为与 2.0 完全一致。
RouteDecision dbRouteDecisionDeterministic(
  String raw, {
  bool forced = false,
  bool hasImage = false,
  SearchContext? context,
}) {
  final old = dbSearchModeIntent(raw,
      forced: forced, hasImage: hasImage, context: context);
  final branch = _branchFromMode(old.mode, hasImage: hasImage);
  final localCue = raw.trim().isNotEmpty && dbLocalCueRe.hasMatch(raw);

  if (old.need) {
    return RouteDecision(
      needSearch: true,
      source: localCue ? RouteSource.hybrid : RouteSource.external,
      imageBranch: branch,
      confidence: forced ? 1.0 : 0.85,
      reason: old.reason,
      intentId: old.intent,
    );
  }
  if (localCue) {
    // 用户明确指向本地私有资料：只走本地知识库，不自动发起外网检索。
    return RouteDecision(
      needSearch: true,
      source: RouteSource.local,
      imageBranch: ImageBranch.none,
      confidence: 0.7,
      reason: '用户明确指向本地私有资料，需检索本地知识库',
      intentId: 'local_knowledge',
    );
  }
  return RouteDecision(
    needSearch: false,
    source: RouteSource.none,
    imageBranch: hasImage ? ImageBranch.understand : ImageBranch.none,
    confidence: 0.8,
    reason: old.reason,
    intentId: old.intent,
  );
}

/// 校验语义分类器返回的结构是否合法（非法即回落确定性规则）。
///
/// 合法性约束：
///   · source 必须是 none/local/external/hybrid；
///   · imageBranch 必须是 none/understand/visual/image；
///   · needSearch=false 时 source 必须是 none；
///   · confidence 落在 0~1。
bool dbRouteDecisionIsLegal(RouteDecision d) {
  if (!RouteSource.values.contains(d.source)) return false;
  if (!ImageBranch.values.contains(d.imageBranch)) return false;
  if (!d.needSearch && d.source != RouteSource.none) return false;
  if (d.confidence < 0 || d.confidence > 1) return false;
  if (d.needSearch && d.source == RouteSource.none) return false;
  return true;
}

/// 语义分流的最低置信度门槛：低于此值仍走确定性规则兜底。
const double dbRouteSemanticMinConfidence = 0.5;

/// 置信度门槛：低于此值的图片分支不自动触发图片检索（走自然语言兜底）。
const double dbRouteImageConfidenceMin = 0.6;

/// 把非法/低置信度的图片分支收回到「默认看图理解 / 不检索」。
///
/// 红线：不得静默自动发起图片溯源（visual）或找同类素材（image）。
RouteDecision dbRouteSanitizeImageBranch(RouteDecision d) {
  if (d.imageBranch == ImageBranch.visual || d.imageBranch == ImageBranch.image) {
    if (d.confidence < dbRouteImageConfidenceMin) {
      return RouteDecision(
        needSearch: d.needSearch,
        source: d.source,
        imageBranch: ImageBranch.none,
        confidence: d.confidence,
        reason: '${d.reason}（图片分支置信度不足，已收回为不检索）',
        intentId: d.intentId,
      );
    }
  }
  return d;
}

/// 主入口：语义优先、确定性兜底。
///
/// [classifier] 为 null（或返回 null / 抛错 / 返回非法结构）时，
/// 自动回落 [dbRouteDecisionDeterministic]，保证全链路不因模型不可用而瘫痪。
Future<RouteDecision> dbRouteSearchIntent(
  String raw, {
  bool forced = false,
  bool hasImage = false,
  SearchContext? context,
  RouteClassifier? classifier,
}) async {
  // 硬规则 1：显式信源 / 插件强制，任何模型判定都不许推翻。
  if (forced) {
    return dbRouteDecisionDeterministic(raw,
        forced: true, hasImage: hasImage, context: context);
  }
  // 硬规则 2：空消息直接不检索。
  if (raw.trim().isEmpty) {
    return dbRouteDecisionDeterministic('', hasImage: hasImage, context: context);
  }

  if (classifier != null) {
    try {
      final d = await classifier(raw, hasImage: hasImage, context: context);
      if (d != null && dbRouteDecisionIsLegal(d)) {
        return dbRouteSanitizeImageBranch(d);
      }
    } catch (_) {
      // 模型不可用 / 超时 / 返回非法结构 → 静默回落确定性规则兜底。
    }
  }
  return dbRouteDecisionDeterministic(raw,
      hasImage: hasImage, context: context);
}
