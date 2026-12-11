// ============================================================
// devtools.dart —— 开发者工具：注入提示词（system 角色注入）
//
// 存储（2026-12-05 起）：
//   DATA_DIR/deepseek_chat/devtools/prompts/<id>.md
//   —— 每条提示词一个独立 Markdown 文档，不再把所有提示词塞进
//      inject_prompts.sts 一个文件。文档格式：
//
//      ---
//      id: dsp_xxx
//      title: 标题
//      createdAt: 2026-12-05T...
//      ---
//      提示词正文（可多行）
//
//   也兼容外部直接放入的 .md / .txt：
//     · 有 front matter：按 id/title/createdAt 读取；
//     · 无 front matter：第一行 "# 标题" 作为标题，其余为正文；
//       没有标题行时用文件名作标题。
//
//   旧的 inject_prompts.sts 会在启动时自动拆分迁移为独立文件，
//   原文件重命名为 inject_prompts.sts.migrated.bak，不丢数据。
// ============================================================

import 'dart:convert';
import 'dart:io';

import 'ds_crypto.dart';
import 'globals.dart';
import 'httpsrv.dart';
import 'sessions.dart' show initDsChatDir;

String get dsDevToolsDir => '$dsChatDir/devtools';
String get dsInjectPromptsDir => '$dsDevToolsDir/prompts';
String get dsLegacyInjectPromptsFile => '$dsDevToolsDir/inject_prompts.sts';
String get dsInjectPromptsMarker => '$dsDevToolsDir/.prompts_initialized';
String get dsActiveInjectPromptsFile => '$dsDevToolsDir/active_prompt_ids.json';

/// 兼容旧代码里的路径名：现在指向旧聚合文件，仅用于迁移。
String get dsInjectPromptsFile => dsLegacyInjectPromptsFile;

class DsInjectPrompt {
  String id;
  String title;
  String content;
  String createdAt;

  /// 来源文件；不返回给前端，只用于编辑/删除时定位。
  String file;

  DsInjectPrompt({
    required this.id,
    required this.title,
    required this.content,
    required this.createdAt,
    this.file = '',
  });

  Map<String, dynamic> toJson() =>
      {'id': id, 'title': title, 'content': content, 'createdAt': createdAt};
}

void initDsDevToolsDir() {
  initDsChatDir();
  ensureDir(dsDevToolsDir);
  ensureDir(dsInjectPromptsDir);
  final hadLegacy = migrateLegacyDsInjectPrompts();
  // 旧文件即使是空的，也视为“已经初始化过”，避免清空后又被种子数据填回来。
  if (hadLegacy && readDsInjectPrompts().isEmpty) _writePromptsMarker();
  seedDsInjectPrompts();
}

/// 把旧版单文件 inject_prompts.sts 拆成一条一个 .md。
/// 返回是否发现旧文件（不表示迁移是否成功）。
bool migrateLegacyDsInjectPrompts() {
  ensureDir(dsInjectPromptsDir);
  final legacy = File(dsLegacyInjectPromptsFile);
  if (!legacy.existsSync()) return false;
  final list = _readLegacyPrompts(legacy);
  var ok = true;
  for (final p in list) {
    final path = '$dsInjectPromptsDir/${_promptFileName(p.id)}';
    if (File(path).existsSync()) continue;
    if (!writeTextFile(path, _serializePrompt(p))) ok = false;
  }
  if (ok) {
    try {
      legacy.renameSync('${legacy.path}.migrated.bak');
    } catch (_) {
      // rename 失败也不能让旧文件继续参与读取；直接删掉（内容已拆分）。
      try {
        legacy.deleteSync();
      } catch (_) {}
    }
    logp('📦 注入提示词已拆分为独立文件（${list.length} 条）');
  } else {
    logp('⚠️ 注入提示词迁移未完成，保留旧文件：$dsLegacyInjectPromptsFile');
  }
  return true;
}

void seedDsInjectPrompts() {
  if (File(dsInjectPromptsMarker).existsSync()) return;
  if (readDsInjectPrompts().isNotEmpty) {
    _writePromptsMarker();
    return;
  }
  final now = DateTime.now();
  final list = [
    DsInjectPrompt(
      id: 'dsp_${fmtStamp14(now)}_${randomHex(6)}',
      title: '第 1 項目',
      content: '你好',
      createdAt: rfc3339(now),
    ),
    DsInjectPrompt(
      id: 'dsp_${fmtStamp14(now.add(const Duration(seconds: 1)))}_${randomHex(6)}',
      title: '第 2 項目',
      content: '大家好',
      createdAt: rfc3339(now.add(const Duration(seconds: 1))),
    ),
  ];
  if (saveDsInjectPrompts(list)) {
    _writePromptsMarker();
    logp('🌱 已投入注入提示词的初始数据（第 1 项=你好 / 第 2 项=大家好）');
  }
}

