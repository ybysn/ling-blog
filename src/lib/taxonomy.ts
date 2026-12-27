const SPECIAL_TAXONOMY_SLUGS: Record<string, string> = {
  'C#': 'c-sharp',
  'CI/CD': 'ci-cd',
  'HTTP/2': 'http-2',
  'HTTP/3': 'http-3',
};

/**
 * Pages 不会把 %2F、%23 当作文件名路由；只给含保留字符的名称分配稳定别名。
 * 其余分类与标签继续使用原始中文名称，避免不必要的 URL 变更。
 */
export function taxonomySlug(name: string) {
  return SPECIAL_TAXONOMY_SLUGS[name] ?? encodeURIComponent(name);
}

export function taxonomyName(slug: string, names: string[]) {
  const decoded = decodeURIComponent(slug);
  return names.find((name) => taxonomySlug(name) === decoded) ?? decoded;
}
