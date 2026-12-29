// ============================================================
// chat_send.dart —— /api/ds-chat/send（发送）、SSE 流式、小说模式
// 100% 对齐 Go 版 handleDsChatSend / handleDsChatSendStream /
//        handleDsNovelGeneration(Stream)
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'chat_jobs.dart';
import 'cosplay.dart';
import 'db_limits.dart';
import 'deepseek_api.dart';
import 'doubao.dart';
import 'doubao_search.dart';
import 'doubao_video_ark.dart';
import 'doubao_wiki.dart';
import 'doubao_intent.dart';
import 'doubao_thinking.dart';
import 'doubao_tools.dart';
import 'ds_crypto.dart';
import 'ds_usage.dart';
import 'files.dart';
import 'globals.dart';
import 'knowledge.dart';
import 'httpsrv.dart';
import 'model_router.dart';
import 'net.dart';
import 'relay.dart';
import 'search_intent.dart';
import 'sessions.dart';
import 'session_ref.dart';
import 'tool_gate.dart';

// ------------------------------------------------------------
// 工具模式系统提示 / 轮次上限：按通道分流
//   · 豆包通道 → doubao_tools.dart 的专属提示词与档位轮次
//   · DeepSeek 通道 → 原有全量提示词与 DS_TOOL_MAX_ITERATIONS
//   专项适配的好处：lite 档不会被灌进 85 条工具约定的长提示，
//   首包更快；pro/evolving 档则拿到「可长程编排」的更强约束。
// ------------------------------------------------------------
/// 本次请求真正生效的插件信源。
///
/// 【为什么还要在这里合并】
///   doubao_intent.dart 只负责识别「抖音百科：」等显式前缀并给出 forcedSources；
///   插件总开关与单信源配置仍由 dbWikiEffectiveSources() 管理。
///   这里把「前缀强制源」放最前，再与配置源去重合并，任何一方启用都不会丢。
List<String> dbEffectiveSources(List<String> forcedSources) {
  final cfg = dbWikiEffectiveSources();
  if (forcedSources.isEmpty) return cfg;
  final forced = dbWikiNormalizeSources(forcedSources);
  if (forced.isEmpty) return cfg;
  final out = <String>[...forced];
  for (final s in cfg) {
    if (!out.contains(s)) out.add(s);
  }
  return out;
}

/// 从本轮有效信源推断插件类型，供前端渲染专用交互卡片。
String dbSourcePluginOf(List<String> sources) {
  for (final k in const <String>['moji', 'toutiao', 'douyin']) {
    if (sources.contains(k)) return k;
  }
  // ★ 修复「引用卡片永远不出现」：旧实现只认上面三个 key，而默认的全网检索
  //   是 'search_engine'、其它百科/官网信源也都不是这三个 → 返回空串 →
  //   前端 t.srcPlugin 为空 → dscEnsurePluginCard 首行直接 return，
  //   于是「插件必须配图/必须出卡」整条链路彻底失效。
  if (sources.contains('search_engine')) return 'search_engine';
  return sources.isEmpty ? '' : 'wiki';
}

String dbToolSystemPromptFor(String model, String apiUrl, String lang,
    {String intentRule = ''}) {
  final String base;
  if (apiUrl != DS_API_URL) {
    final p = dbToolAgentPrompt(model, lang);
    base = p.trim().isNotEmpty
        ? p
        : dsToolAgentPrompt(lang, DS_TOOL_AGENT_SYSTEM_PROMPT);
  } else {
    base = dsToolAgentPrompt(lang, DS_TOOL_AGENT_SYSTEM_PROMPT);
  }
  final rule = intentRule.trim();
  return rule.isEmpty ? base : '$base\n\n$rule';
}

/// ★ 维度解析：优先用显式的 dim。没有则按模型归属判定。
///   豆包模型 → db ／ 其他（DeepSeek / ST）→ ds。
///   ST 维度无法通过模型名区分，必须由调用方传入 dim='st'。
String dsDimOf(String model, [String dim = '']) {
  final d = dim.trim();
  if (d == DS_DIM_ST || d == DS_DIM_DB || d == DS_DIM_DS) return d;
  // ★ 中转站模型 → 独立 ST 维度（与 DeepSeek ds / 豆包 db 完全隔离）
  if (isRelayModel(model)) return DS_DIM_ST;
  return dbIsChatModel(model) ? DS_DIM_DB : DS_DIM_DS;
}

int dbToolMaxIterFor(String model, String apiUrl, int rounds) {
  var maxIter =
      apiUrl != DS_API_URL ? dbToolMaxRounds(model) : DS_TOOL_MAX_ITERATIONS;
  if (maxIter <= 0) maxIter = DS_TOOL_MAX_ITERATIONS;
  if (rounds > maxIter) maxIter = rounds;
  return maxIter;
}

