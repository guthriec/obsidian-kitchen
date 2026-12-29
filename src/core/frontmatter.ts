/** Split a note into its frontmatter block (including the --- lines) and everything after it. */
export function splitFrontmatter(text: string): { front: string; body: string } {
  const front = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text)?.[0] ?? "";
  return { front, body: text.slice(front.length) };
}

/** Add any missing properties to a frontmatter block, leaving existing ones untouched. */
export function addProperties(front: string, props: Record<string, string>): string {
  const missing = Object.entries(props)
    .filter(([key]) => !new RegExp(`^${key}[ \\t]*:`, "m").test(front))
    .map(([key, value]) => `${key}: ${value}\n`).join("");
  if (!missing) return front;
  if (!front) return `---\n${missing}---\n`;
  return front.replace(/---[ \t]*(\r?\n)?$/, (end) => missing + end);
}
