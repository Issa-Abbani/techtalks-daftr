import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { HttpError } from "../lib/http-error.js";
import { passwordProblems } from "../lib/password.js";
import { emailSchema, parse } from "../lib/validate.js";
import { lookupInvitation } from "../services/invitations.services.js";
import {
  signUpUser,
  loginUser,
  requestPasswordReset,
  completePasswordReset,
  refreshSession,
  resendVerification,
  signOutSession,
  verifyEmailCode,
} from "../services/auth.services.js";

const signUpSchema = z
  .object({
    email: emailSchema,
    password: z.string({ error: "Enter a password." }).superRefine((password, ctx) => {
      for (const message of passwordProblems(password)) ctx.addIssue({ code: "custom", message });
    }),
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
  // The one rule that needs the email: the password mustn't contain the part before the @.
  .superRefine((b, ctx) => {
    if (passwordProblems(b.password, b.email).length > passwordProblems(b.password).length) {
      ctx.addIssue({ code: "custom", message: "Don't use your email name in the password.", path: ["password"] });
    }
  })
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
  /** From a reset link. Or send email and code (from the reset email) instead. */
  token_hash?: string;
  email?: string;
  code?: string;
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
    const { token_hash, email, code, newPassword } = req.body;
    const withLink = typeof token_hash === "string" && token_hash.trim() !== "";
    const withCode = typeof email === "string" && email.trim() !== "" && typeof code === "string" && /^\d{6}$/.test(code);

    if ((!withLink && !withCode) || typeof newPassword !== "string") {
      res.status(400).json({
        message: "A recovery token (or the email and its 6-digit code) and a new password are required",
      });
      return;
    }

    const problems = passwordProblems(newPassword, withCode ? email : "");
    if (problems.length) {
      throw new HttpError(
        400,
        problems[0]!,
        "validation_error",
        problems.map((message) => ({ field: "newPassword", message })),
      );
    }

    const { error } = await completePasswordReset(
      withLink ? { tokenHash: token_hash!.trim() } : { email: email!.trim().toLowerCase(), code: code! },
      newPassword
    );

    if (error) {
      res.status(400).json({
        message: "Invalid or expired recovery link or code",
        code: "reset_invalid",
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

const refreshSchema = z.object({
  refreshToken: z.string({ error: "A refresh token is required." }).min(1, { error: "A refresh token is required." }),
});

// POST /api/auth/refresh  { refreshToken } -> { session }
// Swaps the refresh token from log-in (or the last refresh) for a new session.
// Each refresh token works once; keep the new one.
export async function refresh(req: Request, res: Response) {
  const { refreshToken } = parse(refreshSchema, req.body);
  const { data, error } = await refreshSession(refreshToken);
  if (error || !data.session) {
    throw new HttpError(401, "Your session has ended. Log in again.", "session_expired");
  }
  res.json({ session: data.session });
}

const codeSchema = z.object({
  email: emailSchema,
  code: z.string({ error: "Enter the 6-digit code." }).regex(/^\d{6}$/, { error: "Enter the 6-digit code." }),
});

// POST /api/auth/verify-email  { email, code } -> { session }
// Confirms a new account with the code from the sign-up email, and signs them in.
export async function verifyEmail(req: Request, res: Response) {
  const { email, code } = parse(codeSchema, req.body);
  const { data, error } = await verifyEmailCode(email, code);
  if (error || !data.session) {
    throw new HttpError(400, "That code is wrong or has expired. Check the email, or send a new code.", "code_invalid");
  }
  res.json({ session: data.session });
}

// POST /api/auth/resend-verification  { email }
// Sends the sign-up email again. Answers the same whether or not the account exists.
export async function resendVerificationEmail(req: Request, res: Response) {
  const { email } = parse(z.object({ email: emailSchema }), req.body);
  const { error } = await resendVerification(email);
  if (error?.status === 429) {
    throw new HttpError(429, "Wait a minute before asking for another code.", "too_many_requests");
  }
  if (error) console.error("resend failed:", error.code, error.message);
  res.json({ message: "If that account is waiting for confirmation, a new code is on its way." });
}

// POST /api/auth/logout  (signed in)
// Ends this session: its refresh token stops working.
export async function logout(_req: Request, res: Response) {
  const { error } = await signOutSession(res.locals.accessToken);
  if (error) console.error("logout failed:", error.code, error.message);
  res.status(204).end();
}