// ------------------------------------------------------------
// SSE：流式发送
// ------------------------------------------------------------
Future<void> handleDsChatSendStream(
  HttpRequest req,
  String apiKey,
  String model,
  List<Map<String, dynamic>> apiMessages,
  int maxTokens,
  double temperature,
  int rounds,
  String sessionID,
  String content,
  List<String> fileIDs,
  bool enableTools, {
  /// ★ 维度（'ds' / 'db' / 'st'）。空串 → 照旧从模型判定。
  String dim = '',

  /// 用户是否在 UI 上开启了「联网搜索」。
  /// 抖音百科（方舟联网内容插件）只在确实要联网时才启用：
  /// 否则每一句普通聊天都会先跑一轮检索，首包被拖到数秒之后，
  /// 表现就是「豆包模式不是流式、非常慢」。
  bool webSearch = false,

  /// 主流程已按维度执行过超级智能搜索，禁止在工具流中再次预检索。
  bool searchPrehandled = false,
  ModelRouteDecision? route,
  String apiUrl = DS_API_URL,

  /// UI 语言（用于选择拒绝禁令）
  String lang = '',

  /// 方舟专用附加字段（如 thinking）。DeepSeek 通道保持为 null。
  Map<String, dynamic>? extraBody,

  /// 待与媒体片段一起提交的 user 文本（含视频时才使用）
  String userPrompt = '',

  /// 已就绪的媒体片段（图片 / 音频）
  List<Map<String, dynamic>> mediaParts = const <Map<String, dynamic>>[],

  /// 尚未准备的大视频 id（在 SSE 建连后走 Files API 上传）
  List<String> pendingVideoIds = const <String>[],

  /// 前缀强制信源（doubao_intent.dart）。
  /// 非空时无视「抖音百科总闸」与「信源开关」的当前状态：
  /// 用户在有消息里写了「抖音百科：/百科：/墨迹天气：/天气：」，
  /// 就必须真的去检索，不允许因为开关关着而静默跳过。
  List<String> forcedSources = const <String>[],

  /// 原始用户输入（保留「抖音百科：」等前缀）。仅用于气泡/标题/落库，
  /// 不参与 apiMessages；为空时回退到 [content]。
  String displayContent = '',

  /// 前缀强制的系统规则。工具模式有自己的系统提示词，必须把这条规则并进去，
  /// 否则前缀被剥离后模型只看到正文，会误判「没有前缀、不需要检索」。
  String intentRule = '',

  /// ★ 深度思考开关。插件与工具混用通道不能只靠 Chat API 的 extraBody；
  ///   Responses API 需要单独下发 thinking + reasoning。
  bool deepThink = false,

  /// ★ 推理等级（1–999）。深度思考开启时映射为 reasoning.effort。
  int reasoningLevel = 30,

  /// ★ 后端已经取回的插件/搜索卡片（非豆包通道的前缀强制检索）。
  ///   建连后立即以 sources 事件下发，保证「前缀必触发」在 UI 上可见。
  List<Map<String, dynamic>> preSources = const <Map<String, dynamic>>[],
}) async {
  final sse = Sse(req.response);
  // ★ 会话级后台任务：与这条 HTTP 连接解耦。
  //   用户关掉浏览器 / 浏览器被清后台，只会断开这条 SSE 订阅；
  //   生成继续跑完、照常落库，页面回来时用 /api/ds-chat/job 能看到进度与结果。
  //   dim 口径与落库一致（aiMsg.dim = dsDimOf(model, dim)）。
  final job =
      ChatJobs.begin(sessionId: sessionID, dim: dsDimOf(model, dim), model: model);
  // 气泡/标题/落库使用原始输入；插件与模型仍使用剥掉前缀的 content。
  final savedUserText = displayContent.isNotEmpty ? displayContent : content;

  // ★ 引用卡片收集器：本轮所有 sources（建连即发的前缀结果 + 首帧）
  //   都要随消息落库。卡片本身不自动配图，也不再等待补图任务。
  final srcAcc = <String, Map<String, dynamic>>{};
  void mergeSources(Object? rawList) {
    if (rawList is! List) return;
    for (final it in rawList) {
      if (it is! Map) continue;
      final url = '${it['url'] ?? ''}'.trim();
      final title = '${it['title'] ?? ''}'.trim();
      final key = url.isNotEmpty ? url : 't:$title';
      if (key == 't:') continue;
      final cur = srcAcc[key];
      if (cur == null) {
        srcAcc[key] = Map<String, dynamic>.from(it);
        continue;
      }
      final img = '${it['image'] ?? ''}'.trim();
      if (img.isNotEmpty) cur['image'] = img;
      final imgs = it['images'];
      if (imgs is List && imgs.isNotEmpty) cur['images'] = imgs;
      final sn = '${it['snippet'] ?? ''}'.trim();
      if (sn.isNotEmpty) cur['snippet'] = sn;
    }
  }

  /// 收尾：把卡片快照写进消息。
  /// ★ 卡片不再自动配图（用户要求：插件卡片不配图），因此无需等待补图任务。
  Future<List<Map<String, dynamic>>> finishSources() async {
    if (srcAcc.isNotEmpty) {
      logp('🃏 引用卡片入库: ${srcAcc.length} 张');
    }
    return srcAcc.values.toList();
  }

  // ★ 前缀强制检索（非豆包通道）已由上层取回结果：建连即下发卡片，
  //   用户在首个 token 之前就能看到「已通过抖音百科检索」与配图。
  if (preSources.isNotEmpty) {
    mergeSources(preSources);
    try {
      await sse.send('sources', {
        'items': preSources,
        'channel': 'wiki',
        'plugin': 'douyin',
        'forced': true,
      });
    } catch (_) {}
  }

  // ★ 豆包思考链泵（见 doubao_thinking.dart）
  //   summary 型模型的 reasoning 是「大块突发 + 长空档」，
  //   这里在服务端就重排成一字级 micro-delta，前端每帧都有新字进来。
  //   DeepSeek 通道 isArk=false，pump 退化为直通，行为零变化。
  final reasoningPump = DbReasoningPump(
    model: model,
    isArkChannel: apiUrl != DS_API_URL,
    emit: (String d) {
      job.addReasoning(d);
      sse.send('reasoning', {'delta': d});
    },
  );

  // ---------- 大视频：SSE 已建连，后续上传期间由心跳保活 ----------
  if (pendingVideoIds.isNotEmpty) {
    try {
      await sse.send('media_progress', {
        'stage': 'begin',
        'count': pendingVideoIds.length,
      });
      final vid = await dbVideoContentForChat(
        videoFileIds: pendingVideoIds,
        model: model,
        apiKey: apiKey,
        onProgress: (info) {
          final infoErr = info['error'];
          sse.send(
              'media_progress',
              infoErr is String && infoErr.isNotEmpty
                  ? <String, dynamic>{
                      ...info,
                      'error': dbLocalizedError(infoErr, lang),
                    }
                  : info);
        },
      );
      var promptOut =
          vid.text.isEmpty ? userPrompt : '$userPrompt\n\n${vid.text}';
      // ★ 视频理解规范：用户要求「模型必须把视频细节全部说出来、发生了什么
      //   全部说清」。仅把用户原话当 prompt 时，模型只会给一段概括，
      //   于是出现「细节跟原片差很多」。这里在真正送出视频时注入穷举式
      //   输出规范（时间轴逐段、画面文字原样抄录、数字专名准确、不设上限）。
      if ((vid.parts.isNotEmpty || vid.text.isNotEmpty) &&
          dbVideoArkConfig().promptEnabled) {
        // 视频真的随请求送出 → 用「你看得到视频」的规范；
        // 只有逐段转写文本（长视频被切成多段、单请求塞不下帧）→
        // 用「原样交付这份记录」的规范，否则模型会对着转写再概括一次，
        // 细节二次丢失。
        final contract = vid.parts.isNotEmpty
            ? dbVideoUnderstandPrompt(lang)
            : dbVideoTranscriptPrompt(lang);
        promptOut = '$promptOut\n\n$contract';
        logp('🎯 已注入视频输出规范'
            '（${vid.parts.isNotEmpty ? '时间轴穷举' : '转写原样交付'}）');
      }
      apiMessages.add({
        'role': 'user',
        'content': <Map<String, dynamic>>[
          {'type': 'text', 'text': promptOut},
          ...mediaParts,
          ...vid.parts,
        ],
      });
      await sse.send('media_progress', {
        'stage': 'ready',
        'parts': vid.parts.length,
        'segments': vid.text.isEmpty ? 0 : 1,
      });
    } on DbVideoArkException catch (e) {
      logp('❌ 视频准备失败（流式）: ${e.message}');
      ChatJobs.finish(job, status: 'error', error: e.message);
      await sse.send('error', {
        'message': dbLocalizedError(e.message, lang),
      });
      await sse.done();
      return;
    } catch (e) {
      logp('❌ 视频准备失败（流式·意外）: $e');
      ChatJobs.finish(job, status: 'error', error: '$e');
      await sse.send('error', {
        'message': dbLocalizedError('视频准备失败：$e', lang),
      });
      await sse.done();
      return;
    }
  }

  final contentBuf = StringBuffer();
  final reasoningBuf = StringBuffer();
  final usageAcc = DsUsageAcc();
  final streamStart = DateTime.now();
  DateTime? firstContentAt;

  // ---------- 工具模式 ----------
  if (enableTools) {
    // 工具模式 × 联网内容插件：方舟客服确认 Responses API 的 tools
    // 数组可同时放置 web_search 与 function，由模型自动选择调用，故不再互斥。
    // 仅在豆包通道 + 已开信源 + 无音视频时混用，其余退回原有工具链。
    final toolWikiSources =
        (apiUrl != DS_API_URL && (webSearch || forcedSources.isNotEmpty))
            ? dbEffectiveSources(forcedSources)
            : const <String>[];
    final useWikiTools = toolWikiSources.isNotEmpty &&
        pendingVideoIds.isEmpty &&
        dbWikiMediaSupported(mediaParts);
    if (!useWikiTools && apiUrl != DS_API_URL && toolWikiSources.isNotEmpty) {
      logp('ℹ️ 因含音频、视频输入，工具模式下不并用联网内容插件');
      await sse.send('notice', {
        'message': dbLocalizedError(
            '当前输入含音频/视频，联网内容插件通道不支持，本次未启用百科检索', lang),
      });
    }
    await sse.send('rounds', {'total': 0});
    await sse.send('tool_mode_start', {'start': true});

    final agentMsgs = <Map<String, dynamic>>[
      {
        'role': 'system',
        'content': dbToolSystemPromptFor(
          model,
          apiUrl,
          lang,
          intentRule: intentRule,
        )
      },
      ...apiMessages,
    ];

    // ★ 非豆包通道 + 抖音百科前缀：DeepSeek 无法调用方舟联网内容插件，
    //   但绝不能把前缀吞掉只让模型凭记忆回答。这里先服务端强制检索一次，
    //   把结果作为 system 上下文交给模型；工具模式仍然保留，
    //   模型可以继续调用其他 function tools。
    // preSources 非空说明上层 handleDsChatSend 已经检索过（同一请求），
    // 这里不再重复检索：重复会双倍消耗搜索额度并拖慢首包。
    if (!searchPrehandled &&
        (webSearch || forcedSources.isNotEmpty) &&
        apiUrl == DS_API_URL &&
        preSources.isEmpty) {
      try {
        await sse.send('search_progress', {
          'stage': 'start',
          'type': 'web',
          'query': content.trim(),
        });
        final prefixCtx = await buildWebSearchContext(content);
        await sse.send('search_progress', {
          'stage': 'done',
          'type': 'web',
        });
        if (prefixCtx.trim().isNotEmpty) {
          logp('🌐 非豆包前缀：已先执行联网检索，结果注入工具模式上下文');
          agentMsgs.add({
            'role': 'system',
            'content': '【强制联网检索结果（当前通道，不是抖音百科插件）】\n'
                '$prefixCtx'
          });
        } else {
          logp('⚠️ 非豆包前缀：联网检索无结果，将要求模型如实说明');
        }
      } catch (e) {
        logp('⚠️ 非豆包前缀：预检索失败，交给工具模式继续尝试: $e');
        await sse.send('search_progress', {
          'stage': 'error',
          'type': 'web',
          'message': dbLocalizedError(dbErrText(e), lang),
        });
      }
    }
    final maxIter = dbToolMaxIterFor(model, apiUrl, rounds);
    if (apiUrl != DS_API_URL) {
      logp('🫘 豆包专用工具模式: ${dbToolProfileOf(model)} '
          '／工具 ${dbToolCountOf(model)} 个');
    }
    logp('🔧 工具模式启动: 最多 $maxIter 次迭代（已注入 Agent 系统提示词）');

    final toolReasoningBuf = StringBuffer();

    ToolStreamOutcome outcome;
    try {
      if (useWikiTools) {
        // ★ 明确告诉前端「本次确实调用了联网内容插件」。
        //   前端据此决定是否生成插件结果卡；旧实现拿「百科总开关」当依据，
        //   导致普通聊天也被塞一张「抖音百科·本次结果」假卡片。
        await sse.send('plugin_used', {
          'plugin': dbSourcePluginOf(toolWikiSources),
          'sources': toolWikiSources,
        });
        final w = await callDbWikiWithToolsStream(
          apiKey,
          model,
          agentMsgs,
          maxTokens,
          toolWikiSources,
          maxIter,
          (s) {
            firstContentAt ??= DateTime.now();
            reasoningPump.hurry();
            contentBuf.write(s);
            job.addContent(s);
            sse.send('content', {'delta': s});
          },
          (phase, name, args, result) async {
            await sse.send('tool_call', {
              'phase': phase,
              'name': name,
              'args': args,
              'result': result,
            });
          },
          (s) {
            toolReasoningBuf.write(s);
            reasoningPump.push(s);
          },
          usageAcc,
          baseUrl: dbBaseUrl(null),
          extraBody: dbResponsesThinkingBody(
            model,
            deepThink: deepThink,
            level: reasoningLevel,
          ),
          mediaParts: mediaParts,
          // 超级智能搜索：命中检索意图后，第 0 轮只给 web_search 并调用。
          forceWikiSearch: webSearch || forcedSources.isNotEmpty,
          onSources: (list) {
            mergeSources(list);
            final pg = dbSourcePluginOf(toolWikiSources);
            sse.send('sources', {
              'items': list,
              'channel': 'wiki',
              'plugin': pg,
            });
          },
        );
        outcome = ToolStreamOutcome(w.content, w.reasoning, w.toolLogs);
      } else {
        outcome = await callDsWithToolsStream(
          apiKey,
          model,
          agentMsgs,
          maxTokens,
          temperature,
          maxIter,
          (s) {
            firstContentAt ??= DateTime.now();
            reasoningPump.hurry();
            contentBuf.write(s);
            job.addContent(s);
            sse.send('content', {'delta': s});
          },
          (phase, name, args, result) async {
            await sse.send('tool_call', {
              'phase': phase,
              'name': name,
              'args': args,
              'result': result,
            });
          },
          (s) {
            toolReasoningBuf.write(s);
            reasoningPump.push(s);
          },
          usageAcc,
          apiUrl: apiUrl,
          extraBody: extraBody,
          allowSearchTools: webSearch,
        );
      }
    } catch (e) {
      ChatJobs.finish(job, status: 'error', error: dbErrText(e));
      await sse.send('error', {'message': dbLocalizedError(dbErrText(e), lang)});
      await sse.done();
      return;
    }
    final toolLogs = outcome.toolLogs;

    // content 为空时回退使用纯 reasoning（剔除工具日志）
    if (contentBuf.toString().trim().isEmpty) {
      final cleaned = StringBuffer();
      for (final line in toolReasoningBuf.toString().split('\n')) {
        final t = line.trim();
        if (t.startsWith('🔧') ||
            t.startsWith('参数:') ||
            t.startsWith('結果:') ||
            t.startsWith('✅')) {
          continue;
        }
        cleaned.write(line);
        cleaned.write('\n');
      }
      final r = cleaned.toString().trim();
      if (r.isNotEmpty) {
        logp('⚠️ 工具模式的 content 为空。回退到纯 reasoning（${runeLen(r)} 字）');
        firstContentAt ??= DateTime.now();
        contentBuf.clear();
        contentBuf.write(r);
        job.clearContent();
        job.addContent(r);
        // 分段下发：整段一次推送会让前端在 done 时直接落地，看起来就是「没流式」。
        // 片数封顶 60、总补时约 0.8 秒，长正文不额外拖慢。
        var slices = (r.length + 39) ~/ 40;
        if (slices > 60) slices = 60;
        if (slices < 1) slices = 1;
        final size = (r.length + slices - 1) ~/ slices;
        for (var i = 0; i < r.length; i += size) {
          final end = i + size < r.length ? i + size : r.length;
          await sse.send('content', {'delta': r.substring(i, end)});
          if (end < r.length) {
            await Future<void>.delayed(const Duration(milliseconds: 14));
          }
        }
      }
    }

    logp('🔧 工具模式完成: content=${runeLen(contentBuf.toString())} 字, '
        'reasoning=${runeLen(toolReasoningBuf.toString())} 字, toolLogs=${toolLogs.length} 条');

    if (toolLogs.isEmpty && contentBuf.toString().trim().isEmpty) {
      reasoningPump.push('AI 判断该问题无需调用工具，也没有返回正文。\n');
    }

    final now = DateTime.now();
    final savedContent = savedUserText.isEmpty ? '[工具模式]' : savedUserText;
    final userMsg = DsMessage(
      id: 'dsm_${fmtStamp14(now)}_${randomHex(6)}',
      sessionId: sessionID,
      role: 'user',
      content: savedContent,
      createdAt: rfc3339(now),
      attachments: fileIDs.join(','),
    );
    userMsg.dim = dsDimOf(model, dim);
    appendDsMessage(userMsg);

    final aiMsg = DsMessage(
      id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
      sessionId: sessionID,
      role: 'assistant',
      content: contentBuf.toString(),
      createdAt: rfc3339(DateTime.now()),
      reasoning: outcome.reasoning,
      // 经由豆包时不保存 usage（因为无法精确获取方舟的消耗量）
      usage: usageAcc.snapshot(),
    );
    aiMsg.dim = dsDimOf(model, dim);
    aiMsg.sources = await finishSources();
    appendDsMessage(aiMsg);

    final sess = getDsSession(sessionID);
    var title = dsDefaultSessionTitle;
    if (sess != null) {
      title = sess.title;
      if (title.isEmpty || title == dsDefaultSessionTitle) {
        final runes = savedUserText.runes.toList();
        if (runes.isEmpty) {
          title = '[工具对话]';
        } else if (runes.length > 18) {
          title = '${String.fromCharCodes(runes.sublist(0, 18))}…';
        } else {
          title = savedUserText;
        }
      }
    }
    updateDsSession(sessionID, title, rfc3339(DateTime.now()));

    var thinkingTimeMs = 0;
    if (firstContentAt != null) {
      thinkingTimeMs = firstContentAt!.difference(streamStart).inMilliseconds;
    }
    ChatJobs.finish(job);
    await sse.send('done', {
      'userMessage': userMsg.toJson(),
      'aiMessage': aiMsg.toJson(),
      'title': title,
      'charCount': runeLen(contentBuf.toString()),
      'model': model,
      'modelRoute': route?.toJson(),
      'toolMode': true,
      'thinkingTimeMs': thinkingTimeMs,
      'totalTimeMs': DateTime.now().difference(streamStart).inMilliseconds,
      'usage': aiMsg.usage?.toJson(),
    });
    await sse.done();
    return;
  }

  // ---------- 普通 / 多轮反思 ----------
  await sse.send('rounds', {'total': rounds});
  DateTime? reasoningStart;
  var reasoningTotalMs = 0;

  // ---------- 豆包联网内容插件（抖音百科等）----------
  // 方舟文档硬约束：sources=[douyin] 等属于「联网内容插件」，
  // 仅 Responses API 支持，Chat Completions 无法指定；因此这里分流。
  // 仅豆包通道 + 用户显式开启信源 + 纯文本输入时启用。
  final wikiSources = apiUrl != DS_API_URL
      ? dbEffectiveSources(forcedSources)
      : const <String>[];
  // 图片（image_url）可随 input_image 一起提交，与 web_search 并存；
  // 音频 / 视频在插件通道不保证可用，出现时回退原生多模态。
  //
  // 关键：插件“可用”不等于“每条都搜”。旧实现只要信源非空就进插件通道，
  // 用户启用百科后连“你好”都会联网。这里必须再过一次意图判定；只有
  // 手写前缀/插件按钮（forcedSources）才无条件强制。
  final wikiIntent = dbSearchModeIntent(
    content,
    forced: forcedSources.isNotEmpty,
    hasImage: false,
  );
  final canUseWiki =
      (forcedSources.isNotEmpty || (webSearch && wikiIntent.need)) &&
          wikiSources.isNotEmpty &&
          pendingVideoIds.isEmpty &&
          dbWikiMediaSupported(mediaParts);

  if (canUseWiki) {
    logp('豆包联网内容插件模式: 信源=${wikiSources.join(",")}');
    try {
      await callDbWikiResponsesStream(
        apiKey,
        model,
        apiMessages,
        maxTokens,
        wikiSources,
        (s) {
          reasoningBuf.write(s);
          reasoningStart ??= DateTime.now();
          reasoningPump.push(s);
        },
        (s) {
          if (reasoningStart != null) {
            reasoningTotalMs +=
                DateTime.now().difference(reasoningStart!).inMilliseconds;
            reasoningStart = null;
          }
          firstContentAt ??= DateTime.now();
          contentBuf.write(s);
          job.addContent(s);
          sse.send('content', {'delta': s});
        },
        usageAcc: usageAcc,
        baseUrl: dbBaseUrl(null),
        extraBody: dbResponsesThinkingBody(
          model,
          deepThink: deepThink,
          level: reasoningLevel,
        ),
        mediaParts: mediaParts,
        // 已在主流程预检索时只保留工具能力，不强制第 0 轮再搜一次。
        forceSearch:
            (webSearch || forcedSources.isNotEmpty) && !searchPrehandled,
        onSources: (list) {
          mergeSources(list);
          final pg = dbSourcePluginOf(dbEffectiveSources(forcedSources));
          sse.send('sources', {
            'items': list,
            'channel': 'wiki',
            'plugin': pg,
          });
        },
      );
    } catch (e) {
      logp('豆包联网内容插件调用失败: $e');
      ChatJobs.finish(job, status: 'error', error: dbErrText(e));
      await sse.send('error', {'message': dbLocalizedError(dbErrText(e), lang)});
      await sse.done();
      return;
    }
  } else if (dbVideoMessagesNeedResponses(model, apiMessages)) {
    logp('视频理解：DeepSeek V4 系列走 Responses API');
    try {
      await callDbVideoResponsesStream(
        apiKey,
        model,
        apiMessages,
        maxTokens,
        (s) {
          reasoningBuf.write(s);
          reasoningStart ??= DateTime.now();
          reasoningPump.push(s);
        },
        (s) {
          if (reasoningStart != null) {
            reasoningTotalMs +=
                DateTime.now().difference(reasoningStart!).inMilliseconds;
            reasoningStart = null;
          }
          firstContentAt ??= DateTime.now();
          contentBuf.write(s);
          job.addContent(s);
          sse.send('content', {'delta': s});
        },
        usageAcc,
      );
    } catch (e) {
      ChatJobs.finish(job, status: 'error', error: dbErrText(e));
      await sse.send('error', {'message': dbLocalizedError(dbErrText(e), lang)});
      await sse.done();
      return;
    }
  } else {
    try {
      await callDsMultiRoundStream(
        apiKey,
        model,
        apiMessages,
        maxTokens,
        temperature,
        rounds,
        (round, total, stage) {
          sse.send('round', {'round': round, 'total': total, 'stage': stage});
        },
        (s) {
          reasoningBuf.write(s);
          reasoningStart ??= DateTime.now();
          reasoningPump.push(s);
        },
        (s) {
          if (s == '\x00__NEW_ROUND__\x00') {
            contentBuf.clear();
            job.clearContent();
            sse.send('new_round', {'reset': true});
            return;
          }
          if (reasoningStart != null) {
            reasoningTotalMs +=
                DateTime.now().difference(reasoningStart!).inMilliseconds;
            reasoningStart = null;
          }
          firstContentAt ??= DateTime.now();
          contentBuf.write(s);
          job.addContent(s);
          sse.send('content', {'delta': s});
        },
        usageAcc,
        apiUrl: apiUrl,
        extraBody: extraBody,
        onReferences: (list) {
          // 豆包自带联网搜索的信源：仅在方舟通道出现，DeepSeek 恒为空。
          mergeSources(list);
          sse.send('sources', {
            'items': list,
            'channel': 'doubao',
            'plugin': 'doubao',
          });
        },
      );
    } catch (e) {
      ChatJobs.finish(job, status: 'error', error: dbErrText(e));
      await sse.send('error', {'message': dbLocalizedError(dbErrText(e), lang)});
      await sse.done();
      return;
    }
  }

  if (reasoningStart != null) {
    reasoningTotalMs +=
        DateTime.now().difference(reasoningStart!).inMilliseconds;
    reasoningStart = null;
  }

  final now = DateTime.now();
  final savedContent = savedUserText.isEmpty ? '[已上传文件]' : savedUserText;
  final userMsg = DsMessage(
    id: 'dsm_${fmtStamp14(now)}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'user',
    content: savedContent,
    createdAt: rfc3339(now),
    attachments: fileIDs.join(','),
  );
  userMsg.dim = dsDimOf(model, dim);
  appendDsMessage(userMsg);

  final aiMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'assistant',
    content: contentBuf.toString(),
    createdAt: rfc3339(DateTime.now()),
    reasoning: reasoningBuf.toString(),
    usage: usageAcc.snapshot(),
  );
  aiMsg.dim = dsDimOf(model, dim);
  aiMsg.sources = await finishSources();
  appendDsMessage(aiMsg);

  final sess = getDsSession(sessionID);
  var title = dsDefaultSessionTitle;
  if (sess != null) {
    title = sess.title;
    if (title.isEmpty || title == dsDefaultSessionTitle) {
      final runes = savedUserText.runes.toList();
      if (runes.isEmpty) {
        title = '[文件对话]';
      } else if (runes.length > 18) {
        title = '${String.fromCharCodes(runes.sublist(0, 18))}…';
      } else {
        title = savedUserText;
      }
    }
  }
  updateDsSession(sessionID, title, rfc3339(DateTime.now()));

  var thinkingTimeMs = 0;
  if (reasoningTotalMs > 0) {
    thinkingTimeMs = reasoningTotalMs;
  } else if (firstContentAt != null) {
    thinkingTimeMs = firstContentAt!.difference(streamStart).inMilliseconds;
  }

  // ★ 收尾：先把思考链泵里剩余的字全部吐完，再发 done。
  //   否则最后一段思考会被 done 截断，前端表现为「思考链少了一截」。
  await reasoningPump.finish();
  if (reasoningPump.smoothed) {
    logp('🧠 思考链平滑: ${reasoningPump.chars} 字已按 micro-delta 重排下发');
  }

  ChatJobs.finish(job);
  await sse.send('done', {
    'userMessage': userMsg.toJson(),
    'aiMessage': aiMsg.toJson(),
    'title': title,
    'charCount': runeLen(contentBuf.toString()),
    'model': model,
    'modelRoute': route?.toJson(),
    'thinkingTimeMs': thinkingTimeMs,
    'totalTimeMs': DateTime.now().difference(streamStart).inMilliseconds,
    'usage': aiMsg.usage?.toJson(),
  });
  await sse.done();
}

