"use client";

import { useEffect, useRef, useState } from "react";
import { MailPlus, RefreshCw, UserPlus, X } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { SampleTag } from "@/components/app/sample-tag";
import { InviteDialog } from "@/components/team/invite-dialog";
import { Email, IconButton, NoticeLine, Row, useInviting, useNotice } from "@/components/team/team-parts";
import { Button } from "@/components/ui/button";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Invitation, Member, Role } from "@/lib/team";
import { rolesWithCounts, sampleTeamApi, type SampleTeam } from "@/lib/team-api";

type InvitationsManagerProps = {
  lang: Locale;
  /** The team to start with (sample data until the page uses the backend). */
  seed: SampleTeam;
  /** The business's name, for the message sent with an invitation link. */
  business: string;
  strings: Dictionary["team"];
  closeLabel: string;
  sampleLabel: string;
};

/**
 * Settings > Invitations: invite someone and send them the link (WhatsApp, email or copied),
 * see the open invitations and when their links stop working, make a new link for one (an
 * expired one, or a lost message), or cancel one. Shares the in-memory team with the Team page.
 */
export function InvitationsManager({ lang, seed, business, strings, closeLabel, sampleLabel }: InvitationsManagerProps) {
  const text = strings.invitations;
  const [api] = useState(() => sampleTeamApi(seed, lang));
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

  useEffect(() => {
    let stale = false;
    Promise.all([api.listInvitations(), api.listRoles(), api.listMembers()]).then(([nextInvitations, nextRoles, nextMembers]) => {
      if (stale) return;
      setInvitations(nextInvitations);
      setRoles(nextRoles);
      setMembers(nextMembers);
    });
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
      announce({ tone: "danger", text: outcome.error === "roleGone" ? strings.messages.roleGone : strings.messages.failed }, true);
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
        <Button type="button" onClick={() => setInviteOpen(true)} className={mainButtonClass}>
          <UserPlus className="size-5" aria-hidden />
          {strings.invite}
        </Button>
      </div>

      <NoticeLine notice={notice} noticeRef={noticeRef} />

      <Card id="invitations" title={text.title} action={<SampleTag label={sampleLabel} />}>
        {invitations.length === 0 ? (
          <EmptyState Icon={MailPlus} title={text.empty.title} line={text.empty.line} />
        ) : (
          <ul className="flex flex-col divide-y divide-border" data-testid="invitations">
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
        business={business}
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
