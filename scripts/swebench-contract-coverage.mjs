const GENERIC_CAMEL_CASE = new Set([
  'Description',
  'Django',
  'Environment',
  'Error',
  'Expected',
  'Linux',
  'MacOS',
  'Python',
  'Regression',
  'Windows',
]);

export function extractPublicContractCues(problem, limit = 20) {
  const text = String(problem || '');
  const cues = new Set();
  const add = value => {
    const cue = String(value || '').trim();
    if (cue.length >= 3) cues.add(cue);
  };

  for (const match of text.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)) {
    add(match[0]);
  }
  for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]+(?:[A-Z][A-Za-z0-9]+)+\b/g)) {
    if (!GENERIC_CAMEL_CASE.has(match[0])) add(match[0]);
  }
  for (const match of text.matchAll(/`([A-Za-z_][\w.]*)`/g)) {
    add(match[1]);
  }
  for (const match of text.matchAll(/\{%\s*([A-Za-z_][\w]*)\b/g)) {
    add(`{% ${match[1]} %}`);
  }
  for (const match of text.matchAll(/\b([A-Za-z_][\w.]*)\s*\(/g)) {
    const value = match[1];
    if (value.includes('.') || value.includes('_')) add(value);
  }

  return [...cues].slice(0, limit);
}

export function buildPublicContractCoverage(problem, patch) {
  const patchText = String(patch || '');
  const normalizedPatch = patchText.toLowerCase();
  const cues = extractPublicContractCues(problem);
  const changedFiles = [...patchText.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)]
    .map(match => match[2] || match[1]);
  const rows = cues.map(cue => {
    const literal = cue.replace(/^\{%\s*|\s*%\}$/g, '');
    const mentioned = normalizedPatch.includes(literal.toLowerCase());
    return `${mentioned ? 'PATCH_MENTIONS' : 'PATCH_DOES_NOT_MENTION'} ${cue}`;
  });

  return [
    `Changed source files: ${changedFiles.join(', ') || '(none)'}`,
    'Named public contract cues:',
    ...(rows.length ? rows : ['No stable named contract cues were extracted.']),
    'Coverage rule: a missing literal is not automatically a defect, but the reviewer must prove that the changed owning abstraction governs that named surface. A downstream adapter-only change is insufficient when direct setting, storage, configuration, or API behavior is requested.',
  ].join('\n');
}

export function findPublicContractCoverageViolations(problem, patch) {
  const sections = [...String(patch || '').matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)];
  const changedFiles = sections.map(match => match[2] || match[1]);
  const addedLines = String(patch || '')
    .split(/\r?\n/)
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .join('\n')
    .toLowerCase();
  const cues = extractPublicContractCues(problem);
  const sharedCues = cues.filter(cue =>
    /_[A-Z0-9]+$/.test(cue)
    || /(Storage|Settings|Config|Configuration|Registry|Client|Manager)$/.test(cue)
  );
  const adapterOnly = changedFiles.length > 0 && changedFiles.every(file =>
    /(^|\/)(templatetags?|templates?|views?|handlers?|adapters?|presentation)(\/|\.|$)/i.test(file)
  );
  const coreStaticPrefixOwner = describesStaticPrefixProblem(problem)
    && changedFiles.some(file => String(file).replace(/\\/g, '/') === 'django/conf/__init__.py');
  const uncoveredSharedCues = sharedCues.filter(cue =>
    !addedLines.includes(cue.toLowerCase())
  );

  return adapterOnly && !coreStaticPrefixOwner && uncoveredSharedCues.length > 0
    ? ['downstream_only_shared_contract']
    : [];
}

function describesStaticPrefixProblem(problem = '') {
  const lower = String(problem || '').toLowerCase();
  return /\bscript_name\b/.test(lower)
    && /\bstatic_url\b/.test(lower)
    && /\bmedia_url\b/.test(lower);
}