// ------------------------------------------------------------
// 小说模式（非流式）
// ------------------------------------------------------------
Future<void> handleDsNovelGeneration(
  HttpRequest req,
  String sessionID,
  String apiKey,
  String model,
  String theme,
  String tags,
  String genre,
  String story,
  int targetChars, {
  String dim = '',
}) async {
  final res = req.response;
  var target = targetChars;
  if (target <= 0) target = DS_NOVEL_DEFAULT_CHARS;
  if (target < DS_NOVEL_MIN_CHARS) target = DS_NOVEL_MIN_CHARS;
  if (target > DS_NOVEL_MAX_CHARS) target = DS_NOVEL_MAX_CHARS;
  var g = genre.trim();
  if (g.isEmpty) g = '都市';
  final th = theme.trim();
  final tg = tags.trim();
  final st = story.trim();

  logp('📖 小说模式启动: 分类=$g 主题=$th 标签=$tg 目标=$target 字');

  var userContent = '📖 小说创作\n分类: $g\n主题: $th\n标签: $tg\n目标字数: $target';
  if (st.isNotEmpty) userContent += '\n故事设定: $st';

  final userMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'user',
    content: userContent,
    createdAt: rfc3339(DateTime.now()),
  );
  userMsg.dim = dsDimOf(model, dim);
  appendDsMessage(userMsg);

  final basePrompt = buildNovelBasePrompt(th, tg, g, st, target);
  final usageAcc = DsUsageAcc();
  final gen = await generateNovel(apiKey, model, basePrompt, target, usageAcc);
  if (gen.error != null && gen.text.trim().isEmpty) {
    await dsJSONErr(res, 500, '小说生成失败: ${gen.error}');
    return;
  }

  final aiMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'assistant',
    content: gen.text,
    createdAt: rfc3339(DateTime.now()),
    usage: usageAcc.snapshot(),
  );
  aiMsg.dim = dsDimOf(model, dim);
  appendDsMessage(aiMsg);

  var title = '小説創作';
  if (th.isNotEmpty) {
    final runes = th.runes.toList();
    title = runes.length > 15
        ? '${String.fromCharCodes(runes.sublist(0, 15))}…'
        : th;
  }
  final sess = getDsSession(sessionID);
  if (sess != null &&
      sess.title.isNotEmpty &&
      sess.title != dsDefaultSessionTitle &&
      sess.title != '小説創作') {
    title = sess.title;
  }
  updateDsSession(sessionID, title, rfc3339(DateTime.now()));

  logp('✅ 小说生成完成。共 ${runeLen(gen.text)} 字');
  await dsJSONOk(res, 200, {
    'success': true,
    'userMessage': userMsg.toJson(),
    'aiMessage': aiMsg.toJson(),
    'title': title,
    'charCount': runeLen(gen.text),
    'model': model,
    'novelMode': true,
    'usage': aiMsg.usage?.toJson(),
  });
}

// ------------------------------------------------------------
// 小说模式（流式）
// ------------------------------------------------------------
Future<void> handleDsNovelGenerationStream(
  HttpRequest req,
  String sessionID,
  String apiKey,
  String model,
  String theme,
  String tags,
  String genre,
  String story,
  int targetChars, {
  String dim = '',
}) async {
  var target = targetChars;
  if (target <= 0) target = DS_NOVEL_DEFAULT_CHARS;
  if (target < DS_NOVEL_MIN_CHARS) target = DS_NOVEL_MIN_CHARS;
  if (target > DS_NOVEL_MAX_CHARS) target = DS_NOVEL_MAX_CHARS;
  var g = genre.trim();
  if (g.isEmpty) g = '都市';
  final th = theme.trim();
  final tg = tags.trim();
  final st = story.trim();

  final sse = Sse(req.response);

  var userContent = '📖 小说创作\n分类: $g\n主题: $th\n标签: $tg\n目标字数: $target';
  if (st.isNotEmpty) userContent += '\n故事设定: $st';
  final userMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'user',
    content: userContent,
    createdAt: rfc3339(DateTime.now()),
  );
  userMsg.dim = dsDimOf(model, dim);
  appendDsMessage(userMsg);
  await sse.send('user_message', userMsg.toJson());

  logp('📖 小说模式（流式）启动: 分类=$g 主题=$th 标签=$tg 目标=$target 字');

  final basePrompt = buildNovelBasePrompt(th, tg, g, st, target);
  final usageAcc = DsUsageAcc();

  final gen = await generateNovelStream(
    apiKey,
    model,
    basePrompt,
    target,
    (delta) async => sse.send('content', {'delta': delta}),
    (segIdx) async => sse.send('novel_segment', {'index': segIdx}),
    (done, tgt) => sse.send('novel_progress', {'done': done, 'target': tgt}),
    usageAcc,
  );
  if (gen.error != null && gen.text.trim().isEmpty) {
    await sse.send('error', {
      'message': dbLocalizedError(gen.error!, dsUiLangOf(req)),
    });
    await sse.done();
    return;
  }

  final aiMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'assistant',
    content: gen.text,
    createdAt: rfc3339(DateTime.now()),
    usage: usageAcc.snapshot(),
  );
  aiMsg.dim = dsDimOf(model, dim);
  appendDsMessage(aiMsg);

  var title = '小説創作';
  if (th.isNotEmpty) {
    final runes = th.runes.toList();
    title = runes.length > 15
        ? '${String.fromCharCodes(runes.sublist(0, 15))}…'
        : th;
  }
  final sess = getDsSession(sessionID);
  if (sess != null &&
      sess.title.isNotEmpty &&
      sess.title != dsDefaultSessionTitle &&
      sess.title != '小説創作') {
    title = sess.title;
  }
  updateDsSession(sessionID, title, rfc3339(DateTime.now()));

  await sse.send('done', {
    'userMessage': userMsg.toJson(),
    'aiMessage': aiMsg.toJson(),
    'title': title,
    'charCount': runeLen(gen.text),
    'model': model,
    'novelMode': true,
    'usage': aiMsg.usage?.toJson(),
  });
  await sse.done();
}

// ------------------------------------------------------------
// /api/ds-chat/send
// ------------------------------------------------------------

