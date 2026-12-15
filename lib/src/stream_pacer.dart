// ============================================================
// stream_pacer.dart —— 流式接收侧：突发积压检测 + 平滑分发
//
// 只负责「收到之后怎么分发给渲染层」，不参与请求构造。
// 请求参数 stream 恒为 true，不降级、不改模型、不改计费口径。
//
// 【2026-12-12 修复 · 关键】
//   旧实现在 emit() 内部 await Future.delayed(14ms) 来制造片间隔，
//   而 emit() 是被流式读循环 await 的 —— 于是每平滑一片就停读 14ms，
//   reader.read() 被人工延迟卡住，上游分片堆在 socket / HTTP 层，
//   等平滑结束时一次性涌进来。用户看到的就是「前端卡死很久，然后瞬间出一大段」。
//   更糟的是它形成正反馈：停读 → 堆积 → 判定为积压 → 继续平滑 → 继续停读。
//
//   现在把「接收」和「分发」彻底拆开：
//     · emit() 只做判定 + 入队，立即返回（Future 已完成），读循环永不阻塞
//     · 独立 Timer 按 tickMs 从队列切片下发，与 socket 读取解耦
//     · 队列非空期间，新帧一律入队（绝不插队直通），字符顺序恒定
//     · flush() 在流结束时同步发完残余，尾部不丢字
//
// 判定三类输入：
//   1. 正常流式帧 → 队列空时零延迟直通
//   2. 停滞后恢复（帧间隔 ≥ stallMs）→ 进入平滑
//   3. 批量包（单帧 ≥ burstChars）或窗口速率超限 → 进入平滑
// ============================================================

import 'dart:async';

/// 上游 429 拒绝（建连阶段或流式首帧前）。
///
/// 与普通 HTTP 错误分开，便于上层在日志里明确标记「这是限流，不是崩了」，
/// 同时保证不触发任何模型路由或非流式降级。
class DsRateLimitedException implements Exception {
  DsRateLimitedException(this.statusCode, this.detail);

  final int statusCode;
  final String detail;

  @override
  String toString() => '上游限流（HTTP $statusCode）：$detail';
}

/// 流式分发的节拍器（非阻塞）。
class DsStreamPacer {
  DsStreamPacer({
    this.stallMs = 2500,
    this.burstChars = 400,
    this.sliceChars = 24,
    this.tickMs = 14,
    this.burstBudgetMs = 1500,
    this.rateWindowMs = 200,
    this.rateMinCharsPerSec = 2600,
    this.rateMinChars = 320,
    this.onAlert,
  });

  /// 帧间隔达到该值即判定为「上游停顿过」，默认 2.5 秒。
  final int stallMs;

  /// 单帧字符数达到该值即判定为「批量包」。
  ///
  /// 旧值 80 字：DeepSeek / 方舟的正常思考分片经常 100–300 字一帧，
  /// 会被误判成批量包。正常流式的单帧上限实测可达数百字，故提到 400。
  final int burstChars;

  /// 平滑时每片的字符数。
  final int sliceChars;

  /// 平滑时每片之间的间隔毫秒数（由独立 Timer 控制，不阻塞读取）。
  final int tickMs;

  /// 单次连续抽干的总补时上限，用完即把剩余一次性放行。
  final int burstBudgetMs;

  /// 速率窗口毫秒数。
  final int rateWindowMs;

  /// 速率窗口内的字/秒 上限。
  ///
  /// 实测正常思考流 700–1050 字/秒（见 2026-12-11 23:10 日志：758 / 771 /
  /// 814 / 1006 / 1045 字/秒）。旧值 600 会把满屏正常推送全部判成积压，
  /// 单轮误报 99 次。现在提到 2600，留足两倍余量。
  final int rateMinCharsPerSec;

  /// 窗口内最小字数。低于该值不做速率判定，避免小样本算出虚高速率。
  ///
  /// 200ms 窗口内少于 320 字（相当于 <1600 字/秒）一律不判积压。
  /// 真实积压是「数百字在几十毫秒内到达」，必然超过这个量。
  final int rateMinChars;

  /// 告警回调：停顿恢复、批量包、超预算都会被上报，不静默。
  final void Function(String message)? onAlert;

  final Stopwatch _sw = Stopwatch()..start();

  int _lastArrivalMs = 0;
  int _lastGap = -1;
  bool _first = true;

  int _stallCount = 0;
  int _burstCount = 0;
  int _smoothChars = 0;
  int _smoothMs = 0;
  int _budgetExhausted = 0;
  int _floodCount = 0;

  /// 滑动窗口：(到达毫秒, 字符数)
  final List<(int, int)> _win = [];

  /// 待下发缓冲队列。持续涌入时不足一片的残余暂存在这里。
  String _pending = '';

  /// 抽干用的独立节拍器。
  Timer? _timer;
  void Function(String)? _sink;
  int _tickSpent = 0;

  /// 当前缓冲队列长度（供测试与诊断）。
  int get pendingChars => _pending.length;

  /// 是否正在抽干队列。
  bool get draining => _timer != null;

  int get stallCount => _stallCount;
  int get burstCount => _burstCount;
  int get smoothChars => _smoothChars;
  int get smoothMs => _smoothMs;
  int get budgetExhausted => _budgetExhausted;
  int get floodCount => _floodCount;

