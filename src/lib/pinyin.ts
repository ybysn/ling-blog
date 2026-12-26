import { pinyin } from 'pinyin-pro';

/** 取标题首字的拼音首字母（大写），用于总索引的 A–Z 分组 */
export function firstLetter(text: string): string {
  const raw = text.trim();
  if (!raw) return '#';
  const first = raw[0];
  if (/[A-Za-z]/.test(first)) return first.toUpperCase();
  try {
    const arr = pinyin(raw, { pattern: 'first', toneType: 'none', type: 'array' });
    const head = (arr?.[0] ?? '').trim().toUpperCase();
    return /^[A-Z]/.test(head) ? head[0] : '#';
  } catch {
    return '#';
  }
}
