// A module that is not built yet.
import { Hammer } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { Empty, Page } from "./ui";

export function Soon({ title }: { title: TKey }) {
  const { t } = useI18n();
  return (
    <Page title={t(title)}>
      <Empty icon={<Hammer size={36} />} title={t("k.soon.title")} body={t("k.soon.body")} />
    </Page>
  );
}
