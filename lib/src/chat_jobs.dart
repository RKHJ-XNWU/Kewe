// ============================================================
// chat_jobs.dart —— 会话级后台生成任务（与 HTTP 连接解耦）
//
// 【为什么需要这个文件】
//   旧实现把「一次生成」完全绑在前端那条 SSE 连接上：
//     · 浏览器一关，连接断掉；
//     · dart:io 的 res.flush()/res.close() 在客户端断开后「永不完成」，
//       于是 Sse 的写入队列 _tail 永久卡死；
//     · 之后每一个 await sse.send(...)（工具轮次、done …）全部挂起，
//       正在跑的生成任务被前端页面一起带走，什么也没留下。
//   用户真实语义是：关的是「前端页面」，不是「会话」，更不是「任务」。
//
// 【现在的做法】
//   · 一次生成登记成一个 ChatJob，挂在本模块的会话表里；
//   · HTTP 连接只是「订阅者」：断了只少一条连接，任务继续跑、结果照常落库；
//   · 页面重新打开时用 /api/ds-chat/job 查询进度（有没有在跑、已生成多少字、
//     正文快照），跑完后重新拉取消息即可看到完整回答；
//   · 同一会话同一维度只允许一个进行中的任务（防重复生成 / 重复落库）。
// ============================================================

import 'globals.dart';

/// 一次「会话级后台生成任务」。
class ChatJob {
  ChatJob({
    required this.id,
    required this.sessionId,
    required this.dim,
    required this.model,
  })  : startedAt = DateTime.now(),
        updatedAt = DateTime.now();

  final String id;
  final String sessionId;
  final String dim;
  final String model;

  final DateTime startedAt;
  DateTime updatedAt;

  /// running / done / error
  String status = 'running';

  /// 结束失败时的原因（status == 'error' 时有值）
  String error = '';

  final StringBuffer _content = StringBuffer();
  final StringBuffer _reasoning = StringBuffer();

  int get contentChars => _content.length;
  int get reasoningChars => _reasoning.length;

  /// 已运行秒数（给前端/日志用）
  int get elapsedSeconds => DateTime.now().difference(startedAt).inSeconds;

  /// 正文增量（与落库的 assistant 内容同源）
  void addContent(String s) {
    if (s.isEmpty) return;
    _content.write(s);
    updatedAt = DateTime.now();
  }

  /// 新一轮重新计数（多轮反思的 new_round 会把正文清零）
  void clearContent() {
    _content.clear();
    updatedAt = DateTime.now();
  }

  /// 思考链增量
  void addReasoning(String s) {
    if (s.isEmpty) return;
    _reasoning.write(s);
    updatedAt = DateTime.now();
  }

  void touch() {
    updatedAt = DateTime.now();
  }

  /// 给前端/诊断用的快照
  Map<String, dynamic> snapshot({bool full = false}) {
    final now = DateTime.now();
    return <String, dynamic>{
      'running': status == 'running',
      'id': id,
      'sessionId': sessionId,
      'dim': dim,
      'model': model,
      'status': status,
      'error': error,
      'startedAt': startedAt.toIso8601String(),
      'updatedAt': updatedAt.toIso8601String(),
      'elapsedMs': now.difference(startedAt).inMilliseconds,
      'chars': _content.length,
      'reasoningChars': _reasoning.length,
      if (full) 'content': _content.toString(),
      if (full) 'reasoning': _reasoning.toString(),
    };
  }
}

/// 会话级任务表（本 App 是单用户本地服务，进程内单例即可）。
class ChatJobs {
  ChatJobs._();

  static final Map<String, ChatJob> _byKey = <String, ChatJob>{};
  static int _seq = 0;

  /// 多久没有进度就算失联（例如进程被系统杀掉后残留的 running 记录）。
  static const Duration staleAfter = Duration(minutes: 3600);

  static String _key(String sessionId, String dim) => '$sessionId|$dim';

  /// 登记一次新的生成任务。调用方必须保证随后会 finish。
  static ChatJob begin(
      {required String sessionId,
      required String dim,
      required String model}) {
    final now = DateTime.now();
    final job = ChatJob(
      id: 'job_${now.millisecondsSinceEpoch}_${++_seq}',
      sessionId: sessionId,
      dim: dim,
      model: model,
    );
    _byKey[_key(sessionId, dim)] = job;
    _prune();
    logp('🧵 后台任务开始: session=$sessionId dim=$dim model=$model (${job.id})');
    return job;
  }

  /// 该会话该维度的最新任务（可能已经结束）。
  static ChatJob? of(String sessionId, String dim) =>
      _byKey[_key(sessionId, dim)];

  /// 仍在进行、且没有失联的任务。
  static ChatJob? activeOf(String sessionId, String dim) {
    final j = _byKey[_key(sessionId, dim)];
    if (j == null || j.status != 'running') return null;
    if (DateTime.now().difference(j.updatedAt) > staleAfter) {
      // 失联（例如生成途中进程被系统杀掉）：收尾成 error，
      // 不能让一条残留记录永久挡住这个会话的后续发送。
      finish(j, status: 'error', error: 'stale: 超过 ${staleAfter.inMinutes} 分钟无进度');
      return null;
    }
    return j;
  }

  /// 标记任务结束。已结束的不会重复改写（第一次的结论为准）。
  static void finish(ChatJob job, {String status = 'done', String error = ''}) {
    if (job.status != 'running') return;
    job.status = status;
    job.error = error;
    job.updatedAt = DateTime.now();
    logp('🧵 后台任务结束: session=${job.sessionId} dim=${job.dim} '
        'status=$status chars=${job.contentChars}'
        '${error.isEmpty ? '' : ' error=$error'}');
  }

  /// 异常兜底：把该会话仍处于 running 的任务收尾。
  static void finishActive(String sessionId, String dim,
      {String status = 'done', String error = ''}) {
    final j = _byKey[_key(sessionId, dim)];
    if (j != null) finish(j, status: status, error: error);
  }

  static void _prune() {
    if (_byKey.length <= 64) return;
    final now = DateTime.now();
    _byKey.removeWhere((_, j) =>
        j.status != 'running' &&
        now.difference(j.updatedAt) > const Duration(minutes: 7200));
  }
}
