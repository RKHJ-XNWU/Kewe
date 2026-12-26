// ============================================================
// search/synthesizer.dart —— 超级智能搜索 3.0 · 综合交付
// ------------------------------------------------------------
// 把证据账本转成「给主模型看的上下文」：先给结论分组（多源一致 → 单一来源
// → 存在冲突 → 未证实缺口），每条带真实来源 URL，本地与外网来源分开标注。
//
// 本模块不做新检索、不读写配置，只是把账本渲染成文本（可单测）。
// ============================================================

import 'evidence_ledger.dart';

/// 一次综合的产出摘要（便于日志 / 埋点）。
class SynthesisResult {
  final String contextText;
  final List<String> caveats;
  final int evidenceCount;
  final int conflictCount;
  final int gapCount;

  const SynthesisResult({
    required this.contextText,
    required this.caveats,
    required this.evidenceCount,
    required this.conflictCount,
    required this.gapCount,
  });
}

String _short(String s, int max) {
  final t = s.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (t.length <= max) return t;
  return '${t.substring(0, max)}…';
}

String _sourcesLine(Evidence e) {
  final hosts = <String>[];
  for (final s in e.sources) {
    final h = s.host.trim().isNotEmpty ? s.host.trim() : '未知来源';
    if (!hosts.contains(h)) hosts.add(h);
  }
  return hosts.join(' | ');
}

String _urlsLine(Evidence e) {
  final urls = <String>[];
  for (final s in e.sources) {
    final u = s.url.trim();
    if (u.isNotEmpty && !urls.contains(u)) urls.add(u);
  }
  return urls.join(' | ');
}

/// 把账本渲染成上下文文本。
///
/// [maxChars] 仅作为极端情况下的硬上限（默认 6000，正常不会触发）。
SynthesisResult dbSynthesizeLedger(
  EvidenceLedger ledger, {
  String query = '',
  int maxChars = 6000,
}) {
  final sb = StringBuffer();
  sb.writeln('【超级智能搜索 3.0 · 证据账本】');
  if (query.trim().isNotEmpty) sb.writeln('query: ${query.trim()}');
  sb.writeln('说明：以下内容来自真实检索结果（外网搜索 / 本地知识库）。'
      '引用事实时保留来源 URL；单一来源请用「据报道 / 据…显示」的措辞；'
      '「存在冲突」与「未证实」必须向用户如实说明，禁止编造来源。');

  final consistent =
      ledger.items.where((e) => e.status == EvidenceStatus.consistent).toList();
  final single =
      ledger.items.where((e) => e.status == EvidenceStatus.singleSource).toList();
  final conflict =
      ledger.items.where((e) => e.status == EvidenceStatus.conflict).toList();
  final unverified = ledger.items
      .where((e) => e.status == EvidenceStatus.unverified)
      .toList();

  var idx = 0;
  void writeItems(String title, List<Evidence> list, {String hint = ''}) {
    if (list.isEmpty) return;
    sb.writeln('');
    sb.writeln('【$title】${hint.isEmpty ? '' : '（$hint）'}');
    for (final e in list) {
      idx++;
      final kindTag = e.sourceKind == 'local' ? '［本地知识库］' : '';
      sb.writeln('$idx. $kindTag${e.claim}');
      if (e.sources.isNotEmpty) {
        final hosts = _sourcesLine(e);
        if (hosts.isNotEmpty) sb.writeln('   来源: $hosts');
      }
      final urls = _urlsLine(e);
      if (urls.isNotEmpty) sb.writeln('   URL: $urls');
      if (e.excerpt.trim().isNotEmpty) {
        sb.writeln('   摘要: ${_short(e.excerpt, 360)}');
      }
      for (final img in e.images.take(4)) {
        final alt = e.claim.isEmpty ? '搜索结果图片' : e.claim;
        sb.writeln('   图片: ![$alt]($img)');
      }
    }
  }

  writeItems('多源一致', consistent, hint: '多个独立来源指向同一说法，可信度最高');
  writeItems('单一来源', single, hint: '只有一个来源，引用时需表明出处，不要夸大确定性');
  writeItems('存在冲突', conflict,
      hint: '多来源说法互相矛盾，必须把双方说法与来源并列告知用户，不得只挑一方');
  writeItems('未证实', unverified, hint: '未检索到可核实来源，回答时如实说明');

  if (ledger.gaps.isNotEmpty) {
    sb.writeln('');
    sb.writeln('【未证实 / 缺口】');
    for (final g in ledger.gaps) {
      sb.writeln('- $g（没有检索到可核实的来源）');
    }
  }

  if (ledger.length == 0 && ledger.gaps.isEmpty) {
    sb.writeln('');
    sb.writeln('（本次检索没有返回任何可用结果。若无法回答，请如实说明没有检索到，'
        '不要编造来源。）');
  }

  sb.writeln('');
  sb.writeln('【图片展示硬性要求】上面以 `![说明](url)` 形式给出的图片必须原样保留，'
      '让前端直接显示；禁止改写成「查看原图」或其他纯文字链接，禁止省略图片。');

  var text = sb.toString();
  if (text.length > maxChars) {
    text = '${text.substring(0, maxChars)}\n…（证据账本超长已截断）';
  }

  final caveats = <String>[];
  if (conflict.isNotEmpty) {
    caveats.add('存在 ${conflict.length} 条冲突主张，需并列双方说法');
  }
  if (unverified.isNotEmpty || ledger.gaps.isNotEmpty) {
    caveats.add(
        '存在 ${unverified.length + ledger.gaps.length} 个未证实缺口，需如实告知');
  }
  if (consistent.isNotEmpty) {
    caveats.add('${consistent.length} 条主张获多源一致证实');
  }

  return SynthesisResult(
    contextText: text,
    caveats: caveats,
    evidenceCount: ledger.length,
    conflictCount: conflict.length,
    gapCount: unverified.length + ledger.gaps.length,
  );
}


