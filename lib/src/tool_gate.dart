// ============================================================
// tool_gate.dart —— 工具模式统一闸门（单一可信来源）+ 显式授权通道
//
// 【为什么需要这个文件】
//   修复的严重 Bug：工具模式（Tool Mode）关闭后，豆包仍然能调用工具。
//   旧实现里存在多处「自动打开」通道，绕过了用户的开关语义：
//     1) 前端 deepseek-chat.js 发送体：
//          enableTools: state.enableTools || window.__dscDeviceIntent(content)
//     2) 后端 chat_send.dart：
//          if (!useTools && dsIsDeviceIntent(content)) useTools = true;
//   只要消息里出现「打开应用 / 点击 / 截图 / adb」等词，开关关着也照跑，
//   用户看到的却是「工具模式已关闭」——这是状态与执行层脱节的典型表现。
//
// 【本文件的做法】
//   · 把「当前会话的工具模式」收敛到服务端唯一位置（_modeBySession）；
//     前端传的 enableTools / toolModeUI 只是「同步输入」，不是执行的充分条件。
//   · 【本次加固】引入「请求租约」（request scope）：
//     只有处在一个正在处理的聊天请求生命周期内，工具才可能被放行。
//     请求结束、或租约过期后，任何残留的绑定会话都不再具备执行资格。
//     这堵死了「上一个请求未解绑 → 后续任意调用沿用旧 ON 状态」的泄漏路径。
//   · 每次真正执行工具前，都必须调用 [DsToolGate.check]；
//     未通过就直接返回拒绝文本，绝不进入工具实现，绝不产生副作用。
//   · 用户显式点击按钮（墨迹天气 / 头条图文）触发的插件调用，
//     走联网内容插件（web_search），不属于 function calling，
//     因此必须先把工具模式置为 OFF，再只开该信源。
//   · 工具执行是「两层校验」（dsSafeExecTool → executeDsTool）。
//     两层属于同一次调用，内层必须走 [DsToolGate.checkInner]，
//     否则一次性授权会被外层消费掉、内层再判一次就变成「拒绝」。
// ============================================================

import 'globals.dart';

/// 一次性授权：谁、允许什么、什么时候过期、还能用几次。
class DsToolGrant {
  final String sessionId;

  /// 白名单：只允许这些工具名/插件名。禁止 '*' 通配。
  final Set<String> allow;

  /// 授权来源（moji / toutiao / 其它显式按钮 id），仅用于日志与自检
  final String kind;

  final DateTime expireAt;

  /// 剩余可用次数：用户点一次按钮，只够触发一次插件调用
  int remainingUses;

  DsToolGrant({
    required this.sessionId,
    required this.allow,
    required this.kind,
    required this.expireAt,
    required this.remainingUses,
  });

  bool get alive => remainingUses > 0 && DateTime.now().isBefore(expireAt);

  @override
  String toString() =>
      'DsToolGrant(kind=$kind, allow=${allow.join(",")}, '
      'uses=$remainingUses, expire=${expireAt.toIso8601String()})';
}

/// 工具执行闸门。全进程单例（本 App 是单用户本地服务，无需多租户隔离）。
class DsToolGate {
  DsToolGate._();

  /// 会话 → 工具模式开关。这是执行的唯一可信来源。
  static final Map<String, bool> _modeBySession = <String, bool>{};

  /// 一次性显式授权（按钮触发）
  static final List<DsToolGrant> _grants = <DsToolGrant>[];

  /// 当前正在处理工具调用的会话（由 chat_send 在执行前绑定）
  static String _boundSession = '';

  /// 被拦截次数与最近一次拦截记录（供自检与告警日志使用）
  static int deniedCount = 0;
  static String lastDenied = '';
  static String lastDeniedReason = '';

  /// ------------------------------------------------------------
  /// 【请求租约】工具执行只允许发生在「正在处理中的聊天请求」里。
  ///
  /// 这是一个非常重要的 fail-closed 设计：
  ///   · 请求到期 / 被显式结束后，_activeUntilMs 归零；
  ///   · 此时 check() 一律拒绝，哪怕 _boundSession 还残留着旧值；
  ///   · 默认租约 30 分钟，每次放行都会续租（长任务不会中途被掐）。
  /// ------------------------------------------------------------
  static int _activeUntilMs = 0;
  static String _activeSession = '';
  static bool _activeToolsOn = false;
  static bool _activeSearchOn = false;
  /// 本请求所属维度（db / ds / st）。web_search 据此选择豆包搜索或 DeepSeek。
  static String _activeDim = '';

