import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/admin">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).admin.metaTitle,
    alternates: { languages: alternateLanguages("/admin") },
    robots: { index: false },
  };
}

// The God dashboard: approve, decline and suspend businesses, change their plan.
// Platform admins only; the backend checks this on every request (GET /api/admin/...).
export default async function AdminPage({
  params,
}: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  return (
    <AdminDashboard
      lang={lang}
      labels={{
        admin: dict.admin,
        billing: dict.adminBilling,
        plans: dict.billing.plans,
        assistant: dict.adminAssistant,
        apply: dict.apply,
        pagination: dict.products.pagination,
        close: dict.products.close,
      }}
    />
  );
}
