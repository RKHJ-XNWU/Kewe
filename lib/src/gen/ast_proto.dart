// GENERATED FILE — DO NOT EDIT BY HAND.
//
// 由 `dart tool/gen_ast_proto.dart` 从官方 .proto 自动生成：
//   third_party/volc_ast/protos/common/events.proto
//   third_party/volc_ast/protos/common/rpcmeta.proto
//   third_party/volc_ast/protos/products/understanding/ast/ast_service.proto
//   third_party/volc_ast/protos/products/understanding/base/au_base.proto
//
// proto 内容指纹（sha256）：3410fe3c3c74abfb
// 若 proto 变更而本文件未重新生成，`dart tool/gen_ast_proto.dart --check` 会失败。
// ignore_for_file: constant_identifier_names

/// Protobuf wire type。
class AstW {
  static const int varint = 0;
  static const int fixed64 = 1;
  static const int lengthDelimited = 2;
  static const int fixed32 = 5;
}

/// `data.speech.event.Type` —— 上行/下行事件码。
class AstEvent {
  static const int None = 0;
  static const int StartConnection = 1;
  static const int StartTask = 1;
  static const int FinishConnection = 2;
  static const int FinishTask = 2;
  static const int ConnectionStarted = 50;
  static const int TaskStarted = 50;
  static const int ConnectionFailed = 51;
  static const int TaskFailed = 51;
  static const int ConnectionFinished = 52;
  static const int TaskFinished = 52;
  static const int StartSession = 100;
  static const int CancelSession = 101;
  static const int FinishSession = 102;
  static const int SessionStarted = 150;
  static const int SessionCanceled = 151;
  static const int SessionFinished = 152;
  static const int SessionFailed = 153;
  static const int UsageResponse = 154;
  static const int ChargeData = 154;
  static const int TaskRequest = 200;
  static const int UpdateConfig = 201;
  static const int ImageRequest = 202;
  static const int AudioMuted = 250;
  static const int SayHello = 300;
  static const int TTSSentenceStart = 350;
  static const int TTSSentenceEnd = 351;
  static const int TTSResponse = 352;
  static const int TTSEnded = 359;
  static const int PodcastRoundStart = 360;
  static const int PodcastRoundResponse = 361;
  static const int PodcastRoundEnd = 362;
  static const int ASRInfo = 450;
  static const int ASRResponse = 451;
  static const int ASREnded = 459;
  static const int ChatTTSText = 500;
  static const int ChatTextQuery = 501;
  static const int ChatResponse = 550;
  static const int ChimeInStart = 551;
  static const int ChimeInEnd = 552;
  static const int ChatEnded = 559;
  static const int ThinkStart = 560;
  static const int ThinkResponse = 561;
  static const int ThinkEnd = 562;
  static const int ToolOutput = 563;
  static const int FCResponseStart = 564;
  static const int FCResponse = 565;
  static const int FCResponseEnd = 566;
  static const int SourceSubtitleStart = 650;
  static const int SourceSubtitleResponse = 651;
  static const int SourceSubtitleEnd = 652;
  static const int TranslationSubtitleStart = 653;
  static const int TranslationSubtitleResponse = 654;
  static const int TranslationSubtitleEnd = 655;
}

/// `data.speech.understanding.Code`
class understanding_Code {
  static const int ERROR_UNSPECIFIED = 0;
  static const int SUCCESS = 21000;
  static const int INVALID_REQUEST = 11100;
  static const int PERMISSION_DENIED = 11200;
  static const int LIMIT_QPS = 11301;
  static const int LIMIT_COUNT = 11302;
  static const int SERVER_BUSY = 11303;
  static const int INTERRUPTED = 21300;
  static const int ERROR_PARAMS = 11500;
  static const int LONG_AUDIO = 11101;
  static const int LARGE_PACKET = 11102;
  static const int INVALID_FORMAT = 11103;
  static const int SILENT_AUDIO = 11104;
  static const int EMPTY_AUDIO = 11105;
  static const int AUDIO_DOWNLOAD_FAIL = 21701;
  static const int TIMEOUT_WAITING = 21200;
  static const int TIMEOUT_PROCESSING = 21201;
  static const int ERROR_PROCESSING = 21100;
  static const int ERROR_UNKNOWN = 29900;
}

/// `data.speech.understanding.AsrNotificationCode`
class understanding_AsrNotificationCode {
  static const int NOTIFICATION_UNSPECIFIED = 0;
  static const int DISCONNECT = 1000;
}

