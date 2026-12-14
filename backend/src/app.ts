import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import { organizationRoutes, permissionRoutes } from "./routes/organization.routes.js";
import { invitationRoutes, memberRoutes, roleRoutes } from "./routes/team.routes.js";
import { categoryRoutes, inventoryRoutes } from "./routes/inventory.routes.js";
import { saleRoutes } from "./routes/sales.routes.js";
import { applicationRoutes } from "./routes/applications.routes.js";
import { adminRoutes } from "./routes/admin.routes.js";
import { assistantRoutes } from "./routes/assistant.routes.js";
import { errorHandler, notFound } from "./middleware/error.middleware.js";

const app = express();

app.use(cors({
  origin: process.env.FRONTEND_URL,
}));

app.use(express.json());

//Auth
app.use("/api/auth", authRoutes);

//Org
app.use("/api/organizations", organizationRoutes);
app.use("/api/permissions", permissionRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/invitations", invitationRoutes);

//Inventory
app.use("/api/inventory", inventoryRoutes);
app.use("/api/categories", categoryRoutes);

//Sales
app.use("/api/sales", saleRoutes);

//Business approval: owners apply, platform admins decide (the God dashboard)
app.use("/api/applications", applicationRoutes);
app.use("/api/admin", adminRoutes);

// The AI assistant (off unless ANTHROPIC_API_KEY is set).
app.use("/api/assistant", assistantRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
