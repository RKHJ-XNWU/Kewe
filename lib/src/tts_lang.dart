// ============================================================
// tts_lang.dart —— TTS 语言分段 / 语言判定 / 音色映射（唯一真源）
//
// 本文件为三个已确认 bug 的修复核心：
//   bug1 日语被读成中文：
//        旧实现只有「首个命中的脚本决定整段语言」，纯汉字日语（無假名）
//        直接落到 zh；含假名的句子在混排句里也会被整句判成中文。
//        修复：字符脚本 + 加权特征（假名 / 日语标点 / 日语高频汉字词）
//              + 汉字段的「直接相邻假名」上下文归属。
//   bug2 漏读：
//        旧实现逐块合成时，任一块失败就整段丢弃（或静默跳过）。
//        修复：本文件只做「有序、无丢字」的分段，调用方逐段串行消费，
//              每段只被消费一次，段边界不会吞字（中性字符归入相邻段）。
//   bug3 英文段吞中文：
//        旧实现按整句一个语言，英文单词后紧跟的中文也被英文音色读。
//        修复：字符级脚本边界切分，英文段遇到汉字 / 假名立即结束；
//              中文段遇到连续拉丁单词切出英文段，标点后立即切回。
//
// 约束：本文件不引入任何第三方依赖，也不 import 项目内其他文件，
//       以避免 chat_handlers / doubao 之间出现循环依赖。
// ============================================================

/// 文字脚本分类。neutral 表示空白、数字、标点、emoji、符号等中性字符，
/// 它们不单独决定语言，只会被并入相邻段（保证不吞字、不单独成段）。
enum TtsScript { neutral, han, kana, hangul, cyrillic, latin }

/// 有序朗读段。[lang] 只由本段自身内容 + 段边界决定，绝不由整段首个语言决定。
class TtsSegment {
  final String text;
  final String lang;

  const TtsSegment(this.text, this.lang);

  int get length => text.length;

  @override
  String toString() => 'TtsSegment($lang: "$text")';
}

// ------------------------------------------------------------
// 字符脚本判定
// ------------------------------------------------------------
TtsScript ttsScriptOfRune(int r) {
  // 全角 ASCII（！-～）先折叠成半角，避免「ＡＢＣ」「１２３」被当成中性字符
  if (r >= 0xFF01 && r <= 0xFF5E) r -= 0xFEE0;

  // 假名（含半角片假名 / 假名扩展）：日语的决定性特征
  if (r >= 0x3040 && r <= 0x309F) return TtsScript.kana;
  if (r >= 0x30A0 && r <= 0x30FF) return TtsScript.kana;
  if (r >= 0x31F0 && r <= 0x31FF) return TtsScript.kana;
  if (r >= 0xFF66 && r <= 0xFF9D) return TtsScript.kana;

  // 汉字（CJK 统一表意文字 / 扩展 A / 兼容表意 / 扩展 B 起）
  if (r >= 0x3400 && r <= 0x4DBF) return TtsScript.han;
  if (r >= 0x4E00 && r <= 0x9FFF) return TtsScript.han;
  if (r >= 0xF900 && r <= 0xFAFF) return TtsScript.han;
  if (r >= 0x20000 && r <= 0x2A6DF) return TtsScript.han;

  // 谚文
  if (r >= 0xAC00 && r <= 0xD7AF) return TtsScript.hangul;
  if (r >= 0x1100 && r <= 0x11FF) return TtsScript.hangul;
  if (r >= 0x3130 && r <= 0x318F) return TtsScript.hangul;

  // 西里尔
  if (r >= 0x0400 && r <= 0x04FF) return TtsScript.cyrillic;
  if (r >= 0x0500 && r <= 0x052F) return TtsScript.cyrillic;

  // 拉丁（含扩展 A/B 与拉丁补充，café / peut-être / über 等）
  if (r >= 0x41 && r <= 0x5A) return TtsScript.latin;
  if (r >= 0x61 && r <= 0x7A) return TtsScript.latin;
  if (r >= 0x00C0 && r <= 0x024F) return TtsScript.latin;
  if (r >= 0x1E00 && r <= 0x1EFF) return TtsScript.latin;

  return TtsScript.neutral;
}

