import { z } from "zod";
import { HttpError } from "./http-error.js";

/** Parses request input with a zod schema, or throws a 400 listing what's wrong. */
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const issues = result.error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
  throw new HttpError(400, issues[0]?.message ?? "Invalid request.", "validation_error", issues);
}

// Shared field schemas.
export const uuidSchema = z.uuid({ error: "Invalid id." });

export const emailSchema = z
  .string({ error: "Enter an email." })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Check the email. It should look like name@example.com." }));

export const idParams = (name: string) => z.object({ [name]: uuidSchema });
