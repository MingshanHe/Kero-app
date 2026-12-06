// The iPhone app's "assistant" module. Keys start with "k.assistant."; every key in all four languages.

export const zh = {
  "k.assistant.service": "AI 服务",
  "k.assistant.unset": "未设置",
  "k.assistant.provider": "服务商",
  "k.assistant.keySaved": "已保存，重新输入可替换",
  "k.assistant.modelPh": "模型名称",
  "k.assistant.fetchModels": "获取模型列表",
  "k.assistant.fetching": "正在获取…",
  "k.assistant.noModels": "没有拿到模型列表，可以直接填写模型名称。",
  "k.assistant.pickModel": "选择模型",
  "k.assistant.keyNote": "密钥只保存在这台手机的钥匙串里，不会同步，电脑上的设置不受影响。使用 AI 时，相关内容会发送给你填写的服务。",
 
  "k.assistant.test": "测试",
  "k.assistant.testOk": "连接正常，模型回复：{reply}",

  "k.assistant.hello": "有什么想问的？",
  "k.assistant.s.today": "今天有什么安排？",
  "k.assistant.s.week": "帮我总结这周的日报",
  "k.assistant.s.due": "有哪些快到期的事？",
  "k.assistant.placeholder": "问点什么…",
  "k.assistant.new": "新对话",
  "k.assistant.stopped": "已停止",
  "k.assistant.setupTitle": "还没有设置 AI 服务",
  "k.assistant.setupBody": "选好服务商、填上密钥，就能在手机上用助手了。",
  "k.assistant.proTitle": "需要有效的许可证",
  "k.assistant.proBody": "助手是 Kero Pro 的功能。请先在「账号与同步」里激活许可证。",

  "k.assistant.brief": "今日简报",
  "k.assistant.briefMake": "生成今日简报",
  "k.assistant.briefMaking": "正在写今日简报…",
  "k.assistant.more": "展开",
  "k.assistant.less": "收起",
};

type Keys = Record<keyof typeof zh, string>;

export const en: Keys = {
  "k.assistant.service": "AI service",
  "k.assistant.unset": "Not set up",
  "k.assistant.provider": "Provider",
  "k.assistant.keySaved": "Saved — type a new one to replace it",
  "k.assistant.modelPh": "Model name",
  "k.assistant.fetchModels": "Get the list of models",
  "k.assistant.fetching": "Getting the list…",
  "k.assistant.noModels": "The service returned no list. You can type the model name yourself.",
  "k.assistant.pickModel": "Choose a model",
  "k.assistant.keyNote": "The key stays in this phone's keychain and is never synced; your computer's settings are not changed. When you use AI, the related content is sent to the service you set here.",
 
  "k.assistant.test": "Test",
  "k.assistant.testOk": "It works. The model replied: {reply}",

  "k.assistant.hello": "What would you like to know?",
  "k.assistant.s.today": "What's on today?",
  "k.assistant.s.week": "Summarise this week's journal",
  "k.assistant.s.due": "What is due soon?",
  "k.assistant.placeholder": "Ask something…",
  "k.assistant.new": "New chat",
  "k.assistant.stopped": "Stopped",
  "k.assistant.setupTitle": "The AI service is not set up yet",
  "k.assistant.setupBody": "Choose a provider and enter your key to use the assistant on your phone.",
  "k.assistant.proTitle": "A valid license is needed",
  "k.assistant.proBody": "The assistant is a Kero Pro feature. Activate your license in “Accounts and sync” first.",

  "k.assistant.brief": "Today's brief",
  "k.assistant.briefMake": "Write today's brief",
  "k.assistant.briefMaking": "Writing today's brief…",
  "k.assistant.more": "More",
  "k.assistant.less": "Less",
};

