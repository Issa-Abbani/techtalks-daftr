import type { Request, Response, NextFunction } from "express";
import { signUpUser, loginUser } from "../services/auth.services.js";

interface SignUpBody {
  email: string;
  password: string;
  fullName: string;
}

interface LoginBody {
  email: string;
  password: string;
}

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

export async function signUp(
  req: Request<{}, {}, SignUpBody>,
  res: Response,
  next: NextFunction
) {
  try {
    const { email, password, fullName } = req.body;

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

export async function login(
  req: Request<{}, {}, LoginBody>,
  res: Response,
  next: NextFunction
) {
  try {
    const { email, password } = req.body;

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