void _writePromptsMarker() {
  try {
    File(dsInjectPromptsMarker).writeAsStringSync(rfc3339(DateTime.now()));
  } catch (_) {}
}

List<DsInjectPrompt> readDsInjectPrompts() {
  ensureDir(dsInjectPromptsDir);
  migrateLegacyDsInjectPrompts();
  final list = <DsInjectPrompt>[];
  final seen = <String>{};
  for (final f in _promptFiles()) {
    final p = _parsePromptFile(f);
    if (p == null) continue;
    var id = p.id;
    var n = 2;
    while (seen.contains(id)) {
      id = '${p.id}__$n';
      n++;
    }
    p.id = id;
    seen.add(id);
    list.add(p);
  }
  list.sort((a, b) {
    final c = a.createdAt.compareTo(b.createdAt);
    return c != 0 ? c : a.id.compareTo(b.id);
  });
  return list;
}

bool saveDsInjectPrompts(List<DsInjectPrompt> list, {bool prune = false}) {
  ensureDir(dsInjectPromptsDir);
  var ok = true;
  for (final p in list) {
    final path = _promptPath(p);
    if (writeTextFile(path, _serializePrompt(p))) {
      p.file = path;
    } else {
      ok = false;
    }
  }
  if (!ok) return false;

  // 只有明确要求 prune（清空/批量删除）时才清理不在 list 里的托管文件，
  // 普通新增/编辑绝不顺手删外部文件。
  if (prune) {
    final keep = <String>{};
    for (final p in list) {
      if (p.file.isNotEmpty) keep.add(File(p.file).absolute.path);
    }
    for (final f in _promptFiles()) {
      if (keep.contains(f.absolute.path)) continue;
      final parsed = _parsePromptFile(f);
      if (list.isEmpty || (parsed != null && parsed.id.startsWith('dsp_'))) {
        try {
          f.deleteSync();
        } catch (_) {}
      }
    }
  }
  return true;
}

/// 删除单条提示词对应的文件（外部文件名不一定是 id，必须按来源文件删）。
bool deleteDsInjectPromptFile(DsInjectPrompt p) {
  if (p.file.isEmpty) return true;
  try {
    final f = File(p.file);
    if (f.existsSync()) f.deleteSync();
    return true;
  } catch (e) {
    logp('❌ 删除注入提示词文件失败 ${p.file}: $e');
    return false;
  }
}

/// 供聊天发送时使用：返回所有注入提示词内容（按顺序、已 trim）
List<String> getDsInjectPromptsContents() {
  final out = <String>[];
  for (final p in readDsInjectPrompts()) {
    final c = p.content.trim();
    if (c.isNotEmpty) out.add(c);
  }
  return out;
}

List<String> readDsActiveInjectPromptIds() {
  final file = File(dsActiveInjectPromptsFile);
  if (!file.existsSync()) return <String>[];
  try {
    final decoded = jsonDecode(file.readAsStringSync());
    if (decoded is! List) return <String>[];
    return decoded
        .whereType<String>()
        .map((id) => id.trim())
        .where((id) => id.isNotEmpty)
        .toSet()
        .toList();
  } catch (e) {
    logp('❌ 读取外部注入状态失败: $e');
    return <String>[];
  }
}

bool saveDsActiveInjectPromptIds(List<String> ids) {
  try {
    ensureDir(dsDevToolsDir);
    final validIds = readDsInjectPrompts().map((p) => p.id).toSet();
    final uniqueIds = ids
        .map((id) => id.trim())
        .where((id) => validIds.contains(id))
        .toSet()
        .toList();
    File(dsActiveInjectPromptsFile)
        .writeAsStringSync(jsonEncode(uniqueIds), flush: true);
    return true;
  } catch (e) {
    logp('❌ 保存外部注入状态失败: $e');
    return false;
  }
}