/// 官方 proto 里的全部字段号，按 `<pkg>_<Message>_<field>` 命名。
/// 编解码只允许引用这里的常量，禁止再写裸数字。
class AstF {
  // data.speech.common.RequestMeta
  static const int common_RequestMeta_Endpoint = 1;
  static const int common_RequestMeta_AppKey = 2;
  static const int common_RequestMeta_AppID = 3;
  static const int common_RequestMeta_ResourceID = 4;
  static const int common_RequestMeta_ConnectionID = 5;
  static const int common_RequestMeta_SessionID = 6;
  static const int common_RequestMeta_Sequence = 7;

  // data.speech.common.BillingItem
  static const int common_BillingItem_Unit = 1;
  static const int common_BillingItem_Quantity = 2;

  // data.speech.common.Billing
  static const int common_Billing_Items = 1;
  static const int common_Billing_DurationMsec = 2;
  static const int common_Billing_WordCount = 3;

  // data.speech.common.ResponseMeta
  static const int common_ResponseMeta_SessionID = 1;
  static const int common_ResponseMeta_Sequence = 2;
  static const int common_ResponseMeta_StatusCode = 3;
  static const int common_ResponseMeta_Message = 4;
  static const int common_ResponseMeta_Billing = 5;

  // data.speech.ast.ReqParams
  static const int ast_ReqParams_mode = 1;
  static const int ast_ReqParams_source_language = 2;
  static const int ast_ReqParams_target_language = 3;
  static const int ast_ReqParams_speaker_id = 4;
  static const int ast_ReqParams_speech_rate = 5;
  static const int ast_ReqParams_enable_source_language_detect = 6;
  static const int ast_ReqParams_is_custom_speaker = 7;
  static const int ast_ReqParams_tts_resource_id = 8;
  static const int ast_ReqParams_extra = 80;
  static const int ast_ReqParams_corpus = 100;

  // data.speech.ast.TranslateRequest
  static const int ast_TranslateRequest_request_meta = 1;
  static const int ast_TranslateRequest_event = 2;
  static const int ast_TranslateRequest_user = 3;
  static const int ast_TranslateRequest_source_audio = 4;
  static const int ast_TranslateRequest_target_audio = 5;
  static const int ast_TranslateRequest_request = 6;
  static const int ast_TranslateRequest_denoise = 7;

  // data.speech.ast.TranslateResponse
  static const int ast_TranslateResponse_response_meta = 1;
  static const int ast_TranslateResponse_event = 2;
  static const int ast_TranslateResponse_data = 3;
  static const int ast_TranslateResponse_text = 4;
  static const int ast_TranslateResponse_start_time = 5;
  static const int ast_TranslateResponse_end_time = 6;
  static const int ast_TranslateResponse_spk_chg = 7;
  static const int ast_TranslateResponse_muted_duration_ms = 8;
  static const int ast_TranslateResponse_speaker_id = 9;
  static const int ast_TranslateResponse_detected_language = 10;
  static const int ast_TranslateResponse_language_confidence = 11;

  // data.speech.understanding.Word
  static const int understanding_Word_text = 1;
  static const int understanding_Word_start_time = 2;
  static const int understanding_Word_end_time = 3;
  static const int understanding_Word_blank_duration = 4;
  static const int understanding_Word_pronounce = 5;
  static const int understanding_Word_confidence = 6;

  // data.speech.understanding.Utterance
  static const int understanding_Utterance_text = 1;
  static const int understanding_Utterance_start_time = 2;
  static const int understanding_Utterance_end_time = 3;
  static const int understanding_Utterance_definite = 4;
  static const int understanding_Utterance_words = 5;
  static const int understanding_Utterance_language = 6;
  static const int understanding_Utterance_confidence = 7;
  static const int understanding_Utterance_speaker = 8;
  static const int understanding_Utterance_channel_id = 9;

  // data.speech.understanding.LanguageDetail
  static const int understanding_LanguageDetail_prob = 1;

  // data.speech.understanding.Result
  static const int understanding_Result_text = 1;
  static const int understanding_Result_utterances = 2;
  static const int understanding_Result_confidence = 3;
  static const int understanding_Result_global_confidence = 4;
  static const int understanding_Result_language = 5;
  static const int understanding_Result_termination = 7;
  static const int understanding_Result_volume = 8;
  static const int understanding_Result_speech_rate = 9;
  static const int understanding_Result_result_type = 10;
  static const int understanding_Result_ori_text = 11;
  static const int understanding_Result_prefetch = 12;

  // data.speech.understanding.AudioInfo
  static const int understanding_AudioInfo_duration = 1;
  static const int understanding_AudioInfo_speech_rate = 2;

  // data.speech.understanding.App
  static const int understanding_App_work_flow_name = 1;

  // data.speech.understanding.User
  static const int understanding_User_uid = 1;
  static const int understanding_User_did = 2;
  static const int understanding_User_platform = 3;
  static const int understanding_User_sdk_version = 4;
  static const int understanding_User_app_version = 5;

