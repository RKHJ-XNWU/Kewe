// ============================================================
// call_languages.dart —— 豆包语音/音视频通话的语言目录
//
// 用户要求：豆包语音通话与音视频通话必须支持 37 种语言，
// 其中必须包含中文、英语、法语、俄语、日语、韩语。
//
// 说明：
//   · 豆包端到端语音模型本身不限制“只能输出某几种语言”；这里的
//     37 种语言是产品层明确暴露、并在系统提示词中逐个声明的集合，
//     避免模型把德语/西班牙语等自动折叠成英语。
//   · 前端 6 语（ja/zh/en/ko/ru/fr）只影响界面文案，不影响通话语言。
//   · AST 同声传译是另一套官方语种约束，见 dbAstLanguages（20 外语
//     + 2 方言，S2S 仅 8 种）。两者不能混为一谈。
// ============================================================

class DbCallLang {
  final String code;
  final String nativeName;
  final String zhName;
  final String enName;
  const DbCallLang(this.code, this.nativeName, this.zhName, this.enName);
}

/// 37 种通话语言。顺序固定，前端设置与视频通话选择器共用。
const List<DbCallLang> dbCallLanguages = <DbCallLang>[
  DbCallLang('zh', '中文', '中文', 'Chinese'),
  DbCallLang('en', 'English', '英语', 'English'),
  DbCallLang('ja', '日本語', '日语', 'Japanese'),
  DbCallLang('ko', '한국어', '韩语', 'Korean'),
  DbCallLang('fr', 'Français', '法语', 'French'),
  DbCallLang('ru', 'Русский', '俄语', 'Russian'),
  DbCallLang('de', 'Deutsch', '德语', 'German'),
  DbCallLang('es', 'Español', '西班牙语', 'Spanish'),
  DbCallLang('pt', 'Português', '葡萄牙语', 'Portuguese'),
  DbCallLang('it', 'Italiano', '意大利语', 'Italian'),
  DbCallLang('ar', 'العربية', '阿拉伯语', 'Arabic'),
  DbCallLang('tr', 'Türkçe', '土耳其语', 'Turkish'),
  DbCallLang('vi', 'Tiếng Việt', '越南语', 'Vietnamese'),
  DbCallLang('th', 'ไทย', '泰语', 'Thai'),
  DbCallLang('id', 'Bahasa Indonesia', '印尼语', 'Indonesian'),
  DbCallLang('ms', 'Bahasa Melayu', '马来语', 'Malay'),
  DbCallLang('nl', 'Nederlands', '荷兰语', 'Dutch'),
  DbCallLang('pl', 'Polski', '波兰语', 'Polish'),
  DbCallLang('sv', 'Svenska', '瑞典语', 'Swedish'),
  DbCallLang('no', 'Norsk', '挪威语', 'Norwegian'),
  DbCallLang('da', 'Dansk', '丹麦语', 'Danish'),
  DbCallLang('fi', 'Suomi', '芬兰语', 'Finnish'),
  DbCallLang('cs', 'Čeština', '捷克语', 'Czech'),
  DbCallLang('ro', 'Română', '罗马尼亚语', 'Romanian'),
  DbCallLang('hu', 'Magyar', '匈牙利语', 'Hungarian'),
  DbCallLang('el', 'Ελληνικά', '希腊语', 'Greek'),
  DbCallLang('he', 'עברית', '希伯来语', 'Hebrew'),
  DbCallLang('hi', 'हिन्दी', '印地语', 'Hindi'),
  DbCallLang('bn', 'বাংলা', '孟加拉语', 'Bengali'),
  DbCallLang('ur', 'اردو', '乌尔都语', 'Urdu'),
  DbCallLang('uk', 'Українська', '乌克兰语', 'Ukrainian'),
  DbCallLang('fa', 'فارسی', '波斯语', 'Persian'),
  DbCallLang('sw', 'Kiswahili', '斯瓦希里语', 'Swahili'),
  DbCallLang('tl', 'Filipino', '菲律宾语', 'Filipino'),
  DbCallLang('my', 'မြန်မာဘာသာ', '缅甸语', 'Burmese'),
  DbCallLang('km', 'ខ្មែរ', '高棉语', 'Khmer'),
  DbCallLang('lo', 'ລາວ', '老挝语', 'Lao'),
];

