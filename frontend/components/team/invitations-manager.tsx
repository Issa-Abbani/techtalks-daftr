"use client";

import { useEffect, useRef, useState } from "react";
import { MailPlus, RefreshCw, UserPlus, X } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { InviteDialog } from "@/components/team/invite-dialog";
import { Email, IconButton, NoticeLine, Row, useInviting, useNotice } from "@/components/team/team-parts";
import { Button } from "@/components/ui/button";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Invitation, Member, Role } from "@/lib/team";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { canManageTeam, useMe } from "@/lib/me";
import { rolesWithCounts, teamApiFor, type SampleTeam } from "@/lib/team-api";

type InvitationsManagerProps = {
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
 * Settings > Invitations: invite someone and send them the link (WhatsApp, email or copied),
 * see the open invitations and when their links stop working, make a new link for one (an
 * expired one, or a lost message), or cancel one. Shares the in-memory team with the Team page.
 */
export function InvitationsManager({ lang, seed, business, strings, closeLabel, sampleLabel, dataStatus }: InvitationsManagerProps) {
  const text = strings.invitations;
  const [api] = useState(() => teamApiFor(seed, lang));
  const me = useMe(!USE_SAMPLE_DATA);
  const shopName = USE_SAMPLE_DATA ? business : (me?.organization.name ?? "");
  // Only people who manage the team (the owner, or a role with members.manage) can invite.
  const canManage = USE_SAMPLE_DATA || (me !== null && canManageTeam(me));
  const [loaded, setLoaded] = useState(USE_SAMPLE_DATA);
  const [loadFailed, setLoadFailed] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>(seed.invitations);
  // For the invite form: the roles to choose from, and the people already in the team.
  const [roles, setRoles] = useState<Role[]>(() => rolesWithCounts(seed.roles, seed.members, lang));
  const [members, setMembers] = useState<Member[]>(seed.members);
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((current) => current + 1);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  // The invitation being cancelled. Stays set while the modal animates closed.
  const [cancelling, setCancelling] = useState<Invitation>();

  const { notice, noticeRef, announce, handleModalClosed } = useNotice();
  const inviting = useInviting(api, strings, announce, refresh);
  const busy = useRef(false);

  // Which reload the lists on screen come from: while a reload runs (after a change) and takes a
  // while, the lists show their skeleton.
  const [shownVersion, setShownVersion] = useState(version);
  const slow = useSlowLoading(String(version), String(shownVersion));

  useEffect(() => {
    let stale = false;
    Promise.all([api.listInvitations(), api.listRoles(), api.listMembers()]).then(
      ([nextInvitations, nextRoles, nextMembers]) => {
        if (stale) return;
        setShownVersion(version);
        setInvitations(nextInvitations);
        setRoles(nextRoles);
        setMembers(nextMembers);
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

  async function newLink(invitation: Invitation) {
    if (busy.current) return;
    // An invitation whose role was deleted can't be renewed; the database deletes those with it.
    if (!invitation.role) return;
    busy.current = true;
    const outcome = await inviting.reissue(invitation.email, invitation.role.id);
    busy.current = false;
    if ("error" in outcome) {
      const message =
        outcome.error === "roleGone"
          ? strings.messages.roleGone
          : outcome.error === "planLimit"
            ? strings.inviteForm.errors.planLimit
            : strings.messages.failed;
      announce({ tone: "danger", text: message }, true);
      return;
    }
    // The modal opens straight on the new link.
    setInviteOpen(true);
  }

  async function confirmCancel() {
    if (!cancelling || busy.current) return;
    busy.current = true;
    try {
      await api.cancelInvitation(cancelling.id);
      announce({ tone: "success", text: fill(strings.messages.invitationCancelled, { person: cancelling.email }) });
    } catch {
      announce({ tone: "danger", text: strings.messages.failed });
    } finally {
      busy.current = false;
    }
    refresh();
    setCancelOpen(false);
  }

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-base text-muted-foreground">{text.subheading}</p>
        {canManage ? (
          <Button type="button" onClick={() => setInviteOpen(true)} className={mainButtonClass}>
            <UserPlus className="size-5" aria-hidden />
            {strings.invite}
          </Button>
        ) : null}
      </div>

      <NoticeLine notice={notice} noticeRef={noticeRef} />

      <Card id="invitations" title={text.title} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
        {loadFailed ? (
          <LoadFailed strings={dataStatus} onRetry={refresh} />
        ) : slow || !loaded ? (
          <SkeletonRows count={Math.max(invitations.length, 1)} label={strings.loading} />
        ) : invitations.length === 0 ? (
          <EmptyState Icon={MailPlus} title={text.empty.title} line={text.empty.line} example>
            {canManage ? (
              <Button type="button" variant="outline" onClick={() => setInviteOpen(true)} className={mainButtonClass}>
                {strings.invite}
              </Button>
            ) : null}
          </EmptyState>
        ) : (
          <ul data-stagger className="flex flex-col divide-y divide-border" data-testid="invitations">
            {invitations.map((invitation) => (
              <Row
                key={invitation.id}
                title={<Email address={invitation.email} />}
                lines={[
                  invitation.role ? <span className="font-medium text-ink">{invitation.role.name}</span> : null,
                  invitation.isExpired ? (
                    <span className="inline-flex rounded-full bg-danger-soft px-2.5 py-0.5 text-[13px] font-semibold text-danger">
                      {text.expired}
                    </span>
                  ) : (
                    fill(text.expires, { date: formatDate(lang, invitation.expiresAt.slice(0, 10)) })
                  ),
                ]}
                actions={
                  <>
                    {invitation.role ? (
                      <IconButton label={fill(text.newLink, { person: invitation.email })} onClick={() => newLink(invitation)}>
                        <RefreshCw className="size-5" aria-hidden />
                      </IconButton>
                    ) : null}
                    <IconButton
                      danger
                      label={fill(text.cancel, { person: invitation.email })}
                      onClick={() => {
                        setCancelling(invitation);
                        setCancelOpen(true);
                      }}
                    >
                      <X className="size-5" aria-hidden />
                    </IconButton>
                  </>
                }
              />
            ))}
          </ul>
        )}
      </Card>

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
      <ConfirmDeleteDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={fill(strings.cancelInvitation.title, { person: cancelling?.email ?? "" })}
        line={strings.cancelInvitation.line}
        confirmLabel={strings.cancelInvitation.confirm}
        cancelLabel={strings.cancelInvitation.cancel}
        closeLabel={closeLabel}
        onConfirm={confirmCancel}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