// ------------------------------------------------------------
// 文件读写
// ------------------------------------------------------------
List<File> _promptFiles() {
  final dir = Directory(dsInjectPromptsDir);
  if (!dir.existsSync()) return <File>[];
  final out = <File>[];
  for (final e in dir.listSync(followLinks: false)) {
    if (e is! File) continue;
    final name = e.uri.pathSegments.isEmpty ? '' : e.uri.pathSegments.last;
    if (name.isEmpty || name.startsWith('.')) continue;
    if (!RegExp(r'\.(md|txt)$', caseSensitive: false).hasMatch(name)) continue;
    out.add(e);
  }
  return out;
}

String _promptFileName(String id) {
  var safe = id.trim().replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
  if (safe.isEmpty) safe = 'prompt_${DateTime.now().microsecondsSinceEpoch}';
  return '$safe.md';
}

String _promptPath(DsInjectPrompt p) {
  if (p.file.isNotEmpty) return p.file;
  return '$dsInjectPromptsDir/${_promptFileName(p.id)}';
}

String _serializePrompt(DsInjectPrompt p) {
  final title = p.title.replaceAll(RegExp(r'[\r\n]+'), ' ').trim();
  final createdAt = p.createdAt.isEmpty ? rfc3339(DateTime.now()) : p.createdAt;
  return '---\n'
      'id: ${p.id}\n'
      'title: $title\n'
      'createdAt: $createdAt\n'
      '---\n'
      '${p.content}\n';
}

DsInjectPrompt? _parsePromptFile(File f) {
  String raw;
  try {
    raw = f.readAsStringSync();
  } catch (_) {
    return null;
  }
  if (raw.startsWith('\uFEFF')) raw = raw.substring(1);
  raw = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  final name = f.uri.pathSegments.isEmpty ? '' : f.uri.pathSegments.last;
  final stem =
      name.replaceFirst(RegExp(r'\.(md|txt)$', caseSensitive: false), '');
  var id = stem;
  var title = stem;
  var createdAt = '';
  try {
    createdAt = rfc3339(f.lastModifiedSync());
  } catch (_) {}
  var body = raw;

  final lines = raw.split('\n');
  var close = -1;
  if (lines.isNotEmpty && lines.first.trim() == '---') {
    for (var i = 1; i < lines.length; i++) {
      if (lines[i].trim() == '---') {
        close = i;
        break;
      }
    }
  }
  if (close > 0) {
    for (var i = 1; i < close; i++) {
      final line = lines[i];
      final idx = line.indexOf(':');
      if (idx <= 0) continue;
      final key = line.substring(0, idx).trim().toLowerCase();
      final value = line.substring(idx + 1).trim();
      if (value.isEmpty) continue;
      if (key == 'id') id = value;
      if (key == 'title') title = value;
      if (key == 'createdat') createdAt = value;
    }
    body = lines.sublist(close + 1).join('\n');
  } else if (lines.isNotEmpty && lines.first.startsWith('# ')) {
    title = lines.first.substring(2).trim();
    body = lines.sublist(1).join('\n');
  }
  if (body.startsWith('\n')) body = body.substring(1);
  body = body.replaceFirst(RegExp(r'\n+$'), '');
  if (id.trim().isEmpty) id = stem;
  if (title.trim().isEmpty) title = stem.isEmpty ? '未命名' : stem;
  return DsInjectPrompt(
    id: id.trim(),
    title: title.trim(),
    content: body,
    createdAt: createdAt,
    file: f.path,
  );
}

List<DsInjectPrompt> _readLegacyPrompts(File f) {
  String data;
  try {
    data = f.readAsStringSync();
  } catch (_) {
    return <DsInjectPrompt>[];
  }
  final list = <DsInjectPrompt>[];
  for (var line in data.split('\n')) {
    line = line.trim();
    if (line.isEmpty) continue;
    final parts = line.split('|');
    if (parts.length < 4) continue;
    list.add(DsInjectPrompt(
      id: parts[0],
      title: unescDs(parts[1]),
      content: unescDs(parts[2]),
      createdAt: parts[3],
    ));
  }
  return list;
}