// ------------------------------------------------------------
// 语言特征字典
// ------------------------------------------------------------
/// 中文强标记：这些字基本只出现在简体中文里（日语里对应的繁体/和字不同形），
/// 用来把「汉字段」判成中文。刻意避开 天/日/和/在/得/着 等在日语里也常用的字。
const String _zhMarkChars = '是这那们吗呢吧过说得么请咋啥怎嘛很没让给了你他她它们'
    '个些种样时实现问题东为应该我你的';

/// 日语汉字特征词：不含假名但明显是日语的文本（東京株式市場 / 日本語能力試験 等）。
/// 命中且没有中文强标记时，才把汉字段判为日语。
///
/// ★ 绝不能收录「日本」「料理」「学校」「新聞」「無理」这类**日中同形**词：
///   「去日本旅游」「日本料理」「学校」在简体中文里完全正常，
///   一旦命中就会被中文音色读成日语 nihon（用户明确报过的 bug）。
///   只保留简体中文不会使用的写法。
const List<String> _jaMarkWords = <String>[
  '東京', '大阪', '京都', '北海道', '沖縄', '日本語', '会社', '株式',
  '電車', '新幹線', '駅', '様', '時間', '午前', '午後', '昨日', '明日',
  '案内', '確認', '電話', '番号', '無料', '有料', '割引', '販売', '購入',
  '商品', '注文', '予約', '受付', '営業', '定休', '説明', '準備', '連絡',
  '予定', '出発', '到着', '入口', '出口', '非常口', '化粧室', 'お手洗',
];

/// ★ 日文特有字形词（最强日语证据）。
/// 这些写法在简体中文里**不存在**（中文对应的是另一套字形/词），
/// 一旦出现即可判定为日语，优先级高于中文单字强标记。
/// 用于修复「日記 → 日记」「毎日 → 每天」「天気 → tiānqì」这类误读。
const List<String> _jaStrongWords = <String>[
  // 毎（中文「每」）、記（中文「记」）、気（中文「气」）、楽（中文「乐」）
  // 転（中文「转」）、飛（中文「飞」）
  '日記', '毎日', '毎朝', '毎晩', '毎週', '毎月', '毎年',
  '大丈夫', '病院', '元気', '天気', '時計', '眼鏡', '飛行機', '自転車',
  '映画', '音楽', '言葉', '気持ち', '大切', '心配', '友達', '仕事', '勉強',
];

/// 日语标点（「」『』〜・等）也作为日语的加权证据
const String _jaMarkChars = '「」『』〜～';

/// 简体中文高频词：把「日语句中夹的中文片段」与「日语汉字词」分开。
/// 只收简体专用写法（日语对应繁体/和字，不同形），
/// 因此「资料 / 报告 / 问题 / 时间 / 会议」不会误伤「資料 / 報告 / 問題 / 時間 / 会議」。
/// 刻意排除「中文 / 工作 / 非常 / 需要」这类日中同形词。
/// 必须与 deepseek-chat.js 的 TTS_ZH_WORDS 完全一致（同口径，禁止漂移）。
const List<String> _zhWords = <String>[
  '你好', '您好', '谢谢', '我们', '你们', '他们', '她们', '这个', '那个',
  '什么', '怎么', '为什么', '可以', '没有', '因为', '所以', '但是', '如果',
  '现在', '今天', '明天', '昨天', '时候', '问题', '资料', '报告', '会议',
  '时间', '学习', '朋友', '喜欢', '知道', '觉得', '应该', '开始', '结束',
  '测试', '英文', '日语', '是的', '不是', '好的', '一下', '一起', '真的',
  '还是', '就是', '请问', '对不起', '没关系',
];

/// 法语的判别特征：特有重音字 + 高频虚词
const String _frAccentChars =
    'àâäçéèêëîïôùûüÿœæÀÂÄÇÉÈÊËÎÏÔÙÛÜŸŒÆ';
const List<String> _frWords = <String>[
  'le', 'la', 'les', 'des', 'une', 'est', 'dans', 'pour', 'que', 'qui',
  'pas', 'sur', 'avec', 'aux', 'nous', 'vous', 'cette', 'mais', 'plus',
  'tout', 'fait', 'bien', 'comme', 'leur', 'sans', 'sous', 'entre',
];
const List<String> _enWords = <String>[
  'the', 'of', 'and', 'to', 'in', 'is', 'that', 'it', 'for', 'with',
  'as', 'you', 'this', 'be', 'are', 'was', 'on', 'not', 'but', 'have',
  'from', 'they',
];

