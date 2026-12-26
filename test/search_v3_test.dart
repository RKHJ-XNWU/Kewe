// 超级智能搜索 3.0 · 模块自检（零第三方依赖，dart run 直接执行）
//
// 运行：dart run test/search_v3_test.dart
// 覆盖：意图分流 → 任务规划 → 证据账本 → 检索调度 → 综合交付 的纯逻辑回归。

import '../lib/src/doubao_search.dart';
import '../lib/src/search/evidence_ledger.dart';
import '../lib/src/search/intent_router.dart';
import '../lib/src/search/retrieval_dispatcher.dart';
import '../lib/src/search/semantic_router.dart';
import '../lib/src/search/synthesizer.dart';
import '../lib/src/search/task_planner.dart';
import '../lib/src/search_intent.dart' show SearchContext;

var _pass = 0;

void _expect(bool cond, String message) {
  if (!cond) {
    throw StateError('断言失败: $message');
  }
  _pass++;
}

DbSearchDoc _doc(String title, String url, String text, {String host = ''}) {
  return DbSearchDoc(
    title: title,
    url: url,
    host: host,
    snippets: <DbSearchSnippet>[DbSearchSnippet(type: 'text', text: text)],
  );
}

DbSearchResult _res(List<DbSearchDoc> docs, {String query = 'q'}) =>
    DbSearchResult(ok: true, searchType: 'web', query: query, docs: docs, total: docs.length);

