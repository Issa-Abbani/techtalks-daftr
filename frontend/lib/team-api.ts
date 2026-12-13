import { ApiError, api } from "@/lib/api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { sortByName } from "@/lib/products";
import { findRole, type Invitation, type Member, type Role, type RoleInput, type RoleRef } from "@/lib/team";

/*
 * How the Team page gets and changes its data, written the way the backend works:
 *   listMembers       GET /api/members (owner first, then by when they joined)
 *   setMemberRole     PATCH /api/members/:id { roleId } (members.manage). The owner has no role:
 *                     403 member_is_owner. A role deleted meanwhile is "roleGone".
 *   removeMember      DELETE /api/members/:id (members.manage): also deletes their login, so the
 *                     email can be invited again. The owner can't be removed.
 *   listInvitations   GET /api/invitations: open invitations, newest first, expired ones flagged
 *   invite            POST /api/invitations { email, roleId }: replaces any open invitation for
 *                     that email and returns its link. The link is shown only this once (the
 *                     database keeps a hash). An email that already has an account is "emailTaken".
 *   cancelInvitation  DELETE /api/invitations/:id
 *   listRoles         GET /api/roles, by name, with how many people have each
 *   saveRole          POST /api/roles or PUT /api/roles/:id { name, description, permissions }.
 *                     A name another role has (unique, ignoring case) is "roleTaken".
 *   deleteRole        DELETE /api/roles/:id. A role people still have is "roleInUse" (409).
 *
 * createBackendTeamApi() calls those endpoints as the signed-in user. createSampleTeamApi() keeps a
 * sample team in memory instead (it resets when the page reloads), for sample builds and the
 * browser tests. teamApiFor() picks between them (lib/data-source.ts).
 */

export type TeamResult<T, E extends string> = ({ ok: true } & T) | { ok: false; error: E };

export type TeamApi = {
  listMembers(): Promise<Member[]>;
  /** Gives someone a role, or takes it away (roleId null). */
  setMemberRole(memberId: string, roleId: string | null): Promise<TeamResult<{ member: Member }, "memberGone" | "roleGone">>;
  removeMember(memberId: string): Promise<TeamResult<object, "memberGone">>;
  listInvitations(): Promise<Invitation[]>;
  invite(email: string, roleId: string): Promise<TeamResult<{ invitation: Invitation; inviteUrl: string }, "emailTaken" | "roleGone" | "planLimit">>;
  cancelInvitation(invitationId: string): Promise<void>;
  listRoles(): Promise<Role[]>;
  /** Adds a role, or changes the one with `id`. `input` is already checked (validateRole). */
  saveRole(input: RoleInput, id?: string): Promise<TeamResult<{ role: Role }, "roleTaken" | "roleGone">>;
  deleteRole(roleId: string): Promise<TeamResult<object, "roleInUse" | "roleGone">>;
};

export type SampleTeam = {
  members: Member[];
  invitations: Invitation[];
  /** Roles without their member counts: worked out from the members. */
  roles: Omit<Role, "memberCount">[];
};

/** How long an invitation link works, like the database's default (7 days). */
const INVITE_DAYS = 7;

/** Roles with how many people have each, by name: what GET /api/roles returns. */
export function rolesWithCounts(roles: Omit<Role, "memberCount">[], members: Member[], lang: string): Role[] {
  return sortByName(
    roles.map((role) => ({ ...role, memberCount: members.filter((member) => member.role?.id === role.id).length })),
    lang
  );
}

