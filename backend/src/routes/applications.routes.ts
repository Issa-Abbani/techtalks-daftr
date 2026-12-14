import { Router } from "express";
import { getMine, submit } from "../controllers/applications.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

// Open to businesses that aren't approved yet: this is how they apply.
// The database decides who may do what (only the owner sends, only from applying or declined).
export const applicationRoutes = Router();
applicationRoutes.use(requireAuth);
applicationRoutes.get("/mine", getMine);
applicationRoutes.post("/", submit);
