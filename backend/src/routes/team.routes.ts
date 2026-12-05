import { Router } from "express";
import {
  getInvitationByToken,
  getInvitations,
  inviteMember,
  revokeInvitation,
} from "../controllers/invitations.controller.js";
import { deleteMember, getMembers, updateMember } from "../controllers/members.controller.js";
import { createRole, getRoleById, getRoles, removeRole, updateRole } from "../controllers/roles.controller.js";
import { loadContext, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

const manage = requirePermission("members.manage");

// Roles: named sets of permissions the owner gives to members.
// Everyone in the business can see the roles; only members.manage can change them.
export const roleRoutes = Router();
roleRoutes.use(requireAuth, loadContext);
roleRoutes.get("/", getRoles);
roleRoutes.get("/:roleId", getRoleById);
roleRoutes.post("/", manage, createRole);
roleRoutes.put("/:roleId", manage, updateRole);
roleRoutes.delete("/:roleId", manage, removeRole);

// Members: the people in the business.
export const memberRoutes = Router();
memberRoutes.use(requireAuth, loadContext);
memberRoutes.get("/", getMembers);
memberRoutes.patch("/:memberId", manage, updateMember);
memberRoutes.delete("/:memberId", manage, deleteMember);

// Invitations. lookup is public: the person opening an invite link has no account yet.
export const invitationRoutes = Router();
invitationRoutes.post("/lookup", getInvitationByToken);
invitationRoutes.use(requireAuth, loadContext, manage);
invitationRoutes.get("/", getInvitations);
invitationRoutes.post("/", inviteMember);
invitationRoutes.delete("/:invitationId", revokeInvitation);