export const ja: Keys = {
  "k.assistant.service": "AI サービス",
  "k.assistant.unset": "未設定",
  "k.assistant.provider": "サービス",
  "k.assistant.keySaved": "保存済み（入力し直すと置き換え）",
  "k.assistant.modelPh": "モデル名",
  "k.assistant.fetchModels": "モデル一覧を取得",
  "k.assistant.fetching": "取得中…",
  "k.assistant.noModels": "モデル一覧を取得できませんでした。モデル名を直接入力できます。",
  "k.assistant.pickModel": "モデルを選択",
  "k.assistant.keyNote": "キーはこの iPhone のキーチェーンにだけ保存され、同期されません。パソコンの設定は変わりません。AI を使うとき、関連する内容は設定したサービスに送信されます。",
 
  "k.assistant.test": "テスト",
  "k.assistant.testOk": "接続できました。モデルの返事：{reply}",

  "k.assistant.hello": "何を聞きますか？",
  "k.assistant.s.today": "今日の予定は？",
  "k.assistant.s.week": "今週の日報をまとめて",
  "k.assistant.s.due": "期限が近いものは？",
  "k.assistant.placeholder": "質問を入力…",
  "k.assistant.new": "新しい会話",
  "k.assistant.stopped": "停止しました",
  "k.assistant.setupTitle": "AI サービスが未設定です",
  "k.assistant.setupBody": "サービスを選んでキーを入力すると、iPhone でアシスタントを使えます。",
  "k.assistant.proTitle": "有効なライセンスが必要です",
  "k.assistant.proBody": "アシスタントは Kero Pro の機能です。先に「アカウントと同期」でライセンスを有効にしてください。",

  "k.assistant.brief": "今日のまとめ",
  "k.assistant.briefMake": "今日のまとめを作成",
  "k.assistant.briefMaking": "今日のまとめを書いています…",
  "k.assistant.more": "開く",
  "k.assistant.less": "閉じる",
};

export const ko: Keys = {
  "k.assistant.service": "AI 서비스",
  "k.assistant.unset": "설정 안 됨",
  "k.assistant.provider": "서비스",
  "k.assistant.keySaved": "저장됨 (다시 입력하면 교체)",
  "k.assistant.modelPh": "모델 이름",
  "k.assistant.fetchModels": "모델 목록 가져오기",
  "k.assistant.fetching": "가져오는 중…",
  "k.assistant.noModels": "모델 목록을 받지 못했습니다. 모델 이름을 직접 입력할 수 있습니다.",
  "k.assistant.pickModel": "모델 선택",
  "k.assistant.keyNote": "키는 이 iPhone의 키체인에만 저장되고 동기화되지 않으며, 컴퓨터의 설정은 바뀌지 않습니다. AI를 사용할 때 관련 내용이 설정한 서비스로 전송됩니다.",
 
  "k.assistant.test": "테스트",
  "k.assistant.testOk": "연결되었습니다. 모델의 답: {reply}",

  "k.assistant.hello": "무엇을 물어볼까요?",
  "k.assistant.s.today": "오늘 일정이 뭐야?",
  "k.assistant.s.week": "이번 주 일지를 요약해 줘",
  "k.assistant.s.due": "곧 마감인 일이 뭐야?",
  "k.assistant.placeholder": "질문을 입력…",
  "k.assistant.new": "새 대화",
  "k.assistant.stopped": "중지됨",
  "k.assistant.setupTitle": "AI 서비스가 아직 설정되지 않았습니다",
  "k.assistant.setupBody": "서비스를 고르고 키를 입력하면 iPhone에서 어시스턴트를 쓸 수 있습니다.",
  "k.assistant.proTitle": "유효한 라이선스가 필요합니다",
  "k.assistant.proBody": "어시스턴트는 Kero Pro 기능입니다. 먼저 「계정과 동기화」에서 라이선스를 활성화하세요.",

  "k.assistant.brief": "오늘의 브리핑",
  "k.assistant.briefMake": "오늘의 브리핑 만들기",
  "k.assistant.briefMaking": "오늘의 브리핑을 쓰는 중…",
  "k.assistant.more": "펼치기",
  "k.assistant.less": "접기",
};
