/**
 * End-to-end test: the sales API (record, list, search, edit, cancel).
 *
 * Run:  npm run test:sales     (from backend/)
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

/** Units of a product in stock across all locations. */
async function stockOf(productId: string) {
  const { data, error } = await admin.from("product_stock").select("quantity_on_hand").eq("product_id", productId);
  if (error) throw new Error(`reading stock failed: ${error.message}`);
  return data.reduce((sum, row) => sum + Number(row.quantity_on_hand), 0);
}

/** Today in Lebanon, "YYYY-MM-DD", the day sales are grouped by. */
const beirutToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function run() {
  // -------------------------------------------------------------------------
  section("Test data");

  const owner = await createOwner("sales-owner", `E2E Sales ${RUN_ID}`);
  let rice = "";
  let cafe = "";

  await step("(setup) business plan, and two products: one Arabic name, one with an accent", async () => {
    const { error: planError } = await admin.from("organization").update({ plan: "business" }).eq("id", owner.orgId);
    check(!planError, `plan: ${planError?.message}`);
    const product = async (name: string, unit: string, unitCost: number, unitPrice: number) => {
      const res = await api("POST", "/api/inventory", {
        token: owner.token,
        body: { name, sku: null, category: { newName: "Shop" }, unit, reorderLevel: null, unitCost, unitPrice, expiresOn: null },
      });
      expectStatus(res, 201);
      return res.body.product.id as string;
    };
    rice = await product("أرز بسمتي", "kg", 1, 2);
    cafe = await product("Café Noir", "pcs", 0.5, 1.25);
  });

  // -------------------------------------------------------------------------
  section("Bad requests");

  const sell = (body: unknown) => api("POST", "/api/sales", { token: owner.token, body });

  await step("no token: 401", async () => {
    expectStatus(await api("GET", "/api/sales"), 401);
  });

  await step("no items: 400", async () => {
    expectStatus(await sell({ items: [] }), 400, "validation_error");
  });

  await step("quantity 0: 400", async () => {
    expectStatus(await sell({ items: [{ productId: rice, quantity: 0 }] }), 400, "validation_error");
  });

  await step("price with 3 decimals: 400", async () => {
    expectStatus(await sell({ items: [{ productId: rice, quantity: 1, unitPrice: 1.234 }] }), 400, "validation_error");
  });

  await step("time that isn't ISO: 400", async () => {
    expectStatus(await sell({ items: [{ productId: rice, quantity: 1 }], soldAt: "yesterday" }), 400, "validation_error");
  });

  await step("product that doesn't exist: 400 product_not_found", async () => {
    const res = await sell({ items: [{ productId: "00000000-0000-4000-8000-000000000000", quantity: 1 }] });
    expectStatus(res, 400, "product_not_found");
  });

  await step("a time in the future: 400 sold_at_future", async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    expectStatus(await sell({ items: [{ productId: rice, quantity: 1 }], soldAt: tomorrow }), 400, "sold_at_future");
  });

  await step("nothing was recorded by the bad requests", async () => {
    const res = await api("GET", "/api/sales", { token: owner.token });
    expectStatus(res, 200);
    equal(res.body.total, 0, "sales");
    equal(await stockOf(rice), 0, "rice stock");
  });

  // -------------------------------------------------------------------------
  section("Create: POST /api/sales");

  let saleA = ""; // rice and café, today
  let saleB = ""; // café only, late on 2026-12-04 Beirut time

  await step("records a sale: default and custom prices, total, seller, location", async () => {
    const res = await sell({
      items: [
        { productId: rice, quantity: 2 }, // the product's price, 2
        { productId: cafe, quantity: 3, unitPrice: 1 }, // a discount from 1.25
      ],
    });
    expectStatus(res, 201);
    saleA = res.body.id;
    equal(res.body.status, "completed", "status");
    equal(res.body.total, 7, "total");
    equal(res.body.soldBy?.email, owner.email, "seller");
    check(res.body.location?.id, "no location");
    const coffee = res.body.items.find((i: { productId: string }) => i.productId === cafe);
    equal([coffee.productName, coffee.unitPrice, coffee.unitCost, coffee.lineTotal], ["Café Noir", 1, 0.5, 3], "café line");
  });

  await step("takes the products out of stock", async () => {
    equal(await stockOf(rice), -2, "rice");
    equal(await stockOf(cafe), -3, "café");
  });

  await step("records a sale at a past time", async () => {
    const res = await sell({ items: [{ productId: cafe, quantity: 1 }], soldAt: "2026-12-03T23:30:00Z" });
    expectStatus(res, 201);
    saleB = res.body.id;
    equal(new Date(res.body.soldAt).toISOString(), "2026-12-03T23:30:00.000Z", "soldAt");
  });

  // -------------------------------------------------------------------------
  section("Read: GET /api/sales");

  const list = (query = "") => api("GET", `/api/sales${query}`, { token: owner.token });
  const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((s) => s.id);

  await step("lists sales newest first with page info", async () => {
    const res = await list();
    expectStatus(res, 200);
    equal(ids(res), [saleA, saleB], "order");
    equal([res.body.total, res.body.page, res.body.pageCount], [2, 1, 1], "paging");
  });

  await step("pages: pageSize=1, and a page past the end comes back as the last page", async () => {
    const res = await list("?pageSize=1&page=9");
    expectStatus(res, 200);
    equal([ids(res), res.body.page, res.body.pageCount], [[saleB], 2, 2], "last page");
  });

  await step("search by product name ignores hamza, accents and case", async () => {
    equal(ids(await list(`?search=${encodeURIComponent("ارز")}`)), [saleA], "ارز finds أرز");
    equal(ids(await list("?search=CAFE")), [saleA, saleB], "CAFE finds Café");
    equal(ids(await list("?search=zzz")), [], "no match");
  });

  await step("day filter uses Lebanese time (23:30 UTC on Dec 3 is Dec 4 in Beirut)", async () => {
    equal(ids(await list("?day=2026-12-04")), [saleB], "Dec 4");
    equal(ids(await list("?day=2026-12-03")), [], "Dec 3");
  });

  await step("bad filters: 400", async () => {
    expectStatus(await list("?day=04-12-2026"), 400, "validation_error");
    expectStatus(await list("?status=pending"), 400, "validation_error");
    expectStatus(await list("?pageSize=500"), 400, "validation_error");
  });

  await step("GET /api/sales/days lists the days with sales, newest first", async () => {
    const res = await api("GET", "/api/sales/days", { token: owner.token });
    expectStatus(res, 200);
    equal(res.body, [beirutToday(), "2026-12-04"], "days");
  });

  await step("GET /api/sales/:id returns one sale; unknown is 404; malformed is 400", async () => {
    const res = await api("GET", `/api/sales/${saleB}`, { token: owner.token });
    expectStatus(res, 200);
    equal(res.body.total, 1.25, "total");
    expectStatus(await api("GET", "/api/sales/00000000-0000-4000-8000-000000000000", { token: owner.token }), 404, "sale_not_found");
    expectStatus(await api("GET", "/api/sales/nope", { token: owner.token }), 400, "validation_error");
  });

  await step("GET /api/sales/:id/page finds the page a sale is on, or null when filtered out", async () => {
    const page = async (id: string, query: string) => (await api("GET", `/api/sales/${id}/page${query}`, { token: owner.token })).body.page;
    equal(await page(saleA, "?pageSize=1"), 1, "newest");
    equal(await page(saleB, "?pageSize=1"), 2, "older");
    equal(await page(saleB, `?search=${encodeURIComponent("ارز")}`), null, "filtered out");
  });

  // -------------------------------------------------------------------------
  section("Update: PUT /api/sales/:id");

  let saleA2 = "";

  await step("replaces the items: returns a corrected sale that points back at the original", async () => {
    const res = await api("PUT", `/api/sales/${saleA}`, {
      token: owner.token,
      body: { items: [{ productId: rice, quantity: 5 }], reason: "Wrong quantity" },
    });
    expectStatus(res, 200);
    saleA2 = res.body.id;
    check(saleA2 !== saleA, "expected a new id");
    equal([res.body.status, res.body.replacesSaleId, res.body.total, res.body.soldBy?.email], ["completed", saleA, 10, owner.email], "corrected sale");
  });

  await step("the original is kept, cancelled, with the reason and a link to the correction", async () => {
    const res = await api("GET", `/api/sales/${saleA}`, { token: owner.token });
    equal([res.body.status, res.body.voidReason, res.body.replacedBySaleId], ["void", "Wrong quantity", saleA2], "original");
  });

  await step("stock reflects only the corrected sale", async () => {
    equal(await stockOf(rice), -5, "rice"); // 2 back, 5 out
    equal(await stockOf(cafe), -1, "café"); // 3 back; sale B's 1 still out
  });

  await step("the corrected sale keeps the original's time, so it stays in the same place in the list", async () => {
    const [before, after] = await Promise.all([
      api("GET", `/api/sales/${saleA}`, { token: owner.token }),
      api("GET", `/api/sales/${saleA2}`, { token: owner.token }),
    ]);
    equal(after.body.soldAt, before.body.soldAt, "soldAt");
  });

  await step("a cancelled sale can't be edited: 400 sale_already_void", async () => {
    const res = await api("PUT", `/api/sales/${saleA}`, { token: owner.token, body: { items: [{ productId: rice, quantity: 1 }] } });
    expectStatus(res, 400, "sale_already_void");
  });

  // -------------------------------------------------------------------------
  section("Delete: DELETE /api/sales/:id (cancels; sales are kept)");

  await step("cancels a sale with a reason and returns it", async () => {
    const res = await api("DELETE", `/api/sales/${saleA2}`, { token: owner.token, body: { reason: "Customer returned it" } });
    expectStatus(res, 200);
    equal([res.body.status, res.body.voidReason, res.body.voidedBy?.email], ["void", "Customer returned it", owner.email], "cancelled");
    check(res.body.voidedAt, "no voidedAt");
  });

  await step("puts the products back in stock", async () => {
    equal(await stockOf(rice), 0, "rice");
  });

  await step("cancels without a body too", async () => {
    expectStatus(await api("DELETE", `/api/sales/${saleB}`, { token: owner.token }), 200);
    equal(await stockOf(cafe), 0, "café");
  });

  await step("cancelling twice: 400 sale_already_void", async () => {
    expectStatus(await api("DELETE", `/api/sales/${saleB}`, { token: owner.token }), 400, "sale_already_void");
  });

  await step("cancelled sales are still listed, and filter by status", async () => {
    equal((await list()).body.total, 3, "all");
    equal((await list("?status=void")).body.total, 3, "void");
    equal((await list("?status=completed")).body.total, 0, "completed");
  });

  // -------------------------------------------------------------------------
  section("Permissions");

  let cashierToken = "";
  let cashierSale = "";

  await step("(setup) a cashier joins with only sales.create", async () => {
    const role = await api("POST", "/api/roles", { token: owner.token, body: { name: "Cashier", permissions: ["sales.create"] } });
    expectStatus(role, 201);
    const invite = await api("POST", "/api/invitations", { token: owner.token, body: { email: email("cashier"), roleId: role.body.id } });
    expectStatus(invite, 201);
    await createUser(email("cashier"), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    cashierToken = await login(email("cashier"));
  });

  await step("the cashier records a sale", async () => {
    const res = await api("POST", "/api/sales", { token: cashierToken, body: { items: [{ productId: cafe, quantity: 2 }] } });
    expectStatus(res, 201);
    cashierSale = res.body.id;
    equal(res.body.soldBy?.email, email("cashier"), "seller");
  });

  await step("the cashier doesn't see what products cost; the owner does", async () => {
    const theirs = await api("GET", `/api/sales/${cashierSale}`, { token: cashierToken });
    equal(theirs.body.items[0].unitCost, null, "cashier");
    const owners = await api("GET", `/api/sales/${cashierSale}`, { token: owner.token });
    equal(owners.body.items[0].unitCost, 0.5, "owner");
  });

  await step("the cashier sees only their own sales", async () => {
    const res = await api("GET", "/api/sales", { token: cashierToken });
    expectStatus(res, 200);
    equal(ids(res), [cashierSale], "visible");
    expectStatus(await api("GET", `/api/sales/${saleB}`, { token: cashierToken }), 404, "sale_not_found");
  });

  await step("the owner sees the cashier's sale too", async () => {
    equal((await list()).body.total, 4, "owner's total");
  });

  await step("the cashier can't edit or cancel: 403", async () => {
    const edit = await api("PUT", `/api/sales/${cashierSale}`, { token: cashierToken, body: { items: [{ productId: cafe, quantity: 1 }] } });
    expectStatus(edit, 403, "forbidden");
    expectStatus(await api("DELETE", `/api/sales/${cashierSale}`, { token: cashierToken }), 403, "forbidden");
  });

  await step("a member with no sales permission can't list sales: 403", async () => {
    const members = await api("GET", "/api/members", { token: owner.token });
    const cashierId = members.body.find((m: { email: string }) => m.email === email("cashier")).id;
    expectStatus(await api("PATCH", `/api/members/${cashierId}`, { token: owner.token, body: { roleId: null } }), 200);
    expectStatus(await api("GET", "/api/sales", { token: cashierToken }), 403, "forbidden");
    expectStatus(await api("POST", "/api/sales", { token: cashierToken, body: { items: [{ productId: cafe, quantity: 1 }] } }), 403, "forbidden");
  });

  await step("another business can't see, edit or cancel these sales (404)", async () => {
    const other = await createOwner("sales-other", `E2E Other ${RUN_ID}`);
    equal((await api("GET", "/api/sales", { token: other.token })).body.total, 0, "their list");
    expectStatus(await api("GET", `/api/sales/${cashierSale}`, { token: other.token }), 404, "sale_not_found");
    const edit = await api("PUT", `/api/sales/${cashierSale}`, { token: other.token, body: { items: [{ productId: cafe, quantity: 1 }] } });
    expectStatus(edit, 404, "sale_not_found");
    expectStatus(await api("DELETE", `/api/sales/${cashierSale}`, { token: other.token }), 404, "sale_not_found");
  });

  // -------------------------------------------------------------------------
  section("Several locations");

  let secondLocation = "";

  await step("(setup) plus plan and a second location", async () => {
    const { error: planError } = await admin.from("organization").update({ plan: "plus" }).eq("id", owner.orgId);
    check(!planError, `plan: ${planError?.message}`);
    const { data, error } = await admin.from("location").insert({ org_id: owner.orgId, name: "Branch 2" }).select("id").single();
    check(!error && data, `location: ${error?.message}`);
    secondLocation = data.id;
  });

  await step("without locationId: 400 location_required", async () => {
    expectStatus(await sell({ items: [{ productId: rice, quantity: 1 }] }), 400, "location_required");
  });

  await step("with locationId: recorded at that location", async () => {
    const res = await sell({ items: [{ productId: rice, quantity: 1 }], locationId: secondLocation });
    expectStatus(res, 201);
    equal(res.body.location, { id: secondLocation, name: "Branch 2" }, "location");
  });

  await step("a location that doesn't exist: 400 location_not_found", async () => {
    const res = await sell({ items: [{ productId: rice, quantity: 1 }], locationId: "00000000-0000-4000-8000-000000000000" });
    expectStatus(res, 400, "location_not_found");
  });
}

runSuite("sales", { fn: "sale_days" }, run);