/** The in-memory stand-in for the team endpoints, starting from `seed`. */
export function createSampleTeamApi(seed: SampleTeam, lang: string): TeamApi {
  let members = seed.members.map((member) => ({ ...member }));
  let invitations = seed.invitations.map((invitation) => ({ ...invitation }));
  let roles = seed.roles.map((role) => ({ ...role, permissions: [...role.permissions] }));
  let nextId = 1;

  const refOf = (role: { id: string; name: string }): RoleRef => ({ id: role.id, name: role.name });
  const copyMember = (member: Member): Member => ({ ...member, role: member.role && { ...member.role } });

  return {
    async listMembers() {
      return members.map(copyMember);
    },

    async setMemberRole(memberId, roleId) {
      const member = members.find((candidate) => candidate.id === memberId);
      if (!member || member.isOwner) return { ok: false, error: "memberGone" };
      const role = roleId === null ? null : roles.find((candidate) => candidate.id === roleId);
      if (role === undefined) return { ok: false, error: "roleGone" };
      const updated: Member = { ...member, role: role && refOf(role) };
      members = members.map((candidate) => (candidate.id === memberId ? updated : candidate));
      return { ok: true, member: copyMember(updated) };
    },

    async removeMember(memberId) {
      const member = members.find((candidate) => candidate.id === memberId);
      if (!member || member.isOwner) return { ok: false, error: "memberGone" };
      members = members.filter((candidate) => candidate.id !== memberId);
      return { ok: true };
    },

    async listInvitations() {
      const now = Date.now();
      return invitations.map((invitation) => ({
        ...invitation,
        role: invitation.role && { ...invitation.role },
        isExpired: new Date(invitation.expiresAt).getTime() <= now,
      }));
    },

    async invite(email, roleId) {
      if (members.some((member) => member.email.toLowerCase() === email.toLowerCase())) {
        return { ok: false, error: "emailTaken" };
      }
      const role = roles.find((candidate) => candidate.id === roleId);
      if (!role) return { ok: false, error: "roleGone" };

      const invitation: Invitation = {
        id: `invitation-new-${nextId++}`,
        email,
        role: refOf(role),
        expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        isExpired: false,
      };
      // A new invitation for the same email replaces the open one, newest first.
      invitations = [invitation, ...invitations.filter((existing) => existing.email !== email)];
      const token = crypto.randomUUID().replace(/-/g, "");
      // The same link the backend makes (inviteUrl): /signup sends the visitor to their language.
      const inviteUrl = `${window.location.origin}/signup?invite=${token}`;
      return { ok: true, invitation: { ...invitation, role: refOf(role) }, inviteUrl };
    },

    async cancelInvitation(invitationId) {
      invitations = invitations.filter((invitation) => invitation.id !== invitationId);
    },

    async listRoles() {
      return rolesWithCounts(roles, members, lang).map((role) => ({ ...role, permissions: [...role.permissions] }));
    },

    async saveRole(input, id) {
      const existing = findRole(roles, input.name, id);
      if (existing) return { ok: false, error: "roleTaken" };
      if (id && !roles.some((role) => role.id === id)) return { ok: false, error: "roleGone" };

      const saved = { id: id ?? `role-new-${nextId++}`, ...input, permissions: [...input.permissions] };
      roles = id ? roles.map((role) => (role.id === id ? saved : role)) : [...roles, saved];
      // People and invitations show the role's new name.
      const ref = refOf(saved);
      members = members.map((member) => (member.role?.id === saved.id ? { ...member, role: ref } : member));
      invitations = invitations.map((invitation) =>
        invitation.role?.id === saved.id ? { ...invitation, role: ref } : invitation
      );
      const role = rolesWithCounts([saved], members, lang)[0];
      return { ok: true, role: { ...role, permissions: [...role.permissions] } };
    },

    async deleteRole(roleId) {
      if (!roles.some((role) => role.id === roleId)) return { ok: false, error: "roleGone" };
      if (members.some((member) => member.role?.id === roleId)) return { ok: false, error: "roleInUse" };
      roles = roles.filter((role) => role.id !== roleId);
      // Its open invitations can't be accepted any more (the database deletes them with the role).
      invitations = invitations.filter((invitation) => invitation.role?.id !== roleId);
      return { ok: true };
    },
  };
}

// One sample team per language for the whole visit (not across reloads), like the other pages.
const sampleApis = new Map<string, TeamApi>();

