export interface PackageInfo {
  fileName: string;
  /** module specifier as written: 'lodash', 'lodash/fp', '@scope/pkg', './utils' */
  name: string;
  /** 1-based line where the import statement ends (where the decoration goes) */
  line: number;
  /** normalised entry code that is bundled */
  string: string;
  /** `name@version` of the package (or `path#mtime` for relative imports) */
  version?: string;
  relative?: boolean;
  size?: number;
  gzip?: number;
  brotli?: number;
  /** biggest contributors inside the bundle, by package */
  parts?: { name: string; bytes: number }[];
  error?: any;
  cached?: boolean;
}

export interface Config {
  maxCallTime?: number;
  concurrent?: boolean;
  includeRelative?: boolean;
  /** compressed size to compute: gzip (default) or brotli. Only that one is computed. */
  compression?: 'gzip' | 'brotli';
}
