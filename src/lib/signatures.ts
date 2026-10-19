// A signature per mail account (plain text, a few lines about you), added at the end of new mail
// and above the quoted text of replies / forwards. Stored in mail/signatures.json (synced).
import { api } from "./api";

export interface Signature {
  text: string;
  /** Also in replies and forwards. */
  onReply: boolean;
}
export type Signatures = Record<string, Signature>;

const FILE = "mail/signatures.json";
/** The usual signature separator ("-- " on its own line). */
export const SIG_SEP = "\n\n-- \n";

export async function loadSignatures(): Promise<Signatures> {
  try {
    const raw = await api.dataRead(FILE);
    const v = raw.trim() ? (JSON.parse(raw) as { accounts?: Signatures }) : {};
    return v.accounts && typeof v.accounts === "object" ? v.accounts : {};
  } catch {
    return {};
  }
}

export async function saveSignatures(s: Signatures) {
  await api.dataWrite(FILE, JSON.stringify({ version: 1, accounts: s }, null, 1));
}

export const sigFor = (all: Signatures, account: string): Signature | null => {
  const s = all[account.toLowerCase()] ?? all[account];
  return s && s.text.trim() ? s : null;
};

/** The block added to the body for a signature ("" when none). */
export const sigBlock = (s: Signature | null) => (s ? `${SIG_SEP}${s.text.trim()}` : "");
