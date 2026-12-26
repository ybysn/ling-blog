import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

const root = process.cwd();
const postsDir = path.join(root, 'content', 'posts');
const outFile = path.join(root, 'public', 'search-index.json');

const files = fs.existsSync(postsDir) ? fs.readdirSync(postsDir).filter((f) => f.endsWith('.md') && !f.startsWith('_')) : [];

const index = files
  .map((file) => {
    const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
    const { data, content } = matter(raw);
    if (data.draft) return null;
    const plain = content
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_\-|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      slug: file.replace(/\.md$/, ''),
      title: String(data.title ?? ''),
      description: String(data.description ?? ''),
      category: String(data.category ?? ''),
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      aliases: Array.isArray(data.aliases) ? data.aliases.map(String) : [],
      date: data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? '').slice(0, 10),
      body: plain.slice(0, 2400),
    };
  })
  .filter(Boolean)
  .sort((a, b) => (a.date < b.date ? 1 : -1));

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(index), 'utf8');
console.log(`[search-index] ${index.length} posts -> public/search-index.json`);