  /// 本轮用户消息附带的图片文件 id（按请求作用域绑定）。
  ///
  /// 模型（尤其是纯文本通道）拿不到图片字节，不可能把 base64 填回工具参数；
  /// 所以 web_search(search_type=visual) 在没收到 image_url / image_base64 时，
  /// 直接从「本轮上传的图片」取原图 —— 与聊天自动图搜图同一条数据源。
  static List<String> _activeImageFileIds = const <String>[];
  static int _activeSeq = 0;
  static const int _defaultLeaseMs = 30 * 24 * 60 * 60 * 1000;
  /// web_search 受「联网搜索」开关约束；fetch 属于工具模式自带抓取能力，
  /// 只要工具模式开启即可调用（豆包模式同样复用 DeepSeek 官方 fetch）。
  static const Set<String> _searchTools = <String>{'web_search'};

  /// ------------------------------------------------------------
  /// 【知识类工具 · 始终可用】不受工具模式开关约束。
  ///
  /// 语义依据：工具模式开关的本意是「是否允许模型操作设备」，
  /// 而不是「是否允许模型读取账号自己的数据」。知识检索是账号数据的
  /// 基本读取权，误用代价只是多读一段文本，不产生不可逆副作用。
  ///
  /// 放行位置极重要：必须放在 [hasActiveRequest] 之后、[modeOf] 判定之前。
  ///   · 放在 hasActiveRequest 之前 = 允许在「没有正在处理的请求」时读库，
  ///     等于给了一条脱离对话上下文的读库通道，是隐私边界的破口。
  ///   · 放在 modeOf 之后 = 开关关闭时依旧被拒，解耦等于没做。
  ///
  /// 写入类（save / delete）同样放行，但**不豁免用户确认**：
  /// knowledge_delete 必须 confirm=true 才执行，校验留在 executeDsTool 里，
  /// 本次改造一行都不改，开关状态永远不能替代用户当轮确认。
  static const Set<String> knowledgeReadTools = <String>{
    'knowledge_status',
    'knowledge_search',
    'knowledge_read',
  };

  static const Set<String> knowledgeWriteTools = <String>{
    'knowledge_save',
    'knowledge_delete',
  };

  static final Set<String> knowledgeTools = <String>{
    ...knowledgeReadTools,
    ...knowledgeWriteTools,
  };

  /// 是否为知识类工具（纯数据读写，不操作设备）。
  static bool isKnowledgeTool(String name) => knowledgeTools.contains(name);

  /// 是否为知识写入类工具（放行但必须用户确认）。
  static bool isKnowledgeWrite(String name) => knowledgeWriteTools.contains(name);

  /// 启动一个请求租约。返回序号，可用于 [endRequest] 精确结束。
  static int beginRequest(String sessionId, bool toolsOn,
      {int ttlMs = _defaultLeaseMs,
      bool searchOn = false,
      String dim = '',
      List<String> imageFileIds = const <String>[]}) {
    _activeSeq++;
    _activeSession = sessionId;
    _activeToolsOn = toolsOn;
    _activeSearchOn = searchOn;
    _activeDim = dim.trim().toLowerCase();
    _activeImageFileIds = List<String>.from(
        imageFileIds.where((e) => e.trim().isNotEmpty));
    _activeUntilMs = DateTime.now().millisecondsSinceEpoch + ttlMs;
    logp('🔓 [TOOL-GATE] 请求开始: session=$sessionId '
        'tools=${toolsOn ? "ON" : "OFF"} search=${searchOn ? "ON" : "OFF"} '
        'dim=${_activeDim.isEmpty ? "?" : _activeDim} lease=${ttlMs}ms');
    return _activeSeq;
  }

  /// 结束请求租约。传入序号时只有「当前请求」才能结束，避免并发互相踩踏。
  static void endRequest([int? seq]) {
    if (seq != null && seq != _activeSeq) return;
    if (_activeUntilMs == 0) return;
    _activeUntilMs = 0;
    _activeSession = '';
    _activeToolsOn = false;
    _activeSearchOn = false;
    _activeDim = '';
    _activeImageFileIds = const <String>[];
    logp('🔒 [TOOL-GATE] 请求结束（此后工具执行一律拒绝）');
  }

  /// 本请求是否允许联网搜索工具。
  /// 与工具模式分开授权：即使工具模式开着，没开搜索按钮 / 智能判定不需要，
  /// web_search 也必须在执行层被拒绝，杜绝无脑乱搜与额度浪费。
  /// fetch 不在此列：它是工具模式下的显式抓取能力，开启工具模式即可使用。
  static bool get searchAllowed => hasActiveRequest && _activeSearchOn;

