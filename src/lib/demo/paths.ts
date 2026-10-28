import fs from "node:fs";
import path from "node:path";

/** Resolve a path, following symlinks for the file or its nearest existing parent. */
function canonical(file: string): string {
  const abs = path.resolve(file);
  let dir = abs;
  const rest: string[] = [];
  while (!fs.existsSync(dir)) {
    rest.unshift(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) return abs;
    dir = parent;
  }
  return path.join(fs.realpathSync(dir), ...rest);
}

/** True when two database paths point at the same file (so demo data would land in real data). */
export function isSameDatabase(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}
