#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/lib/site.ts'), 'utf8');
const origin = source.match(/const value = process\.env\.NEXT_PUBLIC_SITE_URL\?\.trim\(\) \|\| '([^']+)'/)?.[1];
const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || origin;

if (!raw) throw new Error('NEXT_PUBLIC_SITE_URL 为空：请使用代码中的正式域名或设置一个公开 HTTPS 域名。');

let url;
try {
  url = new URL(raw);
} catch {
  throw new Error('NEXT_PUBLIC_SITE_URL 必须是完整的 HTTPS URL。');
}

if (url.protocol !== 'https:' || url.hostname === 'example.com' || url.username || url.password || url.search || url.hash) {
  throw new Error(`NEXT_PUBLIC_SITE_URL 不是有效的公开站点域名：${url.origin}`);
}

console.log(`[site-url] ${url.origin}`);
