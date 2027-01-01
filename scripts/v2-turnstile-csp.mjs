// V2 packaging only. Modify the existing enforced document policy, never
// append a competing CSP or grant third-party scripts to the parent page.
export function withTurnstile(policy) {
  for (const directive of ['script-src', 'frame-src']) {
    const segments = policy.split(';');
    const matches = segments.filter(part => part.trim().split(/\s+/)[0] === directive);
    if (matches.length !== 1 || matches[0].trim() !== directive + " 'self'") {
      throw new Error('Unexpected V2 Workstation CSP: ' + directive);
    }
    policy = segments.map(part => part === matches[0] ? part + ' https://challenges.cloudflare.com' : part).join(';');
  }
  return policy;
}

export function prepareV2Headers(policies, headers) {
  const original = policies['/workstation/'];
  if (!original) throw new Error('Missing Workstation policy');
  const updated = withTurnstile(original);
  for (const route of ['/workstation/', '/workstation/index.html']) {
    const match = route + '\n  Content-Security-Policy: ' + original;
    const lines = headers.split('\n');
    const index = lines.indexOf(route);
    if (index < 0 || index !== lines.lastIndexOf(route) || lines.slice(index, index + 2).join('\n') !== match) {
      throw new Error('Unexpected V2 static header policy');
    }
    lines[index + 1] = '  Content-Security-Policy: ' + updated;
    headers = lines.join('\n');
  }
  return { policies: { ...policies, '/workstation/': updated }, headers };
}
