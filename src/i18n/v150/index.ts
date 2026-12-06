// v1.5: one file per feature. The four blocks are spread into zh.ts, en.ts, ja.ts and ko.ts.
import * as collab from "./collab";
import * as report from "./report";
import * as gsync from "./gsync";

export const zh150 = {
  ...collab.zh,
  ...report.zh,
  ...gsync.zh,
};

export const en150 = {
  ...collab.en,
  ...report.en,
  ...gsync.en,
};

export const ja150 = {
  ...collab.ja,
  ...report.ja,
  ...gsync.ja,
};

export const ko150 = {
  ...collab.ko,
  ...report.ko,
  ...gsync.ko,
};
