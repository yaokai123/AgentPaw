const RULES: Array<{ pattern: RegExp; replacement: string | ((substring: string) => string) }> = [
  { pattern: /(api[_-]?key|token|secret|password|passwd|pwd)(["'\s:=]+)([^"'\s,;]+)/gi, replacement: '$1$2[REDACTED]' },
  { pattern: /(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, replacement: '$1[REDACTED]' },
  { pattern: /(sk-[A-Za-z0-9_-]{12,})/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\\\s"']+/g, replacement: '$1[USER]' },
  {
    pattern: /\/(?:Users|home|share\/home)\/[^/\s"']+/g,
    replacement: match => {
      const prefix = match.startsWith('/share/home/') ? '/share/home' : match.startsWith('/Users/') ? '/Users' : '/home';
      return `${prefix}/[USER]`;
    },
  },
  {
    pattern: /\/(?:tmp|var\/tmp)\/[^/\s"']+/g,
    replacement: match => `${match.startsWith('/var/tmp/') ? '/var/tmp' : '/tmp'}/[TEMP]`,
  },
  { pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, replacement: '[REDACTED_IP]' },
];

export function redactSensitiveText(input: string): string {
  let output = input;
  for (const rule of RULES) {
    output = output.replace(rule.pattern, rule.replacement as any);
  }
  return output;
}
