import type { RequestHandler } from "express";
import { supabase } from "../config/supabase.js";

export const requireAuth: RequestHandler = async (
  req,
  res,
  next
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      res.status(401).json({
        message: "Authentication required",
      });
      return;
    }

    const token = authHeader.slice(7);

    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      res.status(401).json({
        message: "Invalid or expired token",
      });
      return;
    }

    res.locals.user = data.user;
    res.locals.accessToken = token;

    next();
  } catch (error) {
    next(error);
  }
};