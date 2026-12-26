// ============================================================
// search/evidence_ledger.dart —— 超级智能搜索 3.0 · 证据账本
// ------------------------------------------------------------
// 检索结果不再直接塞给模型，先进入账本做：去重 → 归类 → 分级 → 标冲突 → 记缺口。
//
// 账本结构可序列化（toJson / fromJson），也可以随会话上下文保存。
// 只做数据结构与归并规则，不发起网络、不读配置。
// ============================================================

import '../doubao_search.dart' show DbSearchResult, DbSearchDoc;

/// 证据可信度分级（3.0 蓝图定义）。
enum EvidenceStatus {
  /// 多源一致：两个以上不同来源给出同一主张。
  consistent,

  /// 单一来源：只有一个来源，未获旁证。
  singleSource,

  /// 冲突：多来源对同一主张给出互相矛盾的信息（数字等）。
  conflict,

  /// 未证实：记为缺口，等待补查。
  unverified,
}

String dbEvidenceStatusLabel(EvidenceStatus s) {
  switch (s) {
    case EvidenceStatus.consistent:
      return '多源一致';
    case EvidenceStatus.singleSource:
      return '单一来源';
    case EvidenceStatus.conflict:
      return '存在冲突';
    case EvidenceStatus.unverified:
      return '未证实';
  }
}

/// 一条真实来源。
class EvidenceSource {
  final String title;
  final String url;
  final String host;
  final DateTime? fetchedAt;

  const EvidenceSource({
    this.title = '',
    this.url = '',
    this.host = '',
    this.fetchedAt,
  });

  Map<String, dynamic> toJson() => <String, dynamic>{
        'title': title,
        'url': url,
        'host': host,
        'fetchedAt': fetchedAt?.toIso8601String() ?? '',
      };

  static EvidenceSource fromJson(Map<String, dynamic> m) => EvidenceSource(
        title: '${m['title'] ?? ''}',
        url: '${m['url'] ?? ''}',
        host: '${m['host'] ?? ''}',
        fetchedAt: DateTime.tryParse('${m['fetchedAt'] ?? ''}'),
      );
}

/// 一条带来源的证据（主张 + 状态 + 摘录）。
class Evidence {
  /// 主张（一句话）。
  final String claim;

  /// 当前可信度分级。
  EvidenceStatus status;

  /// 支撑该主张的全部来源。
  final List<EvidenceSource> sources;

  /// 相关片段（来自搜索摘要或本地条目正文）。
  final String excerpt;

  /// 来源类别：local | external | image
  final String sourceKind;

  /// 可渲染的图片路径（已走同源代理，直接进 Markdown 图片语法）。
  final List<String> images;

  Evidence({
    required this.claim,
    this.status = EvidenceStatus.singleSource,
    List<EvidenceSource>? sources,
    this.excerpt = '',
    this.sourceKind = 'external',
    List<String>? images,
  })  : sources = sources ?? <EvidenceSource>[],
        images = images ?? <String>[];

  Map<String, dynamic> toJson() => <String, dynamic>{
        'claim': claim,
        'status': status.name,
        'sources': sources.map((e) => e.toJson()).toList(growable: false),
        'excerpt': excerpt,
        'sourceKind': sourceKind,
        'images': images,
      };

