// ============================================================
// search/retrieval_dispatcher.dart —— 超级智能搜索 3.0 · 检索调度器
// ------------------------------------------------------------
// 职责：按 SearchPlan 编排「外网 / 本地知识库 / 图片分支」，
//       支持多轮补查（缺口回填）、并发上限、预算上限、取消。
//
// 约束：
//   · 检索执行器由外部注入（dbGlobalSearch / searchKnowledge 的适配闭包），
//     调度器本身不读配置、不拼 HTTP，保证可单测；
//   · 一切检索动作受 plan.maxSubQueries / maxRounds / maxConcurrent 约束；
//   · 部分失败保留成功部分继续作答，错误进 errors 数组（诚实降级）；
//   · 取消令牌（isCancelled）贯穿全链路，用户中止后不再调度新子查询。
// ============================================================

import 'dart:async';
import 'dart:typed_data';

import '../doubao_search.dart' show DbSearchResult;
import 'evidence_ledger.dart';
import 'task_planner.dart';

/// 外网检索执行器（默认由 dbGlobalSearch 适配）。
typedef DbExternalSearchFn = Future<DbSearchResult> Function({
  required String query,
  required String searchType,
  Uint8List? imageBytes,
  required int docCount,
  required int maxSnippetLength,
});

/// 本地知识库检索执行器（默认由 searchKnowledge 适配）。
typedef DbLocalSearchFn = List<Map<String, dynamic>> Function(
  String query, {
  required int limit,
});

/// 一次任务式检索的产出。
class DispatchOutcome {
  final EvidenceLedger ledger;

  /// 实际发出的检索次数（含补查）。
  final int searchesRun;

  /// 实际跑了几轮。
  final int roundsRun;

  /// 失败原因（保留成功部分，不因一次失败丢掉全部结果）。
  final List<String> errors;

  /// 是否被取消。
  final bool aborted;

  const DispatchOutcome({
    required this.ledger,
    required this.searchesRun,
    required this.roundsRun,
    required this.errors,
    required this.aborted,
  });

  bool get ok => ledger.length > 0;
}

class RetrievalDispatcher {
  final DbExternalSearchFn externalSearch;
  final DbLocalSearchFn? localSearch;

  /// 外网检索类型：web / image / visual（由调用方按意图决定）。
  final String searchType;

  /// 图搜时的查询图片（仅 visual 分支使用）。
  final Uint8List? imageBytes;

  /// 取消令牌：返回 true 即停止后续调度。
  final bool Function()? isCancelled;

  /// 每次外网检索的文档数 / 摘要长度（沿用 2.0 的默认口径）。
  final int docCount;
  final int maxSnippetLength;

  const RetrievalDispatcher({
    required this.externalSearch,
    this.localSearch,
    this.searchType = 'web',
    this.imageBytes,
    this.isCancelled,
    this.docCount = 8,
    this.maxSnippetLength = 800,
  });

  Future<DispatchOutcome> run(SearchPlan plan) async {
    final ledger = EvidenceLedger();
    final errors = <String>[];
    var searchesRun = 0;
    var roundsRun = 0;
    var aborted = false;

    bool cancelled() => isCancelled?.call() ?? false;

    Future<int> runOne(SubQuery sq) async {
      if (cancelled()) {
        aborted = true;
        return 0;
      }
      if (searchesRun >= plan.maxSubQueries) return 0;
      searchesRun++;

      if (sq.source == 'local') {
        final ls = localSearch;
        if (ls == null) return 0;
        try {
          final rows = ls(sq.text, limit: 6);
          return ledger.addLocalRows(rows, query: sq.text);
        } catch (e) {
          errors.add('本地知识检索失败：$e');
          return 0;
        }
      }

      try {
        final r = await externalSearch(
          query: sq.text,
          searchType: searchType,
          imageBytes: imageBytes,
          docCount: docCount,
          maxSnippetLength: maxSnippetLength,
        );
        if (!r.ok) {
          errors.add(r.error.isEmpty ? '搜索失败（无错误信息）' : r.error);
          ledger.addGap(sq.text);
          return 0;
        }
        final n = ledger.addSearchResult(r, sourceKind: 'external');
        if (n > 0) {
          // 补查命中 → 把对应缺口销掉。
          if (sq.purpose == 'gap') ledger.resolveGap(sq.text);
          return n;
        }
        // 真的没有任何返回 → 记缺口，供第二轮补查。
        if (r.docs.isEmpty && sq.purpose != 'gap') ledger.addGap(sq.text);
        return 0;
      } catch (e) {
        errors.add('搜索异常：$e');
        ledger.addGap(sq.text);
        return 0;
      }
    }

    Future<void> runChunked(List<SubQuery> items) async {
      var i = 0;
      while (i < items.length) {
        if (aborted || cancelled()) {
          aborted = true;
          break;
        }
        final end = (i + plan.maxConcurrent > items.length)
            ? items.length
            : i + plan.maxConcurrent;
        await Future.wait(items.sublist(i, end).map(runOne));
        i = end;
      }
    }

    // 第一轮：按优先级跑完所有原子子查询（受并发上限约束）。
    final queue = List<SubQuery>.from(plan.subQueries)
      ..sort((a, b) => a.priority.compareTo(b.priority));
    roundsRun = 1;
    await runChunked(queue);

    // 第二轮：针对缺口补查（预算内、且未被取消）。
    if (!aborted &&
        plan.maxRounds > 1 &&
        ledger.gaps.isNotEmpty &&
        searchesRun < plan.maxSubQueries) {
      final gapSubs = <SubQuery>[];
      for (final g in ledger.gaps) {
        if (gapSubs.length + searchesRun >= plan.maxSubQueries) break;
        gapSubs.add(SubQuery(
          text: g,
          source: 'external',
          priority: gapSubs.length + 1,
          purpose: 'gap',
        ));
      }
      if (gapSubs.isNotEmpty) {
        roundsRun = 2;
        // 只跑这一轮补查（饱和停止：轮次预算用完即收敛，绝不递归）。
        await runChunked(gapSubs);
      }
    }

    // 清理纯占位的未证实条目（缺口文本仍保留在 ledger.gaps 里）。
    ledger.pruneEmptyUnverified();

    return DispatchOutcome(
      ledger: ledger,
      searchesRun: searchesRun,
      roundsRun: roundsRun,
      errors: errors,
      aborted: aborted,
    );
  }
}