export function sampleTeamApi(seed: SampleTeam, lang: string): TeamApi {
  let api = sampleApis.get(lang);
  if (!api) {
    api = createSampleTeamApi(seed, lang);
    sampleApis.set(lang, api);
  }
  return api;
}

/* ---------- The real API: the backend's /api/members, /api/invitations and /api/roles ---------- */

/** The error code of a failed request, or undefined when it wasn't the backend saying no. */
const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/** The team endpoints on the backend, as the signed-in user. */
export function createBackendTeamApi(): TeamApi {
  return {
    listMembers: () => api<Member[]>("/api/members"),

    async setMemberRole(memberId, roleId) {
      try {
        const member = await api<Member>(`/api/members/${memberId}`, { method: "PATCH", body: { roleId } });
        return { ok: true, member };
      } catch (error) {
        const code = codeOf(error);
        if (code === "member_not_found" || code === "member_is_owner") return { ok: false, error: "memberGone" };
        // A deleted role fails the database's foreign key: 409 in_use.
        if (code === "in_use" || code === "role_not_found") return { ok: false, error: "roleGone" };
        throw error;
      }
    },

    async removeMember(memberId) {
      try {
        await api(`/api/members/${memberId}`, { method: "DELETE" });
        return { ok: true };
      } catch (error) {
        const code = codeOf(error);
        if (code === "member_not_found" || code === "member_is_owner") return { ok: false, error: "memberGone" };
        throw error;
      }
    },

    async listInvitations() {
      try {
        return await api<Invitation[]>("/api/invitations");
      } catch (error) {
        // Only people who manage the team see invitations; for anyone else there are none to show.
        if (error instanceof ApiError && error.status === 403) return [];
        throw error;
      }
    },

    async invite(email, roleId) {
      try {
        const result = await api<{ invitation: Invitation; inviteUrl: string }>("/api/invitations", {
          method: "POST",
          body: { email, roleId },
        });
        return { ok: true, ...result };
      } catch (error) {
        const code = codeOf(error);
        if (code === "email_taken") return { ok: false, error: "emailTaken" };
        if (code === "group_not_found" || code === "role_not_found") return { ok: false, error: "roleGone" };
        // The business's plan has no room for another person (402 plan_limit:members).
        if (code?.startsWith("plan_limit")) return { ok: false, error: "planLimit" };
        throw error;
      }
    },

    async cancelInvitation(invitationId) {
      try {
        await api(`/api/invitations/${invitationId}`, { method: "DELETE" });
      } catch (error) {
        // Already cancelled or accepted: that's what was wanted.
        if (codeOf(error) !== "invitation_not_found") throw error;
      }
    },

    listRoles: () => api<Role[]>("/api/roles"),

    async saveRole(input, id) {
      try {
        const role = await api<Role>(id ? `/api/roles/${id}` : "/api/roles", { method: id ? "PUT" : "POST", body: input });
        return { ok: true, role };
      } catch (error) {
        const code = codeOf(error);
        if (code === "already_exists") return { ok: false, error: "roleTaken" };
        if (code === "role_not_found") return { ok: false, error: "roleGone" };
        throw error;
      }
    },

    async deleteRole(roleId) {
      try {
        await api(`/api/roles/${roleId}`, { method: "DELETE" });
        return { ok: true };
      } catch (error) {
        const code = codeOf(error);
        if (code === "in_use") return { ok: false, error: "roleInUse" };
        if (code === "role_not_found") return { ok: false, error: "roleGone" };
        throw error;
      }
    },
  };
}

let backendApi: TeamApi | null = null;

/**
 * The team API the screens use: the backend, or the in-memory sample team in a sample build
 * (lib/data-source.ts). `seed` and `lang` are only used by the sample team.
 */
export function teamApiFor(seed: SampleTeam, lang: string): TeamApi {
  if (USE_SAMPLE_DATA) return sampleTeamApi(seed, lang);
  backendApi ??= createBackendTeamApi();
  return backendApi;
}

/** No team yet: what real builds start from, until the backend answers. */
export const EMPTY_TEAM: SampleTeam = { members: [], invitations: [], roles: [] };