  static Evidence fromJson(Map<String, dynamic> m) {
    var st = EvidenceStatus.singleSource;
    for (final s in EvidenceStatus.values) {
      if (s.name == '${m['status'] ?? ''}') st = s;
    }
    return Evidence(
      claim: '${m['claim'] ?? ''}',
      status: st,
      sources: ((m['sources'] as List?) ?? const <dynamic>[])
          .whereType<Map>()
          .map((e) => EvidenceSource.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      excerpt: '${m['excerpt'] ?? ''}',
      sourceKind: '${m['sourceKind'] ?? 'external'}',
      images: ((m['images'] as List?) ?? const <dynamic>[])
          .map((e) => '$e')
          .where((e) => e.isNotEmpty)
          .toList(),
    );
  }
}

String _normClaim(String s) {
  var t = s.trim().toLowerCase();
  t = t.replaceAll(RegExp(r'\s+'), ' ');
  t = t.replaceAll(RegExp(r'[\s\p{P}\p{S}]+', unicode: true), '');
  return t;
}

String _normUrl(String raw) {
  var u = raw.trim();
  if (u.isEmpty) return '';
  u = u.replaceFirst(RegExp(r'^https?://', caseSensitive: false), '');
  u = u.replaceFirst(RegExp(r'^www\.', caseSensitive: false), '');
  final qi = u.indexOf('?');
  if (qi >= 0) u = u.substring(0, qi);
  u = u.replaceAll(RegExp(r'/+$'), '');
  return u.toLowerCase();
}

final RegExp _numRe = RegExp(r'\d+(?:[.,]\d+)?');

List<String> _numbersOf(String s) =>
    _numRe.allMatches(s).map((m) => m.group(0)!).toList(growable: false);

/// 粗粒度冲突判定：同一主张的两个来源摘录里都带数字，但完全没有共同数字。
///
/// 只作为「提醒并列双方说法」的信号，不直接下结论（假阳性由 synthesizer
/// 标注为「存在差异」而不是断言谁对谁错）。
bool _looksConflicting(String a, String b) {
  final na = _numbersOf(a);
  final nb = _numbersOf(b);
  if (na.isEmpty || nb.isEmpty) return false;
  final sa = na.toSet();
  final sb = nb.toSet();
  return sa.intersection(sb).isEmpty;
}

/// 证据账本：去重、归类、分级、记缺口、判饱和。
class EvidenceLedger {
  final List<Evidence> _items = <Evidence>[];
  final Map<String, int> _claimIndex = <String, int>{};

  /// 未证实 / 需要补查的缺口（子查询文本）。
  final List<String> gaps = <String>[];

  /// 记录每个来源实际被采用的次数（去重统计用）。
  int duplicateDropped = 0;

  List<Evidence> get items => List<Evidence>.unmodifiable(_items);

  int get length => _items.length;

  bool get isEmpty => _items.isEmpty;

  int countBy(EvidenceStatus s) =>
      _items.where((e) => e.status == s).length;

  /// 来自本地知识库的条数（结论需区分本地/外网来源）。
  int get localCount => _items.where((e) => e.sourceKind == 'local').length;

  int get externalCount =>
      _items.where((e) => e.sourceKind == 'external').length;

  /// 证据覆盖率：已被证实（非 unverified）的主张占比。
  double get coverage {
    if (_items.isEmpty) return 0;
    final ok = _items
        .where((e) =>
            e.status == EvidenceStatus.consistent ||
            e.status == EvidenceStatus.singleSource)
        .length;
    return ok / _items.length;
  }

  /// 把一条 DbSearchResult 全部灌进账本；返回新增的「主张」条数。
  int addSearchResult(DbSearchResult r, {String sourceKind = 'external'}) {
    if (!r.ok) return 0;
    var added = 0;
    for (final d in r.docs) {
      if (addDoc(d, sourceKind: sourceKind)) added++;
    }
    return added;
  }

  /// 把一条 DbSearchDoc 灌进账本；返回是否形成新主张。
  bool addDoc(DbSearchDoc d, {String sourceKind = 'external'}) {
    final claim = (d.title.trim().isNotEmpty)
        ? d.title.trim()
        : (d.text.trim().isNotEmpty
            ? d.text.trim().split('\n').first
            : (d.url.isNotEmpty ? d.url : '未命名来源'));
    final key = _normClaim(claim);
    if (key.isEmpty) return false;

    final src = EvidenceSource(
      title: d.title.trim(),
      url: d.url.trim(),
      host: d.host.trim(),
      fetchedAt: DateTime.now(),
    );
    final excerpt = d.text.length > 400 ? '${d.text.substring(0, 400)}…' : d.text;
    final imgs = d.images.take(4).toList(growable: false);

    final existingIdx = _claimIndex[key];
    if (existingIdx != null) {
      final e = _items[existingIdx];
      // 同 URL 的重复来源直接丢掉（去重）。
      final nu = _normUrl(src.url);
      if (nu.isNotEmpty &&
          e.sources.any((s) => _normUrl(s.url) == nu)) {
        duplicateDropped++;
        return false;
      }
      e.sources.add(src);
      if (imgs.isNotEmpty) {
        for (final u in imgs) {
          if (!e.images.contains(u) && e.images.length < 6) e.images.add(u);
        }
      }
      if (_looksConflicting(e.excerpt, excerpt)) {
        e.status = EvidenceStatus.conflict;
      } else if (e.sources.length >= 2 &&
          e.status == EvidenceStatus.singleSource) {
        e.status = EvidenceStatus.consistent;
      }
      return false;
    }
    return _addIndependent(claim, src, excerpt, sourceKind, imgs);
  }

