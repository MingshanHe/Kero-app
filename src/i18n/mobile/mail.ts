// The iPhone app's "mail" module. Keys start with "k.mail."; every key in all four languages.

export const zh = {
  "k.mail.unreadN": "{n} 封未读",
  "k.mail.refresh": "刷新",
  "k.mail.noAccountBody": "在「账号与同步」里登录 Google 账号后，这里会显示你的收件箱。",
  "k.mail.needAuthTitle": "还不能读取邮件",
  "k.mail.needAuthBody": "登录的 Google 账号没有允许读取邮件。请在「账号与同步」里移除它再重新登录，并勾选邮件权限。",
  "k.mail.stale": "暂时连不上邮箱，这是上次看到的邮件。",
  "k.mail.trashConfirm": "把这封邮件移到垃圾箱？",
  "k.mail.extract": "提取待办",
  "k.mail.toProject": "加到哪个项目",
  "k.mail.bodyPh": "正文",
  "k.mail.draftSaved": "没发出的邮件已存为草稿",
  "k.mail.draftRestored": "这是上次没发出的草稿。",
  "k.mail.draftDiscard": "丢弃",
};

type Keys = Record<keyof typeof zh, string>;

export const en: Keys = {
  "k.mail.unreadN": "{n} unread",
  "k.mail.refresh": "Refresh",
  "k.mail.noAccountBody": "Sign in to a Google account in “Accounts and sync” and your inbox shows here.",
  "k.mail.needAuthTitle": "Mail can't be read yet",
  "k.mail.needAuthBody": "The Google account you signed in with did not allow reading mail. Remove it in “Accounts and sync”, sign in again and tick the mail permission.",
  "k.mail.stale": "The mailbox can't be reached right now. This is what was here last time.",
  "k.mail.trashConfirm": "Move this mail to the trash?",
  "k.mail.extract": "Extract to-dos",
  "k.mail.toProject": "Add to which project",
  "k.mail.bodyPh": "Message",
  "k.mail.draftSaved": "The unsent mail was kept as a draft",
  "k.mail.draftRestored": "This is the draft you did not send last time.",
  "k.mail.draftDiscard": "Discard",
};

export const ja: Keys = {
  "k.mail.unreadN": "未読 {n} 件",
  "k.mail.refresh": "更新",
  "k.mail.noAccountBody": "「アカウントと同期」で Google アカウントにログインすると、ここに受信トレイが表示されます。",
  "k.mail.needAuthTitle": "まだメールを読めません",
  "k.mail.needAuthBody": "ログインした Google アカウントでメールの読み取りが許可されていません。「アカウントと同期」で一度削除し、メールの権限にチェックを入れてログインし直してください。",
  "k.mail.stale": "いまメールボックスに接続できません。前回の内容を表示しています。",
  "k.mail.trashConfirm": "このメールをゴミ箱に移動しますか？",
  "k.mail.extract": "やることを抽出",
  "k.mail.toProject": "追加するプロジェクト",
  "k.mail.bodyPh": "本文",
  "k.mail.draftSaved": "送信していないメールを下書きに保存しました",
  "k.mail.draftRestored": "前回送信しなかった下書きです。",
  "k.mail.draftDiscard": "破棄",
};

export const ko: Keys = {
  "k.mail.unreadN": "안 읽음 {n}통",
  "k.mail.refresh": "새로 고침",
  "k.mail.noAccountBody": "「계정과 동기화」에서 Google 계정에 로그인하면 여기에 받은편지함이 표시됩니다.",
  "k.mail.needAuthTitle": "아직 메일을 읽을 수 없습니다",
  "k.mail.needAuthBody": "로그인한 Google 계정에서 메일 읽기를 허용하지 않았습니다. 「계정과 동기화」에서 계정을 제거한 뒤 메일 권한을 선택하고 다시 로그인하세요.",
  "k.mail.stale": "지금 메일함에 연결할 수 없습니다. 지난번에 본 내용입니다.",
  "k.mail.trashConfirm": "이 메일을 휴지통으로 옮길까요?",
  "k.mail.extract": "할 일 추출",
  "k.mail.toProject": "추가할 프로젝트",
  "k.mail.bodyPh": "본문",
  "k.mail.draftSaved": "보내지 않은 메일을 초안으로 저장했습니다",
  "k.mail.draftRestored": "지난번에 보내지 않은 초안입니다.",
  "k.mail.draftDiscard": "버리기",
};