  /// 是否出现过积压特征（上游停顿 / 批量包 / 窗口涌入）。
  bool get throttled =>
      _stallCount > 0 ||
      _burstCount > 0 ||
      _floodCount > 0 ||
      _budgetExhausted > 0;

  /// 每收到一帧前调用，记录到达时刻并返回与上一帧的间隔毫秒数。
  /// 首帧返回 -1。
  int markArrival() {
    final now = _sw.elapsedMilliseconds;
    if (_first) {
      _first = false;
      _lastArrivalMs = now;
      _lastGap = -1;
      return -1;
    }
    final gap = now - _lastArrivalMs;
    _lastArrivalMs = now;
    _lastGap = gap;
    if (gap >= stallMs) {
      _stallCount++;
      onAlert?.call('⏸ 上游停顿 ${gap}ms 后恢复下发，按突发积压平滑下发（非限流）');
    }
    return gap;
  }

  /// 接收一段文本并决定如何下发。
  ///
  /// **本方法永不阻塞读取循环**：要么同步直通，要么入队后立即返回，
  /// 真正的分片节奏由独立 Timer 控制。
  Future<void> emit(String text, void Function(String) sink) {
    if (text.isEmpty) return Future<void>.value();

    final now = _sw.elapsedMilliseconds;
    final winChars = _windowChars(now, text.length);
    final span = _windowSpan(now);
    final ratePerSec = winChars * 1000 ~/ span;
    final stalled = _lastGap >= stallMs;
    final oversize = text.length >= burstChars;
    final flood = winChars >= rateMinChars && ratePerSec > rateMinCharsPerSec;
    final needSmooth = stalled || oversize || flood;

    // 1. 平稳帧且队列空闲：零延迟直通
    if (!needSmooth && _timer == null && _pending.isEmpty) {
      sink(text);
      return Future<void>.value();
    }

    // 2. 需要平滑，或队列里还有残余：一律入队，保证字符顺序不被插队打乱
    if (needSmooth && _timer == null && _pending.isEmpty) {
      if (oversize) {
        _burstCount++;
        onAlert?.call('📦 单帧 ${text.length} 字（阈值 $burstChars），'
            '判定为积压批量包，切片平滑下发');
      } else if (flood) {
        _floodCount++;
        onAlert?.call('🌊 ${span}ms 内累计 $winChars 字（$ratePerSec 字/秒，'
            '阈值 $rateMinCharsPerSec 字/秒），按突发积压切片平滑下发');
      }
    }

    _pending += text;
    _startTicker(sink);
    return Future<void>.value();
  }

  /// 启动（或复用）抽干节拍器。立即返回，不阻塞调用方。
  void _startTicker(void Function(String) sink) {
    if (_timer != null) return;
    _sink = sink;
    _tickSpent = 0;
    _timer = Timer.periodic(const Duration(milliseconds: 14), (t) {
      final s = _sink;
      if (s == null) {
        _stopTimer();
        return;
      }
      if (_pending.isEmpty) {
        _stopTimer();
        return;
      }
      // 补时预算用尽：剩余一次性放行，避免队列无限延后
      if (_tickSpent + tickMs > burstBudgetMs) {
        final rest = _pending;
        _pending = '';
        _budgetExhausted++;
        onAlert?.call('⚠️ 平滑预算 $burstBudgetMs ms 用尽，'
            '剩余 ${rest.length} 字一次性放行');
        _smoothChars += rest.length;
        _stopTimer();
        s(rest);
        return;
      }
      final n = _pending.length >= sliceChars ? sliceChars : _pending.length;
      final chunk = _pending.substring(0, n);
      _pending = _pending.substring(n);
      _smoothChars += n;
      _tickSpent += tickMs;
      _smoothMs += tickMs;
      s(chunk);
      if (_pending.isEmpty) _stopTimer();
    });
  }

  void _stopTimer() {
    _timer?.cancel();
    _timer = null;
    _sink = null;
    _tickSpent = 0;
  }

  /// 把缓冲队列里剩余字符全部同步发出，并停止节拍器。
  ///
  /// 必须在流结束时调用一次，否则尾部字符会丢。
  void flush(void Function(String) sink) {
    _stopTimer();
    if (_pending.isEmpty) return;
    final rest = _pending;
    _pending = '';
    _smoothChars += rest.length;
    sink(rest);
  }

  /// 把本帧字符数计入滑动窗口，剔除过期项后返回窗口内总字符数。
  int _windowChars(int now, int add) {
    _win.add((now, add));
    while (_win.isNotEmpty && now - _win.first.$1 > rateWindowMs) {
      _win.removeAt(0);
    }
    var sum = 0;
    for (final e in _win) {
      sum += e.$2;
    }
    return sum;
  }

  /// 窗口的时间跨度毫秒数（首项到当前），最小 1ms 防除零。
  int _windowSpan(int now) {
    if (_win.isEmpty) return 1;
    final span = now - _win.first.$1;
    return span < 1 ? 1 : span;
  }

  /// 一行摘要，供调用方在流结束时打日志。
  String summary() {
    if (!throttled) return '正常流式，无积压特征';
    return '积压特征: 停顿 $_stallCount 次 / 批量包 $_burstCount 次 / '
        '窗口涌入 $_floodCount 次 / 平滑 $_smoothChars 字 '
        '累计补时 ${_smoothMs}ms / 预算耗尽 $_budgetExhausted 次';
  }
}
