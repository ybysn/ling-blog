import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const indexFile = path.join(root, '.content-index', 'posts.json');
const outFile = path.join(root, 'public', 'search-index.json');

if (!fs.existsSync(indexFile)) {
  console.error('[search-meta] 缺少 .content-index/posts.json，请先运行内容索引构建。');
  process.exit(1);
}

const posts = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(posts), 'utf8');
console.log(`[search-meta] ${posts.length} posts -> public/search-index.json`);
