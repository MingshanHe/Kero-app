// The iPhone app's "jobs" module. Keys start with "k.jobs."; every key in all four languages.

export const zh = {
  "k.jobs.info": "{n} 进行中",
  "k.jobs.active": "进行中",
  "k.jobs.emptyBody": "把看到的博后、博士、RA 职位记在这里，申请到哪一步一目了然。",
  "k.jobs.noneHere": "这里还没有职位",
  "k.jobs.dueLine": "申请截止 {date} · {left}",
  "k.jobs.gone": "找不到这个职位，可能已在电脑上删除",
  "k.jobs.advance": "下一步：{stage}",
  "k.jobs.changeStage": "修改进度",
  "k.jobs.facts": "职位信息",
  "k.jobs.editNotes": "编辑",
  "k.jobs.delete": "删除这个职位",
  "k.jobs.added": "已添加",
  "k.jobs.kind": "类型",
  "k.jobs.institutionPh": "学校、研究所或公司",
  "k.jobs.titlePh": "例如：触觉感知方向博士后",
};

type Keys = Record<keyof typeof zh, string>;

export const en: Keys = {
  "k.jobs.info": "{n} active",
  "k.jobs.active": "Active",
  "k.jobs.emptyBody": "Keep the postdoc, PhD and RA positions you come across here and see where each application stands.",
  "k.jobs.noneHere": "No positions here yet",
  "k.jobs.dueLine": "Apply by {date} · {left}",
  "k.jobs.gone": "Position not found. It may have been deleted on the computer.",
  "k.jobs.advance": "Next: {stage}",
  "k.jobs.changeStage": "Change stage",
  "k.jobs.facts": "About the position",
  "k.jobs.editNotes": "Edit",
  "k.jobs.delete": "Delete this position",
  "k.jobs.added": "Added",
  "k.jobs.kind": "Type",
  "k.jobs.institutionPh": "University, institute or company",
  "k.jobs.titlePh": "e.g. Postdoc in tactile sensing",
};

export const ja: Keys = {
  "k.jobs.info": "進行中 {n} 件",
  "k.jobs.active": "進行中",
  "k.jobs.emptyBody": "見つけたポスドク・博士課程・RA の募集をここに記録して、応募の進み具合をひと目で確認できます。",
  "k.jobs.noneHere": "ここにはまだ募集がありません",
  "k.jobs.dueLine": "応募締め切り {date} · {left}",
  "k.jobs.gone": "この募集が見つかりません。パソコンで削除された可能性があります。",
  "k.jobs.advance": "次へ：{stage}",
  "k.jobs.changeStage": "進み具合を変更",
  "k.jobs.facts": "募集の情報",
  "k.jobs.editNotes": "編集",
  "k.jobs.delete": "この募集を削除",
  "k.jobs.added": "追加しました",
  "k.jobs.kind": "種類",
  "k.jobs.institutionPh": "大学・研究所・企業",
  "k.jobs.titlePh": "例：触覚センシングのポスドク",
};

export const ko: Keys = {
  "k.jobs.info": "진행 중 {n}건",
  "k.jobs.active": "진행 중",
  "k.jobs.emptyBody": "눈에 띈 박사후연구원, 박사과정, RA 자리를 여기에 적어 두고 지원이 어디까지 왔는지 한눈에 확인하세요.",
  "k.jobs.noneHere": "여기에는 아직 자리가 없습니다",
  "k.jobs.dueLine": "지원 마감 {date} · {left}",
  "k.jobs.gone": "이 자리를 찾을 수 없습니다. 컴퓨터에서 삭제되었을 수 있습니다.",
  "k.jobs.advance": "다음 단계: {stage}",
  "k.jobs.changeStage": "진행 상황 변경",
  "k.jobs.facts": "자리 정보",
  "k.jobs.editNotes": "편집",
  "k.jobs.delete": "이 자리 삭제",
  "k.jobs.added": "추가했습니다",
  "k.jobs.kind": "유형",
  "k.jobs.institutionPh": "대학, 연구소 또는 회사",
  "k.jobs.titlePh": "예: 촉각 센싱 박사후연구원",
};
