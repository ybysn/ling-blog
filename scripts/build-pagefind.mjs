import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const outDir = path.join(root, 'out');

if (!fs.existsSync(path.join(outDir, 'index.html'))) {
  console.error('[pagefind] 未找到 out/index.html，请先完成 next build。');
  process.exit(1);
}

const runner = path.join(root, 'node_modules', 'pagefind', 'lib', 'runner', 'bin.cjs');
if (!fs.existsSync(runner)) {
  console.error('[pagefind] 未找到 pagefind 运行器，请确认已安装 pagefind 依赖。');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [runner, '--site', outDir, '--output-path', path.join(outDir, 'pagefind'), '--force-language', 'zh'],
  { stdio: 'inherit', cwd: root }
);

if (result.error) {
  console.error('[pagefind] 运行失败：', result.error.message);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

// 项目使用自定义搜索弹窗，只发布 API 运行时、worker、wasm 与索引分块，不携带未使用的默认 UI 资源。
for (const unused of ['pagefind-ui.js', 'pagefind-ui.css', 'pagefind-component-ui.js', 'pagefind-component-ui.css', 'pagefind-modular-ui.js', 'pagefind-modular-ui.css', 'pagefind-highlight.js']) {
  fs.rmSync(path.join(outDir, 'pagefind', unused), { force: true });
}

const bundle = path.join(outDir, 'pagefind');
if (!fs.existsSync(path.join(bundle, 'pagefind.js'))) {
  console.error('[pagefind] 索引生成后缺少 pagefind.js');
  process.exit(1);
}
console.log('[pagefind] 全文索引已写入 out/pagefind/');