// ------------------------------------------------------------
// 文档级统计
// ------------------------------------------------------------
class _TtsDocStats {
  int kana = 0;
  /// 连续假名块数（ひらがな/カタカナ の連続区間の数）。
  /// 日语汉字かな交じり文は「漢字＋かな」が交互に現れるので複数ブロックになる。
  /// 中文句子里只引用 1 个日语词时只有 1 块 —— 用它区分「引用」与「日语正文」。
  int kanaRuns = 0;
  int han = 0;
  int hangul = 0;
  int cyrillic = 0;
  int latin = 0;
  int zhMark = 0;
  /// 简体中文词表命中数（比单字强标记更可靠，能区分日中同形字）
  int zhWord = 0;
  int jaMark = 0;
  /// 日文特有字形词命中数（最强证据，压过中文单字强标记）
  int jaStrong = 0;
  /// 只统计「日语词表」命中数（不含「」『』〜 这类日语标点）。
  /// 中文同样大量使用「」，标点不能作为语言证据，否则
  /// 「报告在「资料」里。」会被判成日语（反向误读）。
  int jaWord = 0;
  int frAccent = 0;
}

_TtsDocStats _ttsStatsOf(String s) {
  final st = _TtsDocStats();
  for (final r in s.runes) {
    switch (ttsScriptOfRune(r)) {
      case TtsScript.kana:
        st.kana++;
        break;
      case TtsScript.han:
        st.han++;
        break;
      case TtsScript.hangul:
        st.hangul++;
        break;
      case TtsScript.cyrillic:
        st.cyrillic++;
        break;
      case TtsScript.latin:
        st.latin++;
        break;
      case TtsScript.neutral:
        break;
    }
  }
  for (var i = 0; i < s.length; i++) {
    final ch = s[i];
    if (_zhMarkChars.contains(ch)) st.zhMark++;
    if (_jaMarkChars.contains(ch)) st.jaMark++;
    if (_frAccentChars.contains(ch)) st.frAccent++;
  }
  var inKana = false;
  for (final r in s.runes) {
    final isKana = ttsScriptOfRune(r) == TtsScript.kana;
    if (isKana && !inKana) {
      st.kanaRuns++;
      inKana = true;
    } else if (!isKana) {
      inKana = false;
    }
  }
  for (final w in _zhWords) {
    var from = 0;
    while (true) {
      final idx = s.indexOf(w, from);
      if (idx < 0) break;
      st.zhWord++;
      from = idx + w.length;
    }
  }
  for (final w in _jaStrongWords) {
    var from = 0;
    while (true) {
      final idx = s.indexOf(w, from);
      if (idx < 0) break;
      st.jaStrong++;
      from = idx + w.length;
    }
  }
  for (final w in _jaMarkWords) {
    var from = 0;
    while (true) {
      final idx = s.indexOf(w, from);
      if (idx < 0) break;
      st.jaMark++;
      st.jaWord++;
      from = idx + w.length;
    }
  }
  return st;
}

int _ttsCountWord(String low, String w) {
  // 以「非字母」为词边界计数，避免 les 命中 unless
  final re = RegExp('(^|[^a-z\\u00C0-\\u00FF])' +
      RegExp.escape(w) +
      '([^a-z\\u00C0-\\u00FF]|\$)');
  return re.allMatches(low).length;
}

String _ttsLatinLang(String text, _TtsDocStats stats) {
  final low = text.toLowerCase();
  var fr = 0;
  var en = 0;
  for (final w in _frWords) {
    fr += _ttsCountWord(low, w);
  }
  for (final w in _enWords) {
    en += _ttsCountWord(low, w);
  }
  final score = stats.frAccent * 2 + fr - en;
  return score > 1 ? 'fr' : 'en';
}

