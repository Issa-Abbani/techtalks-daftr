import type { Dictionary } from "@/lib/i18n";
import type { SampleTeam } from "@/lib/team-api";

/*
 * A made-up team for the Team page until it's connected to the backend: the owner (the sample
 * profile in Settings), three people and two open invitations, one of them expired. Fixed dates,
 * so the page is the same on the server and in the browser. Role names follow the page's language.
 */
export function sampleTeam(dict: Dictionary): SampleTeam {
  const names = dict.team.sampleRoles;
  const cashier = { id: "role-cashier", name: names.cashier.name };
  const stockKeeper = { id: "role-stock", name: names.stockKeeper.name };
  const manager = { id: "role-manager", name: names.manager.name };

  return {
    roles: [
      { ...cashier, description: names.cashier.description, permissions: ["products.view", "sales.create"] },
      { ...stockKeeper, description: names.stockKeeper.description, permissions: ["products.view", "products.edit", "stock.adjust"] },
      {
        ...manager,
        description: names.manager.description,
        permissions: ["products.view", "products.edit", "products.delete", "stock.adjust", "sales.create", "sales.void", "reports.view"],
      },
    ],
    members: [
      { id: "member-owner", email: dict.settings.profile.sampleEmail, isOwner: true, role: null, joinedAt: "2026-09-01T09:00:00Z" },
      { id: "member-karim", email: "karim@buzzybeans.com", isOwner: false, role: cashier, joinedAt: "2026-09-14T08:30:00Z" },
      { id: "member-maya", email: "maya@buzzybeans.com", isOwner: false, role: stockKeeper, joinedAt: "2026-10-02T10:15:00Z" },
      { id: "member-omar", email: "omar@buzzybeans.com", isOwner: false, role: cashier, joinedAt: "2026-11-20T12:00:00Z" },
    ],
    invitations: [
      { id: "invitation-lina", email: "lina@buzzybeans.com", role: cashier, expiresAt: "2027-01-15T10:00:00Z", isExpired: false },
      { id: "invitation-sami", email: "sami@buzzybeans.com", role: stockKeeper, expiresAt: "2026-11-30T10:00:00Z", isExpired: true },
    ],
  };
}
