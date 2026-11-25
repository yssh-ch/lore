/** Distinctive credential formats only, to keep false alarms rare. */
const PATTERNS: [name: string, pattern: RegExp][] = [
  ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/],
  ['Slack token', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/],
  ['Slack webhook', /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/\w+/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['AI provider key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['Stripe key', /\b[rs]k_live_[0-9A-Za-z]{16,}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}/],
  ['JSON Web Token', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
];

export interface SecretMatch {
  /** 1-based line. */
  line: number;
  name: string;
}

/** Lines that look like they hold a credential. The value itself is never returned. */
export function findSecrets(text: string): SecretMatch[] {
  return text.split('\n').flatMap((content, index) =>
    PATTERNS.filter(([, pattern]) => pattern.test(content)).map(([name]) => ({
      line: index + 1,
      name,
    })),
  );
}
