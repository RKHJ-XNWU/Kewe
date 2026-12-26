// ============================================================
// search/task_planner.dart —— 超级智能搜索 3.0 · 任务规划器
// ------------------------------------------------------------
// 目标：简单查询直通（一次检索）；复杂任务先拆原子子查询，再按预算执行。
//
// 预算（集中定义，禁止散落硬编码）：
//   · 子查询总数 ≤ 5
//   · 检索轮次 ≤ 2
//   · 并发 ≤ 3
// 同时提供「饱和停止」的判定口径：新增有效证据为 0 即收敛（见 dispatcher）。
//
// 这是纯函数模块：输入 query + RouteDecision，输出 SearchPlan，不发起网络。
// ============================================================

import 'intent_router.dart';

/// 预算配置（集中在这里，改一处全链路生效）。
class SearchBudget {
  /// 一次任务里允许排队的子查询上限（含第二轮补查）。
  final int maxSubQueries;

  /// 允许的最大检索轮次（第一轮 + 至多一轮补查）。
  final int maxRounds;

  /// 单轮并发上限。
  final int maxConcurrent;

  const SearchBudget({
    this.maxSubQueries = 5,
    this.maxRounds = 2,
    this.maxConcurrent = 3,
  });
}

/// 全链路默认预算（3.0 蓝图默认值）。
const SearchBudget dbSearchBudgetDefault = SearchBudget();

/// 一个原子子查询：只指向一个语义目标。
class SubQuery {
  /// 改写后的检索词。
  final String text;

  /// 检索来源：local | external | image
  final String source;

  /// 1 = 最高优先级。
  final int priority;

  /// 目的：primary（主查询）/ evidence（佐证）/ verify（核验）/ gap（补缺口）。
  final String purpose;

  const SubQuery({
    required this.text,
    this.source = 'external',
    this.priority = 1,
    this.purpose = 'primary',
  });

  Map<String, dynamic> toJson() => <String, dynamic>{
        'text': text,
        'source': source,
        'priority': priority,
        'purpose': purpose,
      };

  @override
  String toString() => 'SubQuery($source/$purpose/p$priority: $text)';
}

/// 一次任务式搜索的执行计划。
class SearchPlan {
  /// 简单任务：单条检索，直通快链路。
  final bool isSimple;

  /// 原子子查询（已去重，已按 priority 排序）。
  final List<SubQuery> subQueries;

  /// 检索轮次上限。
  final int maxRounds;

  /// 并发上限。
  final int maxConcurrent;

  /// 子查询总数上限（含补查）。
  final int maxSubQueries;

  /// 用户原始问题（不做改写）。
  final String originalQuery;

  const SearchPlan({
    required this.isSimple,
    required this.subQueries,
    required this.maxRounds,
    required this.maxConcurrent,
    required this.maxSubQueries,
    required this.originalQuery,
  });

  Map<String, dynamic> toJson() => <String, dynamic>{
        'isSimple': isSimple,
        'subQueries': subQueries.map((e) => e.toJson()).toList(growable: false),
        'maxRounds': maxRounds,
        'maxConcurrent': maxConcurrent,
        'maxSubQueries': maxSubQueries,
        'originalQuery': originalQuery,
      };
}

// ------------------------------------------------------------
// 复杂度判定
// ------------------------------------------------------------

/// 对比 / 比较 / 二选一。
final RegExp _compareRe = RegExp(
  r'\bvs\.?\b|\bversus\b|对比|比较|区别|差异|哪个好|哪个更|哪一种|二选一|还是|'
  r'\bcompare\b|\bdifference\b|\bbedder\b|'
  r'違い|比較|どっち|'
  r'비교|차이|'
  r'сравн|разниц|'
  r'différence|comparer|',
  caseSensitive: false,
);

/// 并列 / 枚举 / 多面。
final RegExp _enumRe = RegExp(
  r'以及|分别|各自|有哪些|哪几种|哪几个|哪些|'
  r'\band\s+also\b|\blist\b|\ball\s+the\b|'
  r'と\s*[^\s]+|それぞれ|一覧|'
  r'그리고|각각|목록|'
  r'и\s+|список|'
  r'et\s+|liste|',
  caseSensitive: false,
);

/// 并列连接符（用于拆子查询）。
final RegExp _splitRe = RegExp(
  r'\s*(?:、|,|，|；|;|\s以及\s|\s和\s|\s与\s|\s及\s|\svs\.?\s|\s对比\s|\s比较\s|\s还是\s|\band\b|&)\s*',
  caseSensitive: false,
);

const List<String> _zhQuestionWords = <String>[
  '请问',
  '帮我',
  '帮忙',
  '麻烦',
  '想知道',
  '告诉我',
  '介绍一下',
  '介绍一下',
  '查一下',
  '搜一下',
  '搜索',
  '查查',
  '一下',
];

String _cleanSegment(String s) {
  var t = s.trim();
  for (final w in _zhQuestionWords) {
    if (t.startsWith(w)) t = t.substring(w.length).trim();
  }
  t = t.replaceAll(RegExp(r'^[，。；;,.!?！？、：:\s]+'), '');
  t = t.replaceAll(RegExp(r'[？?。！!，,；;\s]+$'), '');
  return t.trim();
}

