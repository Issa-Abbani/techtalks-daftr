import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../config/supabase.js";
import type { Permission, RequestContext } from "../lib/context.js";
import { HttpError } from "../lib/http-error.js";
import { createCategory, saveProduct, type Unit } from "../services/inventory.services.js";
import { recordSale } from "../services/sales.services.js";
import { logEvent } from "./guard.js";
import type { ProposalKind } from "./tools.js";

/*
 * Confirming or cancelling what the assistant proposed. A proposal is saved by the backend, can
 * be confirmed once, only by the person it was made for, within 15 minutes, and only if they
 * still have the permission. Confirming does exactly what the app's own screens do (the same
 * service functions, as the same person), so every normal check runs again.
 */

const NEEDS: Record<ProposalKind, Permission> = {
  record_sale: "sales.create",
  create_product: "products.edit",
  create_category: "products.edit",
};

interface Row {
  id: string;
  org_id: string;
  user_id: string;
  kind: ProposalKind;
  payload: Record<string, unknown>;
  status: string;
  expires_at: string;
}

async function claim(context: RequestContext, id: string, next: "confirmed" | "cancelled"): Promise<Row> {
  const { data, error } = await supabase.from("assistant_proposal").select("*").eq("id", id).maybeSingle();
  if (error) throw new HttpError(500, "Couldn't load the proposal.", "proposal_failed");
  const row = data as Row | null;
  // Someone else's proposal looks the same as one that doesn't exist.
  if (!row || row.user_id !== context.profile.id || row.org_id !== context.organization.id) {
    throw new HttpError(404, "That proposal doesn't exist.", "proposal_not_found");
  }
  if (row.status !== "pending") throw new HttpError(409, "That proposal was already handled.", "proposal_done");
  if (next === "confirmed" && Date.parse(row.expires_at) < Date.now()) {
    throw new HttpError(410, "That proposal has expired. Ask the assistant again.", "proposal_expired");
  }
  // Only one request can move it out of "pending".
  const { data: updated, error: updateError } = await supabase
    .from("assistant_proposal")
    .update({ status: next, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (updateError) throw new HttpError(500, "Couldn't update the proposal.", "proposal_failed");
  if (!updated?.length) throw new HttpError(409, "That proposal was already handled.", "proposal_done");
  return row;
}

async function apply(db: SupabaseClient, context: RequestContext, row: Row) {
  const p = row.payload;
  switch (row.kind) {
    case "record_sale": {
      const sale = await recordSale(db, { items: p.items as { productId: string; quantity: number }[] });
      return { saleId: sale.id, total: sale.total };
    }
    case "create_product": {
      const { product } = await saveProduct(db, null, {
        name: p.name as string,
        sku: (p.barcode as string | null) ?? null,
        category: p.categoryId ? { id: p.categoryId as string } : p.newCategoryName ? { newName: p.newCategoryName as string } : { newName: "" },
        unit: p.unit as Unit,
        reorderLevel: null,
        unitPrice: p.price as number,
        expiresOn: null,
      });
      return { productId: product.id, name: product.name };
    }
    case "create_category": {
      const category = await createCategory(db, context.organization.id, p.name as string);
      return { categoryId: category.id, name: category.name };
    }
  }
}

export async function confirmProposal(db: SupabaseClient, context: RequestContext, id: string) {
  const permission = await peekPermission(context, id);
  if (!context.permissions.includes(permission)) throw new HttpError(403, "You don't have permission for that anymore.", "forbidden");
  const row = await claim(context, id, "confirmed");
  try {
    const result = await apply(db, context, row);
    await supabase.from("assistant_proposal").update({ result }).eq("id", id);
    await logEvent(context, "confirmed", { id, kind: row.kind, result });
    return { id, status: "confirmed" as const, kind: row.kind, result };
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "It couldn't be saved.";
    await supabase.from("assistant_proposal").update({ status: "failed", result: { error: message } }).eq("id", id);
    await logEvent(context, "error", { id, kind: row.kind, message });
    throw error;
  }
}

export async function cancelProposal(context: RequestContext, id: string) {
  const row = await claim(context, id, "cancelled");
  await logEvent(context, "cancelled", { id, kind: row.kind });
  return { id, status: "cancelled" as const, kind: row.kind };
}

async function peekPermission(context: RequestContext, id: string): Promise<Permission> {
  const { data } = await supabase.from("assistant_proposal").select("kind, user_id, org_id").eq("id", id).maybeSingle();
  if (!data || data.user_id !== context.profile.id || data.org_id !== context.organization.id) {
    throw new HttpError(404, "That proposal doesn't exist.", "proposal_not_found");
  }
  return NEEDS[data.kind as ProposalKind];
}
