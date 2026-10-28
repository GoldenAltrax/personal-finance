import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isSameDatabase } from "./paths";

describe("isSameDatabase", () => {
  it("catches the same file spelt differently, including through a symlink", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-paths-"));
    fs.mkdirSync(path.join(dir, "data"));
    fs.writeFileSync(path.join(dir, "data", "finance.db"), "");
    fs.symlinkSync(path.join(dir, "data"), path.join(dir, "link"));

    expect(isSameDatabase(`${dir}/data/finance.db`, `${dir}/data/../data/finance.db`)).toBe(true);
    expect(isSameDatabase(`${dir}/data/finance.db`, `${dir}/link/finance.db`)).toBe(true);
    expect(isSameDatabase(`${dir}/data/finance.db`, `${dir}/data/demo.db`)).toBe(false);
    // Files that don't exist yet still compare by their resolved location.
    expect(isSameDatabase(`${dir}/link/new.db`, `${dir}/data/new.db`)).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
