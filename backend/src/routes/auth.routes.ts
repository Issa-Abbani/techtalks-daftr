import { Router } from "express";
import { signUp, login,   forgotPassword, resetPassword } from "../controllers/auth.controller.js";

const router = Router();

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

//Auth routes
router.post("/signup", signUp);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.patch("/reset-password", resetPassword);

export default router;