DbCallLang? dbCallLangByCode(String code) {
  final c = code.trim().toLowerCase();
  for (final l in dbCallLanguages) {
    if (l.code == c) return l;
  }
  return null;
}

/// 给系统提示词追加“必须使用该语言”的硬约束。
/// [uiLang] 仅决定用哪种语言写这条元指令，不影响目标语言本身。
String dbCallLangInstruction(String code, {String uiLang = 'en'}) {
  final l = dbCallLangByCode(code);
  if (l == null || l.code == 'auto') return '';
  switch (uiLang) {
    case 'zh':
      return '\n【通话语言】本轮必须使用${l.zhName}（${l.nativeName}）说话和回答，'
          '不要因为用户用其他语言提问就切换语言；除非用户明确要求换语言。';
    case 'ja':
      return '\n【通話言語】今回は必ず${l.zhName}（${l.nativeName}）で話し、回答してください。'
          'ユーザーが別の言語で質問しても切り替えないでください。'
          'ユーザーが明示的に言語変更を求めた場合だけ従ってください。';
    case 'ko':
      return '\n【통화 언어】이번 통화에서는 반드시 ${l.zhName}(${l.nativeName})로 말하고 답하세요. '
          '사용자가 다른 언어로 질문해도 언어를 바꾸지 마세요. '
          '사용자가 명시적으로 언어 변경을 요청한 경우에만 따르세요.';
    case 'ru':
      return '\n【Язык звонка】В этом звонке обязательно говорите и отвечайте на языке '
          '${l.zhName} (${l.nativeName}). Не переключайтесь, даже если пользователь '
          'спросит на другом языке, кроме явной просьбы сменить язык.';
    case 'fr':
      return '\n【Langue de l’appel】Pendant cet appel, parlez et répondez obligatoirement '
          'en ${l.zhName} (${l.nativeName}). Ne changez pas de langue même si l’utilisateur '
          'pose sa question dans une autre langue, sauf demande explicite.';
    default:
      return '\n[Call language] In this call you must speak and answer in '
          '${l.enName} (${l.nativeName}). Do not switch languages just because the user '
          'asks in another language, unless the user explicitly asks to switch.';
  }
}

/// AST 同声传译官方语种（S2T 20 外语 + 2 方言）。
/// 来源：火山引擎《同声传译 2.0 API 接入文档》语种说明。
class DbAstLang {
  final String code;
  final String label;
  final bool s2s;
  const DbAstLang(this.code, this.label, {this.s2s = false});
}

const List<DbAstLang> dbAstLanguages = <DbAstLang>[
  DbAstLang('zh', '中文', s2s: true),
  DbAstLang('en', 'English', s2s: true),
  DbAstLang('ja', '日本語', s2s: true),
  DbAstLang('ko', '한국어'),
  DbAstLang('fr', 'Français', s2s: true),
  DbAstLang('ru', 'Русский'),
  DbAstLang('de', 'Deutsch', s2s: true),
  DbAstLang('es', 'Español', s2s: true),
  DbAstLang('pt', 'Português', s2s: true),
  DbAstLang('id', 'Bahasa Indonesia', s2s: true),
  DbAstLang('it', 'Italiano'),
  DbAstLang('ar', 'العربية'),
  DbAstLang('tr', 'Türkçe'),
  DbAstLang('ms', 'Bahasa Melayu'),
  DbAstLang('vi', 'Tiếng Việt'),
  DbAstLang('th', 'ไทย'),
  DbAstLang('nl', 'Nederlands'),
  DbAstLang('ro', 'Română'),
  DbAstLang('pl', 'Polski'),
  DbAstLang('cs', 'Čeština'),
  DbAstLang('yue-CN', '粤语'),
  DbAstLang('sh-CN', '上海话'),
  // 官方特殊值：中英反转互译（source_language 与 target_language 同传 zhen，
  // 逐句自动判定中↔英方向，示例「你好，everyone」→「Hello，大家」）。
  DbAstLang('zhen', '中英互译（自动）', s2s: true),
];