// ------------------------------------------------------------
// HTTP
// ------------------------------------------------------------
Future<void> handleDsDevToolsPrompts(HttpRequest req) async {
  final res = req.response;
  switch (req.method) {
    case 'GET':
      final list = readDsInjectPrompts();
      await jsonResponse(res, 200, {
        'prompts': list.map((p) => p.toJson()).toList(),
        'count': list.length,
      });
      return;

    case 'POST':
      Map<String, dynamic> body;
      try {
        body = await readJsonBody(req);
      } catch (_) {
        await errJson(res, 400, '无效的请求体');
        return;
      }
      var id = mStr(body, 'id');
      final title = trimOr(mStr(body, 'title'), '未命名');
      final content = mStr(body, 'content').trim();
      if (content.isEmpty) {
        await errJson(res, 400, '提示词内容为必填项');
        return;
      }
      final list = readDsInjectPrompts();
      if (id.isNotEmpty) {
        var found = false;
        for (final p in list) {
          if (p.id == id) {
            p.title = title;
            p.content = content;
            found = true;
            break;
          }
        }
        if (!found) {
          await errJson(res, 404, '提示词不存在');
          return;
        }
      } else {
        id = 'dsp_${fmtStamp14(DateTime.now())}_${randomHex(6)}';
        list.add(DsInjectPrompt(
          id: id,
          title: title,
          content: content,
          createdAt: rfc3339(DateTime.now()),
        ));
      }
      if (!saveDsInjectPrompts(list)) {
        await errJson(res, 500, '保存失败');
        return;
      }
      await jsonResponse(res, 200, {
        'success': true,
        'id': id,
        'prompts': list.map((p) => p.toJson()).toList(),
      });
      return;

    case 'DELETE':
      if (req.uri.queryParameters['all'] == 'true') {
        final old = readDsInjectPrompts();
        if (!saveDsInjectPrompts(<DsInjectPrompt>[], prune: true)) {
          await errJson(res, 500, '清空失败');
          return;
        }
        for (final p in old) {
          // save([]) 已按“清空”删除所有提示词文件；这里只兜底外部文件。
          deleteDsInjectPromptFile(p);
        }
        await jsonResponse(res, 200, {'success': true});
        return;
      }
      final id = qp(req, 'id');
      if (id.isEmpty) {
        await errJson(res, 400, '缺少 id');
        return;
      }
      final list = readDsInjectPrompts();
      final removed = list.where((p) => p.id == id).toList();
      final keep = list.where((p) => p.id != id).toList();
      if (!saveDsInjectPrompts(keep)) {
        await errJson(res, 500, '删除失败');
        return;
      }
      for (final p in removed) {
        deleteDsInjectPromptFile(p);
      }
      await jsonResponse(res, 200, {'success': true});
      return;

    default:
      await errJson(res, 405, 'Method not allowed');
  }
}

Future<void> handleDsDevToolsActivePrompts(HttpRequest req) async {
  final res = req.response;
  switch (req.method) {
    case 'GET':
      final file = File(dsActiveInjectPromptsFile);
      await jsonResponse(res, 200, {
        'ids': readDsActiveInjectPromptIds(),
        'initialized': file.existsSync(),
      });
      return;

    case 'POST':
      Map<String, dynamic> body;
      try {
        body = await readJsonBody(req);
      } catch (_) {
        await errJson(res, 400, '无效的请求体');
        return;
      }
      final rawIds = body['ids'];
      if (rawIds is! List || rawIds.any((id) => id is! String)) {
        await errJson(res, 400, '提示词 ID 列表无效');
        return;
      }
      final ids = rawIds.cast<String>();
      if (!saveDsActiveInjectPromptIds(ids)) {
        await errJson(res, 500, '注入状态保存失败');
        return;
      }
      await jsonResponse(res, 200, {
        'success': true,
        'ids': readDsActiveInjectPromptIds(),
      });
      return;

    default:
      await errJson(res, 405, 'Method not allowed');
  }
}

Future<void> handleDsDevToolsBatchDelete(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await errJson(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await errJson(res, 400, '无效的请求体');
    return;
  }
  final ids = asList(body['ids']).map((e) => '$e').toSet();
  if (ids.isEmpty) {
    await errJson(res, 400, '缺少 ids');
    return;
  }
  final list = readDsInjectPrompts();
  final keep = <DsInjectPrompt>[];
  final removed = <DsInjectPrompt>[];
  for (final p in list) {
    if (ids.contains(p.id)) {
      removed.add(p);
      continue;
    }
    keep.add(p);
  }
  if (!saveDsInjectPrompts(keep)) {
    await errJson(res, 500, '删除失败');
    return;
  }
  for (final p in removed) {
    deleteDsInjectPromptFile(p);
  }
  await jsonResponse(res, 200, {'success': true, 'deleted': removed.length});
}
