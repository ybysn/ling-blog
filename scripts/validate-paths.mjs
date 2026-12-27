import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { pathToFileURL } from 'node:url';
import matter from 'gray-matter';

const root = process.cwd();
const output = path.join(root, '.next', 'path-validation');
fs.mkdirSync(output, { recursive: true });

// paths.ts 只为阅读路径常量；独立编译时用一个不参与校验的占位 posts 模块解析类型导入。
fs.writeFileSync(
  path.join(output, 'posts.mjs'),
  'export const getAllPosts = () => [];\n'
);

const sourceFile = path.join(root, 'src', 'lib', 'paths.ts');
const compiled = ts.transpileModule(fs.readFileSync(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText.replace("from './posts'", "from './posts.mjs'");
fs.writeFileSync(path.join(output, 'paths.mjs'), compiled);

const { PATHS } = await import(pathToFileURL(path.join(output, 'paths.mjs')).href);
const postDir = path.join(root, 'content', 'posts');
const postSlugs = new Set(
  fs.existsSync(postDir)
    ? fs.readdirSync(postDir)
      .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
      .filter((f) => !matter(fs.readFileSync(path.join(postDir, f), 'utf8')).data.draft)
      .map((f) => f.slice(0, -3))
    : []
);

const errors = [];
const seenPathSlugs = new Set();
let itemCount = 0;

for (const readingPath of PATHS) {
  if (seenPathSlugs.has(readingPath.slug)) errors.push(`阅读路径 slug 重复：${readingPath.slug}`);
  seenPathSlugs.add(readingPath.slug);

  if (!readingPath.stages?.length) {
    errors.push(`阅读路径「${readingPath.title}」没有阶段`);
    continue;
  }

  for (const stage of readingPath.stages) {
    if (!stage.items?.length) {
      errors.push(`阅读路径「${readingPath.title}」的阶段「${stage.title}」没有条目`);
      continue;
    }
    for (const slug of stage.items) {
      itemCount += 1;
      if (!postSlugs.has(slug)) {
        errors.push(`阅读路径「${readingPath.title}」的阶段「${stage.title}」引用了不存在的条目：${slug}`);
      }
    }
  }
}

if (errors.length) {
  console.error('[paths] 校验失败：\n' + errors.map((error) => `  - ${error}`).join('\n'));
  process.exit(1);
}

console.log(`[paths] ${PATHS.length} 条阅读路径、${itemCount} 个条目引用：全部有效`);
