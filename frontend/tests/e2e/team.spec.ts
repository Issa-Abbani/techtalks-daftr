/*
 * Settings > Team (/[lang]/settings/team): people, invitations and roles.
 *
 * - The rules on their own: the role form (a name no other role has, at least one permission),
 *   the invite form (a real email, not someone already in the team, a role), and the API
 *   (role counts, a role people have can't be deleted, deleting one cancels its invitations,
 *   the owner can't be changed or removed).
 * - The page: reached from Settings; changing someone's role and removing them; inviting
 *   someone and copying the link shown once; cancelling an invitation; adding, editing and
 *   deleting roles.
 * - Phones: the page and every modal fit, with 44px tap targets. The Arabic page has no English.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { fill, formatDate, plural } from "../../lib/format";
import { sortByName } from "../../lib/products";
import { sampleTeam } from "../../lib/sample-team";
import { validateInvite, validateRole, type Permission } from "../../lib/team";
import { createSampleTeamApi } from "../../lib/team-api";
import { auditLayout, choose } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const teamFor = (lang: "en" | "ar") => sampleTeam(dictionaries[lang] as never);

test.describe("rules", () => {
  const team = teamFor("en");
  const roles = team.roles;

  test("a role needs a name of its own and at least one permission", () => {
    const role = (name: string, permissions: Permission[] = ["sales.create"], description = "") =>
      validateRole({ name, description, permissions }, roles);
    expect(role("  ", [])).toEqual({ errors: { name: "required", permissions: "required" }, existing: undefined });
    expect(role("x".repeat(61))).toMatchObject({ errors: { name: "tooLong" } });
    // Another role's name in other capitals and spacing is taken (the database's unique index).
    expect(role("  CASHIER ")).toMatchObject({ errors: { name: "taken" }, existing: { id: "role-cashier" } });
    // Its own name is fine when editing it.
    expect(validateRole({ name: "Cashier", description: "", permissions: ["sales.create"] }, roles, "role-cashier")).toMatchObject({
      role: { name: "Cashier" },
    });
    // Tidied, with the permissions in the form's order.
    expect(role("  Head   baker ", ["sales.create", "products.view"], "  Bakes  ")).toEqual({
      role: { name: "Head baker", description: "Bakes", permissions: ["products.view", "sales.create"] },
    });
  });

  test("an invitation needs a real email, not someone in the team, and a role", () => {
    const invite = (email: string, roleId = "role-cashier") => validateInvite({ email, roleId }, roles, team.members);
    expect(invite("", "")).toEqual({ errors: { email: "required", roleId: "required" } });
    expect(invite("not an email")).toEqual({ errors: { email: "invalid" } });
    expect(invite(" KARIM@buzzybeans.com ")).toEqual({ errors: { email: "member" } });
    expect(invite("new@shop.com", "role-gone")).toEqual({ errors: { roleId: "required" } });
    expect(invite("  New@Shop.com ")).toEqual({ email: "new@shop.com", roleId: "role-cashier" });
  });

  test("the API keeps role counts right and protects the owner", async () => {
    const api = createSampleTeamApi(team, "en");
    const count = async (id: string) => (await api.listRoles()).find((role) => role.id === id)?.memberCount;
    expect(await count("role-cashier")).toBe(2);

    expect(await api.setMemberRole("member-karim", "role-stock")).toMatchObject({ ok: true, member: { role: { id: "role-stock" } } });
    expect(await count("role-cashier")).toBe(1);
    expect(await count("role-stock")).toBe(2);
    expect(await api.setMemberRole("member-karim", "role-gone")).toEqual({ ok: false, error: "roleGone" });
    expect(await api.setMemberRole("member-owner", "role-cashier")).toEqual({ ok: false, error: "memberGone" });
    expect(await api.removeMember("member-owner")).toEqual({ ok: false, error: "memberGone" });

    // A role people have can't be deleted; once nobody has it, it can, and its invitations go too.
    expect(await api.deleteRole("role-cashier")).toEqual({ ok: false, error: "roleInUse" });
    expect(await api.setMemberRole("member-omar", null)).toMatchObject({ ok: true, member: { role: null } });
    expect(await api.deleteRole("role-cashier")).toEqual({ ok: true });
    expect((await api.listInvitations()).some((invitation) => invitation.role?.id === "role-cashier")).toBe(false);

    // Renaming a role renames it for the people who have it.
    expect(await api.saveRole({ name: "stock KEEPER", description: null, permissions: ["stock.adjust"] })).toEqual({ ok: false, error: "roleTaken" });
    await api.saveRole({ name: "Storeroom", description: null, permissions: ["stock.adjust"] }, "role-stock");
    expect((await api.listMembers()).find((member) => member.id === "member-maya")?.role?.name).toBe("Storeroom");

    // Expired invitations are flagged.
    expect((await api.listInvitations()).find((invitation) => invitation.id === "invitation-sami")?.isExpired).toBe(true);
  });
});

for (const lang of languages) {
  const dict = dictionaries[lang];
  const t = dict.team;
  const team = teamFor(lang);
  const roleName = (id: string) => team.roles.find((role) => role.id === id)!.name;
  const people = (page: Page) => page.getByTestId("people").getByRole("listitem");
  const roleRows = (page: Page) => page.getByTestId("roles").getByRole("listitem");
  const notice = (page: Page) => page.getByRole("status");
  const peopleCount = (n: number) => plural(lang, n, t.roles.peopleCount);
  const summary = (permissions: number, members: number) =>
    fill(t.roles.summary, { permissions: plural(lang, permissions, t.roles.permissionCount), people: peopleCount(members) });

  test.describe(`${lang}: the Team page`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("Settings opens it; it lists the people, open invitations and roles", async ({ page }) => {
      await page.goto(`/${lang}/settings`);
      await page.getByRole("link", { name: dict.settings.team.title }).click();
      await expect(page).toHaveURL(`/${lang}/settings/team`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dict.settings.team.title);

      await expect(people(page)).toHaveCount(team.members.length);
      // The owner (you, in the sample) comes first and has nothing to change.
      const owner = people(page).first();
      await expect(owner).toContainText(dict.settings.profile.sampleEmail);
      await expect(owner).toContainText(t.people.you);
      await expect(owner).toContainText(t.people.owner);
      await expect(owner.getByRole("button")).toHaveCount(0);
      const karim = people(page).filter({ hasText: "karim@" });
      await expect(karim).toContainText(roleName("role-cashier"));
      await expect(karim).toContainText(fill(t.people.joined, { date: formatDate(lang, "2026-09-14") }));

      // Invitations have their own page: here, how many are open and the way there.
      await expect(page.getByTestId("open-invitations")).toHaveText(plural(lang, team.invitations.length, t.invitations.openCount));

      // Roles by name, each with what it allows and who has it.
      const sorted = sortByName(team.roles, lang);
      await expect(roleRows(page)).toHaveCount(sorted.length);
      for (const [index, role] of sorted.entries()) {
        const members = team.members.filter((member) => member.role?.id === role.id).length;
        await expect(roleRows(page).nth(index)).toContainText(role.name);
        await expect(roleRows(page).nth(index)).toContainText(summary(role.permissions.length, members));
      }
    });

    test("changing someone's role, and removing someone after asking", async ({ page }) => {
      await page.goto(`/${lang}/settings/team`);
      const changeKarim = page.getByRole("button", { name: fill(t.people.changeRole, { person: "karim@buzzybeans.com" }) });
      await changeKarim.click();
      const dialog = page.getByRole("dialog", { name: fill(t.memberRole.title, { person: "karim@buzzybeans.com" }) });
      const select = dialog.getByLabel(t.memberRole.label, { exact: true });
      await expect(select).toHaveText(roleName("role-cashier"));
      await choose(page, select, roleName("role-stock"));
      await dialog.getByRole("button", { name: t.memberRole.save }).click();
      await expect(dialog).toBeHidden();
      await expect(notice(page).getByText(fill(t.messages.roleChanged, { person: "karim@buzzybeans.com", role: roleName("role-stock") }))).toBeFocused();
      await expect(people(page).filter({ hasText: "karim@" })).toContainText(roleName("role-stock"));
      await expect(roleRows(page).filter({ hasText: roleName("role-cashier") })).toContainText(peopleCount(1));

      // "No role": they keep their login but can do nothing, and the row says so.
      await changeKarim.click();
      await choose(page, dialog.getByLabel(t.memberRole.label, { exact: true }), t.memberRole.noRole);
      await dialog.getByRole("button", { name: t.memberRole.save }).click();
      await expect(people(page).filter({ hasText: "karim@" })).toContainText(t.people.noRole);

      const remove = page.getByRole("button", { name: fill(t.people.remove, { person: "omar@buzzybeans.com" }) });
      await remove.click();
      const question = page.getByRole("dialog", { name: fill(t.removeMember.title, { person: "omar@buzzybeans.com" }) });
      await expect(question.getByRole("button", { name: t.removeMember.cancel })).toBeFocused(); // Enter by reflex doesn't remove
      await page.keyboard.press("Enter");
      await expect(remove).toBeFocused();
      await remove.click();
      await question.getByRole("button", { name: t.removeMember.confirm, exact: true }).click();
      await expect(notice(page).getByText(fill(t.messages.removed, { person: "omar@buzzybeans.com" }))).toBeFocused();
      await expect(people(page)).toHaveCount(team.members.length - 1);
    });

    test("inviting from the Team page: the new invitation counts here and is on the Invitations page", async ({ page }) => {
      await page.goto(`/${lang}/settings/team`);
      await page.getByRole("button", { name: t.invite }).click();
      const dialog = page.getByRole("dialog", { name: t.inviteForm.title });
      await dialog.getByLabel(t.inviteForm.emailLabel, { exact: true }).fill("new.person@shop.com");
      await choose(page, dialog.getByLabel(t.inviteForm.roleLabel, { exact: true }), roleName("role-cashier"));
      await dialog.getByRole("button", { name: t.inviteForm.create }).click();
      const linkDialog = page.getByRole("dialog", { name: fill(t.inviteForm.linkTitle, { person: "new.person@shop.com" }) });
      await linkDialog.getByRole("button", { name: t.inviteForm.done }).click();
      await expect(notice(page).getByText(fill(t.messages.invited, { person: "new.person@shop.com" }))).toBeFocused();
      await expect(page.getByTestId("open-invitations")).toHaveText(plural(lang, team.invitations.length + 1, t.invitations.openCount));

      // Moving inside the app keeps the team's changes.
      await page.getByRole("link", { name: t.invitations.manage }).click();
      await expect(page).toHaveURL(`/${lang}/settings/invitations`);
      await expect(page.getByTestId("invitations").getByRole("listitem").first()).toContainText("new.person@shop.com");
    });

    test("roles: add one (a twin is refused), edit it, and delete it; a role people have can't go", async ({ page }) => {
      await page.goto(`/${lang}/settings/team`);
      const form = t.roleForm;
      await page.getByRole("button", { name: t.roles.add }).click();
      const dialog = page.getByRole("dialog", { name: form.addTitle });
      const name = dialog.getByLabel(form.nameLabel, { exact: true });
      await expect(name).toBeFocused();

      await dialog.getByRole("button", { name: form.save }).click();
      await expect(dialog.getByText(form.errors.required)).toBeVisible();
      await expect(dialog.getByText(form.errors.permissionsRequired)).toBeVisible();
      await expect(name).toBeFocused();

      // Another role's name, in other capitals: warned while typing.
      const cashier = roleName("role-cashier");
      await name.fill(` ${cashier.toUpperCase()} `);
      await expect(dialog.getByText(fill(form.errors.taken, { role: cashier }))).toBeVisible();

      const baker = lang === "en" ? "Baker" : "خبّاز";
      await name.fill(baker);
      await dialog.getByRole("button", { name: form.save }).click();
      await expect(dialog.getByText(form.errors.permissionsRequired)).toBeVisible();
      await expect(dialog.getByRole("checkbox").first()).toBeFocused();
      await dialog.getByRole("checkbox", { name: t.permissions["sales.create"].label }).check();
      await dialog.getByRole("checkbox", { name: t.permissions["stock.adjust"].label }).check();
      await dialog.getByRole("button", { name: form.save }).click();
      await expect(dialog).toBeHidden();
      await expect(notice(page).getByText(fill(t.messages.roleAdded, { role: baker }))).toBeFocused();
      await expect(roleRows(page).filter({ hasText: baker })).toContainText(summary(2, 0));

      // Editing starts filled in; the new name shows in the list.
      await page.getByRole("button", { name: fill(t.roles.edit, { role: baker }) }).click();
      const edit = page.getByRole("dialog", { name: fill(form.editTitle, { role: baker }) });
      await expect(edit.getByLabel(form.nameLabel, { exact: true })).toHaveValue(baker);
      await expect(edit.getByRole("checkbox", { name: t.permissions["sales.create"].label })).toBeChecked();
      const headBaker = lang === "en" ? "Head baker" : "رئيس الخبّازين";
      await edit.getByLabel(form.nameLabel, { exact: true }).fill(headBaker);
      await edit.getByRole("button", { name: form.save }).click();
      await expect(notice(page).getByText(fill(t.messages.roleSaved, { role: headBaker }))).toBeFocused();

      // Cashier has people: deleting it says so instead of asking.
      await page.getByRole("button", { name: fill(t.roles.delete, { role: cashier }) }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(notice(page).getByText(fill(t.roles.inUse, { role: cashier, people: peopleCount(2) }))).toBeFocused();

      await page.getByRole("button", { name: fill(t.roles.delete, { role: headBaker }) }).click();
      await page.getByRole("dialog").getByRole("button", { name: t.deleteRole.confirm, exact: true }).click();
      await expect(notice(page).getByText(fill(t.messages.roleDeleted, { role: headBaker }))).toBeFocused();
      await expect(roleRows(page)).toHaveCount(team.roles.length);
    });
  });

  test.describe(`${lang}: the Team page on a phone`, () => {
    test("the page and each modal fit small phones, with 44px tap targets", async ({ page }) => {
      const checkModal = async () => {
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await dialog.evaluate((element) => Promise.allSettled(element.getAnimations({ subtree: true }).map((a) => a.finished)));
        const audit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.smallInputs).toEqual([]);
        expect(audit.overflowingText).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      };

      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(`/${lang}/settings/team`);
        await expect(people(page)).toHaveCount(team.members.length);
        const audit = await auditLayout(page, { minTarget: 44 });
        expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.overflowingText).toEqual([]);

        await page.getByRole("button", { name: t.invite }).click();
        await page.getByRole("dialog").getByRole("button", { name: t.inviteForm.create }).click();
        await checkModal();
        await page.getByRole("button", { name: t.roles.add }).click();
        await page.getByRole("dialog").getByRole("button", { name: t.roleForm.save }).click();
        await checkModal();
        await page.getByRole("button", { name: fill(t.people.changeRole, { person: "karim@buzzybeans.com" }) }).click();
        await checkModal();
      }
    });
  });
}

test("the Arabic Team page and its modals have no English left, apart from email addresses", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/ar/settings/team");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const englishWords = () =>
    page.evaluate(() => {
      const copy = document.body.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
      const labels = [...copy.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((element) =>
        ["aria-label", "placeholder", "title"].map((name) => element.getAttribute(name) ?? "")
      );
      // Email addresses (in buttons' labels, and the example in the invite form) are the people's own.
      const text = [copy.textContent ?? "", ...labels, document.title].join(" ").replace(/\S+@\S+\.\w+/g, "");
      return text.match(/[A-Za-z]{2,}/g) ?? [];
    });

  expect(await englishWords()).toEqual([]);
  await page.getByRole("button", { name: ar.team.invite }).click();
  await page.getByRole("dialog").getByRole("button", { name: ar.team.inviteForm.create }).click();
  expect(await englishWords()).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: ar.team.roles.add }).click();
  await page.getByRole("dialog").getByRole("button", { name: ar.team.roleForm.save }).click();
  expect(await englishWords()).toEqual([]);
});
