"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MailPlus, Pencil, Plus, ShieldCheck, Trash2, UserPlus } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { InviteDialog } from "@/components/team/invite-dialog";
import { MemberRoleDialog } from "@/components/team/member-role-dialog";
import { RoleDialog } from "@/components/team/role-dialog";
import { Email, IconButton, NoticeLine, Row, useInviting, useNotice } from "@/components/team/team-parts";
import { Button } from "@/components/ui/button";
import { fill, formatDate, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { invitationsSettingsPath } from "@/lib/routes";
import type { Member, Role, RoleInput } from "@/lib/team";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { canManageTeam, useMe } from "@/lib/me";
import { rolesWithCounts, teamApiFor, type SampleTeam } from "@/lib/team-api";
import { cn } from "@/lib/utils";

type TeamManagerProps = {
  lang: Locale;
  /** The sample team, for sample builds (lib/data-source.ts). Real builds pass EMPTY_TEAM and ask the backend. */
  seed: SampleTeam;
  /** The sample business's name, for the message sent with an invitation link. Real builds use the signed-in business's. */
  business: string;
  strings: Dictionary["team"];
  closeLabel: string;
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

/**
 * Settings > Team: the people in the business and their roles, how many invitations are open
 * (they have their own page, Settings > Invitations), and the roles themselves (named sets of
 * permissions). "Invite someone" is the page's main button.
 */
export function TeamManager({ lang, seed, business, strings, closeLabel, sampleLabel, dataStatus }: TeamManagerProps) {
  const [api] = useState(() => teamApiFor(seed, lang));
  const me = useMe(!USE_SAMPLE_DATA);
  const shopName = USE_SAMPLE_DATA ? business : (me?.organization.name ?? "");
  // Only people who manage the team (the owner, or a role with members.manage) get the buttons that change it.
  const canManage = USE_SAMPLE_DATA || (me !== null && canManageTeam(me));
  const [loaded, setLoaded] = useState(USE_SAMPLE_DATA);
  const [loadFailed, setLoadFailed] = useState(false);
  // The first render works from the seed, so the lists show with the page instead of after a request.
  const [members, setMembers] = useState<Member[]>(seed.members);
  const [openInvitations, setOpenInvitations] = useState(seed.invitations.length);
  const [roles, setRoles] = useState<Role[]>(() => rolesWithCounts(seed.roles, seed.members, lang));
  // Bumped after every change, to fetch everything again.
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((current) => current + 1);

  // The modals. Each "what" stays set while its modal animates closed, so the title doesn't blank.
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberRoleOpen, setMemberRoleOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [member, setMember] = useState<Member>();
  const [roleOpen, setRoleOpen] = useState(false);
  const [deleteRoleOpen, setDeleteRoleOpen] = useState(false);
  const [role, setRole] = useState<Role>();

  const { notice, noticeRef, announce, handleModalClosed } = useNotice();
  const inviting = useInviting(api, strings, announce, refresh);
  const busy = useRef(false);

  // Which reload the lists on screen come from: while a reload runs (after a change) and takes a
  // while, the lists show their skeleton.
  const [shownVersion, setShownVersion] = useState(version);
  const slow = useSlowLoading(String(version), String(shownVersion));

  useEffect(() => {
    let stale = false;
    Promise.all([api.listMembers(), api.listInvitations(), api.listRoles()]).then(
      ([nextMembers, nextInvitations, nextRoles]) => {
        if (stale) return;
        setShownVersion(version);
        setMembers(nextMembers);
        setOpenInvitations(nextInvitations.length);
        setRoles(nextRoles);
        setLoaded(true);
        setLoadFailed(false);
      },
      () => {
        if (!stale) setLoadFailed(true);
      }
    );
    return () => {
      stale = true;
    };
  }, [api, version]);

  // In the sample team, the owner is you.
  const you = USE_SAMPLE_DATA ? members.find((candidate) => candidate.isOwner)?.id : me?.profile.id;

  /* ---------- People ---------- */

  async function saveMemberRole(roleId: string | null): Promise<string | undefined> {
    if (!member) return;
    try {
      const result = await api.setMemberRole(member.id, roleId);
      refresh();
      if (!result.ok) return strings.messages[result.error];
      announce({
        tone: "success",
        text: result.member.role
          ? fill(strings.messages.roleChanged, { person: member.email, role: result.member.role.name })
          : fill(strings.messages.roleRemoved, { person: member.email }),
      });
      setMemberRoleOpen(false);
    } catch {
      return strings.messages.failed;
    }
  }

  async function confirmRemove() {
    if (!member || busy.current) return;
    busy.current = true;
    try {
      const result = await api.removeMember(member.id);
      announce(
        result.ok
          ? { tone: "success", text: fill(strings.messages.removed, { person: member.email }) }
          : { tone: "danger", text: strings.messages.memberGone }
      );
    } catch {
      announce({ tone: "danger", text: strings.messages.failed });
    } finally {
      busy.current = false;
    }
    refresh();
    setRemoveOpen(false);
  }

  /* ---------- Roles ---------- */

  async function saveRole(input: RoleInput): Promise<string | undefined> {
    try {
      const result = await api.saveRole(input, role?.id);
      refresh();
      if (!result.ok) {
        return result.error === "roleTaken"
          ? fill(strings.roleForm.errors.taken, { role: input.name })
          : strings.roleForm.errors.roleGone;
      }
      announce({
        tone: "success",
        text: fill(role ? strings.messages.roleSaved : strings.messages.roleAdded, { role: result.role.name }),
      });
      setRoleOpen(false);
    } catch {
      return strings.roleForm.errors.failed;
    }
  }

  function askDeleteRole(chosen: Role) {
    // A role people still have can't go: say so straight away instead of asking first.
    if (chosen.memberCount > 0) {
      announce(
        {
          tone: "danger",
          text: fill(strings.roles.inUse, { role: chosen.name, people: plural(lang, chosen.memberCount, strings.roles.peopleCount) }),
        },
        true
      );
      return;
    }
    setRole(chosen);
    setDeleteRoleOpen(true);
  }

  async function confirmDeleteRole() {
    if (!role || busy.current) return;
    busy.current = true;
    try {
      const result = await api.deleteRole(role.id);
      if (result.ok) {
        announce({ tone: "success", text: fill(strings.messages.roleDeleted, { role: role.name }) });
      } else if (result.error === "roleInUse") {
        // Someone was given this role after the question opened: say how many have it now.
        const people = (await api.listRoles()).find((each) => each.id === role.id)?.memberCount ?? 0;
        announce({ tone: "danger", text: fill(strings.roles.inUse, { role: role.name, people: plural(lang, people, strings.roles.peopleCount) }) });
      } else {
        announce({ tone: "danger", text: strings.messages.roleGone });
      }
    } catch {
      announce({ tone: "danger", text: strings.messages.failed });
    } finally {
      busy.current = false;
    }
    refresh();
    setDeleteRoleOpen(false);
  }

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-base text-muted-foreground">{strings.subheading}</p>
        {canManage ? (
          <Button type="button" onClick={() => setInviteOpen(true)} className={mainButtonClass}>
            <UserPlus className="size-5" aria-hidden />
            {strings.invite}
          </Button>
        ) : null}
      </div>

      <NoticeLine notice={notice} noticeRef={noticeRef} />

      {loadFailed ? (
        <LoadFailed strings={dataStatus} onRetry={refresh} />
      ) : !loaded ? (
        <SkeletonRows count={3} label={strings.loading} />
      ) : (
        <>
          <Card id="people" title={strings.people.title} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
            {slow ? <SkeletonRows count={members.length} label={strings.loading} /> : null}
            <ul data-stagger hidden={slow} className="flex flex-col divide-y divide-border" data-testid="people">
              {members.map((person) => (
                <Row
                  key={person.id}
                  title={
                    <>
                      <Email address={person.email} />
                      {person.id === you ? <span className="font-normal text-muted-foreground"> {strings.people.you}</span> : null}
                    </>
                  }
                  lines={[
                    person.isOwner ? (
                      <span className="inline-flex items-center gap-1 font-medium text-primary">
                        <ShieldCheck className="size-4" aria-hidden />
                        {strings.people.owner} · {strings.people.ownerLine}
                      </span>
                    ) : person.role ? (
                      <span className="font-medium text-ink">{person.role.name}</span>
                    ) : (
                      <span className="font-medium text-warning">{strings.people.noRole}</span>
                    ),
                    fill(strings.people.joined, { date: formatDate(lang, person.joinedAt.slice(0, 10)) }),
                  ]}
                  actions={
                    // The owner can do everything and can't be removed: nothing to change.
                    person.isOwner || !canManage ? null : (
                      <>
                        <IconButton
                          label={fill(strings.people.changeRole, { person: person.email })}
                          onClick={() => {
                            setMember(person);
                            setMemberRoleOpen(true);
                          }}
                        >
                          <Pencil className="size-5" aria-hidden />
                        </IconButton>
                        <IconButton
                          danger
                          label={fill(strings.people.remove, { person: person.email })}
                          onClick={() => {
                            setMember(person);
                            setRemoveOpen(true);
                          }}
                        >
                          <Trash2 className="size-5" aria-hidden />
                        </IconButton>
                      </>
                    )
                  }
                />
              ))}
            </ul>
          </Card>

          {/* Invitations have their own page; here, just how many are open and the way there. */}
          {canManage ? (
            <Card id="invitations" title={strings.invitations.title}>
              <p className="flex items-center gap-2 text-base text-ink" data-testid="open-invitations">
                <MailPlus className="size-5 shrink-0 text-primary" aria-hidden />
                {plural(lang, openInvitations, strings.invitations.openCount)}
              </p>
              <Button asChild variant="outline" className={cn(mainButtonClass, "self-start")}>
                <Link href={invitationsSettingsPath(lang)}>{strings.invitations.manage}</Link>
              </Button>
            </Card>
          ) : null}

          <Card id="roles" title={strings.roles.title}>
            {slow ? (
              <SkeletonRows count={Math.max(roles.length, 1)} />
            ) : roles.length === 0 ? (
              <EmptyState Icon={ShieldCheck} title={strings.roles.empty.title} line={strings.roles.empty.line} example />
            ) : (
              <ul data-stagger className="flex flex-col divide-y divide-border" data-testid="roles">
                {roles.map((each) => (
                  <Row
                    key={each.id}
                    title={each.name}
                    lines={[
                      each.description,
                      fill(strings.roles.summary, {
                        permissions: plural(lang, each.permissions.length, strings.roles.permissionCount),
                        people: plural(lang, each.memberCount, strings.roles.peopleCount),
                      }),
                    ]}
                    actions={
                      canManage ? (
                        <>
                          <IconButton
                            label={fill(strings.roles.edit, { role: each.name })}
                            onClick={() => {
                              setRole(each);
                              setRoleOpen(true);
                            }}
                          >
                            <Pencil className="size-5" aria-hidden />
                          </IconButton>
                          <IconButton danger label={fill(strings.roles.delete, { role: each.name })} onClick={() => askDeleteRole(each)}>
                            <Trash2 className="size-5" aria-hidden />
                          </IconButton>
                        </>
                      ) : null
                    }
                  />
                ))}
              </ul>
            )}
            {canManage ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setRole(undefined);
                  setRoleOpen(true);
                }}
                className={cn(mainButtonClass, "self-start")}
              >
                <Plus className="size-5" aria-hidden />
                {strings.roles.add}
              </Button>
            ) : null}
          </Card>
        </>
      )}

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        link={inviting.link}
        roles={roles}
        members={members}
        business={shopName}
        strings={strings}
        closeLabel={closeLabel}
        onInvite={inviting.invite}
        onCloseAutoFocus={(event) => {
          handleModalClosed(event);
          inviting.clearLink();
        }}
      />
      <MemberRoleDialog
        open={memberRoleOpen}
        onOpenChange={setMemberRoleOpen}
        member={member}
        roles={roles}
        strings={strings}
        closeLabel={closeLabel}
        onSave={saveMemberRole}
        onCloseAutoFocus={handleModalClosed}
      />
      <ConfirmDeleteDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title={fill(strings.removeMember.title, { person: member?.email ?? "" })}
        line={strings.removeMember.line}
        confirmLabel={strings.removeMember.confirm}
        cancelLabel={strings.removeMember.cancel}
        closeLabel={closeLabel}
        onConfirm={confirmRemove}
        onCloseAutoFocus={handleModalClosed}
      />
      <RoleDialog
        open={roleOpen}
        onOpenChange={setRoleOpen}
        role={role}
        roles={roles}
        strings={strings}
        closeLabel={closeLabel}
        onSave={saveRole}
        onCloseAutoFocus={handleModalClosed}
      />
      <ConfirmDeleteDialog
        open={deleteRoleOpen}
        onOpenChange={setDeleteRoleOpen}
        title={fill(strings.deleteRole.title, { role: role?.name ?? "" })}
        line={strings.deleteRole.line}
        confirmLabel={strings.deleteRole.confirm}
        cancelLabel={strings.deleteRole.cancel}
        closeLabel={closeLabel}
        onConfirm={confirmDeleteRole}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
