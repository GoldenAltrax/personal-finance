import { describe, expect, it } from "vitest";
import { formId, runAction } from "./action-state";
import { UserError } from "./errors";

describe("runAction", () => {
  it("reports success, with an optional message", async () => {
    expect(await runAction(() => 42)).toMatchObject({ ok: true });
    expect(await runAction(() => 42)).not.toHaveProperty("message");
    expect(await runAction(async () => ({ message: "Copied 3 budgets." }))).toMatchObject({
      ok: true,
      message: "Copied 3 budgets.",
    });
  });

  it("turns UserErrors into a form error and rethrows anything else", async () => {
    expect(
      await runAction(() => {
        throw new UserError("Nope.");
      }),
    ).toEqual({ error: "Nope." });
    await expect(
      runAction(() => {
        throw new Error("bug");
      }),
    ).rejects.toThrow("bug");
  });
});

describe("formId", () => {
  it("accepts positive integers only", () => {
    const fd = (v: string) => {
      const f = new FormData();
      f.set("id", v);
      return f;
    };
    expect(formId(fd("12"))).toBe(12);
    for (const bad of ["0", "-1", "1.5", "abc", "", "9007199254740993"]) {
      expect(() => formId(fd(bad))).toThrow("Invalid request.");
    }
    expect(() => formId(new FormData())).toThrow("Invalid request.");
  });
});