  /// 当前请求维度（db / ds / st）。空串表示未知。
  static String get activeDim => hasActiveRequest ? _activeDim : '';

  /// 本轮请求附带的图片文件 id（无活动请求时恒为空）。
  static List<String> get activeImageFileIds =>
      hasActiveRequest ? _activeImageFileIds : const <String>[];

  /// 续租：长时间工具调用期间保持租约有效。
  static void touchRequest() {
    if (_activeUntilMs > 0) {
      _activeUntilMs = DateTime.now().millisecondsSinceEpoch + _defaultLeaseMs;
    }
  }

  /// 是否存在有效的请求租约。
  static bool get hasActiveRequest =>
      _activeUntilMs > 0 &&
      DateTime.now().millisecondsSinceEpoch < _activeUntilMs;

  /// 当前请求是否声明了工具模式（仅用于自检/日志，放行仍以 modeOf 为准）。
  static bool get activeToolsOn => hasActiveRequest && _activeToolsOn;

  /// 【重复消费防护】外层刚放行过的一次调用签名（会话|工具名）。
  static String _lastPassSig = '';
  static int _lastPassAtMs = 0;
  static const int _reentryWindowMs = 5000;

  /// 【入口一】同步模式：每个聊天请求进来时调用一次。
  /// 服务端以这里为准，前端只能通过这个入口改变它。
  static void syncMode(String sessionId, bool enabled) {
    if (sessionId.isEmpty) return;
    final old = _modeBySession[sessionId];
    _modeBySession[sessionId] = enabled;
    if (old != enabled) {
      logp('🔐 [TOOL-GATE] 会话 $sessionId 的工具模式: '
          '${old == null ? "(未设置)" : (old ? "ON" : "OFF")} → ${enabled ? "ON" : "OFF"}');
    }
  }

  /// 读取某会话的工具模式（未记录即视为关闭：默认拒绝，最安全）
  static bool modeOf(String sessionId) => _modeBySession[sessionId] == true;

  /// 【入口二】执行前绑定当前会话，工具执行结束后解绑。
  static void bind(String sessionId) {
    _boundSession = sessionId;
  }

  static void unbind() {
    _boundSession = '';
  }

  static String get boundSession => _boundSession;

