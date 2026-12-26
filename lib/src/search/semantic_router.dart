// ============================================================
// search/semantic_router.dart —— 超级智能搜索 3.0 · 语义意图分类器
// ------------------------------------------------------------
// 用一次「轻量模型分类调用」得到 RouteDecision：
//   · 只输出结构化字段（need / source / image / confidence / reason / intent），
//     不做完整回答，控制往返成本；
//   · 任何异常（超时 / 非法 JSON / 字段越界）→ 返回 null，
//     调用方自动回落 intent_router 的确定性规则兜底。
//
// 是否启用由调用方决定（chat_send 里受 KEWE_ROUTE_SEMANTIC 环境变量控制），
// 本模块只提供「分类」能力本身。
// ============================================================

import 'dart:convert';

import '../deepseek_api.dart' show callDsChatAPI, DS_API_URL;
import '../search_intent.dart' show SearchContext;
import 'intent_router.dart';

/// 分类器使用的轻量模型（固定用最便宜的对话模型，不跟随用户主模型）。
const String dbRouteClassifierModel = 'deepseek-chat';

const String _routerSystemPrompt = '''你是「超级智能搜索」的意图分流器，只做分类，不回答问题。
只输出一行 JSON，禁止 Markdown、禁止解释、禁止多余文字。

字段含义：
- need: 这句话是否需要检索（true/false）
- source: none（无需检索）| local（只查用户自己的知识库/笔记）| external（查外网事实/实时信息）| hybrid（本地+外网都要）
- image: none（不涉及图片）| understand（本轮带图，先理解图片）| visual（明确要求以图搜图/溯源）| image（明确要同类图片素材）
- confidence: 0~1 的把握程度
- reason: 不超过 20 字的可读理由
- intent: 稳定的英文 id，如 explicit_search / latest_news / fact_check / local_knowledge / small_talk / translation

判定纪律：
- 闲聊、问候、翻译、计算、写作、代码、纯定义、常识 → need=false, source=none
- 不确定是否需要检索时一律保守：need=false, source=none
- 没有明确要求找图/搜图时，image 不要填 visual 或 image

输出示例：{"need":true,"source":"external","image":"none","confidence":0.9,"reason":"问最新价格","intent":"latest_news"}''';

/// 解析分类器的输出；非法结构一律返回 null（由调用方回落确定性规则）。
RouteDecision? dbParseRouteClassifierOutput(String raw) {
  var t = raw.trim();
  if (t.isEmpty) return null;
  // 去掉可能的 ```json 围栏 / 前后噪声，只取第一个 { 到最后一个 }。
  final s = t.indexOf('{');
  final e = t.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  t = t.substring(s, e + 1);

  Map<String, dynamic> m;
  try {
    final v = jsonDecode(t);
    if (v is! Map) return null;
    m = Map<String, dynamic>.from(v);
  } catch (_) {
    return null;
  }

  var need = false;
  final rawNeed = m['need'];
  if (rawNeed is bool) {
    need = rawNeed;
  } else if (rawNeed is String) {
    need = rawNeed.trim().toLowerCase() == 'true';
  } else if (rawNeed is num) {
    need = rawNeed != 0;
  }

  var source = '${m['source'] ?? ''}'.trim().toLowerCase();
  if (!RouteSource.values.contains(source)) {
    source = need ? RouteSource.external : RouteSource.none;
  }
  if (!need) source = RouteSource.none;
  if (need && source == RouteSource.none) source = RouteSource.external;

  var image = '${m['image'] ?? m['imageBranch'] ?? ''}'.trim().toLowerCase();
  if (!ImageBranch.values.contains(image)) image = ImageBranch.none;

  var confidence = 0.0;
  final rc = m['confidence'];
  if (rc is num) {
    confidence = rc.toDouble();
  } else {
    confidence = double.tryParse('${rc ?? ''}') ?? 0.0;
  }
  if (confidence < 0) confidence = 0;
  if (confidence > 1) confidence = 1;

  final reason = '${m['reason'] ?? ''}'.trim();
  var intent = '${m['intent'] ?? ''}'.trim();
  if (intent.isEmpty) intent = need ? 'semantic_search' : 'small_talk';

  final d = RouteDecision(
    needSearch: need,
    source: source,
    imageBranch: image,
    confidence: confidence,
    reason: reason.isEmpty ? '语义意图分流' : reason,
    intentId: intent,
  );
  if (!dbRouteDecisionIsLegal(d)) return null;
  return d;
}

/// 调一次轻量模型做语义分类；失败/超时/非法结构 → null。
Future<RouteDecision?> dbClassifyRouteWithModel({
  required String apiKey,
  String model = dbRouteClassifierModel,
  String apiUrl = DS_API_URL,
  required String text,
  required bool hasImage,
  SearchContext? context,
  int timeoutMs = 6000,
}) async {
  if (apiKey.trim().isEmpty) return null;
  final sq = text.trim();
  if (sq.isEmpty) return null;

  final buf = StringBuffer();
  if (context != null && context.previousUserText.trim().isNotEmpty) {
    buf.writeln('上一轮用户说：${context.previousUserText.trim()}');
    buf.writeln('上一轮是否检索过：${context.previousSearched ? '是' : '否'}');
  }
  buf.writeln('本轮是否带图片附件：${hasImage ? '是' : '否'}');
  buf.writeln('本轮用户消息：$sq');

  try {
    final r = await callDsChatAPI(
      apiKey,
      model,
      <Map<String, dynamic>>[
        <String, dynamic>{'role': 'system', 'content': _routerSystemPrompt},
        <String, dynamic>{'role': 'user', 'content': buf.toString()},
      ],
      200,
      0.0,
      null,
      apiUrl: apiUrl,
    ).timeout(Duration(milliseconds: timeoutMs));
    return dbParseRouteClassifierOutput(r.content);
  } catch (_) {
    return null;
  }
}
