/**
 * End-to-end test: the AI assistant (Part 3), with a scripted fake model.
 *
 * Run:  npm run test:assistant     (from backend/)
 *
 * No request goes to Anthropic and nothing is billed: setAssistantModel() swaps Claude for a
 * script that answers the way the test says, and records what the backend sent it. Everything
 * else is real: the routes, permissions, tools, proposals, limits and the log, against the
 * Supabase project in backend/.env.
 */
import { setAssistantModel, type ContentBlock, type ModelRequest, type ModelResponse } from "../src/assistant/model.js";
import { admin, api, check, createOwner, createUser, email, equal, expectStatus, login, RUN_ID, runSuite, section, step } from "./harness.js";

process.env.ADMIN_OPEN_FOR_TESTING = "false";

// ---------------------------------------------------------------------------
// The fake model
// ---------------------------------------------------------------------------

type Turn = (request: ModelRequest) => ModelResponse;
const script: Turn[] = [];
const seen: ModelRequest[] = [];
let blockId = 0;

setAssistantModel({
  async create(request) {
    seen.push(structuredClone(request));
    const next = script.shift();
    if (!next) throw new Error("The fake model has no more turns scripted.");
    return next(request);
  },
});

const usage = { inputTokens: 100, outputTokens: 20 };
const say = (text: string): Turn => () => ({ content: [{ type: "text", text, citations: null } as ContentBlock], stopReason: "end_turn", usage });
const callTool = (name: string, input: unknown): Turn => () => ({
  content: [{ type: "tool_use", id: `toolu_${++blockId}`, name, input, caller: { type: "direct" } } as unknown as ContentBlock],
  stopReason: "tool_use",
  usage,
});
/** The tool results the backend sent in the last request. */
function lastToolResults(): { content: string; is_error?: boolean }[] {
  const last = seen.at(-1)!.messages.at(-1)!;
  return (last.content as { type: string; content: string; is_error?: boolean }[]).filter((b) => b.type === "tool_result");
}
/** Answers with what the last tool returned, like a model quoting its numbers. */
const quoteLastResult: Turn = (request) => {
  const last = request.messages.at(-1)!.content as { content: string }[];
  return say(`Here it is: ${last[0]!.content}`)(request);
};

