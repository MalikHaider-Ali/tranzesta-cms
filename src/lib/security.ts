import type { RedirectRule } from '@/types/cms';

export function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function normalizeInternalPath(input: string): string {
  let p = input.trim();
  if (!p) return '';
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

export function validateRedirectInput(
  rawSource: string,
  rawTarget: string,
  existingRules: RedirectRule[],
  ignoreId?: string
): { valid: true; source: string; target: string } | { valid: false; error: string } {
  const trimmedSource = rawSource.trim();
  const trimmedTarget = rawTarget.trim();

  if (!trimmedSource || !trimmedTarget) {
    return { valid: false, error: 'Both "Old address" and "Send visitors to" are required.' };
  }

  if (/^(https?:)?\/\//i.test(trimmedTarget) || /^(javascript|data|vbscript):/i.test(trimmedTarget)) {
    return { valid: false, error: 'External targets are blocked. Use an internal Tranzesta path starting with "/".' };
  }
  if (/^(https?:)?\/\//i.test(trimmedSource)) {
    return { valid: false, error: 'Old address must be a relative path starting with "/".' };
  }

  const source = normalizeInternalPath(trimmedSource);
  const target = normalizeInternalPath(trimmedTarget);

  if (!/^\/[a-zA-Z0-9/_-]*$/.test(source) || !/^\/[a-zA-Z0-9/_-]*$/.test(target)) {
    return { valid: false, error: 'Paths may only contain letters, numbers, slashes, hyphens, and underscores.' };
  }

  if (source === target) {
    return { valid: false, error: 'Self-redirect loop blocked: Old address and destination cannot match.' };
  }

  const active = existingRules.filter((r) => r.id !== ignoreId);

  if (active.some((r) => r.source_path === source)) {
    return { valid: false, error: `Duplicate rule blocked: "${source}" already has a 301 redirect.` };
  }

  const forwardRule = active.find((r) => r.source_path === target);
  if (forwardRule) {
    return {
      valid: false,
      error: `Redirect chain/loop blocked: "${target}" already redirects to "${forwardRule.target_path}". Point directly to "${forwardRule.target_path}".`,
    };
  }

  const incomingRule = active.find((r) => r.target_path === source);
  if (incomingRule) {
    return {
      valid: false,
      error: `Redirect chain blocked: "${incomingRule.source_path}" currently redirects to "${source}". Update that rule to point to "${target}" instead.`,
    };
  }

  return { valid: true, source, target };
}

export function verifyImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true;
  return false;
}

export function verifyDocxMagicBytes(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}
