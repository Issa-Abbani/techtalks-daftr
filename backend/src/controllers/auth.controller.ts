import type { Request, Response, NextFunction } from "express";
import {
  signUpUser,
  loginUser,
  requestPasswordReset,
  completePasswordReset,
} from "../services/auth.services.js";

interface SignUpBody {
  email: string;
  password: string;
  fullName: string;
}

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

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

//Note 2: We have not implemented ZOD validation

// POST /api/auth/signUp
export async function signUp(
  req: Request<{}, {}, SignUpBody>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { email, password, fullName } = req.body;

    console.log("Signup");
    console.log(email, password);

    const { data, error } = await signUpUser({
      email,
      password,
      fullName,
    });

    if (error) {
      res.status(400).json({
        message: error.message,
      });
      return;
    }

    res.status(201).json({
      message: "Registration successful",
      user: data.user,
      session: data.session,
    });
  } catch (error) {
    next(error);
  }
}

// POST /api/auth/login
export async function login(
  req: Request<{}, {}, LoginBody>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { email, password } = req.body;

    console.log("Login");
    console.log(email, password);

    const { data, error } = await loginUser({
      email,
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
