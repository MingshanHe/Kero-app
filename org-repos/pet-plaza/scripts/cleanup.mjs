// Every day: messages older than 30 days are deleted (they were for the pet that got them, who
// has read them by now), so homes don't grow forever. Closed homes are emptied and locked.
import { all, gh, isHomeTitle, REPO } from "./lib.mjs";

const KEEP_DAYS = 30;
const before = Date.now() - KEEP_DAYS * 24 * 3600_000;
let deleted = 0;
for (const i of await all(`/repos/${REPO}/issues?state=all&labels=home`)) {
  if (i.pull_request || !isHomeTitle(i.title) || !i.comments) continue;
  const closed = i.state === "closed";
  for (const c of await all(`/repos/${REPO}/issues/${i.number}/comments`)) {
    if (closed || Date.parse(c.created_at) < before) {
      await gh("DELETE", `/repos/${REPO}/issues/comments/${c.id}`).catch((e) => console.warn(e.message));
      deleted++;
    }
  }
  if (closed && !i.locked) await gh("PUT", `/repos/${REPO}/issues/${i.number}/lock`, { lock_reason: "resolved" }).catch(() => {});
}
console.log(`deleted ${deleted} old messages`);
