// ============================================================
// Kewe i18n — 豆包（Doubao）前端补充词条
//   视频通话入口、TTS 合成与播放错误提示
// ============================================================
I18N.add('ja', `
    展开字幕|字幕を展開
    收起字幕|字幕を閉じる
    豆包リアルタイムビデオ通話|豆包リアルタイムビデオ通話
    ビデオ通話モジュールが未読み込みです|ビデオ通話モジュールが未読み込みです
    合成に失敗：バックエンドから音声 URL が返されませんでした|合成に失敗：バックエンドから音声 URL が返されませんでした
    音声の読み込みに失敗しました。しばらくしてから再試行してください|音声の読み込みに失敗しました。しばらくしてから再試行してください
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください
`);

I18N.add('zh', `
    展开字幕|展开字幕
    收起字幕|收起字幕
    豆包リアルタイムビデオ通話|豆包实时视频通话
    ビデオ通話モジュールが未読み込みです|实时视频通话模块未加载
    合成に失敗：バックエンドから音声 URL が返されませんでした|合成失败：后端未返回音频 URL
    音声の読み込みに失敗しました。しばらくしてから再試行してください|音频加载失败，请稍后重试
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|浏览器阻止了播放，请先点一下页面再重试
`);

I18N.add('en', `
    展开字幕|Expand subtitles
    收起字幕|Collapse subtitles
    豆包リアルタイムビデオ通話|Doubao realtime video call
    ビデオ通話モジュールが未読み込みです|The realtime video call module is not loaded
    合成に失敗：バックエンドから音声 URL が返されませんでした|Synthesis failed: the backend returned no audio URL
    音声の読み込みに失敗しました。しばらくしてから再試行してください|Failed to load audio. Please try again later
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|The browser blocked playback. Tap the page once and try again
`);

I18N.add('ko', `
    展开字幕|자막 펼치기
    收起字幕|자막 접기
    豆包リアルタイムビデオ通話|두바오 실시간 영상 통화
    ビデオ通話モジュールが未読み込みです|실시간 영상 통화 모듈이 로드되지 않았습니다
    合成に失敗：バックエンドから音声 URL が返されませんでした|합성 실패: 백엔드가 오디오 URL을 반환하지 않았습니다
    音声の読み込みに失敗しました。しばらくしてから再試行してください|오디오를 불러오지 못했습니다. 잠시 후 다시 시도하세요
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|브라우저가 재생을 차단했습니다. 페이지를 한 번 탭한 후 다시 시도하세요
`);

I18N.add('ru', `
    展开字幕|Развернуть субтитры
    收起字幕|Свернуть субтитры
    豆包リアルタイムビデオ通話|Видеозвонок Doubao в реальном времени
    ビデオ通話モジュールが未読み込みです|Модуль видеозвонков не загружен
    合成に失敗：バックエンドから音声 URL が返されませんでした|Ошибка синтеза: сервер не вернул URL аудио
    音声の読み込みに失敗しました。しばらくしてから再試行してください|Не удалось загрузить аудио. Повторите попытку позже
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|Браузер заблокировал воспроизведение. Коснитесь страницы и повторите попытку
`);

I18N.add('fr', `
    展开字幕|Développer les sous-titres
    收起字幕|Réduire les sous-titres
    豆包リアルタイムビデオ通話|Appel vidéo Doubao en temps réel
    ビデオ通話モジュールが未読み込みです|Le module d'appel vidéo n'est pas chargé
    合成に失敗：バックエンドから音声 URL が返されませんでした|Échec de la synthèse : le serveur n'a renvoyé aucune URL audio
    音声の読み込みに失敗しました。しばらくしてから再試行してください|Échec du chargement audio. Réessayez plus tard
    ブラウザが再生をブロックしました。ページを一度タップしてから再試行してください|Le navigateur a bloqué la lecture. Touchez la page puis réessayez
`);

