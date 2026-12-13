/**
 * End-to-end test: the inventory API (products, categories, stock, barcodes)
 * and cost prices being the owner's alone.
 *
 * Run:  npm run test:inventory     (from backend/)
 * How it works and what it checks: tests/README.md and tests/harness.ts.
 */
import {
  admin,
  api,
  check,
  createOwner,
  createUser,
  email,
  equal,
  expectStatus,
  login,
  RUN_ID,
  runSuite,
  section,
  step,
} from "./harness.js";

/** A full product body, as the product form sends it. Override what a check needs. */
const productBody = (overrides: Record<string, unknown> = {}) => ({
  name: "Test product",
  sku: null,
  category: { newName: "Grains" },
  unit: "pcs",
  reorderLevel: null,
  unitPrice: 1,
  expiresOn: null,
  ...overrides,
});

async function run() {
  // -------------------------------------------------------------------------
  section("Test data");

  const owner = await createOwner("inv-owner", `E2E Inventory ${RUN_ID}`);
  const as = (token: string) => ({
    get: (path: string) => api("GET", path, { token }),
    post: (path: string, body?: unknown) => api("POST", path, { token, body }),
    put: (path: string, body: unknown) => api("PUT", path, { token, body }),
    del: (path: string, body?: unknown) => api("DELETE", path, { token, body }),
  });
  const o = as(owner.token);

  await step("(setup) business plan, for a manager and a cashier later", async () => {
    const { error } = await admin.from("organization").update({ plan: "business" }).eq("id", owner.orgId);
    check(!error, `plan: ${error?.message}`);
  });

  // -------------------------------------------------------------------------
  section("Bad requests (all use the standard error format)");

  await step("no token: 401", async () => {
    expectStatus(await api("GET", "/api/inventory"), 401);
  });

  await step("missing fields: 400 validation_error, listing each field", async () => {
    const res = await o.post("/api/inventory", { name: "" });
    expectStatus(res, 400, "validation_error");
    const fields = res.body.details.map((d: { field: string }) => d.field);
    for (const field of ["name", "category", "unit", "unitPrice"]) check(fields.includes(field), `no error for ${field}: ${fields}`);
  });

  await step("unknown unit, 2.5 pcs, a price with 3 decimals: 400", async () => {
    expectStatus(await o.post("/api/inventory", productBody({ unit: "bags" })), 400, "validation_error");
    expectStatus(await o.post("/api/inventory", productBody({ quantity: 2.5 })), 400, "validation_error");
    expectStatus(await o.post("/api/inventory", productBody({ unitPrice: 1.234 })), 400, "validation_error");
  });

  await step("a category that doesn't exist: 400 category_not_found", async () => {
    const res = await o.post("/api/inventory", productBody({ category: { id: "00000000-0000-4000-8000-000000000000" } }));
    expectStatus(res, 400, "category_not_found");
  });

  // -------------------------------------------------------------------------
  section("Create: POST /api/inventory");

  let rice = "";
  let grainsId = "";

  await step("creates a product with a new category, stock and cost, in the frontend's shape", async () => {
    const res = await o.post("/api/inventory", productBody({
      name: "أرز بسمتي",
      unit: "kg",
      quantity: 10,
      reorderLevel: 2,
      unitCost: 1.2,
      unitPrice: 2,
      expiresOn: "2027-06-30",
    }));
    expectStatus(res, 201);
    rice = res.body.product.id;
    grainsId = res.body.newCategory?.id;
    equal(res.body.newCategory?.name, "Grains", "new category");
    const { id: _id, ...rest } = res.body.product;
    equal(rest, {
      name: "أرز بسمتي", sku: null, categoryId: grainsId, unit: "kg", quantity: 10, reorderLevel: 2,
      unitCost: 1.2, unitPrice: 2, expiresOn: "2027-06-30",
    }, "product");
  });

  await step("naming the category again (other case) reuses it; no quantity means no stock", async () => {
    const res = await o.post("/api/inventory", productBody({ name: "Café Noir", category: { newName: "GRAINS" }, unitPrice: 1.25, unitCost: 0.5 }));
    expectStatus(res, 201);
    equal([res.body.newCategory, res.body.product.categoryId, res.body.product.quantity], [null, grainsId, 0], "reused category");
  });

  await step("the same name (other case and spacing): 409 name_taken", async () => {
    expectStatus(await o.post("/api/inventory", productBody({ name: "  café   NOIR " })), 409, "name_taken");
  });

  await step("a barcode already used: 409 sku_taken", async () => {
    expectStatus(await o.post("/api/inventory", productBody({ name: "Sugar", sku: "2000000000015", category: { id: grainsId } })), 201);
    expectStatus(await o.post("/api/inventory", productBody({ name: "Salt", sku: "2000000000015", category: { id: grainsId } })), 409, "sku_taken");
  });

  // -------------------------------------------------------------------------
  section("Read");

  const list = (query = "") => o.get(`/api/inventory${query}`);
  const names = (res: { body: { items: { name: string }[] } }) => res.body.items.map((p) => p.name);

  await step("GET /api/inventory: { items, total, page, pageCount }, by name", async () => {
    const res = await list();
    expectStatus(res, 200);
    equal([res.body.total, res.body.page, res.body.pageCount], [3, 1, 1], "paging");
    equal(names(res), ["Café Noir", "Sugar", "أرز بسمتي"], "order");
  });

  await step("a page past the end comes back as the last page", async () => {
    const res = await list("?pageSize=2&page=9");
    equal([res.body.page, res.body.pageCount, names(res)], [2, 2, ["أرز بسمتي"]], "last page");
  });

  await step("search ignores hamza, accents and case, and matches barcodes", async () => {
    equal(names(await list(`?search=${encodeURIComponent("ارز")}`)), ["أرز بسمتي"], "ارز");
    equal(names(await list("?search=CAFE")), ["Café Noir"], "CAFE");
    equal(names(await list("?search=2000000000015")), ["Sugar"], "barcode");
    equal(names(await list("?search=50%25")), [], "% is not a wildcard");
  });

  await step("category filter: an id, or all", async () => {
    equal((await list(`?categoryId=${grainsId}`)).body.total, 3, "Grains");
    equal((await list("?categoryId=all")).body.total, 3, "all");
    expectStatus(await list("?categoryId=nope"), 400, "validation_error");
  });

  await step("GET /api/inventory/:id; unknown 404; malformed 400", async () => {
    equal((await o.get(`/api/inventory/${rice}`)).body.name, "أرز بسمتي", "name");
    expectStatus(await o.get("/api/inventory/00000000-0000-4000-8000-000000000000"), 404, "product_not_found");
    expectStatus(await o.get("/api/inventory/nope"), 400, "validation_error");
  });

  await step("GET /api/inventory/:id/page", async () => {
    equal((await o.get(`/api/inventory/${rice}/page?pageSize=1`)).body.page, 3, "page");
    equal((await o.get(`/api/inventory/${rice}/page?search=zzz`)).body.page, null, "filtered out");
  });

  await step("GET /api/categories", async () => {
    const res = await o.get("/api/categories");
    expectStatus(res, 200);
    equal(res.body, [{ id: grainsId, name: "Grains" }], "categories");
  });

  // -------------------------------------------------------------------------
  section("Update: PUT /api/inventory/:id");

  await step("an empty body is refused (it used to reset the prices): 400", async () => {
    expectStatus(await o.put(`/api/inventory/${rice}`, {}), 400, "validation_error");
    equal((await o.get(`/api/inventory/${rice}`)).body.unitPrice, 2, "price untouched");
  });

  await step("renaming without unitCost keeps the cost (it used to reset it to 0)", async () => {
    const res = await o.put(`/api/inventory/${rice}`, productBody({
      name: "أرز بسمتي ممتاز", category: { id: grainsId }, unit: "kg", reorderLevel: 2, unitPrice: 2, expiresOn: "2027-06-30",
    }));
    expectStatus(res, 200);
    equal([res.body.product.name, res.body.product.unitCost, res.body.product.unitPrice, res.body.product.unit, res.body.product.quantity],
      ["أرز بسمتي ممتاز", 1.2, 2, "kg", 10], "after rename");
  });

  await step("a new quantity is recorded as a stock adjustment", async () => {
    const res = await o.put(`/api/inventory/${rice}`, productBody({ name: "أرز بسمتي ممتاز", category: { id: grainsId }, unit: "kg", unitPrice: 2, quantity: 7 }));
    expectStatus(res, 200);
    equal(res.body.product.quantity, 7, "quantity");
    const { data } = await admin.from("stock_movement").select("type, quantity_delta").eq("product_id", rice).order("created_at");
    equal(data?.map((m) => [m.type, Number(m.quantity_delta)]), [["initial", 10], ["adjustment", -3]], "movements");
  });

  await step("a product that doesn't exist: 404", async () => {
    expectStatus(await o.put("/api/inventory/00000000-0000-4000-8000-000000000000", productBody({ category: { id: grainsId } })), 404, "product_not_found");
  });

  // -------------------------------------------------------------------------
  section("Stock: POST /api/inventory/stock-adjustments");

  await step("restock without a locationId (it used to be required, with no way to get one)", async () => {
    const res = await o.post("/api/inventory/stock-adjustments", { productId: rice, type: "restock", quantityDelta: 5, reason: "Delivery" });
    expectStatus(res, 200);
    equal(res.body.quantity, 12, "quantity");
  });

  await step("waste must be negative; unknown product is 400", async () => {
    expectStatus(await o.post("/api/inventory/stock-adjustments", { productId: rice, type: "waste", quantityDelta: 1 }), 400, "validation_error");
    const res = await o.post("/api/inventory/stock-adjustments", { productId: "00000000-0000-4000-8000-000000000000", type: "restock", quantityDelta: 1 });
    expectStatus(res, 400, "product_not_found");
  });

  section("Stock history: GET /api/inventory/stock-adjustments");

  const history = (query = "") => o.get(`/api/inventory/stock-adjustments${query}`);

  await step("newest first, only changes recorded by hand, in the frontend's shape", async () => {
    const res = await history();
    expectStatus(res, 200);
    const { id, at, ...newest } = res.body.items[0];
    equal(newest, { productId: rice, type: "restock", quantityDelta: 5, reason: "Delivery" }, "newest change");
    equal(typeof id === "string" && !Number.isNaN(Date.parse(at)), true, "id and time");
    const times = res.body.items.map((item: { at: string }) => Date.parse(item.at));
    equal(times, [...times].sort((a: number, b: number) => b - a), "newest first");
    const types = new Set(res.body.items.map((item: { type: string }) => item.type));
    equal([...types].every((type) => ["initial", "restock", "adjustment", "waste"].includes(type as string)), true, "types");
    equal(res.body.items.some((item: { type: string; quantityDelta: number }) => item.type === "initial" && item.quantityDelta === 10), true, "rice's first count");
  });

  await step("filters by type and searches by product name (accents and case ignored)", async () => {
    const restocks = await history("?type=restock&search=" + encodeURIComponent("ارز"));
    expectStatus(restocks, 200);
    equal(restocks.body.total, 1, "rice restocks");
    equal((await history("?search=nothing-like-this")).body, { items: [], total: 0, page: 1, pageCount: 1 }, "no match");
    expectStatus(await history("?type=sale"), 400, "validation_error");
  });

  await step("a page past the end comes back as the last page", async () => {
    const res = await history("?pageSize=1&page=999");
    expectStatus(res, 200);
    equal(res.body.page, res.body.pageCount, "last page");
    equal(res.body.items.length, 1, "one change");
  });

  // -------------------------------------------------------------------------
  section("Barcodes: POST /api/inventory/barcodes");

  await step("hands out the shop's own EAN-13 codes in order, skipping ones already on products", async () => {
    const first = await o.post("/api/inventory/barcodes");
    const second = await o.post("/api/inventory/barcodes");
    expectStatus(first, 201);
    // 2000000000015 (number 1) is on Sugar.
    equal([first.body.barcode, second.body.barcode], ["2000000000022", "2000000000039"], "barcodes");
  });

  // -------------------------------------------------------------------------
  section("Delete: DELETE /api/inventory/:id (archives)");

  await step("archives a product: 204, gone from the list, from GET and from the stock history", async () => {
    const sugar = (await list("?search=sugar")).body.items[0].id;
    expectStatus(await o.post("/api/inventory/stock-adjustments", { productId: sugar, type: "restock", quantityDelta: 3 }), 200);
    equal((await o.get("/api/inventory/stock-adjustments?search=sugar")).body.total, 1, "history before");
    expectStatus(await o.del(`/api/inventory/${sugar}`), 204);
    equal((await o.get("/api/inventory/stock-adjustments?search=sugar")).body.total, 0, "history after");
    equal((await list()).body.total, 2, "listed");
    expectStatus(await o.get(`/api/inventory/${sugar}`), 404, "product_not_found");
    expectStatus(await o.del(`/api/inventory/${sugar}`), 404, "product_not_found");
  });

  await step("its name and barcode can be used again", async () => {
    expectStatus(await o.post("/api/inventory", productBody({ name: "Sugar", sku: "2000000000015", category: { id: grainsId } })), 201);
  });

  // -------------------------------------------------------------------------
  section("Categories: counts, add, rename, delete");

  let dairyId = "";
  let labneh = "";

  await step("GET /api/categories/counts: products per category, none without one", async () => {
    const res = await o.get("/api/categories/counts");
    expectStatus(res, 200);
    equal(res.body, { [grainsId]: (await list()).body.total }, "counts");
  });

  await step("POST /api/categories: 201 { id, name }", async () => {
    const res = await o.post("/api/categories", { name: "  Dairy " });
    expectStatus(res, 201);
    equal(res.body.name, "Dairy", "trimmed name");
    dairyId = res.body.id;
  });

  await step("a name that's taken (any case): 409 category_taken, naming the one that has it", async () => {
    const res = await o.post("/api/categories", { name: "dairy" });
    expectStatus(res, 409, "category_taken");
    equal(res.body.details?.existing, { id: dairyId, name: "Dairy" }, "existing");
    expectStatus(await o.post("/api/categories", { name: "   " }), 400, "validation_error");
    expectStatus(await o.post("/api/categories", { name: "x".repeat(61) }), 400, "validation_error");
  });

  await step("PUT /api/categories/:id renames; taken names and unknown ids are refused", async () => {
    const res = await o.put(`/api/categories/${dairyId}`, { name: "Milk & Dairy" });
    expectStatus(res, 200);
    equal(res.body, { id: dairyId, name: "Milk & Dairy" }, "renamed");
    const taken = await o.put(`/api/categories/${dairyId}`, { name: "GRAINS" });
    expectStatus(taken, 409, "category_taken");
    equal(taken.body.details?.existing?.id, grainsId, "existing");
    expectStatus(await o.put(`/api/categories/${dairyId}`, { name: "milk & dairy" }), 200);
    expectStatus(await o.put("/api/categories/00000000-0000-4000-8000-000000000000", { name: "Gone" }), 404, "category_not_found");
  });

  await step("DELETE /api/categories { ids }: deletes them, their products stay without one", async () => {
    const created = await o.post("/api/inventory", productBody({ name: "Labneh", category: { id: dairyId }, unitPrice: 3 }));
    expectStatus(created, 201);
    labneh = created.body.product.id;
    const res = await o.del("/api/categories", { ids: [dairyId, "00000000-0000-4000-8000-000000000000"] });
    expectStatus(res, 200);
    equal(res.body, { deleted: 1 }, "deleted");
    equal((await o.get(`/api/inventory/${labneh}`)).body.categoryId, null, "product's category");
    equal((await o.get("/api/categories/counts")).body.none, 1, "counted under none");
    expectStatus(await o.del("/api/categories", { ids: [] }), 400, "validation_error");
  });

  await step("the category filter's none: products without a category, and their page", async () => {
    const res = await list("?categoryId=none");
    equal([res.body.total, names(res)], [1, ["Labneh"]], "no category");
    equal((await o.get(`/api/inventory/${labneh}/page?categoryId=none`)).body.page, 1, "page");
    equal((await o.get(`/api/inventory/${rice}/page?categoryId=none`)).body.page, null, "not in it");
    expectStatus(await o.del(`/api/inventory/${labneh}`), 204);
  });

  // -------------------------------------------------------------------------
  section("Cost prices are the owner's alone");

  let managerToken = "";
  let cashierToken = "";

  await step("(setup) a manager (products.view, products.edit) and a cashier (sales.create)", async () => {
    for (const [who, permissions] of [["manager", ["products.view", "products.edit"]], ["cashier", ["sales.create"]]] as const) {
      const role = await o.post("/api/roles", { name: who, permissions });
      expectStatus(role, 201);
      const invite = await o.post("/api/invitations", { email: email(who), roleId: role.body.id });
      expectStatus(invite, 201);
      await createUser(email(who), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    }
    managerToken = await login(email("manager"));
    cashierToken = await login(email("cashier"));
  });

  await step("the owner sees costs", async () => {
    equal((await o.get(`/api/inventory/${rice}`)).body.unitCost, 1.2, "owner");
  });

  await step("the manager and the cashier get unitCost null", async () => {
    for (const token of [managerToken, cashierToken]) {
      const res = await as(token).get("/api/inventory");
      expectStatus(res, 200);
      check(res.body.items.every((p: { unitCost: unknown }) => p.unitCost === null), "a cost leaked");
    }
  });

  await step("the manager can't set a cost: 403 cost_owner_only", async () => {
    const res = await as(managerToken).put(`/api/inventory/${rice}`, productBody({ name: "أرز بسمتي ممتاز", category: { id: grainsId }, unit: "kg", unitPrice: 2, unitCost: 0 }));
    expectStatus(res, 403, "cost_owner_only");
  });

  await step("the manager can edit without it, and the owner's cost stays", async () => {
    const res = await as(managerToken).put(`/api/inventory/${rice}`, productBody({ name: "أرز بسمتي ممتاز", category: { id: grainsId }, unit: "kg", unitPrice: 2.5 }));
    expectStatus(res, 200);
    equal(res.body.product.unitCost, null, "manager's view");
    equal((await o.get(`/api/inventory/${rice}`)).body.unitCost, 1.2, "owner's view");
  });

  await step("the manager can't change the quantity without stock.adjust: 403", async () => {
    const res = await as(managerToken).put(`/api/inventory/${rice}`, productBody({ name: "أرز بسمتي ممتاز", category: { id: grainsId }, unit: "kg", unitPrice: 2.5, quantity: 99 }));
    expectStatus(res, 403);
  });

  await step("the cashier can see products but not add them, change stock or archive: 403", async () => {
    const c = as(cashierToken);
    expectStatus(await c.post("/api/inventory", productBody({ name: "Mine" })), 403, "forbidden");
    expectStatus(await c.post("/api/inventory/stock-adjustments", { productId: rice, type: "restock", quantityDelta: 1 }), 403, "forbidden");
    expectStatus(await c.del(`/api/inventory/${rice}`), 403, "forbidden");
    expectStatus(await c.get("/api/categories"), 200);
    expectStatus(await c.get("/api/categories/counts"), 200);
    // The stock history is for people who see products or change stock: a cashier gets none.
    equal((await c.get("/api/inventory/stock-adjustments")).body.total, 0, "cashier's stock history");
    expectStatus(await c.post("/api/categories", { name: "Mine" }), 403, "forbidden");
    expectStatus(await c.put(`/api/categories/${grainsId}`, { name: "Mine" }), 403, "forbidden");
    expectStatus(await c.del("/api/categories", { ids: [grainsId] }), 403, "forbidden");
  });

  await step("the manager can't archive without products.delete: 403", async () => {
    expectStatus(await as(managerToken).del(`/api/inventory/${rice}`), 403, "forbidden");
  });

  // -------------------------------------------------------------------------
  section("Another business");

  await step("can't see, edit, archive or use this business's products and categories", async () => {
    const other = await createOwner("inv-other", `E2E Other ${RUN_ID}`);
    const x = as(other.token);
    equal((await x.get("/api/inventory")).body.total, 0, "their list");
    expectStatus(await x.get(`/api/inventory/${rice}`), 404, "product_not_found");
    expectStatus(await x.put(`/api/inventory/${rice}`, productBody({ name: "Stolen", category: { newName: "X" } })), 404, "product_not_found");
    expectStatus(await x.del(`/api/inventory/${rice}`), 404, "product_not_found");
    expectStatus(await x.post("/api/inventory", productBody({ name: "Theirs", category: { id: grainsId } })), 400, "category_not_found");
    expectStatus(await x.put(`/api/categories/${grainsId}`, { name: "Stolen" }), 404, "category_not_found");
    equal((await x.del("/api/categories", { ids: [grainsId] })).body, { deleted: 0 }, "their delete");
    equal((await x.get("/api/categories/counts")).body, {}, "their counts");
    equal((await x.get("/api/inventory/stock-adjustments")).body.total, 0, "their stock history");
  });

  // -------------------------------------------------------------------------
  section("Several locations");

  let branch = "";

  await step("(setup) plus plan and a second location", async () => {
    const { error } = await admin.from("organization").update({ plan: "plus" }).eq("id", owner.orgId);
    check(!error, `plan: ${error?.message}`);
    const { data, error: locationError } = await admin.from("location").insert({ org_id: owner.orgId, name: "Branch 2" }).select("id").single();
    check(!locationError && data, `location: ${locationError?.message}`);
    branch = data.id;
  });

  await step("a quantity or stock change without locationId: 400 location_required", async () => {
    expectStatus(await o.post("/api/inventory", productBody({ name: "Oil", category: { id: grainsId }, quantity: 3 })), 400, "location_required");
    expectStatus(await o.post("/api/inventory/stock-adjustments", { productId: rice, type: "restock", quantityDelta: 1 }), 400, "location_required");
  });

  await step("with locationId: stock goes there, and the list shows all locations together", async () => {
    const created = await o.post("/api/inventory", productBody({ name: "Oil", category: { id: grainsId }, quantity: 3, locationId: branch }));
    expectStatus(created, 201);
    const res = await o.post("/api/inventory/stock-adjustments", { productId: rice, type: "restock", quantityDelta: 1, locationId: branch });
    expectStatus(res, 200);
    equal(res.body.quantity, 13, "rice across both locations");
  });
}

runSuite("inventory", { fn: "next_barcode" }, run);
