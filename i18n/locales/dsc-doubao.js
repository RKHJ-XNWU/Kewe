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
    または HTTPS 公開 URL|または HTTPS 公開 URL
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 選択したファイル形式が生成方法と一致しません
    ❌ 参考ファイルを読み込めません：{0}|❌ 参考ファイルを読み込めません：{0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください
    参考ファイルを読み込めません|参考ファイルを読み込めません
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6（多模态動画生成）
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash（高速動画生成）
`);
I18N.add('zh', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 可根据文本、参考图片、参考音频或参考视频生成；通常需数十秒至数分钟，生成文件保存在 ds_files/blob。
    生成方法|生成方式
    テキストから生成|文本生成
    参考画像から生成|参考图片生成
    参考音声から生成|参考音频生成
    参考動画から生成|参考视频生成
    または HTTPS 公開 URL|或 HTTPS 公开链接
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 所选文件类型与生成方式不匹配
    ❌ 参考ファイルを読み込めません：{0}|❌ 无法读取参考文件：{0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 请选择参考文件或输入 HTTPS 公开链接
    参考ファイルを読み込めません|无法读取参考文件
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6（多模态视频生成）
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash（高速视频生成）
`);
I18N.add('en', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 can generate videos from text, a reference image, audio, or video. Generation may take seconds to minutes; outputs are saved in ds_files/blob.
    生成方法|Generation mode
    テキストから生成|Text to video
    参考画像から生成|Reference image to video
    参考音声から生成|Reference audio to video
    参考動画から生成|Reference video to video
    または HTTPS 公開 URL|Or public HTTPS URL
    ❌ 選択したファイル形式が生成方法と一致しません|❌ The selected file type does not match the generation mode
    ❌ 参考ファイルを読み込めません：{0}|❌ Could not read reference file: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Select a reference file or enter a public HTTPS URL
    参考ファイルを読み込めません|Could not read the reference file
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (multimodal video generation)
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash (fast video generation)
`);
I18N.add('ko', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6은 텍스트, 참조 이미지, 오디오 또는 동영상으로 동영상을 생성합니다. 수십 초에서 몇 분이 걸릴 수 있으며 결과는 ds_files/blob에 저장됩니다.
    生成方法|생성 방식
    テキストから生成|텍스트로 생성
    参考画像から生成|참조 이미지로 생성
    参考音声から生成|참조 오디오로 생성
    参考動画から生成|참조 동영상으로 생성
    または HTTPS 公開 URL|또는 공개 HTTPS URL
    ❌ 選択したファイル形式が生成方法と一致しません|❌ 선택한 파일 형식이 생성 방식과 일치하지 않습니다
    ❌ 参考ファイルを読み込めません：{0}|❌ 참조 파일을 읽을 수 없습니다: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ 참조 파일을 선택하거나 공개 HTTPS URL을 입력하세요
    参考ファイルを読み込めません|참조 파일을 읽을 수 없습니다
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6(멀티모달 동영상 생성)
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash (고속 동영상 생성)
`);
I18N.add('ru', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 создает видео по тексту, эталонному изображению, аудио или видео. Генерация может занять от секунд до нескольких минут; результаты сохраняются в ds_files/blob.
    生成方法|Режим генерации
    テキストから生成|Текст в видео
    参考画像から生成|Эталонное изображение в видео
    参考音声から生成|Эталонное аудио в видео
    参考動画から生成|Эталонное видео в видео
    または HTTPS 公開 URL|Или общедоступный HTTPS URL
    ❌ 選択したファイル形式が生成方法と一致しません|❌ Тип выбранного файла не соответствует режиму генерации
    ❌ 参考ファイルを読み込めません：{0}|❌ Не удалось прочитать эталонный файл: {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Выберите эталонный файл или укажите общедоступный HTTPS URL
    参考ファイルを読み込めません|Не удалось прочитать эталонный файл
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (мультимодальная генерация видео)
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash (быстрая генерация видео)
`);
I18N.add('fr', `
    Seedance 2.6 はテキスト・参考画像・参考音声・参考動画から生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 génère des vidéos à partir d’un texte, d’une image, d’un audio ou d’une vidéo de référence. La génération prend de quelques secondes à quelques minutes ; les fichiers sont enregistrés dans ds_files/blob.
    生成方法|Mode de génération
    テキストから生成|Texte vers vidéo
    参考画像から生成|Image de référence vers vidéo
    参考音声から生成|Audio de référence vers vidéo
    参考動画から生成|Vidéo de référence vers vidéo
    または HTTPS 公開 URL|Ou URL HTTPS publique
    ❌ 選択したファイル形式が生成方法と一致しません|❌ Le type du fichier sélectionné ne correspond pas au mode de génération
    ❌ 参考ファイルを読み込めません：{0}|❌ Impossible de lire le fichier de référence : {0}
    ⚠️ 参考ファイルを選択するか HTTPS 公開 URL を入力してください|⚠️ Sélectionnez un fichier de référence ou saisissez une URL HTTPS publique
    参考ファイルを読み込めません|Impossible de lire le fichier de référence
    Doubao-Seedance-2.6（多模态视频生成）|Doubao-Seedance-2.6 (génération vidéo multimodale)
    Doubao-Seedance-2.6 Flash（高速视频生成）|Doubao-Seedance-2.6 Flash (génération vidéo rapide)
`);

I18N.add('ja', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。
    参考素材（複数選択可）|参考素材（複数選択可）
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ ローカル参考動画は1件200MB以下です。大きな素材はHTTPS URLを使用してください
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ ローカル参考画像は1枚30MB未満でなければなりません。大きな素材はHTTPS URLを使用してください
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ ローカル参考音声は1件15MB以下です。大きな素材はHTTPS URLを使用してください
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ ローカル参考動画は1本2～{0}秒、合計{0}秒以下にしてください
    ❌ 无法读取本地参考视频时长：{0}|❌ ローカル参考動画の長さを読み取れません：{0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ 対応する参考素材は画像（jpeg/png/webp/bmp/tiff/gif、Seedance 2.0以上はheic/heifを含む）、音声（wav/mp3）、MP4/MOV動画のみです
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ URLは image:、video:、audio: のいずれかを付けて1行ずつ入力してください
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 参考素材には有効な公開HTTPS URLを指定してください
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0の音声参考には、少なくとも1つの画像または動画が必要です
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 選択モデルの生成時間上限は{0}秒です
    添加参考素材|参考素材を追加
    清空|すべて削除
    已选 {0} 个文件 · {1}|{0} 件選択中 · {1}
    尚未选择参考素材|参考素材はまだ選択されていません
    图片|画像
    音频|音声
    视频|動画
    不支持的格式|未対応の形式
    视频过大（单个上限 200 MB）|動画サイズ超過（1件200 MBまで）
    图片过大（单张须小于 30 MB）|画像サイズ超過（1枚30 MB未満）
    音频过大（单段上限 15 MB）|音声サイズ超過（1件15 MBまで）
    移除|削除
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|クリックして追加するか、ここにファイルをドラッグしてください。複数回に分けて追加でき、個別に削除できます。
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|画像：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 以上は heic/heif にも対応）、1枚30MB未満、幅・高さ300～6000px、アスペクト比0.4～2.5。
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|音声：wav/mp3、1本15MB以下・長さ2～30秒（Seedance 2.0は2～15秒）、合計時間は各モデルの上限以下にしてください。
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|動画：mp4/mov、1本200MB以下、長さ2～30秒（Seedance 2.0は2～15秒）、合計時間は各モデルの上限以下にしてください。
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|画像と音声を合わせたリクエストボディは64MB以下（Base64で約1/3増加）。素材が多い・大きい場合は公開HTTPS URLを使用してください。
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|ローカルファイルは上記の仕様を確認します。HTTPS URLの仕様は方舟サービスが確認します。
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|参考上限：画像{0}枚、動画{1}本、音声{2}件；生成時間は最大{3}秒、リクエストボディ合計は64MB以下です。
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flashは参考画像10枚・動画5本・音声5件まで対応します。
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ {0} 形式は Seedance 2.0 以上のモデルのみ対応しています
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ 参考画像の幅・高さは300～6000pxでなければなりません（{0}：{1}×{2}）
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ 参考画像のアスペクト比は0.4～2.5でなければなりません（{0}：{1}×{2}）
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ ローカル参考音声は1本2～{0}秒、合計{0}秒以下にしてください
    ❌ 无法读取本地参考音频时长：{0}|❌ ローカル参考音声の長さを読み取れません：{0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ 参考素材のリクエストボディ合計は約{0}で、64MBの上限を超えています（Base64で約1/3増加）。素材を減らすか公開HTTPS URLを使用してください
`);
I18N.add('zh', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 支持文本与多张参考图片、音频和视频组合输入；生成通常需数十秒至数分钟，文件保存在 ds_files/blob。
    参考素材（複数選択可）|参考素材（可多选）
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|公开 HTTPS URL（每行一个，请添加 image: / video: / audio: 类型前缀）
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒
    ❌ 无法读取本地参考视频时长：{0}|❌ 无法读取本地参考视频时长：{0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ 每行 URL 都需要以 image:、video: 或 audio: 开头
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 参考素材 URL 必须是有效的公开 HTTPS 地址
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 参考素材数量超出所选模型上限（图片 {0}、视频 {1}、音频 {2}）
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 的音频参考不能单独使用，至少还需要一张图片或一个视频
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 所选模型的生成时长上限为 {0} 秒
    添加参考素材|添加参考素材
    清空|清空
    已选 {0} 个文件 · {1}|已选 {0} 个文件 · {1}
    尚未选择参考素材|尚未选择参考素材
    图片|图片
    音频|音频
    视频|视频
    不支持的格式|不支持的格式
    视频过大（单个上限 200 MB）|视频过大（单个上限 200 MB）
    图片过大（单张须小于 30 MB）|图片过大（单张须小于 30 MB）
    音频过大（单段上限 15 MB）|音频过大（单段上限 15 MB）
    移除|移除
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flash 的参考素材上限为图片 10 张、视频 5 个、音频 5 段。
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒
    ❌ 无法读取本地参考音频时长：{0}|❌ 无法读取本地参考音频时长：{0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL
`);
I18N.add('en', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 supports text combined with multiple reference images, audio clips, and videos. Generation may take seconds to minutes; outputs are saved in ds_files/blob.
    参考素材（複数選択可）|Reference media (select multiple)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|Public HTTPS URLs (one per line, prefixed with image:, video:, or audio:)
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ Each local reference video must be 200 MB or smaller; use HTTPS URLs for larger media
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ Each local reference image must be under 30 MB; use HTTPS URLs for larger media
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ Each local reference audio clip must be 15 MB or smaller; use HTTPS URLs for larger media
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ Each local reference video must be 2–{0} seconds, and their combined duration must not exceed {0} seconds
    ❌ 无法读取本地参考视频时长：{0}|❌ Could not read local reference video duration: {0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ Only image (jpeg/png/webp/bmp/tiff/gif, plus heic/heif on Seedance 2.0 and later), audio (wav/mp3), and MP4/MOV video references are supported
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Enter one URL per line, prefixed with image:, video:, or audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Reference URLs must be valid public HTTPS URLs
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Reference limits for this model exceeded (images {0}, videos {1}, audio clips {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 requires at least one reference image or video when using audio references
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ The selected model's maximum generation duration is {0} seconds
    添加参考素材|Add reference media
    清空|Clear all
    已选 {0} 个文件 · {1}|{0} files selected · {1}
    尚未选择参考素材|No reference media selected
    图片|Image
    音频|Audio
    视频|Video
    不支持的格式|Unsupported format
    视频过大（单个上限 200 MB）|Video too large (200 MB max per file)
    图片过大（单张须小于 30 MB）|Image too large (must be under 30 MB each)
    音频过大（单段上限 15 MB）|Audio too large (15 MB max per clip)
    移除|Remove
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Click to add or drop files here. Add in batches and remove files individually.
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|Images: jpeg/png/webp/bmp/tiff/gif (Seedance 2.0 and later also support heic/heif); each image must be under 30 MB, 300–6000 px in width and height, aspect ratio 0.4–2.5.
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Audio: wav/mp3; each clip up to 15 MB and 2–30 seconds long (2–15 seconds for Seedance 2.0); total duration cannot exceed the model limit.
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Video: mp4/mov; each file up to 200 MB and 2–30 seconds long (2–15 seconds for Seedance 2.0); total duration cannot exceed the model limit.
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|The request body for all images and audio combined must not exceed 64 MB (Base64 inflates size by about one third); use public HTTPS URLs when you have many or large files.
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|Local files are checked against the specifications above; Ark validates the specifications of HTTPS URLs.
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|Reference limits: {0} images, {1} videos, {2} audio clips; generated video up to {3} seconds; total request body up to 64 MB.
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flash supports up to 10 reference images, 5 videos, and 5 audio clips.
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ {0} format is supported only by Seedance 2.0 and later models
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ Reference image width and height must be 300–6000 px ({0}: {1}×{2})
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ Reference image aspect ratio must be 0.4–2.5 ({0}: {1}×{2})
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ Each local reference audio clip must be 2–{0} seconds, and their combined duration must not exceed {0} seconds
    ❌ 无法读取本地参考音频时长：{0}|❌ Could not read local reference audio duration: {0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ The reference media request body is about {0}, exceeding the 64 MB limit (Base64 inflates size by about one third); reduce the media or use public HTTPS URLs
`);
I18N.add('ko', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6은 텍스트와 여러 참조 이미지, 오디오, 동영상을 함께 사용할 수 있습니다. 생성에는 수초에서 수분이 걸릴 수 있으며 결과는 ds_files/blob에 저장됩니다.
    参考素材（複数選択可）|참조 미디어(여러 개 선택 가능)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|공개 HTTPS URL(한 줄에 하나씩, image:/video:/audio: 접두사 지정)
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ 로컬 참조 동영상 하나는 200MB 이하여야 합니다. 큰 파일은 HTTPS URL을 사용하세요
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ 로컬 참조 이미지는 각각 30MB 미만이어야 합니다. 큰 파일은 HTTPS URL을 사용하세요
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ 로컬 참조 오디오는 각각 15MB 이하여야 합니다. 큰 파일은 HTTPS URL을 사용하세요
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ 로컬 참조 동영상은 각각 2–{0}초여야 하며 총 길이는 {0}초를 넘을 수 없습니다
    ❌ 无法读取本地参考视频时长：{0}|❌ 로컬 참조 동영상 길이를 읽을 수 없습니다: {0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ 이미지(jpeg/png/webp/bmp/tiff/gif, Seedance 2.0 이상은 heic/heif 포함), 오디오(wav/mp3), MP4/MOV 동영상 참조만 지원됩니다
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ URL을 한 줄에 하나씩 입력하고 image:, video:, audio: 중 하나를 접두사로 지정하세요
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ 참조 URL은 유효한 공개 HTTPS URL이어야 합니다
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ 선택한 모델의 참조 미디어 한도를 초과했습니다(이미지 {0}, 동영상 {1}, 오디오 {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0에서 오디오 참조를 사용하려면 이미지 또는 동영상 참조가 하나 이상 필요합니다
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ 선택한 모델의 최대 생성 시간은 {0}초입니다
    添加参考素材|참조 미디어 추가
    清空|모두 지우기
    已选 {0} 个文件 · {1}|파일 {0}개 선택 · {1}
    尚未选择参考素材|선택한 참조 미디어 없음
    图片|이미지
    音频|오디오
    视频|동영상
    不支持的格式|지원되지 않는 형식
    视频过大（单个上限 200 MB）|동영상이 너무 큼(파일당 최대 200MB)
    图片过大（单张须小于 30 MB）|이미지가 너무 큼(파일당 30MB 미만)
    音频过大（单段上限 15 MB）|오디오가 너무 큼(파일당 최대 15MB)
    移除|제거
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|클릭하거나 파일을 이곳에 끌어오세요. 여러 번 추가하고 파일별로 제거할 수 있습니다.
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|이미지: jpeg/png/webp/bmp/tiff/gif(Seedance 2.0 이상은 heic/heif 추가 지원), 파일당 30MB 미만, 가로·세로 300–6000px, 가로세로비 0.4–2.5.
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|오디오: wav/mp3, 파일당 15MB 이하·길이 2–30초(Seedance 2.0은 2–15초), 총 길이는 모델 한도를 초과할 수 없습니다.
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|동영상: mp4/mov, 파일당 200MB 이하·길이 2–30초(Seedance 2.0은 2–15초), 총 길이는 모델 한도를 초과할 수 없습니다.
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|이미지와 오디오를 합친 요청 본문은 64MB를 넘을 수 없습니다(Base64로 약 1/3 증가). 자료가 많거나 크면 공개 HTTPS URL을 사용하세요.
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|로컬 파일은 위 규격을 검사하고, HTTPS URL의 규격은 Ark 서비스에서 검사합니다.
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|참조 한도: 이미지 {0}개, 동영상 {1}개, 오디오 {2}개; 생성 길이 최대 {3}초; 요청 본문 합계 64MB 이하.
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flash는 참조 이미지 최대 10개, 동영상 5개, 오디오 5개를 지원합니다.
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ {0} 형식은 Seedance 2.0 이상 모델에서만 지원됩니다
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ 참조 이미지 가로·세로는 300–6000px여야 합니다({0}: {1}×{2})
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ 참조 이미지 가로세로비는 0.4–2.5여야 합니다({0}: {1}×{2})
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ 로컬 참조 오디오는 각각 2–{0}초여야 하며 총 길이는 {0}초를 넘을 수 없습니다
    ❌ 无法读取本地参考音频时长：{0}|❌ 로컬 참조 오디오 길이를 읽을 수 없습니다: {0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ 참조 미디어 요청 본문이 약 {0}로 64MB 한도를 초과합니다(Base64로 약 1/3 증가). 자료를 줄이거나 공개 HTTPS URL을 사용하세요
`);
I18N.add('ru', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 поддерживает текст и несколько эталонных изображений, аудиозаписей и видео. Генерация занимает от секунд до нескольких минут; файлы сохраняются в ds_files/blob.
    参考素材（複数選択可）|Эталонные материалы (можно выбрать несколько)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|Общедоступные HTTPS URL (по одному в строке с префиксом image:, video: или audio:)
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ Один локальный видеофайл не должен превышать 200 МБ; для больших файлов используйте HTTPS URL
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ Каждое локальное эталонное изображение должно быть менее 30 МБ; для больших файлов используйте HTTPS URL
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ Каждый локальный эталонный аудиофайл не должен превышать 15 МБ; для больших файлов используйте HTTPS URL
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ Каждое локальное эталонное видео должно длиться 2–{0} с, а общая длительность не должна превышать {0} с
    ❌ 无法读取本地参考视频时长：{0}|❌ Не удалось прочитать длительность локального эталонного видео: {0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ Поддерживаются только изображения (jpeg/png/webp/bmp/tiff/gif, в Seedance 2.0 и новее также heic/heif), аудио (wav/mp3) и видео MP4/MOV
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Указывайте по одному URL в строке с префиксом image:, video: или audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Укажите действительный общедоступный HTTPS URL
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Превышены лимиты эталонных материалов модели (изображения {0}, видео {1}, аудио {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Для аудио в Seedance 2.0 требуется хотя бы одно эталонное изображение или видео
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ Максимальная длительность генерации модели — {0} с
    添加参考素材|Добавить материалы
    清空|Очистить
    已选 {0} 个文件 · {1}|Выбрано файлов: {0} · {1}
    尚未选择参考素材|Материалы не выбраны
    图片|Изображение
    音频|Аудио
    视频|Видео
    不支持的格式|Неподдерживаемый формат
    视频过大（单个上限 200 MB）|Видео слишком большое (не более 200 МБ на файл)
    图片过大（单张须小于 30 MB）|Изображение слишком большое (менее 30 МБ на файл)
    音频过大（单段上限 15 MB）|Аудио слишком большое (не более 15 МБ на файл)
    移除|Удалить
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Нажмите или перетащите файлы сюда. Их можно добавлять партиями и удалять по одному.
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|Изображения: jpeg/png/webp/bmp/tiff/gif (Seedance 2.0 и новее также поддерживают heic/heif); размер каждого — менее 30 МБ, ширина и высота 300–6000 px, соотношение сторон 0.4–2.5.
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Аудио: wav/mp3, каждый файл — до 15 МБ и длительностью 2–30 с (для Seedance 2.0 — 2–15 с); общая длительность не должна превышать лимит модели.
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Видео: mp4/mov, каждый файл — до 200 МБ и длительностью 2–30 с (для Seedance 2.0 — 2–15 с); общая длительность не должна превышать лимит модели.
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|Тело запроса со всеми изображениями и аудио вместе не должно превышать 64 МБ (Base64 увеличивает объём примерно на треть); при большом количестве или размере файлов используйте общедоступные HTTPS URL.
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|Локальные файлы проверяются на соответствие указанным спецификациям; спецификации HTTPS URL проверяет сервис Ark.
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|Лимиты: {0} изображений, {1} видео, {2} аудио; длительность генерации — до {3} с; суммарное тело запроса — до 64 МБ.
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flash поддерживает до 10 эталонных изображений, 5 видео и 5 аудиофрагментов.
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ Формат {0} поддерживается только моделями Seedance 2.0 и новее
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ Ширина и высота эталонного изображения должны быть в пределах 300–6000 px ({0}: {1}×{2})
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ Соотношение сторон эталонного изображения должно быть в пределах 0.4–2.5 ({0}: {1}×{2})
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ Каждое локальное эталонное аудио должно длиться 2–{0} с, а общая длительность не должна превышать {0} с
    ❌ 无法读取本地参考音频时长：{0}|❌ Не удалось прочитать длительность локального эталонного аудио: {0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ Тело запроса с эталонными материалами — около {0}, что превышает лимит 64 МБ (Base64 увеличивает объём примерно на треть); уменьшите число материалов или используйте общедоступные HTTPS URL
`);
I18N.add('fr', `
    Seedance 2.6 はテキストと複数の参考画像・音声・動画を組み合わせて生成できます。完了まで数十秒〜数分かかり、生成物は ds_files/blob に保存されます。|Seedance 2.6 permet de combiner du texte avec plusieurs images, fichiers audio et vidéos de référence. La génération prend quelques secondes à quelques minutes ; les fichiers sont enregistrés dans ds_files/blob.
    参考素材（複数選択可）|Médias de référence (sélection multiple)
    公開 HTTPS URL（1行に1件。image: / video: / audio: を付けてください）|URL HTTPS publiques (une par ligne, préfixée par image:, video: ou audio:)
    ⚠️ 单个本地参考视频不能超过 200MB；较大的素材请使用 HTTPS URL|⚠️ Chaque vidéo locale de référence doit faire 200 Mo maximum ; utilisez des URL HTTPS pour les fichiers plus volumineux
    ⚠️ 单张本地参考图片必须小于 30MB；较大的素材请使用 HTTPS URL|⚠️ Chaque image locale de référence doit faire moins de 30 Mo ; utilisez des URL HTTPS pour les fichiers plus volumineux
    ⚠️ 单段本地参考音频不能超过 15MB；较大的素材请使用 HTTPS URL|⚠️ Chaque fichier audio local de référence doit faire 15 Mo maximum ; utilisez des URL HTTPS pour les fichiers plus volumineux
    ⚠️ 本地参考视频单段需为 2–{0} 秒，所选视频总时长不能超过 {0} 秒|⚠️ Chaque vidéo locale de référence doit durer de 2 à {0} s, pour une durée totale maximale de {0} s
    ❌ 无法读取本地参考视频时长：{0}|❌ Impossible de lire la durée de la vidéo locale de référence : {0}
    ❌ 仅支持图片（jpeg/png/webp/bmp/tiff/gif，Seedance 2.0 及以上含 heic/heif）、音频（wav/mp3）以及 MP4/MOV 视频参考素材|❌ Seuls les images (jpeg/png/webp/bmp/tiff/gif, et heic/heif à partir de Seedance 2.0), fichiers audio (wav/mp3) et vidéos MP4/MOV sont pris en charge
    ⚠️ URL は image:、video:、audio: のいずれかを付けて1行ずつ入力してください|⚠️ Saisissez une URL par ligne, précédée de image:, video: ou audio:
    ⚠️ 参考素材 URL は有効な公開 HTTPS URL にしてください|⚠️ Les URL de référence doivent être des URL HTTPS publiques valides
    ⚠️ 選択モデルの参考素材上限を超えています（画像 {0}、動画 {1}、音声 {2}）|⚠️ Limites de références dépassées (images {0}, vidéos {1}, fichiers audio {2})
    ⚠️ Seedance 2.0 の音声参考には、少なくとも1つの画像または動画が必要です|⚠️ Seedance 2.0 nécessite au moins une image ou vidéo de référence avec les références audio
    ⚠️ 選択モデルの生成時間上限は {0} 秒です|⚠️ La durée maximale de génération du modèle sélectionné est de {0} secondes
    添加参考素材|Ajouter des médias
    清空|Tout effacer
    已选 {0} 个文件 · {1}|{0} fichiers sélectionnés · {1}
    尚未选择参考素材|Aucun média de référence sélectionné
    图片|Image
    音频|Audio
    视频|Vidéo
    不支持的格式|Format non pris en charge
    视频过大（单个上限 200 MB）|Vidéo trop volumineuse (200 Mo max. par fichier)
    图片过大（单张须小于 30 MB）|Image trop volumineuse (moins de 30 Mo par fichier)
    音频过大（单段上限 15 MB）|Audio trop volumineux (15 Mo max. par fichier)
    移除|Supprimer
    点击添加或拖拽文件到这里；可分批添加，也可以逐项移除。|Cliquez ou déposez des fichiers ici. Ajoutez-les par lots et supprimez-les individuellement.
    图片：jpeg/png/webp/bmp/tiff/gif（Seedance 2.0 及以上另支持 heic/heif），单张须小于 30MB，宽高 300–6000px，宽高比 0.4–2.5。|Images : jpeg/png/webp/bmp/tiff/gif (Seedance 2.0 et ultérieur prennent aussi en charge heic/heif) ; chaque image doit faire moins de 30 Mo, 300–6000 px de large et de haut, rapport largeur/hauteur de 0,4 à 2,5.
    音频：wav/mp3，单段不超过 15MB、时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Audio : wav/mp3, chaque fichier jusqu’à 15 Mo et d’une durée de 2 à 30 s (2 à 15 s pour Seedance 2.0) ; la durée totale ne doit pas dépasser la limite du modèle.
    视频：mp4/mov，单个不超过 200MB，单段时长 2–30 秒（Seedance 2.0 为 2–15 秒），总时长不能超过对应上限。|Vidéo : mp4/mov, chaque fichier jusqu’à 200 Mo et d’une durée de 2 à 30 s (2 à 15 s pour Seedance 2.0) ; la durée totale ne doit pas dépasser la limite du modèle.
    图片与音频合计的请求体不能超过 64MB（Base64 会使体积膨胀约 1/3）；素材较多或较大时请改用公开 HTTPS URL。|Le corps de la requête, images et audio confondus, ne doit pas dépasser 64 Mo (l’encodage Base64 gonfle le volume d’environ un tiers) ; utilisez des URL HTTPS publiques pour les fichiers nombreux ou volumineux.
    本地文件会校验上述规格；HTTPS URL 的规格由方舟服务校验。|Les fichiers locaux sont vérifiés par rapport aux spécifications ci-dessus ; le service Ark vérifie celles des URL HTTPS.
    参考上限：图片 {0} 张、视频 {1} 个、音频 {2} 个；生成时长最多 {3} 秒；请求体合计不超过 64MB。|Limites : {0} images, {1} vidéos, {2} fichiers audio ; génération jusqu’à {3} secondes ; corps de requête total jusqu’à 64 Mo.
    Seedance 2.6 Flash は参考画像10枚・動画5本・音声5件まで対応します。|Seedance 2.6 Flash accepte jusqu’à 10 images de référence, 5 vidéos et 5 fichiers audio.
    ⚠️ {0} 格式仅 Seedance 2.0 及以上模型支持|⚠️ Le format {0} n’est pris en charge que par les modèles Seedance 2.0 et ultérieurs
    ⚠️ 参考图片宽高需在 300–6000px 之间（{0}：{1}×{2}）|⚠️ La largeur et la hauteur de l’image de référence doivent être comprises entre 300 et 6000 px ({0} : {1}×{2})
    ⚠️ 参考图片宽高比需在 0.4–2.5 之间（{0}：{1}×{2}）|⚠️ Le rapport largeur/hauteur de l’image de référence doit être compris entre 0,4 et 2,5 ({0} : {1}×{2})
    ⚠️ 本地参考音频单段需为 2–{0} 秒，且所选音频总时长不能超过 {0} 秒|⚠️ Chaque fichier audio local de référence doit durer de 2 à {0} s, pour une durée totale maximale de {0} s
    ❌ 无法读取本地参考音频时长：{0}|❌ Impossible de lire la durée de l’audio local de référence : {0}
    ⚠️ 参考素材请求体合计约 {0}，超过 64MB 上限（Base64 会使体积膨胀约 1/3）；请减少素材或改用公开 HTTPS URL|⚠️ Le corps de la requête des médias de référence fait environ {0}, au-delà de la limite de 64 Mo (l’encodage Base64 gonfle le volume d’environ un tiers) ; réduisez les médias ou utilisez des URL HTTPS publiques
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

// ---- 图片加载失败占位（六语） ----
I18N.add('zh', `图片加载失败|图片加载失败`);
I18N.add('en', `图片加载失败|Image failed to load`);
I18N.add('ja', `图片加载失败|画像を読み込めませんでした`);
I18N.add('ko', `图片加载失败|이미지를 불러오지 못했습니다`);
I18N.add('ru', `图片加载失败|Не удалось загрузить изображение`);
I18N.add('fr', `图片加载失败|Échec du chargement de l’image`);

// ---- 豆包音频生成（Seed-Audio）请求体上限 128MB（六语） ----
I18N.add('zh', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材
`);
I18N.add('ja', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|リクエストボディ全体は128MB以下にしてください（Base64で約1/3増加）
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ リクエストボディ合計は約{0}で、128MBの上限を超えています（Base64で約1/3増加）。参考素材を減らしてください
`);
I18N.add('en', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|The request body as a whole must not exceed 128 MB (Base64 inflates size by about one third)
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ The request body totals about {0}, exceeding the 128 MB limit (Base64 inflates size by about one third); reduce the reference media
`);
I18N.add('ko', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|요청 본문 전체는 128MB를 넘을 수 없습니다(Base64로 약 1/3 증가)
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ 요청 본문 합계가 약 {0}로 128MB 한도를 초과합니다(Base64로 약 1/3 증가). 참조 자료를 줄이세요
`);
I18N.add('ru', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|Тело запроса целиком не должно превышать 128 МБ (Base64 увеличивает объём примерно на треть)
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ Тело запроса — около {0}, что превышает лимит 128 МБ (Base64 увеличивает объём примерно на треть); уменьшите набор материалов
`);
I18N.add('fr', `
    请求体整体不能超过 128MB（Base64 会使体积膨胀约 1/3）|Le corps de la requête dans son ensemble ne doit pas dépasser 128 Mo (l’encodage Base64 gonfle le volume d’environ un tiers)
    ⚠️ 请求体合计约 {0}，超过 128MB 上限（Base64 会使体积膨胀约 1/3）；请减少参考素材|⚠️ Le corps de la requête totalise environ {0}, au-delà de la limite de 128 Mo (l’encodage Base64 gonfle le volume d’environ un tiers) ; réduisez les médias de référence
`);

// ---- 画像キャッシュ（設定タブ・消去ボタン・確認ダイアログ・結果通知）六語 ----
I18N.add('zh', `
    キャッシュ|缓存
    画像キャッシュ|图片缓存
    画像キャッシュを消去|清空图片缓存
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|仅按比例清除已过期（7 天以上未访问）的图片链接。未过期的图片不会被清除。被清除的短链会立即失效，图片将无法重新加载。图片本身不会保存到本地。
    割合（1〜100）|比例（1〜100）
    割合で消去|按比例清除
    割合は 1〜100 の整数で入力してください|请输入 1〜100 的整数比例
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ 已清理过期的图片缓存：{0}% → 删除过期登记 {1}/{2} 条
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|搜索结果的图片只保存「短链哈希 ↔ 原始 URL」登记表，不把图片本身保存到本地。不会自动清理（只有点击下面的按钮才会删除）。无论选择哪种比例清理，都只删除已过期（7 天以上未访问）的登记，未过期的图片会保留。
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|将删除所有搜索图片的本地缓存。历史消息中的图片将无法重新加载。此操作不可撤销。
    消去する|确认清空
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ 图片缓存已清空：图片 {0} 张、登记 {1} 条、释放 {2}
    消去できる画像はありません|没有可清理的图片
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ 清空图片缓存失败（HTTP {0}）
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ 部分文件删除失败（{0} 个）
`);
I18N.add('ja', `
    キャッシュ|キャッシュ
    画像キャッシュ|画像キャッシュ
    画像キャッシュを消去|画像キャッシュを消去
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。
    割合（1〜100）|割合（1〜100）
    割合で消去|割合で消去
    割合は 1〜100 の整数で入力してください|割合は 1〜100 の整数で入力してください
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。
    消去する|消去する
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放
    消去できる画像はありません|消去できる画像はありません
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ 一部のファイルを削除できませんでした（{0} 件）
`);
I18N.add('en', `
    キャッシュ|Cache
    画像キャッシュ|Image cache
    画像キャッシュを消去|Clear image cache
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|Clear a percentage of expired image links only (no access for 7+ days). Images still within their lifetime are kept. Cleared short links stop working immediately and those images can no longer reload. Image files themselves are not stored locally.
    割合（1〜100）|Percentage (1–100)
    割合で消去|Clear by percentage
    割合は 1〜100 の整数で入力してください|Enter a whole number from 1 to 100
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ Expired image cache cleared: {0}% → removed {1}/{2} expired registry entries
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|Search-result images keep only a "short hash ↔ original URL" registry; the image files themselves are not stored locally. Nothing is cleaned automatically (entries are removed only when you press a button below). Whichever percentage you choose, only expired entries (no access for 7+ days) are removed; images still within their lifetime stay.
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|All locally cached search images will be deleted. Images in past messages will no longer reload. This action cannot be undone.
    消去する|Clear
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ Image cache cleared: {0} images, {1} index entries, {2} freed
    消去できる画像はありません|No images to clear
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ Failed to clear the image cache (HTTP {0})
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ Some files could not be deleted ({0})
`);
I18N.add('ko', `
    キャッシュ|캐시
    画像キャッシュ|이미지 캐시
    画像キャッシュを消去|이미지 캐시 비우기
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|만료된(7일 이상 액세스되지 않은) 이미지 링크만 비율로 지웁니다. 아직 만료되지 않은 이미지는 지워지지 않습니다. 지워진 짧은 링크는 즉시 무효가 되고 이미지를 다시 불러올 수 없습니다. 이미지 자체는 로컬에 저장되지 않습니다.
    割合（1〜100）|비율 (1~100)
    割合で消去|비율로 지우기
    割合は 1〜100 の整数で入力してください|1~100 사이의 정수를 입력하세요
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ 만료된 이미지 캐시를 비웠습니다: {0}% → 만료된 등록 {1}/{2}건 삭제
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|검색 결과 이미지는 '짧은 해시 ↔ 원본 URL' 등록표만 저장하며, 이미지 자체는 로컬에 저장하지 않습니다. 자동으로는 지워지지 않습니다(아래 버튼을 눌렀을 때만 삭제됩니다). 어떤 비율로 지우더라도 만료된(7일 이상 액세스되지 않은) 등록만 삭제되고, 만료되지 않은 이미지는 남습니다.
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|검색 이미지의 로컬 캐시를 모두 삭제합니다. 이전 메시지의 이미지는 다시 불러올 수 없습니다. 이 작업은 되돌릴 수 없습니다.
    消去する|비우기
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ 이미지 캐시를 비웠습니다: 이미지 {0}장, 등록 {1}건, {2} 확보
    消去できる画像はありません|지울 수 있는 이미지가 없습니다
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ 이미지 캐시를 비우지 못했습니다 (HTTP {0})
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ 일부 파일을 삭제하지 못했습니다 ({0}개)
`);
I18N.add('ru', `
    キャッシュ|Кэш
    画像キャッシュ|Кэш изображений
    画像キャッシュを消去|Очистить кэш изображений
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|Очистить по доле только просроченные ссылки на изображения (без обращений 7 и более дней). Изображения с действующим сроком остаются. Очищенные короткие ссылки сразу перестают работать, изображения больше не загрузятся. Сами файлы изображений локально не сохраняются.
    割合（1〜100）|Доля (1–100)
    割合で消去|Очистить по доле
    割合は 1〜100 の整数で入力してください|Введите целое число от 1 до 100
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ Просроченный кэш изображений очищен: {0}% → удалено просроченных записей {1}/{2}
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|Для изображений из результатов поиска хранится только реестр «короткий хэш ↔ исходный URL»; сами файлы изображений локально не сохраняются. Автоматически ничего не удаляется (записи исчезают только при нажатии кнопки ниже). При любом выбранном проценте удаляются только просроченные записи (без обращений 7 и более дней), непросроченные изображения остаются.
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|Весь локальный кэш изображений поиска будет удалён. Изображения в прошлых сообщениях больше не загрузятся. Действие необратимо.
    消去する|Очистить
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ Кэш изображений очищен: изображений {0}, записей {1}, освобождено {2}
    消去できる画像はありません|Нет изображений для очистки
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ Не удалось очистить кэш изображений (HTTP {0})
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ Не удалось удалить часть файлов ({0})
`);
I18N.add('fr', `
    キャッシュ|Cache
    画像キャッシュ|Cache d’images
    画像キャッシュを消去|Vider le cache d’images
    期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。|Vider un pourcentage uniquement des liens d’images expirés (aucun accès depuis 7 jours ou plus). Les images encore valides sont conservées. Les liens courts vidés cessent immédiatement de fonctionner et ces images ne se rechargent plus. Les fichiers image ne sont pas enregistrés localement.
    割合（1〜100）|Pourcentage (1–100)
    割合で消去|Vider par pourcentage
    割合は 1〜100 の整数で入力してください|Saisissez un entier entre 1 et 100
    ✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除|✅ Cache d’images expiré vidé : {0}% → {1}/{2} entrées expirées supprimées
    検索結果の画像は「短縮ハッシュ ↔ 元の URL」の登録表だけを保存し、画像そのものはローカルに保存しません。自動では消えません（下のボタンを押したときだけ消えます）。割合を選んで消去しても、消えるのは期限切れ（7 日以上アクセスがない）の登録だけで、期限内の画像は残ります。|Les images des résultats de recherche ne conservent qu’un registre « hash court ↔ URL d’origine » ; les fichiers image ne sont pas enregistrés localement. Rien n’est supprimé automatiquement (les entrées disparaissent seulement quand vous appuyez sur un bouton ci-dessous). Quel que soit le pourcentage choisi, seules les entrées expirées (aucun accès depuis 7 jours ou plus) sont supprimées ; les images encore valides restent.
    検索画像のローカルキャッシュをすべて削除します。過去のメッセージに残っている画像は再読み込みできなくなります。この操作は取り消せません。|Tout le cache local des images de recherche sera supprimé. Les images des messages passés ne se rechargeront plus. Cette action est irréversible.
    消去する|Vider
    ✅ 画像キャッシュを消去しました：画像 {0} 枚、登録 {1} 件、{2} 解放|✅ Cache d’images vidé : {0} images, {1} entrées d’index, {2} libérés
    消去できる画像はありません|Aucune image à nettoyer
    ⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）|⚠️ Impossible de vider le cache d’images (HTTP {0})
    ⚠️ 一部のファイルを削除できませんでした（{0} 件）|⚠️ Certains fichiers n’ont pas pu être supprimés ({0})
`);
