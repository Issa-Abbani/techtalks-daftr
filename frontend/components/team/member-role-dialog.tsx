"use client";

import { useRef, useState, type FormEvent } from "react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { NO_ROLE, type Member, type Role } from "@/lib/team";
import { cn } from "@/lib/utils";

type MemberRoleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The person whose role is changing. Stays set while the modal animates closed. */
  member?: Member;
  roles: Role[];
  strings: Dictionary["team"];
  closeLabel: string;
  /** Saves the new role (null: no role). Resolves once it's saved, or the error to show. */
  onSave: (roleId: string | null) => Promise<string | undefined>;
  onCloseAutoFocus?: (event: Event) => void;
};

/** "Change role for karim@…": one list of roles, plus "No role" (they keep their login but can do nothing). */
export function MemberRoleDialog({ open, onOpenChange, member, roles, strings, closeLabel, onSave, onCloseAutoFocus }: MemberRoleDialogProps) {
  const text = strings.memberRole;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={fill(text.title, { person: member?.email ?? "" })}
      description={text.line}
      closeLabel={closeLabel}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {member ? (
        <RoleForm key={member.id} member={member} roles={roles} strings={strings} onSave={onSave} onCancel={() => onOpenChange(false)} />
      ) : null}
    </Modal>
  );
}

function RoleForm({
  member,
  roles,
  strings,
  onSave,
  onCancel,
}: Pick<MemberRoleDialogProps, "roles" | "strings" | "onSave"> & { member: Member; onCancel: () => void }) {
  const text = strings.memberRole;
  const [roleId, setRoleId] = useState(member.role?.id ?? NO_ROLE);
  const [error, setError] = useState<string>();
  const saving = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    // The same role as before: nothing to save.
    if (roleId === (member.role?.id ?? NO_ROLE)) return onCancel();
    saving.current = true;
    try {
      setError(await onSave(roleId === NO_ROLE ? null : roleId));
    } finally {
      saving.current = false;
    }
  }

  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <ChoiceField
        label={text.label}
        name="roleId"
        value={roleId}
        onValueChange={(next) => {
          setRoleId(next);
          setError(undefined);
        }}
        options={[...roles.map((role) => ({ value: role.id, label: role.name })), { value: NO_ROLE, label: text.noRole }]}
        error={error}
      />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
          {text.cancel}
        </Button>
        <Button type="submit" className={buttonClass}>
          {text.save}
        </Button>
      </div>
    </form>
  );
}
