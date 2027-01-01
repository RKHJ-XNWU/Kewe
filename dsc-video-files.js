(function () {
    'use strict';

    var COPY = {
        zh: { title:'视频理解文件管理', eyebrow:'Ark · TOS', refresh:'刷新', close:'关闭', loading:'正在查询方舟文件状态…',
            purgeNotice:'永久删除仅以 Ark API 返回 deleted=true 为确认；该接口文档未说明会同时删除 ark_processed/ 下的 TOS 衍生对象。',
            empty:'暂无视频理解衍生文件', count:'共 {0} 项', source:'原始视频', derived:'预处理产物', status:'状态',
            delete:'删除记录', purge:'删除 Ark 文件', deleting:'删除中…', confirmDelete:'只删除本地管理记录，不删除方舟或 TOS 文件？',
            confirmPurge:'将不可恢复地删除 Ark 上传文件。该接口只确认 Ark 文件删除，不确认 TOS 衍生产物删除。继续？', successDelete:'管理记录已删除',
            successPurge:'Ark 已确认上传文件删除', successAbsent:'Ark 中已无此文件，已清理本地记录', failed:'操作失败', unknown:'未知', active:'已就绪',
            processing:'处理中', failedStatus:'失败', queryFailed:'查询失败', notFound:'方舟列表中未找到', missingHint:'方舟中已不存在此文件，可能已过期、已删除，或属于其他项目/Key。', recordOnly:'仅本地记录', noKey:'请先配置方舟 Ark API Key',
            model:'预处理模型', fps:'抽帧', created:'创建时间', listFallback:'Ark 列表接口不可用，当前显示本地登记数据。',
            registryEmpty:'本地登记表没有文件记录；TOS 衍生目录：', tosFolder:'TOS 对象目录',
            tosHelp:'Ark File 列表不会枚举 TOS 对象。查询凭据需要 ListBucket 权限并会加密保存在当前账号数据中；删除优先使用 Termux .env 中的 TOS_ACCESS_KEY/TOS_SECRET_KEY（可选 TOS_SESSION_TOKEN），且需要 ListBucket 和 DeleteObject 权限。',
            tosBucketLabel:'TOS Bucket', tosPrefixLabel:'视频对象前缀（父目录）',
            tosRootPreview:'当前 Ark 衍生目录', tosPathHelp:'修改 Bucket 或父目录会影响后续视频上传、TOS 目录枚举与删除；不会迁移已有对象。ark_processed/ 是 Ark 固定的衍生目录名，会自动追加。',
            tosPathSaved:'TOS 目录设置已保存', tosCredentialPair:'AccessKey 与 SecretKey 必须同时填写；不修改凭据时两项均留空。',
            tosBucketInvalid:'TOS Bucket 名称无效（需为 3–63 位小写字母、数字、点或连字符）。', tosPrefixInvalid:'TOS 前缀不能以 / 开头，也不能包含反斜杠、控制字符、. 或 .. 路径片段。',
            tosFolderNoDelete:'这是从 TOS 目录发现的对象。彻底删除会递归删除该目录下的全部 TOS 对象，不会删除原始视频或 Ark 文件记录。',
            tosDelete:'彻底删除 TOS 目录', confirmTosDelete:'不可恢复地删除 TOS 目录及其中的全部对象？仅删除 ark_processed/{0}/，不会删除原始视频或 Ark 文件记录。',
            successTosDelete:'TOS 目录已彻底删除：{0} 个对象', successTosAlreadyAbsent:'该 TOS 目录中没有剩余对象。',
            tosConfigure:'设置 TOS 目录与凭据', tosChange:'修改 TOS 目录与凭据', tosCollapse:'收起设置',
            tosSave:'保存设置并刷新', tosConfigured:'TOS 对象枚举凭据已配置。', tosMissing:'未配置 TOS List 凭据，因此只能显示本地记录，无法发现没有本地登记的旧 TOS 文件夹。',
            tosTokenLabel:'TOS Security Token（STS 临时凭据必填；长期密钥留空）',
            tosError:'TOS 对象目录查询失败。', tosSaved:'TOS 查询凭据已加密保存', tosSaving:'正在保存…' },
        ja: { title:'動画理解ファイル管理', eyebrow:'Ark · TOS', refresh:'更新', close:'閉じる', loading:'Ark ファイル状態を照会中…',
            purgeNotice:'完全削除は Ark API の deleted=true 応答を確認します。この API 文書では ark_processed/ 内の TOS 派生オブジェクトも削除されるとは確認できません。',
            empty:'動画理解の派生ファイルはありません', count:'合計 {0} 件', source:'元の動画', derived:'前処理生成物', status:'ステータス',
            delete:'記録を削除', purge:'Ark ファイルを削除', deleting:'削除中…', confirmDelete:'方舟や TOS のファイルを削除せず、ローカル管理記録だけを削除しますか？',
            confirmPurge:'Ark のアップロードファイルを復元できない形で削除します。この API は TOS 派生物の削除を確認しません。続行しますか？', successDelete:'管理記録を削除しました',
            successPurge:'Ark がアップロードファイルの削除を確認しました', successAbsent:'Ark にファイルが存在しなかったため、ローカル記録を削除しました', failed:'操作に失敗しました', unknown:'不明', active:'準備完了',
            processing:'処理中', failedStatus:'失敗', queryFailed:'照会失敗', notFound:'Ark の一覧にありません', recordOnly:'ローカル記録のみ', noKey:'先に Ark API Key を設定してください',
            missingHint:'Ark にこのファイルはありません。期限切れ、削除済み、または別のプロジェクト/キーに属する可能性があります。',
            model:'前処理モデル', fps:'フレーム抽出', created:'作成日時', listFallback:'Ark 一覧 API を利用できないため、ローカル登録データを表示しています。',
            registryEmpty:'ローカル登録が空です。TOS 派生ディレクトリ：', tosFolder:'TOS オブジェクト', tosHelp:'Ark File 一覧では TOS オブジェクトを列挙できません。過去の ark_processed/ フォルダーを検索するには、Bucket の読み取り専用 List 権限を持つ TOS AccessKey/SecretKey を設定してください。現在のアカウントデータに暗号化して保存します。',
            tosBucketLabel:'TOS Bucket', tosPrefixLabel:'動画オブジェクトの親プレフィックス',
            tosRootPreview:'現在の Ark 派生ディレクトリ', tosPathHelp:'Bucket または親プレフィックスを変更すると、今後の動画アップロード、TOS ディレクトリ一覧、削除の対象に反映されます。既存オブジェクトは移動されません。固定名 ark_processed/ は自動で追加されます。',
            tosPathSaved:'TOS ディレクトリ設定を保存しました', tosCredentialPair:'AccessKey と SecretKey は両方入力してください。認証情報を変更しない場合は両方空欄にします。',
            tosBucketInvalid:'TOS Bucket 名は小文字英数字、ピリオド、ハイフンの 3～63 文字で指定してください。', tosPrefixInvalid:'TOS プレフィックスは / で始められず、バックスラッシュ、制御文字、. または .. のパス要素を含められません。',
            tosFolderNoDelete:'TOS で見つかったオブジェクトです。完全削除するとこのフォルダー内の TOS オブジェクトをすべて削除します。元動画や Ark ファイル記録は削除しません。',
            tosDelete:'TOS フォルダーを完全削除', confirmTosDelete:'TOS フォルダーとその中のすべてのオブジェクトを復元できない形で削除しますか？ark_processed/{0}/ のみが対象で、元動画や Ark ファイル記録は削除しません。',
            successTosDelete:'TOS フォルダーを完全削除しました：{0} オブジェクト', successTosAlreadyAbsent:'この TOS フォルダーにオブジェクトは残っていません。',
            tosConfigure:'TOS ディレクトリと認証情報を設定', tosChange:'TOS ディレクトリと認証情報を変更', tosCollapse:'設定を閉じる',
            tosSave:'設定を保存して更新', tosConfigured:'TOS オブジェクト検索用認証情報が設定済みです。', tosMissing:'TOS List 認証情報がないため、ローカル記録のみ表示します。',
            tosTokenLabel:'TOS Security Token（STS の場合は入力）',
            tosError:'TOS オブジェクト一覧の取得に失敗しました。', tosSaved:'TOS 認証情報を暗号化して保存しました', tosSaving:'保存中…' },
        en: { title:'Video understanding files', eyebrow:'Ark · TOS', refresh:'Refresh', close:'Close', loading:'Checking Ark file status…',
            purgeNotice:'Permanent delete is confirmed only when Ark returns deleted=true. The API docs do not confirm deletion of TOS derivatives under ark_processed/.',
            empty:'No video understanding derived files', count:'{0} items', source:'Source video', derived:'Preprocessed output', status:'Status',
            delete:'Remove record', purge:'Delete Ark file', deleting:'Deleting…', confirmDelete:'Remove only the local record without deleting the Ark or TOS file?',
            confirmPurge:'Permanently delete the uploaded Ark file? This API confirms only the Ark file deletion, not TOS derivatives. This cannot be undone.', successDelete:'Management record removed',
            successPurge:'Ark confirmed the uploaded file was deleted', successAbsent:'The file was already absent from Ark; its local record was removed', failed:'Operation failed', unknown:'Unknown', active:'Ready',
            processing:'Processing', failedStatus:'Failed', queryFailed:'Query failed', notFound:'Not found in Ark listing', recordOnly:'Local record only', noKey:'Configure the Ark API Key first',
            missingHint:'This file is absent from Ark. It may have expired, been deleted, or belong to another project/key.',
            model:'Preprocess model', fps:'Sampling', created:'Created', listFallback:'Ark listing is unavailable; showing local records.',
            registryEmpty:'The local registry is empty. TOS derived folder: ', tosFolder:'TOS folder',
            tosHelp:'Ark Files listing does not enumerate TOS objects. Listing credentials are encrypted in this account and need ListBucket access. Deletion prefers TOS_ACCESS_KEY/TOS_SECRET_KEY (optional TOS_SESSION_TOKEN) from the Termux .env file and requires both ListBucket and DeleteObject access.',
            tosBucketLabel:'TOS Bucket', tosPrefixLabel:'Video object parent prefix',
            tosRootPreview:'Current Ark derived directory', tosPathHelp:'Changing the bucket or parent prefix affects future video uploads, TOS folder listing, and deletion; existing objects are not moved. The fixed ark_processed/ derived-folder name is appended automatically.',
            tosPathSaved:'TOS directory settings saved', tosCredentialPair:'Enter both AccessKey and SecretKey, or leave both blank to keep the current credentials.',
            tosBucketInvalid:'Invalid TOS Bucket name (use 3–63 lowercase letters, digits, dots, or hyphens).', tosPrefixInvalid:'The TOS prefix cannot start with / or contain backslashes, control characters, or . or .. path segments.',
            tosFolderNoDelete:'Discovered in TOS. Permanent deletion recursively removes every object in this folder, but does not delete the source video or Ark file record.',
            tosDelete:'Permanently delete TOS folder', confirmTosDelete:'Permanently delete this TOS folder and every object inside it? Only ark_processed/{0}/ is targeted; the source video and Ark file record are not deleted.',
            successTosDelete:'TOS folder permanently deleted: {0} objects', successTosAlreadyAbsent:'No objects remain in this TOS folder.',
            tosConfigure:'Configure TOS directory and credentials', tosChange:'Edit TOS directory and credentials', tosCollapse:'Hide settings',
            tosSave:'Save settings and refresh', tosConfigured:'TOS object listing credentials are configured.', tosMissing:'TOS List credentials are missing; only local records can be shown.',
            tosTokenLabel:'TOS Security Token (required for temporary credentials)',
            tosError:'TOS object listing failed.', tosSaved:'TOS listing credentials saved encrypted', tosSaving:'Saving…' },
        fr: { title:'Fichiers de compréhension vidéo', eyebrow:'Ark · TOS', refresh:'Actualiser', close:'Fermer', loading:'Vérification du statut des fichiers Ark…',
            purgeNotice:'La suppression définitive est confirmée uniquement par deleted=true renvoyé par Ark. La documentation ne confirme pas la suppression des objets TOS dérivés sous ark_processed/.',
            empty:'Aucun fichier dérivé de compréhension vidéo', count:'{0} éléments', source:'Vidéo source', derived:'Résultat prétraité', status:'Statut',
            delete:'Supprimer l’enregistrement', purge:'Supprimer le fichier Ark', deleting:'Suppression…', confirmDelete:'Supprimer uniquement l’enregistrement local, sans supprimer le fichier Ark ou TOS ?',
            confirmPurge:'Supprimer définitivement le fichier Ark envoyé ? Cette API confirme la suppression du fichier Ark, pas celle des dérivés TOS. Action irréversible.', successDelete:'Enregistrement supprimé',
            successPurge:'Ark a confirmé la suppression du fichier envoyé', successAbsent:'Le fichier était déjà absent d’Ark ; son enregistrement local a été supprimé', failed:'Échec de l’opération', unknown:'Inconnu', active:'Prêt',
            processing:'Traitement', failedStatus:'Échec', queryFailed:'Échec de la requête', notFound:'Absent de la liste Ark', recordOnly:'Enregistrement local uniquement', noKey:'Configurez d’abord la clé API Ark',
            missingHint:'Ce fichier est absent d’Ark. Il a peut-être expiré, été supprimé ou appartient à un autre projet/une autre clé.',
            model:'Modèle de prétraitement', fps:'Échantillonnage', created:'Créé', listFallback:'La liste Ark est indisponible ; affichage des enregistrements locaux.',
            registryEmpty:'Le registre local est vide. Dossier TOS dérivé : ', tosFolder:'Dossier TOS', tosHelp:'La liste Ark ne répertorie pas les objets TOS. Pour découvrir les anciens dossiers ark_processed/, configurez une paire TOS AccessKey/SecretKey avec un accès List en lecture seule au bucket. Les identifiants sont chiffrés dans les données du compte.',
            tosBucketLabel:'Bucket TOS', tosPrefixLabel:'Préfixe parent des vidéos',
            tosRootPreview:'Dossier dérivé Ark actuel', tosPathHelp:'Le Bucket et le préfixe parent définissent les futurs téléversements vidéo, l’énumération des dossiers TOS et leur suppression ; les objets existants ne sont pas déplacés. Le nom fixe ark_processed/ est ajouté automatiquement.',
            tosPathSaved:'Configuration du dossier TOS enregistrée', tosCredentialPair:'Saisissez AccessKey et SecretKey ensemble, ou laissez les deux vides pour conserver les identifiants actuels.',
            tosBucketInvalid:'Nom de Bucket TOS invalide (3 à 63 caractères minuscules, chiffres, points ou traits d’union).', tosPrefixInvalid:'Le préfixe TOS ne peut pas commencer par / ni contenir de barre oblique inversée, de caractère de contrôle ou de segment . ou ..',
            tosFolderNoDelete:'Découvert dans TOS. La suppression définitive retire récursivement tous les objets de ce dossier, sans supprimer la vidéo source ni l’enregistrement Ark.',
            tosDelete:'Supprimer définitivement le dossier TOS', confirmTosDelete:'Supprimer définitivement ce dossier TOS et tous ses objets ? Seul ark_processed/{0}/ sera ciblé ; la vidéo source et l’enregistrement Ark seront conservés.',
            successTosDelete:'Dossier TOS supprimé : {0} objets', successTosAlreadyAbsent:'Aucun objet ne reste dans ce dossier TOS.',
            tosConfigure:'Configurer le dossier et les identifiants TOS', tosChange:'Modifier le dossier et les identifiants TOS', tosCollapse:'Masquer les paramètres',
            tosSave:'Enregistrer et actualiser', tosConfigured:'Les identifiants de liste TOS sont configurés.', tosMissing:'Identifiants TOS List manquants ; seuls les enregistrements locaux sont visibles.',
            tosTokenLabel:'TOS Security Token (requis pour les identifiants temporaires)',
            tosError:'Échec de la liste des objets TOS.', tosSaved:'Identifiants TOS enregistrés de manière chiffrée', tosSaving:'Enregistrement…' },
        ru: { title:'Файлы анализа видео', eyebrow:'Ark · TOS', refresh:'Обновить', close:'Закрыть', loading:'Проверка статусов файлов Ark…',
            purgeNotice:'Удаление подтверждается только ответом Ark deleted=true. Документация API не подтверждает удаление производных объектов TOS в ark_processed/.',
            empty:'Нет производных файлов анализа видео', count:'Всего: {0}', source:'Исходное видео', derived:'Результат предобработки', status:'Статус',
            delete:'Удалить запись', purge:'Удалить файл Ark', deleting:'Удаление…', confirmDelete:'Удалить только локальную запись, не удаляя файл Ark или TOS?',
            confirmPurge:'Безвозвратно удалить загруженный файл Ark? API подтверждает только удаление файла Ark, но не производных объектов TOS. Продолжить?', successDelete:'Запись управления удалена',
            successPurge:'Ark подтвердил удаление загруженного файла', successAbsent:'Файла уже нет в Ark; локальная запись удалена', failed:'Операция не выполнена', unknown:'Неизвестно', active:'Готово',
            processing:'Обработка', failedStatus:'Ошибка', queryFailed:'Ошибка запроса', notFound:'Нет в списке Ark', recordOnly:'Только локальная запись', noKey:'Сначала настройте ключ API Ark',
            missingHint:'Файл отсутствует в Ark. Возможно, срок хранения истёк, файл удалён или он относится к другому проекту/ключу.',
            model:'Модель предобработки', fps:'Частота кадров', created:'Создано', listFallback:'Список Ark недоступен; показаны локальные записи.',
            registryEmpty:'Локальный реестр пуст. Производный каталог TOS: ', tosFolder:'Каталог TOS', tosHelp:'Список Ark не перечисляет объекты TOS. Чтобы найти старые папки ark_processed/, настройте TOS AccessKey/SecretKey с правом List только для чтения этого Bucket. Ключи будут сохранены в данных аккаунта в зашифрованном виде.',
            tosBucketLabel:'Bucket TOS', tosPrefixLabel:'Родительский префикс видеообъектов',
            tosRootPreview:'Текущий производный каталог Ark', tosPathHelp:'Bucket и родительский префикс используются для будущей загрузки видео, просмотра каталогов TOS и удаления; существующие объекты не перемещаются. Фиксированный суффикс ark_processed/ добавляется автоматически.',
            tosPathSaved:'Настройки каталога TOS сохранены', tosCredentialPair:'Укажите AccessKey и SecretKey вместе либо оставьте оба поля пустыми, чтобы сохранить текущие ключи.',
            tosBucketInvalid:'Недопустимое имя Bucket TOS (3–63 символа: строчные латинские буквы, цифры, точки или дефисы).', tosPrefixInvalid:'Префикс TOS не может начинаться с / и содержать обратную косую черту, управляющие символы или сегменты . и ..',
            tosFolderNoDelete:'Объект найден в TOS. Полное удаление рекурсивно удалит все объекты в этой папке, но не исходное видео и не запись Ark.',
            tosDelete:'Полностью удалить папку TOS', confirmTosDelete:'Безвозвратно удалить папку TOS и все объекты в ней? Удаляется только ark_processed/{0}/; исходное видео и запись Ark сохраняются.',
            successTosDelete:'Папка TOS полностью удалена: объектов — {0}', successTosAlreadyAbsent:'В этой папке TOS объектов не осталось.',
            tosConfigure:'Настроить каталог и ключи TOS', tosChange:'Изменить каталог и ключи TOS', tosCollapse:'Скрыть настройки',
            tosSave:'Сохранить и обновить', tosConfigured:'Ключи для списка TOS настроены.', tosMissing:'Нет ключей TOS List; доступны только локальные записи.',
            tosTokenLabel:'TOS Security Token (для временных ключей)',
            tosError:'Не удалось получить список объектов TOS.', tosSaved:'Ключи TOS сохранены в зашифрованном виде', tosSaving:'Сохранение…' },
        ko: { title:'동영상 이해 파일 관리', eyebrow:'Ark · TOS', refresh:'새로고침', close:'닫기', loading:'Ark 파일 상태를 조회하는 중…',
            purgeNotice:'영구 삭제는 Ark 응답의 deleted=true로만 확인됩니다. API 문서에는 ark_processed/의 TOS 파생 객체 삭제 여부가 명시되어 있지 않습니다.',
            empty:'동영상 이해 파생 파일이 없습니다', count:'총 {0}개', source:'원본 동영상', derived:'전처리 결과', status:'상태',
            delete:'기록 삭제', purge:'Ark 파일 삭제', deleting:'삭제 중…', confirmDelete:'Ark 또는 TOS 파일은 유지하고 로컬 관리 기록만 삭제할까요?',
            confirmPurge:'업로드한 Ark 파일을 복구할 수 없게 삭제할까요? 이 API는 TOS 파생 객체의 삭제를 확인하지 않습니다.', successDelete:'관리 기록이 삭제되었습니다',
            successPurge:'Ark가 업로드 파일 삭제를 확인했습니다', successAbsent:'Ark에 파일이 이미 없어 로컬 기록을 삭제했습니다', failed:'작업 실패', unknown:'알 수 없음', active:'준비됨',
            processing:'처리 중', failedStatus:'실패', queryFailed:'조회 실패', notFound:'Ark 목록에서 찾을 수 없음', recordOnly:'로컬 기록만', noKey:'먼저 Ark API Key를 설정하세요',
            missingHint:'Ark에 파일이 없습니다. 만료되었거나 삭제되었거나 다른 프로젝트/키에 속할 수 있습니다.',
            model:'전처리 모델', fps:'프레임 추출', created:'생성 시간', listFallback:'Ark 목록을 사용할 수 없어 로컬 기록을 표시합니다.',
            registryEmpty:'로컬 등록 기록이 없습니다. TOS 파생 폴더: ', tosFolder:'TOS 폴더', tosHelp:'Ark 파일 목록은 TOS 개체를 나열하지 않습니다. 기존 ark_processed/ 폴더를 검색하려면 이 버킷에 대한 읽기 전용 List 권한이 있는 TOS AccessKey/SecretKey를 설정하세요. 현재 계정 데이터에 암호화해 저장합니다.',
            tosBucketLabel:'TOS Bucket', tosPrefixLabel:'동영상 객체 상위 접두사',
            tosRootPreview:'현재 Ark 파생 폴더', tosPathHelp:'Bucket과 상위 접두사는 이후 동영상 업로드, TOS 폴더 조회 및 삭제에 적용되며 기존 객체는 이동되지 않습니다. 고정 파생 폴더명 ark_processed/가 자동으로 추가됩니다.',
            tosPathSaved:'TOS 폴더 설정을 저장했습니다', tosCredentialPair:'AccessKey와 SecretKey를 함께 입력하거나 현재 자격 증명을 유지하려면 둘 다 비워 두세요.',
            tosBucketInvalid:'TOS Bucket 이름은 소문자, 숫자, 점, 하이픈으로 된 3~63자여야 합니다.', tosPrefixInvalid:'TOS 접두사는 /로 시작할 수 없으며 백슬래시, 제어 문자, . 또는 .. 경로 구간을 포함할 수 없습니다.',
            tosFolderNoDelete:'TOS에서 발견된 객체입니다. 완전히 삭제하면 이 폴더의 모든 TOS 객체를 재귀적으로 삭제하며 원본 동영상과 Ark 파일 기록은 삭제하지 않습니다.',
            tosDelete:'TOS 폴더 완전 삭제', confirmTosDelete:'TOS 폴더와 내부의 모든 객체를 복구할 수 없게 삭제할까요? ark_processed/{0}/만 대상이며 원본 동영상과 Ark 파일 기록은 유지됩니다.',
            successTosDelete:'TOS 폴더 완전 삭제 완료: 객체 {0}개', successTosAlreadyAbsent:'이 TOS 폴더에 남은 객체가 없습니다.',
            tosConfigure:'TOS 폴더와 키 설정', tosChange:'TOS 폴더와 키 변경', tosCollapse:'설정 숨기기',
            tosSave:'저장하고 새로고침', tosConfigured:'TOS 목록 조회 키가 설정되었습니다.', tosMissing:'TOS List 키가 없어 로컬 기록만 표시할 수 있습니다.',
            tosTokenLabel:'TOS Security Token (임시 자격 증명에 필요)',
            tosError:'TOS 개체 목록을 조회하지 못했습니다.', tosSaved:'TOS 조회 키를 암호화해 저장했습니다', tosSaving:'저장 중…' }
    };

    var lang = 'zh';
    function currentLang() {
        try {
            var c = window.I18N && typeof window.I18N.getLang === 'function'
                ? window.I18N.getLang()
                : document.documentElement.lang;
            c = String(c || 'zh').toLowerCase();
            if (c.indexOf('zh') === 0) return 'zh';
            if (c.indexOf('ja') === 0) return 'ja';
            if (c.indexOf('ko') === 0) return 'ko';
            if (c.indexOf('ru') === 0) return 'ru';
            if (c.indexOf('fr') === 0) return 'fr';
            return 'en';
        } catch (_) { return 'zh'; }
    }
    function c(k) { return COPY[lang][k] || COPY.en[k] || k; }
    function fmt(s, v) { return s.replace('{0}', String(v)); }

    function showToast(text, isError) {
        if (typeof window.dscToast === 'function') window.dscToast(text, isError ? 'error' : 'ok');
        else alert(text);
    }

    function escapeHtml(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
            return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"}[ch];
        });
    }

    var overlay, listEl, emptyEl, summaryEl, noticeEl, tosForm, tosToggle;
    var tosBucketInput, tosPrefixInput, tosRootPreviewEl;
    var tosConfigured = false;
    function updateTosToggle() {
        tosToggle.textContent = tosForm.hidden
            ? c(tosConfigured ? 'tosChange' : 'tosConfigure')
            : c('tosCollapse');
        tosToggle.setAttribute('aria-expanded', String(!tosForm.hidden));
    }

    function open() {
        lang = currentLang();
        overlay.hidden = false;
        document.body.classList.add('dsc-video-files-open');
        document.getElementById('dscVideoFilesTitle').textContent = c('title');
        document.querySelector('.dsc-video-files-eyebrow').textContent = c('eyebrow');
        document.getElementById('dscVideoFilesRefresh').textContent = c('refresh');
        document.getElementById('dscVideoFilesClose').setAttribute('aria-label', c('close'));
        noticeEl.textContent = c('purgeNotice');
        document.getElementById('dscVideoFilesTosHelp').textContent = c('tosHelp');
        document.querySelector('label[for="dscVideoFilesTosBucket"]').textContent = c('tosBucketLabel');
        document.querySelector('label[for="dscVideoFilesTosPrefix"]').textContent = c('tosPrefixLabel');
        document.getElementById('dscVideoFilesTosPathHelp').textContent = c('tosPathHelp');
        document.getElementById('dscVideoFilesTosRootLabel').textContent = c('tosRootPreview');
        document.getElementById('dscVideoFilesTosSave').textContent = c('tosSave');
        document.querySelector('label[for="dscVideoFilesTosSessionToken"]').textContent = c('tosTokenLabel');
        updateTosToggle();
        refresh();
    }
    function close() {
        overlay.hidden = true;
        document.body.classList.remove('dsc-video-files-open');
    }

    function statusText(status) {
        var s = String(status || 'unknown').toLowerCase();
        if (s === 'active' || s === 'processed') return c('active');
        if (s === 'processing' || s === 'pending' || s === 'uploading') return c('processing');
        if (s === 'failed' || s === 'error') return c('failedStatus');
        if (s === 'query_failed') return c('queryFailed');
        if (s === 'local_record') return c('recordOnly');
        if (s === 'tos_folder') return c('tosFolder');
        if (s === 'not_found') return c('notFound');
        return c('unknown');
    }
    function statusClass(status) {
        var s = String(status || '').toLowerCase();
        if (s === 'active' || s === 'processed') return 'ready';
        if (s === 'processing' || s === 'pending' || s === 'uploading') return 'processing';
        if (s === 'failed' || s === 'error' || s === 'query_failed') return 'failed';
        if (s === 'not_found') return 'unknown';
        return 'unknown';
    }

    function formatDate(ms) {
        if (!ms) return '-';
        try { return new Date(Number(ms)).toLocaleString(); } catch (_) { return '-'; }
    }

    function updateTosRootPreview() {
        var bucket = tosBucketInput.value.trim() || '<bucket>';
        var prefix = tosPrefixInput.value.trim().replace(/^\/+|\/+$/g, '');
        tosRootPreviewEl.textContent = 'tos://' + bucket + '/' +
            (prefix ? prefix + '/' : '') + 'ark_processed/';
    }

    function render(items, listingFallback, registryEmpty, derivedRootUri, data) {
        listEl.innerHTML = '';
        tosBucketInput.value = String(data.tosBucket || '');
        tosPrefixInput.value = String(data.tosPrefix || 'UnderStand_Video/');
        updateTosRootPreview();
        tosConfigured = !!(data && data.tosListingConfigured);
        updateTosToggle();
        summaryEl.textContent = fmt(c('count'), items.length);
        if (listingFallback || items.some(function (item) { return item.listingFallback; })) {
            summaryEl.textContent += ' · ' + c('listFallback');
        }
        if (data && data.tosListingConfigured && !data.tosListingError) {
            summaryEl.textContent += ' ' + c('tosConfigured');
        } else if (data && !data.tosListingConfigured && data.tosListingError) {
            summaryEl.textContent += ' ' + c('tosMissing');
        }
        if (data && data.tosListingConfigured && data.tosListingError) {
            summaryEl.textContent += ' ' + c('tosError');
        }
        emptyEl.hidden = items.length !== 0;
        emptyEl.textContent = registryEmpty
            ? c('registryEmpty') + String(derivedRootUri || '')
            : c('empty');
        if (!items.length) return;

        items.forEach(function (item) {
            var card = document.createElement('article');
            card.className = 'dsc-video-files-card';
            var status = String(item.status || 'unknown');
            var fileName = item.fileName || item.fileId;
            card.innerHTML =
                '<div class="dsc-video-files-card-head">' +
                    '<div class="dsc-video-files-name">' +
                        '<strong>' + escapeHtml(fileName) + '</strong>' +
                        '<code>' + escapeHtml(item.fileId) + '</code>' +
                    '</div>' +
                    '<span class="dsc-video-files-status ' + statusClass(status) + '">' +
                        escapeHtml(statusText(status)) +
                    '</span>' +
                '</div>' +
                '<div class="dsc-video-files-grid">' +
                    '<div><span>' + escapeHtml(c('model')) + '</span><b>' + escapeHtml(item.model || '-') + '</b></div>' +
                    '<div><span>' + escapeHtml(c('fps')) + '</span><b>' + escapeHtml(item.fps ? item.fps + ' FPS' : '-') + '</b></div>' +
                    '<div><span>' + escapeHtml(c('created')) + '</span><b>' + escapeHtml(formatDate(item.createdAt)) + '</b></div>' +
                '</div>' +
                '<div class="dsc-video-files-uri"><span>' + escapeHtml(c('source')) + '</span><code>' +
                    escapeHtml(item.sourceUri || c('recordOnly')) + '</code></div>' +
                '<div class="dsc-video-files-uri"><span>' + escapeHtml(c('derived')) + '</span><code>' +
                    escapeHtml(item.derivedUri || c('recordOnly')) + '</code></div>' +
                (item.missing || item.error ? '<div class="dsc-video-files-error">' +
                    escapeHtml(item.missing ? c('missingHint') : c('queryFailed')) + '</div>' : '') +
                (item.tosDiscovered || item.tosDerivedExists
                    ? '<div class="dsc-video-files-error">' + escapeHtml(c('tosFolderNoDelete')) + '</div>'
                    : '') +
                '<div class="dsc-video-files-card-actions">' +
                    (item.tosDiscovered ? '' :
                        '<button type="button" class="dsc-video-files-delete" data-delete="' +
                            escapeHtml(item.fileId) + '">' + escapeHtml(c('delete')) + '</button>' +
                        '<button type="button" class="dsc-video-files-purge" data-purge="' +
                            escapeHtml(item.fileId) + '">' + escapeHtml(c('purge')) + '</button>') +
                    (item.tosDiscovered || item.tosDerivedExists
                        ? '<button type="button" class="dsc-video-files-purge" data-delete-tos="' +
                            escapeHtml(item.fileId) + '">' + escapeHtml(c('tosDelete')) + '</button>'
                        : '') +
                '</div>';
            listEl.appendChild(card);
        });
    }

    async function refresh() {
        lang = currentLang();
        summaryEl.textContent = c('loading');
        emptyEl.hidden = true;
        listEl.innerHTML = '';
        try {
            var res = await fetch('/api/doubao/video/files', {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {'Accept':'application/json'}
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || c('failed'));
            render(
                Array.isArray(data.items) ? data.items : [],
                data.listingFallback === true,
                data.registryEmpty === true,
                data.derivedRootUri,
                data
            );
        } catch (e) {
            summaryEl.textContent = c('failed');
            emptyEl.hidden = false;
            emptyEl.textContent = c('failed');
        }
    }

    async function saveTosCredentials(event) {
        event.preventDefault();
        var accessKey = document.getElementById('dscVideoFilesTosAccessKey').value.trim();
        var secretKey = document.getElementById('dscVideoFilesTosSecretKey').value.trim();
        var sessionToken = document.getElementById('dscVideoFilesTosSessionToken').value.trim();
        var bucket = tosBucketInput.value.trim();
        var prefix = tosPrefixInput.value.trim();
        var button = document.getElementById('dscVideoFilesTosSave');
        if (bucket && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
            showToast(c('tosBucketInvalid'), true);
            return;
        }
        if (prefix.startsWith('/') || prefix.indexOf('\\') !== -1 ||
            /[\x00-\x1f\x7f]/.test(prefix) ||
            prefix.split('/').some(function (part) { return part === '.' || part === '..'; })) {
            showToast(c('tosPrefixInvalid'), true);
            return;
        }
        if (!!accessKey !== !!secretKey) {
            showToast(c('tosCredentialPair'), true);
            return;
        }
        button.disabled = true;
        button.textContent = c('tosSaving');
        try {
            var res = await fetch('/api/doubao/video/files', {
                method: 'PUT',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {'Content-Type':'application/json','Accept':'application/json'},
                body: JSON.stringify(Object.assign({
                    tosBucket:bucket,
                    tosPrefix:prefix
                }, accessKey ? {
                    tosAccessKey:accessKey,
                    tosSecretKey:secretKey,
                    tosSessionToken:sessionToken
                } : {}))
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || c('failed'));
            document.getElementById('dscVideoFilesTosAccessKey').value = '';
            document.getElementById('dscVideoFilesTosSecretKey').value = '';
            document.getElementById('dscVideoFilesTosSessionToken').value = '';
            showToast(c('tosPathSaved'), false);
            tosForm.hidden = true;
            updateTosToggle();
            await refresh();
        } catch (e) {
            showToast(e.message || c('failed'), true);
        } finally {
            button.disabled = false;
            button.textContent = c('tosSave');
        }
    }

    async function removeFile(fileId, purge, button) {
        var confirmed = purge ? c('confirmPurge') : c('confirmDelete');
        if (!window.confirm(confirmed)) return;
        var old = button.textContent;
        button.disabled = true;
        button.textContent = c('deleting');
        try {
            var res = await fetch('/api/doubao/video/files', {
                method: 'DELETE',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {'Content-Type':'application/json','Accept':'application/json'},
                body: JSON.stringify({fileId:fileId, purge:!!purge})
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || c('failed'));
            var message = purge
                ? (data.status === 'already_absent' ? c('successAbsent') : c('successPurge'))
                : c('successDelete');
            showToast(message, false);
            await refresh();
        } catch (e) {
            showToast(c('failed'), true);
            button.disabled = false;
            button.textContent = old;
        }
    }

    async function deleteTosFolder(fileId, button) {
        if (!window.confirm(fmt(c('confirmTosDelete'), fileId))) return;
        var old = button.textContent;
        button.disabled = true;
        button.textContent = c('deleting');
        try {
            var res = await fetch('/api/doubao/video/files', {
                method: 'DELETE',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {'Content-Type':'application/json','Accept':'application/json'},
                body: JSON.stringify({fileId:fileId, forceDeleteTos:true})
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || c('failed'));
            if (data.success !== true || data.objectsRemaining !== 0) {
                throw new Error(data.error || c('failed'));
            }
            showToast(data.objectsDeleted
                ? fmt(c('successTosDelete'), data.objectsDeleted)
                : c('successTosAlreadyAbsent'), false);
            await refresh();
        } catch (e) {
            showToast(e.message || c('failed'), true);
            button.disabled = false;
            button.textContent = old;
        }
    }

    function init() {
        overlay = document.getElementById('dscVideoFilesOverlay');
        listEl = document.getElementById('dscVideoFilesList');
        emptyEl = document.getElementById('dscVideoFilesEmpty');
        summaryEl = document.getElementById('dscVideoFilesSummary');
        noticeEl = document.getElementById('dscVideoFilesNotice');
        tosForm = document.getElementById('dscVideoFilesTosForm');
        tosToggle = document.getElementById('dscVideoFilesTosToggle');
        tosBucketInput = document.getElementById('dscVideoFilesTosBucket');
        tosPrefixInput = document.getElementById('dscVideoFilesTosPrefix');
        tosRootPreviewEl = document.getElementById('dscVideoFilesTosRoot');
        if (!overlay || !listEl) return;
        var openBtn = document.getElementById('dscArkVideoFilesBtn');
        if (openBtn) openBtn.addEventListener('click', function () {
            if (typeof window.dscCloseMoreMenu === 'function') window.dscCloseMoreMenu();
            open();
        });
        document.getElementById('dscVideoFilesClose').addEventListener('click', close);
        document.getElementById('dscVideoFilesRefresh').addEventListener('click', refresh);
        tosToggle.addEventListener('click', function () {
            tosForm.hidden = !tosForm.hidden;
            updateTosToggle();
        });
        tosBucketInput.addEventListener('input', updateTosRootPreview);
        tosPrefixInput.addEventListener('input', updateTosRootPreview);
        tosForm.addEventListener('submit', saveTosCredentials);
        overlay.addEventListener('click', function (ev) {
            if (ev.target === overlay) close();
        });
        listEl.addEventListener('click', function (ev) {
            var tosDeleteBtn = ev.target.closest('[data-delete-tos]');
            if (tosDeleteBtn) {
                deleteTosFolder(tosDeleteBtn.getAttribute('data-delete-tos'), tosDeleteBtn);
                return;
            }
            var purgeBtn = ev.target.closest('[data-purge]');
            if (purgeBtn) {
                removeFile(purgeBtn.getAttribute('data-purge'), true, purgeBtn);
                return;
            }
            var deleteBtn = ev.target.closest('[data-delete]');
            if (deleteBtn) removeFile(deleteBtn.getAttribute('data-delete'), false, deleteBtn);
        });
        document.addEventListener('keydown', function (ev) {
            if (ev.key === 'Escape' && !overlay.hidden) close();
        });
        document.addEventListener('dsc:langchange', function () {
            if (!overlay.hidden) open();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
