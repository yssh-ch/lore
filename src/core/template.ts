import { inlineYaml } from '../store/frontmatter.js';

/**
 * Fill `{{name}}` placeholders. Between the frontmatter fences values are
 * written as YAML, so a title with a colon or a quote stays valid.
 */
export function fillTemplate(template: string, values: Record<string, unknown>): string {
  const frontmatter = /^---\n[\s\S]*?\n---(?=\n|$)/.exec(template)?.[0] ?? '';
  const fill = (text: string, write: (value: unknown) => string) =>
    text.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) =>
      name in values ? write(values[name]) : placeholder,
    );
  return (
    fill(frontmatter, inlineYaml) +
    fill(template.slice(frontmatter.length), (value) =>
      Array.isArray(value) ? value.join(', ') : String(value),
    )
  );
}
