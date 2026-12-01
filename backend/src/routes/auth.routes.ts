import { Router } from "express";
import { signUp, login } from "../controllers/auth.controller.js";

const router = Router();

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

router.post("/signup", signUp);
router.post("/login", login);

export default router;