  bool _addIndependent(
    String claim,
    EvidenceSource src,
    String excerpt,
    String sourceKind,
    List<String> imgs,
  ) {
    final key = _normClaim(claim);
    if (_claimIndex.containsKey(key)) {
      // 同主张但来源类别不同的第二次命中：并入已有条目（不新建重复行）。
      final e = _items[_claimIndex[key]!];
      e.sources.add(src);
      if (e.status == EvidenceStatus.singleSource &&
          e.sources.length >= 2) {
        e.status = EvidenceStatus.consistent;
      }
      return false;
    }
    _claimIndex[key] = _items.length;
    _items.add(Evidence(
      claim: claim,
      status: EvidenceStatus.singleSource,
      sources: <EvidenceSource>[src],
      excerpt: excerpt,
      sourceKind: sourceKind,
      images: imgs,
    ));
    return true;
  }

  /// 把本地知识库条目灌进账本（sourceKind = local）。
  ///
  /// 条目形如：{id, title, content, collection, tags...}（searchKnowledge 返回）。
  int addLocalRows(List<Map<String, dynamic>> rows, {String query = ''}) {
    var added = 0;
    for (final row in rows) {
      final title = '${row['title'] ?? ''}'.trim();
      if (title.isEmpty) continue;
      // searchKnowledge 返回的是 preview（摘要片段），readKnowledgeEntry 才有 content。
      final content = '${row['content'] ?? row['preview'] ?? ''}'.trim();
      final id = '${row['id'] ?? ''}'.trim();
      final claim = title;
      final key = _normClaim(claim);
      if (key.isEmpty) continue;
      if (_claimIndex.containsKey(key)) {
        duplicateDropped++;
        continue;
      }
      _claimIndex[key] = _items.length;
      _items.add(Evidence(
        claim: claim,
        status: EvidenceStatus.singleSource,
        sources: <EvidenceSource>[
          EvidenceSource(
            title: title,
            url: id.isEmpty ? 'local:$key' : 'local:$id',
            host: '知识库',
            fetchedAt: DateTime.now(),
          ),
        ],
        excerpt: content.length > 400 ? '${content.substring(0, 400)}…' : content,
        sourceKind: 'local',
      ));
      added++;
    }
    return added;
  }

  /// 记一条缺口（未证实）。
  void addGap(String text) {
    final t = text.trim();
    if (t.isEmpty) return;
    if (gaps.contains(t)) return;
    gaps.add(t);
    _items.add(Evidence(
      claim: t,
      status: EvidenceStatus.unverified,
      sources: const <EvidenceSource>[],
      excerpt: '',
      sourceKind: 'external',
    ));
  }

  /// 把缺口转为已证实（补查命中后调用），返回是否找到该缺口。
  bool resolveGap(String text) {
    for (final e in _items) {
      if (e.status == EvidenceStatus.unverified && e.claim == text) {
        e.status = EvidenceStatus.singleSource;
        gaps.remove(text);
        return true;
      }
    }
    return false;
  }

  /// 清理没有来源的 unverified 占位（未找到任何证据的缺口保留在 gaps 里）。
  void pruneEmptyUnverified() {
    _items.removeWhere((e) =>
        e.status == EvidenceStatus.unverified && e.sources.isEmpty);
    _claimIndex
      ..clear()
      ..addEntries(
          _items.asMap().entries.map((kv) => MapEntry(_normClaim(kv.value.claim), kv.key)));
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
        'items': _items.map((e) => e.toJson()).toList(growable: false),
        'gaps': gaps,
        'duplicateDropped': duplicateDropped,
      };

  static EvidenceLedger fromJson(Map<String, dynamic> m) {
    final l = EvidenceLedger();
    for (final raw in (m['items'] as List?) ?? const <dynamic>[]) {
      if (raw is Map) {
        final e = Evidence.fromJson(Map<String, dynamic>.from(raw));
        l._claimIndex[_normClaim(e.claim)] = l._items.length;
        l._items.add(e);
      }
    }
    for (final g in (m['gaps'] as List?) ?? const <dynamic>[]) {
      final s = '$g'.trim();
      if (s.isNotEmpty && !l.gaps.contains(s)) l.gaps.add(s);
    }
    return l;
  }
}