// ------------------------------------------------------------
// 语言判定（整段）
// ------------------------------------------------------------
/// 判定一段文本的主语言。用于「没有显式语言标注」时的兜底，
/// 以及为分段器提供汉字段的默认归属。
/// [fallback] 为无法判定时的取值（调用方应传请求里显式给出的语言或 UI 语言）。
String ttsDetectLang(String? text, {String fallback = 'zh'}) {
  final s = text == null ? '' : text;
  if (s.trim().isEmpty) return fallback;
  final st = _ttsStatsOf(s);

  // 1) 谚文 / 西里尔：出现即基本确定（极少混入中日文）
  if (st.hangul > 0) return 'ko';
  if (st.cyrillic > 0 && st.cyrillic >= st.latin) return 'ru';

  // 2) 假名：日语的强证据。用比例而非「出现过」，避免中文里夹一句日语
  //    就把整篇判成日语（旧实现的 bug）。
  if (st.kana > 0) {
    final kanaRatio = st.kana / (st.kana + st.han);
    if (st.han == 0) return 'ja';
    // 中文句子里只引用 1 个日语词（假名块 1 个）＋中文强标记 ≥2 且假名占比不高
    // → 这是「中文里夹一句日语」，不是日语正文，继续往下按中文处理。
    // 例：「ありがとう是谢谢的意思。」不应整句用日语音色读。
    final quotedJa = st.kanaRuns <= 1 && st.zhMark >= 2 && kanaRatio < 0.6;
    if (!quotedJa) {
      if (kanaRatio >= 0.25) return 'ja';
      if (st.zhMark == 0 && st.kana >= 2) return 'ja';
    }
    // 假名极少且存在中文强标记 → 继续往下按中文处理
  }

  // 3) 纯拉丁 / 拉丁为主
  if (st.latin > 0 && st.han == 0 && st.kana == 0) {
    return _ttsLatinLang(s, st);
  }

  // 4) 汉字
  if (st.han > 0) {
    // 无假名时只能靠「日语词」判日语；日语标点「」在中文里同样常用。
    if (st.zhWord > 0 && st.jaWord == 0) return 'zh';
    if (st.zhMark > 0 && st.jaWord == 0) return 'zh';
    if (st.jaWord > 0 && st.zhMark == 0) return 'ja';
    if (st.zhMark > 0 && st.jaWord > 0) {
      return st.jaWord > st.zhMark ? 'ja' : 'zh';
    }
    // 无任何特征：中文与拉丁混排按中文处理（英文单词是被引用的术语）
    if (st.latin > 0) return 'zh';
    return fallback;
  }

  // 5) 只有西里尔少量
  if (st.cyrillic > 0) return 'ru';
  return fallback;
}

// ------------------------------------------------------------
// 字符级脚本边界分段
// ------------------------------------------------------------
class _TtsRun {
  final TtsScript script;
  final StringBuffer buf = StringBuffer();
  String lang;

  _TtsRun(this.script, this.lang);

  String get text => buf.toString();
}

/// 把文本切成「有序、单语言、无丢字」的段列表。
///
/// 边界规则：
///  - 汉字 / 假名 / 拉丁 / 谚文 / 西里尔 之间切换时立即断开；
///  - 英文段遇到汉字或假名立即结束（中文/日文绝不进入英文段）；
///  - 中性字符（空格、数字、标点、emoji）并入相邻段，绝不单独成段，
///    既不吞字也不让数字/URL 单独决定语言。
List<TtsSegment> ttsSplitLangSegments(String? text, {String fallback = 'zh'}) {
  final s = text == null ? '' : text;
  if (s.isEmpty) return const <TtsSegment>[];
  // 整篇主语言只用于「本行毫无语言证据」时的兜底（例如纯汉字标题「日記」）。
  final docLang = ttsDetectLang(s, fallback: fallback);
  final out = <TtsSegment>[];
  // ★ 修复（第三轮）：局部上下文按「行」建立。
  //   根因：日语日记 / 日语回答末尾常附中文对照或翻译，旧实现用整篇统计做上下文，
  //   整篇中文强标记被抬高后，日语正文里的孤立汉字（日記 / 朝 / 月 / 日 / 金）
  //   被判成中文 → 这些汉字改用中文音色朗读，就是「日语里的汉字读成中文」。
  //   现在每一行的语言只由该行自身证据决定，行内毫无证据时才回落到整篇主语言。
  for (final line in s.split('\n')) {
    if (line.trim().isEmpty) continue;
    final lineStats = _ttsStatsOf(line);
    final lineLang = _ttsLineLang(line, docLang);
    for (final seg in _ttsSplitRuns(line, lineStats, lineLang)) {
      if (seg.text.isEmpty) continue;
      if (out.isNotEmpty && out.last.lang == seg.lang) {
        var head = out.last.text;
        // 跨行拼接时补一个空格，避免上一行结尾与下一行开头粘连成词
        if (head.isNotEmpty &&
            !head.endsWith(' ') &&
            !head.endsWith('\n') &&
            !seg.text.startsWith(' ')) {
          head = '$head ';
        }
        out[out.length - 1] = TtsSegment(head + seg.text, seg.lang);
      } else {
        out.add(seg);
      }
    }
  }
  return out;
}