Future<void> handleDsChatSend(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效请求体');
    return;
  }

  final sessionID = mStr(body, 'sessionId');
  var content = mStr(body, 'content').trim();
  // ★ 原始用户输入（保留「抖音百科：」等前缀）：用于聊天气泡、会话标题与落库。
  //   插件检索需要的是剥掉前缀后的正文 content；二者不能混用，
  //   否则用户会看到自己发的「抖音百科：QQ」被吃成只剩「QQ」。
  final displayContent = content;
  final savedUserText = displayContent.isEmpty ? content : displayContent;
  final fileIDs = asList(body['fileIds']).map((e) => '$e').toList();
  final webSearch = mBool(body, 'webSearch');
  final deepThink = mBool(body, 'deepThink');
  var level = intArgDefault(body, 'reasoningLevel', 1);
  // ★ 多轮反思独立开关：0=关闭（默认），1~10=反思次数。
  //   推理等级只影响温度/初始输出上限，任何等级都不再自动触发反思。
  var reflectionRounds = intArgDefault(body, 'reflectionRounds', 0);
  if (reflectionRounds < 0) reflectionRounds = 0;
  if (reflectionRounds > 10) reflectionRounds = 10;
  final longTextMode = mBool(body, 'longTextMode');
  final targetChars = intArgDefault(body, 'targetChars', 0);
  final novelMode = mBool(body, 'novelMode');
  final novelTheme = mStr(body, 'novelTheme');
  final novelTags = mStr(body, 'novelTags');
  final novelGenre = mStr(body, 'novelGenre');
  final novelStory = mStr(body, 'novelStory');
  final novelChars = intArgDefault(body, 'novelChars', 0);
  var enableTools = mBool(body, 'enableTools');
  // ★ 双保险（严重 Bug 修复）：前端 UI 的真实开关状态随请求一起上报。
  //   enableTools 与 toolModeUI 必须同时为 true 才算开启；
  //   只要前端明确表示「UI 上工具模式是关的」，服务端就不下发 tools 定义，
  //   DsToolGate 也会同步为 OFF —— 从根上避免「UI 关着但模型照跑工具」。
  if (body.containsKey('toolModeUI') && !mBool(body, 'toolModeUI')) {
    enableTools = false;
  }
  // ★ 显式按钮（墨迹天气 / 头条图文）触发的插件调用。
  //   白名单制：只认下面这两种，其它值一律视为无效，避免变成通用绕过开关。
  var explicitPlugin = mStr(body, 'explicitPlugin').trim().toLowerCase();
  if (!const <String>['moji', 'toutiao'].contains(explicitPlugin)) {
    explicitPlugin = '';
  }
  final injectedPrompts =
      asList(body['injectedPrompts']).map((e) => '$e').toList();
  final stream = mBool(body, 'stream');

  if (content.isEmpty && fileIDs.isEmpty && !novelMode) {
    await dsJSONErr(res, 400, '内容不能为空');
    return;
  }
  if (sessionID.isEmpty) {
    await dsJSONErr(res, 400, '缺少会话ID');
    return;
  }

  final cfg = getDsConfig();
  var model = mStr(body, 'model').trim();
  // ★★★ 停用整改：中转站（st 维度）聊天入口硬拦截 ★★★
  //   无论前端如何传参，只要显式 dim=st 或模型命中中转站目录，一律 403 拒绝，
  //   绝不发起任何对第三方中转站的请求，杜绝聊天内容外泄。
  if (RELAY_DISABLED &&
      (mStr(body, 'dim').trim() == DS_DIM_ST || isRelayModel(model))) {
    await dsJSONErr(res, 403, RELAY_DISABLED_MSG);
    return;
  }
  if (model.isEmpty) model = cfg.model;
  if (model.isEmpty) model = DS_DEFAULT_MODEL;
  // 历史模型值（如 doubao-seed-2-1-pro-260628）统一到当前版本号 260915，
  // 否则方舟侧会因未知模型返回 404。别名表见 db_limits.dart。
  model = dbCanonicalModelValue(model);

  // ========== 通道判定：中转站 > 豆包（火山方舟）> DeepSeek ==========
  // ① 中转站模型（sta1n.ai 等 OpenAI 兼容）→ 独立鉴权与终点；
  // ② 豆包目录模型 → 鉴权与终点全部切到方舟，绝不把豆包模型名发往 DeepSeek；
  // ③ 其余 → DeepSeek。
  final dbCfg = getDbConfig();
  final relayCfg = getRelayConfig();
  final useRelay = isRelayModel(model);
  final useDoubao = !useRelay && dbIsChatModel(model);
  // ★ 维度：ST 维度由前端用 body.dim='st' 明示
  final dimReq = mStr(body, 'dim').trim();
  final dimOverride =
      (dimReq == DS_DIM_ST || dimReq == DS_DIM_DB || dimReq == DS_DIM_DS)
          ? dimReq
          : '';
  final chatDim = dsDimOf(model, dimOverride);
  // ★ 同一会话同一维度只允许一个进行中的生成任务。
  //   上一个任务还在后台跑（用户关掉页面后仍在继续）时再来一条，
  //   会把同一轮的消息 / 标题 / 思考链写乱，这里直接拒绝并说清原因。
  final activeJob = ChatJobs.activeOf(sessionID, chatDim);
  if (activeJob != null) {
    await dsJSONErr(
        res,
        409,
        '该会话仍有后台生成在进行中（已 ${activeJob.contentChars} 字，'
        '开始于 ${activeJob.elapsedSeconds} 秒前）。'
        '请等待完成或刷新查看进度。');
    return;
  }
  // ★ 维度与通道硬校验：搜索工具绝不允许跨维度串联。
  //   豆包维度只走豆包搜索，DeepSeek 维度只走 DeepSeek 搜索；
  //   若前端维度与模型路由不一致，直接拒绝，避免把搜索额度花到错误通道。
  if (dimOverride == DS_DIM_DB && !useDoubao) {
    // ★ 2026-11-24 用户明确要求：
    //   即使当前处在「豆包维度」，只要选的是 DeepSeek / 非豆包模型，
    //   也不能 400 拒绝；应保留该模型走它自己的通道，同时让前缀强制检索生效。
    //   豆包联网内容插件属于方舟 Responses API，DeepSeek 通道无法直接调用，
    //   此时由 buildWebSearchContext / 工具模式 web_search 完成强制检索，
    //   并在系统提示中如实标注「不是抖音百科插件」。
    logp('⚠️ 豆包维度 + 非豆包模型：保留所选模型，前缀改走当前通道联网检索');
  }
  if (dimOverride == DS_DIM_DS && useDoubao) {
    // ★ 2026-11-25 用户要求：维度与模型彼此独立。
    //   DeepSeek 维度里也可以选择豆包/自定义模型；不能再 400 拒绝，
    //   否则用户切到 ds 维度后开启深度思考也拿不到任何思考链。
    //   模型仍走它自己的 Ark 通道，消息只按用户选中的维度隔离。
    logp('⚠️ DeepSeek 维度 + 豆包/自定义模型：保留所选模型，思考与工具按其通道执行');
  }
  if (useDoubao) {
    if (dbCfg.apiKey.isEmpty) {
      await dsJSONErr(res, 400, '已选择豆包模型，但豆包 API Key 未填写（设置 → 豆包设定）');
      return;
    }
  } else if (useRelay) {
    if (relayCfg.apiKey.isEmpty) {
      await dsJSONErr(res, 400, '已选择中转站模型，但中转站 API Key 未填写（设置 → 中转站设定）');
      return;
    }
  } else if (cfg.apiKey.isEmpty) {
    await dsJSONErr(res, 400, '请先配置 DeepSeek API Key');
    return;
  }
  final callKey =
      useDoubao ? dbCfg.apiKey : (useRelay ? relayCfg.apiKey : cfg.apiKey);
  final callUrl = useDoubao
      ? dbChatEndpoint()
      : (useRelay ? relayChatEndpoint() : DS_API_URL);
  logp('🚀 使用模型: $model (请求=${mStr(body, 'model')}, 配置=${cfg.model}, '
      '経路=${useDoubao ? '豆包/方舟' : (useRelay ? '中转站' : 'DeepSeek')})');

  // ★★ 显式插件按钮通道（墨迹天气 / 头条图文）
  //   用户需求（v10）：插件与工具模式不再互斥，可同时开启。
  //   实现要点：
  //     · explicitPlugin 只用于「强制信源」，不再碰 enableTools；
  //     · 纯文本 / 图片走 callDbWikiWithToolsStream 的“插件 + function tools”
  //       混合通道，并剔除同名 function web_search，避免互相抢占；
  //     · 音视频不支持插件通道时回退原生工具链，但工具模式仍然保留。
  final List<String> explicitSources =
      explicitPlugin.isEmpty ? const <String>[] : <String>[explicitPlugin];
  if (explicitPlugin.isNotEmpty) {
    if (!useDoubao) {
      await dsJSONErr(res, 400, '墨迹天气 / 头条图文插件仅支持豆包模型，请先切换到豆包模式');
      return;
    }
    // 插件与工具模式解耦：显式插件只负责“强制信源”，不再抢占工具模式。
    // 纯文本 / 图片会走“插件 + function tools”混合通道；音视频回退原生工具链。
    DsToolGate.syncMode(sessionID, enableTools);
    logp('🎯 显式插件: $explicitPlugin（工具模式=${enableTools ? 'ON' : 'OFF'}，信源强制启用）');
  }

  // ★★ 前缀强制信源（doubao_intent.dart）
  //   「抖音百科：」「抖音百科搜索：」「百科：」→ 强制 douyin
  //   「墨迹天气：」「天气：」            → 强制 moji
  //   判定范围是消息任意位置；前缀本身从正文里剥掉，不进入模型与标题。
  //   ★ 2026-11-24 修复：解析不再限定豆包通道。
  //     旧实现 useDoubao ? dbParseIntent(content) : DbIntent.none 会在
  //     DeepSeek 维度把「抖音百科：Agent」静默吞成「Agent」，模型既不知道
  //     用户要求检索，也不会走任何搜索，表现就是“发了前缀但完全没反应”。
  //     现在所有通道都解析：豆包走联网内容插件；非豆包走该通道自己的联网搜索，
  //     并在系统提示里明确告知真实来源，绝不假装调用了抖音百科插件。
  var dbIntent = dbParseIntent(content);
  // 用户手写的信源前缀优先于工具栏上一次性的插件按钮：
  // 旧实现 explicitSources 在前，会把手写的「抖音百科：」覆盖成墨迹天气，
  // 结果正文被剥离、模型却拿不到百科信源，表现成“说我没写前缀”。
  final List<String> forcedSources =
      dbChooseForcedSources(dbIntent, explicitSources);
  if (explicitSources.isNotEmpty) {
    logp('📌 显式插件的强制信源: ' + explicitSources.join(','));
  }
  if (dbIntent.forced) {
    content = dbIntent.cleaned;
    logp('📌 检测到信源前缀: ${dbIntent.hits.join(' / ')} '
        '→ 強制 sources=${forcedSources.join(',')} '
        '（通道=${useDoubao ? '豆包/方舟' : '非豆包'}）');
  }

  // ★★ 抖音百科插件的有效信源：总开关 / 单信源 / 显式前缀三者统一口径。
  //    只要这里非空，就说明用户确实启用了百科插件，本次必须联网。
  //    不能再让「智能搜索判定不需要联网」把它拦掉。
  final dbWikiSourcesNow =
      useDoubao ? dbEffectiveSources(forcedSources) : const <String>[];
  final dbWikiActiveNow = useDoubao && dbWikiSourcesNow.isNotEmpty;

  // ★★ 智能搜索总闸：联网按钮只代表“允许搜索”，不代表每条消息都必须搜。
  //    纯问候 / 定义 / 闲聊 / 创作 / 代码等内部知识可答的内容一律跳过，
  //    只有明确要求来源、时效性事实或外部信息时才真正调用搜索。
  //    显式信源前缀 / 插件视为用户已明确要求，必须检索。
  //    ★ 2026-11-24 严重修复：抖音百科信源非空时，无条件强制联网。
  //      否则「百科总开关开着、联网按钮开着，但插件仍被判定不联网」。
  // ★★ 超级智能搜索总闸：两个维度共用“是否搜”的意图判定。
  //    不再因“有附件”就自动检索，也不再每条消息强制消耗额度。
  //    显式信源 / 插件视为用户明确要求，仍然必须检索。
  final hasImageAttachment = dsHasImageAttachment(fileIDs);
  // 上下文窗口：只取本维度最近几条，用于判断“还有呢/多少钱/在哪”这类
  // 省略式追问。上一轮真的检索过（assistant.sources 非空）或上一轮本身
  // 就是外部事实问题时，才允许继承搜索意图；否则绝不因为“继续”就搜。
  final ctxMessages = getDsMessages(sessionID, dim: chatDim);
  var prevUserText = '';
  for (final m in ctxMessages.reversed) {
    if (m.role == 'user' && m.content.trim().isNotEmpty) {
      prevUserText = m.content.trim();
      break;
    }
  }
  var prevSearched = false;
  for (final m in ctxMessages.reversed.take(8)) {
    if (m.role == 'assistant' && m.sources.isNotEmpty) {
      prevSearched = true;
      break;
    }
  }
  // 上一轮用户消息带的附件（图片文件 id）：用来做「上一轮上传过图片」的上下文推断。
  var prevUserAttachments = '';
  for (final m in ctxMessages.reversed) {
    if (m.role == 'user' && m.attachments.trim().isNotEmpty) {
      prevUserAttachments = m.attachments.trim();
      break;
    }
  }
  final prevUserImageIds = prevUserAttachments
      .split(',')
      .map((e) => e.trim())
      .where((e) => e.isNotEmpty)
      .toList();
  final prevHadImage = dsHasImageAttachment(prevUserImageIds);
  final prevIntent =
      dbSearchModeIntent(prevUserText, hasImage: prevHadImage);
  final searchContext = prevUserText.isEmpty
      ? null
      : SearchContext(
          previousUserText: prevUserText,
          previousSearchQuery:
              dbExtractSearchTopic(dbParseIntent(prevUserText).cleaned),
          previousSearched: prevSearched,
          previousIntentId: prevIntent.intent,
          previousSearchMode: prevIntent.mode,
          previousHadImage: prevHadImage,
        );
  final searchIntent = dbSearchModeIntent(content,
      forced: forcedSources.isNotEmpty,
      hasImage: hasImageAttachment,
      context: searchContext);
  // 插件信源本身只是“可用信源”，不等于每条消息都必须检索。
  // 只有显式前缀/按钮（forcedSources）才无条件强制；普通消息仍由意图判定，
  // 否则用户一旦启用百科插件，所有闲聊都会烧搜索额度。
  // ★ 用户硬规则（2026-12-28）：本轮上传了图片 → 无条件触发图搜图，
  //   不再要求「联网搜索」按钮打开（webSearch）—— 上传即搜。
  final imageForcedSearch =
      hasImageAttachment && searchIntent.mode == 'visual';
  final effectiveWebSearch = (content.isNotEmpty || fileIDs.isNotEmpty) &&
      (forcedSources.isNotEmpty ||
          imageForcedSearch ||
          (searchIntent.need && (webSearch || dbWikiSourcesNow.isNotEmpty)));
  if (imageForcedSearch) {
    logp('🖼️ 上传图片即图搜图：本轮强制检索（webSearch=$webSearch）');
  }
  if (effectiveWebSearch && dbWikiSourcesNow.isNotEmpty) {
    logp('🧭 超级智能搜索：抖音百科插件启用，按指定信源检索'
        '（信源=${dbWikiSourcesNow.join(",")}）');
  } else if (webSearch && !effectiveWebSearch) {
    logp('🧭 超级智能搜索：本轮跳过联网（${searchIntent.reason}）');
  } else if (effectiveWebSearch) {
    logp('🧭 超级智能搜索：识别到检索意图（intent=${searchIntent.intent}，'
        '${searchIntent.reason}）');
  }

  // ========== 小说模式分流 ==========
  if (novelMode) {
    if (stream) {
      await handleDsNovelGenerationStream(req, sessionID, cfg.apiKey, model,
          novelTheme, novelTags, novelGenre, novelStory, novelChars,
          dim: chatDim);
      return;
    }
    await handleDsNovelGeneration(req, sessionID, cfg.apiKey, model, novelTheme,
        novelTags, novelGenre, novelStory, novelChars,
        dim: chatDim);
    return;
  }

  // ★ 推理等级：上限 999（前端 dscLevelRange 同步），等级不再决定 max_tokens，
  //   也不再决定反思轮数（1~999 全部单轮直接回答）。
  level = dbClampReasoningLevel(level);
  var params = levelToParams(level);
  var maxTokens = params.maxTokens;
  var temperature = params.temperature;
  // rounds = 1 表示单轮直接回答；>1 表示初稿 + (rounds-1) 次反思。
  var rounds = reflectionRounds > 0 ? reflectionRounds + 1 : 1;

  if (longTextMode) {
    maxTokens = DS_MAX_OUTPUT_TOKENS;
    rounds = 1;
    // 超长文默认 1.0，但 Lv.900–999 仍必须按 0.0 采样。
    temperature = level >= 900 ? 0.0 : 1.0;
    logp('📚 超长文模式启用: maxTokens=$maxTokens, 目标字数=$targetChars');
  }
  // ★★★ 统一能力上限（db_limits.dart，优先级高于推理等级／超长文模式）★★★
  //   · 上下文 1024K（1K=1000，固定 1,024,000）；
  //   · 角色扮演固定 32K；其它特例模型（2.0-lite / 2.0-mini / 2.0-turbo / GLM-5.2 /
  //     2.1 lite・Pro・turbo / Evolving）只设最大上限，实际取全局档位与该上限的较小值。
  final cappedOut = dbForcedMaxOutput(model);
  if (cappedOut > 0) {
    if (maxTokens != cappedOut) {
      logp('🔒 输出上限: $model → $cappedOut tokens（原 $maxTokens，按模型上限与全局档位取小）');
    }
    maxTokens = cappedOut;
  }
  if (enableTools) {
    // 工具模式走独立 function-calling 分支，绝不叠加多轮反思。
    temperature = 0.0;
    rounds = 1;
  }
  // Kimi 系列（kimi-k3 / kimi-k3.1-pro 等）接口要求温度 1.0；
  // 但 Lv.900–999 的「0.0 采样」是全局硬规则，此时不再强制 1.0。
  if (dbIsKimiModel(model) && level < 900) {
    if (temperature != DB_KIMI_TEMPERATURE) {
      logp('🌡️ Kimi 强制温度: $model → $DB_KIMI_TEMPERATURE（原 $temperature）');
    }
    temperature = DB_KIMI_TEMPERATURE;
  }

  // ========== 多轮反思 × 抖音百科：职责单一，绝不叠加 ==========
  // 1) 反思只由前端「多轮反思」开关的 reflectionRounds(1~10) 触发；
  //    工具模式独立走 function-calling 分支、不进入反思循环；长文模式保持单轮。
  // 2) 抖音百科（联网内容插件）与工具模式已解耦：
  //    混用通道会剔除同名 function web_search，只保留插件内置 web_search；
  //    因此不再需要“插件必须独占本轮”。
  if (!longTextMode) {
    if (reflectionRounds > 0 && rounds > 1) {
      logp(
          '🔁 多轮反思已开启: $reflectionRounds 轮（rounds=$rounds, model=$model, Lv.$level 仅影响温度）');
    } else {
      logp('➡️ 单轮直接回答: model=$model, Lv.$level（等级不触发反思）');
    }
  }
  // ★ 抖音百科与工具模式的兼容策略（v10）：
  //   纯文本 / 图片走 callDbWikiWithToolsStream，同一请求里可同时出现
  //   插件内置 web_search 与 function tools；该函数会剔除同名 function，
  //   避免“模型反复调用被闸门拒绝的 function web_search”造成超时。
  //   音视频输入插件不保证可用，此时保留工具模式，由原生工具链处理。
  //   （文件上下文在下方构建，故本次判定与工具闸门绑定也移到 fileCtx 之后。）

  // 注入提示词（system 角色）
  // 本机开发者工具（devtools）功能，按所有者要求恢复启用。
  final injected = injectedPrompts
      .map((e) => '$e'.trim())
      .where((e) => e.isNotEmpty)
      .toList();
  if (injected.isNotEmpty) {
    logp('🧩 应用外部注入提示词: ${injected.length} 条（仅 system）');
  }

  final fileCtx = buildFileContext(fileIDs);
  // ★ 视频请求的输出预算下限（见 doubao_video_ark.dart 的
  //   dbVideoAnswerTokenFloor）：视频回答是「全片时间轴细节记录」，
  //   低推理等级给出的 8K~19K 预算写不完，模型会在中途被 max_tokens 切断，
  //   用户看到的就是「视频理解不全」。这里只抬下限，
  //   仍受模型上限与全局输出档位封顶，绝不越过上游允许值。
  if (fileCtx.videoFileIds.isNotEmpty) {
    final vidFloor = dbVideoAnswerTokenFloor(model);
    if (maxTokens < vidFloor) {
      logp('🎬 视频请求输出预算: $maxTokens → $vidFloor tokens（避免被截断）');
      maxTokens = vidFloor;
    }
  }

  // ★ 非豆包通道没有抖音百科插件：前缀场景改为「该通道自己的联网搜索」。
  //   即使工具模式开着，也先由 buildWebSearchContext 预检索，再交给模型；
  //   不再为了前缀而关掉用户已经开启的工具模式。
  if (!useDoubao && dbIntent.forced && enableTools) {
    logp('🔍 非豆包通道 + 信源前缀：预检索与工具模式并存（工具模式保持 ON）');
  }

  // ★ 抖音百科插件与工具模式解耦：
  //   纯文本 / 图片由 callDbWikiWithToolsStream 同时挂载插件与 function tools，
  //   并在内部剔除同名 function web_search，避免 web_search 抢占；
  //   音视频不支持插件通道时回退原生工具链，但仍保留工具模式。
  final dbWikiPluginUsableNow = dbWikiActiveNow &&
      fileCtx.audioFileIds.isEmpty &&
      fileCtx.videoFileIds.isEmpty;
  if (useDoubao && enableTools && dbWikiPluginUsableNow) {
    logp('🔧🌐 抖音百科 + 工具模式并存：本次走插件/function 混合通道');
  } else if (useDoubao && enableTools && dbWikiActiveNow) {
    logp('🔧 抖音百科 + 音视频：本次保留工具模式，插件通道回退');
  }
  // ★ 单一可信来源：本请求最终的 enableTools 就是服务端闸门的模式状态。
  //   之后所有工具执行（含插件混用通道）都以这里为准，前端状态不再能「带私货」。
  DsToolGate.bind(sessionID);
  // ★ 请求租约：只有处在正在处理的聊天请求里，工具才可能被执行。
  //   请求外 / 租约过期后，任何残留绑定一律 fail-closed。
  //   searchOn 对豆包同样放行：豆包工具模式的 web_search 走豆包搜索 Global，
  //   fetch 仍走 DeepSeek 官方抓取；搜索按钮与工具按钮可以同时打开。
  DsToolGate.beginRequest(sessionID, enableTools,
      searchOn: effectiveWebSearch,
      dim: chatDim,
      imageFileIds: fileCtx.imageFileIds);
  DsToolGate.syncMode(sessionID, enableTools);

  // ========== 豆包通道：音频 / 视频理解能力校验 ==========
  // 豆包模式下媒体附件必须由具备对应能力的豆包模型直接理解：
  //   · 绝不把音视频降级成「文件名」文本偷偷送去 DeepSeek（会消耗 DeepSeek 用量）
  //   · 模型不具备该能力时如实报错，并列出可切换的模型
  final mediaLang = dsRequestLang(req, body);
  if (useDoubao) {
    if (fileCtx.audioFileIds.isNotEmpty && !dbSupportsAudioInput(model)) {
      await dsJSONErr(
          res,
          400,
          dbLocalized(mediaLang, 'audioUnsupported',
              [model, dbAudioCapableModels.join(' / ')]));
      return;
    }
    if (fileCtx.videoFileIds.isNotEmpty && !dbSupportsVideoInput(model)) {
      await dsJSONErr(
          res,
          400,
          dbLocalized(mediaLang, 'videoUnsupported',
              [model, dbVideoCapableModels.join(' / ')]));
      return;
    }
  }

  // ============ 模型自动路由（本轮含图片 → 视觉模型）============
  // 改造前：图片提取直接传 model，选 pro 就等于用纯文本模型读图，
  // 结果是「图片内容提取失败」这种静默降级。现在统一由 model_router 判定：
  //   - 所选模型本身支持图片 → 原样使用；
  //   - 所选模型不支持（如 deepseek-v4-pro）→ 路由到视觉兜底模型。
  final routeSettings = getModelRouteSettings();
  // 豆包模型不参与 DeepSeek 的视觉路由（否则会被改名为 deepseek-flash）
  final route = useDoubao
      ? ModelRouteDecision(
          requested: model,
          effective: model,
          visionModel: model,
          reason: 'doubao-direct',
          routed: false,
          hasImage: fileCtx.imageFileIds.isNotEmpty,
          requestedSupportsVision: fileCtx.imageFileIds.isNotEmpty,
        )
      : resolveModelRoute(model,
          hasImage: fileCtx.imageFileIds.isNotEmpty, settings: routeSettings);
  if (route.hasImage || route.routed || route.reason == 'router-disabled') {
    recordModelRoute(route);
    logp('🔀 模型路由: ${route.summary} · 视觉提取模型=${route.visionModel}');
  }
  if (route.routed) {
    logp('🔀 主请求的模型切换为 ${route.effective}（原选择 ${route.requested}）');
    model = route.effective;
  }

  var userPrompt = content;
  // 前缀被剥离后，模型最容易出现的误判是“用户根本没写前缀”。
  // 除了 system 规则，再把一条不可忽略的事实写进本轮 user 正文，
  // 双重约束模型必须按显式信源检索，且禁止要求用户补写前缀。
  if (dbIntent.forced) {
    userPrompt = '【系统事实：用户本轮确实输入了信源前缀 '
        '${dbIntent.hits.join('、')}；该前缀已被系统从正文剥离。'
        '禁止说用户没有写前缀，禁止要求用户改成其他写法。】\n$userPrompt';
  }
  if (fileCtx.text.isNotEmpty) {
    if (userPrompt.isNotEmpty) userPrompt += '\n\n';
    userPrompt += fileCtx.text;
  }

  // ★ 联网检索的归属：
  //   ① 抖音百科（联网内容插件）开启 → Responses API 自带检索；
  //   ② 工具模式开启 → 不附加 web_search_options，由模型调用
  //      web_search / fetch（两者均为 DeepSeek 官方实现，豆包模式同样复用）；
  //   ③ 纯搜索模式（工具关闭）→ 豆包走豆包搜索 Global 预检索，DeepSeek 走官方搜索。
  //   这样「工具模式」和「联网搜索」两个按钮可以同时打开，不会互相强制关闭。
  // 普通检索统一在下方按“搜索维度”执行一次；不能按模型通道再搜一遍。
  if (effectiveWebSearch && dbWikiPluginUsableNow) {
    logp('🔍 超级智能搜索：联网内容插件 + 工具模式并存');
  }
  var superSearchHandled = false;
  // 本轮是否真的把图搜图（visual）/ 文搜图（image）结果注入进了提示词。
  var imageSearchInjected = false;
  // 结合上一轮的检索主题，避免“还有呢/多少钱/在哪”只拿几个字去搜。
  final contextualSearchQuery =
      dbBuildSearchQuery(content, searchContext).trim();
  if (userPrompt.trim().isEmpty) userPrompt = '请查看上传的文件。';

  // ★★ 豆包维度：搜索只走「豆包搜索 Global 版」，绝不落到 DeepSeek / 方舟
  //    web_search_options / 其他检索通道。使用独立 API Key：
  //      · 每月 500 次免费（Global/Custom 共用）
  //      · 超出 0.020 元/次（官方按量日结）
  //    有图 → visual（以图搜图）；无图但用户要图 → image（以文搜图）；
  //    其余 → web（以文搜文）。搜索上下文直接注入本轮用户消息，并保留 URL。
  var doubaoSearchHandled = false;
  // 先把「本轮是否带图」读出来：图搜/文搜图必须走豆包原生搜索，
  // 即使开了工具模式也不能把这一步让给模型去 fetch 抓网页。
  Uint8List? dbQueryImage;
  if (effectiveWebSearch &&
      chatDim == DS_DIM_DB &&
      searchIntent.mode == 'visual' &&
      fileCtx.imageFileIds.isNotEmpty) {
    // 官方限制图片 Base64 体积（8MB）。旧实现超限就把图丢掉 → 图搜图直接失败
    // （手机拍的 JPEG 常见 5~12MB，这就是“有时候搜不出来”的主因之一）。
    // 现在交给 dsLoadImageBytesFit：超限/非常见格式时用 ffmpeg 等比压缩到限内。
    final fit = await dsLoadImageBytesFit(fileCtx.imageFileIds.first,
        maxBytes: 8 * 1024 * 1024);
    if (fit != null && fit.isNotEmpty) {
      dbQueryImage = fit;
    } else {
      logp('⚠️ 豆包图搜：查询图片读取/压缩失败（file=${fileCtx.imageFileIds.first}）');
    }
  }
  // 三种意图统一来自超级智能搜索判定，不再另跑一套关键词规则。
  final dbSearchMode = searchIntent.mode;

  // ★★ 超级智能搜索：两个维度共用意图，只按意图触发一次。
  //   两个维度都支持 web / image / visual：豆包走豆包搜索 Global 版，
  //   DeepSeek 走官方 Search API（text / text_to_image / image_to_image）。
  // ★ KI-003：联网内容插件（抖音百科）走的是方舟 Responses API，它能带图让
  //   模型看，但没有「以图搜图」检索能力；插件开着时旧代码把整个豆包搜索分支
  //   跳过了 → 图搜图直接失效。现在图搜图/文搜图意图照走豆包搜索 Global，
  //   不因插件开着而漏掉图片检索。
  final dbImageIntent = dbSearchMode == 'image' || dbSearchMode == 'visual';
  if (effectiveWebSearch &&
      chatDim == DS_DIM_DB &&
      (!dbWikiPluginUsableNow || dbImageIntent)) {
    superSearchHandled = true;
    final searchKey = dbCfg.doubaoSearchApiKey.trim();
    final queryImage = dbQueryImage;
    // ★ 意图是 visual 却拿不到图片字节（读取/压缩失败）→ 退回文搜图，
    //   否则豆包会直接返回「以图搜图需要图片」，整轮变成空搜。
    final dbModeNow =
        (dbSearchMode == 'visual' && queryImage == null) ? 'image' : dbSearchMode;
    final searchType = superSearchTypeForDimension(
      doubaoDimension: true,
      mode: queryImage != null ? 'visual' : dbModeNow,
    );
    final searchQuery = contextualSearchQuery.isEmpty
        ? (searchType == 'visual'
            ? '同款图片'
            : (searchType == 'image' ? '图片' : '相关内容'))
        : contextualSearchQuery;
    if (searchKey.isEmpty) {
      logp('⚠️ 超级智能搜索：豆包搜索 Key 未配置，本轮降级为普通回答'
          '（设置 → 豆包設定 → 豆包搜索 API Key）');
      userPrompt += '\n\n【超级智能搜索未执行：豆包搜索 API Key 未配置。'
          '请明确告知用户本次未能联网核对，不要虚构搜索结果。】';
    } else {
      // ★ 图片检索（文搜图 / 图搜图）取满豆包上限 20 条（官方 DocCount 最大 20），
      //   文本检索维持 10 条。
      final dbDocCount =
          (searchType == 'image' || searchType == 'visual') ? 20 : 10;
      final sr = await dbGlobalSearch(
        apiKey: searchKey,
        query: searchQuery,
        searchType: searchType,
        imageBytes: queryImage,
        docCount: dbDocCount,
        maxSnippetLength: 800,
      );
      if (!sr.ok) {
        logp('⚠️ 超级智能搜索失败（$searchType）：${sr.error}'
            '${sr.requestId.isEmpty ? '' : '（request_id=${sr.requestId}）'}');
        userPrompt += '\n\n【本轮联网检索失败：${sr.error}。'
            '请用已有知识回答，并明确告知用户本次未能联网核对。】';
      } else {
        final searchCtx = dbSearchContext(sr, maxDocs: dbDocCount);
        if (searchCtx.trim().isNotEmpty) userPrompt += '\n\n$searchCtx';
        if (searchType == 'image' || searchType == 'visual') {
          imageSearchInjected = true;
          userPrompt += '\n\n【已附豆包原生图搜结果】上述图片来自豆包搜索 Global 版'
              '（${searchType == 'visual' ? '图搜图' : '文搜图'}）。'
              '请直接基于这些图片作答；不要再用 fetch 抓网页找图。';
        }
        doubaoSearchHandled = true;
        logp('🔍 豆包搜索 Global 版（超级智能）：type=$searchType '
            'docs=${sr.docs.length}/${sr.total} request_id=${sr.requestId}');
      }
    }
  } else if (effectiveWebSearch &&
      chatDim != DS_DIM_DB &&
      !dbWikiPluginUsableNow) {
    superSearchHandled = true;
    final searchType = superSearchTypeForDimension(
      doubaoDimension: false,
      mode: dbSearchMode,
    );
    if (searchType == 'image' || searchType == 'visual') {
      // ★ DeepSeek 官方 Search API 原生图搜（2026-12-25）：
      //   text_to_image（以文搜图）/ image_to_image（以图搜图）。
      //   visual 且本轮带图 → 读第一张附件的字节，按 image.base64 提交；
      //   读图失败 / 超过 32MiB → 退回 text_to_image，绝不静默变成网页搜索。
      Uint8List? dsQueryImage;
      if (searchType == 'visual' && fileCtx.imageFileIds.isNotEmpty) {
        // 超过 32MiB / heic·gif·bmp 等上游不收的格式统一交给 ffmpeg 压成 JPEG，
        // 不再直接把查询图片丢掉（丢掉就等于图搜图失败）。
        final fit = await dsLoadImageBytesFit(fileCtx.imageFileIds.first,
            maxBytes: 24 * 1024 * 1024);
        if (fit == null || fit.isEmpty) {
          logp('⚠️ DeepSeek 图搜图：查询图片读取/压缩失败，退回文搜图');
        } else {
          dsQueryImage = fit;
        }
      }
      final dsImageType =
          dsQueryImage == null ? 'text_to_image' : 'image_to_image';
      // 条数由随机函数计算（10～50）：智能变化搜索，最低不得低于 10 张。
      final dsImageCount = dsImageSearchCountAuto();
      final sr = await deepseekOfficialImageSearch(
        cfg.apiKey,
        searchType: dsImageType,
        query: contextualSearchQuery,
        imageBytes: dsQueryImage,
        count: dsImageCount,
        oriQuestion: content,
      );
      if (!sr.ok) {
        logp('⚠️ DeepSeek 图片搜索失败（$dsImageType）：${sr.error}');
        userPrompt += '\n\n【本轮 DeepSeek 图片检索失败：${sr.error}。'
            '请用已有知识回答，并明确告知用户本次未能联网核对图片。】';
      } else {
        final ctx = deepseekImageSearchContext(sr);
        if (ctx.isNotEmpty) userPrompt += '\n\n$ctx';
        imageSearchInjected = true;
        logp('🔍 DeepSeek 官方图片搜索（$dsImageType）：'
            'hits=${sr.hits.length}，count=$dsImageCount，原始意图=$dbSearchMode');
      }
    } else {
      try {
        final ctx = await buildWebSearchContext(contextualSearchQuery);
        if (ctx.isNotEmpty) userPrompt += ctx;
        logp('🔍 DeepSeek 超级智能搜索：type=$searchType，原始意图=$dbSearchMode');
      } catch (e) {
        logp('⚠️ DeepSeek 超级智能搜索失败: $e');
        userPrompt += '\n\n【本轮 DeepSeek 网页检索失败：$e。'
            '请明确告知用户本次未能联网核对。】';
      }
    }
  }

  if (longTextMode) {
    final target = targetChars <= 0 ? DS_TARGET_CHARS_5M : targetChars;
    userPrompt +=
        '''\n\n【重要指令 · 超长文模式】\n请原样输出完整长文。目标字数为 $target 字（约 $target 字相当）。\n要求:\n1. 不写"接下来..."、"以下是..."、"总结"之类的前言或结语\n2. 从正文直接开始，章节划分清晰，内容充实\n3. 不以长度限制为由提前结束，尽可能写完\n4. 保持内容质量，避免重复注水''';
  }

  // 图片交给模型：原图直送，模型自己看 —— 不再一律「先转述再作答」。
  //   · 豆包通道：媒体片段在下面 dbMediaParts 里（image_url 直传原图）。
  //   · DeepSeek 通道：主模型本身能看图（deepseek-flash 等视觉型号）→ 同样把
  //     原图以 image_url 多模态片段提交，模型直接看原图并作答；
  //     只有主模型是纯文本型号（收不了图片）时，才退回「视觉模型转述」。
  final dsImageParts = <Map<String, dynamic>>[];
  if (!useDoubao && fileCtx.imageFileIds.isNotEmpty) {
    final seesImages = modelSupportsVision(model, settings: routeSettings);
    if (seesImages) {
      for (final imgID in fileCtx.imageFileIds) {
        final fit =
            await dsLoadImageBytesFit(imgID, maxBytes: 24 * 1024 * 1024);
        final meta = getDsFileMeta(imgID);
        if (fit == null || fit.isEmpty) {
          logp('⚠️ 图片读取/压缩失败（不发送给模型）: $imgID');
          continue;
        }
        final mime = meta == null ? 'image/jpeg' : dsImageMimeOf(meta, fit);
        dsImageParts.add(dbImagePart(mime, base64Encode(fit)));
      }
      if (dsImageParts.isNotEmpty) {
        logp('🖼️ 原图直送模型：${dsImageParts.length} 张'
            '（$model 支持图片输入，跳过“先转述再作答”）');
      }
    }
    if (dsImageParts.isEmpty) {
      // 主模型收不了图片（纯文本型号）：只能由视觉模型转述，并如实标注是转述内容。
      final visionDescs = <String>[];
      for (var i = 0; i < fileCtx.imageFileIds.length; i++) {
        final imgID = fileCtx.imageFileIds[i];
        final fit =
            await dsLoadImageBytesFit(imgID, maxBytes: 24 * 1024 * 1024);
        if (fit != null && fit.isNotEmpty) {
          final meta = getDsFileMeta(imgID);
          final mime = meta == null ? 'image/jpeg' : dsImageMimeOf(meta, fit);
          logp('🖼️ 检测到第 ${i + 1}/${fileCtx.imageFileIds.length} 张图片。提取内容中...');
          final visionPrompt = '请详细说明第 ${i + 1} 张图片的内容，提取其中包含的所有文字，并归纳要点。';
          try {
            final desc = await callDsVisionAPI(
                callKey, visionPrompt, base64Encode(fit), mime, 4096, 1.0,
                model: route.visionModel, apiUrl: callUrl);
            if (desc.trim().isNotEmpty) {
              visionDescs.add('【第 ${i + 1} 张图片内容提取结果】\n$desc');
              logp('✅ 第 ${i + 1} 张图片内容提取成功');
            } else {
              visionDescs.add('【第 ${i + 1} 张图片内容提取结果为空】');
            }
          } catch (e) {
            logp('⚠️ 第 ${i + 1} 张图片提取失败: $e');
            visionDescs.add('【第 ${i + 1} 张图片内容提取失败】');
          }
        } else {
          logp('⚠️ 第 ${i + 1} 张图片读取失败: $imgID');
          visionDescs.add('【第 ${i + 1} 张图片无法读取】');
        }
      }
      if (visionDescs.isNotEmpty) {
        userPrompt += '\n\n【图片内容的提取结果（视觉模型生成）】\n'
            '${visionDescs.join('\n\n')}';
        logp('✅ 所有图片内容提取完成，已合并到提示词');
      }
    }
  }

  // ========== 豆包通道：媒体附件以原生多模态形式提交 ==========
  // 图片 → image_url、音频 → input_audio、视频 → video_url，
  // 全部原样交给豆包本人理解；同时开启深度思考（thinking）。
  var useTools = enableTools;
  // ★ 修复严重 Bug：这里原先在检测到「设备操作意图」时直接把 useTools 置为 true，
  //   等于在用户看不见的服务端绕过工具模式开关（UI 显示已关闭，实际照跑）。
  //   现在不再自动开启：开关关着就是关着，模型拿不到 tools 定义，
  //   即使它自己写出 function call，执行层（DsToolGate）也会直接拒绝。
  if (!useTools && dsIsDeviceIntent(content)) {
    logp('⛔ 检测到设备操作意图，但工具模式为 OFF，不自动启用');
  }
  Map<String, dynamic>? dbExtraBody;
  // ★ 深度思考开关 = 真正的上游 thinking 开关，不能只改前端 Lv.999。
  //   豆包/方舟：thinking enabled/disabled + reasoning_effort；
  //   DeepSeek：同样下发 thinking，官方接口不支持时由 API 层 400 回退自动摘除。
  //   关掉深度思考时必须显式 disabled，绝不允许模型按默认值继续思考。
  dbExtraBody =
      deepThink ? dbThinkingEnableParam(model) : dbThinkingDisableParam(model);
  if (dbExtraBody == null) {
    // 能力表未识别的模型：无论开或关都显式下发，交给上游 400 回退判定。
    // 关掉时必须显式 disabled，绝不允许模型按默认值继续思考。
    dbExtraBody = <String, dynamic>{
      'thinking': <String, dynamic>{'type': deepThink ? 'enabled' : 'disabled'},
    };
  }
  // ★ 思考长度旋钮：只在用户明确开启深度思考时下发。
  //   关闭时连 reasoning_effort 都不能留，否则部分上游会按 effort 重新思考。
  if (deepThink) {
    final effort =
        dbReasoningEffortParam(model, level: level, mode: 'on') ?? 'high';
    dbExtraBody = <String, dynamic>{
      ...dbExtraBody,
      'reasoning_effort': effort,
    };
    logp('🧠 调整思考长度: reasoning_effort=$effort'
        '（推理级别 $level / ${dbThinkingProfileOf(model)}）');
  }
  if (useDoubao) {
    logp('🧠 豆包思考开关: ${deepThink ? 'enabled' : 'disabled'} / model=$model');
  } else {
    logp(
        '🧠 DeepSeek 思考开关: ${deepThink ? 'enabled' : 'disabled'} / model=$model');
  }
  final dbMediaParts = <Map<String, dynamic>>[];
  // 视频统一由 doubao_video_ark 处理：整片直传方舟 TOS（≤2GB），
  // 不切片、不分段、不降帧、不重试 —— 模型直接看完整视频。
  // 切片 + 逐段理解可能持续几分钟到几十分钟，而本机 HttpServer 的
  // idleTimeout 是 120 秒：流式模式下若等到主函数末尾才建立 SSE，
  // 等待期间连接会被掐断。因此「流式 + 含视频」时把媒体准备挪到 SSE 建连之后
  // （SSE 自带 15 秒心跳负责保活）。
  final deferVideoPrepare =
      useDoubao && stream && !longTextMode && fileCtx.videoFileIds.isNotEmpty;
  if (useDoubao && fileCtx.hasMedia) {
    for (final id in fileCtx.imageFileIds) {
      final b64 = dsFileToBase64(id);
      if (b64.error == null && b64.b64.isNotEmpty) {
        dbMediaParts.add(dbImagePart(b64.mime, b64.b64));
        continue;
      }
      // >32MiB 等读不动的图片：压成 JPEG 再送，别让模型“看不见图”。
      final fit = await dsLoadImageBytesFit(id, maxBytes: 24 * 1024 * 1024);
      if (fit != null && fit.isNotEmpty) {
        final meta = getDsFileMeta(id);
        final mime = meta == null ? 'image/jpeg' : dsImageMimeOf(meta, fit);
        dbMediaParts.add(dbImagePart(mime, base64Encode(fit)));
        logp('🖼️ 大图已压缩后发送给豆包（${fit.length} 字节）');
      } else {
        logp('⚠️ 图片读取失败（不发送给豆包）: ${b64.error}');
      }
    }
    for (final id in fileCtx.audioFileIds) {
      final meta = getDsFileMeta(id);
      if (meta == null) continue;
      final absPath = '$DSFilesBlobDir/${meta.relPath}';
      if (!File(absPath).existsSync()) continue;
      final raw = dsReadPlainFileBytes(absPath);
      if (raw.length > 40 * 1024 * 1024) {
        await dsJSONErr(
            res, 400, dbLocalized(mediaLang, 'audioTooLarge', [meta.name]));
        return;
      }
      final prepared = await dbPrepareAudioForArk(raw, meta.name);
      dbMediaParts
          .add(dbAudioPart(prepared.format, base64Encode(prepared.bytes)));
      logp('🎧 将音频直接发送给豆包语音理解: ${meta.name} (${prepared.format})');
    }
    // 视频：不再 readAsBytesSync + base64（2GB 走那条路必然 OOM）。
    // 现在交给 doubao_video_ark：整片直传 TOS 走 file_id，
    // 不切片、不分段，失败如实抛出，不降级改写。
    if (!deferVideoPrepare) {
      try {
        final vid = await dbVideoContentForChat(
          videoFileIds: fileCtx.videoFileIds,
          model: model,
          apiKey: callKey,
        );
        dbMediaParts.addAll(vid.parts);
        if (vid.text.isNotEmpty) {
          // 大视频：分段理解结果以文本形式并入用户提示词
          userPrompt = '$userPrompt\n\n${vid.text}';
          logp('🧾 把视频分段理解结果合并到提示词（${runeLen(vid.text)} 字）');
        }
        // ★ 与流式一致：视频真的送出时注入穷举式输出规范，
        //   否则模型只回答用户那一句话，细节必然缺失。
        if ((vid.parts.isNotEmpty || vid.text.isNotEmpty) &&
            dbVideoArkConfig().promptEnabled) {
          // 与流式分支同一套判定：有视频帧 → 时间轴穷举规范；
          // 只有逐段转写文本 → 原样交付规范（禁止二次概括）。
          final contract = vid.parts.isNotEmpty
              ? dbVideoUnderstandPrompt(mediaLang)
              : dbVideoTranscriptPrompt(mediaLang);
          userPrompt = '$userPrompt\n\n$contract';
          logp('🎯 已注入视频输出规范'
              '（${vid.parts.isNotEmpty ? '时间轴穷举' : '转写原样交付'}）');
        }
      } on DbVideoArkException catch (e) {
        logp('❌ 视频准备失败: ${e.message}');
        await dsJSONErr(res, 400, e.message);
        return;
      }
    } else {
      logp('🎬 ${fileCtx.videoFileIds.length} 个视频将在 SSE 连接后 '
          '分割并准备');
    }
    // ★ 2026-11-25 修复：工具模式与思考必须并存。
    //   旧实现只要“媒体输入 + 工具模式”就强制 thinking:disabled，
    //   用户开启深度思考后仍看不到任何思考链；现在两者正交，
    //   工具模式只影响 tools，深度思考只影响 thinking。
    //   ★ 不再在这里重建 dbExtraBody：上面的 deepThink 分支已经写入
    //   thinking + reasoning_effort，这里若只写 thinking 会把 effort 丢掉。
    logp('🧠 媒体/工具思考状态: ${deepThink ? 'enabled' : 'disabled'}'
        '，保留 reasoning_effort=${dbExtraBody['reasoning_effort'] ?? '未设置'}');
  }
  // 超级智能搜索已在上方按维度完成；这里不再附加另一套原生搜索，
  // 避免一次用户请求重复检索、重复计费。工具模式仍可继续 fetch 网页正文。
  if (doubaoSearchHandled) {
    logp('🌐 豆包搜索 Global 已接管本轮检索（不附加 web_search_options）');
  }

  // DeepSeek 通道不具备音视频理解能力，如实告知而不是假装已读
  if (!useDoubao &&
      (fileCtx.audioFileIds.isNotEmpty || fileCtx.videoFileIds.isNotEmpty)) {
    final names = <String>[
      ...fileCtx.audioFileIds.map((id) => getDsFileMeta(id)?.name ?? id),
      ...fileCtx.videoFileIds.map((id) => getDsFileMeta(id)?.name ?? id),
    ];
    logp('⚠️ DeepSeek 通道不支持音频、视频理解: ${names.join('、')}');
    userPrompt +=
        '\n\n' + dbLocalized(mediaLang, 'noMediaNote', [names.join('、')]);
  }

  // 跨会话引用
  final refs = resolveCrossSessionRefs(userPrompt, sessionID);
  if (refs.injected) userPrompt = refs.rewritten;

  // ★ 维度隔离：只把"同一维度"的历史传给模型。
  //   豆包(dim=db) 与 DeepSeek(dim=ds) 完全不看彼此的消息。
  // ★ chatDim 已在本函数开头（useDoubao 之后）确定
  logp('🧭 送信维度=$chatDim (model=$model)');
  var history = getDsMessages(sessionID, dim: chatDim);
  // ★ 抖音百科前缀是独立检索：不带任何历史。
  //   否则正文被前缀剥离后只剩短词（如「脚本」），模型会把它当成旧任务
  //   （人设卡 / 剧本）的续写，百科结果完全进不了答案。
  history = dbIntent.forced
      ? pickWikiHistoryWindow(history)
      : pickHistoryWindow(history);

  final apiMessages = <Map<String, dynamic>>[];
  // i18n：注入与 UI 语言一致的语言固定提示词
  final uiLang = dsRequestLang(req, body);
  final sysParts = <String>[];
  sysParts.add(dsLangSystemPrompt(uiLang));
  // 设备工具与知识工具分开：只有本次真的下发了设备工具，
  // 才在提示词里宣称它们可用，否则会诱导模型输出无效的函数调用文本。
  sysParts.add(knowledgeSystemPromptForChat(uiLang, useTools));
  final autoKnowledge = knowledgeContextForQuery(content, lang: uiLang);
  if (autoKnowledge.isNotEmpty) sysParts.add(autoKnowledge);
  // ★ 前缀被剥离后，必须把「用户确实用了抖音百科前缀」告诉模型。
  //   否则模型只看到 body 里的「QQ」，就会回答“你只发了 QQ 两个字”，
  //   既不知道用户要求百科检索，也会误判意图。
  // ★★ 非豆包通道的「前缀必触发」兜底：后端代替模型真的去检索。
  //   旧实现只往 system 里写一句「必须使用当前通道的联网搜索」，
  //   而 DeepSeek 官方接口本身没有联网能力 → 模型只能凭记忆回答，
  //   表现就是「用户发了『抖音百科：苹果』，模型回你只发了苹果」。
  //   现在前缀一旦命中，后端先用豆包搜索把结果取回来，作为知识上下文注入，
  //   并同步下发可交互卡片；没有 Key 时也明确说明，绝不让模型假装没收到前缀。
  final List<Map<String, dynamic>> dsPreSources = <Map<String, dynamic>>[];
  if (dbIntent.forced) {
    final rule = useDoubao
        ? dbIntentSystemRule(dbIntent, uiLang)
        : dbIntentFallbackSearchRule(dbIntent, uiLang);
    if (rule.isNotEmpty) sysParts.add(rule);
    if (!useDoubao && !superSearchHandled) {
      final sCfg = getDbConfig();
      final sKey = sCfg.doubaoSearchApiKey.trim();
      if (sKey.isEmpty) {
        sysParts.add('【检索结果 · 不可用】当前模型通道未配置搜索 Key，无法真正联网检索。'
            '必须如实告知用户：本次未能检索（当前通道不支持百科插件），'
            '建议切换到豆包模式重试；禁止编造内容，禁止说用户没有写前缀。');
        logp('⚠️ 非豆包通道前缀命中，但未配置搜索 Key');
      } else {
        try {
          final sr = await dbGlobalSearch(
            apiKey: sKey,
            query: contextualSearchQuery,
            docCount: 8,
          );
          if (sr.ok) {
            sysParts.add(dbSearchContext(sr));
            for (final d in sr.docs.take(8)) {
              final imgs = d.images;
              dsPreSources.add(<String, dynamic>{
                'title': d.title.isEmpty ? d.url : d.title,
                'url': d.url,
                'snippet': d.text.length > 600
                    ? '${d.text.substring(0, 600)}…'
                    : d.text,
                'source': d.host,
                'plugin': 'douyin',
                'kind': 'plugin_result',
                'image': imgs.isEmpty ? '' : imgs.first,
                'images': imgs,
              });
            }
            logp('📚 非豆包通道前缀检索成功: ${sr.docs.length}/${sr.total} 条，'
                '图片 ${dsPreSources.where((e) => (e['image'] as String).isNotEmpty).length} 张');
          } else {
            sysParts.add('【检索结果 · 失败】${sr.error}。'
                '必须如实告知用户本次检索失败及原因，禁止编造内容，'
                '禁止说用户没有写前缀。');
            logp('⚠️ 非豆包通道前缀检索失败: ${sr.error}');
          }
        } catch (e) {
          sysParts.add('【检索结果 · 异常】检索过程出错：$e。'
              '必须如实告知用户，禁止编造内容，禁止说用户没有写前缀。');
          logp('⚠️ 非豆包通道前缀检索异常: $e');
        }
      }
    }
  }
  if (deepThink) {
    sysParts.add('你能进行深入的多步推理。请充分展示思考过程。');
  }
  if (longTextMode) {
    sysParts.add('你是擅长长文写作的专业作家。不要加任何前言或总结，直接输出完成的长文。');
  }
  // ★ 显式插件按钮（墨迹天气 / 头条图文）：强制模型真的调用插件 + Markdown 结构化输出。
  //   工具模式在这条请求里恒为 OFF，因此这里只做「信源使用」与「输出格式」约束。
  if (!dbIntent.forced && explicitPlugin == 'moji') {
    sysParts.add('【插件强制指令 · 墨迹天气】本次回答必须基于「墨迹天气」联网内容插件返回的真实数据。'
        '禁止凭记忆编造天气。请给出：当前实况（天气现象、气温、体感、湿度、风力风向）、'
        '未来 24 小时趋势、以及出行/穿衣建议。信息不足时明确说明，不要虚构。');
  } else if (!dbIntent.forced && explicitPlugin == 'toutiao') {
    sysParts.add('【插件强制指令 · 头条图文】本次回答必须基于「头条图文」联网内容插件返回的真实图文内容，'
        '禁止编造新闻事实。请严格按 Markdown 结构输出：# 标题、## 要点速览（无序列表）、'
        '## 正文综述（分段，可用 **加粗** 强调关键信息）、## 信息来源（列表附链接）。'
        '代码 / 命令 / 数据片段必须放进 ``` 围栏代码块，长内容可用 '
        '<details><summary>展开查看</summary>…</details> 折叠，绝不直接裸露 Markdown 标记。');
  }

  if (fileCtx.imageFileIds.isNotEmpty) {
    // 真机复盘：模型只拿到文字描述时，会回「我没有图片 URL / Base64」直接放弃
    // 以图搜图。这里明确告知：本轮上传的原图已绑定在服务端，web_search
    // 只要声明 search_type=visual，系统会自动把原图送出去检索。
    // ★ 2026-12-28：上传图片即无条件图搜图，判定后系统已自动完成检索，
    //   把提示语改成“结果已附上、直接作答”，避免再让模型重复调 web_search。
    sysParts.add(imageSearchInjected
        ? '【本轮附带图片】用户本轮上传了 ${fileCtx.imageFileIds.length} 张图片，'
            '系统已自动完成以图搜图，真实检索结果附在用户消息中。'
            '请直接基于这些结果作答；禁止声称“没有图片 URL/Base64”“只有文字描述”，'
            '禁止用 fetch 抓网页来找图。'
        : '【本轮附带图片】用户本轮上传了 ${fileCtx.imageFileIds.length} 张图片。'
            '需要以图搜图 / 找相似 / 找同款 / 查图片出处时，直接调用 '
            'web_search(search_type=visual)，image_url 与 image_base64 都留空即可——'
            '系统会自动使用本轮上传的原图。禁止声称“没有图片 URL/Base64”“只有文字描述”'
            '而放弃图搜图。');
  }
  sysParts.addAll(injected);
  final cp = renderActiveCosplayPersona();
  if (cp.isNotEmpty) {
    if (dbIntent.forced) {
      // 抖音百科前缀优先级高于角色扮演：本次不注入人设，
      // 避免百科检索结果被角色口吻 / 旧人设卡改写。
      logp('🎭 抖音百科检索优先：本次不注入角色扮演人设');
    } else {
      sysParts.add(cp);
    }
  } else {
    // 开关关闭只停止注入，历史里的人设卡仍会被模型模仿；
    // 这里显式声明「角色扮演已关闭」，禁止代入角色。
    sysParts.add(cosplayDisabledSystemRule(uiLang));
  }
  if (sysParts.isNotEmpty) {
    apiMessages.add({'role': 'system', 'content': sysParts.join('\n')});
  }
  for (final m in history) {
    if (m.role == 'user' || m.role == 'assistant' || m.role == 'system') {
      apiMessages.add({'role': m.role, 'content': m.content});
    }
  }
  if (refs.injected) {
    for (final snap in refs.snapshots) {
      apiMessages.add({'role': 'user', 'content': snap});
    }
  }
  if (deferVideoPrepare) {
    // 含视频的流式请求：本条 user message 由 handleDsChatSendStream 在
    // SSE 建连、且视频 file_id 准备好之后追加（避免 120 秒空闲断连）。
    logp('⏸️ 带视频的请求: 把 user 消息的追加委托给 SSE 侧');
  } else if (dbMediaParts.isNotEmpty) {
    apiMessages.add({
      'role': 'user',
      'content': <Map<String, dynamic>>[
        {'type': 'text', 'text': userPrompt},
        ...dbMediaParts,
      ],
    });
  } else if (dsImageParts.isNotEmpty) {
    // DeepSeek 通道：原图以 image_url 片段直送（模型自己看图，不是转述文本）。
    apiMessages.add({
      'role': 'user',
      'content': <Map<String, dynamic>>[
        {'type': 'text', 'text': userPrompt},
        ...dsImageParts,
      ],
    });
  } else {
    apiMessages.add({'role': 'user', 'content': userPrompt});
  }

  // 工具模式与普通模式共用同一条前缀强制规则：
  // 前缀已从正文剥离，必须在工具模式的系统提示词里明确告诉模型，
  // 否则会出现「用户发了『抖音百科：』，模型却回答没有前缀」的严重误判。
  final toolIntentRule = dbIntent.forced
      ? (useDoubao
          ? dbIntentSystemRule(dbIntent, uiLang)
          : dbIntentFallbackSearchRule(dbIntent, uiLang))
      : '';

  // ============ 流式分支 ============
  if (stream) {
    logp('🌊 流式分支: model=$model, tools=$useTools, longText=$longTextMode, maxTokens=$maxTokens, dim=$chatDim');
    try {
      await handleDsChatSendStream(req, callKey, model, apiMessages, maxTokens,
          temperature, rounds, sessionID, content, fileIDs, useTools,
          webSearch: effectiveWebSearch,
          searchPrehandled: superSearchHandled,
          route: route,
          apiUrl: callUrl,
          extraBody: dbExtraBody,
          lang: uiLang,
          dim: chatDim,
          forcedSources: forcedSources,
          displayContent: displayContent,
          userPrompt: deferVideoPrepare ? userPrompt : '',
          intentRule: toolIntentRule,
          deepThink: deepThink,
          reasoningLevel: level,
          mediaParts: dbMediaParts,
          preSources: dsPreSources,
          pendingVideoIds:
              deferVideoPrepare ? fileCtx.videoFileIds : const <String>[]);
    } catch (e) {
      // ★ 兜底：任何未捕获异常都不能让后台任务一直停在 running，
      //   否则 /api/ds-chat/job 会永久显示「生成中」，同一会话也发不了新消息。
      ChatJobs.finishActive(sessionID, chatDim,
          status: 'error', error: dbErrText(e));
      rethrow;
    }
    return;
  }

  // ============ 工具模式（非流式） ============
  if (useTools) {
    logp('🔧 启用工具模式，开始多轮 function calling（最多 $DS_TOOL_MAX_ITERATIONS 轮）');
    final usageAcc = DsUsageAcc();
    final agentMsgs = <Map<String, dynamic>>[
      {
        'role': 'system',
        'content': dbToolSystemPromptFor(
          model,
          callUrl,
          uiLang,
          intentRule: toolIntentRule,
        )
      },
      ...apiMessages,
    ];
    // 非流式工具模式同样不能吞掉非豆包前缀：先检索，再交给模型。
    if (!superSearchHandled &&
        forcedSources.isNotEmpty &&
        callUrl == DS_API_URL) {
      try {
        final prefixCtx = await buildWebSearchContext(contextualSearchQuery);
        if (prefixCtx.trim().isNotEmpty) {
          logp('🌐 非豆包前缀（非流式）：已先执行联网检索，结果注入工具模式上下文');
          agentMsgs.add({
            'role': 'system',
            'content': '【强制联网检索结果（当前通道，不是抖音百科插件）】\n'
                '$prefixCtx'
          });
        } else {
          logp('⚠️ 非豆包前缀（非流式）：联网检索无结果，将要求模型如实说明');
        }
      } catch (e) {
        logp('⚠️ 非豆包前缀（非流式）：预检索失败，交给工具模式继续尝试: $e');
      }
    }
    ToolStreamOutcome outcome;
    try {
      outcome = await callDsWithTools(callKey, model, agentMsgs, maxTokens,
          temperature, dbToolMaxIterFor(model, callUrl, rounds), usageAcc,
          apiUrl: callUrl,
          extraBody: dbExtraBody,
          allowSearchTools: effectiveWebSearch);
    } catch (e) {
      await dsJSONErr(res, 500, '工具调用失败: $e');
      return;
    }

    final now = DateTime.now();
    final savedContent = savedUserText.isEmpty ? '[工具模式]' : savedUserText;
    final userMsg = DsMessage(
      id: 'dsm_${fmtStamp14(now)}_${randomHex(6)}',
      sessionId: sessionID,
      role: 'user',
      content: savedContent,
      createdAt: rfc3339(now),
      attachments: fileIDs.join(','),
    );
    userMsg.dim = dsDimOf(model, chatDim);
    appendDsMessage(userMsg);

    var fullReasoning = outcome.reasoning;
    if (outcome.toolLogs.isNotEmpty) {
      fullReasoning =
          '【工具调用记录】\n${outcome.toolLogs.join('\n\n───────────────\n\n')}';
      if (outcome.reasoning.isNotEmpty) {
        fullReasoning += '\n\n【模型的思考过程】\n${outcome.reasoning}';
      }
    }

    final aiMsg = DsMessage(
      id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
      sessionId: sessionID,
      role: 'assistant',
      content: outcome.content,
      createdAt: rfc3339(DateTime.now()),
      reasoning: fullReasoning,
      // 豆包额度无法从方舟精确取得，故不落库 usage，避免误导
      usage: usageAcc.snapshot(),
    );
    aiMsg.dim = dsDimOf(model, chatDim);
    appendDsMessage(aiMsg);

    final sess = getDsSession(sessionID);
    var title = dsDefaultSessionTitle;
    if (sess != null) {
      title = sess.title;
      if (title.isEmpty || title == dsDefaultSessionTitle) {
        final runes = savedUserText.runes.toList();
        if (runes.length > 18) {
          title = '${String.fromCharCodes(runes.sublist(0, 18))}…';
        } else if (runes.isNotEmpty) {
          title = savedUserText;
        }
      }
    }
    updateDsSession(sessionID, title, rfc3339(DateTime.now()));

    await dsJSONOk(res, 200, {
      'success': true,
      'userMessage': userMsg.toJson(),
      'aiMessage': aiMsg.toJson(),
      'title': title,
      'charCount': runeLen(outcome.content),
      'model': model,
      'modelRoute': route.toJson(),
      'toolLogs': outcome.toolLogs,
      'toolRounds': outcome.toolLogs.length,
      'usage': aiMsg.usage?.toJson(),
    });
    return;
  }

  // ============ 非流式兜底 ============
  // 豆包联网内容插件（抖音百科等）在非流式路径同样生效：
  // Responses API 本身仍是流式，这里把增量累积成完整文本后返回。
  final usageAcc = DsUsageAcc();
  String reply;
  String reasoning;
  final wikiSrcFallback =
      useDoubao ? dbEffectiveSources(forcedSources) : const <String>[];
  final wikiOkFallback = effectiveWebSearch &&
      wikiSrcFallback.isNotEmpty &&
      fileCtx.videoFileIds.isEmpty &&
      dbWikiMediaSupported(dbMediaParts);
  try {
    if (wikiOkFallback) {
      final rb = StringBuffer();
      final cb = StringBuffer();
      await callDbWikiResponsesStream(
        callKey,
        model,
        apiMessages,
        maxTokens,
        wikiSrcFallback,
        (s) => rb.write(s),
        (s) => cb.write(s),
        usageAcc: usageAcc,
        baseUrl: dbBaseUrl(null),
        extraBody: dbResponsesThinkingBody(
          model,
          deepThink: deepThink,
          level: level,
        ),
        mediaParts: dbMediaParts,
        // 已在主流程预检索时只保留工具能力，不强制第 0 轮再搜一次。
        forceSearch:
            (webSearch || forcedSources.isNotEmpty) && !superSearchHandled,
      );
      reply = cb.toString();
      reasoning = rb.toString();
    } else if (dbVideoMessagesNeedResponses(model, apiMessages)) {
      final rb = StringBuffer();
      final cb = StringBuffer();
      await callDbVideoResponsesStream(
        callKey,
        model,
        apiMessages,
        maxTokens,
        (s) => rb.write(s),
        (s) => cb.write(s),
        usageAcc,
      );
      reply = cb.toString();
      reasoning = rb.toString();
    } else {
      final r = await callDsMultiRound(callKey, model, apiMessages, maxTokens,
          temperature, rounds, null, usageAcc,
          apiUrl: callUrl, extraBody: dbExtraBody);
      reply = r.content;
      reasoning = r.reasoning;
    }
  } catch (e) {
    // 连接层失败（代理失效 / DNS 抖动）单独提示：此时消息并未送达模型，
    // 直接抛原始 SocketException 会让用户误以为账户或产品坏了。
    if (dbIsConnectFailure(e)) {
      logp('❌ 网络连接失败（已尝试直连重试）: $e');
      await dsJSONErr(res, 502, dbLocalized(uiLang, 'netConnFail'));
      return;
    }
    await dsJSONErr(res, 500, 'API 调用失败: $e');
    return;
  }

  final now = DateTime.now();
  final savedContent = savedUserText.isEmpty ? '[已上传文件]' : savedUserText;
  final userMsg = DsMessage(
    id: 'dsm_${fmtStamp14(now)}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'user',
    content: savedContent,
    createdAt: rfc3339(now),
    attachments: fileIDs.join(','),
  );
  userMsg.dim = dsDimOf(model, chatDim);
  appendDsMessage(userMsg);

  final aiMsg = DsMessage(
    id: 'dsm_${fmtStamp14(DateTime.now())}_${randomHex(6)}',
    sessionId: sessionID,
    role: 'assistant',
    content: reply,
    createdAt: rfc3339(DateTime.now()),
    reasoning: reasoning,
    usage: usageAcc.snapshot(),
  );
  aiMsg.dim = dsDimOf(model, chatDim);
  appendDsMessage(aiMsg);

  final sess = getDsSession(sessionID);
  var title = dsDefaultSessionTitle;
  if (sess != null) {
    title = sess.title;
    if (title.isEmpty || title == dsDefaultSessionTitle) {
      final runes = savedUserText.runes.toList();
      if (runes.isEmpty) {
        title = '[文件对话]';
      } else if (runes.length > 18) {
        title = '${String.fromCharCodes(runes.sublist(0, 18))}…';
      } else {
        title = savedUserText;
      }
    }
  }
  updateDsSession(sessionID, title, rfc3339(DateTime.now()));

  await dsJSONOk(res, 200, {
    'success': true,
    'userMessage': userMsg.toJson(),
    'aiMessage': aiMsg.toJson(),
    'title': title,
    'level': level,
    'rounds': rounds,
    'maxTokens': maxTokens,
    'charCount': runeLen(reply),
    'model': model,
    'modelRoute': route.toJson(),
    'usage': aiMsg.usage?.toJson(),
  });
}
