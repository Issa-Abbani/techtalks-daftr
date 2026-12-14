import type { Request, Response } from "express";
import { z } from "zod";
import { parse } from "../lib/validate.js";
import { BUSINESS_TYPES, EMPLOYEE_RANGES, getMyApplication, submitApplication } from "../services/applications.services.js";

// The same rules as the database's checks on business_application, with friendlier messages.
const applicationSchema = z.object({
  ownerName: z
    .string({ error: "Enter your full name." })
    .trim()
    .min(1, { error: "Enter your full name." })
    .max(120, { error: "Use 120 characters or fewer." }),
  // Spaces, dashes and brackets are allowed while typing and removed here: +961 70 123 456 -> +96170123456.
  phone: z
    .string({ error: "Enter your phone number." })
    .transform((value) => value.replace(/[\s\-().]/g, ""))
    .pipe(
      z.string().regex(/^\+[0-9]{6,15}$/, {
        error: "Enter the phone number with its country code, like +961 70 123 456.",
      }),
    ),
  businessType: z.enum(BUSINESS_TYPES, { error: "Choose your business type." }),
  city: z
    .string({ error: "Enter your city or address." })
    .trim()
    .min(1, { error: "Enter your city or address." })
    .max(200, { error: "Use 200 characters or fewer." }),
  employees: z.enum(EMPLOYEE_RANGES, { error: "Choose the number of employees." }).nullish().transform((v) => v ?? null),
  notes: z
    .string()
    .trim()
    .max(1000, { error: "Use 1000 characters or fewer." })
    .nullish()
    .transform((v) => v || null),
});

// GET /api/applications/mine
// { status, suspendedReason, isOwner, application }: works whatever the business's status.
export async function getMine(_req: Request, res: Response) {
  res.json(await getMyApplication(res.locals.db));
}

// POST /api/applications  (the owner, while the business is applying or declined)
// Sends the form; the business becomes pending. Answers with the same shape as /mine.
export async function submit(req: Request, res: Response) {
  const input = parse(applicationSchema, req.body);
  await submitApplication(res.locals.db, input);
  res.status(201).json(await getMyApplication(res.locals.db));
}