// ---- Seedance 2.6 视频生成（所有操作文案六语同步） ----
I18N.add('ja', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。
    生成方法|生成方法
    テキストから生成|テキストから生成
    参考画像から生成|参考画像から生成
    参考音声から生成|参考音声から生成
    参考動画から生成|参考動画から生成
    参考ファイル（25MB以下）|参考ファイル（25MB以下）
    または HTTPS 公開 URL|または HTTPS 公開 URL
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ 参考ファイルは25MB以下にしてください
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 選択したファイル形式が生成方法と一致しません
    ❌ 参考ファイルを読み込めません：{0}|❌ 参考ファイルを読み込めません：{0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください
    参考ファイルを読み込めません|参考ファイルを読み込めません
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6（多模态動画生成）
`);
I18N.add('zh', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 可根据文本、参考图片、参考音频或参考视频生成；通常需数十秒至数分钟，生成文件保存在 ds_files/blob。
    生成方法|生成方式
    テキストから生成|文本生成
    参考画像から生成|参考图片生成
    参考音声から生成|参考音频生成
    参考動画から生成|参考视频生成
    参考ファイル（25MB以下）|参考文件（不超过 25MB）
    または HTTPS 公開 URL|或 HTTPS 公开链接
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ 参考文件不能超过 25MB
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 所选文件类型与生成方式不匹配
    ❌ 参考ファイルを読み込めません：{0}|❌ 无法读取参考文件：{0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 请选择参考文件或输入 HTTPS 公开链接
    参考ファイルを読み込めません|无法读取参考文件
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6（多模态视频生成）
`);
I18N.add('en', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 can generate videos from text, a reference image, audio, or video. Generation may take seconds to minutes; outputs are saved in ds_files/blob.
    生成方法|Generation mode
    テキストから生成|Text to video
    参考画像から生成|Reference image to video
    参考音声から生成|Reference audio to video
    参考動画から生成|Reference video to video
    参考ファイル（25MB以下）|Reference file (up to 25 MB)
    または HTTPS 公開 URL|Or public HTTPS URL
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ Reference files must be 25 MB or smaller
    ❌ 選択したファイル形式が生成方法と一致しません|❌ The selected file type does not match the generation mode
    ❌ 参考ファイルを読み込めません：{0}|❌ Could not read reference file: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Select a reference file or enter a public HTTPS URL
    参考ファイルを読み込めません|Could not read the reference file
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (multimodal video generation)
`);
I18N.add('ko', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6은 텍스트, 참조 이미지, 오디오 또는 동영상으로 동영상을 생성합니다. 수십 초에서 몇 분이 걸릴 수 있으며 결과는 ds_files/blob에 저장됩니다.
    生成方法|생성 방식
    テキストから生成|텍스트로 생성
    参考画像から生成|참조 이미지로 생성
    参考音声から生成|참조 오디오로 생성
    参考動画から生成|참조 동영상으로 생성
    参考ファイル（25MB以下）|참조 파일(25MB 이하)
    または HTTPS 公開 URL|또는 공개 HTTPS URL
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ 참조 파일은 25MB 이하여야 합니다
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 선택한 파일 형식이 생성 방식과 일치하지 않습니다
    ❌ 参考ファイルを読み込めません：{0}|❌ 참조 파일을 읽을 수 없습니다: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 참조 파일을 선택하거나 공개 HTTPS URL을 입력하세요
    参考ファイルを読み込めません|참조 파일을 읽을 수 없습니다
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6(멀티모달 동영상 생성)
`);
I18N.add('ru', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 создает видео по тексту, эталонному изображению, аудио или видео. Генерация может занять от секунд до нескольких минут; результаты сохраняются в ds_files/blob.
    生成方法|Режим генерации
    テキストから生成|Текст в видео
    参考画像から生成|Эталонное изображение в видео
    参考音声から生成|Эталонное аудио в видео
    参考動画から生成|Эталонное видео в видео
    参考ファイル（25MB以下）|Эталонный файл (до 25 МБ)
    または HTTPS 公開 URL|Или общедоступный HTTPS URL
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ Размер эталонного файла не должен превышать 25 МБ
    ❌ 選択したファイル形式が生成方法と一致しません|❌ Тип выбранного файла не соответствует режиму генерации
    ❌ 参考ファイルを読み込めません：{0}|❌ Не удалось прочитать эталонный файл: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Выберите эталонный файл или укажите общедоступный HTTPS URL
    参考ファイルを読み込めません|Не удалось прочитать эталонный файл
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (мультимодальная генерация видео)
`);
I18N.add('fr', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 génère des vidéos à partir d’un texte, d’une image, d’un audio ou d’une vidéo de référence. La génération prend de quelques secondes à quelques minutes ; les fichiers sont enregistrés dans ds_files/blob.
    生成方法|Mode de génération
    テキストから生成|Texte vers vidéo
    参考画像から生成|Image de référence vers vidéo
    参考音声から生成|Audio de référence vers vidéo
    参考動画から生成|Vidéo de référence vers vidéo
    参考ファイル（25MB以下）|Fichier de référence (25 Mo max.)
    または HTTPS 公開 URL|Ou URL HTTPS publique
    ⚠️ 参考ファイルは25MB以下にしてください|⚠️ Le fichier de référence doit faire 25 Mo maximum
    ❌ 選択したファイル形式が生成方法と一致しません|❌ Le type du fichier sélectionné ne correspond pas au mode de génération
    ❌ 参考ファイルを読み込めません：{0}|❌ Impossible de lire le fichier de référence : {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Sélectionnez un fichier de référence ou saisissez une URL HTTPS publique
    参考ファイルを読み込めません|Impossible de lire le fichier de référence
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (génération vidéo multimodale)
`);

I18N.add('ja', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。
    参考素材（複数選択可）|参考素材（複数選択可）
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ ローカル参考ファイルの合計は28MB以下にしてください。大きな素材はHTTPS URLを使用してください
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ ローカル参考ファイルは1件25MB以下です。大きな素材はHTTPS URLを使用してください
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ 画像・音声・MP4/MOV動画のみ対応しています
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ URLは image:、video:、audio: のいずれかを付けて1行ずつ入力してください
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 参考素材には有効な公開HTTPS URLを指定してください
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0の音声参考には、少なくとも1つの画像または動画が必要です
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 選択モデルの生成時間上限は{0}秒です
    添加参考素材|参考素材を追加
    清空|すべて削除
    已选 {0} 个文件 · {1} / 28 MB|{0} 件選択中 · {1} / 28 MB
    尚未选择参考素材|参考素材はまだ選択されていません
    图片|画像
    音频|音声
    视频|動画
    不支持的格式|未対応の形式
    文件过大（单个上限 25 MB）|ファイルサイズ超過（1件25 MBまで）
    移除|削除
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|クリックして追加するか、ここにファイルをドラッグしてください。複数回に分けて追加でき、個別に削除できます。
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|画像・音声・MP4/MOVに対応。1件25MB以下、合計28MB以下です。
`);
I18N.add('zh', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 支持文本与多张参考图片、音频和视频组合输入；生成通常需数十秒至数分钟，文件保存在 ds_files/blob。
    参考素材（複数選択可）|参考素材（可多选）
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|公开 HTTPS URL（每行一个，请添加 image: / video: / audio: 类型前缀）
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ 仅支持图片、音频及 MP4/MOV 视频参考素材
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ 每行 URL 都需要以 image:、video: 或 audio: 开头
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 参考素材 URL 必须是有效的公开 HTTPS 地址
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 参考素材数量超出所选模型上限（图片 {0}、视频 {1}、音频 {2}）
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 的音频参考不能单独使用，至少还需要一张图片或一个视频
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 所选模型的生成时长上限为 {0} 秒
    添加参考素材|添加参考素材
    清空|清空
    已选 {0} 个文件 · {1} / 28 MB|已选 {0} 个文件 · {1} / 28 MB
    尚未选择参考素材|尚未选择参考素材
    图片|图片
    音频|音频
    视频|视频
    不支持的格式|不支持的格式
    文件过大（单个上限 25 MB）|文件过大（单个上限 25 MB）
    移除|移除
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。
`);
I18N.add('en', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 supports text combined with multiple reference images, audio clips, and videos. Generation may take seconds to minutes; outputs are saved in ds_files/blob.
    参考素材（複数選択可）|Reference media (select multiple)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|Public HTTPS URLs (one per line, prefixed with image:, video:, or audio:)
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ Local reference files must total no more than 28 MB; use HTTPS URLs for larger media
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ Each local reference file must be 25 MB or smaller; use HTTPS URLs for larger media
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ Only image, audio, and MP4/MOV video references are supported
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Enter one URL per line, prefixed with image:, video:, or audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Reference URLs must be valid public HTTPS URLs
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Reference limits for this model exceeded (images {0}, videos {1}, audio clips {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 requires at least one reference image or video when using audio references
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ The selected model's maximum generation duration is {0} seconds
    添加参考素材|Add reference media
    清空|Clear all
    已选 {0} 个文件 · {1} / 28 MB|{0} files selected · {1} / 28 MB
    尚未选择参考素材|No reference media selected
    图片|Image
    音频|Audio
    视频|Video
    不支持的格式|Unsupported format
    文件过大（单个上限 25 MB）|File too large (25 MB max per file)
    移除|Remove
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Click to add or drop files here. Add in batches and remove files individually.
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|Images, audio, and MP4/MOV supported; max 25 MB each and 28 MB total.
`);
I18N.add('ko', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6은 텍스트와 여러 참조 이미지, 오디오, 동영상을 함께 사용할 수 있습니다. 생성에는 수초에서 수분이 걸릴 수 있으며 결과는 ds_files/blob에 저장됩니다.
    参考素材（複数選択可）|참조 미디어(여러 개 선택 가능)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|공개 HTTPS URL(한 줄에 하나씩, image:/video:/audio: 접두사 지정)
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ 로컬 참조 파일은 총 28MB 이하여야 합니다. 큰 파일은 HTTPS URL을 사용하세요
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ 로컬 참조 파일 하나는 25MB 이하여야 합니다. 큰 파일은 HTTPS URL을 사용하세요
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ 이미지, 오디오, MP4/MOV 동영상 참조만 지원됩니다
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ URL을 한 줄에 하나씩 입력하고 image:, video:, audio: 중 하나를 접두사로 지정하세요
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 참조 URL은 유효한 공개 HTTPS URL이어야 합니다
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 선택한 모델의 참조 미디어 한도를 초과했습니다(이미지 {0}, 동영상 {1}, 오디오 {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0에서 오디오 참조를 사용하려면 이미지 또는 동영상 참조가 하나 이상 필요합니다
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 선택한 모델의 최대 생성 시간은 {0}초입니다
    添加参考素材|참조 미디어 추가
    清空|모두 지우기
    已选 {0} 个文件 · {1} / 28 MB|파일 {0}개 선택 · {1} / 28MB
    尚未选择参考素材|선택한 참조 미디어 없음
    图片|이미지
    音频|오디오
    视频|동영상
    不支持的格式|지원되지 않는 형식
    文件过大（单个上限 25 MB）|파일이 너무 큼(파일당 최대 25MB)
    移除|제거
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|클릭하거나 파일을 이곳에 끌어오세요. 여러 번 추가하고 파일별로 제거할 수 있습니다.
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|이미지, 오디오, MP4/MOV 지원; 파일당 25MB, 총 28MB 이하
`);
I18N.add('ru', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 поддерживает текст и несколько эталонных изображений, аудиозаписей и видео. Генерация занимает от секунд до нескольких минут; файлы сохраняются в ds_files/blob.
    参考素材（複数選択可）|Эталонные материалы (можно выбрать несколько)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|Общедоступные HTTPS URL (по одному в строке с префиксом image:, video: или audio:)
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ Общий размер локальных файлов не должен превышать 28 МБ; для больших файлов используйте HTTPS URL
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ Размер одного локального файла не должен превышать 25 МБ; для больших файлов используйте HTTPS URL
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ Поддерживаются только изображения, аудио и видео MP4/MOV
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Указывайте по одному URL в строке с префиксом image:, video: или audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Укажите действительный общедоступный HTTPS URL
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Превышены лимиты эталонных материалов модели (изображения {0}, видео {1}, аудио {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Для аудио в Seedance 2.0 требуется хотя бы одно эталонное изображение или видео
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ Максимальная длительность генерации модели — {0} с
    添加参考素材|Добавить материалы
    清空|Очистить
    已选 {0} 个文件 · {1} / 28 MB|Выбрано файлов: {0} · {1} / 28 МБ
    尚未选择参考素材|Материалы не выбраны
    图片|Изображение
    音频|Аудио
    视频|Видео
    不支持的格式|Неподдерживаемый формат
    文件过大（单个上限 25 MB）|Файл слишком большой (не более 25 МБ)
    移除|Удалить
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Нажмите или перетащите файлы сюда. Их можно добавлять партиями и удалять по одному.
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|Поддерживаются изображения, аудио и MP4/MOV; до 25 МБ на файл и 28 МБ всего.
`);
I18N.add('fr', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 permet de combiner du texte avec plusieurs images, fichiers audio et vidéos de référence. La génération prend quelques secondes à quelques minutes ; les fichiers sont enregistrés dans ds_files/blob.
    参考素材（複数選択可）|Médias de référence (sélection multiple)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|URL HTTPS publiques (une par ligne, préfixée par image:, video: ou audio:)
    ⚠️ 本地参考文件合计不能超过 28MB；较大的素材请使用 HTTPS URL|⚠️ Les fichiers locaux ne doivent pas dépasser 28 Mo au total ; utilisez des URL HTTPS pour les fichiers plus volumineux
    ⚠️ 单个本地参考文件不能超过 25MB；较大的素材请使用 HTTPS URL|⚠️ Chaque fichier local doit faire 25 Mo maximum ; utilisez des URL HTTPS pour les fichiers plus volumineux
    ❌ 仅支持图片、音频以及 MP4/MOV 视频参考素材|❌ Seuls les images, fichiers audio et vidéos MP4/MOV sont pris en charge
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Saisissez une URL par ligne, précédée de image:, video: ou audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Les URL de référence doivent être des URL HTTPS publiques valides
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Limites de références dépassées (images {0}, vidéos {1}, fichiers audio {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 nécessite au moins une image ou vidéo de référence avec les références audio
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ La durée maximale de génération du modèle sélectionné est de {0} secondes
    添加参考素材|Ajouter des médias
    清空|Tout effacer
    已选 {0} 个文件 · {1} / 28 MB|{0} fichiers sélectionnés · {1} / 28 Mo
    尚未选择参考素材|Aucun média de référence sélectionné
    图片|Image
    音频|Audio
    视频|Vidéo
    不支持的格式|Format non pris en charge
    文件过大（单个上限 25 MB）|Fichier trop volumineux (25 Mo max.)
    移除|Supprimer
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Cliquez ou déposez des fichiers ici. Ajoutez-les par lots et supprimez-les individuellement.
    支持图片、音频、MP4/MOV；单个不超过 25MB，合计不超过 28MB。|Images, audio et MP4/MOV acceptés ; 25 Mo par fichier et 28 Mo au total.
`);

// ---- 音色名称与播客默认组合（动态下拉框） ----
I18N.add('ja', `
    咪仔 + 大衣先生（デフォルト）|咪仔 + 大衣先生（デフォルト）
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）
    小何 2.0（中国語 + 30+ 言語）|小何 2.0（中国語 + 30+ 言語）
    云舟 2.0（中国語 + 30+ 言語）|云舟 2.0（中国語 + 30+ 言語）
    小天 2.0（中国語 + 30+ 言語）|小天 2.0（中国語 + 30+ 言語）
`);

I18N.add('zh', `
    咪仔 + 大衣先生（デフォルト）|咪仔 + 大衣先生（默认）
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0（中/日/印尼/墨西哥 + 30+ 语言）
    小何 2.0（中国語 + 30+ 言語）|小何 2.0（中文 + 30+ 语言）
    云舟 2.0（中国語 + 30+ 言語）|云舟 2.0（中文 + 30+ 语言）
    小天 2.0（中国語 + 30+ 言語）|小天 2.0（中文 + 30+ 语言）
`);

I18N.add('en', `
    咪仔 + 大衣先生（デフォルト）|Mizai + Dayi (default)
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0 (Chinese/Japanese/Indonesian/Mexican + 30+ languages)
    小何 2.0（中国語 + 30+ 言語）|Xiaohe 2.0 (Chinese + 30+ languages)
    云舟 2.0（中国語 + 30+ 言語）|Yunzhou 2.0 (Chinese + 30+ languages)
    小天 2.0（中国語 + 30+ 言語）|Xiaotian 2.0 (Chinese + 30+ languages)
`);

I18N.add('ko', `
    咪仔 + 大衣先生（デフォルト）|미짜이 + 다이이 (기본)
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0(중국어/일본어/인도네시아어/멕시코어 + 30개 이상 언어)
    小何 2.0（中国語 + 30+ 言語）|샤오허 2.0(중국어 + 30개 이상 언어)
    云舟 2.0（中国語 + 30+ 言語）|윈저우 2.0(중국어 + 30개 이상 언어)
    小天 2.0（中国語 + 30+ 言語）|샤오티엔 2.0(중국어 + 30개 이상 언어)
`);

I18N.add('ru', `
    咪仔 + 大衣先生（デフォルト）|Мицзай + Даи (по умолчанию)
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0 (китайский/японский/индонезийский/мексиканский + 30+ языков)
    小何 2.0（中国語 + 30+ 言語）|Сяохэ 2.0 (китайский + 30+ языков)
    云舟 2.0（中国語 + 30+ 言語）|Юньчжоу 2.0 (китайский + 30+ языков)
    小天 2.0（中国語 + 30+ 言語）|Сяотянь 2.0 (китайский + 30+ языков)
`);

I18N.add('fr', `
    咪仔 + 大衣先生（デフォルト）|Mizai + Dayi (par défaut)
    Vivi 2.0（中/日/インドネシア/メキシコ + 30+ 言語）|Vivi 2.0 (chinois/japonais/indonésien/mexicain + 30+ langues)
    小何 2.0（中国語 + 30+ 言語）|Xiaohe 2.0 (chinois + 30+ langues)
    云舟 2.0（中国語 + 30+ 言語）|Yunzhou 2.0 (chinois + 30+ langues)
    小天 2.0（中国語 + 30+ 言語）|Xiaotian 2.0 (chinois + 30+ langues)
`);

// ---- 同声传译 AST 2.0 / 37 语言通话入口（六语） ----
I18N.add('zh', `
    豆包同声传译|豆包同声传译
    火山引擎 AST 2.0 · 实时语音转写与翻译|火山引擎 AST 2.0 · 实时语音转写与翻译
    模式|模式
    语音 → 语音|语音 → 语音
    语音 → 文本|语音 → 文本
    源语言|源语言
    目标语言|目标语言
    开始同传|开始同传
    结束|结束
    等待开始|等待开始
    原文|原文
    译文|译文
    同传中 · {0} → {1}|同传中 · {0} → {1}
    同传错误：{0}|同传错误：{0}
    同传已结束|同传已结束
    同传连接错误|同传连接错误
    同传连接已断开|同传连接已断开
    正在结束…|正在结束…
    源语言与目标语言不能相同|源语言与目标语言不能相同
    同声传译模块未加载|同声传译模块未加载
    通话语言（37 种）|通话语言（37 种）
    自动跟随用户|自动跟随用户
`);
I18N.add('ja', `
    豆包同声传译|豆包同時通訳
    火山引擎 AST 2.0 · 实时语音转写与翻译|Volcengine AST 2.0 · リアルタイム音声文字起こしと翻訳
    模式|モード
    语音 → 语音|音声 → 音声
    语音 → 文本|音声 → テキスト
    源语言|原言語
    目标语言|目標言語
    开始同传|同時通訳を開始
    结束|終了
    等待开始|開始待ち
    原文|原文
    译文|訳文
    同传中 · {0} → {1}|同時通訳中 · {0} → {1}
    同传错误：{0}|同時通訳エラー：{0}
    同传已结束|同時通訳を終了しました
    同传连接错误|同時通訳の接続エラー
    同传连接已断开|同時通訳の接続が切断されました
    正在结束…|終了処理中…
    源语言与目标语言不能相同|原言語と目標言語は同じにできません
    同声传译模块未加载|同時通訳モジュールが読み込まれていません
    通话语言（37 种）|通話言語（37 種）
    自动跟随用户|ユーザーに合わせる
`);
I18N.add('en', `
    豆包同声传译|Doubao simultaneous interpretation
    火山引擎 AST 2.0 · 实时语音转写与翻译|Volcengine AST 2.0 · realtime speech transcription and translation
    模式|Mode
    语音 → 语音|Speech → speech
    语音 → 文本|Speech → text
    源语言|Source language
    目标语言|Target language
    开始同传|Start interpreting
    结束|Stop
    等待开始|Waiting to start
    原文|Source
    译文|Translation
    同传中 · {0} → {1}|Interpreting · {0} → {1}
    同传错误：{0}|Interpretation error: {0}
    同传已结束|Interpretation ended
    同传连接错误|Interpretation connection error
    同传连接已断开|Interpretation connection closed
    正在结束…|Stopping…
    源语言与目标语言不能相同|Source and target languages must differ
    同声传译模块未加载|The interpretation module is not loaded
    通话语言（37 种）|Call language (37)
    自动跟随用户|Follow the user
`);
I18N.add('ko', `
    豆包同声传译|두바오 동시 통역
    火山引擎 AST 2.0 · 实时语音转写与翻译|Volcengine AST 2.0 · 실시간 음성 전사 및 번역
    模式|모드
    语音 → 语音|음성 → 음성
    语音 → 文本|음성 → 텍스트
    源语言|원본 언어
    目标语言|대상 언어
    开始同传|동시 통역 시작
    结束|종료
    等待开始|시작 대기
    原文|원문
    译文|번역
    同传中 · {0} → {1}|통역 중 · {0} → {1}
    同传错误：{0}|통역 오류: {0}
    同传已结束|통역이 종료되었습니다
    同传连接错误|통역 연결 오류
    同传连接已断开|통역 연결이 끊어졌습니다
    正在结束…|종료 중…
    源语言与目标语言不能相同|원본 언어와 대상 언어는 같을 수 없습니다
    同声传译模块未加载|동시 통역 모듈이 로드되지 않았습니다
    通话语言（37 种）|통화 언어(37개)
    自动跟随用户|사용자 따라가기
`);
I18N.add('ru', `
    豆包同声传译|Синхронный перевод Doubao
    火山引擎 AST 2.0 · 实时语音转写与翻译|Volcengine AST 2.0 · распознавание и перевод речи в реальном времени
    模式|Режим
    语音 → 语音|Речь → речь
    语音 → 文本|Речь → текст
    源语言|Исходный язык
    目标语言|Целевой язык
    开始同传|Начать перевод
    结束|Остановить
    等待开始|Ожидание запуска
    原文|Оригинал
    译文|Перевод
    同传中 · {0} → {1}|Перевод · {0} → {1}
    同传错误：{0}|Ошибка перевода: {0}
    同传已结束|Перевод завершён
    同传连接错误|Ошибка подключения перевода
    同传连接已断开|Соединение перевода закрыто
    正在结束…|Завершение…
    源语言与目标语言不能相同|Исходный и целевой языки должны различаться
    同声传译模块未加载|Модуль синхронного перевода не загружен
    通话语言（37 种）|Язык звонка (37)
    自动跟随用户|Следовать за пользователем
`);
I18N.add('fr', `
    豆包同声传译|Interprétation simultanée Doubao
    火山引擎 AST 2.0 · 实时语音转写与翻译|Volcengine AST 2.0 · transcription et traduction vocales en temps réel
    模式|Mode
    语音 → 语音|Voix → voix
    语音 → 文本|Voix → texte
    源语言|Langue source
    目标语言|Langue cible
    开始同传|Démarrer l’interprétation
    结束|Arrêter
    等待开始|En attente
    原文|Source
    译文|Traduction
    同传中 · {0} → {1}|Interprétation · {0} → {1}
    同传错误：{0}|Erreur d’interprétation : {0}
    同传已结束|Interprétation terminée
    同传连接错误|Erreur de connexion d’interprétation
    同传连接已断开|Connexion d’interprétation fermée
    正在结束…|Arrêt…
    源语言与目标语言不能相同|Les langues source et cible doivent être différentes
    同声传译模块未加载|Le module d’interprétation n’est pas chargé
    通话语言（37 种）|Langue de l’appel (37)
    自动跟随用户|Suivre l’utilisateur
`);

// ---- 豆包搜索 / 同传设置字段（六语） ----
I18N.add('zh', `
    豆包搜索 API Key（Global版）|豆包搜索 API Key（Global版）
    同声传译 API Key（AST 2.0）|同声传译 API Key（AST 2.0）
`);
I18N.add('ja', `
    豆包搜索 API Key（Global版）|豆包検索 API Key（Global版）
    同声传译 API Key（AST 2.0）|同時通訳 API Key（AST 2.0）
`);
I18N.add('en', `
    豆包搜索 API Key（Global版）|Doubao Search API Key (Global)
    同声传译 API Key（AST 2.0）|Simultaneous interpretation API Key (AST 2.0)
`);
I18N.add('ko', `
    豆包搜索 API Key（Global版）|두바오 검색 API Key(Global)
    同声传译 API Key（AST 2.0）|동시 통역 API Key(AST 2.0)
`);
I18N.add('ru', `
    豆包搜索 API Key（Global版）|API-ключ поиска Doubao (Global)
    同声传译 API Key（AST 2.0）|API-ключ синхронного перевода (AST 2.0)
`);
I18N.add('fr', `
    豆包搜索 API Key（Global版）|Clé API Doubao Search (Global)
    同声传译 API Key（AST 2.0）|Clé API d’interprétation simultanée (AST 2.0)
`);

// ---- 豆包搜索按钮（六语） ----
I18N.add('zh', `
    豆包搜索|豆包搜索
    豆包搜索 Global 版|豆包搜索 Global 版
    🌐 豆包搜索をオンにしました|🌐 豆包搜索已开启
    🌐 豆包搜索をオフにしました|🌐 豆包搜索已关闭
`);
I18N.add('ja', `
    豆包搜索|豆包検索
    豆包搜索 Global 版|豆包検索 Global 版
    🌐 豆包搜索をオンにしました|🌐 豆包検索をオンにしました
    🌐 豆包搜索をオフにしました|🌐 豆包検索をオフにしました
`);
I18N.add('en', `
    豆包搜索|Doubao Search
    豆包搜索 Global 版|Doubao Search Global
    🌐 豆包搜索をオンにしました|🌐 Doubao Search enabled
    🌐 豆包搜索をオフにしました|🌐 Doubao Search disabled
`);
I18N.add('ko', `
    豆包搜索|두바오 검색
    豆包搜索 Global 版|두바오 검색 Global
    🌐 豆包搜索をオンにしました|🌐 두바오 검색 켜짐
    🌐 豆包搜索をオフにしました|🌐 두바오 검색 꺼짐
`);
I18N.add('ru', `
    豆包搜索|Поиск Doubao
    豆包搜索 Global 版|Поиск Doubao Global
    🌐 豆包搜索をオンにしました|🌐 Поиск Doubao включён
    🌐 豆包搜索をオフにしました|🌐 Поиск Doubao выключен
`);
I18N.add('fr', `
    豆包搜索|Recherche Doubao
    豆包搜索 Global 版|Recherche Doubao Global
    🌐 豆包搜索をオンにしました|🌐 Recherche Doubao activée
    🌐 豆包搜索をオフにしました|🌐 Recherche Doubao désactivée
`);

// ---- 搜索 / 同传设置提示（六语） ----
I18N.add('zh', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。
    豆包搜索 API Key|豆包搜索 API Key
    全双工の言語（37 言語）|全双工语言（37 种）
    豆包搜索 API Key（每月 500 次免费）|豆包搜索 API Key（每月 500 次免费）
`);
I18N.add('ja', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|方舟/DeepSeek Key とは独立。毎月 500 回無料（Global/Custom 共通）、超過分は 0.020 元/回。豆包次元のネット検索はこの Key のみ使用。
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|エンドポイント：wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|リソース ID は volc.service_type.10053 固定；空欄なら豆包音声 Key にフォールバック。
    豆包搜索 API Key|豆包検索 API Key
    全双工の言語（37 言語）|全二重の言語（37 言語）
    豆包搜索 API Key（每月 500 次免费）|豆包検索 API Key（毎月 500 回無料）
`);
I18N.add('en', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|Separate from the Ark/DeepSeek key. 500 free calls per month (shared by Global/Custom), then ¥0.020 per call. Doubao web search uses only this key.
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|Endpoint: wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|Resource ID is fixed to volc.service_type.10053; leave blank to fall back to the Doubao voice key.
    豆包搜索 API Key|Doubao Search API Key
    全双工の言語（37 言語）|Full-duplex language (37 languages)
    豆包搜索 API Key（每月 500 次免费）|Doubao Search API Key (500 free/month)
`);
I18N.add('ko', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|Ark/DeepSeek Key와 별개입니다. 월 500회 무료(Global/Custom 공용), 초과 시 0.020위안/회. 두바오 웹 검색은 이 Key만 사용합니다.
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|엔드포인트: wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|리소스 ID는 volc.service_type.10053 고정, 비워 두면 두바오 음성 Key를 사용합니다.
    豆包搜索 API Key|두바오 검색 API Key
    全双工の言語（37 言語）|전이중 언어(37개)
    豆包搜索 API Key（每月 500 次免费）|두바오 검색 API Key(월 500회 무료)
`);
I18N.add('ru', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|Отдельно от ключа Ark/DeepSeek. 500 бесплатных вызовов в месяц (Global/Custom), далее 0,020 юаня за вызов. Поиск Doubao использует только этот ключ.
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|Эндпоинт: wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|Resource ID фиксирован: volc.service_type.10053; пусто — резервный ключ голоса Doubao.
    豆包搜索 API Key|API-ключ поиска Doubao
    全双工の言語（37 言語）|Полнодуплексный язык (37 языков)
    豆包搜索 API Key（每月 500 次免费）|API-ключ поиска Doubao (500 бесплатно/мес.)
`);
I18N.add('fr', `
    独立于方舟/DeepSeek Key。每月 500 次免费（Global/Custom 共用），超出 0.020 元/次。豆包维度联网搜索只走此 Key。|Indépendant de la clé Ark/DeepSeek. 500 appels gratuits par mois (Global/Custom), puis 0,020 ¥ par appel. La recherche Doubao utilise uniquement cette clé.
    接口地址：wss://openspeech.bytedance.com/api/v4/ast/v2/translate|Point de terminaison : wss://openspeech.bytedance.com/api/v4/ast/v2/translate
    资源 ID 固定为 volc.service_type.10053；留空则回退使用豆包语音 Key。|Resource ID fixe : volc.service_type.10053 ; vide : repli sur la clé vocale Doubao.
    豆包搜索 API Key|Clé API Doubao Search
    全双工の言語（37 言語）|Langue full-duplex (37 langues)
    豆包搜索 API Key（每月 500 次免费）|Clé API Doubao Search (500 gratuits/mois)
`);
// ---- 同传官方约束（六语） ----
I18N.add('zh', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种`);
I18N.add('ja', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|公式制約：S2T/S2S の源または目標に中国語/英語を含める必要があります。言語を変更してください`);
I18N.add('en', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|Official constraint: S2T/S2S source or target must include Chinese/English. Change a language.`);
I18N.add('ko', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|공식 제약: S2T/S2S의 원본 또는 대상에 중국어/영어가 포함되어야 합니다. 언어를 변경하세요.`);
I18N.add('ru', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|Официальное ограничение: источник или цель S2T/S2S должны включать китайский/английский. Смените язык.`);
I18N.add('fr', `官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种|Contrainte officielle : la source ou la cible S2T/S2S doit inclure le chinois/l’anglais. Changez de langue.`);

// ---- 搜索图片代理失败时的文字降级（六语） ----
I18N.add('zh', `查看原图|查看原图`);
I18N.add('en', `查看原图|View original`);
I18N.add('ja', `查看原图|元画像を開く`);
I18N.add('ko', `查看原图|원본 보기`);
I18N.add('ru', `查看原图|Открыть оригинал`);
I18N.add('fr', `查看原图|Voir l’original`);