/// 判断问题是否复杂到需要拆成多个子查询。
///
/// 判定只看结构信号（对比 / 多问 / 枚举 / 长句多面），不看词表大小。
bool dbIsComplexSearchQuery(String query) {
  final q = query.trim();
  if (q.isEmpty) return false;
  // 多问号：用户一次问了两件事以上。
  final marks = RegExp(r'[?？]').allMatches(q).length;
  if (marks >= 2) return true;
  if (_compareRe.hasMatch(q)) return true;
  if (_enumRe.hasMatch(q) && q.length >= 14) return true;
  // 长句且含并列连接：大概率是「A 和 B 各自…」的多面问题。
  if (q.length >= 24 && _splitRe.hasMatch(q)) return true;
  return false;
}

/// 把一句复杂问题拆成原子子查询文本（去重、去空、去超短片段）。
List<String> dbSplitSubQueries(String query, {int max = 5}) {
  final q = query.trim();
  if (q.isEmpty) return const <String>[];
  final out = <String>[];
  final seen = <String>{};

  // 多个问号：先按问句边界切（一个问句一个原子子查询）。
  var segs = <String>[];
  if (RegExp(r'[?？]').allMatches(q).length >= 2) {
    segs = q
        .split(RegExp(r'[?？]'))
        .map(_cleanSegment)
        .where((s) => s.isNotEmpty)
        .toList();
  }
  // 否则按并列连接词切。
  if (segs.length <= 1) {
    segs = q.split(_splitRe).map(_cleanSegment).where((s) => s.isNotEmpty).toList();
  }
  // 切完仍然只有一个片段 → 用整句。
  if (segs.length <= 1) segs = <String>[_cleanSegment(q)];

  // 过滤太短的碎片（单个词不足以成为独立查询，除非它是完整的短词）。
  final usable = segs.where((s) => s.length >= 2).toList();
  final chosen = usable.isEmpty ? segs : usable;

  for (final s in chosen) {
    final key = s.toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    if (key.isEmpty) continue;
    if (!seen.add(key)) continue;
    out.add(s);
    if (out.length >= max) break;
  }
  return out;
}

/// 3.0 入口：根据 query + 路由判定生成执行计划。
SearchPlan dbBuildSearchPlan({
  required String query,
  required RouteDecision decision,
  SearchBudget budget = dbSearchBudgetDefault,
}) {
  final original = query.trim();
  if (original.isEmpty || !decision.needSearch) {
    return SearchPlan(
      isSimple: true,
      subQueries: const <SubQuery>[],
      maxRounds: 1,
      maxConcurrent: 1,
      maxSubQueries: budget.maxSubQueries,
      originalQuery: original,
    );
  }

  final src = decision.source == RouteSource.local ? 'local' : 'external';

  // 图片分支不拆：图搜/文搜图就是一个动作，拆开没有意义。
  final isImageBranch = decision.imageBranch == ImageBranch.visual ||
      decision.imageBranch == ImageBranch.image;

  if (isImageBranch || !dbIsComplexSearchQuery(original)) {
    final simpleSubs = <SubQuery>[
      SubQuery(text: original, source: src, priority: 1, purpose: 'primary'),
    ];
    // hybrid：本地私有资料 + 外网各一条（结论里两类来源可区分）。
    if (!isImageBranch &&
        decision.source == RouteSource.hybrid &&
        budget.maxSubQueries > 1) {
      simpleSubs.add(SubQuery(
        text: original,
        source: 'local',
        priority: 2,
        purpose: 'evidence',
      ));
    }
    return SearchPlan(
      isSimple: simpleSubs.length <= 1,
      subQueries: simpleSubs,
      maxRounds: simpleSubs.length > 1 ? budget.maxRounds : 1,
      maxConcurrent: simpleSubs.length > 1 ? budget.maxConcurrent : 1,
      maxSubQueries: budget.maxSubQueries,
      originalQuery: original,
    );
  }

  // 复杂任务：拆原子子查询 + 一条原句核验（预算允许时）。
  final parts = dbSplitSubQueries(original, max: budget.maxSubQueries);
  final subs = <SubQuery>[];
  for (var i = 0; i < parts.length; i++) {
    subs.add(SubQuery(
      text: parts[i],
      source: src,
      priority: i + 1,
      purpose: i == 0 ? 'primary' : 'evidence',
    ));
  }
  if (subs.length < budget.maxSubQueries && parts.length > 1) {
    // 原句佐证位（去重：若已与原句子查询同文则不再加）。
    final hasOriginal = subs.any((s) => s.text == original);
    if (!hasOriginal) {
      subs.add(SubQuery(
        text: original,
        source: src,
        priority: subs.length + 1,
        purpose: 'verify',
      ));
    }
  }
  // 混合来源：本地私有资料另起一条 local 子查询。
  if (decision.source == RouteSource.hybrid &&
      subs.length < budget.maxSubQueries) {
    subs.add(SubQuery(
      text: original,
      source: 'local',
      priority: subs.length + 1,
      purpose: 'evidence',
    ));
  }

  final capped = subs.length > budget.maxSubQueries
      ? subs.sublist(0, budget.maxSubQueries)
      : subs;

  return SearchPlan(
    isSimple: capped.length <= 1,
    subQueries: capped,
    maxRounds: budget.maxRounds,
    maxConcurrent: budget.maxConcurrent,
    maxSubQueries: budget.maxSubQueries,
    originalQuery: original,
  );
}
