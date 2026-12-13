import { Router } from "express";
import {
  forgotPassword,
  login,
  logout,
  refresh,
  resendVerificationEmail,
  resetPassword,
  signUp,
  verifyEmail,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = Router();

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

//Auth routes
router.post("/signup", signUp);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.patch("/reset-password", resetPassword);
router.post("/refresh", refresh);
// Confirming a new account's email with the code it was sent, and sending a new one.
router.post("/verify-email", verifyEmail);
router.post("/resend-verification", resendVerificationEmail);
router.post("/logout", requireAuth, logout);

export default router;