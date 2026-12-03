/**
 * Short, unique labels for people. A first name is not enough when several accounts
 * share it ("Dev …"), so words are added until each label stands alone.
 */

const words = (name: string): string[] => name.trim().split(/\s+/).filter(Boolean);
const key = (parts: readonly string[]): string => parts.join(" ").toLowerCase();

/** Maps each full name to its shortest label that no other name's leading words also match. */
export function shortNames(fullNames: readonly string[]): Map<string, string> {
  const names = [...new Set(fullNames)];
  const split = names.map(words);
  const labels = new Map<string, string>();
  names.forEach((full, i) => {
    const mine = split[i]!;
    for (let k = 1; k <= mine.length; k++) {
      const taken = split.some((other, j) => j !== i && key(other.slice(0, k)) === key(mine.slice(0, k)));
      if (!taken) {
        labels.set(full, mine.slice(0, k).join(" "));
        return;
      }
    }
    labels.set(full, full);
  });
  return labels;
}

/** A person's name as part of a download name: letters, digits, dots and dashes only. */
export function safeFileName(name: string): string {
  const clean = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60)
    .replace(/[-.]+$/, "");
  return clean || "data";
}
