// ============================================================
// doubao.dart —— 火山方舟（豆包）接入层
//   能力：语言模型聊天 / Seedream 文生图 / Seedance 文生视频 /
//         SeedAudio·播客 TTS / 录音文件识别（ASR）/ 实时语音通话回合
//
// 设计原则：
//   1) 零第三方依赖（与整个项目一致，仅 dart:io / dart:convert）
//   2) 豆包 API Key 独立保存（与 DeepSeek Key 分离），落盘时用
//      AES-256-GCM 加密（见 api_key_crypto.dart），内存里始终是明文
//   3) 生成的图片 / 视频 / 音频统一落盘到 data/ds_files/blob，
//      并写入 ds_files 元数据，前端可按 fileId 播放与下载
//   4) 所有失败都如实返回错误，绝不伪造成功
// ============================================================

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'api_key_crypto.dart';
import 'db_limits.dart';
import 'audio_format.dart';
import 'backend_tts.dart';
import 'call_languages.dart';
import 'doubao_wiki.dart';
import 'doubao_thinking.dart';
import 'doubao_video_ark.dart';
import 'ds_crypto.dart';
import 'files.dart';
import 'globals.dart';
import 'httpsrv.dart';
import 'net.dart';
import 'tts_edge.dart';
import 'tts_lang.dart';
import 'video_ref_format.dart';

// ------------------------------------------------------------
// 模型目录（前端显示名与模型值严格对应）
// cat: chat / image / video / tts / podcast / asr / realtime
// ------------------------------------------------------------
class DbModelSpec {
  final String value;
  final String label;
  final String cat;
  const DbModelSpec(this.value, this.label, this.cat);
}

const List<DbModelSpec> dbModelCatalog = <DbModelSpec>[
  DbModelSpec('Doubao_scene_SLM_Doubao_realtime_voice_model',
      '豆包实时语音对话（Doubao-实时语音对话）', 'realtime'),
  DbModelSpec('Doubao_Seed_ASR_AUC_2.0', '豆包录音文件识别（Doubao-录音文件识别2.0）', 'asr'),
  DbModelSpec(
      'Doubao_Seed_ASR_Streaming_2.0', 'Doubao-流式语音识别（流式识别）', 'asr'),
  DbModelSpec('Doubao_scene_SLM_Doubao_Podcast_model',
      'Doubao-语音播客（语音播客）', 'podcast'),
  DbModelSpec('SeedAudio1.0', 'Doubao-音声生成-1.0（音声生成）', 'tts'),
  DbModelSpec('doubao-seedream-4-5-251128', 'Doubao-Seedream-4.5（图像生成模型4K）', 'image'),
  DbModelSpec(
      'doubao-seedream-5-0-260128', 'Doubao-Seedream-5.0-Lite（軽量画像生成）', 'image'),
  DbModelSpec(
      'doubao-seedream-5-0-pro-260628', 'Doubao-Seedream-5.0-pro（高精度画像生成）', 'image'),
  DbModelSpec('doubao-seededit-3-0-i2i-250628',
      '豆包 SeedEdit 3.0（图像编辑・修图模型）', 'imageedit'),
  DbModelSpec('doubao-seedance-2-5-260628',
      'Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）', 'video'),
  DbModelSpec('doubao-seedance-2-5-flash-261115',
      'Doubao-Seedance-2.5-flash（高速视频生成）', 'video'),
  DbModelSpec('doubao-seedance-2-6-261215',
      'Doubao-Seedance-2.6（多模态视频生成）', 'video'),
  DbModelSpec('doubao-seedance-2-6-flash-261215',
      'Doubao-Seedance-2.6 Flash（高速视频生成）', 'video'),
  DbModelSpec('doubao-seedance-2-0-mini-260615', 'Doubao-Seedance-2.0-mini（動画生成）',
      'video'),
  DbModelSpec('doubao-seedance-2-0-fast-260128',
      'Doubao-Seedance-2.0-fast（高速動画生成）', 'video'),
  DbModelSpec('doubao-seedance-2-0-260128', 'Doubao-Seedance-2.0（動画生成）', 'video'),
  DbModelSpec('glm-5-2-260617', 'GLM-5.2（编程模型）', 'chat'),
  DbModelSpec('doubao-seed-2-0-mini-260428', 'Doubao-Seed-2.0-mini', 'chat'),
  DbModelSpec('doubao-seed-evolving',
      'Doubao-Seed-Evolving（新版evo）', 'chat'),
  DbModelSpec('doubao-seed-2-1-pro-260915', 'Doubao-Seed-2.1-pro', 'chat'),
  DbModelSpec('doubao-seed-2-1-lite-260915', 'Doubao-Seed-2.1-lite', 'chat'),
  DbModelSpec('doubao-seed-2-1-turbo-260628', 'Doubao-Seed-2.1-turbo', 'chat'),
  DbModelSpec('doubao-seed-2-2-turbo-261215', 'Doubao-Seed-2.2-turbo', 'chat'),
  DbModelSpec('coze-2-2-turbo-261215', 'Coze-2.2-turbo（言語モデル）', 'chat'),
  DbModelSpec('doubao-seed-2-0-lite-260428', 'Doubao-Seed-2.0-lite', 'chat'),
  DbModelSpec('deepseek-v4-1-flash-261017',
      'DeepSeek-V4.1-Flash（方舟短视频理解）', 'chat'),
  DbModelSpec('deepseek-v4-1-flash-1214-261214',
      'DeepSeek-V4.1-Flash-1214（方舟短视频理解）', 'chat'),
  DbModelSpec('doubao-seedream-5-5-261028', '生图5.5升级版', 'image'),
];

/// 图片风格预置（前端展示，选中后拼进提示词；也允许自定义）
const List<String> dbImageStyles = <String>[
  '动漫',
  '二次元',
  '日漫风',
  '像素',
  '电影感',
  '特撮風',
  '国漫风',
  '田野風',
];

const String DB_DEFAULT_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const String DB_DEFAULT_CHAT_MODEL = 'doubao-seed-2-1-pro-260915';
const String DB_DEFAULT_IMAGE_MODEL = 'doubao-seedream-4-5-251128';
const String DB_DEFAULT_IMAGEEDIT_MODEL = 'doubao-seedream-5-0-pro-260628';
const String DB_DEFAULT_VIDEO_MODEL = 'doubao-seedance-2-6-261215';
const String DB_DEFAULT_TTS_MODEL = 'SeedAudio1.0';
const String DB_DEFAULT_PODCAST_MODEL = 'Doubao_scene_SLM_Doubao_Podcast_model';
const String DB_DEFAULT_ASR_MODEL = 'Doubao_Seed_ASR_AUC_2.0';
const String DB_DEFAULT_REALTIME_MODEL = 'Doubao_scene_SLM_Doubao_realtime_voice_model';
const String DB_DEFAULT_VOICE = 'zh_female_xiaohe_uranus_bigtts';
const String DB_DEFAULT_VOICE_B = 'zh_male_qingshuangnanda_mars_bigtts';

// ------------------------------------------------------------
// 多语言消息（6 种语言）
//   按 UI 语言直接用该语言返回，不依赖前端的二次翻译。
//   每个 key 必须凑齐 ja / zh / en / ko / ru / fr。
// ------------------------------------------------------------
const Map<String, Map<String, String>> _dbMsgTable = <String, Map<String, String>>{
  'audioUnsupported': <String, String>{
    'ja': '現在選択されている豆包モデル（{0}）は音声理解に対応していません。'
        '音声理解に対応したモデル（{1}）に切り替えてください。'
        '音声は DeepSeek に送信されません。',
    'zh': '当前所选豆包模型（{0}）不支持音频理解。'
        '请切换到支持音频理解的模型（{1}）。音频不会发送给 DeepSeek。',
    'en': 'The selected Doubao model ({0}) does not support audio understanding. '
        'Switch to an audio-capable model ({1}). '
        'Your audio is never sent to DeepSeek.',
    'ko': '선택한 더우바오 모델({0})은 오디오 이해를 지원하지 않습니다. '
        '오디오 이해 지원 모델({1})로 전환해 주세요. '
        '오디오는 DeepSeek으로 전송되지 않습니다.',
    'ru': 'Выбранная модель Doubao ({0}) не поддерживает понимание аудио. '
        'Переключитесь на модель с поддержкой аудио ({1}). '
        'Аудио не отправляется в DeepSeek.',
    'fr': 'Le modèle Doubao sélectionné ({0}) ne prend pas en charge la compréhension audio. '
        'Passez à un modèle compatible ({1}). '
        'Votre audio n’est jamais envoyé à DeepSeek.',
  },
  'videoUnsupported': <String, String>{
    'ja': '現在選択されている豆包モデル（{0}）は動画理解に対応していません。'
        '動画理解に対応したモデル（{1}）に切り替えてください。'
        '動画は DeepSeek に送信されません。',
    'zh': '当前所选豆包模型（{0}）不支持视频理解。'
        '请切换到支持视频理解的模型（{1}）。视频不会发送给 DeepSeek。',
    'en': 'The selected Doubao model ({0}) does not support video understanding. '
        'Switch to a video-capable model ({1}). '
        'Your video is never sent to DeepSeek.',
    'ko': '선택한 더우바오 모델({0})은 동영상 이해를 지원하지 않습니다. '
        '동영상 이해 지원 모델({1})로 전환해 주세요. '
        '동영상은 DeepSeek으로 전송되지 않습니다.',
    'ru': 'Выбранная модель Doubao ({0}) не поддерживает понимание видео. '
        'Переключитесь на модель с поддержкой видео ({1}). '
        'Видео не отправляется в DeepSeek.',
    'fr': 'Le modèle Doubao sélectionné ({0}) ne prend pas en charge la compréhension vidéo. '
        'Passez à un modèle compatible ({1}). '
        'Votre vidéo n’est jamais envoyée à DeepSeek.',
  },
  'audioTooLarge': <String, String>{
    'ja': '音声ファイルが大きすぎます（上限 40MB）：{0}',
    'zh': '音频文件过大（上限 40MB）：{0}',
    'en': 'Audio file is too large (limit 40MB): {0}',
    'ko': '오디오 파일이 너무 큽니다(최대 40MB): {0}',
    'ru': 'Аудиофайл слишком большой (лимит 40MB): {0}',
    'fr': 'Fichier audio trop volumineux (limite 40 Mo) : {0}',
  },
  'videoTooLarge': <String, String>{
    // 视频上限从 40MB 提升到 2GB：整片直传 TOS 走 file_id，
    // 不切片、不分段（见 doubao_video_ark.dart）。
    'ja': '動画ファイルが大きすぎます（上限 2GB）：{0}',
    'zh': '视频文件过大（上限 2GB）：{0}',
    'en': 'Video file is too large (limit 2GB): {0}',
    'ko': '동영상 파일이 너무 큽니다(최대 2GB): {0}',
    'ru': 'Видеофайл слишком большой (лимит 2GB): {0}',
    'fr': 'Fichier vidéo trop volumineux (limite 2 Go) : {0}',
  },
  'keyMissingForModel': <String, String>{
    'ja': '豆包モデルが選択されていますが、豆包 API Key が設定されていません',
    'zh': '已选择豆包模型，但豆包 API Key 未填写',
    'en': 'A Doubao model is selected, but the Doubao API Key is not set.',
    'ko': '더우바오 모델을 선택했지만 더우바오 API Key가 설정되지 않았습니다.',
    'ru': 'Выбрана модель Doubao, но API-ключ Doubao не задан.',
    'fr': 'Un modèle Doubao est sélectionné, mais la clé API Doubao n’est pas définie.',
  },
  'searchBlockedNote': <String, String>{
    'ja': '【ウェブ検索について】本サイトは豆包モードでのウェブ検索に対応していません。'
        '豆包の検索機能を別途追加する必要もありません。'
        'ウェブ検索が必要な場合は、豆包モードをオフにして DeepSeek モードで検索してください。',
    'zh': '【关于联网搜索】本网站不支持豆包模式下的联网搜索，也没有必要额外支持豆包搜索。'
        '如需联网搜索，请关闭豆包模式，改用 DeepSeek 模式进行搜索。',
    'en': '[About web search] This site does not support web search in Doubao mode, '
        'and there is no need to add Doubao search separately. '
        'If you need web search, turn off Doubao mode and search in DeepSeek mode instead.',
    'ko': '[웹 검색 안내] 본 사이트는 더우바오 모드에서의 웹 검색을 지원하지 않으며, '
        '더우바오 검색을 별도로 추가할 필요도 없습니다. '
        '웹 검색이 필요하면 더우바오 모드를 끄고 DeepSeek 모드에서 검색해 주세요.',
    'ru': '[О веб-поиске] Этот сайт не поддерживает веб-поиск в режиме Doubao, '
        'и отдельно добавлять поиск Doubao не требуется. '
        'Если нужен веб-поиск, отключите режим Doubao и выполняйте поиск в режиме DeepSeek.',
    'fr': '[À propos de la recherche web] Ce site ne prend pas en charge la recherche web '
        'en mode Doubao, et il n’est pas nécessaire d’ajouter une recherche Doubao. '
        'Si vous avez besoin d’une recherche web, désactivez le mode Doubao '
        'et utilisez la recherche en mode DeepSeek.',
  },
  'netConnFail': <String, String>{
    'ja': 'ネットワークが方舟に接続できません（プロキシ失効の可能性。直結でも再試行しました）。'
        'ネットワークを確認してから再送してください。',
    'zh': '网络无法连接方舟（代理可能已失效，已自动改用直连重试仍未成功）。'
        '请检查网络或代理后重新发送。',
    'en': 'The network cannot reach Ark (the proxy may be down; a direct retry also failed). '
        'Check your network or proxy and send again.',
    'ko': '네트워크가 방주(Ark)에 연결되지 않습니다(프록시 만료 가능성, 직결 재시도도 실패). '
        '네트워크나 프록시를 확인한 뒤 다시 보내 주세요.',
    'ru': 'Сеть не может подключиться к Ark (возможно, прокси не работает; '
        'повторная попытка напрямую тоже не удалась). '
        'Проверьте сеть или прокси и отправьте снова.',
    'fr': 'Le réseau ne peut pas joindre Ark (le proxy est peut-être hors service ; '
        'une nouvelle tentative en direct a aussi échoué). '
        'Vérifiez le réseau ou le proxy, puis renvoyez.',
  },
  'noMediaNote': <String, String>{
    'ja': '【重要】このチャネル（DeepSeek）は音声・動画の内容理解に対応していません。'
        '対象ファイル（{0}）の内容は読み取られていません。'
        '音声・動画を理解させたい場合は豆包モードに切り替え、'
        '音声理解・動画理解に対応したモデルを選択してください。',
    'zh': '【重要】当前通道（DeepSeek）不支持音频、视频内容理解。'
        '目标文件（{0}）的内容并未被读取。'
        '如需理解音频、视频，请切换到豆包模式，并选择支持音频理解、视频理解的模型。',
    'en': '[Important] This route (DeepSeek) does not support understanding audio or video. '
        'The contents of these files ({0}) were not read. '
        'To let a model understand audio or video, switch to Doubao mode and pick '
        'an audio/video capable model.',
    'ko': '[중요] 현재 경로(DeepSeek)는 오디오·동영상 내용 이해를 지원하지 않습니다. '
        '대상 파일({0})의 내용은 읽히지 않았습니다. '
        '오디오·동영상을 이해시키려면 더우바오 모드로 전환하고 '
        '오디오·동영상 이해 지원 모델을 선택해 주세요.',
    'ru': '[Важно] Этот канал (DeepSeek) не поддерживает понимание аудио и видео. '
        'Содержимое файлов ({0}) не было прочитано. '
        'Чтобы модель поняла аудио или видео, переключитесь в режим Doubao и выберите '
        'модель с поддержкой аудио/видео.',
    'fr': '[Important] Cette voie (DeepSeek) ne prend pas en charge la compréhension '
        'de l’audio ni de la vidéo. Le contenu de ces fichiers ({0}) n’a pas été lu. '
        'Pour faire comprendre un audio ou une vidéo, passez en mode Doubao et choisissez '
        'un modèle compatible audio/vidéo.',
  },
  'transcribeNote': <String, String>{
    'ja': '選択したモデルは音声理解に対応していないため、先に文字起こしを行ってから分析しました',
    'zh': '所选模型不支持音频理解，因此先转写文字再进行分析',
    'en': 'The selected model lacks audio understanding, so the audio was transcribed first '
        'and then analyzed.',
    'ko': '선택한 모델이 오디오 이해를 지원하지 않아 먼저 텍스트로 변환한 뒤 분석했습니다.',
    'ru': 'Выбранная модель не поддерживает понимание аудио, поэтому сначала выполнена '
        'расшифровка, затем анализ.',
    'fr': 'Le modèle sélectionné ne comprend pas l’audio : une transcription a été faite '
        'avant l’analyse.',
  },
  'dimModelMismatchDb': <String, String>{
    'zh': '当前为豆包维度，但所选模型不属于豆包。已拒绝请求，避免搜索工具跨维度串联。',
    'ja': '現在は豆包（Doubao）次元ですが、選択したモデルは豆包に属していません。'
        '検索ツールの次元またぎを防ぐため、リクエストを拒否しました。',
    'en': 'You are in the Doubao dimension, but the selected model is not a Doubao model. '
        'The request was rejected to prevent cross-dimension search tools.',
    'ko': '현재 더우바오 차원이지만 선택한 모델은 더우바오 모델이 아닙니다. '
        '검색 도구의 차원 간 혼용을 막기 위해 요청을 거부했습니다.',
    'ru': 'Выбрано измерение Doubao, но выбранная модель не относится к Doubao. '
        'Запрос отклонён, чтобы поисковые инструменты не смешивались между измерениями.',
    'fr': 'Vous êtes en dimension Doubao, mais le modèle sélectionné n’en fait pas partie. '
        'La requête a été refusée pour éviter tout mélange d’outils de recherche.',
  },
  'dimModelMismatchDs': <String, String>{
    'zh': '当前为 DeepSeek 维度，但所选模型属于豆包。已拒绝请求，避免搜索工具跨维度串联。',
    'ja': '現在は DeepSeek 次元ですが、選択したモデルは豆包に属しています。'
        '検索ツールの次元またぎを防ぐため、リクエストを拒否しました。',
    'en': 'You are in the DeepSeek dimension, but the selected model is a Doubao model. '
        'The request was rejected to prevent cross-dimension search tools.',
    'ko': '현재 DeepSeek 차원이지만 선택한 모델은 더우바오 모델입니다. '
        '검색 도구의 차원 간 혼용을 막기 위해 요청을 거부했습니다.',
    'ru': 'Выбрано измерение DeepSeek, но выбранная модель относится к Doubao. '
        'Запрос отклонён, чтобы поисковые инструменты не смешивались между измерениями.',
    'fr': 'Vous êtes en dimension DeepSeek, mais le modèle sélectionné appartient à Doubao. '
        'La requête a été refusée pour éviter tout mélange d’outils de recherche.',
  },
};

/// 取得指定语言的文案；args 依次替换 {0} {1} …
String dbLocalized(String lang, String key, [List<String> args = const <String>[]]) {
  final code = dsNormalizeLang(lang);
  final row = _dbMsgTable[key];
  if (row == null) return key;
  var text = row[code] ?? row['en'] ?? key;
  for (var i = 0; i < args.length; i++) {
    text = text.replaceAll('{$i}', args[i]);
  }
  return text;
}

// ------------------------------------------------------------
// 模型能力表（音频理解 / 视频理解）
//
// ★ 2026-11-25 七修（用户实证 + 官方模型页核对，推翻旧结论）：
//   doubao-seed-2-1-lite 是**原生全模态**模型，官方模型页原文
//   「原生支持文本、视觉、音频统一理解」，并单列音频输入单价（12 元/百万 tokens）。
//   所以旧表里「2.1 系列只支持视频、不支持音频」的判断是错的：
//     · 2.1-lite 支持音频理解，纯音频可直接 input_audio 送入；
//     · **带音轨的视频同样可以直接理解**（音画联合），不需要先转写、
//       更不允许剥离音轨降级成无声视频。
//   判定与视频侧对齐：白名单 + 家族前缀兜底 + 别名归一，
//   避免新版本日期（如 261015）或 doubao-seed-2.1-lite / doubao-2.1-lite
//   这类写法被硬白名单误拦。
//   另按用户规则补充「家族前缀白名单」（与视频理解的白名单前缀同一口径）：
//   doubao-seed-evolving ／ doubao-evo ／ doubao-seed-evo ／ doubao-evolving，
//   以及 doubao-seed 后接 (a-z) 或 (0-9) 的模型 id（doubao-seed-2-x 等）。
// ------------------------------------------------------------

/// 支持「音频理解」的模型：可直接把音频字节作为 input_audio 送入对话。
const Set<String> dbAudioUnderstandModels = <String>{
  'doubao-seed-2-0-mini-260428',
  'doubao-seed-2-0-lite-260428',
  'doubao-seed-2-1-lite-260915',
  'doubao-seed-2-2-turbo-261215',
};

/// 音频理解家族前缀（含点号 / 无 seed 的中转写法）：
/// 命中即认为具备音频理解，覆盖同家族的其它版本日期。
const List<String> dbAudioUnderstandPrefixes = <String>[
  'doubao-seed-2-1-lite',
  'doubao-seed-2.1-lite',
  'doubao-seed-2-2-turbo',
  'doubao-seed-2.2-turbo',
  'doubao-2-1-lite',
  'doubao-2.1-lite',
  'doubao-seed-2-0-lite',
  'doubao-seed-2.0-lite',
  'doubao-2-0-lite',
  'doubao-2.0-lite',
  'doubao-seed-2-0-mini',
  'doubao-seed-2.0-mini',
  'doubao-2-0-mini',
  'doubao-2.0-mini',
];

/// 音频理解家族前缀白名单（与视频理解的白名单前缀同一口径）：
///   doubao-seed-evolving ／ doubao-evo ／ doubao-seed-evo ／ doubao-evolving
///   以及 doubao-seed 后接 (a-z) 或 (0-9) 的模型 id。
/// 命中即认为该模型支持音频理解，覆盖同家族的所有版本。
const List<String> dbAudioUnderstandFamilyPrefixes = <String>[
  'doubao-seed-evolving',
  'doubao-evo',
  'doubao-seed-evo',
  'doubao-evolving',
];

/// 该模型 id 是否命中音频理解家族前缀白名单
/// （doubao-seed-evolving / doubao-evo / doubao-seed-evo / doubao-evolving
///  以及 doubao-seed 后接 a-z 或 0-9 的模型 id）。
bool dbAudioUnderstandPrefixMatch(String model) {
  final m = dbCanonicalModelValue(model).trim().toLowerCase();
  if (m.isEmpty) return false;
  for (final p in dbAudioUnderstandFamilyPrefixes) {
    if (m.startsWith(p)) return true;
  }
  return RegExp(r'^doubao-seed-[a-z0-9]').hasMatch(m);
}

/// 这是豆包维度下的音频理解兜底模型，如果用户没有明确修改，请勿修改这里的常量值
const String dbAudioFallbackModel = 'doubao-seed-2-1-lite-260915';

/// 支持「视频理解」的模型：可直接把视频字节作为 video_url 送入对话。
/// 同时具备音频理解（dbSupportsAudioInput）的模型，带音轨的视频可音画联合理解。
const Set<String> dbVideoUnderstandModels = <String>{
  'doubao-seed-2-0-mini-260428',
  'doubao-seed-2-0-lite-260428',
  'doubao-seed-2-1-lite-260915',
  'doubao-seed-2-1-turbo-260628',
  'doubao-seed-2-1-pro-260915',
  'doubao-seed-2-1-pro-260628',
  'doubao-seed-2-2-turbo-261215',
  'doubao-seed-evolving-latest-version',
  'deepseek-v4-1-flash-261017',
  'deepseek-v4-1-flash-1214-261214',
};

/// 该模型能否直接理解原始音频
///
/// 判定分四层（与视频侧一致，避免硬白名单误拦真实可用的模型）：
///   1) 别名归一（doubao-seed-2-1-lite → doubao-seed-2-1-lite-260915）；
///   2) 白名单 dbAudioUnderstandModels；
///   3) 家族前缀兜底 dbAudioUnderstandPrefixes（含 2.1-lite 全家族）；
///   4) 家族前缀白名单 dbAudioUnderstandPrefixMatch
///      （doubao-seed-evolving / doubao-evo / doubao-seed-evo / doubao-evolving
///       以及 doubao-seed 后接 a-z 或 0-9 的模型 id）。
bool dbSupportsAudioInput(String model) {
  final m = dbCanonicalModelValue(model).trim().toLowerCase();
  if (m.isEmpty) return false;
  if (dbAudioUnderstandModels.contains(m)) return true;
  for (final p in dbAudioUnderstandPrefixes) {
    if (m.startsWith(p)) return true;
  }
  if (dbAudioUnderstandPrefixMatch(m)) return true;
  return false;
}

/// 该模型能否理解「带音轨的视频」（音画联合理解）。
///
/// 视频理解白名单内的模型只要同时命中音频理解（白名单 + 家族前缀白名单）即为真：
/// 视频里的说话声、环境音与画面一起被理解，不需要先转写，也不允许剥离音轨。
bool dbSupportsAudioInVideo(String model) =>
    dbSupportsVideoInput(model) && dbSupportsAudioInput(model);

/// 该模型能否直接理解原始视频
///
/// 判定分两层：
///   1) 白名单（上面 dbVideoUnderstandModels，含前端展示用的清单）；
///   2) doubao-seed-2.x 系列前缀兜底 —— 实测 doubao-seed-2-1-lite-260915
///      等未列入白名单的版本同样能理解视频，硬白名单会误拦真实可用的模型。
bool dbSupportsVideoInput(String model) {
  final m = dbCanonicalModelValue(model).trim().toLowerCase();
  if (m.isEmpty) return false;
  if (dbVideoUnderstandModels.contains(m)) return true;
  if (m.startsWith('doubao-seed-evolving')) return true;
  return RegExp(r'^doubao-seed-2-[0-9a-z]').hasMatch(m);
}

/// 具备音频理解能力的模型清单（用于前端提示与错误话术）
List<String> get dbAudioCapableModels =>
    dbAudioUnderstandModels.toList(growable: false);