  /// 【入口三】签发一次性授权（用户显式点击按钮时）。
  static String issueGrant({
    required String sessionId,
    required String kind,
    required List<String> allow,
    int ttlMs = 120000,
    int uses = 1,
  }) {
    final set = allow
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty && e != '*')
        .toSet();
    if (sessionId.isEmpty || set.isEmpty) return '';
    final token = 'g_${DateTime.now().microsecondsSinceEpoch}_${set.length}';
    _grants.add(DsToolGrant(
      sessionId: sessionId,
      allow: set,
      kind: kind,
      expireAt: DateTime.now().add(Duration(milliseconds: ttlMs)),
      remainingUses: uses,
    ));
    logp('🎫 [TOOL-GATE] 发放显式授权: kind=$kind allow=${set.join(",")} '
        'uses=$uses token=$token');
    _sweep();
    return token;
  }

  static void _sweep() {
    _grants.removeWhere((g) => !g.alive);
  }

  /// 记录「这一次调用已经被放行」，供内层 [checkInner] 复用。
  static void _markPass(String sid, String toolName) {
    _lastPassSig = '$sid|$toolName';
    _lastPassAtMs = DateTime.now().millisecondsSinceEpoch;
    touchRequest();
  }

  static bool _deny(String tool, String sid, String reason) {
    deniedCount++;
    lastDenied = DateTime.now().toIso8601String();
    lastDeniedReason = reason;
    logp('⛔ [TOOL-GATE] 拒绝工具执行: tool=$tool '
        'session=${sid.isEmpty ? "(未绑定)" : sid} reason=$reason');
    return false;
  }

  /// 【核心】执行前校验 + 消费一次性授权。
  ///
  /// 返回 true 才允许真正执行工具。任何异常一律拒绝（fail-closed）。
  static bool check(String toolName, {String? sessionId}) {
    try {
      _sweep();

      // ★ 第一道：必须存在有效的请求租约。
      //   没有正在处理的聊天请求 = 没有用户授权上下文 = 一律拒绝。
      if (!hasActiveRequest) {
        return _deny(toolName, sessionId ?? _boundSession, 'no-active-request');
      }

      final sid = (sessionId ?? '').isNotEmpty
          ? sessionId!
          : (_activeSession.isNotEmpty ? _activeSession : _boundSession);

      // ★ 知识类工具：只读账号自己的数据，不操作设备，始终放行。
      //   位置刻意夹在「请求租约校验」之后、「工具模式判定」之前：
      //   有请求上下文才允许读库（隐私边界），但开关关闭不再阻挡。
      if (knowledgeTools.contains(toolName)) {
        _markPass(sid, toolName);
        logp('📚 [TOOL-GATE] 知识类工具放行（不受工具模式约束）: '
            '$toolName${knowledgeWriteTools.contains(toolName) ? " [写入类·仍需用户确认]" : ""}');
        return true;
      }

      // ★ web_search 独立授权：没有「本次请求允许联网」的租约标记就拒绝，
      //   哪怕工具模式开着；避免模型绕过搜索按钮消耗搜索额度。
      //   fetch 属于工具模式自带抓取能力，不要求搜索按钮开启。
      if (_searchTools.contains(toolName) && !_activeSearchOn) {
        return _deny(toolName, sid, 'search-not-requested');
      }

      // 通道一：正常工具模式（服务端权威状态）
      if (sid.isNotEmpty && modeOf(sid)) {
        _markPass(sid, toolName);
        return true;
      }

      // 通道二：用户显式按钮触发的一次性授权（白名单 + 一次性）
      for (final g in _grants) {
        if (g.sessionId != sid) continue;
        if (!g.allow.contains(toolName)) continue;
        if (!g.alive) continue;
        g.remainingUses -= 1;
        _markPass(sid, toolName);
        logp('✅ [TOOL-GATE] 凭显式授权允许执行: $toolName（kind=${g.kind}）');
        return true;
      }

      // 其余一律拒绝
      return _deny(toolName, sid,
          modeOf(sid) ? 'no-grant' : 'tool-mode-off');
    } catch (e) {
      deniedCount++;
      lastDeniedReason = 'exception';
      logp('⛔ [TOOL-GATE] 判定时异常 → 拒绝（fail-closed）: $e');
      return false;
    }
  }

  /// 【内层校验】工具执行器的第二次校验。
  static bool checkInner(String toolName, {String? sessionId}) {
    try {
      final sid = (sessionId ?? '').isNotEmpty
          ? sessionId!
          : (_activeSession.isNotEmpty ? _activeSession : _boundSession);
      final sig = '$sid|$toolName';
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (_lastPassSig == sig && (nowMs - _lastPassAtMs) <= _reentryWindowMs) {
        return true;
      }
      return check(toolName, sessionId: sessionId);
    } catch (e) {
      deniedCount++;
      lastDeniedReason = 'exception-inner';
      logp('⛔ [TOOL-GATE] 内层判定时异常 → 拒绝（fail-closed）: $e');
      return false;
    }
  }

  /// 拒绝时返回给模型的文本：说明语义，并提示用户如何重新开启。
  static String denyText(String toolName) {
    if (_searchTools.contains(toolName) &&
        lastDeniedReason == 'search-not-requested') {
      return '🚫 本次请求未开启联网搜索，或智能搜索判定不需要联网，'
          '工具「$toolName」未被执行（不会消耗搜索额度）。';
    }
    return '🚫 工具模式已关闭，工具「$toolName」未被执行。'
        '（执行层已拦截 · 无任何副作用。只有用户开启工具模式后才会执行）';
  }

  /// 自检：前端 / 运维可通过该结构确认闸门状态
  static Map<String, dynamic> diag() => <String, dynamic>{
        'boundSession': _boundSession,
        'mode': _boundSession.isEmpty ? null : modeOf(_boundSession),
        'activeRequest': hasActiveRequest,
        'activeSession': _activeSession,
        'activeToolsOn': _activeToolsOn,
        'sessions': _modeBySession.length,
        'grants': _grants
            .where((g) => g.alive)
            .map((g) => {
                  'kind': g.kind,
                  'session': g.sessionId,
                  'allow': g.allow.toList(),
                  'uses': g.remainingUses,
                  'expireAt': g.expireAt.toIso8601String(),
                })
            .toList(),
        'totalTools': knowledgeTools.length,
        'knowledgeTools': knowledgeTools.toList(),
        'knowledgeWriteTools': knowledgeWriteTools.toList(),
        'deniedCount': deniedCount,
        'lastDenied': lastDenied,
        'lastDeniedReason': lastDeniedReason,
        'lastPassSig': _lastPassSig,
        'lastPassAtMs': _lastPassAtMs,
      };
}
