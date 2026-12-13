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
 * The page isn't connected to the backend yet, so createSampleTeamApi() keeps the team in memory
 * (it resets when the page reloads). To connect it, write a version of TeamApi that calls the
 * endpoints above; the page won't need to change.
 */

export type TeamResult<T, E extends string> = ({ ok: true } & T) | { ok: false; error: E };

export type TeamApi = {
  listMembers(): Promise<Member[]>;
  /** Gives someone a role, or takes it away (roleId null). */
  setMemberRole(memberId: string, roleId: string | null): Promise<TeamResult<{ member: Member }, "memberGone" | "roleGone">>;
  removeMember(memberId: string): Promise<TeamResult<object, "memberGone">>;
  listInvitations(): Promise<Invitation[]>;
  invite(email: string, roleId: string): Promise<TeamResult<{ invitation: Invitation; inviteUrl: string }, "emailTaken" | "roleGone">>;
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
