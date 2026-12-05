import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import { organizationRoutes, permissionRoutes } from "./routes/organization.routes.js";
import { invitationRoutes, memberRoutes, roleRoutes } from "./routes/team.routes.js";
import { errorHandler, notFound } from "./middleware/error.middleware.js";

const app = express();

app.use(cors({
  origin: process.env.FRONTEND_URL,
}));

app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/permissions", permissionRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/invitations", invitationRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
