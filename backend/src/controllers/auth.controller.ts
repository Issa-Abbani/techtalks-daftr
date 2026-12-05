import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { HttpError } from "../lib/http-error.js";
import { emailSchema, parse } from "../lib/validate.js";
import { lookupInvitation } from "../services/invitations.services.js";
import {
  signUpUser,
  loginUser,
  requestPasswordReset,
  completePasswordReset,
} from "../services/auth.services.js";

const signUpSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ error: "Enter a password." })
      .min(8, { error: "Password must contain at least 8 characters." })
      .max(72, { error: "Use 72 characters or fewer." }),
    organizationName: z.string().trim().max(120, { error: "Use 120 characters or fewer." }).optional(),
    // Older name for organizationName, still sent by the current sign-up form.
    fullName: z.string().trim().max(120, { error: "Use 120 characters or fewer." }).optional(),
    currency: z.enum(["USD", "LBP"], { error: "Currency must be USD or LBP." }).optional(),
    inviteToken: z.string().trim().min(1).max(200).optional(),
  })
  .transform(({ fullName, organizationName, ...rest }) => ({
    ...rest,
    organizationName: organizationName || fullName || undefined,
  }))
  .refine((b) => Boolean(b.organizationName) !== Boolean(b.inviteToken), {
    error: "Enter your business name, or open the invitation link you were sent.",
    path: ["organizationName"],
  });

interface LoginBody {
  email: string;
  password: string;
}

interface ForgotPasswordBody {
  email: string;
}

interface ResetPasswordBody {
  token_hash: string;
  newPassword: string;
}

// POST /api/auth/signup
// { email, password, organizationName, currency? }  creates a new business, owned by this user.
// { email, password, inviteToken }                  joins the business that sent the invitation.
export async function signUp(req: Request, res: Response) {
  const body = parse(signUpSchema, req.body);

  // Check the invitation here: if the database trigger rejects it, Supabase
  // only reports "Database error creating new user".
  if (body.inviteToken) {
    const invitation = await lookupInvitation(body.inviteToken);
    if (invitation.email !== body.email) {
      throw new HttpError(400, `This invitation was sent to ${invitation.email}. Sign up with that email.`, "invitation_email_mismatch");
    }
  }

  const { data, error } = await signUpUser(
    body.inviteToken
      ? { email: body.email, password: body.password, inviteToken: body.inviteToken }
      : { email: body.email, password: body.password, organizationName: body.organizationName!, currency: body.currency },
  );

  if (error) {
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      throw new HttpError(409, "An account with this email already exists.", "already_exists");
    }
    if (error.code === "weak_password") {
      throw new HttpError(400, error.message, "weak_password");
    }
    // Anything else (including a trigger failure) is ours, not the user's.
    console.error("signUp failed:", error.code, error.message);
    throw new HttpError(500, "Could not create your account. Please try again.", "signup_failed");
  }

  res.status(201).json({
    message: "Registration successful",
    user: data.user,
    session: data.session,
  });
}

// POST /api/auth/login
export async function login(
  req: Request<{}, {}, LoginBody>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { email, password } = req.body;

    if (typeof email !== "string" || typeof password !== "string") {
      res.status(400).json({ message: "Email and password are required" });
      return;
    }

    const { data, error } = await loginUser({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      res.status(401).json({
        message: "Invalid email or password",
      });
      return;
    }

    res.status(200).json({
      message: "Login successful",
      user: data.user,
      session: data.session,
    });
  } catch (error) {
    next(error);
  }
}

// POST /api/auth/forgot-password
export async function forgotPassword(
  req: Request<{}, {}, ForgotPasswordBody>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { email } = req.body;

    if (typeof email !== "string" || !email.trim()) {
      res.status(400).json({
        message: "A valid email is required",
      });
      return;
    }

    const { error } = await requestPasswordReset(email.trim());

    if (error) {
      res.status(400).json({
        message: "Unable to process password reset request",
      });
      return;
    }

    res.status(200).json({
      message:
        "If an account exists with that email, a recovery email has been sent.",
    });
  } catch (error) {
    next(error);
  }
}

// PATCH /api/auth/reset-password
export async function resetPassword(
  req: Request<{}, {}, ResetPasswordBody>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { token_hash, newPassword } = req.body;

    if (
      typeof token_hash !== "string" ||
      !token_hash.trim() ||
      typeof newPassword !== "string"
    ) {
      res.status(400).json({
        message: "A recovery token and new password are required",
      });
      return;
    }

    if (newPassword.length < 8) {
      res.status(400).json({
        message: "Password must contain at least 8 characters",
      });
      return;
    }

    const { error } = await completePasswordReset(token_hash, newPassword);

    if (error) {
      res.status(400).json({
        message: "Invalid or expired recovery link",
      });
      return;
    }

    res.status(200).json({
      message: "Password updated successfully",
    });
  } catch (error) {
    next(error);
  }
}