/// 具备视频理解能力的模型清单（用于前端提示与错误话术）
List<String> get dbVideoCapableModels =>
    dbVideoUnderstandModels.toList(growable: false);

/// 构造「开启深度思考」参数：让豆包在理解图片 / 音频 / 视频后
/// 先思考再回答。仅 doubao-seed 系列接受该字段。
Map<String, dynamic>? dbThinkingEnableParam(String model) {
  final prof = dbThinkingProfileOf(model);
  if (prof.model.isEmpty) return null;
  if (!prof.acceptsThinking || prof.alwaysThinking) return null;
  return <String, dynamic>{
    'thinking': <String, dynamic>{'type': 'enabled'},
  };
}

/// 明确关闭深度思考（仅 doubao-seed 系列接受该字段）。
/// 与 dbThinkingParam 的区别：不受 fastMode 开关约束，由调用方按需决定。
Map<String, dynamic>? dbThinkingDisableParam(String model) {
  final prof = dbThinkingProfileOf(model);
  if (prof.model.isEmpty) return null;
  if (!prof.acceptsThinking || prof.alwaysThinking) return null;
  return <String, dynamic>{
    'thinking': <String, dynamic>{'type': 'disabled'},
  };
}

/// 豆包自带联网搜索（Chat Completions 的 web_search_options）。
///
/// 与「联网内容插件」（Responses API，sources=douyin 等）是两条不同通道：
///   · 插件：仅 Responses API 支持，可指定抖音百科等信源，按次计费；
///   · 豆包搜索 Custom 版：Chat Completions 即可用，信源固定为豆包搜索，
///     每月 2 万次免费额度。
/// 用户关掉抖音百科、只开「联网搜索」时走这一条，不再调用 DeepSeek 官方
/// /v1/tools/search（那是另一套计费通道，与豆包模式无关）。
/// 方舟文档（docs.volcengine.com/docs/ark/web-search）明确：
///   「web_search_options：联网搜索开关。传入 {} 或包含任意子字段的 object
///     都会触发搜索准入判定」→ 这里直接给空对象，最不容易被网关拒绝。
/// 另外：tools 与 web_search_options 同时传入时，方舟只执行自定义工具、
/// 联网搜索不生效 —— 所以工具模式开启时不附加 web_search_options，
/// 改由模型调用 web_search / fetch 工具联网（见 chat_send.dart）。
/// ★ 修复：这里原先返回空 Map，等于「豆包联网搜索」根本没打开，
/// 豆包模式被迫退回 DeepSeek 搜索（用 DeepSeek Key 计费、还慢）。
/// 方舟 Chat Completions 的豆包自带搜索（月 2 万次免费额度）长这样：
///   "web_search_options": { "search_type": "auto" }
/// search_type 取值：auto（模型自行决定是否搜索）/ mandatory（强制搜索）
/// / disabled（关闭）。
Map<String, dynamic> dbWebSearchOptions({String searchType = 'auto'}) {
  var st = searchType.trim().toLowerCase();
  if (st != 'auto' && st != 'mandatory' && st != 'disabled') st = 'auto';
  logp('🌐 豆包原生搜索选项: search_type=$st');
  return <String, dynamic>{'search_type': st};
}

/// 图片内容片段（data URL 直传，模型自己看原图，不做二次转述）
Map<String, dynamic> dbImagePart(String mime, String base64) => <String, dynamic>{
      'type': 'image_url',
      'image_url': <String, dynamic>{
        'url': 'data:${mime.isEmpty ? 'image/png' : mime};base64,$base64',
      },
    };

/// 音频内容片段（方舟原生音频理解输入）
Map<String, dynamic> dbAudioPart(String format, String base64) => <String, dynamic>{
      'type': 'input_audio',
      'input_audio': <String, dynamic>{
        'data': base64,
        'format': format.isEmpty ? 'mp3' : format,
      },
    };

/// 视频内容片段（方舟原生视频理解输入）
Map<String, dynamic> dbVideoPart(String mime, String base64) => <String, dynamic>{
      'type': 'video_url',
      'video_url': <String, dynamic>{
        'url': 'data:${mime.isEmpty ? 'video/mp4' : mime};base64,$base64',
      },
    };

/// 音频字节直接送方舟理解时的格式名（与 _audioFormatOf 保持一致的取值域）
String dbAudioFormatOf(String fileName) => _audioFormatOf(fileName);

/// 把任意来源音频规范成方舟可接受的 mp3；无法转换时原样返回并给出真实格式名。
/// 聊天链路（chat_send）需要它，因此以公开函数暴露。
Future<({List<int> bytes, String format})> dbPrepareAudioForArk(
    List<int> audio, String fileName) async {
  final converted = await _ensureMp3Bytes(audio, fileName);
  if (!identical(converted, audio) && converted.isNotEmpty) {
    return (bytes: converted, format: 'mp3');
  }
  return (bytes: audio, format: _audioFormatOf(fileName));
}

// ------------------------------------------------------------
// 配置（明文 JSON，存放在 .sts 内）
// ------------------------------------------------------------
String get dbConfigFile => '$dsChatDir/doubao_config.sts';
String get dbVideoTasksFile => '$dsChatDir/doubao_video_tasks.sts';

/// 端到端实时语音的公版精品音色（Vivi / 小何 / 云舟 / 小天）只保证中文与英语。
///
/// 目标语言是其它语种时必须**完全不指定 voice**，让服务端复刻说话人本音或
/// 由模型自选音色；一旦硬塞中文精品音色，`session.create` 会被服务端以
/// 「当前音色不支持回复该语言」直接拒绝，用户看到的就是通话建立失败。
///
/// 入参用原始语言码（zh-CN / ja / en-US / auto 等），不做 6 语言归一化——
/// 归一化会把 ja/ko/fr 全部折叠成 zh，正好抹掉这里要判断的信息。
bool dbDuplexVoiceLangOk(String lang) {
  final t = lang.trim().toLowerCase().replaceAll('_', '-');
  if (t.isEmpty || t == 'auto') return true;
  if (t == 'zhen') return true;
  final head = t.split('-').first;
  return head == 'zh' || head == 'en' || head == 'cmn' || head == 'yue';
}

/// 把 S2S-O 旧版音色（jupiter，官方仅中文）归一化到 S2S 全双工多语种音色（uranus）。
/// 旧版音色在非中文对话时会被服务端拒绝（"当前音色不支持回复该语言"）。
String dbNormalizeDuplexVoice(String v) {
  final t = v.trim();
  switch (t) {
    case 'zh_female_vv_jupiter_bigtts':
      return 'zh_female_vv_uranus_bigtts'; // Vivi 2.0（30+ 语种）
    case 'zh_female_xiaohe_jupiter_bigtts':
      return 'zh_female_xiaohe_uranus_bigtts'; // 小何 2.0
    case 'zh_male_yunzhou_jupiter_bigtts':
      return 'zh_male_m191_uranus_bigtts'; // 云舟 2.0
    case 'zh_male_xiaotian_jupiter_bigtts':
      return 'zh_male_taocheng_uranus_bigtts'; // 小天 2.0
    default:
      return t;
  }
}

class DbConfig {
  String apiKey;
  String imgKey;
  String audioGenApiKey;
  String baseUrl;
  String chatModel;
  String imageModel;
  String videoModel;
  String ttsModel;
  String podcastModel;
  String asrModel;
  String translateModel;
  String translateApiKey;
  String realtimeModel;
  String voice;
  String voiceB;
  String ttsResourceId;
  bool watermark;
  bool autoRouteAudio;
  /// 快速模式：为 true 时对豆包语言模型关闭深度思考
  /// （实测可把首字正文从 16.8s 降到 0.86s）
  bool fastMode;
  List<String> customModels;

  /// 联网内容插件信源（抖音百科 / 头条图文 / 墨迹天气 / 全网检索）。
  /// 仅豆包模式生效，且仅走 Responses API（插件不支持 Chat Completions）。
  /// 留空 = 不启用联网内容插件，保持原有 Chat API 行为。
  List<String> webSources;

  /// 抖音百科搜索「总开关」（工具栏豆包按钮控制）。
  /// 关闭时即使 [webSources] 里还留着 douyin，也一律视为未启用 ——
  /// 总闸拔了，空调（信源开关）就打不开。
  bool wikiEnabled;

  // ---- 端到端实时语音（Seeduplex）----
  /// 全双工通话音色；留空则沿用 [voice]
  String duplexVoice;
  /// 全双工通话系统提示词；留空则使用内置提示词
  String duplexInstructions;
  /// 全双工通话输出语言（zh/ja/en/ko/ru/fr）
  String duplexLang;
  /// Seeduplex 专用 API Key（豆包语音控制台，非方舟 Key）
  String duplexApiKey;
  /// 唱歌能力（enable_music：检索曲库提升唱歌表现，端到端模型内能力）
  bool duplexMusic;
  /// 内置联网（enable_volc_websearch：需控制台开通融合信息搜索，默认关闭避免额外额度）
  bool duplexWebsearch;
  /// 联网搜索 API Key（融合信息搜索，开启 enable_volc_websearch 后需配置）
  String duplexWebsearchApiKey;
  /// 豆包搜索 Global 版 API Key（与方舟 Key、DeepSeek Key 完全独立）。
  /// 仅豆包维度使用；每月 500 次免费，超出 0.020 元/次（官方）。
  String doubaoSearchApiKey;
  /// 同声传译 2.0 API Key（OpenSpeech 新版控制台 X-Api-Key）。
  String astApiKey;
  /// 同声传译资源 ID，官方固定值 volc.service_type.10053。
  String astResourceId;
  /// 输出语速（speech_rate，[-50,100]，0 为默认）
  int duplexSpeechRate;

  // ---- RTC AI 音视频互动 ----
  /// RTC 应用 AppId（控制台 > 实时音视频）
  String rtcAppId;
  /// 火山引擎 AK / SK（用于 RTC OpenAPI V4 签名）
  String rtcAccessKey;
  String rtcSecretKey;
  /// 默认房间号
  String rtcRoomId;
  /// 端到端语音服务的 APP ID / Access Token（RTC 侧 app 鉴权）
  String s2sAppId;
  String s2sToken;

  DbConfig({
    this.apiKey = '',
    this.imgKey = '',
    this.audioGenApiKey = '',
    this.baseUrl = DB_DEFAULT_BASE,
    this.chatModel = DB_DEFAULT_CHAT_MODEL,
    this.imageModel = DB_DEFAULT_IMAGE_MODEL,
    this.videoModel = DB_DEFAULT_VIDEO_MODEL,
    this.ttsModel = DB_DEFAULT_TTS_MODEL,
    this.podcastModel = DB_DEFAULT_PODCAST_MODEL,
    this.asrModel = DB_DEFAULT_ASR_MODEL,
    this.translateModel = 'Doubao-Seed-Translation',
    this.translateApiKey = '',
    this.realtimeModel = DB_DEFAULT_REALTIME_MODEL,
    this.voice = DB_DEFAULT_VOICE,
    this.voiceB = DB_DEFAULT_VOICE_B,
    this.ttsResourceId = '',
    this.watermark = false,
    this.autoRouteAudio = true,
    this.fastMode = true,
    this.duplexVoice = 'zh_female_vv_uranus_bigtts',
    this.duplexInstructions = '',
    this.duplexLang = 'zh',
    this.duplexApiKey = '',
    this.duplexMusic = false,
    this.duplexWebsearch = false,
    this.duplexWebsearchApiKey = '',
    this.doubaoSearchApiKey = '',
    this.astApiKey = '',
    this.astResourceId = 'volc.service_type.10053',
    this.duplexSpeechRate = 0,
    this.rtcAppId = '',
    this.rtcAccessKey = '',
    this.rtcSecretKey = '',
    this.rtcRoomId = '',
    this.s2sAppId = '',
    this.s2sToken = '',
    List<String>? customModels,
    List<String>? webSources,
    this.wikiEnabled = false,
  })  : customModels = customModels ?? <String>[],
        webSources = webSources ?? <String>[];

  /// 落盘前必须 AES-256-GCM 加密的字段（内存里始终是明文）。
  /// 覆盖 DbConfig 的全部 API Key / 密钥类字段，一个不落。
  static const List<String> secretFields = <String>[
    'apiKey',
    'imgKey',
    'audioGenApiKey',
    'translateApiKey',
    'duplexApiKey',
    'duplexWebsearchApiKey',
    'doubaoSearchApiKey',
    'astApiKey',
    'rtcAccessKey',
    'rtcSecretKey',
    's2sToken',
  ];

  Map<String, dynamic> toJson() {
    final j = <String, dynamic>{
        'apiKey': apiKey,
        'imgKey': imgKey,
        'audioGenApiKey': audioGenApiKey,
        'baseUrl': baseUrl,
        'chatModel': chatModel,
        'imageModel': imageModel,
        'videoModel': videoModel,
        'ttsModel': ttsModel,
        'podcastModel': podcastModel,
        'asrModel': asrModel,
        'translateModel': translateModel,
        'translateApiKey': translateApiKey,
        'realtimeModel': realtimeModel,
        'voice': voice,
        'voiceB': voiceB,
        'ttsResourceId': ttsResourceId,
        'watermark': watermark,
        'autoRouteAudio': autoRouteAudio,
        'fastMode': fastMode,
        'duplexVoice': duplexVoice,
        'duplexInstructions': duplexInstructions,
        'duplexLang': duplexLang,
        'duplexApiKey': duplexApiKey,
        'duplexMusic': duplexMusic,
        'duplexWebsearch': duplexWebsearch,
        'duplexWebsearchApiKey': duplexWebsearchApiKey,
        'doubaoSearchApiKey': doubaoSearchApiKey,
        'astApiKey': astApiKey,
        'astResourceId': astResourceId,
        'duplexSpeechRate': duplexSpeechRate,
        'rtcAppId': rtcAppId,
        'rtcAccessKey': rtcAccessKey,
        'rtcSecretKey': rtcSecretKey,
        'rtcRoomId': rtcRoomId,
        's2sAppId': s2sAppId,
        's2sToken': s2sToken,
        'customModels': customModels,
        'webSources': webSources,
        'wikiEnabled': wikiEnabled,
    };
    // 落盘前把密钥字段逐个加密成 base64(iv):base64(ciphertext):base64(tag)
    for (final field in secretFields) {
      final v = j[field];
      if (v is String) j[field] = encryptApiKeyValue(v);
    }
    return j;
  }

  factory DbConfig.fromJson(Map<String, dynamic> j) {
    // 读路径：先逐个把密文字段解回明文（老明文值原样返回，不回写文件）
    final secret = <String, String>{
      for (final field in secretFields)
        field: decryptApiKeyValue(mStr(j, field)),
    };
    return DbConfig(
        apiKey: secret['apiKey'] ?? '',
        imgKey: secret['imgKey'] ?? '',
        audioGenApiKey: secret['audioGenApiKey'] ?? '',
        baseUrl: trimOr(mStr(j, 'baseUrl'), DB_DEFAULT_BASE),
        chatModel: trimOr(mStr(j, 'chatModel'), DB_DEFAULT_CHAT_MODEL),
        imageModel: trimOr(mStr(j, 'imageModel'), DB_DEFAULT_IMAGE_MODEL),
        videoModel: trimOr(mStr(j, 'videoModel'), DB_DEFAULT_VIDEO_MODEL),
        ttsModel: trimOr(mStr(j, 'ttsModel'), DB_DEFAULT_TTS_MODEL),
        podcastModel: trimOr(mStr(j, 'podcastModel'), DB_DEFAULT_PODCAST_MODEL),
        asrModel: trimOr(mStr(j, 'asrModel'), DB_DEFAULT_ASR_MODEL),
        translateModel: trimOr(mStr(j, 'translateModel'), 'Doubao-Seed-Translation'),
        translateApiKey: secret['translateApiKey'] ?? '',
        realtimeModel:
            trimOr(mStr(j, 'realtimeModel'), DB_DEFAULT_REALTIME_MODEL),
        voice: trimOr(mStr(j, 'voice'), DB_DEFAULT_VOICE),
        voiceB: trimOr(mStr(j, 'voiceB'), DB_DEFAULT_VOICE_B),
        ttsResourceId: mStr(j, 'ttsResourceId'),
        watermark: mBool(j, 'watermark'),
        autoRouteAudio: mBool(j, 'autoRouteAudio', true),
        fastMode: mBool(j, 'fastMode', true),
        duplexVoice: dbNormalizeDuplexVoice(mStr(j, 'duplexVoice')),
        duplexInstructions: mStr(j, 'duplexInstructions'),
        duplexLang: trimOr(mStr(j, 'duplexLang'), 'zh'),
        duplexApiKey: secret['duplexApiKey'] ?? '',
        duplexMusic: mBool(j, 'duplexMusic'),
        duplexWebsearch: mBool(j, 'duplexWebsearch'),
        duplexWebsearchApiKey: secret['duplexWebsearchApiKey'] ?? '',
        doubaoSearchApiKey: secret['doubaoSearchApiKey'] ?? '',
        astApiKey: secret['astApiKey'] ?? '',
        astResourceId: trimOr(
            mStr(j, 'astResourceId'), 'volc.service_type.10053'),
        duplexSpeechRate: int.tryParse('${j['duplexSpeechRate'] ?? ''}') ?? 0,
        rtcAppId: mStr(j, 'rtcAppId'),
        rtcAccessKey: secret['rtcAccessKey'] ?? '',
        rtcSecretKey: secret['rtcSecretKey'] ?? '',
        rtcRoomId: mStr(j, 'rtcRoomId'),
        s2sAppId: mStr(j, 's2sAppId'),
        s2sToken: secret['s2sToken'] ?? '',
        customModels: asList(j['customModels']).map((e) => '$e').toList(),
        webSources: dbWikiNormalizeSources(
            asList(j['webSources']).map((e) => '$e')),
        wikiEnabled: mBool(j, 'wikiEnabled'),
    );
  }
}

DbConfig? _dbCfgCache;
String _dbCfgCacheRaw = '';

DbConfig getDbConfig() {
  try {
    final f = File(dbConfigFile);
    if (!f.existsSync()) {
      return _dbCfgCache ?? DbConfig();
    }
    final raw = f.readAsStringSync();
    if (_dbCfgCache != null && raw == _dbCfgCacheRaw) return _dbCfgCache!;
    final map = asMap(jsonDecode(raw));
    final cfg = DbConfig.fromJson(map);
    // 读路径自动迁移：旧明文 Key → AES-256-GCM 密文并写回磁盘（无 UI）。
    // 已是密文的字段不动；写回失败按 fail_keep_origin 保留原值。
    if (migrateLegacySecretsInPlace(map, DbConfig.secretFields)) {
      final migratedRaw = const JsonEncoder.withIndent('  ').convert(map);
      if (writeConfigFileSafely(dbConfigFile, migratedRaw)) {
        try {
          Process.runSync('chmod', ['600', dbConfigFile]);
        } catch (_) {}
        _dbCfgCache = cfg;
        _dbCfgCacheRaw = migratedRaw;
        return cfg;
      }
    }
    _dbCfgCache = cfg;
    _dbCfgCacheRaw = raw;
    return cfg;
  } catch (e) {
    logp('⚠️ 豆包配置读取失败: $e');
    return DbConfig();
  }
}

bool saveDbConfig(DbConfig cfg) {
  try {
    ensureDir(dsChatDir);
    final raw = const JsonEncoder.withIndent('  ').convert(cfg.toJson());
    if (!writeConfigFileSafely(dbConfigFile, raw)) return false;
    Process.runSync('chmod', ['600', dbConfigFile]);
    _dbCfgCache = cfg;
    _dbCfgCacheRaw = raw;
    return true;
  } catch (e) {
    logp('❌ 豆包配置保存失败: $e');
    return false;
  }
}

/// 抖音百科「总开关 × 信源开关」串联后的有效信源。
/// 总闸关闭时返回空列表：设置里的抖音百科信源开关即便还勾着也一律失效。
List<String> dbWikiEffectiveSources() {
  final cfg = getDbConfig();
  if (!cfg.wikiEnabled) return const <String>[];
  return dbWikiNormalizeSources(cfg.webSources);
}

String dbBaseUrl(DbConfig? c) {
  var b = (c ?? getDbConfig()).baseUrl.trim();
  if (b.isEmpty) b = DB_DEFAULT_BASE;
  while (b.endsWith('/')) {
    b = b.substring(0, b.length - 1);
  }
  return b;
}

String dbChatEndpoint() => '${dbBaseUrl(null)}/chat/completions';

/// 快速模式参数：返回需要附加到方舟请求体里的 thinking 字段。
///  · fastMode 关闭 → 返回 null（保留模型默认的深度思考）
///  · 仅对 doubao-seed 系列附加（方舟部分第三方模型不接受该字段）
Map<String, dynamic>? dbThinkingParam(String model) {
  final cfg = getDbConfig();
  if (!cfg.fastMode) return null;
  // 用能力表判定，而不是「doubao-seed 前缀」：
  // 部分第三方模型（glm-5-3 / kimi）不接受 thinking 字段，传了就是 400。
  final prof = dbThinkingProfileOf(model);
  if (!prof.acceptsThinking || prof.alwaysThinking) return null;
  return <String, dynamic>{'type': 'disabled'};
}

/// reasoning_effort：方舟「调节思考长度」的旋钮（Chat API 字段）。
///
/// 这是降低思考链卡顿的第一杠杆：summary 型模型的包间延迟与
/// 思维链总长度正相关，把默认 high 降到 medium/low，整段思考的
/// 突发块数明显减少，配合 DbThinkSmoother 的节拍重排，
/// 前端看到的就是连续滚动而不是「停一下蹦一段」。
///
/// 返回 null 表示本次不传（不支持的模型 / 快速模式已关闭思考）。
String? dbReasoningEffortParam(String model,
    {int level = 30, String mode = 'auto'}) {
  final prof = dbThinkingProfileOf(model);
  if (!prof.supportsEffort) return null;
  final cfg = getDbConfig();
  // 快速模式 = 明确不思考，再传 effort 没有意义
  if (mode == 'off' || (mode == 'auto' && cfg.fastMode)) return null;
  var e = dbEffortFromLevel(level, prof);
  if (e.isEmpty) return null;
  // ★ 深度思考按钮已经开启时，minimal / none 在方舟和 DeepSeek 文档里
  //   都表示「关闭思考、直接回答」。用户明确开启深度思考后，低推理等级
  //   也不能把思考关掉，最低必须落到 low（真正开启思考）。
  if (mode == 'on' && (e == 'minimal' || e == 'none')) e = 'low';
  return e;
}

/// Responses API 的思考参数：thinking.type + reasoning.effort。
/// Chat Completions 用 reasoning_effort；Responses API 必须用 reasoning 对象，
/// 两者不能混用，否则会被方舟判为未知字段。
Map<String, dynamic> dbResponsesThinkingBody(
  String model, {
  required bool deepThink,
  int level = 30,
}) {
  final out = <String, dynamic>{
    'thinking': <String, dynamic>{'type': deepThink ? 'enabled' : 'disabled'},
  };
  if (deepThink) {
    // 未知 / 自定义模型没有能力表时也要给出 effort；上游不支持会在
    // doubao_wiki 的 400 降级里自动摘除，不能因此静默不思考。
    final effort = dbReasoningEffortParam(model, level: level, mode: 'on') ?? 'high';
    out['reasoning'] = <String, dynamic>{'effort': effort};
  }
  return out;
}

/// 该模型是否属于豆包（方舟）目录 —— 用于普通聊天里的自动路由判定
bool dbIsChatModel(String model) {
  final m = model.trim();
  if (m.isEmpty) return false;
  final cfg = getDbConfig();
  for (final s in dbModelCatalog) {
    if (s.value == m) return s.cat == 'chat';
  }
  for (final custom in cfg.customModels) {
    if (custom.trim() == m) return true;
  }
  // 常见方舟语言模型前缀兜底（自定义接入时无需逐个登记）
  if (m.startsWith('glm-') ||
      m.startsWith('doubao-seed') ||
      m.startsWith('doubao-1') ||
      m.startsWith('doubao-pro') ||
      m.startsWith('doubao-lite') ||
      m.startsWith('coze-2-2-turbo') ||
      m.startsWith('coze-2.2-turbo')) {
    return true;
  }
  return false;
}

// ------------------------------------------------------------
// HTTP 基础
// ------------------------------------------------------------
Future<({int code, List<int> bytes})> _httpRaw(
  String method,
  String url, {
  Map<String, String>? headers,
  List<int>? body,
  Duration timeout = const Duration(seconds: 180),
}) async {
  Future<({int code, List<int> bytes})> once(HttpClient client) async {
    final req = await client.openUrl(method, Uri.parse(url)).timeout(timeout);
    headers?.forEach((k, v) => req.headers.set(k, v));
    if (body != null && body.isNotEmpty) req.add(body);
    final resp = await req.close().timeout(timeout);
    final bytes = await resp.fold<List<int>>([], (a, b) => a..addAll(b));
    return (code: resp.statusCode, bytes: bytes);
  }

  try {
    return await once(globalHTTPClientWithTimeout);
  } catch (e) {
    // 代理失效 / DNS 抖动：直连再试一次，避免整个请求直接失败。
    if (!dbIsConnectFailure(e)) rethrow;
    logp('🔁 HTTP 连接失败，改用直连重试一次: $method $url ($e)');
    return once(directHTTPClient);
  }
}

String _errFromBytes(List<int> bytes) {
  final txt = utf8.decode(bytes, allowMalformed: true);
  try {
    final j = asMap(jsonDecode(txt));
    final e = asMap(j['error']);
    final msg = mStr(e, 'message');
    if (msg.isNotEmpty) return msg;
    final m2 = mStr(j, 'message');
    if (m2.isNotEmpty) return m2;
    final code = mStr(j, 'code');
    if (code.isNotEmpty) return '$code ${mStr(j, 'msg')}'.trim();
  } catch (_) {}
  return truncateBytes(txt, 400);
}

Map<String, String> _jsonHeaders(String key, {Map<String, String>? extra}) {
  final h = <String, String>{
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ${key.trim()}',
  };
  if (extra != null) h.addAll(extra);
  return h;
}

