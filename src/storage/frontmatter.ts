import YAML from "yaml";

export interface ParsedMarkdown<TFrontmatter extends Record<string, unknown> = Record<string, unknown>> {
  readonly frontmatter: TFrontmatter;
  readonly body: string;
}

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/**
 * Parses a Markdown file with optional YAML frontmatter delimited by `---`.
 */
export function parseFrontmatter<TFrontmatter extends Record<string, unknown> = Record<string, unknown>>(
  raw: string,
): ParsedMarkdown<TFrontmatter> {
  const match = FRONTMATTER_REGEX.exec(raw);
  if (!match) {
    return {
      frontmatter: {} as TFrontmatter,
      body: raw.trim(),
    };
  }

  const yamlBlock = match[1] ?? "";
  const body = (match[2] ?? "").trim();
  const parsed: unknown = YAML.parse(yamlBlock);
  const frontmatter =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as TFrontmatter)
      : ({} as TFrontmatter);

  return { frontmatter, body };
}

/**
 * Serializes YAML frontmatter and Markdown body into a canonical UTF-8 Markdown document.
 */
export function serializeFrontmatter(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  const yamlText = YAML.stringify(clean).trimEnd();
  const trimmedBody = body.trim();
  return trimmedBody.length > 0
    ? `---\n${yamlText}\n---\n\n${trimmedBody}\n`
    : `---\n${yamlText}\n---\n`;
}

/**
 * Converts an arbitrary string into a safe filesystem slug.
 */
export function slugifyId(input: string): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "entry";
}