  // data.speech.understanding.Audio
  static const int understanding_Audio_data = 1;
  static const int understanding_Audio_url = 2;
  static const int understanding_Audio_url_type = 3;
  static const int understanding_Audio_format = 4;
  static const int understanding_Audio_codec = 5;
  static const int understanding_Audio_language = 6;
  static const int understanding_Audio_rate = 7;
  static const int understanding_Audio_bits = 8;
  static const int understanding_Audio_channel = 9;
  static const int understanding_Audio_tos_bucket = 10;
  static const int understanding_Audio_tos_access_key = 11;
  static const int understanding_Audio_audio_tos_object = 12;
  static const int understanding_Audio_role_trn = 13;
  static const int understanding_Audio_binary_data = 14;

  // data.speech.understanding.AsrNotification
  static const int understanding_AsrNotification_code = 1;
  static const int understanding_AsrNotification_message = 2;

  // data.speech.understanding.ReqParams
  static const int understanding_ReqParams_model_name = 1;
  static const int understanding_ReqParams_config_name = 2;
  static const int understanding_ReqParams_enable_vad = 3;
  static const int understanding_ReqParams_enable_punc = 4;
  static const int understanding_ReqParams_enable_itn = 5;
  static const int understanding_ReqParams_enable_ddc = 6;
  static const int understanding_ReqParams_enable_resample = 7;
  static const int understanding_ReqParams_vad_signal = 8;
  static const int understanding_ReqParams_enable_translate = 9;
  static const int understanding_ReqParams_disable_end_punc = 10;
  static const int understanding_ReqParams_enable_speaker_info = 11;
  static const int understanding_ReqParams_enable_channel_split = 12;
  static const int understanding_ReqParams_app_lang = 13;
  static const int understanding_ReqParams_country = 14;
  static const int understanding_ReqParams_audio_type = 15;
  static const int understanding_ReqParams_enable_lid = 16;
  static const int understanding_ReqParams_reco2act_num_spk = 17;
  static const int understanding_ReqParams_reco2max_num_spk = 18;
  static const int understanding_ReqParams_enable_interrupt = 19;
  static const int understanding_ReqParams_vad_segment = 20;
  static const int understanding_ReqParams_enable_ori_text = 21;
  static const int understanding_ReqParams_enable_nonstream = 22;
  static const int understanding_ReqParams_show_utterances = 31;
  static const int understanding_ReqParams_show_words = 32;
  static const int understanding_ReqParams_show_duration = 33;
  static const int understanding_ReqParams_show_language = 34;
  static const int understanding_ReqParams_show_volume = 35;
  static const int understanding_ReqParams_show_volume_v = 362;
  static const int understanding_ReqParams_show_speech_rate = 37;
  static const int understanding_ReqParams_show_prefetch = 38;
  static const int understanding_ReqParams_result_type = 39;
  static const int understanding_ReqParams_start_silence_time = 61;
  static const int understanding_ReqParams_end_silence_time = 62;
  static const int understanding_ReqParams_vad_silence_time = 63;
  static const int understanding_ReqParams_min_silence_time = 64;
  static const int understanding_ReqParams_vad_mode = 65;
  static const int understanding_ReqParams_vad_segment_duration = 66;
  static const int understanding_ReqParams_end_window_size = 67;
  static const int understanding_ReqParams_force_to_speech_time = 68;
  static const int understanding_ReqParams_corpus = 100;
  static const int understanding_ReqParams_notification = 101;
  static const int understanding_ReqParams_sensitive_words_filter = 102;

  // data.speech.understanding.Corpus
  static const int understanding_Corpus_context = 1;
  static const int understanding_Corpus_boosting_table_id = 2;
  static const int understanding_Corpus_boosting_table_name = 3;
  static const int understanding_Corpus_boosting_id = 4;
  static const int understanding_Corpus_nnlm_id = 5;
  static const int understanding_Corpus_correct_table_id = 6;
  static const int understanding_Corpus_correct_table_name = 7;
  static const int understanding_Corpus_punc_hot_words = 8;
  static const int understanding_Corpus_hot_words_list = 9;
  static const int understanding_Corpus_correct_words = 11;
  static const int understanding_Corpus_regex_correct_table_id = 12;
  static const int understanding_Corpus_regex_correct_table_name = 13;
  static const int understanding_Corpus_glossary_table_id = 14;
  static const int understanding_Corpus_glossary_table_name = 15;
  static const int understanding_Corpus_show_match_hot_words = 61;
  static const int understanding_Corpus_show_all_match_hot_words = 62;
  static const int understanding_Corpus_show_effective_hot_words = 63;

}
