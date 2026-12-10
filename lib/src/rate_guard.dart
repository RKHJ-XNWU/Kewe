// 429 限流护栏：把限流在内部吸收，调用方永远拿不到 429 响应。
//
// 职责单一，不承载任何业务逻辑：
//   1. 判定 429
//   2. 计算等待（优先 Retry-After，其次指数退避）
//   3. 执行重发（复用同一个 send 闭包，请求体不做任何改动）
//   4. 维护全局冷却与最小间隔
//
// 明确不做的事：不切换模型、不改请求参数、不吞掉非 429 异常。

import 'dart:async';
import 'dart:io';
import 'dart:math';

/// 重试预算耗尽后抛出。文案刻意不含 429 字样。
class DsRateLimitExhausted implements Exception {
  final int waitedMs;
  final int attempts;
  DsRateLimitExhausted(this.waitedMs, this.attempts);

  @override
  String toString() {
    final s = (waitedMs / 1000).round();
    return '上游持续限流，已等待 $s 秒、重试 $attempts 次仍未通过';
  }
}

/// 单次等待硬上限 120 秒。
const int kDsRateMaxSingleWaitMs = 120000;

/// 退避封顶 30 秒。
const int kDsRateBackoffCapMs = 30000;

/// 发生 429 后的冷却期 20 秒。
const int kDsRateCooldownMs = 20000;

/// 冷却期内相邻请求的最小间隔 800 毫秒。
const int kDsRateMinSpacingMs = 800;

/// 单次请求总等待预算，默认 900 秒，可用环境变量覆盖。
int get dsRateBudgetMs {
  final raw = Platform.environment['DS_RATE_MAX_WAIT_SEC'];
  final v = int.tryParse((raw ?? '').trim());
  if (v == null || v <= 0) return 900000;
  return v * 1000;
}

DateTime? _cooldownUntil;
DateTime? _lastGateAt;

/// 全链路共享的冷却状态。命中 429 即进入冷却。
void dsRateMarkLimited() {
  _cooldownUntil = DateTime.now().add(const Duration(milliseconds: kDsRateCooldownMs));
}

/// 当前是否处于冷却期。
bool get dsRateInCooldown {
  final u = _cooldownUntil;
  return u != null && DateTime.now().isBefore(u);
}

/// 请求发出前的节流闸门。非冷却期零延迟。
Future<void> dsRateGate() async {
  final now = DateTime.now();
  final last = _lastGateAt;
  if (dsRateInCooldown && last != null) {
    final elapsed = now.difference(last).inMilliseconds;
    if (elapsed < kDsRateMinSpacingMs) {
      await Future.delayed(
          Duration(milliseconds: kDsRateMinSpacingMs - elapsed));
    }
  }
  _lastGateAt = DateTime.now();
}

/// 指数退避：1s → 2s → 4s → 8s → 16s，第 6 次起封顶 30s。
int dsRateBackoffMs(int attempt) {
  if (attempt <= 0) return 1000;
  if (attempt >= 6) return kDsRateBackoffCapMs;
  return 1000 << (attempt - 1);
}

/// 解析 Retry-After。支持纯秒数与 HTTP-date 两种格式。
/// 解析失败返回 null（调用方退回退避），不抛异常。
int? dsRateParseRetryAfter(String? raw) {
  if (raw == null) return null;
  final s = raw.trim();
  if (s.isEmpty) return null;
  final secs = int.tryParse(s);
  if (secs != null) {
    if (secs < 0) return null;
    final ms = secs * 1000;
    return ms > kDsRateMaxSingleWaitMs ? kDsRateMaxSingleWaitMs : ms;
  }
  try {
    final at = HttpDate.parse(s);
    final ms = at.difference(DateTime.now()).inMilliseconds;
    if (ms <= 0) return 0;
    return ms > kDsRateMaxSingleWaitMs ? kDsRateMaxSingleWaitMs : ms;
  } catch (_) {
    return null;
  }
}

final Random _rnd = Random();

/// 丢弃响应体，避免连接池被挂起的连接占满。
Future<void> _drain(HttpClientResponse resp) async {
  try {
    await resp.fold<List<int>>([], (a, b) => a..addAll(b));
  } catch (_) {
    // 丢弃阶段失败不影响重试语义
  }
}

/// 护栏主体：执行 send，遇到 429 就等待后重发，直到拿到非 429 响应。
/// 预算耗尽时抛出 [DsRateLimitExhausted]。非 429 响应原样返回。
Future<HttpClientResponse> dsRateGuard(
  Future<HttpClientResponse> Function() send,
) async {
  var waitedMs = 0;
  var attempts = 0;
  final budget = dsRateBudgetMs;
  while (true) {
    await dsRateGate();
    final resp = await send();
    if (resp.statusCode != 429) return resp;
    attempts++;
    dsRateMarkLimited();
    var waitMs = dsRateParseRetryAfter(resp.headers.value('retry-after')) ??
        dsRateBackoffMs(attempts);
    if (waitMs > kDsRateMaxSingleWaitMs) waitMs = kDsRateMaxSingleWaitMs;
    final jitter = _rnd.nextInt(501);
    await _drain(resp);
    if (waitedMs + waitMs + jitter > budget) {
      throw DsRateLimitExhausted(waitedMs, attempts);
    }
    await Future.delayed(Duration(milliseconds: waitMs + jitter));
    waitedMs += waitMs + jitter;
  }
}

/// 仅供测试：清空全局冷却状态。
void dsRateResetForTest() {
  _cooldownUntil = null;
  _lastGateAt = null;
}
