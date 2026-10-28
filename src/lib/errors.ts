import { z } from "zod";

/** An error whose message is safe to show to the user as-is. */
export class UserError extends Error {}

/** Parse with Zod, turning the first issue into a UserError. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Invalid input.");
  return parsed.data;
}
