// 2.4 C — library thumbnails (scripts/gen-thumbs.mjs renders them with the
// graphics runtime). Served as files, loaded only when the card shows.
const files = import.meta.glob('./thumbs/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const byKey = new Map<string, string>();
for (const [path, url] of Object.entries(files)) byKey.set(path.replace(/^.*\/|\.webp$/g, ''), url);

/** URL of the thumbnail of a library entry ("templateId" or "templateId--presetId"). */
export function thumbUrl(key: string): string | undefined {
  return byKey.get(key) ?? byKey.get(key.split('--')[0]);
}