/// 统一错误文本（去掉 Exception: 前缀，前端直接展示）
String dbErrText(Object e) {
  var s = '$e';
  const p = 'Exception: ';
  if (s.startsWith(p)) s = s.substring(p.length);
  return s;
}

void _requireKey(DbConfig cfg) {
  if (cfg.apiKey.trim().isEmpty) {
    throw Exception('豆包 API Key 未设置，请先在设置中填写。');
  }
}

// ------------------------------------------------------------
// 聊天（非流式，内部使用：剧本生成 / 语音通话回复）
// ------------------------------------------------------------
Future<String> dbChatText(
  String systemPrompt,
  List<Map<String, dynamic>> messages, {
  String? model,
  int maxTokens = 8192,
  double temperature = 0.8,
  Duration timeout = const Duration(seconds: 120),
}) async {
  final r = await dbChatTextWithUsage(systemPrompt, messages,
      model: model,
      maxTokens: maxTokens,
      temperature: temperature,
      timeout: timeout);
  return r.text;
}

/// 同 dbChatText，但同时返回方舟响应中的原始 usage（JSON 值，可能为 null）。
/// 用于需要计费/用量显示的调用方（如翻译按钮）。
Future<({String text, dynamic usage})> dbChatTextWithUsage(
  String systemPrompt,
  List<Map<String, dynamic>> messages, {
  String? model,
  int maxTokens = 8192,
  double temperature = 0.8,
  Duration timeout = const Duration(seconds: 120),
}) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  final useModel = trimOr(model, cfg.chatModel);
  final msgs = <Map<String, dynamic>>[];
  if (systemPrompt.trim().isNotEmpty) {
    msgs.add({'role': 'system', 'content': systemPrompt});
  }
  msgs.addAll(messages);
  final body = <String, dynamic>{
    'model': useModel,
    'messages': msgs,
    'stream': false,
    'max_tokens': maxTokens,
    'temperature': dbEffectiveTemperature(useModel, temperature),
  };
  final r = await _httpRaw('POST', dbChatEndpoint(),
      headers: _jsonHeaders(cfg.apiKey),
      body: utf8.encode(jsonEncode(body)),
      timeout: timeout);
  if (r.code != 200) {
    throw Exception('豆包 API HTTP ${r.code}: ${_errFromBytes(r.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final choices = asList(j['choices']);
  if (choices.isEmpty) throw Exception('豆包 API 返回了空响应');
  final msg = asMap(asMap(choices[0])['message']);
  final c = mStr(msg, 'content');
  final usage = j['usage'];
  if (c.trim().isEmpty) {
    final rc = mStr(msg, 'reasoning_content');
    if (rc.trim().isNotEmpty) return (text: rc, usage: usage);
  }
  return (text: c, usage: usage);
}

/// 单轮直连方舟：支持多模态 content（图片 / 音频 / 视频）与深度思考开关。
/// 该函数只访问豆包（火山方舟），任何时候都不会触及 DeepSeek 接口。
Future<String> _dbChatRawOnce(
  DbConfig cfg,
  String model,
  List<Map<String, dynamic>> messages, {
  int maxTokens = 8192,
  double temperature = 0.8,
  bool thinking = false,
  String systemPrompt = '',
  Duration timeout = const Duration(seconds: 180),
}) async {
  _requireKey(cfg);
  final msgs = <Map<String, dynamic>>[];
  if (systemPrompt.trim().isNotEmpty) {
    msgs.add({'role': 'system', 'content': systemPrompt});
  }
  msgs.addAll(messages);
  final body = <String, dynamic>{
    'model': model,
    'messages': msgs,
    'stream': false,
    'max_tokens': maxTokens,
    'temperature': dbEffectiveTemperature(model, temperature),
    if (thinking) 'thinking': <String, dynamic>{'type': 'enabled'},
  };
  final r = await _httpRaw('POST', dbChatEndpoint(),
      headers: _jsonHeaders(cfg.apiKey),
      body: utf8.encode(jsonEncode(body)),
      timeout: timeout);
  if (r.code != 200) {
    throw Exception('豆包 API HTTP ${r.code}: ${_errFromBytes(r.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final choices = asList(j['choices']);
  if (choices.isEmpty) throw Exception('豆包 API 返回了空响应');
  final msg = asMap(asMap(choices[0])['message']);
  final c = mStr(msg, 'content');
  if (c.trim().isEmpty) {
    final rc = mStr(msg, 'reasoning_content');
    if (rc.trim().isNotEmpty) return rc;
  }
  return c;
}

// ------------------------------------------------------------
// 生成物落盘（统一进 ds_files/blob + 元数据）
// ------------------------------------------------------------
String _pickExt(String name, String fallback) {
  final i = name.lastIndexOf('.');
  if (i > 0 && i < name.length - 1) {
    final ext = name.substring(i + 1).toLowerCase();
    if (RegExp(r'^[a-z0-9]{1,6}$').hasMatch(ext)) return ext;
  }
  return fallback;
}

DsFileMeta? saveDbBlob(
  List<int> bytes,
  String name,
  String mime,
  String category, {
  String source = 'doubao',
  String prompt = '',
}) {
  if (bytes.isEmpty) return null;
  try {
    var ext = _pickExt(name, _extByMime(mime));
    var fileName = sanitizeFileName(name.trim());
    if (fileName.isEmpty) fileName = 'doubao_${DateTime.now().millisecondsSinceEpoch}';
    // 音频类生成物：扩展名必须服从真实 MIME/文件头，不能因为调用方
    // 还带着旧 .mp3 名字就把 WAV 写成 mp3。
    if (category == 'audio' && mime.toLowerCase().startsWith('audio/')) {
      final want = _extByMime(mime);
      if (want.isNotEmpty && !fileName.toLowerCase().endsWith('.$want')) {
        final dot = fileName.lastIndexOf('.');
        final stem = dot > 0 ? fileName.substring(0, dot) : fileName;
        fileName = '$stem.$want';
        ext = want;
      }
    }
    if (!fileName.toLowerCase().endsWith('.$ext')) fileName = '$fileName.$ext';
    final fileID = 'f_${fmtStamp14(DateTime.now())}_${randomHex(6)}';
    final relDir = '${fileID.substring(0, 2)}/$fileID';
    final relPath = '$relDir/$fileName';
    final absPath = '$DSFilesBlobDir/$relPath';
    ensureDir('$DSFilesBlobDir/$relDir');
    // ★ 按用户要求：生成物直接明文写入 ds_files，磁盘上可直接打开/下载。
    //   不再做文件级 AES-GCM 加密；旧版已加密的 KEWEFILE1 文件仍可读取。
    File(absPath).writeAsBytesSync(bytes);
    final meta = DsFileMeta(
      id: fileID,
      name: fileName,
      size: bytes.length,
      mimeType: mime,
      category: category,
      createdAt: rfc3339(DateTime.now()),
      relPath: relPath,
      source: source,
      prompt: prompt,
    );
    if (!saveDsFileMeta(meta)) {
      try {
        File(absPath).deleteSync();
      } catch (_) {}
      return null;
    }
    // 文件已经明文落盘，下载/预览直接走磁盘，不需要再做内存明文缓存。
    logp('💾 已保存豆包生成物: $relPath (${bytes.length} bytes, $mime)');
    return meta;
  } catch (e) {
    logp('❌ 豆包生成物保存失败: $e');
    return null;
  }
}

String _extByMime(String mime) {
  final m = mime.toLowerCase();
  if (m.contains('png')) return 'png';
  if (m.contains('jpeg') || m.contains('jpg')) return 'jpg';
  if (m.contains('webp')) return 'webp';
  if (m.contains('mp4')) return 'mp4';
  if (m.contains('webm')) return 'webm';
  if (m.contains('mpeg') || m.contains('mp3')) return 'mp3';
  if (m.contains('wav')) return 'wav';
  if (m.contains('ogg')) return 'ogg';
  return 'bin';
}

String _mimeByExtName(String name, String fallback) {
  final e = name.toLowerCase();
  if (e.endsWith('.png')) return 'image/png';
  if (e.endsWith('.jpg') || e.endsWith('.jpeg')) return 'image/jpeg';
  if (e.endsWith('.webp')) return 'image/webp';
  if (e.endsWith('.mp4')) return 'video/mp4';
  if (e.endsWith('.mp3')) return 'audio/mpeg';
  if (e.endsWith('.wav')) return 'audio/wav';
  return fallback;
}

Map<String, dynamic>? _fileJson(DsFileMeta? m) {
  if (m == null) return null;
  final j = m.toJson();
  j['url'] = '/api/ds-files/download?id=${m.id}';
  j['rawUrl'] = '/api/ds-files/download?id=${m.id}';
  return j;
}

/// 生成图立即回显用的内联预览（仅限图片本体，不落盘、不进历史）。
/// 大图不做 base64 回传，避免把移动端内存和接口响应撑爆。
String? _imagePreviewDataUrl(List<int> bytes, String mime,
    {int maxBytes = 10 * 1024 * 1024}) {
  if (bytes.isEmpty || bytes.length > maxBytes) return null;
  final safeMime = mime.startsWith('image/') ? mime : 'image/png';
  return 'data:$safeMime;base64,${base64.encode(bytes)}';
}

// ------------------------------------------------------------
// 图片尺寸：按比例计算合法像素（Seedream 显式尺寸模式）
// ------------------------------------------------------------
({int w, int h}) dbSizeForRatio(String ratio, String resolution) {
  var a = 1.0;
  var b = 1.0;
  final m = RegExp(r'^\s*(\d+(?:\.\d+)?)\s*[:：/xX*]\s*(\d+(?:\.\d+)?)\s*$')
      .firstMatch(ratio);
  if (m != null) {
    a = double.tryParse(m.group(1)!) ?? 1;
    b = double.tryParse(m.group(2)!) ?? 1;
  }
  if (a <= 0 || b <= 0) {
    a = 1;
    b = 1;
  }
  final r = (a / b).clamp(1 / 16, 16.0).toDouble();
  // 目标总像素：2K ≈ 2048²，4K ≈ 4096²（落在 Seedream 允许区间内）
  final target = resolution.toUpperCase() == '4K' ? 4096.0 * 4096.0 : 2048.0 * 2048.0;
  var w = math.sqrt(target * r);
  var h = w / r;
  int rnd(double v) => math.max(256, (v / 8).round() * 8);
  var wi = rnd(w);
  var hi = rnd(h);
  var px = wi * hi;
  const minPx = 3686400;
  const maxPx = 16777216;
  var guard = 0;
  while (px < minPx && guard++ < 64) {
    wi = rnd(wi * 1.08);
    hi = rnd(hi * 1.08);
    px = wi * hi;
  }
  guard = 0;
  while (px > maxPx && guard++ < 64) {
    wi = rnd(wi * 0.94);
    hi = rnd(hi * 0.94);
    px = wi * hi;
  }
  return (w: wi, h: hi);
}

String _ratioLabel(String ratio) {
  final m = RegExp(r'^\s*(\d+(?:\.\d+)?)\s*[:：/xX*]\s*(\d+(?:\.\d+)?)\s*$')
      .firstMatch(ratio);
  if (m == null) return '1:1';
  return '${m.group(1)}:${m.group(2)}';
}

/// 该图片模型是否支持 sequential_image_generation（组图参数）。
/// Seedream 4.0 系列支持；4.5 / 5.x 携带该参数会直接返回 HTTP 400。
bool dbSupportsSequentialImage(String model) {
  final m = model.toLowerCase();
  return m.contains('seedream-4-0') || m.contains('seedream-4.0');
}

// ------------------------------------------------------------
// 图片生成
// ------------------------------------------------------------
Future<Map<String, dynamic>> dbGenerateImage({
  required String prompt,
  required String name,
  required String ratio,
  String style = '',
  String customStyle = '',
  String model = '',
  String resolution = '2K',
  bool useRatio = true,
}) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  final p = prompt.trim();
  if (p.isEmpty) throw Exception('图片描述（提示词）为空');
  final useModel = trimOr(model, cfg.imageModel);
  var fullPrompt = p;
  final st = customStyle.trim().isNotEmpty ? customStyle.trim() : style.trim();
  if (st.isNotEmpty) fullPrompt = '$p\n\n【风格】$st';
  final rt = _ratioLabel(ratio);
  fullPrompt = '$fullPrompt\n\n【宽高比】$rt';

  Object size = resolution.toUpperCase() == '4K' ? '4K' : '2K';
  if (useRatio) {
    final s = dbSizeForRatio(rt, resolution);
    size = '${s.w}x${s.h}';
  }

  // 各模型对请求体的接受度不同：
  //   · Seedream 5.x（含 5.0-pro / 5.0-lite）与 4.5 不认识 sequential_image_generation，
  //     一旦携带就直接返回 HTTP 400（the parameter ... is not supported by the current model）；
  //   · 只有 Seedream 4.0 系列支持组图参数，且单图场景本来就不需要它。
  // 因此默认绝不携带该参数，仅对白名单模型附加，其余按「较全 → 最简」逐级降级重试。
  final preset = resolution.toUpperCase() == '4K' ? '4K' : '2K';
  // 首选组合＝实测已被方舟接受的最小参数集（像素 size + url + watermark），
  // 确保第一次请求就不会因多余字段被拒。
  List<Map<String, dynamic>> buildCandidates(String m) {
    final b = <String, dynamic>{'model': m, 'prompt': fullPrompt};
    final cs = <Map<String, dynamic>>[
      {...b, 'size': size, 'response_format': 'url', 'watermark': cfg.watermark},
      {...b, 'size': size, 'response_format': 'b64_json', 'watermark': cfg.watermark},
      {...b, 'size': preset, 'response_format': 'url', 'watermark': cfg.watermark},
      {...b, 'size': preset, 'watermark': cfg.watermark},
      {...b, 'size': preset},
      {...b},
    ];
    if (dbSupportsSequentialImage(m)) {
      cs.insert(0, {
        ...b,
        'size': size,
        'response_format': 'b64_json',
        'watermark': cfg.watermark,
        'sequential_image_generation': 'disabled',
      });
    }
    return cs;
  }

  // 模型可用性回退：账号未开通或模型已下线时方舟返回 HTTP 404
  // （the model or endpoint ... does not exist or you do not have access to it），
  // 此时按目录顺序换用其他图像模型，避免整次生图直接失败。
  final modelSeq = <String>[useModel];
  for (final spec in dbModelCatalog) {
    if (spec.cat == 'image' && !modelSeq.contains(spec.value)) {
      modelSeq.add(spec.value);
    }
  }
  var r = (code: 0, bytes: <int>[]);
  var lastErr = '';
  var usedModel = useModel;
  for (var mi = 0; mi < modelSeq.length; mi++) {
    final m = modelSeq[mi];
    if (mi > 0) logp('↩️ 豆包图片生成：$useModel 不可用 → 回退到 $m');
    final cs = buildCandidates(m);
    for (var i = 0; i < cs.length; i++) {
      try {
        final rr = await _httpRaw('POST', '${dbBaseUrl(cfg)}/images/generations',
            headers: _jsonHeaders(cfg.apiKey),
            body: utf8.encode(jsonEncode(cs[i])),
            timeout: const Duration(seconds: 240));
        r = rr;
        if (rr.code == 200) {
          usedModel = m;
          break;
        }
        lastErr = _errFromBytes(rr.bytes);
        logp('⚠️ 豆包画像生成 試行 ${i + 1}/${cs.length} [$m] 失敗（HTTP ${rr.code}）: $lastErr');
        // 404＝模型不可用，换参数无用；鉴权/额度/限流类同理
        if (rr.code != 400 && rr.code != 422) break;
      } catch (e) {
        lastErr = '$e';
        logp('⚠️ 豆包画像生成 試行 ${i + 1} [$m] 例外: $e');
      }
    }
    if (r.code == 200) break;
    // 仅「模型不存在/无权限」才换下一个模型，其余错误换模型同样无意义
    if (r.code != 404) break;
  }
  if (r.code != 200) {
    throw Exception('豆包图片生成失败（HTTP ${r.code}）：$lastErr');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final data = asList(j['data']);
  if (data.isEmpty) throw Exception('豆包图片生成：未返回图片数据');
  final first = asMap(data[0]);
  final b64 = mStr(first, 'b64_json');
  final url = mStr(first, 'url');
  List<int>? bytes;
  if (b64.isNotEmpty) {
    try {
      bytes = base64.decode(b64);
    } catch (e) {
      throw Exception('图片 base64 解码失败：$e');
    }
  } else if (url.isNotEmpty) {
    final dl = await _httpRaw('GET', url,
        timeout: const Duration(seconds: 180));
    if (dl.code != 200 || dl.bytes.isEmpty) {
      throw Exception('生成图片下载失败（HTTP ${dl.code}）');
    }
    bytes = dl.bytes;
  }
  if (bytes == null || bytes.isEmpty) {
    throw Exception('豆包图片生成：没有取到图片本体');
  }
  final outName = name.trim().isEmpty
      ? 'doubao_image_${fmtStamp14(DateTime.now())}'
      : name.trim();
  final meta = saveDbBlob(bytes, outName, _mimeByExtName(outName, 'image/png'),
      'image',
      source: 'doubao-image', prompt: p);
  if (meta == null) throw Exception('生成图片保存失败');
  return {
    'success': true,
    'file': _fileJson(meta),
    'preview': _imagePreviewDataUrl(bytes, meta.mimeType),
    'model': usedModel,
    'fallbackFrom': usedModel == useModel ? '' : useModel,
    'size': '$size',
    'ratio': rt,
    'style': st,
    'revisedPrompt': mStr(first, 'revised_prompt'),
  };
}

// ------------------------------------------------------------
// 图片编辑（豆包P图）：本地图片 + 指令 → 豆包修改 → 存回 ds_files/blob
//   走方舟 /images/generations 的 image 字段（参考图），默认用 Seedream 5.0 pro，
//   未开通时按目录顺序回退到其它图像模型；参数按「较全 → 最简」逐级降级。
// ------------------------------------------------------------
Future<Map<String, dynamic>> dbEditImage({
  required List<int> image,
  required String fileName,
  required String prompt,
  String model = '',
  String resolution = '2K',
}) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  if (image.length < 256) throw Exception('图片数据为空或过小，请重新选择图片');
  final p = prompt.trim();
  if (p.isEmpty) throw Exception('请填写P图要求（例如：把背景换成海边）');
  final useModel = trimOr(model, DB_DEFAULT_IMAGEEDIT_MODEL);
  final mime = _mimeByExtName(fileName, 'image/png');
  final dataUrl = 'data:$mime;base64,${base64.encode(image)}';
  final preset = resolution.toUpperCase() == '4K' ? '4K' : '2K';

  final modelSeq = <String>[useModel];
  for (final spec in dbModelCatalog) {
    if (spec.cat == 'imageedit' || spec.cat == 'image') {
      if (!modelSeq.contains(spec.value)) modelSeq.add(spec.value);
    }
  }

  var code = 0;
  var lastErr = '';
  var usedModel = useModel;
  var outBytes = <int>[];
  for (var mi = 0; mi < modelSeq.length; mi++) {
    final m = modelSeq[mi];
    if (mi > 0) logp('↩️ 豆包P图：$useModel 不可用 → 回退 $m');
    final base = <String, dynamic>{'model': m, 'prompt': p, 'image': dataUrl};
    // 首选组合＝实测已被方舟 5.0-pro 接受的最小参数集（preset + url 默认行为），
    // 确保第一次请求就不会因多余字段被拒；其余按「较全 → 最简」逐级降级。
    final candidates = <Map<String, dynamic>>[
      {...base, 'size': preset},
      {...base, 'size': preset, 'response_format': 'url'},
      {...base, 'size': preset, 'response_format': 'url', 'watermark': cfg.watermark},
      {...base, 'size': preset, 'watermark': cfg.watermark},
      {...base},
    ];
    for (var i = 0; i < candidates.length; i++) {
      try {
        final r = await _httpRaw('POST', '${dbBaseUrl(cfg)}/images/generations',
            headers: _jsonHeaders(cfg.apiKey),
            body: utf8.encode(jsonEncode(candidates[i])),
            timeout: const Duration(seconds: 300));
        code = r.code;
        if (r.code == 200) {
          final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
          final data = asList(j['data']);
          if (data.isEmpty) {
            lastErr = '豆包P图未返回图片数据';
            continue;
          }
          final first = asMap(data[0]);
          final b64 = mStr(first, 'b64_json');
          final url = mStr(first, 'url');
          var ob = <int>[];
          if (b64.isNotEmpty) {
            try {
              ob = base64.decode(b64);
            } catch (_) {
              ob = <int>[];
            }
          } else if (url.isNotEmpty) {
            final dl = await _httpRaw('GET', url,
                timeout: const Duration(seconds: 180));
            if (dl.code == 200) ob = dl.bytes;
          }
          if (ob.isEmpty) {
            lastErr = '豆包P图没有取到图片本体';
            continue;
          }
          outBytes = ob;
          usedModel = m;
          break;
        }
        lastErr = _errFromBytes(r.bytes);
        logp('⚠️ 豆包P图 第 ${i + 1}/${candidates.length} 次尝试 [$m] 失败（HTTP ${r.code}）：$lastErr');
        if (r.code != 400 && r.code != 422) break;
      } catch (e) {
        lastErr = '$e';
        logp('⚠️ 豆包P图 第 ${i + 1} 次尝试异常：$e');
      }
    }
    if (outBytes.isNotEmpty) break;
    if (code != 404) break;
  }
  if (outBytes.isEmpty) throw Exception('豆包P图失败（HTTP $code）：$lastErr');

  final outName = 'doubao_edit_${fmtStamp14(DateTime.now())}.png';
  final meta = saveDbBlob(outBytes, outName, 'image/png', 'image',
      source: 'doubao-image-edit', prompt: p);
  if (meta == null) throw Exception('P图结果保存失败');
  return {
    'success': true,
    'file': _fileJson(meta),
    'preview': _imagePreviewDataUrl(outBytes, 'image/png'),
    'model': usedModel,
    'fallbackFrom': usedModel == useModel ? '' : useModel,
    'prompt': p,
    'size': preset,
  };
}

// ------------------------------------------------------------
// 视频生成（异步任务）
// ------------------------------------------------------------
// 火山方舟 Seedance 参考素材上限（与官方文档 / README 保持一致）：
//   · 图片：单张必须小于 30MB；宽高 300–6000px；宽高比 0.4–2.5；
//     jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上另支持 heic/heif。
//   · 音频：单段不超过 15MB；wav/mp3；单段 2–30 秒（2.0 为 2–15 秒）；
//     总时长 2.6/2.5 不超过 30 秒、2.0 不超过 15 秒。
//   · 视频：单个不超过 200MB；mp4/mov。
//   · 整个请求体（图片 + 音频共用的 64MB 上限）不超过 64MB；
//     Base64 会使体积膨胀约 1/3，素材较多或较大时应改用公网 HTTPS URL。
const int dbVideoRefMaxBodyBytes = 64 * 1024 * 1024;
const int dbVideoRefMaxImageBytes = 30 * 1024 * 1024;
const int dbVideoRefMaxAudioBytes = 15 * 1024 * 1024;
const int dbVideoRefMaxVideoBytes = 200 * 1024 * 1024;
const int dbVideoRefMinSidePx = 300;
const int dbVideoRefMaxSidePx = 6000;

class _DbVideoRefLimits {
  final int maxImages;
  final int maxVideos;
  final int maxAudios;
  final int maxDuration;
  final bool allowHeif;
  const _DbVideoRefLimits(this.maxImages, this.maxVideos, this.maxAudios,
      this.maxDuration, this.allowHeif);
}

_DbVideoRefLimits _dbVideoRefLimitsFor(String lowerModel) {
  final isSeedance26 = lowerModel.contains('seedance-2-6');
  final isSeedance26Flash = isSeedance26 && lowerModel.contains('flash');
  final isSeedance25 = lowerModel.contains('seedance-2-5');
  final isSeedance25Flash = isSeedance25 && lowerModel.contains('flash');
  final isSeedance20 = lowerModel.contains('seedance-2-0');
  // 「Seedance-2.0 系列及以上」额外支持 heic、heif。
  final allowHeif = isSeedance26 || isSeedance25 || isSeedance20;
  if (isSeedance26Flash) {
    return _DbVideoRefLimits(10, 5, 5, 30, allowHeif);
  }
  if (isSeedance26 || (isSeedance25 && !isSeedance25Flash)) {
    return _DbVideoRefLimits(30, 10, 10, 30, allowHeif);
  }
  if (isSeedance25Flash) {
    return _DbVideoRefLimits(10, 5, 5, 30, allowHeif);
  }
  if (isSeedance20) {
    return _DbVideoRefLimits(9, 3, 3, 15, allowHeif);
  }
  return _DbVideoRefLimits(1, 1, 1, 15, false);
}

String _dbVideoRefMb(num bytes) =>
    '${(bytes / (1024 * 1024)).toStringAsFixed(1)}MB';

String _dbVideoRefSec(num seconds) => '${seconds.toStringAsFixed(1)} 秒';

List<Map<String, dynamic>> _loadVideoTasks() {
  try {
    final f = File(dbVideoTasksFile);
    if (!f.existsSync()) return <Map<String, dynamic>>[];
    final out = <Map<String, dynamic>>[];
    for (final line in f.readAsStringSync().split('\n')) {
      final t = line.trim();
      if (t.isEmpty) continue;
      out.add(asMap(jsonDecode(t)));
    }
    return out;
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
}

void _saveVideoTasks(List<Map<String, dynamic>> tasks) {
  try {
    ensureDir(dsChatDir);
    final sb = StringBuffer();
    for (final t in tasks) {
      sb.writeln(jsonEncode(t));
    }
    File(dbVideoTasksFile).writeAsStringSync(sb.toString());
  } catch (e) {
    logp('❌ 豆包视频任务保存失败: $e');
  }
}

Map<String, dynamic> _upsertVideoTask(String id, Map<String, dynamic> patch) {
  final tasks = _loadVideoTasks();
  Map<String, dynamic>? found;
  for (final t in tasks) {
    if (mStr(t, 'id') == id) {
      t.addAll(patch);
      found = t;
      break;
    }
  }
  if (found == null) {
    found = <String, dynamic>{'id': id, ...patch};
    tasks.insert(0, found);
  }
  while (tasks.length > 60) {
    tasks.removeLast();
  }
  _saveVideoTasks(tasks);
  return found;
}

Future<Map<String, dynamic>> dbCreateVideoTask({
  required String prompt,
  required String name,
  String mediaMode = 'text',
  String mediaDataUrl = '',
  List<Map<String, dynamic>> references = const <Map<String, dynamic>>[],
  String ratio = '16:9',
  String resolution = '720p',
  int duration = 5,
  bool generateAudio = true,
  String model = '',
}) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  final p = prompt.trim();
  if (p.isEmpty) throw Exception('视频描述（提示词）为空');
  const mediaTypes = <String, String>{
    'image': 'image_url',
    'audio': 'audio_url',
    'video': 'video_url',
  };
  final useModel = trimOr(model, cfg.videoModel);
  final lowerModel = useModel.toLowerCase().replaceAll('.', '-');
  final limits = _dbVideoRefLimitsFor(lowerModel);
  final refs = <Map<String, String>>[];
  for (final reference in references) {
    final type = (reference['type'] ?? '').toString().trim().toLowerCase();
    final url = (reference['url'] ?? '').toString().trim();
    if (!mediaTypes.containsKey(type) || url.isEmpty) {
      throw Exception('参考素材类型或地址无效');
    }
    refs.add(<String, String>{'type': type, 'url': url});
  }
  // Keep the original single-reference request shape working for existing clients.
  if (refs.isEmpty && mediaDataUrl.trim().isNotEmpty) {
    final type = mediaMode.trim().toLowerCase();
    if (!mediaTypes.containsKey(type)) {
      throw Exception('不支持的视频参考类型');
    }
    refs.add(<String, String>{'type': type, 'url': mediaDataUrl.trim()});
  }
  final counts = <String, int>{'image': 0, 'video': 0, 'audio': 0};
  var localAudioSeconds = 0.0;
  var localAudioClips = 0;
  for (final reference in refs) {
    final type = reference['type']!;
    final media = reference['url']!;
    counts[type] = counts[type]! + 1;
    if (media.startsWith('data:')) {
      final dataHeader = RegExp(
        r'^data:([a-zA-Z]+)/([a-zA-Z0-9.+-]+);base64,',
      ).firstMatch(media);
      if (dataHeader == null || dataHeader.group(1)!.toLowerCase() != type) {
        throw Exception('参考素材格式无效：Base64 需为 data:$type/…;base64, 形式');
      }
      final b64 = media.substring(dataHeader.end);
      final approxBytes = b64.length * 3 ~/ 4;
      final maxBytes = type == 'video'
          ? dbVideoRefMaxVideoBytes
          : type == 'image'
              ? dbVideoRefMaxImageBytes
              : dbVideoRefMaxAudioBytes;
      if (approxBytes > maxBytes + 3) {
        throw Exception(type == 'video'
            ? '单个参考视频不能超过 200MB'
            : type == 'image'
                ? '单张参考图片必须小于 30MB'
                : '单段参考音频不能超过 15MB');
      }
      final List<int> decoded;
      try {
        decoded = base64.decode(b64);
      } on FormatException {
        throw Exception('参考媒体不是有效的 base64 数据');
      }
      if (type == 'image') {
        // 单张图片「小于 30MB」：恰好 30MB 也超限。
        if (decoded.length >= dbVideoRefMaxImageBytes) {
          throw Exception(
              '单张参考图片必须小于 30MB（当前 ${_dbVideoRefMb(decoded.length)}）');
        }
        final fmt = sniffVideoRefImageFormat(decoded);
        if (fmt.isEmpty ||
            (!kVideoRefImageFormats.contains(fmt) &&
                !kVideoRefHeifFormats.contains(fmt))) {
          throw Exception(
              '参考图片格式不支持：仅支持 jpeg、png、webp、bmp、tiff、gif（Seedance 2.0 及以上另支持 heic、heif）');
        }
        if (kVideoRefHeifFormats.contains(fmt) && !limits.allowHeif) {
          throw Exception('当前模型不支持 HEIC/HEIF 参考图片：仅 Seedance 2.0 及以上支持');
        }
        final dim = readVideoRefImageSize(fmt, decoded);
        if (dim == null) {
          throw Exception('无法读取参考图片宽高，无法校验 300–6000px 与宽高比 0.4–2.5 的限制');
        }
        final w = dim.width;
        final h = dim.height;
        if (w < dbVideoRefMinSidePx ||
            w > dbVideoRefMaxSidePx ||
            h < dbVideoRefMinSidePx ||
            h > dbVideoRefMaxSidePx) {
          throw Exception('参考图片宽高需在 300–6000px 之间（当前 ${w}×${h}）');
        }
        // 宽高比（宽/高）需在 0.4–2.5 之间：用整数交叉相乘避免浮点误差。
        if (w * 10 < h * 4 || w * 10 > h * 25) {
          throw Exception('参考图片宽高比需在 0.4–2.5 之间（当前 ${w}×${h}）');
        }
      } else if (type == 'audio') {
        if (decoded.length > dbVideoRefMaxAudioBytes) {
          throw Exception(
              '单段参考音频不能超过 15MB（当前 ${_dbVideoRefMb(decoded.length)}）');
        }
        final af = audioFormatFromBytes(decoded);
        if (!kVideoRefAudioFormats.contains(af)) {
          throw Exception('参考音频格式不支持：仅支持 wav、mp3');
        }
        final sec = readVideoRefAudioDurationSeconds(af, decoded);
        if (sec == null) {
          throw Exception('无法读取参考音频时长，无法校验 2–${limits.maxDuration} 秒的限制');
        }
        if (sec < 2 - 1e-6 || sec > limits.maxDuration + 1e-6) {
          throw Exception(
              '参考音频单段时长需为 2–${limits.maxDuration} 秒（当前 ${_dbVideoRefSec(sec)}）');
        }
        localAudioSeconds += sec;
        localAudioClips++;
      } else if (type == 'video') {
        if (decoded.length > dbVideoRefMaxVideoBytes) {
          throw Exception(
              '单个参考视频不能超过 200MB（当前 ${_dbVideoRefMb(decoded.length)}）');
        }
        if (sniffVideoRefVideoFormat(decoded).isEmpty) {
          throw Exception('参考视频格式不支持：仅支持 mp4、mov');
        }
      }
    } else {
      final uri = Uri.tryParse(media);
      if (uri == null ||
          uri.scheme != 'https' ||
          uri.host.isEmpty ||
          uri.userInfo.isNotEmpty) {
        throw Exception('参考媒体 URL 必须是有效的 HTTPS 公网地址');
      }
    }
  }
  // 音频总时长：2.6 / 2.5 系列不超过 30 秒，2.0 系列不超过 15 秒。
  if (localAudioClips > 0 && localAudioSeconds > limits.maxDuration + 1e-6) {
    throw Exception(
        '参考音频总时长不能超过 ${limits.maxDuration} 秒（当前 ${_dbVideoRefSec(localAudioSeconds)}）');
  }
  if (counts['image']! > limits.maxImages ||
      counts['video']! > limits.maxVideos ||
      counts['audio']! > limits.maxAudios) {
    throw Exception(
      '参考素材数量超出模型上限（图片 ${limits.maxImages}、视频 ${limits.maxVideos}、音频 ${limits.maxAudios}）',
    );
  }
  if (lowerModel.contains('seedance-2-0') &&
      counts['audio']! > 0 &&
      counts['image']! + counts['video']! == 0) {
    throw Exception('Seedance 2.0 的音频参考必须同时包含至少一张图片或一个视频');
  }
  var res = resolution.trim().toLowerCase();
  if (res == '480p' || res == '720p' || res == '1080p' || res == '4k') {
    // ok
  } else {
    res = '720p';
  }
  final maxDur = limits.maxDuration;
  if (duration < 2 || duration > maxDur) {
    throw Exception('视频生成时长必须为 2 至 $maxDur 秒');
  }
  final dur = duration;
  final content = <Map<String, dynamic>>[
    {'type': 'text', 'text': p},
    for (final reference in refs)
      {
        'type': mediaTypes[reference['type']]!,
        mediaTypes[reference['type']]!: {'url': reference['url']},
        'role': 'reference_${reference['type']}',
      },
  ];
  final body = <String, dynamic>{
    'model': useModel,
    'content': content,
    'ratio': _ratioLabel(ratio),
    'resolution': res,
    'duration': dur,
    'generate_audio': generateAudio,
    'watermark': cfg.watermark,
  };
  logp('🎬 豆包動画生成: model=$useModel ratio=${body['ratio']} res=$res dur=$dur');
  // 整个请求体不超过 64MB（图片与音频共用；Base64 会使体积膨胀约 1/3）。
  // 这里按真正发往方舟的 JSON 字节数计算，包含提示词、URL 与全部 Base64 素材。
  final payload = utf8.encode(jsonEncode(body));
  if (payload.length > dbVideoRefMaxBodyBytes) {
    throw Exception(
        '参考素材请求体总大小超过 64MB 上限（当前 ${_dbVideoRefMb(payload.length)}；Base64 会使体积膨胀约 1/3），请减少素材或改用公网 HTTPS URL 传入');
  }
  final r = await _httpRaw('POST', '${dbBaseUrl(cfg)}/contents/generations/tasks',
      headers: _jsonHeaders(cfg.apiKey),
      body: payload,
      timeout: const Duration(seconds: 120));
  if (r.code != 200) {
    throw Exception('豆包视频任务创建失败（HTTP ${r.code}）：${_errFromBytes(r.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final taskID = mStr(j, 'id');
  if (taskID.isEmpty) {
    throw Exception('豆包视频任务：未返回任务 ID：${truncateBytes(jsonEncode(j), 300)}');
  }
  final nameOut = name.trim().isEmpty
      ? 'doubao_video_${fmtStamp14(DateTime.now())}'
      : name.trim();
  final task = _upsertVideoTask(taskID, {
    'status': 'queued',
    'name': nameOut,
    'prompt': p,
    'model': useModel,
    'mediaMode': refs.length == 1 ? refs.single['type'] : 'multiple',
    'referenceCount': refs.length,
    'ratio': body['ratio'],
    'resolution': res,
    'duration': dur,
    'createdAt': rfc3339(DateTime.now()),
    'fileId': '',
    'videoUrl': '',
  });
  return {'success': true, 'task': task};
}

Future<Map<String, dynamic>> dbPollVideoTask(String taskID) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  if (taskID.trim().isEmpty) throw Exception('任务 ID 为空');
  final r = await _httpRaw(
      'GET', '${dbBaseUrl(cfg)}/contents/generations/tasks/${Uri.encodeComponent(taskID)}',
      headers: _jsonHeaders(cfg.apiKey),
      timeout: const Duration(seconds: 90));
  if (r.code != 200) {
    throw Exception('豆包视频任务查询失败（HTTP ${r.code}）：${_errFromBytes(r.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final status = mStr(j, 'status');
  final content = asMap(j['content']);
  final videoUrl = mStr(content, 'video_url');
  final errMsg = asMap(j['error']);

  final tasks = _loadVideoTasks();
  Map<String, dynamic>? local;
  for (final t in tasks) {
    if (mStr(t, 'id') == taskID) {
      local = t;
      break;
    }
  }

  // 完成后下载落盘（只做一次）
  if (status == 'succeeded' &&
      videoUrl.isNotEmpty &&
      (local == null || mStr(local, 'fileId').isEmpty)) {
    final nm = local == null ? '' : mStr(local, 'name');
    final outName =
        nm.isEmpty ? 'doubao_video_${fmtStamp14(DateTime.now())}' : nm;
    final dl = await _httpRaw('GET', videoUrl,
        timeout: const Duration(seconds: 600));
    if (dl.code == 200 && dl.bytes.isNotEmpty) {
      final meta = saveDbBlob(
        dl.bytes,
        outName,
        'video/mp4',
        'video',
        source: 'doubao-video',
        prompt: local == null ? '' : mStr(local, 'prompt'),
      );
      if (meta != null) {
        local = _upsertVideoTask(taskID, {
          'status': status,
          'videoUrl': videoUrl,
          'fileId': meta.id,
          'file': _fileJson(meta),
          'updatedAt': rfc3339(DateTime.now()),
        });
      }
    } else {
      logp('⚠️ 豆包视频下载失败（HTTP ${dl.code}）');
    }
  }
  final updated = _upsertVideoTask(taskID, {
    'status': status.isEmpty ? mStr(local ?? {}, 'status') : status,
    'videoUrl': videoUrl.isEmpty ? mStr(local ?? {}, 'videoUrl') : videoUrl,
    'error': errMsg.isEmpty ? '' : _errFromBytes(utf8.encode(jsonEncode(errMsg))),
    'updatedAt': rfc3339(DateTime.now()),
  });
  return {
    'success': true,
    'task': {
      ...updated,
      if (mStr(updated, 'fileId').isEmpty && videoUrl.isNotEmpty) ...{
        'remoteUrl': videoUrl,
      },
    },
    'status': status,
  };
}

// ------------------------------------------------------------
// 语音合成（TTS / 播客 / 音频生成）
// ------------------------------------------------------------
// ------------------------------------------------------------
// 语音合成：Edge TTS 主通道 + 豆包回退
//   豆包 /audio/speech 在部分区域返回 404（端点不可用），
//   因此以 Edge TTS（Neural，免密钥）为主通道，豆包仅作回退。
// ------------------------------------------------------------
String _edgeLangOf(String text) {
  // ★ bug1 修复：旧实现是「首个命中的脚本决定整段语言」，
  //   纯汉字日语（無假名）会落到 zh，于是日语被中文音色朗读。
  //   统一委托 tts_lang.dart 的加权判定：
  //   假名 / 日语标点 / 日语高频汉字词 / 中文强标记 + 脚本比例。
  return ttsDetectLang(text, fallback: 'zh');
}

/// 语言 → 默认 Edge 音色。
/// ★ 唯一真源在 tts_lang.dart 的 ttsDefaultVoice，这里只做委托，
///   禁止在 doubao.dart 再维护第二份音色映射表（两处不一致＝音色错乱）。
String _edgeDefaultVoice(String lang) => ttsDefaultVoice(lang);

bool isNeuralVoice(String v) =>
    RegExp(r'^[a-z]{2}-[A-Z]{2}-\w+Neural$').hasMatch(v.trim());

/// 豆包音色（zh_female_xiaohe_uranus_bigtts 等）→ Edge Neural 音色
String edgeVoiceFor(String voice, {String lang = 'zh'}) {
  final v = voice.trim();
  if (isNeuralVoice(v)) return v;
  if (v.isEmpty) return _edgeDefaultVoice(lang);
  final low = v.toLowerCase();
  final male = low.contains('male') || low.contains('_m_') || v.contains('男');
  final l = lang.toLowerCase().split(RegExp(r'[-_]')).first;
  if (male) {
    switch (l) {
      case 'ja':
        return 'ja-JP-KeitaNeural';
      case 'ko':
        return 'ko-KR-InJoonNeural';
      case 'ru':
        return 'ru-RU-DmitryNeural';
      case 'en':
        return 'en-US-GuyNeural';
      case 'fr':
        return 'fr-FR-HenriNeural';
      default:
        return 'zh-CN-YunxiNeural';
    }
  }
  return _edgeDefaultVoice(l);
}

/// 按句末标点 / 长度切块（Edge TTS 单次不宜过长）
///
/// ★ bug2 修复：旧实现「满 160 字后遇句末就切、到 maxRunes 直接硬切」，
///   硬切会落在词或句子中间。现在统一委托 ttsSplitTextSafe：
///   句末标点 > 逗号 > 空白 > 硬切，只切不删，保证不截断、不丢字。
List<String> _edgeSpeechChunks(String text, [int maxRunes = 1200]) =>
    ttsSplitTextSafe(text, maxRunes);

/// 去掉 mp3 开头的 ID3v2 标签：只剥标签，不重编码、不丢任何音频帧。
/// ★ bug2 修复（第二轮）：Edge 每个 chunk 都是独立 mp3（各自带 ID3 头）。
///   把带标签的字节直接接在同一个文件里，部分解码器会在流中间重置或按第一块
///   的时长截断，表现就是「后面几段没读」。剥掉后是纯帧流，顺序与内容都不变。
List<int> _stripMp3Id3(List<int> b) {
  if (b.length <= 10) return b;
  if (b[0] != 0x49 || b[1] != 0x44 || b[2] != 0x33) return b; // 'ID3'
  final size = ((b[6] & 0x7f) << 21) |
      ((b[7] & 0x7f) << 14) |
      ((b[8] & 0x7f) << 7) |
      (b[9] & 0x7f);
  final start = 10 + size;
  if (start <= 0 || start >= b.length) return b;
  return b.sublist(start);
}

/// Edge TTS 合成；成功返回 mp3 字节，全部失败返回空（交给豆包回退）。
///
/// ★ bug1 / bug3 修复：整段文本先按字符脚本边界切分为有序语言段，
///   每段用该段语言对应的音色串行合成，再按顺序拼接。
///   旧实现是「整段一个 lang → 一个 voice → 逐块合成」：
///     - 纯汉字日语被判成 zh，整段用中文音色读（bug1）；
///     - 「Hello world 今天天气很好」这类混排只能选一个音色，
///       英文单词后的中文被英文音色吞掉，反之亦然（bug3）。
/// ★ bug2 修复：任一段/块失败不再 `return []` 丢弃整段文本，
///   而是记录失败并继续后续段落；只有全部失败才返回空。
Future<List<int>> edgeSpeechBytes(
  String text, {
  String voice = 'zh-CN-XiaoxiaoNeural',
  double speed = 1.0,
  String? lang,
}) async {
  final t = text.trim();
  if (t.isEmpty) return <int>[];
  final l = lang ?? _edgeLangOf(t);
  final baseVoice = edgeVoiceFor(voice, lang: l);
  var pct = (((speed.clamp(0.5, 2.0)) - 1.0) * 100).round();
  if (pct < -50) pct = -50;
  if (pct > 100) pct = 100;
  final rate = pct >= 0 ? '+$pct%' : '$pct%';

  final segments = ttsSplitLangSegments(t, fallback: l);
  final out = <int>[];
  var totalPieces = 0;
  var failedPieces = 0;

  for (final seg in segments) {
    // 段语言与整体语言一致 → 尊重调用方显式音色；
    // 否则（混排切出来的外语段）→ 该语言的默认音色，
    // 绝不用中文音色读日语，也绝不用日语音色读英文。
    final segVoice = ttsVoiceMatchesLang(baseVoice, seg.lang)
        ? baseVoice
        : ttsDefaultVoice(seg.lang);
    final chunks = _edgeSpeechChunks(seg.text);
    for (var i = 0; i < chunks.length; i++) {
      totalPieces++;
      final buf = <int>[];
      var ok = false;
      try {
        ok = await synthesizeEdgeTts(chunks[i], segVoice, (a) async {
          buf.addAll(a);
        }, rate: rate);
      } catch (e) {
        logp('⚠️ Edge TTS ${i + 1}/${chunks.length} 例外: $e');
      }
      if (!ok || buf.isEmpty) {
        failedPieces++;
        logp('⚠️ Edge TTS 片段失败（lang=${seg.lang}, voice=$segVoice）：'
            '稍后拒绝整段音频，绝不返回缺段结果');
        continue;
      }
      out.addAll(_stripMp3Id3(buf));
    }
  }

  if (out.isEmpty) {
    logp('⚠️ Edge TTS 全部片段失败（voice=$baseVoice）');
    return <int>[];
  }
  // 不允许把“少了中间几段”的音频交给前端：用户听到的就是读到一半
  // 突然跳段或结束。失败就让 dbSpeech 走豆包 TTS 整段回退；回退也
  // 不可用时明确报错，绝不静默返回半截。
  if (failedPieces > 0) {
    logp('⚠️ Edge TTS 有 $failedPieces/$totalPieces 片段失败，拒绝返回半截音频');
    return <int>[];
  }
  logp('🔊 Edge TTS 完了: $baseVoice / ${out.length} bytes'
      '（${segments.length} 段、$totalPieces 片段、失败 $failedPieces）');
  return out;
}

/// 豆包原生 TTS（回退通道；不可用时返回空而不抛错）
Future<List<int>> _dbSpeechArk(
  String text, {
  String? voice,
  String? model,
  String format = 'mp3',
  double speed = 1.0,
}) async {
  final cfg = getDbConfig();
  if (cfg.apiKey.trim().isEmpty) return <int>[];
  final t = text.trim();
  if (t.isEmpty) return <int>[];
  final useModel = trimOr(model, cfg.ttsModel);
  final useVoice = trimOr(voice, cfg.voice);
  final body = <String, dynamic>{
    'model': useModel,
    'input': t,
    'voice': useVoice,
    'response_format': format,
    'speed': speed,
  };
  final extra = <String, String>{};
  if (cfg.ttsResourceId.trim().isNotEmpty) {
    extra['X-Api-Resource-Id'] = cfg.ttsResourceId.trim();
  }
  try {
    final r = await _httpRaw('POST', '${dbBaseUrl(cfg)}/audio/speech',
        headers: _jsonHeaders(cfg.apiKey, extra: extra.isEmpty ? null : extra),
        body: utf8.encode(jsonEncode(body)),
        timeout: const Duration(seconds: 120));
    if (r.code != 200) {
      logp('⚠️ 豆包 TTS 回退失敗（HTTP ${r.code}）: ${_errFromBytes(r.bytes)}');
      return <int>[];
    }
    if (r.bytes.length > 4 && r.bytes[0] == 0x7B) {
      logp('⚠️ 豆包 TTS 回退返回错误体: ${_errFromBytes(r.bytes)}');
      return <int>[];
    }
    return r.bytes;
  } catch (e) {
    logp('⚠️ 豆包 TTS 回退例外: $e');
    return <int>[];
  }
}

Future<List<int>> dbSpeech(
  String text, {
  String? voice,
  String? model,
  String format = 'mp3',
  double speed = 1.0,
  String? lang,
}) async {
  final cfg = getDbConfig();
  final t = text.trim();
  if (t.isEmpty) throw Exception('要朗读的文本为空');
  // ★ bug1 修复：调用方显式给出的语言优先（翻译朗读 / 通话朗读都会带 lang），
  //   没有显式语言时才按内容加权判定。显式语言只作为「汉字段归属」的 fallback，
  //   edgeSpeechBytes 内部仍会按字符脚本边界逐段纠正音色，
  //   所以「日语回答用中文音色读」与「英文单词吞掉中文」都不会再发生。
  final rawLang = (lang == null ? '' : lang).trim().toLowerCase();
  final explicit = rawLang.length >= 2 ? rawLang.substring(0, 2) : rawLang;
  final useLang = explicit.isEmpty ? _edgeLangOf(t) : explicit;
  final edgeVoice = edgeVoiceFor(trimOr(voice, cfg.voice), lang: useLang);

  final edge =
      await edgeSpeechBytes(t, voice: edgeVoice, speed: speed, lang: useLang);
  if (edge.isNotEmpty) return edge;

  final ark = await _dbSpeechArk(t,
      voice: voice, model: model, format: format, speed: speed);
  if (ark.isNotEmpty) return ark;

  throw Exception(
      '语音合成失败（Edge TTS 与豆包 TTS 均不可用，请检查网络）');
}

// ------------------------------------------------------------
// 录音文件识别（ASR）
//   优先走方舟 /audio/transcriptions；失败时回退本地 whisper.cpp（若已安装）
// ------------------------------------------------------------
List<int> _multipartBody(
  List<({String name, String value})> fields,
  String fileField,
  String fileName,
  String fileMime,
  List<int> fileBytes,
) {
  final boundary =
      '----dsh${DateTime.now().microsecondsSinceEpoch}${randomHex(6)}';
  final out = <int>[];
  void addStr(String s) => out.addAll(utf8.encode(s));
  for (final f in fields) {
    addStr('--$boundary\r\n');
    addStr('Content-Disposition: form-data; name="${f.name}"\r\n\r\n');
    addStr('${f.value}\r\n');
  }
  addStr('--$boundary\r\n');
  addStr('Content-Disposition: form-data; name="$fileField"; filename="$fileName"\r\n');
  addStr('Content-Type: $fileMime\r\n\r\n');
  out.addAll(fileBytes);
  addStr('\r\n--$boundary--\r\n');
  return out;
}

/// 从音频文件名决定向方舟申报的格式名（不支持的扩展名按 mp3 处理）。
String _audioFormatOf(String fileName) {
  final lower = fileName.toLowerCase();
  const ok = ['mp3', 'wav', 'aac', 'flac', 'opus', 'pcm', 'ogg'];
  final dot = lower.lastIndexOf('.');
  if (dot < 0 || dot == lower.length - 1) return 'mp3';
  final ext = lower.substring(dot + 1);
  if (ok.contains(ext)) return ext == 'ogg' ? 'opus' : ext;
  return 'mp3';
}

/// 把任意格式的音频统一成 mp3（16kHz / 单声道）。
/// 方舟的 input_audio 格式要求严格，m4a / amr 原样传入会 400，因此
/// 若有 ffmpeg 则转为 mp3，没有则原样返回原字节序列。
Future<List<int>> _ensureMp3Bytes(List<int> audio, String fileName) async {
  final lower = fileName.toLowerCase();
  if (lower.endsWith('.mp3')) return audio;
  final tmp = Directory.systemTemp.path;
  final stamp = DateTime.now().microsecondsSinceEpoch;
  final inFile = '$tmp/db_chat_in_$stamp.bin';
  final outFile = '$tmp/db_chat_out_$stamp.mp3';
  try {
    File(inFile).writeAsBytesSync(audio);
    final r = await Process.run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      inFile,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '64k',
      outFile
    ]);
    if (r.exitCode == 0 && File(outFile).existsSync()) {
      final out = File(outFile).readAsBytesSync();
      if (out.length > 200) return out;
    }
    logp('⚠️ ffmpeg 转换为 mp3 失败: ${r.stderr}');
  } catch (e) {
    logp('⚠️ ffmpeg 执行失败: $e');
  } finally {
    for (final p in [inFile, outFile]) {
      try {
        final f = File(p);
        if (f.existsSync()) f.deleteSync();
      } catch (_) {}
    }
  }
  return audio;
}

/// 用方舟的多模态语音理解（/chat/completions + input_audio）做转写。
/// 该账号下 /audio/transcriptions 返回 404，故以此为主路径。
/// 只用豆包的语言模型，完全不调用 DeepSeek 的 API（不消耗用量）。
Future<String> _dbTranscribeViaChatAudio(
    List<int> audio, String fileName, DbConfig cfg) async {
  final model = _dbPickAudioModel('', cfg);
  final mp3 = await _ensureMp3Bytes(audio, fileName);
  // 若未转换（返回同一实例），则按原格式申报。
  // 若把 format 伪造成 mp3，方舟侧会返回 400，这里按实际格式来。
  final fmt = identical(mp3, audio) ? _audioFormatOf(fileName) : 'mp3';
  final b64 = base64.encode(mp3);
  final payload = {
    'model': model,
    'temperature': 0,
    'messages': [
      {
        'role': 'user',
        'content': [
          {
            'type': 'input_audio',
            'input_audio': {'data': b64, 'format': fmt}
          },
          {
            'type': 'text',
            'text': '请把这段音频逐字转写成纯文本。不要添加标题、解释或说话人标签；'
                '听不清的部分写[不明]；只输出转写文本本身。'
          }
        ]
      }
    ],
  };
  final r = await _httpRaw('POST', '${dbBaseUrl(cfg)}/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ${cfg.apiKey.trim()}',
      },
      body: utf8.encode(jsonEncode(payload)),
      timeout: const Duration(seconds: 240));
  if (r.code != 200) {
    throw Exception('HTTP ${r.code}: ${_errFromBytes(r.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(r.bytes, allowMalformed: true)));
  final choices = asList(j['choices']);
  if (choices.isEmpty) throw Exception('豆包返回了空响应');
  final msg = asMap(asMap(choices[0])['message']);
  var text = mStr(msg, 'content').trim();
  if (text.isEmpty) throw Exception('豆包返回了空的识别结果');
  text = text
      .replaceAll(RegExp(r'^```[a-zA-Z]*\n?'), '')
      .replaceAll(RegExp(r'\n?```$'), '')
      .trim();
  return text;
}

Future<String> dbTranscribeBytes(
  List<int> audio,
  String fileName, {
  String? model,
  void Function(String model, String endpoint)? onRoute,
}) async {
  if (audio.length < 200) throw Exception('音频太短');
  final cfg = getDbConfig();
  var lastErr = '';
  if (cfg.apiKey.trim().isNotEmpty) {
    // ① 方舟的多模态语音理解（主路径・仅豆包／不调用 DeepSeek）
    try {
      final t = await _dbTranscribeViaChatAudio(audio, fileName, cfg);
      if (t.trim().isNotEmpty) {
        logp('🎤 已用豆包语音理解识别（${t.runes.length} 字）');
        onRoute?.call(_dbPickAudioModel('', cfg), '/chat/completions (input_audio)');
        return t.trim();
      }
    } catch (e) {
      lastErr = '$e';
      logp('⚠️ 豆包语音理解失败（转下一个路径）: $e');
    }
    // ② 方舟的语音识别端点（部分环境返回 404）
    try {
      final useModel = trimOr(model, cfg.asrModel);
      final mime = _mimeByExtName(fileName, 'audio/webm');
      final boundary =
          '----dsh${DateTime.now().microsecondsSinceEpoch}${randomHex(6)}';
      final body = _multipartBody(
        [(name: 'model', value: useModel), (name: 'response_format', value: 'json')],
        'file',
        sanitizeFileName(fileName.isEmpty ? 'audio.webm' : fileName),
        mime,
        audio,
      );
      final r = await _httpRaw('POST', '${dbBaseUrl(cfg)}/audio/transcriptions',
          headers: {
            'Content-Type': 'multipart/form-data; boundary=$boundary',
            'Authorization': 'Bearer ${cfg.apiKey.trim()}',
          },
          body: body,
          timeout: const Duration(seconds: 180));
      if (r.code == 200) {
        final txt = utf8.decode(r.bytes, allowMalformed: true);
        try {
          final j = asMap(jsonDecode(txt));
          final t = mStr(j, 'text');
          if (t.trim().isNotEmpty) {
            onRoute?.call(useModel, '/audio/transcriptions');
            return t.trim();
          }
          final data = asList(j['data']);
          if (data.isNotEmpty) {
            final t2 = mStr(asMap(data[0]), 'text');
            if (t2.trim().isNotEmpty) {
              onRoute?.call(useModel, '/audio/transcriptions');
              return t2.trim();
            }
          }
        } catch (_) {
          if (txt.trim().isNotEmpty && !txt.trim().startsWith('{')) {
            onRoute?.call(useModel, '/audio/transcriptions');
            return txt.trim();
          }
        }
        lastErr = '豆包 ASR 返回了空结果';
      } else {
        lastErr = 'HTTP ${r.code}: ${_errFromBytes(r.bytes)}';
      }
    } catch (e) {
      lastErr = '$e';
    }
    logp('⚠️ 豆包 ASR 失败（回退到本地识别）: $lastErr');
  } else {
    lastErr = '豆包 API Key 未設定';
  }

  final local = await _whisperTranscribe(audio, fileName);
  if (local.isNotEmpty) {
    onRoute?.call('whisper.cpp (本地)', 'local');
    return local;
  }
  throw Exception('语音识别失败：$lastErr');
}

Future<String> _whisperTranscribe(List<int> audio, String fileName) async {
  final model = File('$BASE_DIR/models/ggml-base-q5_1.bin');
  final bin = File('$BASE_DIR/whisper.cpp/build/bin/whisper-cli');
  if (!model.existsSync() || !bin.existsSync()) return '';
  final tmpDir = Directory.systemTemp.path;
  final stamp = DateTime.now().microsecondsSinceEpoch;
  final inFile = '$tmpDir/db_asr_in_$stamp.bin';
  final wavFile = '$tmpDir/db_asr_$stamp.wav';
  try {
    File(inFile).writeAsBytesSync(audio);
    final ff = await Process.run(
        'ffmpeg', ['-y', '-loglevel', 'error', '-i', inFile, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavFile]);
    if (ff.exitCode != 0) {
      logp('⚠️ 本地 ASR 的 ffmpeg 转换失败: ${ff.stderr}');
      return '';
    }
    final wh = await Process.run(bin.path,
        ['-m', model.path, '-f', wavFile, '-l', 'zh', '-nt', '-np']);
    if (wh.exitCode != 0) {
      logp('⚠️ 本地 whisper 执行失败: ${wh.stderr}');
      return '';
    }
    var out = '${wh.stdout}';
    out = out.replaceAll(RegExp(r'\[[^\]]*\]|\([^)]*\)|（[^）]*）'), '');
    final lines = <String>[];
    for (var ln in out.split('\n')) {
      ln = ln.trim();
      if (ln.isEmpty || ln.startsWith('output_')) continue;
      lines.add(ln);
    }
    final text = lines.join(' ').trim();
    if (text.isNotEmpty) logp('🎤 本地 ASR 结果: $text');
    return text;
  } catch (e) {
    logp('⚠️ 本地 ASR 异常: $e');
    return '';
  } finally {
    for (final p in [inFile, wavFile]) {
      try {
        final f = File(p);
        if (f.existsSync()) f.deleteSync();
      } catch (_) {}
    }
  }
}

/// 对已上传到 ds_files 的音频做识别（普通聊天自动路由使用）
Future<String> dbTranscribeFile(String fileID) async {
  final meta = getDsFileMeta(fileID);
  if (meta == null) throw Exception('找不到音频文件：$fileID');
  final absPath = '$DSFilesBlobDir/${meta.relPath}';
  if (!File(absPath).existsSync()) throw Exception('找不到音频文件本体：${meta.name}');
  final bytes = dsReadPlainFileBytes(absPath);
  if (bytes.length > 40 * 1024 * 1024) {
    throw Exception('音频文件过大（上限 40MB）');
  }
  return dbTranscribeBytes(bytes, meta.name);
}

bool dbIsAudioFile(String fileID) {
  final meta = getDsFileMeta(fileID);
  if (meta == null) return false;
  final mime = meta.mimeType.toLowerCase();
  if (mime.startsWith('audio/')) return true;
  final n = meta.name.toLowerCase();
  const exts = [
    '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.amr', '.caf', '.wma'
  ];
  for (final e in exts) {
    if (n.endsWith(e)) return true;
  }
  return false;
}

// ------------------------------------------------------------
// 播客：剧本生成 + 多音色合成 + MP3 拼接
// ------------------------------------------------------------
String dbPodcastSystemPrompt(String lang, int minutes) {
  return '''你是语音节目（播客）的编剧。请按以下条件写台本。
1. 语言自由。用用户使用的语言书写，有指定则遵循。
2. 写成两位主播（A 与 B）的自然对话。加入附和、吐槽、具体例子。
3. 整体约 $minutes 分钟的朗读量（按中文约 350 字/分估算）。
4. 只输出严格的 JSON 数组。前后不加任何说明文字或代码围栏。
5. 每个元素为 {"speaker":"A"|"B","text":"台词"} 的格式。每句台词不超过 120 字。
6. 避免与事实不符的断言，不要过度夸张。''';
}

List<Map<String, String>> dbParsePodcastScript(String raw) {
  var s = raw.trim();
  if (s.startsWith('```')) {
    s = s.replaceFirst(RegExp(r'^```[a-zA-Z]*\s*'), '');
    s = s.replaceFirst(RegExp(r'```\s*$'), '');
  }
  final out = <Map<String, String>>[];
  final start = s.indexOf('[');
  final end = s.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      final arr = asList(jsonDecode(s.substring(start, end + 1)));
      for (final e in arr) {
        final m = asMap(e);
        final t = mStr(m, 'text').trim();
        if (t.isEmpty) continue;
        final sp = mStr(m, 'speaker').trim().toUpperCase();
        out.add({'speaker': sp == 'B' ? 'B' : 'A', 'text': t});
      }
    } catch (_) {}
  }
  if (out.isNotEmpty) return out;
  // 兜底：按「A:」「B:」行解析
  for (var line in s.split('\n')) {
    line = line.trim();
    if (line.isEmpty) continue;
    final m = RegExp(r'^(A|B)\s*[:：]\s*(.+)$').firstMatch(line);
    if (m != null) {
      out.add({'speaker': m.group(1)!, 'text': m.group(2)!.trim()});
    }
  }
  if (out.isEmpty && s.isNotEmpty) {
    out.add({'speaker': 'A', 'text': s});
  }
  return out;
}

/// 播客台本生成用的对话模型：只接受真正的对话模型。
/// 方舟的播客场景模型（Doubao_scene_SLM_Doubao_Podcast_model）没有
/// /chat/completions 端点，直接使用会 404，因此必须纠正。
String _dbPickChatModel(String model, DbConfig cfg) {
  final m = model.trim();
  if (m.isNotEmpty && dbIsChatModel(m)) return m;
  final c = cfg.chatModel.trim();
  if (c.isNotEmpty && dbIsChatModel(c)) return c;
  return DB_DEFAULT_CHAT_MODEL;
}

/// 音频理解 / 转写专用模型选择：**必须落在具备音频能力的模型上**。
///
/// 修复点：原先转写走 _dbPickChatModel，只校验「是不是聊天模型」。
/// 用户把聊天模型设成 2.1-pro / turbo（视频通道）时，input_audio 会被
/// 送到不具备音频理解的模型上，直接 400。
/// 现在优先级：本次指定模型 → 配置聊天模型（都要求具备音频能力）
/// → 兜底 2.1-lite（原生全模态，音频与带音轨视频都能理解）。
String _dbPickAudioModel(String model, DbConfig cfg) {
  final m = dbCanonicalModelValue(model.trim());
  if (m.isNotEmpty && dbSupportsAudioInput(m)) return m;
  final c = dbCanonicalModelValue(cfg.chatModel.trim());
  if (c.isNotEmpty && dbSupportsAudioInput(c)) return c;
  return dbAudioFallbackModel;
}

/// 播客语音合成用的 TTS 模型：只接受 tts 目录内的模型，
/// 否则回退到配置的 TTS 模型 / 内置默认 TTS 模型。
String _dbPickTtsModel(String model, DbConfig cfg) {
  final m = model.trim();
  for (final s in dbModelCatalog) {
    if (s.value == m && s.cat == 'tts') return m;
  }
  final t = cfg.ttsModel.trim();
  if (t.isNotEmpty) return t;
  return DB_DEFAULT_TTS_MODEL;
}

Future<Map<String, dynamic>> dbGeneratePodcast({
  required String topic,
  String style = '',
  int minutes = 3,
  String name = '',
  String lang = 'zh',
  String voiceA = '',
  String voiceB = '',
  String model = '',
}) async {
  final cfg = getDbConfig();
  _requireKey(cfg);
  final t = topic.trim();
  if (t.isEmpty) throw Exception('播客主题为空');
  var mins = minutes;
  if (mins < 1) mins = 1;
  if (mins > 20) mins = 20;
  final sys = dbPodcastSystemPrompt(lang, mins);
  final user = StringBuffer()
    ..writeln('主题: $t');
  if (style.trim().isNotEmpty) user.writeln('氛围·风格: ${style.trim()}');
  user.writeln('想定尺: 約 $mins 分');
  user.writeln('请按上述条件输出 JSON 数组形式的台本。');

  // 台本生成只能用对话模型：前端可能把播客模型一起传进来，
  // 该模型在方舟上没有 chat 端点（HTTP 404），这里强制纠正。
  final scriptModel = _dbPickChatModel(model, cfg);
  final raw = await dbChatText(sys, [
    {'role': 'user', 'content': user.toString()}
  ], model: scriptModel, maxTokens: 8192, temperature: 0.9);
  final script = dbParsePodcastScript(raw);
  if (script.isEmpty) throw Exception('台本生成失败（空响应）');

  // 语音合成模型：播客场景模型名仅供 UI 展示，方舟 /audio/speech 与
  // /chat/completions 均不接受（HTTP 404），合成一律使用 TTS 模型。
  final usePodModel = _dbPickTtsModel(model, cfg);
  final vA = trimOr(voiceA, cfg.voice);
  var vB = trimOr(voiceB, cfg.voiceB);
  // Edge 音色映射后若 A/B 撞音色，强制给 B 换一个异性音色
  final edgeA = edgeVoiceFor(vA, lang: lang);
  if (edgeVoiceFor(vB, lang: lang) == edgeA) {
    if (lang == 'en') {
      vB = edgeA.contains('Female') ? 'en-US-GuyNeural' : 'en-US-AriaNeural';
    } else if (lang == 'ja') {
      vB = edgeA.contains('Female') ? 'ja-JP-KeitaNeural' : 'ja-JP-NanamiNeural';
    } else {
      vB = edgeA.contains('Female') ? 'zh-CN-YunxiNeural' : 'zh-CN-XiaoxiaoNeural';
    }
  }
  final audio = <int>[];
  final failLines = <String>[];
  for (var i = 0; i < script.length; i++) {
    final line = script[i];
    final text = line['text'] ?? '';
    if (text.trim().isEmpty) continue;
    try {
      final bytes = await dbSpeech(text,
          voice: line['speaker'] == 'B' ? vB : vA,
          model: usePodModel,
          format: 'mp3');
      audio.addAll(bytes);
    } catch (e) {
      logp('⚠️ 播客第 ${i + 1}/${script.length} 行合成失败: $e');
      failLines.add(text);
    }
  }
  if (audio.isEmpty) {
    throw Exception('语音合成失败（全部 ${script.length} 行），请检查模型或音色。');
  }
  final outName = name.trim().isEmpty
      ? 'doubao_podcast_${fmtStamp14(DateTime.now())}'
      : name.trim();
  final meta = saveDbBlob(audio, outName, 'audio/mpeg', 'audio',
      source: 'doubao-podcast', prompt: t);
  if (meta == null) throw Exception('播客音频保存失败');
  return {
    'success': true,
    'file': _fileJson(meta),
    'script': script,
    'scriptText': script
        .map((e) => '${e['speaker']}: ${e['text']}')
        .join('\n'),
    'lines': script.length,
    'failedLines': failLines.length,
    'model': usePodModel,
    'voices': {'A': vA, 'B': vB},
  };
}

// ------------------------------------------------------------
// 语音通话回合：录音 → 识别 → 回复 → 合成
// ------------------------------------------------------------
Future<Map<String, dynamic>> dbVoiceTurn({
  required List<int> audio,
  required String fileName,
  List<Map<String, dynamic>> history = const [],
  String lang = 'zh',
  String voice = '',
  String model = '',
  String text = '',
}) async {
  final cfg = getDbConfig();
  final __asrUsed = cfg.asrModel.trim().isEmpty ? DB_DEFAULT_ASR_MODEL : cfg.asrModel.trim();
  final __chatUsed = model.isEmpty ? cfg.chatModel : model;
  final heard = text.trim().isNotEmpty
      ? text.trim()
      : await dbTranscribeBytes(audio, fileName, model: __asrUsed);
  final langRule = dsLangSystemPrompt(lang);
  final sys = '''你是语音通话的对象。$langRule
因为会被语音朗读，请严格遵守以下约束：
1. 回复 2～4 句、120 字以内。避免前言、罗列、符号过多。
2. 用自然的口语，写成易听懂的短句。
3. 不清楚的点只简短地问 1 个。''';
  final msgs = <Map<String, dynamic>>[];
  for (final h in history.take(20)) {
    final role = mStr(h, 'role');
    final c = mStr(h, 'content');
    if ((role == 'user' || role == 'assistant') && c.trim().isNotEmpty) {
      msgs.add({'role': role, 'content': c});
    }
  }
  msgs.add({'role': 'user', 'content': heard});
  final reply = await dbChatText(sys, msgs,
      model: __chatUsed,
      maxTokens: 800,
      temperature: 0.8);
  // ★ 修复：语音通话不再「先合成成文件再让浏览器下载播放」。
  //   豆包侧没有可用的对话音色，因此音频渲染统一交给 Edge TTS 的流式接口
  //   /api/ds-chat/tts（边合成边推流，前端边收边播，零落地、零下载）。
  //   这里只负责识别与生成文字，直接把文本交回前端即时朗读，延迟最低。
  logp('🗣️ 语音通话：识别=$__asrUsed / 对话模型=$__chatUsed / 音色=Edge TTS 流式');
  return {
    'success': true,
    'userText': heard,
    'reply': reply,
    'ttsEngine': 'edge',
    'ttsVoice': '',
    'asrModel': __asrUsed,
    'chatModel': __chatUsed,
    'ttsModel': cfg.ttsModel,
    'audioUrl': '',
  };
}

// ------------------------------------------------------------
// HTTP 处理器
// ------------------------------------------------------------
Map<String, dynamic> _modelListJson() {
  final cfg = getDbConfig();
  final list = <Map<String, dynamic>>[
    for (final m in dbModelCatalog)
      {
        'value': m.value,
        'label': m.label,
        'category': m.cat,
        'custom': false,
        // 能力标记：前端据此显示「音声理解」「動画理解」，避免用户误判
        if (m.cat == 'chat') ...{
          'audioInput': dbSupportsAudioInput(m.value),
          'videoInput': dbSupportsVideoInput(m.value),
          // ★ 统一强制上限（db_limits.dart）：所有模型一律 上下文 1024K（1K=1000）/ 最大输出使用全局 64K–384K 档位，
          //   预设模型与自定义模型同一套口径；前端据此在推理等级弹窗里声明。
          'maxOutput': dbForcedMaxOutput(m.value),
          'contextWindow': dbForcedContextWindow(m.value),
          'contextDynamic': false,
          'contextWindowMin': dbForcedContextWindow(m.value),
          'contextWindowStep': 0,
        },
      }
  ];
  for (final c in cfg.customModels) {
    final v = dbCanonicalModelValue(c);
    if (v.isEmpty) continue;
    if (list.any((e) => e['value'] == v)) continue;
    // ★ 自定义模型与预设模型同一口径：同样声明 1024K（1K=1000）/ 256K 强制上限
    list.add({
      'value': v,
      'label': v,
      'category': 'chat',
      'custom': true,
      'maxOutput': dbForcedMaxOutput(v),
      'contextWindow': dbForcedContextWindow(v),
      'contextDynamic': false,
      'contextWindowMin': dbForcedContextWindow(v),
      'contextWindowStep': 0,
    });
  }
  return {
    'models': list,
    'styles': dbImageStyles,
    'audioCapableModels': dbAudioCapableModels,
    'videoCapableModels': dbVideoCapableModels,
    // 推理等级：UI 上限与强制值（等级已不影响 max_tokens）
    'reasoningLevelMin': DB_REASONING_LEVEL_MIN,
    'reasoningLevelMax': DB_REASONING_LEVEL_MAX,
    'reasoningLevelForced': DB_REASONING_LEVEL_FORCED,
    // 最大输出实时读取全局档位，预设与自定义模型共用。
    'forcedMaxOutputTokens': dbCurrentOutputLimit(),
    'forcedMaxOutputOptions': DB_ALLOWED_OUTPUT_TOKENS,
    // 统一强制上下文窗口（全模型同一值，预设与自定义模型共用）
    'forcedContextTokens': DB_FORCED_CTX_TOKENS,
    // 兼容旧字段名（前端历史版本可能读取，值同 forcedContextTokens）
    'forcedContextCodingTokens': DB_FORCED_CTX_TOKENS,
    'forcedContextLiteTokens': DB_FORCED_CTX_TOKENS,
  };
}

Map<String, dynamic> _configJson() {
  final cfg = getDbConfig();
  var masked = '';
  final k = cfg.apiKey.trim();
  if (k.length > 8) {
    masked = '${k.substring(0, 4)}••••${k.substring(k.length - 4)}';
  } else if (k.isNotEmpty) {
    masked = '••••••••';
  }

  var audioGenMasked = '';
  final agk = cfg.audioGenApiKey.trim();
  if (agk.length > 8) {
    audioGenMasked = '${agk.substring(0, 4)}••••${agk.substring(agk.length - 4)}';
  } else if (agk.isNotEmpty) {
    audioGenMasked = '••••••••';
  }
  return {
    'hasKey': k.isNotEmpty,
    'maskedKey': masked,
    'hasAudioGenKey': agk.isNotEmpty,
    'maskedAudioGenKey': audioGenMasked,

    'baseUrl': cfg.baseUrl,
    // 历史版本号（260628）在读配置时就统一到 260915，避免前端回显旧值
    'chatModel': dbCanonicalModelValue(cfg.chatModel),
    'imageModel': cfg.imageModel,
    'videoModel': cfg.videoModel,
    'ttsModel': cfg.ttsModel,
    'podcastModel': cfg.podcastModel,
    'asrModel': cfg.asrModel,
    'translateModel': cfg.translateModel,
    'hasTranslateKey': cfg.translateApiKey.trim().isNotEmpty,
    'maskedTranslateKey': cfg.translateApiKey.length > 8 ? '${cfg.translateApiKey.substring(0, 4)}••••${cfg.translateApiKey.substring(cfg.translateApiKey.length - 4)}' : (cfg.translateApiKey.isNotEmpty ? '••••••••' : ''),
    'realtimeModel': cfg.realtimeModel,
    'voice': cfg.voice,
    'voiceB': cfg.voiceB,
    'ttsResourceId': cfg.ttsResourceId,
    'watermark': cfg.watermark,
    'autoRouteAudio': cfg.autoRouteAudio,
    'fastMode': cfg.fastMode,
    'duplexVoice': cfg.duplexVoice,
    'duplexInstructions': cfg.duplexInstructions,
    'duplexLang': cfg.duplexLang,
    'hasDuplexKey': cfg.duplexApiKey.trim().isNotEmpty,
    'duplexMusic': cfg.duplexMusic,
    'duplexWebsearch': cfg.duplexWebsearch,
    'hasDuplexWebsearchKey': cfg.duplexWebsearchApiKey.trim().isNotEmpty,
    'hasDoubaoSearchKey': cfg.doubaoSearchApiKey.trim().isNotEmpty,
    'maskedDoubaoSearchKey': cfg.doubaoSearchApiKey.length > 8
        ? '${cfg.doubaoSearchApiKey.substring(0, 4)}••••${cfg.doubaoSearchApiKey.substring(cfg.doubaoSearchApiKey.length - 4)}'
        : (cfg.doubaoSearchApiKey.isNotEmpty ? '••••••••' : ''),
    'hasAstKey': cfg.astApiKey.trim().isNotEmpty,
    'maskedAstKey': cfg.astApiKey.length > 8
        ? '${cfg.astApiKey.substring(0, 4)}••••${cfg.astApiKey.substring(cfg.astApiKey.length - 4)}'
        : (cfg.astApiKey.isNotEmpty ? '••••••••' : ''),
    'astResourceId': cfg.astResourceId,
    'doubaoSearchFreeQuota': 500,
    'doubaoSearchOveragePrice': 0.020,
    'callLanguages': dbCallLanguages
        .map((e) => <String, dynamic>{
              'code': e.code,
              'native': e.nativeName,
              'zh': e.zhName,
              'en': e.enName,
            })
        .toList(),
    'astLanguages': dbAstLanguages
        .map((e) => <String, dynamic>{
              'code': e.code,
              'label': e.label,
              's2s': e.s2s,
            })
        .toList(),
    'duplexSpeechRate': cfg.duplexSpeechRate,
    'rtcAppId': cfg.rtcAppId,
    'rtcRoomId': cfg.rtcRoomId,
    'hasRtcKeys': cfg.rtcAccessKey.trim().isNotEmpty &&
        cfg.rtcSecretKey.trim().isNotEmpty,
    'hasS2s': cfg.s2sAppId.trim().isNotEmpty && cfg.s2sToken.trim().isNotEmpty,
    's2sAppId': cfg.s2sAppId,
    'customModels': cfg.customModels,
    'webSources': cfg.webSources,
    'webSourcesAllowed': dbWikiAllowedSources,
    'wikiEnabled': cfg.wikiEnabled,
    'catalog': _modelListJson(),
  };
}

Future<void> handleDbArkVideoFiles(HttpRequest req) async {
  final res = req.response;
  final cfg = getDbConfig();
  final apiKey = cfg.apiKey.trim();
  if (apiKey.isEmpty &&
      req.method != 'GET' &&
      req.method != 'PUT' &&
      req.method != 'DELETE') {
    await dsJSONErr(res, 400, '未配置方舟 Ark API Key');
    return;
  }
  if (req.method == 'GET') {
    try {
      final result = await dbArkManagedFiles(apiKey: apiKey);
      final arkConfig = dbVideoArkConfig();
      result['tosBucket'] = arkConfig.tosBucket.trim();
      result['tosPrefix'] = dbArkNormalizeTosPrefix(arkConfig.tosPrefix);
      await dsJSONOk(res, 200, result);
    } catch (e) {
      await dsJSONErr(res, 502, '查询视频理解衍生文件失败：$e');
    }
    return;
  }
  if (req.method == 'PUT') {
    try {
      final body = await readJsonBody(req);
      final accessKey = mStr(body, 'tosAccessKey').trim();
      final secretKey = mStr(body, 'tosSecretKey').trim();
      final sessionToken = mStr(body, 'tosSessionToken').trim();
      final hasAccessKey = body.containsKey('tosAccessKey');
      final hasSecretKey = body.containsKey('tosSecretKey');
      final hasSessionToken = body.containsKey('tosSessionToken');
      if ((hasAccessKey || hasSecretKey) &&
          (accessKey.isEmpty || secretKey.isEmpty)) {
        await dsJSONErr(res, 400, 'TOS AccessKey 和 SecretKey 均为必填项');
        return;
      }
      final arkConfig = dbVideoArkConfig();
      if (body.containsKey('tosBucket')) {
        final bucket = mStr(body, 'tosBucket').trim();
        if (bucket.isNotEmpty &&
            !RegExp(r'^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$')
                .hasMatch(bucket)) {
          await dsJSONErr(res, 400, 'TOS Bucket 名称无效');
          return;
        }
        arkConfig.tosBucket = bucket;
      }
      if (body.containsKey('tosPrefix')) {
        try {
          arkConfig.tosPrefix =
              dbArkNormalizeTosPrefix(mStr(body, 'tosPrefix'));
        } on DbVideoArkException catch (e) {
          await dsJSONErr(res, 400, e.message);
          return;
        }
      }
      if (accessKey.isNotEmpty && secretKey.isNotEmpty) {
        arkConfig.tosAccessKey = accessKey;
        arkConfig.tosSecretKey = secretKey;
        arkConfig.tosSessionToken = hasSessionToken ? sessionToken : '';
      }
      if (!saveDbVideoArkConfig(arkConfig)) {
        await dsJSONErr(res, 500, 'TOS 设置保存失败');
        return;
      }
      await dsJSONOk(res, 200, <String, dynamic>{
        'success': true,
        'tosSettingsSaved': true,
        'tosBucket': arkConfig.tosBucket,
        'tosPrefix': arkConfig.tosPrefix,
        'derivedRootUri': dbArkDerivedRootUri(
          bucket: arkConfig.tosBucket,
          prefix: arkConfig.tosPrefix,
        ),
      });
    } catch (e) {
      await dsJSONErr(res, 400, '保存 TOS 设置失败：$e');
    }
    return;
  }
  if (req.method != 'DELETE' && req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  try {
    final body = await readJsonBody(req);
    final fileId = mStr(body, 'fileId').trim();
    if (fileId.isEmpty) {
      await dsJSONErr(res, 400, '缺少 fileId');
      return;
    }
    final purge = mBool(body, 'purge', false);
    final forceDeleteTos = mBool(body, 'forceDeleteTos', false);
    if (forceDeleteTos) {
      final out = await dbArkDeleteTosDerivedFolder(fileId: fileId);
      await dsJSONOk(res, 200, out);
    } else if (purge) {
      if (apiKey.isEmpty) {
        await dsJSONErr(res, 400, '未配置方舟 Ark API Key');
        return;
      }
      final out = await dbArkDeleteManagedFile(
        apiKey: apiKey,
        fileId: fileId,
      );
      await dsJSONOk(res, 200, out);
    } else {
      if (apiKey.isEmpty) {
        await dsJSONErr(res, 400, '未配置方舟 Ark API Key');
        return;
      }
      dbArkRemoveManagedRecord(fileId);
      await dsJSONOk(res, 200, <String, dynamic>{
        'success': true,
        'fileId': fileId,
        'status': 'record_removed',
      });
    }
  } catch (e) {
    await dsJSONErr(res, 502, '删除视频理解衍生文件失败：$e');
  }
}

Future<void> handleDbConfig(HttpRequest req) async {
  final res = req.response;
  if (req.method == 'GET') {
    await dsJSONOk(res, 200, {'success': true, ..._configJson()});
    return;
  }
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  final old = getDbConfig();
  final cfg = DbConfig(
    apiKey: mStr(body, 'apiKey').trim().isEmpty
        ? old.apiKey
        : mStr(body, 'apiKey').trim(),
    imgKey: mStr(body, 'imgKey').trim().isEmpty
        ? old.imgKey
        : mStr(body, 'imgKey').trim(),
    audioGenApiKey: mStr(body, 'audioGenApiKey').trim().isEmpty
        ? old.audioGenApiKey
        : mStr(body, 'audioGenApiKey').trim(),
    baseUrl: trimOr(mStr(body, 'baseUrl'), old.baseUrl),
    chatModel: trimOr(mStr(body, 'chatModel'), old.chatModel),
    imageModel: trimOr(mStr(body, 'imageModel'), old.imageModel),
    videoModel: trimOr(mStr(body, 'videoModel'), old.videoModel),
    ttsModel: trimOr(mStr(body, 'ttsModel'), old.ttsModel),
    podcastModel: trimOr(mStr(body, 'podcastModel'), old.podcastModel),
    asrModel: trimOr(mStr(body, 'asrModel'), old.asrModel),
    translateModel: trimOr(mStr(body, 'translateModel'), old.translateModel),
    translateApiKey: (body.containsKey('translateApiKey') && mStr(body, 'translateApiKey').trim().isNotEmpty) 
        ? mStr(body, 'translateApiKey').trim() 
        : old.translateApiKey,
    realtimeModel: trimOr(mStr(body, 'realtimeModel'), old.realtimeModel),
    voice: trimOr(mStr(body, 'voice'), old.voice),
    voiceB: trimOr(mStr(body, 'voiceB'), old.voiceB),
    ttsResourceId: body.containsKey('ttsResourceId')
        ? mStr(body, 'ttsResourceId').trim()
        : old.ttsResourceId,
    watermark: body.containsKey('watermark')
        ? mBool(body, 'watermark')
        : old.watermark,
    autoRouteAudio: body.containsKey('autoRouteAudio')
        ? mBool(body, 'autoRouteAudio', true)
        : old.autoRouteAudio,
    fastMode: body.containsKey('fastMode')
        ? mBool(body, 'fastMode', true)
        : old.fastMode,
    duplexVoice: body.containsKey('duplexVoice')
        ? mStr(body, 'duplexVoice').trim()
        : old.duplexVoice,
    duplexInstructions: body.containsKey('duplexInstructions')
        ? mStr(body, 'duplexInstructions').trim()
        : old.duplexInstructions,
    duplexLang: body.containsKey('duplexLang')
        ? trimOr(mStr(body, 'duplexLang'), old.duplexLang)
        : old.duplexLang,
    duplexApiKey: body.containsKey('duplexApiKey')
        ? mStr(body, 'duplexApiKey').trim()
        : old.duplexApiKey,
    duplexMusic: body.containsKey('duplexMusic')
        ? mBool(body, 'duplexMusic')
        : old.duplexMusic,
    duplexWebsearch: body.containsKey('duplexWebsearch')
        ? mBool(body, 'duplexWebsearch')
        : old.duplexWebsearch,
    duplexWebsearchApiKey: body.containsKey('duplexWebsearchApiKey')
        ? mStr(body, 'duplexWebsearchApiKey').trim()
        : old.duplexWebsearchApiKey,
    doubaoSearchApiKey: body.containsKey('doubaoSearchApiKey') &&
            mStr(body, 'doubaoSearchApiKey').trim().isNotEmpty
        ? mStr(body, 'doubaoSearchApiKey').trim()
        : old.doubaoSearchApiKey,
    astApiKey: body.containsKey('astApiKey') &&
            mStr(body, 'astApiKey').trim().isNotEmpty
        ? mStr(body, 'astApiKey').trim()
        : old.astApiKey,
    astResourceId: body.containsKey('astResourceId')
        ? trimOr(mStr(body, 'astResourceId'), old.astResourceId)
        : old.astResourceId,
    duplexSpeechRate: body.containsKey('duplexSpeechRate')
        ? (int.tryParse('${body['duplexSpeechRate']}') ?? old.duplexSpeechRate)
        : old.duplexSpeechRate,
    rtcAppId: body.containsKey('rtcAppId')
        ? mStr(body, 'rtcAppId').trim()
        : old.rtcAppId,
    rtcAccessKey: body.containsKey('rtcAccessKey')
        ? mStr(body, 'rtcAccessKey').trim()
        : old.rtcAccessKey,
    rtcSecretKey: body.containsKey('rtcSecretKey')
        ? mStr(body, 'rtcSecretKey').trim()
        : old.rtcSecretKey,
    rtcRoomId: body.containsKey('rtcRoomId')
        ? mStr(body, 'rtcRoomId').trim()
        : old.rtcRoomId,
    s2sAppId: body.containsKey('s2sAppId')
        ? mStr(body, 's2sAppId').trim()
        : old.s2sAppId,
    s2sToken: body.containsKey('s2sToken')
        ? mStr(body, 's2sToken').trim()
        : old.s2sToken,
    customModels: body.containsKey('customModels')
        ? asList(body['customModels'])
            .map((e) => '$e'.trim())
            .where((e) => e.isNotEmpty)
            .toList()
        : old.customModels,
    webSources: body.containsKey('webSources')
        ? dbWikiNormalizeSources(asList(body['webSources']).map((e) => '${e}'))
        : old.webSources,
    wikiEnabled: body.containsKey('wikiEnabled')
        ? mBool(body, 'wikiEnabled')
        : old.wikiEnabled,
  );
  // 允许显式清空 Key（clearKey=1）
  if (mBool(body, 'clearKey')) cfg.apiKey = '';
  if (!saveDbConfig(cfg)) {
    await dsJSONErr(res, 500, '配置保存失败');
    return;
  }
  await dsJSONOk(res, 200, {'success': true, ..._configJson()});
}

Future<void> handleDbModels(HttpRequest req) async {
  await dsJSONOk(req.response, 200, {'success': true, ..._modelListJson()});
}

Future<void> handleDbImage(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final out = await dbGenerateImage(
      prompt: mStr(body, 'prompt'),
      name: mStr(body, 'name'),
      ratio: trimOr(mStr(body, 'ratio'), '1:1'),
      style: mStr(body, 'style'),
      customStyle: mStr(body, 'customStyle'),
      model: mStr(body, 'model'),
      resolution: trimOr(mStr(body, 'resolution'), '2K'),
      useRatio: mBool(body, 'useRatio', true),
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包图片生成错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

/// POST /api/doubao/image-edit —— 豆包P图（本地图片 base64 + 指令）
Future<void> handleDbImageEdit(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req, limit: 32 * 1024 * 1024);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final raw = mStr(body, 'imageBase64').trim();
    if (raw.isEmpty) {
      await dsJSONErr(res, 400, 'imageBase64 为空');
      return;
    }
    final pure = raw.contains(',') ? raw.substring(raw.indexOf(',') + 1) : raw;
    List<int> img;
    try {
      img = base64.decode(pure);
    } catch (_) {
      await dsJSONErr(res, 400, '图片数据不是有效的 base64');
      return;
    }
    final out = await dbEditImage(
      image: img,
      fileName: trimOr(mStr(body, 'fileName'), 'image.png'),
      prompt: mStr(body, 'prompt'),
      model: mStr(body, 'model'),
      resolution: trimOr(mStr(body, 'resolution'), '2K'),
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包P图错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbVideoCreate(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    // A single 200 MiB reference video expands to about 267 MiB as a data URL.
    body = await readJsonBody(req, limit: 300 * 1024 * 1024);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final references = <Map<String, dynamic>>[];
    final rawReferences = body['references'];
    if (rawReferences is List) {
      for (final reference in rawReferences) {
        if (reference is Map) {
          references.add(<String, dynamic>{
            'type': reference['type'],
            'url': reference['url'],
          });
        }
      }
    }
    final out = await dbCreateVideoTask(
      prompt: mStr(body, 'prompt'),
      name: mStr(body, 'name'),
      mediaMode: trimOr(mStr(body, 'mediaMode'), 'text'),
      mediaDataUrl: mStr(body, 'mediaDataUrl'),
      references: references,
      ratio: trimOr(mStr(body, 'ratio'), '16:9'),
      resolution: trimOr(mStr(body, 'resolution'), '720p'),
      duration: intArgDefault(body, 'duration', 5),
      generateAudio: mBool(body, 'generateAudio', true),
      model: mStr(body, 'model'),
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包视频生成错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbVideoStatus(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'GET') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  final id = qp(req, 'taskId');
  try {
    final out = await dbPollVideoTask(id);
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包视频查询错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbVideoTasks(HttpRequest req) async {
  final res = req.response;
  if (req.method == 'DELETE') {
    final id = qp(req, 'id');
    final tasks = _loadVideoTasks();
    final kept = tasks.where((t) => mStr(t, 'id') != id).toList();
    _saveVideoTasks(kept);
    await dsJSONOk(res, 200, {'success': true, 'removed': tasks.length - kept.length});
    return;
  }
  await dsJSONOk(res, 200, {'success': true, 'tasks': _loadVideoTasks()});
}

Future<void> handleDbTts(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final text = mStr(body, 'text');
    final bytes = await dbSpeech(
      text,
      voice: mStr(body, 'voice'),
      model: mStr(body, 'model'),
      format: trimOr(mStr(body, 'format'), 'mp3'),
      speed: double.tryParse(mStr(body, 'speed')) ?? 1.0,
      // ★ bug1 修复：显式语言字段优先（前端已按文本语言传入）
      lang: mStr(body, 'lang'),
    );
    final name = trimOr(mStr(body, 'name'), 'doubao_tts_${fmtStamp14(DateTime.now())}');
    // TTS 上游可能返回 mp3，也可能返回 wav；落盘名必须跟真实文件头一致，
    // 不能再用固定的 audio/mpeg 掩盖真实格式。
    final actualFmt = audioFormatFromBytes(bytes, fallback: 'mp3');
    final baseName = audioBaseName(name, 'doubao_tts_${fmtStamp14(DateTime.now())}');
    final meta = saveDbBlob(bytes, '$baseName.$actualFmt',
        audioMimeForFormat(actualFmt), 'audio',
        source: 'doubao-tts', prompt: truncateRunes(text, 120));
    await dsJSONOk(res, 200, {
      'success': true,
      'file': _fileJson(meta),
      'audioUrl': meta == null ? '' : '/api/ds-files/download?id=${meta.id}',
      'format': actualFmt,
    });
  } catch (e) {
    logp('❌ 豆包语音合成错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

/// 翻译页朗读专用：直接返回音频字节，不落盘、不进 ds_files。
///
/// 旧链路走 `/tts` 会把每次朗读都 saveDbBlob 成永久文件，翻译页读 100 次
/// 就留 100 个文件，而且没有任何删除入口。这里改成内存直传：
/// 前端拿到 Blob → objectURL → 播完/停止/退出页面时 revoke，
/// 服务端和用户磁盘上都不会产生临时音频。
Future<void> handleDbTtsRaw(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final fmt = trimOr(mStr(body, 'format'), 'mp3');
    final bytes = await dbSpeech(
      mStr(body, 'text'),
      voice: mStr(body, 'voice'),
      model: mStr(body, 'model'),
      format: fmt,
      speed: double.tryParse(mStr(body, 'speed')) ?? 1.0,
      lang: mStr(body, 'lang'),
    );
    if (bytes.isEmpty) {
      await dsJSONErr(res, 500, '语音合成返回空音频');
      return;
    }
    final actualFmt = audioFormatFromBytes(bytes, fallback: fmt);
    res.headers.set(HttpHeaders.contentTypeHeader, audioMimeForFormat(actualFmt));
    res.headers.set(HttpHeaders.cacheControlHeader, 'no-store, no-cache, must-revalidate');
    res.headers.set(HttpHeaders.contentLengthHeader, '${bytes.length}');
    res.add(bytes);
    await res.close();
  } catch (e) {
    logp('❌ 直传语音合成错误: $e');
    try {
      await dsJSONErr(res, 500, dbErrText(e));
    } catch (_) {}
  }
}


/// 后台朗读：页面切到后台时前端不再用 <audio>，改由这里在 Termux 侧
/// 合成并播放，播放器进程不受浏览器后台限制。返回统一结构，前端按
/// success/code 决定提示，绝不假装成功。
Future<void> handleDbTtsSpeak(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    BackendTtsResult r;
    final segsRaw = body['segments'];
    final segs = <BackendTtsSegment>[];
    if (segsRaw is List) {
      for (final item in segsRaw) {
        if (item is! Map) continue;
        final t = '${item['text'] ?? ''}'.trim();
        if (t.isEmpty) continue;
        segs.add(BackendTtsSegment(
          text: t,
          voice: trimOr('${item['voice'] ?? ''}', 'zh-CN-XiaoxiaoNeural'),
        ));
      }
    }
    if (segs.isNotEmpty) {
      r = await BackendTts.speakSegments(segs);
    } else {
      r = await BackendTts.speak(
        text: mStr(body, 'text'),
        voice: trimOr(mStr(body, 'voice'), 'zh-CN-XiaoxiaoNeural'),
      );
    }
    await dsJSONOk(res, 200, {
      'success': r.ok,
      'code': r.code,
      'message': dbLocalizedError(r.message, dsRequestLang(req, body)),
    });
  } catch (e) {
    logp('❌ 后台朗读错误: $e');
    await dsJSONErr(res, 500, '$e');
  }
}

/// 停止后台朗读（用户打断、切回前台）。
Future<void> handleDbTtsStop(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  try {
    await BackendTts.stop();
    await dsJSONOk(res, 200, {'success': true});
  } catch (e) {
    await dsJSONErr(res, 500, '$e');
  }
}

/// 后台朗读状态：前端按钮用它判断“启动成功”之后是否仍在播放。
/// `/tts/speak` 在播放器启动时就返回，不能拿它当读完信号。
Future<void> handleDbTtsStatus(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'GET' && req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  try {
    await dsJSONOk(res, 200, <String, dynamic>{
      'success': true,
      ...BackendTts.status(),
    });
  } catch (e) {
    await dsJSONErr(res, 500, '$e');
  }
}

/// Seed Audio 1.5（方舟音频生成）。与 1.0 的 OpenSpeech 不同：
/// 走 Content Generation API，模型 ID doubao-seed-audio-1-5-261128，
/// 支持「文本 / 文本+参考图 / 文本+参考音频」三类互斥任务。
/// 限制：不支持纯音乐，提示词里必须写明台词，否则上游直接报错。
const String DB_SEED_AUDIO_MODEL = 'doubao-seed-audio-1-5-261128';
const String DB_SEED_AUDIO_V10_MODEL = 'seed-audio-1.0';
const String DB_OPENSPEECH_BASE = 'https://openspeech.bytedance.com';
/// Seed-Audio 请求体整体上限：128MB（本地参考素材以 Base64 内联，体积约膨胀 1/3）。
const int dbSeedAudioMaxBodyBytes = 128 * 1024 * 1024;

/// 调一次 Seed Audio 1.5，把生成结果落盘并返回可播放地址。
/// [imageDataUrl] 形如 `data:image/png;base64,...`（图片与音频/视频互斥）。
Future<Map<String, dynamic>> dbSeedAudioGenerate({
  required String prompt,
  String imageDataUrl = '',
  List<String> referenceAudios = const <String>[],
  String outputFormat = 'wav',
  int sampleRate = 44100,
  int speechRate = 0,
  int loudnessRate = 0,
  int pitchRate = 0,
  bool subtitles = true,
  bool watermark = false,
  String version = '1.5',
  int durationSec = 0,
  String name = '',
  String videoUrl = '',
  String targetLanguage = '',
}) async {
  final ver = version.trim();
  if (ver != '1.5' && ver != '1.0') {
    throw Exception('不支持的音频模型版本：$version（仅 1.0 / 1.5）');
  }
  var text = prompt.trim();
  final video = videoUrl.trim();
  if (text.isEmpty && video.isEmpty) {
    throw Exception('提示词不能为空');
  }
  // 1.0 提示词上限 3000 字符，1.5 为 10000
  final textLimit = ver == '1.0' ? 3000 : 10000;
  if (text.length > textLimit) text = text.substring(0, textLimit);
  // 1.5 没有 duration 字段，只能把目标时长写进提示词；1.0 走接口原生 duration
  if (ver == '1.5' && durationSec > 0) {
    text = '$text\n时长约 ${durationSec.clamp(5, 360)} 秒。';
  }
  final img = imageDataUrl.trim();
  final refs = referenceAudios
      .map((e) => e.trim())
      .where((e) => e.isNotEmpty)
      .toList(growable: false);
  // 上游硬约束：图片不能和音频/视频同时传入
  if (img.isNotEmpty && refs.isNotEmpty) {
    throw Exception('参考图片不能与参考音频同时传入');
  }
  // 1.0 最多 3 段参考音频，1.5 最多 6 段
  final maxRefs = ver == '1.0' ? 3 : 6;
  if (refs.length > maxRefs) {
    throw Exception('参考音频最多 $maxRefs 段');
  }
  for (final a in refs) {
    final isHttp = a.startsWith('http://') || a.startsWith('https://');
    final isData = a.startsWith('data:audio/');
    if (!isHttp && !isData) {
      throw Exception('参考音频必须是音频文件或可访问的 URL');
    }
    // 1.0 单段上限 10MB，1.5 为 15MB；base64 膨胀约 1.34 倍
    final maxChars = (ver == '1.0' ? 10 : 15) * 1000 * 1000 * 4 ~/ 3;
    if (a.length > maxChars) {
      throw Exception('单个参考音频不能超过 ${ver == '1.0' ? 10 : 15}MB');
    }
  }

  // 参考视频（台词翻配）仅支持 1.5；上游只接受 HTTP(S) 地址或 TOS URI，
  // 不接受本地文件的 base64 data URL，且不能与图片 / 参考音频同时传入。
  if (video.isNotEmpty) {
    if (ver == '1.0') {
      throw Exception('参考视频仅支持 Seed Audio 1.5');
    }
    final okVideo = video.startsWith('http://') ||
        video.startsWith('https://') ||
        video.startsWith('tos://');
    if (!okVideo) {
      throw Exception('参考视频必须是 HTTP(S) 地址或 TOS URI');
    }
    if (img.isNotEmpty || refs.isNotEmpty) {
      throw Exception('参考视频不能与参考图片或参考音频同时传入');
    }
  }

  if (ver == '1.0') {
    return _seedAudioV10(
      text: text,
      img: img,
      refs: refs,
      fmtInput: outputFormat,
      sampleRate: sampleRate,
      speechRate: speechRate,
      loudnessRate: loudnessRate,
      pitchRate: pitchRate,
      subtitles: subtitles,
      watermark: watermark,
      durationSec: durationSec,
      name: name,
    );
  }

  final content = <Map<String, dynamic>>[];
  if (video.isEmpty) {
    content.add(<String, dynamic>{'type': 'text', 'text': text});
  } else {
    // 视频翻配：仅传入视频块，不带文本 / 图片 / 音频（上游硬约束）。
    content.add(<String, dynamic>{
      'type': 'video_url',
      'video_url': <String, dynamic>{'url': video},
      'role': 'dubbing_video',
    });
  }
  if (img.isNotEmpty) {
    content.add(<String, dynamic>{
      'type': 'image_url',
      'image_url': <String, dynamic>{'url': img},
      'role': 'reference_image',
    });
  }
  for (final a in refs) {
    content.add(<String, dynamic>{
      'type': 'audio_url',
      'audio_url': <String, dynamic>{'url': a},
      'role': 'reference_audio',
    });
  }

  final fmt = <String>{'wav', 'mp3', 'pcm', 'ogg_opus'}.contains(outputFormat)
      ? outputFormat
      : 'wav';
  final rate = <int>[8000, 16000, 24000, 32000, 44100, 48000].contains(sampleRate)
      ? sampleRate
      : 44100;

  // 只允许 Seed Audio 1.5：传入的 model 一律忽略，禁止静默回退到 1.0 或其他音频模型
  final audioConfig = <String, dynamic>{'sample_rate': rate};
  if (video.isEmpty) {
    audioConfig['speech_rate'] = speechRate.clamp(-50, 100);
    audioConfig['loudness_rate'] = loudnessRate.clamp(-50, 100);
    audioConfig['pitch_rate'] = pitchRate.clamp(-12, 12);
  }
  final body = <String, dynamic>{
    'model': DB_SEED_AUDIO_MODEL,
    'content': content,
    'output_format': fmt,
    'audio_config': audioConfig,
    'watermark': watermark,
  };
  // 台詞翻配：参照動画または参照音声がある時だけ翻訳先言語を付与する。
  //   動画参照で言語留空（自動）→ dubbing_config を送らず上流の既定に任せる。
  //   音声参照で言語留空 → 既定で中文（zh）。
  //   参照がない場合、このブロックには入らない。
  if (video.isNotEmpty || refs.isNotEmpty) {
  const okLangs = {
    'zh', 'en', 'ja', 'ko', 'de', 'fr', 'pt-BR', 'th', 'id', 'vi',
    'ms', 'fil', 'it', 'ru', 'nl', 'pl', 'tr', 'sv', 'es-ES', 'es-MX',
    'ar', 'ro', 'hi',
  };
  var lang = targetLanguage.trim().toLowerCase();

  if (refs.isNotEmpty && lang.isEmpty) lang = 'zh';

  if (video.isNotEmpty && refs.isEmpty && okLangs.contains(lang)) {
    body['dubbing_config'] = <String, dynamic>{'target_language': lang};
  }
}


  final cfg = getDbConfig();
  // 1.5 只认方舟 Key；OpenSpeech Key 属于 1.0，不能拿来试 1.5，避免串额度
  final key = cfg.apiKey.trim();
  if (key.isEmpty) throw Exception('未配置方舟 API Key（Seed Audio 1.5）');

  final res = await _httpRaw(
    'POST',
    '${dbBaseUrl(cfg)}/contents/generations',
    headers: _jsonHeaders(key),
    body: utf8.encode(jsonEncode(body)),
    timeout: const Duration(minutes: 10),
  );
  if (res.code != 200) {
    throw Exception('Seed Audio 生成失败：${_errFromBytes(res.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(res.bytes, allowMalformed: true)));
  final contentOut = asMap(j['content']);
  final audios = contentOut['audios'];
  String remoteUrl = '';
  if (audios is List && audios.isNotEmpty) {
    remoteUrl = mStr(asMap(audios.first), 'url');
  }
  if (remoteUrl.isEmpty) throw Exception('Seed Audio 未返回音频地址');

  final dl = await _httpRaw('GET', remoteUrl,
      timeout: const Duration(minutes: 3));
  if (dl.code != 200 || dl.bytes.length < 200) {
    throw Exception('生成音频下载失败（HTTP ${dl.code}）');
  }
  // 以真实文件头为准：上游即使忽略 output_format 返回了 WAV，
  // 也绝不能把 RIFF/WAVE 数据命名成 .mp3（Android 会按 mp3 解码失败）。
  final actualFmt = audioFormatFromBytes(dl.bytes, fallback: fmt);
  final mime = audioMimeForFormat(actualFmt);
  final baseName = audioBaseName(
      name, 'seed_audio_${fmtStamp14(DateTime.now())}');
  final blobName = '$baseName.$actualFmt';
  final meta = saveDbBlob(
    dl.bytes,
    blobName,
    mime,
    'audio',
    source: 'seed-audio-1.5',
    prompt: truncateRunes(text, 120),
  );

  // 字幕是次要产物：拿不到不影响出声，失败就留空
  var srt = '';
  final subs = contentOut['subtitles'];
  if (subs is List) {
    for (final s in subs) {
      final sm = asMap(s);
      if (mStr(sm, 'format') == 'srt') {
        final u = mStr(sm, 'url');
        if (u.isNotEmpty) {
          try {
            final sr = await _httpRaw('GET', u,
                timeout: const Duration(seconds: 20));
            if (sr.code == 200) {
              srt = utf8.decode(sr.bytes, allowMalformed: true);
            }
          } catch (_) {}
        }
        break;
      }
    }
  }

  final usage = asMap(j['usage']);
  return <String, dynamic>{
    'success': true,
    'file': _fileJson(meta),
    'audioUrl': meta == null ? '' : '/api/ds-files/download?id=${meta.id}',
    'format': actualFmt,
    'durationMs': intArgDefault(usage, 'duration_ms', 0),
    'srt': srt,
    'version': '1.5',
    'model': DB_SEED_AUDIO_MODEL,
  };
}

/// Seed Audio 1.0：OpenSpeech 接口，与 1.5 的方舟接口完全隔离。
/// 只读取音频生成专用 Key（audioGenApiKey），不会拿方舟 Key 去试，
/// 避免同一份额度被错误扣到别的服务上。
Future<Map<String, dynamic>> _seedAudioV10({
  required String text,
  required String img,
  required List<String> refs,
  required String fmtInput,
  required int sampleRate,
  required int speechRate,
  required int loudnessRate,
  required int pitchRate,
  required bool subtitles,
  required bool watermark,
  required int durationSec,
  required String name,
}) async {
  final cfg = getDbConfig();
  // 1.0 用 OpenSpeech（语音技术）的 Key：优先「豆包オーディオ生成キー」，
  // 没填就回退「豆包音声 API Key（Seeduplex 用）」——两者同属 OpenSpeech 控制台，
  // 不需要用户为 1.0 再单独维护一份相同的 Key。
  final key = cfg.audioGenApiKey.trim().isNotEmpty
      ? cfg.audioGenApiKey.trim()
      : cfg.duplexApiKey.trim();
  if (key.isEmpty) {
    throw Exception('未配置 OpenSpeech Key（豆包オーディオ生成キー 或 豆包音声 API Key）');
  }
  final references = <Map<String, dynamic>>[];
  if (img.isNotEmpty) references.add({'image_data': _stripDataUrl(img)});
  for (final a in refs) {
    references.add({'audio_data': _stripDataUrl(a)});
  }
  final fmt = <String>{'wav', 'mp3', 'pcm', 'ogg_opus'}.contains(fmtInput)
      ? fmtInput
      : 'wav';
  final rate = <int>[8000, 16000, 24000, 32000, 40000, 44100, 48000]
          .contains(sampleRate)
      ? sampleRate
      : 44100;
  final body = <String, dynamic>{
    'model': DB_SEED_AUDIO_V10_MODEL,
    'text_prompt': text,
    if (references.isNotEmpty) 'references': references,
    if (durationSec > 0) 'duration': durationSec,
    'audio_config': <String, dynamic>{
      'format': fmt,
      'sample_rate': rate,
      'speech_rate': speechRate.clamp(-50, 100),
      'loudness_rate': loudnessRate.clamp(-50, 100),
      'pitch_rate': pitchRate.clamp(-12, 12),
      'enable_subtitle': subtitles,
      if (durationSec > 0) 'duration': durationSec,
    },
    'watermark': <String, dynamic>{'aigc_watermark': watermark},
  };
  final res = await _httpRaw(
    'POST',
    '$DB_OPENSPEECH_BASE/api/v3/tts/create',
    headers: <String, String>{
      'Content-Type': 'application/json',
      'X-Api-Key': key,
    },
    body: utf8.encode(jsonEncode(body)),
    timeout: const Duration(minutes: 6),
  );
  if (res.code != 200) {
    throw Exception('Seed Audio 1.0 生成失败：${_errFromBytes(res.bytes)}');
  }
  final j = asMap(jsonDecode(utf8.decode(res.bytes, allowMalformed: true)));
  final msg = mStr(j, 'message');
  if (mStr(j, 'audio').isEmpty && mStr(j, 'url').isEmpty) {
    throw Exception('Seed Audio 1.0 生成失败：${msg.isEmpty ? '未返回音频' : msg}');
  }
  List<int> bytes;
  final remoteUrl = mStr(j, 'url');
  if (remoteUrl.isNotEmpty) {
    final dl = await _httpRaw('GET', remoteUrl,
        timeout: const Duration(minutes: 3));
    if (dl.code != 200 || dl.bytes.length < 200) {
      throw Exception('Seed Audio 1.0 音频下载失败（HTTP ${dl.code}）');
    }
    bytes = dl.bytes;
  } else {
    try {
      bytes = base64Decode(mStr(j, 'audio'));
    } catch (_) {
      throw Exception('Seed Audio 1.0 返回的音频无法解码');
    }
  }
  // 与 1.5 一致：真实文件头优先，扩展名/MIME/返回格式三者必须一致。
  final actualFmt = audioFormatFromBytes(bytes, fallback: fmt);
  final mime = audioMimeForFormat(actualFmt);
  final baseName = audioBaseName(
      name, 'seed_audio_v10_${fmtStamp14(DateTime.now())}');
  final blobName = '$baseName.$actualFmt';
  final meta = saveDbBlob(
    bytes,
    blobName,
    mime,
    'audio',
    source: 'seed-audio-1.0',
    prompt: truncateRunes(text, 120),
  );
  final durSec = (j['duration'] is num) ? (j['duration'] as num).toDouble() : 0.0;
  return <String, dynamic>{
    'success': true,
    'file': _fileJson(meta),
    'audioUrl': meta == null ? '' : '/api/ds-files/download?id=${meta.id}',
    'format': actualFmt,
    'durationMs': (durSec * 1000).round(),
    'srt': '',
    'version': '1.0',
    'model': DB_SEED_AUDIO_V10_MODEL,
  };
}

String _stripDataUrl(String v) {
  final i = v.indexOf(',');
  if (v.startsWith('data:') && i > 0) return v.substring(i + 1);
  return v;
}

Future<void> handleDbSeedAudio(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    // 请求体整体上限 128MB：参考素材以 Base64 内联、体积约膨胀 1/3。
    body = await readJsonBody(req, limit: dbSeedAudioMaxBodyBytes);
  } on FormatException catch (e) {
    await dsJSONErr(res, 400,
        e.message == '请求体超过大小上限' ? '请求体超过大小上限' : '无效的请求体');
    return;
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final audios = <String>[];
    final rawAudios = body['audios'];
    if (rawAudios is List) {
      for (final a in rawAudios) {
        final s = '$a'.trim();
        if (s.isNotEmpty) audios.add(s);
      }
    }
    final out = await dbSeedAudioGenerate(
      prompt: mStr(body, 'prompt'),
      imageDataUrl: mStr(body, 'image'),
      referenceAudios: audios,
      outputFormat: trimOr(mStr(body, 'outputFormat'), 'wav'),
      sampleRate: intArgDefault(body, 'sampleRate', 44100),
      speechRate: intArgDefault(body, 'speechRate', 0),
      loudnessRate: intArgDefault(body, 'loudnessRate', 0),
      pitchRate: intArgDefault(body, 'pitchRate', 0),
      subtitles: body['subtitles'] != false,
      watermark: body['watermark'] == true,
      version: trimOr(mStr(body, 'version'), '1.5'),
      durationSec: intArgDefault(body, 'duration', 0),
      name: mStr(body, 'name'),
      videoUrl: mStr(body, 'video'),
      targetLanguage: mStr(body, 'targetLanguage'),
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ Seed Audio 生成错误: $e');
    await dsJSONErr(res, 502, dbErrText(e));
  }
}

Future<void> handleDbPodcast(HttpRequest req) async {  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final out = await dbGeneratePodcast(
      topic: mStr(body, 'topic'),
      style: mStr(body, 'style'),
      minutes: intArgDefault(body, 'minutes', 3),
      name: mStr(body, 'name'),
      lang: trimOr(mStr(body, 'lang'), 'zh'),
      voiceA: mStr(body, 'voiceA'),
      voiceB: mStr(body, 'voiceB'),
      model: mStr(body, 'model'),
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包播客生成错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

/// 从 multipart / 原始 body 中取出音频字节
List<int> extractAudioPayload(List<int> raw) {
  // 找第一个 \r\n\r\n 作为头结束，再找最后一个 \r\n--boundary
  final headEnd = _indexOfSeq(raw, [13, 10, 13, 10], 0);
  if (headEnd < 0) return raw;
  final head = latin1.decode(raw.sublist(0, headEnd), allowInvalid: true);
  if (!head.toLowerCase().contains('content-disposition')) return raw;
  final start = headEnd + 4;
  // 尾部：\r\n--boundary
  var tailStart = raw.length;
  for (var i = raw.length - 4; i >= start; i--) {
    if (raw[i] == 13 && raw[i + 1] == 10 && raw[i + 2] == 45 && raw[i + 3] == 45) {
      tailStart = i;
      break;
    }
  }
  if (tailStart <= start) return raw.sublist(start);
  return raw.sublist(start, tailStart);
}

int _indexOfSeq(List<int> hay, List<int> needle, int from) {
  outer:
  for (var i = from; i <= hay.length - needle.length; i++) {
    for (var j = 0; j < needle.length; j++) {
      if (hay[i + j] != needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

String _fileNameFromMultipart(List<int> raw, String fallback) {
  final headEnd = _indexOfSeq(raw, [13, 10, 13, 10], 0);
  if (headEnd < 0) return fallback;
  final head = latin1.decode(raw.sublist(0, headEnd), allowInvalid: true);
  final m = RegExp(r'filename="([^"]+)"').firstMatch(head);
  if (m != null && m.group(1)!.trim().isNotEmpty) {
    return sanitizeFileName(m.group(1)!);
  }
  final ct = RegExp(r'Content-Type:\s*(audio/[a-zA-Z0-9.+-]+)').firstMatch(head);
  if (ct != null) {
    final sub = ct.group(1)!.split('/').last.toLowerCase();
    return 'audio.$sub';
  }
  return fallback;
}

Future<void> handleDbAsr(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  final ct = (req.headers.contentType?.mimeType ?? '').toLowerCase();
  List<int> raw;
  try {
    raw = await readBodyBytes(req, limit: 60 * 1024 * 1024);
  } catch (_) {
    await dsJSONErr(res, 400, '音频读取失败');
    return;
  }
  try {
    List<int> audio;
    var name = 'audio.webm';
    if (ct.contains('application/json')) {
      final j = asMap(jsonDecode(utf8.decode(raw, allowMalformed: true)));
      final b64 = mStr(j, 'audioBase64');
      if (b64.isEmpty) {
        await dsJSONErr(res, 400, 'audioBase64 为空');
        return;
      }
      audio = base64.decode(b64);
      name = trimOr(mStr(j, 'fileName'), 'audio.webm');
    } else {
      audio = extractAudioPayload(raw);
      name = _fileNameFromMultipart(raw, 'audio.webm');
    }
    var usedModel = '';
    var usedEndpoint = '';
    final text = await dbTranscribeBytes(audio, name, onRoute: (m, e) {
      usedModel = m;
      usedEndpoint = e;
    });
    await dsJSONOk(res, 200, {
      'success': true,
      'text': text,
      'model': usedModel,
      'endpoint': usedEndpoint,
    });
  } catch (e) {
    logp('❌ 豆包 ASR 错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbVoiceTurn(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  final ct = (req.headers.contentType?.mimeType ?? '').toLowerCase();
  List<int> raw;
  try {
    raw = await readBodyBytes(req, limit: 60 * 1024 * 1024);
  } catch (_) {
    await dsJSONErr(res, 400, '音频读取失败');
    return;
  }
  try {
    var audio = <int>[];
    var name = 'audio.webm';
    var history = <Map<String, dynamic>>[];
    var lang = req.headers.value('x-dsc-lang') ?? 'zh';
    var voice = req.headers.value('x-db-voice') ?? '';
    var model = req.headers.value('x-db-model') ?? '';
    var textInput = '';
    if (ct.contains('application/json')) {
      final j = asMap(jsonDecode(utf8.decode(raw, allowMalformed: true)));
      final b64 = mStr(j, 'audioBase64');
      textInput = mStr(j, 'text');
      if (b64.isEmpty && textInput.trim().isEmpty) {
        await dsJSONErr(res, 400, 'audioBase64 为空');
        return;
      }
      if (b64.isNotEmpty) audio = base64.decode(b64);
      name = trimOr(mStr(j, 'fileName'), 'audio.webm');
      history = asList(j['history']).map((e) => asMap(e)).toList();
      lang = trimOr(mStr(j, 'lang'), lang);
      voice = trimOr(mStr(j, 'voice'), voice);
      model = trimOr(mStr(j, 'model'), model);
    } else {
      audio = extractAudioPayload(raw);
      name = _fileNameFromMultipart(raw, 'audio.webm');
    }
    final out = await dbVoiceTurn(
      audio: audio,
      fileName: name,
      history: history,
      lang: lang,
      voice: voice,
      model: model,
      text: textInput,
    );
    await dsJSONOk(res, 200, out);
  } catch (e) {
    logp('❌ 豆包语音通话错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbChat(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  try {
    final system = mStr(body, 'system');
    final msgs = asList(body['messages'])
        .map((e) => asMap(e))
        .map((m) => <String, dynamic>{
              'role': mStr(m, 'role', 'user'),
              'content': mStr(m, 'content'),
            })
        .toList();
    if (msgs.isEmpty) {
      final p = mStr(body, 'prompt');
      if (p.trim().isNotEmpty) msgs.add({'role': 'user', 'content': p});
    }
    if (msgs.isEmpty) {
      await dsJSONErr(res, 400, '消息为空');
      return;
    }
    final text = await dbChatText(system, msgs,
        model: mStr(body, 'model'),
        maxTokens: intArgDefault(body, 'maxTokens', 8192),
        temperature: double.tryParse(mStr(body, 'temperature')) ?? 0.8);
    await dsJSONOk(res, 200, {'success': true, 'text': text});
  } catch (e) {
    logp('❌ 豆包聊天错误: $e');
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<void> handleDbAudioAnalyze(HttpRequest req) async {
  final res = req.response;
  if (req.method != 'POST') {
    await dsJSONErr(res, 405, 'Method not allowed');
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, '无效的请求体');
    return;
  }
  final fileID = mStr(body, 'fileId');
  final cfg = getDbConfig();
  final prompt = mStr(body, 'prompt');
  final wantModel = trimOr(mStr(body, 'model'), cfg.chatModel);
  try {
    final meta = getDsFileMeta(fileID);
    if (meta == null) throw Exception('找不到音频文件：$fileID');
    final absPath = '$DSFilesBlobDir/${meta.relPath}';
    if (!File(absPath).existsSync()) throw Exception('找不到音频文件本体：${meta.name}');
    final bytes = dsReadPlainFileBytes(absPath);
    if (bytes.length > 40 * 1024 * 1024) {
      throw Exception('音频文件过大（上限 40MB）');
    }

    // ① 主路径：模型本身支持音频理解 → 音频原文直接送入方舟，
    //    由豆包自己听、自己总结，并先思考再作答（不做二次转述）。
    if (dbSupportsAudioInput(wantModel)) {
      final prepared = await dbPrepareAudioForArk(bytes, meta.name);
      final question = prompt.trim().isEmpty
          ? '请详细告诉我这段音频的内容。里面说了什么。'
              '请整理并归纳要点。'
          : prompt.trim();
      final content = <Map<String, dynamic>>[
        dbAudioPart(prepared.format, base64Encode(prepared.bytes)),
        {'type': 'text', 'text': question},
      ];
      final answer = await _dbChatRawOnce(
        cfg,
        wantModel,
        <Map<String, dynamic>>[
          {'role': 'user', 'content': content}
        ],
        maxTokens: intArgDefault(body, 'maxTokens', 8192),
        temperature: 0.6,
        thinking: true,
      );
      await dsJSONOk(res, 200, {
        'success': true,
        'text': answer,
        'analysis': answer,
        'nativeAudio': true,
        'model': wantModel,
      });
      return;
    }

    // ② 回退：模型不支持音频理解 → 用豆包做文字转写，再让豆包文本模型分析。
    //    这条路径消耗的同样是豆包（方舟）用量，不涉及 DeepSeek。
    final text = await dbTranscribeFile(fileID);
    var analysis = '';
    if (prompt.trim().isNotEmpty) {
      analysis = await _dbChatRawOnce(
        cfg,
        _dbPickChatModel(wantModel, cfg),
        <Map<String, dynamic>>[
          {'role': 'user', 'content': '语音转写:\n$text\n\n请求: $prompt'}
        ],
        maxTokens: 8192,
        temperature: 0.7,
        thinking: false,
        systemPrompt: '你是音频内容分析专家。请依据给定的转写文本作答，'
            '不要编造转写中不存在的内容。',
      );
    }
    await dsJSONOk(res, 200, {
      'success': true,
      'text': text,
      'analysis': analysis,
      'nativeAudio': false,
      'model': _dbPickChatModel(wantModel, cfg),
      'note': dbLocalized(dsRequestLang(req, body), 'transcribeNote'),
    });
  } catch (e) {
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

// ==================== Seed-Audio 音频生成能力 ====================

Future<void> handleDbAudioGenerate(HttpRequest req) async {
  final res = req.response;
  if (req.method != "POST") {
    await dsJSONErr(res, 405, "Method not allowed");
    return;
  }
  Map<String, dynamic> body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    await dsJSONErr(res, 400, "无效的请求体");
    return;
  }
  try {
    final prompt = mStr(body, "text_prompt");
    final duration = intArgDefault(body, 'duration', 0);
    final out = await dbGenerateAudio(
      prompt,
      model: mStr(body, "model"),
      duration: duration,
      audioConfig: body["audio_config"] is Map ? asMap(body["audio_config"]) : null,
    );
    final name = trimOr(mStr(body, "name"), "seed_audio_${fmtStamp14(DateTime.now())}");
    final baseName = audioBaseName(name, 'seed_audio_${fmtStamp14(DateTime.now())}');
    final meta = saveDbBlob(out.bytes, '$baseName.${out.format}',
        audioMimeForFormat(out.format), "audio",
        source: "seed-audio", prompt: prompt);
    await dsJSONOk(res, 200, {
      "success": true,
      "file": _fileJson(meta),
      "audioUrl": meta == null ? "" : "/api/ds-files/download?id=${meta.id}",
      "format": out.format,
    });
  } catch (e) {
    logp("❌ Seed-Audio 生成错误: $e");
    await dsJSONErr(res, 500, dbErrText(e));
  }
}

Future<({List<int> bytes, String format})> dbGenerateAudio(
  String textPrompt, {
  String? model,
  int duration = 0,
  Map<String, dynamic>? audioConfig,
}) async {
  final cfg = getDbConfig();
  
  var genKey = cfg.audioGenApiKey.trim();
  if (genKey.isEmpty) genKey = cfg.apiKey.trim();
  if (genKey.isEmpty) throw Exception("请先在设置中填写音频生成 API Key");

  final prompt = textPrompt.trim();
  if (prompt.isEmpty) throw Exception("音频生成描述为空");

  // 通道 1：方舟原生 Key
  if (genKey.startsWith('ark-')) {
    final body = <String, dynamic>{
      'model': (model != null && model.trim().isNotEmpty) ? model.trim() : 'doubao-tts',
      'input': prompt,
      'voice': 'zh_female_xiaohe_uranus_bigtts',
      'response_format': 'wav',
    };
    final r = await _httpRaw(
      "POST", "${dbBaseUrl(cfg)}/audio/speech",
      headers: _jsonHeaders(cfg.apiKey),
      body: utf8.encode(jsonEncode(body)),
      timeout: const Duration(seconds: 120),
    );
    if (r.code != 200) throw Exception("方舟音频生成失败（HTTP ${r.code}）：${_errFromBytes(r.bytes)}");
    return (bytes: r.bytes, format: audioFormatFromBytes(r.bytes, fallback: 'wav'));
  }

  // 通道 2：OpenSpeech 专用通道 (Seed-Audio)
  final body = <String, dynamic>{
    "model": (model != null && model.trim().isNotEmpty) ? model.trim() : "seed-audio-1.0",
    "text_prompt": prompt,
  };
  
  // ★ 修复：同时放在顶层和 audio_config 里，确保接口一定能读到
  if (duration > 0) {
    body["duration"] = duration;
  }
  
  final finalAudioConfig = <String, dynamic>{};
  if (audioConfig != null && audioConfig.isNotEmpty) {
    finalAudioConfig.addAll(audioConfig);
  }
  // 音频生成成品统一请求真实 WAV；下方仍按文件头复核，绝不盲信参数。
  finalAudioConfig["format"] = 'wav';
  if (duration > 0) {
    finalAudioConfig["duration"] = duration; 
  }
  if (finalAudioConfig.isNotEmpty) {
    body["audio_config"] = finalAudioConfig;
  }

  final r = await _httpRaw(
    "POST", "https://openspeech.bytedance.com/api/v3/tts/create",
    headers: {
      "Content-Type": "application/json",
      "X-Api-Key": genKey, 
    },
    body: utf8.encode(jsonEncode(body)),
    timeout: const Duration(seconds: 120),
  );

  if (r.code != 200) {
    final errStr = _errFromBytes(r.bytes);
    if (r.code == 403) throw Exception("【控制台未开通服务】请前往火山引擎语音控制台开通服务。");
    throw Exception("Seed-Audio 生成失败（HTTP ${r.code}）：$errStr");
  }
  
  if (r.bytes.length > 4 && r.bytes[0] == 0x7B) {
    try {
      final jsonStr = utf8.decode(r.bytes, allowMalformed: true);
      final j = asMap(jsonDecode(jsonStr));
      final b64Audio = mStr(j, 'audio');
      if (b64Audio.isNotEmpty) {
        final bytes = base64.decode(b64Audio);
        return (bytes: bytes, format: audioFormatFromBytes(bytes, fallback: 'wav'));
      }
      throw Exception("接口返回了未知的 JSON：$jsonStr");
    } catch (e) {
      throw Exception("解析音频数据失败：$e");
    }
  }
  
  if (r.bytes.length < 128) throw Exception("返回的音频数据过短");
  return (bytes: r.bytes, format: audioFormatFromBytes(r.bytes, fallback: 'wav'));
}


// ------------------------------------------------------------
// 豆包原生播客（HTTP SSE 接口，官方推荐，无需 Protobuf 依赖）
//   POST https://openspeech.bytedance.com/api/v3/podcast/sse
//   headers: x-api-key / x-api-resource-id=volc.service_type.10050 / Accept: text/event-stream
//   action: 0=根据文本/网页/文件总结生成，3=按对话文本直接合成，4=按话题联网生成
//   事件：150=session_id，360/361/362=每轮文本与音频分片(Base64 按序拼接)，
//         152+code=20000000=生成成功，363=完整音频链接(return_audio_url=true)
//   额度：仅消耗豆包语音播客额度（语音侧 token），不消耗方舟文本额度。
// ------------------------------------------------------------
const String dbPodcastSseUrl =
    'https://openspeech.bytedance.com/api/v3/podcast/sse';
const String dbPodcastResourceId = 'volc.service_type.10050';

Future<void> handleDbPodcastSse(HttpRequest req) async {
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
  final cfg = getDbConfig();
  // 播客走语音侧 OpenSpeech 通道；不能回退到方舟 Key。
  var key = cfg.audioGenApiKey.trim();
  if (key.isEmpty) key = cfg.duplexApiKey.trim();
  if (key.isEmpty) {
    await errJson(res, 400, '播客需要语音侧 API Key（OpenSpeech）。请在设置中填写「音频生成 Key」。');
    return;
  }
  try {
    final out = await dbGeneratePodcastNative(body, key);
    await jsonResponse(res, 200, out);
  } catch (e) {
    logp('❌ 豆包原生播客生成错误: $e');
    await errJson(res, 500, dbErrText(e));
  }
}

/// 将豆包原生播客 PCM（24kHz / 16bit / 单声道）无损封装为 WAV 容器。
/// 说明：官方 SSE 接口 audio_config.format 仅支持 mp3/ogg_opus/pcm/aac，不直接输出 wav；
///       pcm 是模型的原生无损输出（无压缩），而 WAV = PCM + 44 字节文件头，
///       因此「pcm 封装 wav」属于无损容器封装，绝非有损转码，音质与模型输出逐字节一致。
List<int> _pcmToWav(List<int> pcm, {int sampleRate = 24000, int channels = 1, int bitsPerSample = 16}) {
  List<int> le(int v, int n) {
    final o = <int>[];
    for (var i = 0; i < n; i++) {
      o.add((v >> (8 * i)) & 0xff);
    }
    return o;
  }
  final byteRate = sampleRate * channels * (bitsPerSample ~/ 8);
  final blockAlign = channels * (bitsPerSample ~/ 8);
  final dataSize = pcm.length;
  final head = <int>[];
  void ascii(String s) => head.addAll(utf8.encode(s));
  void u32(int v) => head.addAll(le(v, 4));
  void u16(int v) => head.addAll(le(v, 2));
  ascii('RIFF');
  u32(36 + dataSize); // 文件总长 - 8
  ascii('WAVE');
  ascii('fmt ');
  u32(16);            // fmt 子块大小
  u16(1);             // 音频格式：PCM
  u16(channels);      // 声道数
  u32(sampleRate);    // 采样率
  u32(byteRate);      // 字节率
  u16(blockAlign);    // 块对齐
  u16(bitsPerSample); // 位深
  ascii('data');
  u32(dataSize);      // 数据长度
  return <int>[...head, ...pcm];
}

/// 调用豆包原生播客 SSE，收集音频与文本并落盘
Future<Map<String, dynamic>> dbGeneratePodcastNative(
    Map<String, dynamic> body, String key) async {
  final action = int.tryParse('${body['action'] ?? '0'}') ?? 0;
  if (action != 0 && action != 3 && action != 4) {
    throw Exception('不支持的 action：$action（支持 0=文本生成 / 3=对话合成 / 4=话题联网）');
  }
  final rawMinutes = body.containsKey('minutes')
      ? int.tryParse('${body['minutes']}')
      : 5;
  if (rawMinutes == null || rawMinutes < 1 || rawMinutes > 30) {
    throw Exception('播客时长必须是 1 到 30 的整数分钟');
  }
  final durationParts = <int>[];
  var remainingMinutes = rawMinutes;
  while (remainingMinutes > 10) {
    durationParts.add(10);
    remainingMinutes -= 10;
  }
  durationParts.add(remainingMinutes);

  // 透传官方字段，鉴权由服务端补（voice / input_text / topic / dialogues 等原样转发）
  final requestLang = mStr(body, 'lang', 'zh').toLowerCase();
  final payload = <String, dynamic>{'action': action};
  body.forEach((k, v) {
    if (k == 'action' || k == 'name' || k == 'minutes' || k == 'lang') return;
    payload[k] = v;
  });
  if (!payload.containsKey('return_audio_url')) {
    payload['return_audio_url'] = true;
  }

  final dialogueParts = action == 3
      ? _splitPodcastDialogues(asList(payload['nlp_texts']), durationParts)
      : const <List<Map<String, dynamic>>>[];
  if (action == 3 && dialogueParts.any((part) => part.isEmpty)) {
    throw Exception('对话文本不足以拆分为完整分段，请补充台词后重试');
  }

  final combinedAudio = <int>[];
  final combinedTexts = <String>[];
  final sessionIds = <String>[];
  var combinedAudioUrl = '';
  var previousContext = '';
  for (var i = 0; i < durationParts.length; i++) {
    final partPayload = Map<String, dynamic>.from(payload);
    if (durationParts.length > 1) {
      final partInstruction = _dbPodcastPartInstruction(
          requestLang, i + 1, durationParts.length, durationParts[i]);
      if (action == 0) {
        partPayload['input_text'] =
            '${mStr(payload, 'input_text')}$partInstruction'
            '${_dbPodcastContextPrompt(requestLang, previousContext)}';
      } else if (action == 4) {
        partPayload['prompt_text'] =
            '${mStr(payload, 'prompt_text')}$partInstruction'
            '${_dbPodcastContextPrompt(requestLang, previousContext)}';
      } else {
        partPayload['nlp_texts'] = dialogueParts[i];
        if (previousContext.isNotEmpty) {
          final contextDialogue = _dbPodcastContextDialogue(
              requestLang, previousContext);
          partPayload['nlp_texts'] = <Map<String, dynamic>>[
            contextDialogue,
            ...dialogueParts[i],
          ];
        }
      }
    } else if (action == 3) {
      partPayload['nlp_texts'] = dialogueParts[i];
    }

    final part = await _dbGeneratePodcastNativePart(partPayload, key);
    final partAudio = (part['audioBytes'] as List<int>);
    if (combinedAudio.isEmpty) {
      combinedAudio.addAll(partAudio);
    } else {
      // 多段 PCM 拼接处只重叠约 150ms；相邻波形淡入淡出，避免相位突变产生爆音。
      final crossfaded =
          _dbCrossfadePcm(combinedAudio, partAudio);
      combinedAudio
        ..clear()
        ..addAll(crossfaded);
    }
    combinedTexts.addAll((part['texts'] as List<String>));
    previousContext = _dbPodcastScriptTail(
        (part['texts'] as List<String>), 600);
    final sessionId = mStr(part, 'sessionId');
    if (sessionId.isNotEmpty) sessionIds.add(sessionId);
    final audioUrl = mStr(part, 'audioUrl');
    if (audioUrl.isNotEmpty) combinedAudioUrl = audioUrl;
  }
  if (combinedAudio.isEmpty) {
    throw Exception('播客未返回完整音频');
  }

  final name = trimOr(mStr(body, 'name'),
      'doubao_podcast_${fmtStamp14(DateTime.now())}');
  final prompt = trimOr(mStr(body, 'input_text'),
      trimOr(mStr(body, 'topic'), trimOr(mStr(body, 'query'), '')));
  // 每个分段的 PCM 均按原始字节顺序拼接，只有全部成功后才保存，避免留下半成品。
  final wavBytes = _pcmToWav(combinedAudio);
  final meta = saveDbBlob(wavBytes, name, 'audio/wav', 'audio',
      source: 'doubao-podcast-native', prompt: prompt);
  if (meta == null) throw Exception('播客音频保存失败');
  return <String, dynamic>{
    'success': true,
    'file': _fileJson(meta),
    'sessionId': sessionIds.join(','),
    'scriptText': combinedTexts.join('\n'),
    'audioUrl': combinedAudioUrl,
    'action': action,
    'bytes': combinedAudio.length,
    'durationSeconds': combinedAudio.length / (24000 * 2),
    'requestedMinutes': rawMinutes,
    'segments': durationParts.length,
  };
}

/// 保留上一段播客脚本末尾最多 600 个 Unicode 字符，供下一段作为短上下文。
/// 使用 runes 截断可避免中文、日文等字符被截成不完整的字符序列。
String _dbPodcastScriptTail(List<String> texts, int maxChars) {
  final combined = texts
      .map((text) => text.trim())
      .where((text) => text.isNotEmpty)
      .join('\n');
  if (combined.isEmpty) return '';
  final runes = combined.runes.toList();
  if (runes.length <= maxChars) return combined;
  return String.fromCharCodes(runes.sublist(runes.length - maxChars));
}

String _dbPodcastContextPrompt(String lang, String context) {
  if (context.isEmpty) return '';
  switch (lang) {
    case 'ja':
      return '\n\n【前のパート末尾の台本（参考のみ。繰り返さない）】\n$context';
    case 'en':
      return '\n\n[Script from the end of the previous part for reference only; do not repeat it]\n$context';
    case 'fr':
      return '\n\n[Script de la fin de la partie précédente, à utiliser comme référence uniquement sans le répéter]\n$context';
    case 'ru':
      return '\n\n[Конец сценария предыдущей части только для справки; не повторять его]\n$context';
    case 'ko':
      return '\n\n[이전 파트의 대본 끝부분은 참고용이며 반복하지 마세요]\n$context';
    default:
      return '\n\n【上一段播客脚本结尾（仅作上下文参考，不要重复朗读）】\n$context';
  }
}

Map<String, dynamic> _dbPodcastContextDialogue(String lang, String context) {
  final prompt = _dbPodcastContextPrompt(lang, context).trim();
  return <String, dynamic>{'text': prompt, 'speaker': ''};
}

/// 对两个 24kHz、16bit、单声道、小端 PCM 片段执行 150ms 交叉淡入淡出。
/// 仅重叠拼接边界：上一段末尾线性降至静音，下一段开头线性从静音升起。
List<int> _dbCrossfadePcm(List<int> previous, List<int> next,
    {int sampleRate = 24000, int crossfadeMillis = 150}) {
  var a = previous;
  var b = next;
  if (a.length.isOdd) a = a.sublist(0, a.length - 1);
  if (b.length.isOdd) b = b.sublist(0, b.length - 1);
  if (a.isEmpty || b.isEmpty) return <int>[...a, ...b];

  final fadeSamples = sampleRate * crossfadeMillis ~/ 1000;
  var overlapSamples =
      fadeSamples.clamp(1, math.min(a.length ~/ 2, b.length ~/ 2)).toInt();
  if (overlapSamples <= 0) return <int>[...a, ...b];
  final overlapBytes = overlapSamples * 2;

  final prefix = a.sublist(0, a.length - overlapBytes);
  final mixed = <int>[];
  for (var i = 0; i < overlapSamples; i++) {
    final aOffset = a.length - overlapBytes + i * 2;
    final bOffset = i * 2;
    final aSample = a[aOffset] | (a[aOffset + 1] << 8);
    final bSample = b[bOffset] | (b[bOffset + 1] << 8);
    final signedA = aSample >= 0x8000 ? aSample - 0x10000 : aSample;
    final signedB = bSample >= 0x8000 ? bSample - 0x10000 : bSample;
    final fadeOut = (overlapSamples - i) / overlapSamples;
    final fadeIn = i / overlapSamples;
    final value =
        (signedA * fadeOut + signedB * fadeIn).round().clamp(-32768, 32767).toInt();
    final u = value & 0xffff;
    mixed.add(u & 0xff);
    mixed.add((u >> 8) & 0xff);
  }
  final suffix = b.sublist(overlapBytes);
  return <int>[...prefix, ...mixed, ...suffix];
}

String _dbPodcastPartInstruction(
    String lang, int part, int total, int minutes) {
  switch (lang) {
    case 'ja':
      return '\n\nこれは全${total}部構成の第${part}部です。約${minutes}分の内容だけを生成してください。'
          '番組全体を最初から繰り返さず、話題を自然に続け、この部分を最後まで完成させてください。';
    case 'en':
      return '\n\nThis is part $part of $total of one continuous podcast. '
          'Generate only this complete part, about $minutes minutes long. '
          'Do not restart or repeat the whole program; continue the subject naturally and finish this part.';
    case 'fr':
      return '\n\nVoici la partie $part sur $total d’un même podcast. '
          'Générez uniquement cette partie complète, d’environ $minutes minutes. '
          'Ne recommencez pas le programme ; poursuivez naturellement le sujet et terminez cette partie.';
    case 'ru':
      return '\n\nЭто часть $part из $total одного цельного подкаста. '
          'Создайте только эту завершённую часть примерно на $minutes мин. '
          'Не начинайте программу заново и не повторяйте её целиком; естественно продолжите тему и завершите эту часть.';
    case 'ko':
      return '\n\n이 내용은 하나의 연속된 팟캐스트 중 $total개 가운데 $part번째 부분입니다. '
          '약 $minutes분 분량의 이 부분만 완성해 주세요. 전체 프로그램을 처음부터 반복하지 말고 '
          '주제를 자연스럽게 이어가며 이 부분을 마무리하세요.';
    default:
      return '\n\n这是完整播客的第 $part/$total 段，只生成这一段完整内容，时长约 $minutes 分钟。'
          '不要从头重复整期节目，请自然延续主题并完整结束本段。';
  }
}

List<List<Map<String, dynamic>>> _splitPodcastDialogues(
    List<dynamic> raw, List<int> durations) {
  final remaining = <Map<String, dynamic>>[];
  for (final item in raw) {
    final entry = asMap(item);
    final text = mStr(entry, 'text');
    if (text.trim().isEmpty) continue;
    remaining.add(<String, dynamic>{
      'text': text,
      'speaker': mStr(entry, 'speaker'),
    });
  }
  if (remaining.isEmpty) {
    throw Exception('对话合成需要至少一条有效台词');
  }

  var remainingChars =
      remaining.fold<int>(0, (sum, entry) => sum + (entry['text'] as String).runes.length);
  var remainingMinutes = durations.fold<int>(0, (sum, value) => sum + value);
  final output = <List<Map<String, dynamic>>>[];
  for (var partIndex = 0; partIndex < durations.length; partIndex++) {
    if (partIndex == durations.length - 1) {
      output.add(List<Map<String, dynamic>>.from(remaining));
      break;
    }
    final budget = (remainingChars * durations[partIndex] / remainingMinutes)
        .round()
        .clamp(1, remainingChars)
        .toInt();
    var used = 0;
    final part = <Map<String, dynamic>>[];
    while (remaining.isNotEmpty && used < budget) {
      final next = remaining.first;
      final text = next['text'] as String;
      final runes = text.runes.toList();
      final take = budget - used;
      if (runes.length <= take) {
        part.add(remaining.removeAt(0));
        used += runes.length;
      } else {
        var cut = take;
        final minCut = (take * 0.6).floor();
        for (var j = take - 1; j >= minCut; j--) {
          if ('。！？.!?;；，, \n'.contains(String.fromCharCode(runes[j]))) {
            cut = j + 1;
            break;
          }
        }
        part.add(<String, dynamic>{
          'text': String.fromCharCodes(runes.take(cut)),
          'speaker': next['speaker'],
        });
        remaining[0] = <String, dynamic>{
          'text': String.fromCharCodes(runes.skip(cut)),
          'speaker': next['speaker'],
        };
        used += cut;
      }
    }
    if (part.isEmpty) {
      throw Exception('对话文本不足以拆分为完整分段，请补充台词后重试');
    }
    output.add(part);
    remainingChars -= used;
    remainingMinutes -= durations[partIndex];
  }
  return output;
}

/// 逐行累积标准 SSE event block，并在收到空行时立即解析一个事件。
/// 音频分片会在此处立刻解码并追加，文本流本身不会再整段 join 到内存。
class _PodcastSseParser {
  var sessionId = '';
  var audioUrl = '';
  var success = false;
  var error = '';
  var events = 0;
  var eventName = '';
  final dataLines = <String>[];
  final audioBytesBuilder = BytesBuilder(copy: false);
  final fallbackB64 = StringBuffer();
  final texts = <String>[];
  final eventTypes = <String>{};

  void addLine(String line) {
    if (line.isEmpty) {
      _finishEvent();
      return;
    }
    if (line.startsWith('event:')) {
      eventName = line.substring(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.add(line.substring(5).trim());
    } else if (line.startsWith(':')) {
      // SSE 注释行，忽略。
    }
  }

  void finish() {
    if (eventName.isNotEmpty || dataLines.isNotEmpty) {
      _finishEvent();
    }
  }

  void _finishEvent() {
    if (eventName.isEmpty && dataLines.isEmpty) return;
    events++;
    final evtName = eventName;
    if (evtName.isNotEmpty) eventTypes.add(evtName);

    final dataRaw = dataLines.join('\n');
    eventName = '';
    dataLines.clear();
    if (dataRaw.isEmpty) return;

    Map<String, dynamic> j = <String, dynamic>{};
    try {
      j = asMap(jsonDecode(dataRaw));
    } catch (_) {
      if (error.isEmpty) error = dataRaw;
      return;
    }

    final code = mStr(j, 'code');
    final ec = evtName.isNotEmpty ? evtName : code;
    final errorMap = asMap(j['error']);
    final message = trimOr(
      mStr(errorMap, 'message'),
      trimOr(
        mStr(j, 'message'),
        trimOr(mStr(j, 'msg'), mStr(j, 'error')),
      ),
    );
    if (!success && error.isEmpty && message.isNotEmpty) {
      error = '${code.isEmpty ? ec : code} $message'.trim();
    }

    if (sessionId.isEmpty) {
      final sid = mStr(j, 'session_id');
      if (sid.isNotEmpty) sessionId = sid;
    }
    final meta = asMap(j['meta_info']);
    final au = mStr(meta, 'audio_url');
    if (au.isNotEmpty) audioUrl = au;
    final au2 = mStr(j, 'audio_url');
    if (au2.isNotEmpty) audioUrl = au2;
    final aur = mStr(j, 'url');
    if (aur.isNotEmpty && aur.startsWith('http')) audioUrl = aur;

    for (final k in <String>[
      'data',
      'audio',
      'audio_base64',
      'base64',
      'audio_data',
      'data_audio',
      'audio_b64'
    ]) {
      final b64 = mStr(j, k);
      if (b64.isEmpty || b64.length <= 20) continue;
      try {
        audioBytesBuilder.add(base64.decode(b64));
      } catch (_) {
        fallbackB64.write(b64);
      }
    }

    for (final k in <String>[
      'text',
      'content',
      'script',
      'dialogue',
      'transcript',
      'narrator_text'
    ]) {
      final text = mStr(j, k);
      if (text.isNotEmpty) texts.add(text);
    }

    if (code == '20000000' || evtName == '20000000') {
      success = true;
    }
  }

  Map<String, dynamic> get result {
    List<int> audioBytes = audioBytesBuilder.toBytes();
    if (audioBytes.isEmpty) {
      final fallback = fallbackB64.toString().trim();
      if (fallback.isNotEmpty) {
        try {
          audioBytes = base64.decode(fallback);
        } catch (_) {
          audioBytes = <int>[];
        }
      }
    }
    return <String, dynamic>{
      'sessionId': sessionId,
      'success': success,
      'audioUrl': audioUrl,
      'audioBytes': audioBytes,
      'texts': texts,
      'error': error,
      'eventTypes': eventTypes.toList(),
      'events': events,
    };
  }
}

Future<Map<String, dynamic>> _dbGeneratePodcastNativePart(
    Map<String, dynamic> sourcePayload, String key) async {
  final payload = Map<String, dynamic>.from(sourcePayload);
  // ★ 原生无损 WAV：官方 SSE 接口 format 仅支持 mp3/ogg_opus/pcm/aac（无 wav），
  //   pcm 是模型的原生无损输出。这里强制请求 pcm，落盘时无损封装成 WAV 容器，
  //   不做任何有损转码，保证「原生豆包播客」的最佳听感。
  //   speaker_info 是顶层字段（官方文档），前端可能包在 audio_config 里，这里搬到顶层。
  if (!payload.containsKey('audio_config')) {
    payload['audio_config'] = <String, dynamic>{};
  }
  final ac = asMap(payload['audio_config']);
  final nestedSpeaker = asMap(ac['speaker_info']);
  if (nestedSpeaker.isNotEmpty && !payload.containsKey('speaker_info')) {
    payload['speaker_info'] = nestedSpeaker;
    ac.remove('speaker_info');
  }
  // 强制无损 PCM + 24kHz 原生采样率（原生 WAV，拒绝有损 mp3）
  ac['format'] = 'pcm';
  if (!ac.containsKey('sample_rate')) {
    ac['sample_rate'] = 24000;
  }
  payload['audio_config'] = ac;

  final client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 30)
    ..idleTimeout = const Duration(minutes: 8);
  try {
    final r = await client.postUrl(Uri.parse(dbPodcastSseUrl));
    r.headers.set('Content-Type', 'application/json');
    r.headers.set('Accept', 'text/event-stream');
    r.headers.set('X-Api-Key', key);
    r.headers.set('X-Api-Resource-Id', dbPodcastResourceId);
    r.add(utf8.encode(jsonEncode(payload)));
    final resp = await r.close().timeout(const Duration(seconds: 30));
    if (resp.statusCode != 200) {
      final errBytes = await resp.fold<List<int>>([], (a, b) => a..addAll(b));
      throw Exception('HTTP ${resp.statusCode}: ${_errFromBytes(errBytes)}');
    }
    // 标准 SSE 是按事件到达边界逐块处理：使用 LineSplitter 逐行读取，
    // 避免把长播客的完整响应文本和所有分片一次性 join 到内存中。
    final parsedSse = _PodcastSseParser();
    await for (final line
        in resp.transform(utf8.decoder).transform(const LineSplitter())) {
      parsedSse.addLine(line);
    }
    parsedSse.finish();
    final parsed = parsedSse.result;
    if (parsed['success'] != true) {
      final detail = mStr(parsed, 'error');
      final events = parsed['eventTypes'] is List
          ? (parsed['eventTypes'] as List).join(',')
          : '';
      throw Exception(
          '播客上游未返回生成完成标记（session_id=${mStr(parsed, 'sessionId')}，'
          'SSE 事件数=${parsed['events']}'
          '${events.isEmpty ? '' : '，事件类型=$events'}'
          '${detail.isEmpty ? '' : '，上游信息=$detail'}）');
    }

    final rawAudio = parsed['audioBytes'];
    var audioBytes = rawAudio is List ? rawAudio.cast<int>() : <int>[];
    final audioUrl = mStr(parsed, 'audioUrl');
    final sessionId = mStr(parsed, 'sessionId');
    final texts = parsed['texts'] is List ? (parsed['texts'] as List).cast<String>() : <String>[];
    final events = parsed['events'] ?? 0;

    // 音频分片没拼出来，但有下载链接 → 下载
    if (audioBytes.isEmpty && audioUrl.isNotEmpty) {
      final dl = await _httpRaw('GET', audioUrl,
          timeout: const Duration(minutes: 5));
      if (dl.code == 200 && dl.bytes.isNotEmpty) {
        audioBytes = dl.bytes;
      }
    }
    if (audioBytes.isEmpty || audioBytes.length.isOdd) {
      throw Exception('播客未返回音频（session_id=$sessionId，SSE 事件数=$events）');
    }
    return <String, dynamic>{
      'audioBytes': audioBytes,
      'sessionId': sessionId,
      'audioUrl': audioUrl,
      'texts': texts,
    };
  } finally {
    client.close();
  }
}

/// 解析火山播客 SSE 文本流，提取 session_id / 音频分片 / 文本 / 成功标记 / 下载链接
Map<String, dynamic> _parsePodcastSse(String text) {
  var sessionId = '';
  var audioUrl = '';
  var success = false;
  final audioB64 = StringBuffer();
  final audioParts = <List<int>>[];
  final texts = <String>[];
  final eventTypes = <String>{};
  var error = '';
  var events = 0;

  final blocks = text.split(RegExp(r'(?:\r\n|\r|\n){2}'));
  for (final block in blocks) {
    var evt = '';
    final dataLines = <String>[];
    for (final line in block.split(RegExp(r'\r\n|\r|\n'))) {
      final t = line.trim();
      if (t.startsWith('event:')) {
        evt = t.substring(6).trim();
      } else if (t.startsWith('data:')) {
        dataLines.add(t.substring(5).trim());
      }
    }
    final dataRaw = dataLines.join('\n');
    if (evt.isEmpty && dataRaw.isEmpty) continue;
    events++;
    if (evt.isNotEmpty) eventTypes.add(evt);
    Map<String, dynamic> j = <String, dynamic>{};
    if (dataRaw.isNotEmpty) {
      try {
        j = asMap(jsonDecode(dataRaw));
      } catch (_) {
        j = <String, dynamic>{};
      }
    }
    final code = mStr(j, 'code');
    final ec = evt.isNotEmpty ? evt : code;
    final errorMap = asMap(j['error']);
    final message = trimOr(
      mStr(errorMap, 'message'),
      trimOr(
        mStr(j, 'message'),
        trimOr(mStr(j, 'msg'), mStr(j, 'error')),
      ),
    );
    if (!success && error.isEmpty && message.isNotEmpty) {
      error = '${code.isEmpty ? ec : code} $message'.trim();
    }

    if (sessionId.isEmpty) {
      final sid = mStr(j, 'session_id');
      if (sid.isNotEmpty) sessionId = sid;
    }
    final meta = asMap(j['meta_info']);
    final au = mStr(meta, 'audio_url');
    if (au.isNotEmpty) audioUrl = au;
    final au2 = mStr(j, 'audio_url');
    if (au2.isNotEmpty) audioUrl = au2;
    final aur = mStr(j, 'url');
    if (aur.isNotEmpty && aur.startsWith('http')) audioUrl = aur;

    // 音频 base64 分片（官方字段：顶层 data；兼容其他字段名）
    // 每个分片独立 base64 编码，逐片解码后按顺序拼接，
    // 避免多分片直接拼字符串导致整体 decode 失败（填充符出现在中间）。
    for (final k in <String>[
      'data', 'audio', 'audio_base64', 'base64', 'audio_data', 'data_audio', 'audio_b64'
    ]) {
      final b = mStr(j, k);
      if (b.isNotEmpty && b.length > 20) {
        try {
          audioParts.add(base64.decode(b));
        } catch (_) {
          audioB64.write(b);
        }
      }
    }

    // 文本
    for (final k in <String>[
      'text', 'content', 'script', 'dialogue', 'transcript', 'narrator_text'
    ]) {
      final tx = mStr(j, k);
      if (tx.isNotEmpty) texts.add(tx);
    }

    if (code == '20000000' || ec == '20000000') {
      success = true;
    }
  }

  if (events == 0 && text.trim().isNotEmpty) {
    error = _errFromBytes(utf8.encode(text));
  }

  var audioBytes = <int>[];
  // 优先使用逐片解码的结果
  for (final p in audioParts) {
    audioBytes.addAll(p);
  }
  // 兜底：整体解码拼接后的 base64 字符串
  if (audioBytes.isEmpty) {
    final b64str = audioB64.toString().trim();
    if (b64str.isNotEmpty) {
      try {
        audioBytes = base64.decode(b64str);
      } catch (_) {
        audioBytes = <int>[];
      }
    }
  }

  return <String, dynamic>{
    'sessionId': sessionId,
    'success': success,
    'audioUrl': audioUrl,
    'audioBytes': audioBytes,
    'texts': texts,
    'error': error,
    'eventTypes': eventTypes.toList(),
    'events': events,
  };
}
