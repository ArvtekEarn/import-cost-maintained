/** Same look as upstream (filesize v8, unix style): 46, 1.5k, 12.4k, 1.2M. */
export function formatSize(bytes: number): string {
  const units = ['', 'k', 'M', 'G'];
  let n = bytes;
  let i = 0;
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000;
    i++;
  }
  // filesize rounds 999.95k to "1000k"; switch unit when rounding would reach 1000
  if (i < units.length - 1 && Math.round(n * 10) / 10 >= 1000) {
    n /= 1000;
    i++;
  }
  const r = Math.round(n * 10) / 10;
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}${units[i]}`;
}

export interface DisplayOptions {
  bundleSizeDecoration?: string; // both | minified | compressed | gzipped (legacy)
  compression?: string; // gzip | brotli
}

export function compressedOf(p: { gzip?: number; brotli?: number }, compression?: string): number {
  return (compression === 'brotli' ? p.brotli : p.gzip) || 0;
}

export function decorationText(p: { size?: number; gzip?: number; brotli?: number }, o: DisplayOptions): string {
  const size = formatSize(p.size || 0);
  const comp = formatSize(compressedOf(p, o.compression));
  const label = o.compression === 'brotli' ? 'brotli' : 'gzipped';
  switch (o.bundleSizeDecoration) {
    case 'minified':
      return size;
    case 'compressed':
    case 'gzipped':
      return comp;
    default:
      return `${size} (${label}: ${comp})`;
  }
}

/** Markdown for the hover: sizes and the biggest packages inside the bundle. */
export function hoverMarkdown(p: { name: string; version?: string; relative?: boolean; size?: number; gzip?: number; brotli?: number; parts?: { name: string; bytes: number }[]; error?: any }): string {
  const title = p.relative ? `\`${p.name}\`` : `\`${p.version || p.name}\``;
  if (p.error || !p.size) {
    const msg = p.error ? String(p.error.message || p.error).split('\n')[0] : 'empty bundle';
    return `**Import Cost** ${title}: could not size it (${msg}).`;
  }
  const sizes = [`minified **${formatSize(p.size)}**`];
  if (typeof p.gzip === 'number') sizes.push(`gzip **${formatSize(p.gzip)}**`);
  if (typeof p.brotli === 'number') sizes.push(`brotli **${formatSize(p.brotli)}**`);
  const lines = [`**Import Cost** ${title}`, '', sizes.join(' · ')];
  const parts = (p.parts || []).filter((x) => x.bytes > 0);
  if (parts.length > 1 || (parts.length === 1 && parts[0].name !== (p.version || '').replace(/@[^@]*$/, ''))) {
    lines.push('', 'Biggest parts (minified):', '');
    for (const x of parts.slice(0, 6)) lines.push(`- \`${x.name}\` ${formatSize(x.bytes)} (${Math.round((100 * x.bytes) / p.size)} %)`);
  }
  return lines.join('\n');
}