/// 单行文本 → 有序单语言段（字符级脚本边界切分，不吞字）。
/// [stats] / [ctxLang] 是「局部上下文」（当前行）的统计与主语言。
List<TtsSegment> _ttsSplitRuns(
  String s,
  _TtsDocStats stats,
  String ctxLang,
) {
  final runs = <_TtsRun>[];
  _TtsRun? cur;
  for (final r in s.runes) {
    final sc = ttsScriptOfRune(r);
    if (cur == null || cur.script != sc) {
      cur = _TtsRun(sc, '');
      runs.add(cur);
    }
    cur.buf.writeCharCode(r);
  }
  if (runs.isEmpty) return const <TtsSegment>[];

  // 第一遍：确定非中性段的语言
  for (var i = 0; i < runs.length; i++) {
    final run = runs[i];
    switch (run.script) {
      case TtsScript.kana:
        run.lang = 'ja';
        break;
      case TtsScript.hangul:
        run.lang = 'ko';
        break;
      case TtsScript.cyrillic:
        run.lang = 'ru';
        break;
      case TtsScript.latin:
        run.lang = _ttsLatinLang(run.text, stats);
        break;
      case TtsScript.han:
        run.lang = _ttsHanLang(runs, i, stats, ctxLang);
        break;
      case TtsScript.neutral:
        run.lang = '';
        break;
    }
  }

  // 第二遍：中性段并入相邻段（前优先，其次后，都没有就用本行主语言）
  for (var i = 0; i < runs.length; i++) {
    if (runs[i].lang.isNotEmpty) continue;
    var lg = '';
    for (var j = i - 1; j >= 0; j--) {
      if (runs[j].lang.isNotEmpty) {
        lg = runs[j].lang;
        break;
      }
    }
    if (lg.isEmpty) {
      for (var j = i + 1; j < runs.length; j++) {
        if (runs[j].lang.isNotEmpty) {
          lg = runs[j].lang;
          break;
        }
      }
    }
    runs[i].lang = lg.isEmpty ? ctxLang : lg;
  }

  // 第三遍：合并相邻同语言段
  final out = <TtsSegment>[];
  for (final run in runs) {
    if (run.text.isEmpty) continue;
    if (out.isNotEmpty && out.last.lang == run.lang) {
      out[out.length - 1] = TtsSegment(out.last.text + run.text, run.lang);
    } else {
      out.add(TtsSegment(run.text, run.lang));
    }
  }
  return out;
}

/// 局部上下文（一行 / 一段）的主语言。
/// 先看这一行自身的证据，完全没有证据时才回落到整篇主语言 ——
/// 这样「日语正文 + 末尾中文对照」的文档，两边各按各的语言朗读。
String _ttsLineLang(String s, String fallback) {
  if (s.trim().isEmpty) return fallback;
  final st = _ttsStatsOf(s);
  if (st.hangul > 0) return 'ko';
  if (st.cyrillic > 0 && st.cyrillic >= st.latin) return 'ru';
  if (st.kana > 0) {
    final kanaRatio = st.han > 0 ? st.kana / (st.kana + st.han) : 1.0;
    // 中文行里只引用一个日语词（假名块 1 个 + 中文强标记 ≥2、假名占比低）→ 仍是中文行
    final quotedJa = st.kanaRuns <= 1 && st.zhMark >= 2 && kanaRatio < 0.6;
    return quotedJa ? 'zh' : 'ja';
  }
  if (st.han > 0) {
    // 日文特有字形（日記 / 毎日 / 天気…）：简体中文不会写，出现即日语
    if (st.jaStrong > 0 && st.zhWord == 0) return 'ja';
    if (st.zhWord > 0 && st.jaWord == 0) return 'zh';
    if (st.zhMark > 0 && st.jaWord == 0) return 'zh';
    if (st.jaWord > 0 && st.zhMark == 0) return 'ja';
    if (st.zhMark > 0 && st.jaWord > 0) {
      return st.jaWord > st.zhMark ? 'ja' : 'zh';
    }
    // 只有汉字、没有任何特征（中文或日语的短标题 / 日期）→ 只能靠整篇主语言
    return fallback;
  }
  if (st.latin > 0) return _ttsLatinLang(s, st);
  return fallback;
}