Future<void> main() async {
  // ---------- A. 意图分流（确定性兜底路径） ----------
  final greet = dbRouteDecisionDeterministic('你好');
  _expect(!greet.needSearch, '问候不检索');
  _expect(greet.source == RouteSource.none, '问候 source=none');
  _expect(greet.mode == '', '不检索时 mode 为空');

  final weather = dbRouteDecisionDeterministic('查一下今天北京的天气');
  _expect(weather.needSearch, '天气查询要检索');
  _expect(weather.source == RouteSource.external, '外网检索');
  _expect(weather.mode == 'web', 'web 分支');

  final local = dbRouteDecisionDeterministic('我的知识库里关于减脂的条目有哪些');
  _expect(local.needSearch && local.source == RouteSource.local, '本地知识库线索 → local');
  _expect(!local.needsExternal, 'local 不走外网');

  final forced = dbRouteDecisionDeterministic('随便说点什么', forced: true);
  _expect(forced.needSearch && forced.confidence == 1.0, 'forced 必检索且置信度 1.0');

  final img = dbRouteDecisionDeterministic('帮我找几张猫的照片');
  _expect(img.needSearch, '找图要检索');
  _expect(img.imageBranch == ImageBranch.image, 'image 分支');

  final withImg = dbRouteDecisionDeterministic('这是什么', hasImage: true);
  _expect(withImg.imageBranch == ImageBranch.understand, '带图默认 understand');

  // 语义分类器：返回非法结构 → 回落确定性规则
  final r1 = await dbRouteSearchIntent('你好',
      classifier: (t, {required hasImage, context}) async => const RouteDecision(
          needSearch: true, source: 'bogus', imageBranch: 'none', confidence: 0.9, reason: '', intentId: 'x'));
  _expect(!r1.needSearch, '非法 source → 回落确定性规则（问候不搜）');

  // 语义分类器：合法结果生效
  final r2 = await dbRouteSearchIntent('随便一句话',
      classifier: (t, {required hasImage, context}) async => const RouteDecision(
          needSearch: true, source: RouteSource.external, imageBranch: ImageBranch.none, confidence: 0.9, reason: 'semantic', intentId: 'semantic_demo'));
  _expect(r2.intentId == 'semantic_demo', '合法语义结果被采用');

  // 低置信度图片分支被收回（禁止静默自动图搜）
  final r3 = await dbRouteSearchIntent('随便一句话',
      classifier: (t, {required hasImage, context}) async => const RouteDecision(
          needSearch: true, source: RouteSource.external, imageBranch: ImageBranch.visual, confidence: 0.2, reason: '', intentId: 'x'));
  _expect(r3.imageBranch == ImageBranch.none, '低置信度 visual 被收回');

  // 分类器抛错 → 回落
  final r4 = await dbRouteSearchIntent('查一下今天的天气',
      classifier: (t, {required hasImage, context}) async => throw StateError('timeout'));
  _expect(r4.needSearch, '分类器抛错 → 确定性规则仍可判定');

  // 负向门控：创作 / 翻译 / 计算 / 代码 不检索
  for (final q in <String>['帮我写一首关于秋天的诗', '把这句话翻译成英文', '123 乘以 456 等于多少', '帮我写一个 Python 冒泡排序函数']) {
    final d = dbRouteDecisionDeterministic(q);
    _expect(!d.needSearch, '内部任务不联网: $q');
  }

  // hybrid：既有本地资料线索又有外网检索诉求
  final hybrid = dbRouteDecisionDeterministic('搜索一下，另外我的知识库里有没有相关笔记');
  _expect(hybrid.needSearch && hybrid.source == RouteSource.hybrid, '本地线索 + 检索动词 → hybrid');

  // ---------- B. 任务规划 ----------
  final simple = dbBuildSearchPlan(query: 'iPhone 16 价格', decision: weather);
  _expect(simple.isSimple, '单点问题为简单任务');
  _expect(simple.subQueries.length == 1, '简单任务 1 条子查询');

  final complex = dbBuildSearchPlan(query: '小米14 和 华为Pura70 对比 哪个好', decision: weather);
  _expect(!complex.isSimple, '对比类问题为复杂任务');
  _expect(complex.subQueries.length > 1, '复杂任务拆出多子查询');
  _expect(complex.subQueries.length <= dbSearchBudgetDefault.maxSubQueries, '不超过子查询预算');

  final twoQ = dbBuildSearchPlan(query: '北京今天的天气怎么样？上海呢？', decision: weather);
  _expect(!twoQ.isSimple, '两个问号 → 复杂');

  final hp = dbBuildSearchPlan(
      query: '北京天气',
      decision: const RouteDecision(
          needSearch: true,
          source: RouteSource.hybrid,
          imageBranch: ImageBranch.none,
          confidence: 0.9,
          reason: '',
          intentId: 'hybrid_demo'));
  _expect(hp.subQueries.any((e) => e.source == 'local'), 'hybrid 计划含本地子查询');
  _expect(!hp.isSimple, 'hybrid 走调度器（非简单直通）');

  // 预算兜底：极长枚举也不超上限
  final many = dbBuildSearchPlan(query: '苹果、香蕉、橘子、葡萄、西瓜、菠萝、草莓、芒果 的价格', decision: weather);
  _expect(many.subQueries.length <= dbSearchBudgetDefault.maxSubQueries, '枚举被预算截断');

  // ---------- C. 证据账本 ----------
  final ledger = EvidenceLedger();
  final l0 = ledger.addSearchResult(_res(<DbSearchDoc>[
    _doc('某手机售价 4999 元', 'https://a.example.com/p', '某手机售价 4999 元，现已开售。', host: 'a.example.com'),
  ]));
  _expect(l0 == 1, '第一条主张入账');
  _expect(ledger.items.single.status == EvidenceStatus.singleSource, '单一来源');

  ledger.addSearchResult(_res(<DbSearchDoc>[
    _doc('某手机售价 4999 元', 'https://b.example.com/p', '某手机售价 4999 元，现已开售。', host: 'b.example.com'),
  ]));
  _expect(ledger.items.single.status == EvidenceStatus.consistent, '第二来源 → 多源一致');

  // 同 URL 去重
  ledger.addSearchResult(_res(<DbSearchDoc>[
    _doc('某手机售价 4999 元', 'https://b.example.com/p', '某手机售价 4999 元，现已开售。', host: 'b.example.com'),
  ]));
  _expect(ledger.items.single.sources.length == 2, '同 URL 不再加来源');

  // 冲突：同一主张、数字完全不同
  final ledger2 = EvidenceLedger();
  ledger2.addSearchResult(_res(<DbSearchDoc>[
    _doc('某机型跑分', 'https://a.example.com/x', '跑分 1200000 分', host: 'a.example.com'),
  ]));
  ledger2.addSearchResult(_res(<DbSearchDoc>[
    _doc('某机型跑分', 'https://c.example.com/x', '跑分 986000 分', host: 'c.example.com'),
  ]));
  _expect(ledger2.items.single.status == EvidenceStatus.conflict, '数字冲突 → conflict');

  // 本地知识入库
  final lc = ledger.addLocalRows(<Map<String, dynamic>>[
    <String, dynamic>{'id': 'note-1', 'title': '我的减脂笔记', 'content': '每天walking 8000 步'},
  ]);
  _expect(lc == 1, '本地条目入账');
  _expect(ledger.localCount == 1, '本地来源计数');

  // 账本可序列化往返
  final rt = EvidenceLedger.fromJson(ledger.toJson());
  _expect(rt.length == ledger.length, '账本 JSON 往返条数一致');

  // ---------- D. 检索调度 ----------
  var calls = 0;
  final dispatcher = RetrievalDispatcher(
    externalSearch: ({
      required String query,
      required String searchType,
      imageBytes,
      required int docCount,
      required int maxSnippetLength,
    }) async {
      calls++;
      if (query.contains('空')) {
        return DbSearchResult(ok: true, searchType: 'web', query: query, docs: const <DbSearchDoc>[], total: 0);
      }
      return _res(<DbSearchDoc>[
        _doc('关于 $query 的结果', 'https://x.example.com/${Uri.encodeComponent(query)}',
            '这是 $query 的检索摘要。', host: 'x.example.com'),
      ], query: query);
    },
  );
  final out = await dispatcher.run(complex);
  _expect(out.searchesRun <= complex.maxSubQueries, '调度次数不超预算');
  _expect(out.ledger.length > 0, '调度结果入账');
  _expect(calls == out.searchesRun, '外网调用次数 == searchesRun');

  // 取消令牌
  var cancelNow = false;
  final cancelling = RetrievalDispatcher(
    externalSearch: ({
      required String query,
      required String searchType,
      imageBytes,
      required int docCount,
      required int maxSnippetLength,
    }) async {
      cancelNow = true;
      return _res(<DbSearchDoc>[
        _doc('结果 $query', 'https://y.example.com/1', '摘要', host: 'y.example.com'),
      ], query: query);
    },
    isCancelled: () => cancelNow,
  );
  final out2 = await cancelling.run(complex);
  _expect(out2.aborted, '取消后被中止');
  _expect(out2.searchesRun <= 1, '取消后不再派发新子查询');

  // 结果为空 → 记缺口 → 第二轮补查不超过预算
  var calls2 = 0;
  final gapDispatch = RetrievalDispatcher(
    externalSearch: ({
      required String query,
      required String searchType,
      imageBytes,
      required int docCount,
      required int maxSnippetLength,
    }) async {
      calls2++;
      return DbSearchResult(ok: true, searchType: 'web', query: query, docs: const <DbSearchDoc>[], total: 0);
    },
  );
  final out3 = await gapDispatch.run(complex);
  _expect(out3.ledger.gaps.isNotEmpty, '空结果记缺口');
  _expect(out3.searchesRun <= complex.maxSubQueries, '补查仍在预算内');
  _expect(out3.roundsRun <= complex.maxRounds, '轮次不超预算');
  _expect(calls2 == out3.searchesRun, '空结果路径的调用次数一致');

  // ---------- E. 综合交付 ----------
  final syn = dbSynthesizeLedger(ledger2, query: '跑分');
  _expect(syn.contextText.contains('存在冲突'), '综合文本标出冲突分组');
  _expect(syn.contextText.contains('https://a.example.com/x'), '保留来源 URL');
  _expect(syn.conflictCount >= 1, '冲突计数正确');

  final syn2 = dbSynthesizeLedger(ledger, query: '手机');
  _expect(syn2.contextText.contains('多源一致'), '多源一致分组');
  _expect(syn2.contextText.contains('本地知识库'), '本地来源有区分标注');

  // Context 参数不影响同步兜底
  final ctx = SearchContext(previousUserText: '北京天气', previousSearchQuery: '北京天气', previousSearched: true);
  final follow = dbRouteDecisionDeterministic('那明天呢', context: ctx);
  _expect(follow.needSearch, '省略式追问继承检索意图');

  // ---------- F. 语义分类器输出解析 ----------
  final sd = dbParseRouteClassifierOutput(
      '```json\n{"need":true,"source":"external","image":"none","confidence":0.8,"reason":"问价格","intent":"latest_news"}\n```');
  _expect(sd != null && sd.needSearch && sd.source == RouteSource.external, '解析围栏 JSON');
  _expect(dbParseRouteClassifierOutput('not json') == null, '非 JSON → null');
  final sd2 = dbParseRouteClassifierOutput('{"need":false}');
  _expect(sd2 != null && !sd2.needSearch && sd2.source == RouteSource.none, '缺字段时归一化');
  final sd3 = dbParseRouteClassifierOutput(
      '{"need":true,"source":"bogus","image":"none","confidence":2,"reason":"","intent":""}');
  _expect(sd3 != null && sd3.confidence == 1.0, '越界 confidence 被夹紧');

  print('✅ search_v3_test 通过：$_pass 项断言全部成立');
}
