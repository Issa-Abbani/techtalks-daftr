"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { CircleAlert } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { SelectBox } from "@/components/app/select-box";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import {
  PERMISSIONS,
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  findRole,
  validateRole,
  type Permission,
  type Role,
  type RoleFormErrors,
  type RoleInput,
} from "@/lib/team";
import { cn } from "@/lib/utils";

type RoleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The role being edited, or undefined to add one. */
  role?: Role;
  /** The business's roles, to warn about a name that's already taken. */
  roles: Role[];
  strings: Dictionary["team"];
  closeLabel: string;
  /** Saves the role. Resolves once it's saved, or the error to show. */
  onSave: (input: RoleInput) => Promise<string | undefined>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * "Add a role" and "Edit Cashier": a name, an optional description, and the things people with
 * this role can do, one tick each, worded for shop owners ("Record sales", not "sales.create").
 */
export function RoleDialog({ open, onOpenChange, role, roles, strings, closeLabel, onSave, onCloseAutoFocus }: RoleDialogProps) {
  const text = strings.roleForm;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={role ? fill(text.editTitle, { role: role.name }) : text.addTitle}
      description={text.line}
      closeLabel={closeLabel}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new key for each role (or a new one) starts the form fresh. */}
      <RoleForm key={role?.id ?? "new"} role={role} roles={roles} strings={strings} onSave={onSave} onCancel={() => onOpenChange(false)} />
    </Modal>
  );
}

function RoleForm({
  role,
  roles,
  strings,
  onSave,
  onCancel,
}: Pick<RoleDialogProps, "role" | "roles" | "strings" | "onSave"> & { onCancel: () => void }) {
  const text = strings.roleForm;
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [permissions, setPermissions] = useState<Permission[]>(role?.permissions ?? []);
  const [errors, setErrors] = useState<RoleFormErrors>({});
  // The name's error, filled in ("A role with this name already exists: Cashier."), or a save problem.
  const [nameError, setNameError] = useState<string>();
  const saving = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const permissionsRef = useRef<HTMLFieldSetElement>(null);
  const permissionsErrorId = useId();

  function takenMessage(value: string) {
    const existing = value.trim() ? findRole(roles, value.trim().replace(/\s+/g, " "), role?.id) : undefined;
    return existing ? fill(text.errors.taken, { role: existing.name }) : undefined;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const checked = validateRole({ name, description, permissions }, roles, role?.id);
    if ("errors" in checked) {
      const message =
        checked.errors.name === "taken"
          ? fill(text.errors.taken, { role: checked.existing?.name ?? "" })
          : checked.errors.name && text.errors[checked.errors.name];
      // Show the errors first, so a screen reader hears them when focus lands on the field.
      flushSync(() => {
        setErrors(checked.errors);
        setNameError(message);
      });
      if (checked.errors.name) nameRef.current?.focus();
      else permissionsRef.current?.querySelector("input")?.focus();
      return;
    }

    saving.current = true;
    try {
      const problem = await onSave(checked.role);
      if (problem) {
        flushSync(() => setNameError(problem));
        nameRef.current?.focus();
      }
    } finally {
      saving.current = false;
    }
  }

  function toggle(key: Permission, checked: boolean) {
    setPermissions((current) => (checked ? [...current, key] : current.filter((existing) => existing !== key)));
    setErrors((current) => ({ ...current, permissions: undefined }));
  }

  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField
        ref={nameRef}
        label={text.nameLabel}
        name="name"
        value={name}
        placeholder={text.namePlaceholder}
        maxLength={ROLE_NAME_MAX}
        autoComplete="off"
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
          // Only "already exists" shows while typing: an empty or half-typed name is normal.
          setNameError(takenMessage(event.target.value));
        }}
      />
      <TextAreaField
        label={text.descriptionLabel}
        optionalLabel={text.optional}
        name="description"
        value={description}
        rows={2}
        maxLength={ROLE_DESCRIPTION_MAX}
        placeholder={text.descriptionPlaceholder}
        onChange={(event) => setDescription(event.target.value)}
        className="resize-none"
      />
      <fieldset
        ref={permissionsRef}
        aria-describedby={errors.permissions ? permissionsErrorId : undefined}
        className="flex flex-col gap-1"
      >
        <legend className="mb-1 text-sm font-medium text-ink">{text.permissionsLabel}</legend>
        {PERMISSIONS.map((key) => (
          <SelectBox
            key={key}
            checked={permissions.includes(key)}
            onChange={(checked) => toggle(key, checked)}
            // The whole row ticks the box; the words sit beside it, the description under the name.
            className="w-full items-start justify-start px-2 py-2.5 [&>span:first-of-type]:mt-0.5"
          >
            <span className="flex flex-col">
              <span className="text-base font-medium text-ink">{strings.permissions[key].label}</span>
              <span className="text-sm font-normal text-muted-foreground">{strings.permissions[key].description}</span>
            </span>
          </SelectBox>
        ))}
        {errors.permissions ? (
          <p id={permissionsErrorId} className="flex items-start gap-2 text-sm font-medium text-danger-solid">
            <CircleAlert className="mt-px size-[18px] shrink-0" aria-hidden />
            {text.errors.permissionsRequired}
          </p>
        ) : null}
      </fieldset>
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