/// 汉字段的语言归属。[stats] / [ctxLang] 是「局部上下文」（当前行）的统计与主语言，
/// ★ 不再是整篇 —— 这是本轮修复的关键：
///   日语日记、日语回答的末尾常附中文对照或翻译，整篇统计里的中文强标记会被抬高，
///   旧逻辑据此把日语正文里的孤立汉字（日記 / 朝 / 月 / 日 / 金）判成中文，
///   于是这些汉字改走中文音色 —— 就是「日语里的汉字被读成中文」。
/// 优先级（任一命中即返回）：
///   1) 与假名「直接相邻」（之间没有任何空格/标点）→ 日语
///      例：東京へ行きます / 私たちの会社
///   2) 片段自身含简体中文词 → 中文
///   3) 片段自身含日语高频汉字词且无中文强标记 → 日语
///   4) 片段自身的中文强标记 → 中文（局部上下文是日语时，「我 / 了」这类和字不算证据）
///   5) 局部上下文主语言是日语 → 日语（孤立汉字归日语）
///   6) 局部上下文主语言是中文 → 中文
///   7) 兜底 ctxLang
String _ttsHanLang(
  List<_TtsRun> runs,
  int index,
  _TtsDocStats stats,
  String ctxLang,
) {
  final prev = index > 0 ? runs[index - 1] : null;
  final next = index + 1 < runs.length ? runs[index + 1] : null;
  final own = _ttsStatsOf(runs[index].text);

  // ① 与假名直接相邻 → 日语。但「中文句子里夹一个日语词」也是直接相邻，
  //    这种情况该段本身带中文强标记且本行只有 1 个假名块，应判中文。
  if ((prev != null && prev.script == TtsScript.kana) ||
      (next != null && next.script == TtsScript.kana)) {
    if (own.zhWord > 0) return 'zh';
    if (own.zhMark >= 1 && stats.kanaRuns <= 1) return 'zh';
    return 'ja';
  }

  // ★ 日文特有字形（日記 / 毎日 / 天気…）→ 片段级最强证据，
  //   哪怕本行是中文上下文（「今天写了日記」）也应读日语。
  if (own.jaStrong > 0) return 'ja';

  // ② 片段自身含简体中文词 → 中文（最强中文证据）
  if (own.zhWord > 0) return 'zh';
  // ③ 片段自身的日语词证据（不含日语标点）
  if (own.jaWord > 0 && own.zhMark == 0) return 'ja';

  // ④ 片段自身的中文强标记。局部上下文明显是日语时，
  //    「我 / 了」这类日语也常用的和字不能把整段拉回中文音色。
  if (own.zhMark > 0) {
    if (ctxLang == 'ja' &&
        stats.kana > 0 &&
        own.zhWord == 0 &&
        own.jaWord == 0 &&
        own.zhMark <= 1) return 'ja';
    return 'zh';
  }

  // ⑤ 局部上下文主语言是日语 → 孤立汉字归日语（本次修复的核心）
  if (ctxLang == 'ja') return 'ja';
  // ⑥ 局部上下文主语言是中文 → 中文
  if (ctxLang == 'zh') return 'zh';
  // ⑦ 局部上下文有假名却没有中文标记 → 仍按日语处理汉字
  if (stats.kana > 0 && stats.zhMark == 0) return 'ja';
  if (stats.zhWord > 0 || stats.zhMark > 0) return 'zh';
  if (stats.jaWord > 0) return 'ja';
  return ctxLang;
}

// ------------------------------------------------------------
// 音色映射（集中管理，两处调用方共用同一份）
// ------------------------------------------------------------
/// 语言 → Edge Neural 音色。这是全后端唯一的默认音色表，
/// doubao.dart 的 _edgeDefaultVoice 必须委托这里，禁止再写第二份。
String ttsDefaultVoice(String? lang) {
  final l = (lang == null ? '' : lang).toLowerCase();
  final key = l.length >= 2 ? l.substring(0, 2) : l;
  switch (key) {
    case 'ja':
      return 'ja-JP-NanamiNeural';
    case 'ko':
      return 'ko-KR-SunHiNeural';
    case 'ru':
      return 'ru-RU-SvetlanaNeural';
    case 'fr':
      return 'fr-FR-DeniseNeural';
    case 'de':
      return 'de-DE-KatjaNeural';
    case 'en':
      return 'en-US-AriaNeural';
    case 'zh':
      return 'zh-CN-XiaoxiaoNeural';
    default:
      return 'zh-CN-XiaoxiaoNeural';
  }
}