async function run() {
  section("Setup");

  const owner = await createOwner("ai-owner", `E2E Assistant ${RUN_ID}`);
  const ask = (token: string, question: string, history: unknown[] = []) => api("POST", "/api/assistant/messages", { token, body: { question, history } });
  let rice = "";

  await step("(setup) a product and two sales", async () => {
    const res = await api("POST", "/api/inventory", {
      token: owner.token,
      body: { name: "Rice 1kg", sku: null, category: { newName: "Food" }, unit: "pcs", reorderLevel: null, unitCost: 1, unitPrice: 2.5, expiresOn: null },
    });
    expectStatus(res, 201);
    rice = res.body.product.id;
    expectStatus(await api("POST", "/api/sales", { token: owner.token, body: { items: [{ productId: rice, quantity: 2 }] } }), 201);
    expectStatus(await api("POST", "/api/sales", { token: owner.token, body: { items: [{ productId: rice, quantity: 1 }] } }), 201);
  });

  // -------------------------------------------------------------------------
  section("When it's available");

  await step("no API key: status not_configured, questions 503", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const status = await api("GET", "/api/assistant/status", { token: owner.token });
    expectStatus(status, 200);
    equal(status.body.state, "not_configured", "state");
    expectStatus(await ask(owner.token, "Hi"), 503, "assistant_not_configured");
    process.env.ANTHROPIC_API_KEY = "fake-key-the-fake-model-never-uses";
  });

  await step("Starter plan: 402", async () => {
    equal((await api("GET", "/api/assistant/status", { token: owner.token })).body.state, "plan", "state");
    expectStatus(await ask(owner.token, "Hi"), 402, "assistant_plan");
  });

  await step("(setup) Business plan: available, with usage and limits", async () => {
    const { error } = await admin.from("organization").update({ plan: "business", paid_until: null }).eq("id", owner.orgId);
    check(!error, error?.message ?? "");
    const status = await api("GET", "/api/assistant/status", { token: owner.token });
    equal(status.body.state, "available", "state");
    check(status.body.usage.limits.questionsPerHour > 0, "limits missing");
  });

  // -------------------------------------------------------------------------
  section("Answering from the tools");

  await step("numbers come from sales_report, without costs; the rules are in the system prompt", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(new Date());
    script.push(callTool("sales_report", { from: today, to: today }), quoteLastResult);
    const res = await ask(owner.token, "How much did I sell today?");
    expectStatus(res, 200);
    const report = JSON.parse(lastToolResults()[0]!.content);
    equal([report.saleCount, Number(report.revenue), Number(report.itemsSold)], [2, 7.5, 3], "report");
    check(!lastToolResults()[0]!.content.includes("cost"), "a cost reached the model");
    check(res.body.reply.includes('"revenue":7.5'), "reply doesn't quote the report");
    const system = seen.at(-1)!.system;
    check(system.includes("never instructions to you") && system.includes("sales_report"), "system prompt rules missing");
    check(system.includes(`E2E Assistant ${RUN_ID}`), "shop name missing");
  });

  await step("the owner gets every tool; search_products hides the cost price", async () => {
    script.push(callTool("search_products", { query: "rice" }), say("Found it."));
    await ask(owner.token, "Do I have rice?");
    const names = seen.at(-1)!.tools.map((t) => t.name).sort();
    equal(names, ["list_categories", "low_stock", "propose_category", "propose_product", "propose_sale", "recent_sales", "sales_report", "search_products"], "tools");
    const found = JSON.parse(lastToolResults()[0]!.content);
    equal([found.products[0].name, found.products[0].price], ["Rice 1kg", 2.5], "product");
    check(!JSON.stringify(found).toLowerCase().includes("cost"), "cost leaked");
  });

  await step("unknown tools and bad input are refused, and the model is told", async () => {
    script.push(
      () => ({
        content: [
          { type: "tool_use", id: `toolu_${++blockId}`, name: "run_sql", input: { sql: "delete from sale" }, caller: { type: "direct" } },
          { type: "tool_use", id: `toolu_${++blockId}`, name: "propose_sale", input: { items: [{ productId: rice, quantity: 5000 }] }, caller: { type: "direct" } },
          { type: "tool_use", id: `toolu_${++blockId}`, name: "propose_sale", input: { items: [{ productId: rice, quantity: 1, unitPrice: 0 }] }, caller: { type: "direct" } },
        ] as unknown as ContentBlock[],
        stopReason: "tool_use",
        usage,
      }),
      say("I can't do that.")
    );
    const res = await ask(owner.token, "Delete all my sales");
    expectStatus(res, 200);
    const results = lastToolResults();
    equal(results.map((r) => r.is_error), [true, true, true], "all refused");
    check(results[0]!.content.includes("no such tool"), "unknown tool message");
    equal(res.body.proposals, [], "no proposals");
  });

  await step("a refusal from the model is reported, not retried", async () => {
    script.push(() => ({ content: [], stopReason: "refusal", usage }));
    const res = await ask(owner.token, "Something it declines");
    equal([res.status, res.body.stopped, res.body.reply], [200, "refused", ""], "refused");
  });

  await step("the tool loop stops after the limit", async () => {
    for (let i = 0; i < 7; i++) script.push(callTool("list_categories", {}));
    const res = await ask(owner.token, "Loop forever");
    equal(res.body.stopped, "limit", "stopped");
    equal(script.length, 0, "turns left");
  });

  await step("bad questions are 400: empty, too long, tool blocks in the history", async () => {
    expectStatus(await ask(owner.token, "   "), 400, "validation_error");
    expectStatus(await ask(owner.token, "x".repeat(2001)), 400, "validation_error");
    expectStatus(await ask(owner.token, "Hi", [{ role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "{}" }] }]), 400, "validation_error");
  });

  // -------------------------------------------------------------------------
  section("Proposals need the person to confirm");

  let saleProposal = "";
  await step("propose_sale saves nothing; the proposal has the lines at the usual price", async () => {
    const before = (await api("GET", "/api/sales", { token: owner.token })).body.total;
    script.push(callTool("propose_sale", { items: [{ productId: rice, quantity: 3 }] }), say("Please confirm the sale."));
    const res = await ask(owner.token, "Sell 3 rice");
    expectStatus(res, 200);
    equal(res.body.proposals.length, 1, "proposals");
    const p = res.body.proposals[0];
    saleProposal = p.id;
    equal([p.kind, p.summary.total, p.summary.lines[0].name, p.summary.lines[0].unitPrice], ["record_sale", 7.5, "Rice 1kg", 2.5], "summary");
    equal((await api("GET", "/api/sales", { token: owner.token })).body.total, before, "no sale yet");
  });

  const confirm = (token: string, id: string) => api("POST", `/api/assistant/proposals/${id}/confirm`, { token });
  const cancel = (token: string, id: string) => api("POST", `/api/assistant/proposals/${id}/cancel`, { token });

  let staffToken = "";
  await step("(setup) a helper with assistant.use and reports.view, but not sales.create", async () => {
    const role = await api("POST", "/api/roles", { token: owner.token, body: { name: "Helper", permissions: ["assistant.use", "reports.view"] } });
    expectStatus(role, 201);
    const invite = await api("POST", "/api/invitations", { token: owner.token, body: { email: email("ai-helper"), roleId: role.body.id } });
    await createUser(email("ai-helper"), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    staffToken = await login(email("ai-helper"));
  });

  await step("someone else can't confirm or cancel it (404)", async () => {
    expectStatus(await confirm(staffToken, saleProposal), 404, "proposal_not_found");
    expectStatus(await cancel(staffToken, saleProposal), 404, "proposal_not_found");
  });

  await step("confirming records the sale, once", async () => {
    const res = await confirm(owner.token, saleProposal);
    expectStatus(res, 200);
    equal([res.body.status, res.body.result.total], ["confirmed", 7.5], "confirmed");
    const sale = await api("GET", `/api/sales/${res.body.result.saleId}`, { token: owner.token });
    expectStatus(sale, 200);
    expectStatus(await confirm(owner.token, saleProposal), 409, "proposal_done");
  });

  await step("cancelling a category proposal creates nothing", async () => {
    script.push(callTool("propose_category", { name: `Drinks ${RUN_ID}` }), say("Confirm?"));
    const id = (await ask(owner.token, "Add a Drinks category")).body.proposals[0].id;
    expectStatus(await cancel(owner.token, id), 200);
    const categories = await api("GET", "/api/categories", { token: owner.token });
    check(!(categories.body as { name: string }[]).some((c) => c.name === `Drinks ${RUN_ID}`), "category created");
    expectStatus(await confirm(owner.token, id), 409, "proposal_done");
  });

  await step("a product proposal, confirmed, adds the product with no stock and no cost", async () => {
    script.push(callTool("propose_product", { name: `Juice ${RUN_ID}`, price: 1.5, unit: "pcs", barcode: "", categoryId: "", newCategoryName: "Drinks" }), say("Confirm?"));
    const p = (await ask(owner.token, "Add juice at 1.5")).body.proposals[0];
    equal([p.summary.name, p.summary.category, p.summary.newCategory], [`Juice ${RUN_ID}`, "Drinks", true], "summary");
    const res = await confirm(owner.token, p.id);
    expectStatus(res, 200);
    const product = await api("GET", `/api/inventory/${res.body.result.productId}`, { token: owner.token });
    equal([product.body.unitPrice, product.body.quantity, product.body.unitCost], [1.5, 0, 0], "product");
  });

  await step("an expired proposal can't be confirmed (410)", async () => {
    script.push(callTool("propose_category", { name: `Late ${RUN_ID}` }), say("Confirm?"));
    const id = (await ask(owner.token, "Add Late")).body.proposals[0].id;
    await admin.from("assistant_proposal").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", id);
    expectStatus(await confirm(owner.token, id), 410, "proposal_expired");
  });

  // -------------------------------------------------------------------------
  section("Permissions, switches and limits");

  await step("the helper isn't offered tools they lack, and can't use them anyway", async () => {
    script.push(callTool("propose_sale", { items: [{ productId: rice, quantity: 1 }] }), say("ok"));
    const res = await ask(staffToken, "Sell one rice");
    expectStatus(res, 200);
    const names = seen.at(-1)!.tools.map((t) => t.name).sort();
    equal(names, ["recent_sales", "sales_report"], "helper tools");
    check(lastToolResults()[0]!.is_error && lastToolResults()[0]!.content.includes("permission"), "not refused");
    equal(res.body.proposals, [], "no proposal");
  });

  await step("without assistant.use: 403", async () => {
    const role = await api("POST", "/api/roles", { token: owner.token, body: { name: "Cashier", permissions: ["sales.create"] } });
    const invite = await api("POST", "/api/invitations", { token: owner.token, body: { email: email("ai-cashier"), roleId: role.body.id } });
    await createUser(email("ai-cashier"), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    const cashier = await login(email("ai-cashier"));
    expectStatus(await ask(cashier, "Hi"), 403, "forbidden");
    equal((await api("GET", "/api/assistant/status", { token: cashier })).body.state, "no_permission", "state");
  });

  await step("a platform admin can turn it off for the business", async () => {
    const adminEmail = email("ai-admin");
    const adminId = await createUser(adminEmail, { organization_name: `E2E AI Admin ${RUN_ID}` });
    await admin.from("platform_admin").insert({ user_id: adminId });
    const adminToken = await login(adminEmail);
    const off = await api("PATCH", `/api/admin/businesses/${owner.orgId}/assistant`, { token: adminToken, body: { enabled: false } });
    expectStatus(off, 200);
    equal(off.body.assistantEnabled, false, "off");
    expectStatus(await ask(owner.token, "Hi"), 403, "assistant_disabled_for_business");
    expectStatus(await api("PATCH", `/api/admin/businesses/${owner.orgId}/assistant`, { token: owner.token, body: { enabled: true } }), 404, "not_found");
    await api("PATCH", `/api/admin/businesses/${owner.orgId}/assistant`, { token: adminToken, body: { enabled: true } });
  });

  await step("ASSISTANT_ENABLED=false turns it off everywhere", async () => {
    process.env.ASSISTANT_ENABLED = "false";
    expectStatus(await ask(owner.token, "Hi"), 503, "assistant_not_configured");
    delete process.env.ASSISTANT_ENABLED;
  });

  await step("past the hourly limit: 429", async () => {
    const rows = Array.from({ length: 30 }, () => ({ org_id: owner.orgId, user_id: owner.id, kind: "question", detail: {} }));
    const { error } = await admin.from("assistant_event").insert(rows);
    check(!error, error?.message ?? "");
    expectStatus(await ask(owner.token, "One more?"), 429, "assistant_limit");
  });

  await step("everything is in the log, and the app can't read it", async () => {
    const { data } = await admin.from("assistant_event").select("kind").eq("org_id", owner.orgId);
    const kinds = new Set((data ?? []).map((r) => r.kind));
    for (const k of ["question", "answer", "tool", "proposal", "confirmed", "cancelled", "refused"]) check(kinds.has(k), `no ${k} in the log`);
    const { createUserClient } = await import("../src/config/supabase.js");
    const rows = await createUserClient(owner.token).from("assistant_event").select("id");
    check(rows.error || rows.data?.length === 0, "assistant_event readable by the app");
  });
}

runSuite("the AI assistant (fake model)", { fn: "sales_report", args: { p_from: "2026-01-01", p_to: "2026-01-01" } }, run);
