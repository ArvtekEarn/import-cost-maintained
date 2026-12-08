export const Lang = {
  TYPESCRIPT: 'typescript',
  JAVASCRIPT: 'javascript',
  VUE: 'vue',
  SVELTE: 'svelte',
  PACKAGE_JSON: 'package.json',
} as const;
export type LangId = (typeof Lang)[keyof typeof Lang];