/// 语言 → BCP-47（SSML 的 xml:lang 必须与 voice 一致）
String ttsBcp47(String? lang) {
  final l = (lang == null ? '' : lang).toLowerCase();
  switch (l) {
    case 'ja':
      return 'ja-JP';
    case 'ko':
      return 'ko-KR';
    case 'ru':
      return 'ru-RU';
    case 'fr':
      return 'fr-FR';
    case 'de':
      return 'de-DE';
    case 'en':
      return 'en-US';
    case 'zh':
      return 'zh-CN';
    default:
      return l.length >= 5 ? l.substring(0, 5) : 'zh-CN';
  }
}

/// 从 Edge voice 名推断 SSML 的 xml:lang（xx-XX 部分）。
/// 修复点：旧实现直接 substring(0,5)，遇到非法音色名会得到 'en-US' 或垃圾值，
/// 导致 voice 与 xml:lang 不一致（部分音色会因此退回错误发音）。
String ttsSsmlLangForVoice(String? voice, {String fallbackLang = 'zh'}) {
  final v = (voice == null ? '' : voice).trim();
  final m = RegExp(r'^([a-z]{2,3})-([A-Z]{2})-[A-Za-z0-9]+Neural$').firstMatch(v);
  if (m != null) {
    return '${m.group(1)}-${m.group(2)}';
  }
  return ttsBcp47(fallbackLang);
}

/// 用户显式音色是否可用于该语言段。
/// 用于「保留用户选择的音色，但绝不用中文音色读日语」。
bool ttsVoiceMatchesLang(String? voice, String? lang) {
  final v = (voice == null ? '' : voice).trim();
  if (v.isEmpty) return false;
  final m = RegExp(r'^([a-z]{2,3})-').firstMatch(v);
  if (m == null) return false;
  final vl = m.group(1)!;
  final l = (lang == null ? '' : lang).toLowerCase();
  final key = l.length >= 2 ? l.substring(0, 2) : l;
  if (vl == key) return true;
  // zh-Hant / zh-TW 等地区变体：主语言相同即视为匹配
  return vl.startsWith(key) || key.startsWith(vl);
}

// ------------------------------------------------------------
// 安全切块（长文本 → Edge TTS 可接受的长度，不丢字）
// ------------------------------------------------------------
/// 按「句末标点 > 逗号 > 空白 > 硬切」的优先级切块。
/// 与前端 splitTTSPiecesSafe 保持一致，保证前后端切块语义相同。
/// 切块只做切分，不删除任何字符（trim 只作用于块两端空白）。
List<String> ttsSplitTextSafe(String text, int maxRunes) {
  var max = maxRunes <= 0 ? 2000 : maxRunes;
  if (max < 80) max = 80;
  final runes = text.runes.toList();
  final out = <String>[];
  var start = 0;

  int prioAt(int i) {
    final ch = String.fromCharCode(runes[i]);
    if ('。！？；\n.!?;'.contains(ch)) return 3;
    if ('，,、：:'.contains(ch)) return 2;
    if (' \t\u3000'.contains(ch)) return 1;
    return 0;
  }

  while (start < runes.length) {
    if (runes.length - start <= max) {
      final tail = String.fromCharCodes(runes.sublist(start)).trim();
      if (tail.isNotEmpty) out.add(tail);
      break;
    }
    // 在 [start+max*0.6, start+max] 内向前找最优边界
    final minIdx = start + (max * 6) ~/ 10;
    final maxIdx = start + max - 1;
    var best = -1;
    var bestPrio = 0;
    for (var i = maxIdx; i >= minIdx; i--) {
      final p = prioAt(i);
      if (p > bestPrio) {
        bestPrio = p;
        best = i;
        if (p == 3) break;
      }
    }
    if (best < 0) best = maxIdx;
    final piece = String.fromCharCodes(runes.sublist(start, best + 1)).trim();
    if (piece.isNotEmpty) out.add(piece);
    start = best + 1;
  }
  return out;
}
