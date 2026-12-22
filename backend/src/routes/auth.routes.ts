import { Router } from "express";
import {
  forgotPassword,
  login,
  logout,
  refresh,
  resendVerificationEmail,
  resetPassword,
  signUp,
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
// Sending a new account's confirmation email again (its link confirms the email).
router.post("/resend-verification", resendVerificationEmail);
router.post("/logout", requireAuth, logout);

export default router;