/// 工具链路（tools.dart）专用：把账本渲染成「工具返回值」文本。
///
/// 与 dbSearchToolText 的字段口径保持一致（链接 / 来源 / 摘要 / 图片），
/// 另加可信度分组与缺口，供模型在工具模式下复用同一套证据口径。
String dbSynthesizeLedgerToolText(EvidenceLedger ledger, {String query = ''}) {
  final sb = StringBuffer();
  sb.writeln('✅ 超级智能搜索 3.0 · 证据账本'
      '${query.trim().isEmpty ? '' : '（query: ${query.trim()}）'}');
  sb.writeln('共 ${ledger.length} 条主张，来自 ${ledger.items.fold<int>(0, (a, e) => a + e.sources.length)} 个来源。'
      '引用时保留链接；单一来源需标明出处；冲突与缺口要如实说明。');

  var idx = 0;
  void writeGroup(String title, List<Evidence> list) {
    if (list.isEmpty) return;
    sb.writeln('');
    sb.writeln('【$title】');
    for (final e in list) {
      idx++;
      final tag = e.sourceKind == 'local' ? '［本地知识库］' : '';
      sb.writeln('$idx. $tag${e.claim}');
      final urls = _urlsLine(e);
      if (urls.isNotEmpty) sb.writeln('   链接：$urls');
      final hosts = _sourcesLine(e);
      if (hosts.isNotEmpty) sb.writeln('   来源：$hosts');
      if (e.excerpt.trim().isNotEmpty) {
        sb.writeln('   摘要：${_short(e.excerpt, 360)}');
      }
      for (final img in e.images.take(5)) {
        final alt = e.claim.isEmpty ? '搜索结果图片' : e.claim;
        sb.writeln('   图片：![$alt]($img)');
      }
    }
  }

  writeGroup('多源一致', ledger.items.where((e) => e.status == EvidenceStatus.consistent).toList());
  writeGroup('单一来源', ledger.items.where((e) => e.status == EvidenceStatus.singleSource).toList());
  writeGroup('存在冲突', ledger.items.where((e) => e.status == EvidenceStatus.conflict).toList());
  writeGroup('未证实', ledger.items.where((e) => e.status == EvidenceStatus.unverified).toList());

  if (ledger.gaps.isNotEmpty) {
    sb.writeln('');
    sb.writeln('【未证实 / 缺口】');
    for (final g in ledger.gaps) {
      sb.writeln('- $g（没有检索到可核实的来源）');
    }
  }
  if (ledger.length == 0 && ledger.gaps.isEmpty) {
    sb.writeln('（没有返回任何结果。若无法回答，请如实说明没有检索到，不要编造来源。）');
  }
  sb.writeln('');
  sb.writeln('【图片展示硬性要求】上面以 `![说明](url)` 形式给出的图片必须原样保留，'
      '让前端直接显示；禁止改写成「查看原图」或其他纯文字链接。');
  return sb.toString();
}
