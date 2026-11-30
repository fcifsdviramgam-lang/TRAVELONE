// Run only against a disposable local database and a local production-mode server.
// Never pass real credentials or point the app at real inventory, email, SMS or payments.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";
import { createHash } from "node:crypto";

const base = new URL(process.env.AUDIT_URL || "http://127.0.0.1:3108");
assert(base.protocol === "http:" && base.hostname === "127.0.0.1", "Use a throwaway loopback server.");
assert(process.env.AUDIT_DISPOSABLE_DB === "1", "Confirm this is a disposable local database.");
const dbUrl = new URL(process.env.DATABASE_URL);
assert(dbUrl.hostname === "127.0.0.1", "Use only a disposable loopback database.");
const db = new PrismaClient();
let successes = 0;
const failures = [];
const guest = {};
const employee = {};
const reviewer = {};
const admin = {};
const suffix = randomUUID().slice(0, 8);
const password = "fixture-test-password-43";
const date = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
const nextDate = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
const tripSearch = { origin: "Mehsana", destination: "Mumbai Airport (BOM)", travelDate: date, departureTime: "08:00", strictFilters: true };
const syntheticId = "00000000-0000-4000-8000-000000000000";
let tripId, expenseId, ticketId, quote;
async function req(path, options = {}) {
  assert(path.startsWith("/") && !path.startsWith("//"));
  const { method = "GET", data, status = 200, as = guest, html = false, extraHeaders = {} } = options;
  const headers = { ...(as.cookie ? { cookie: as.cookie } : {}), ...(data === undefined ? {} : { "content-type": "application/json" }), ...extraHeaders };
  const res = await fetch(new URL(path, base), { method, headers, redirect: "manual",
    signal: AbortSignal.timeout(25_000), ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  for (const c of res.headers.getSetCookie()) if (c.startsWith("travel_one_session=")) as.cookie = c.split(";")[0];
  const raw = await res.text();
  const expectStatus = Array.isArray(status) ? status : [status];
  assert(expectStatus.includes(res.status), `${method} ${path}: expected ${expectStatus}; got ${res.status} ${raw.startsWith("{") ? raw.slice(0, 250) : ""}`);
  if (html) assert(/<!DOCTYPE|<html/i.test(raw), `${path} did not return HTML`);
  return { res, raw, json: res.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : null };
}
async function check(name, action) {
  try { await action(); successes++; console.log("PASS", name); }
  catch (error) { failures.push(name); console.error("FAIL", name, error.message); }
}
function signUp(label, as) {
  const email = `local-${label}-${suffix}@example.test`;
  return req("/api/auth/register", { method: "POST", status: 201, as, data: { email, password, fullName: "QA Fixture" } })
    .then(({ res, json }) => {
      assert.equal(json.user.role, "employee");
      // Consume only the first auth-cookie name=value, not attributes or secret output.
      as.cookie = res.headers.getSetCookie()[0]?.split(";")[0];
      assert(as.cookie);
      as.email = email;
      as.id = json.user.id;
    });
}
const publicPages = ["/", "/plan", "/offline", "/saved-journeys", "/login", "/forgot-password", "/reset-password", "/privacy", "/terms"];
const accountPages = ["/dashboard", "/ai", "/alerts", "/approvals", "/autonomous", "/documents", "/expenses", "/live", "/partner", "/profile", "/refunds", "/reports", "/support", "/trips", "/wallet", "/admin", "/admin/flight-pilot"];
for (const path of publicPages) await check(`public page ${path}`, async () => { await req(path, { html: true }); });
for (const path of accountPages) await check(`guest redirected from ${path}`, async () => {
  const { res } = await req(path, { status: [303, 307, 308] });
  const login = new URL(res.headers.get("location"), base);
  assert.equal(login.pathname, "/login");
  if (path !== "/dashboard") assert.equal(login.searchParams.get("next"), path);
});
await check("production-mode database health", async () => { const { json } = await req("/api/health"); assert.equal(json.status, "ok"); });
await check("register two isolated local accounts", async () => { await signUp("employee", employee); await signUp("reviewer", reviewer); });
await check("login, session and incorrect password", async () => {
  await req("/api/auth/login", { method: "POST", status: 401, data: {email: employee.email, password: password + "x"} });
  const {res} = await req("/api/auth/login", {method:"POST", as: employee, data:{email:employee.email,password}});
  employee.cookie = res.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await req("/api/auth/me", {as:employee})).json.user.id, employee.id);
});
await check("duplicate registration and public role restrictions", async () => {
  const email = `local-duplicate-${suffix}@example.test`;
  const fields = { email, password, fullName: "Duplicate Fixture", role: "super_admin" };
  const attempts = await Promise.all([
    req("/api/auth/register", { method: "POST", data: fields, status: [201, 409] }),
    req("/api/auth/register", { method: "POST", data: fields, status: [201, 409] }),
  ]);
  assert.deepEqual(attempts.map(result => result.res.status).sort(), [201, 409]);
  assert.equal(attempts.find(result => result.res.status === 201).json.user.role, "employee");
  await req("/api/auth/register", { method: "POST", data: { ...fields, email: "fixture@travelone.local" }, status: 400 });
});
await check("parallel sessions are independently issued and session expiry is enforced", async () => {
  const second = {};
  const third = {};
  const signIn = as => req("/api/auth/login", {
    method: "POST", data: { email: employee.email, password }, as,
  });
  await Promise.all([signIn(second), signIn(third)]);
  assert.notEqual(second.cookie, third.cookie);
  await db.userSession.update({
    where: { tokenHash: createHash("sha256").update(second.cookie.split("=")[1]).digest("hex") },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  await req("/api/profile", { as: second, status: 401 });
  await req("/api/profile", { as: third });
});
await check("browser mutations require the same origin", async () => {
  const data = { fullName: "QA Fixture" };
  await req("/api/profile", { method: "PATCH", as: employee, data, status: 403, extraHeaders: {
    origin: "https://example.test",
  } });
  await req("/api/profile", { method: "PATCH", as: employee, data, extraHeaders: { origin: base.origin } });
});
await check("password-reset tokens are single-use and revoke older sessions", async () => {
  const account = {};
  await signUp("reset", account);
  const raw = createHash("sha256").update(randomUUID()).digest("hex");
  await db.user.update({ where: { id: account.id }, data: {
    resetTokenHash: createHash("sha256").update(raw).digest("hex"),
    resetTokenExpiry: new Date(Date.now() + 120_000),
  } });
  const data = { token: raw, newPassword: "isolated-new-password-43" };
  const results = await Promise.all(Array.from({ length: 2 }, () =>
    req("/api/auth/reset-password", { method: "POST", data, status: [200, 400] })));
  assert.deepEqual(results.map(result => result.res.status).sort(), [200, 400]);
  await req("/api/profile", { as: account, status: 401 });
  await req("/api/auth/login", { method: "POST", as: account, data: { email: account.email, password: data.newPassword } });
  await req("/api/profile", { as: account });
});
for (const path of accountPages) await check(`signed-in page ${path}`, async () => {
  if (path === "/admin/flight-pilot") { await req(path, { as: employee, status: [303, 307, 308, 404] }); return; }
  await req(path, { as: employee, html: true });
});
const userReads = ["/api/dashboard", "/api/profile", "/api/profile/addresses", "/api/profile/passengers", "/api/profile/sessions",
  "/api/trips", "/api/expenses", "/api/documents", "/api/notifications", "/api/alerts", "/api/announcements",
  "/api/bookings", "/api/bookings/refunds", "/api/partner", "/api/support", "/api/ai/conversations",
  "/api/reports", "/api/approvals", "/api/users/trips"];
for (const path of userReads) await check(`signed-in API ${path}`, async () => {
  await req(path, { as: employee, status: [200, 403] });
});
for (const path of ["/api/admin/users", "/api/admin/providers", "/api/admin/analytics"])
  await check(`role gate ${path}`, async () => { await req(path, { as: employee, status: [401, 403, 405] }); });
await check("admin functions are restricted to the test administrator", async () => {
  await req("/api/admin/settings", {method:"PATCH",data:{},as:employee,status:403});
  await req("/api/admin/storage-check", {method:"POST",data:{},as:employee,status:403});
  await signUp("admin",admin);
  await db.user.update({where:{id:admin.id},data:{role:"administrator"}});
  await req("/api/auth/login",{method:"POST",as:admin,data:{email:admin.email,password}});
  await req("/admin/flight-pilot",{as:admin,html:true});
  for(const path of ["/api/admin/users","/api/admin/settings","/api/admin/providers","/api/admin/analytics","/api/admin/backup"]) {
    await req(path,{as:admin});
  }
  const storage=await req("/api/admin/storage-check",{method:"POST",as:admin,status:503,data:{}});
  assert.equal(storage.json.status,"unconfigured");
});
await check("invalid trip dates, expense dates, and pagination give helpful validation", async () => {
  const trip={title:"Date validation",origin:"Mehsana",destination:"Mumbai",startDate:nextDate,endDate:date};
  await req("/api/trips",{method:"POST",as:employee,status:400,data:trip});
  await req("/api/trips",{method:"POST",as:employee,status:400,data:{...trip,startDate:"2099-02-29",endDate:nextDate}});
  await req("/api/expenses",{method:"POST",as:employee,status:400,data:{category:"Transport",expenseDate:"2099-02-29",amountInr:20}});
  await req("/api/expenses?page=invalid",{as:employee,status:400});
});
await check("trip creation, detail and record isolation", async () => {
  const {json} = await req("/api/trips", {method:"POST", as:employee, status:201, data:{
    title:"Fixture trip", origin:"Mehsana", destination:"Mumbai", startDate:date, endDate:nextDate, mode:"train", budgetInr:3000,
  }});
  tripId = json.trip.id;
  await req(`/trips/${tripId}`,{as:employee,html:true});
  await req(`/api/trips/${tripId}`,{as:employee});
  await req(`/api/trips/${tripId}`,{as:reviewer,status:[403,404]});
  const exportDoc = await req(`/api/trips/${tripId}/export-docx`, {as:employee});
  assert.match(exportDoc.res.headers.get("content-type") || "", /officedocument/);
});
await check("trip task, traveler, note, and transport leg actions", async () => {
  const path=`/api/trips/${tripId}`;
  const a={as:employee,method:"POST",status:201};
  const task=(await req(path+"/tasks",{...a,data:{title:"Fixture checklist item",category:"Packing"}})).json.task;
  await req(path+"/tasks/"+task.id,{as:employee,method:"PATCH",data:{isDone:true}});
  await req(path+"/tasks/"+task.id,{as:employee,method:"DELETE"});
  await req(path+"/tasks",{...a,data:{autoGenerate:true}});
  const member=(await req(path+"/members",{...a,data:{name:"Fixture Traveler"}})).json.member;
  await req(path+"/members/"+member.id,{as:employee,method:"DELETE"});
  await req(path+"/comments",{...a,data:{body:"Fixture comment"}});
  const leg=(await req(path+"/legs",{...a,data:{mode:"train",fromLocation:"Mehsana",toLocation:"Mumbai",fareInr:475}})).json.leg;
  await req(path+"/legs/"+leg.id,{as:employee,method:"PATCH",data:{bookingStatus:"held"}});
  await req(path+"/legs/"+leg.id,{as:employee,method:"DELETE"});
  await req(path,{as:employee,method:"PATCH",data:{notes:"Updated fixture notes"}});
});
await check("expense creation and detail", async () => {
  const {json} = await req("/api/expenses",{method:"POST", as:employee, status:201,data:{
    category:"Transport", expenseDate:date, amountInr:345, vendorName:"Fixture provider", ...(tripId?{tripId}:{})
  }});
  expenseId=json.expense.id;
  await req(`/api/expenses/${expenseId}`,{method:"PATCH",as:employee,status:403,data:{approvalStatus:"approved"}});
  assert((await req("/api/expenses",{as:employee})).json.expenses.some(e=>e.id===expenseId));
  assert(!(await req("/api/expenses",{as:reviewer})).json.expenses.some(e=>e.id===expenseId));
  await req(`/api/expenses/${expenseId}`,{method:"PATCH",as:admin,data:{approvalStatus:"approved"}});
  assert((await req("/api/expenses",{as:employee})).json.expenses.some(e=>e.id===expenseId && e.approvalStatus==="approved"));
});
await check("profile and saved address/passenger round trips", async () => {
  await req("/api/profile", {method:"PATCH", as:employee, data:{fullName:"Updated Fixture",preferredLang:"en"}});
  const addr = await req("/api/profile/addresses",{method:"POST",status:201,as:employee,data:{label:"Fixture",address:"Test landmark",city:"Mehsana"}});
  await req(`/api/profile/addresses?id=${addr.json.address.id}`,{method:"DELETE",as:employee});
  const passenger=await req("/api/profile/passengers",{method:"POST",status:201,as:employee,data:{fullName:"Test Passenger",ageCategory:"adult"}});
  await req(`/api/profile/passengers?id=${passenger.json.passenger.id}`,{method:"DELETE",as:employee});
});
await check("support and price-alert records", async () => {
  const support = await req("/api/support",{method:"POST",status:201,as:employee,data:{subject:"Fixture question",message:"Local test only.",category:"Technical"}});
  ticketId=support.json.ticket.id; assert(ticketId);
  const alert = await req("/api/alerts",{method:"POST",status:[200,201],as:employee,data:{origin:"Mehsana",destination:"Mumbai",travelDate:date,maxBudgetInr:2500}});
  assert(alert.json);
});
await check("account consent and actual authenticator setup/login/disable", async () => {
  const as=reviewer;
  await req("/api/profile/consent",{as,method:"PATCH",data:{
    emailConfirmations:false,smsAlerts:false,whatsappAlerts:false,aiPreferenceMemory:false,dataRetentionDays:180,
  }});
  const setup=(await req("/api/auth/2fa/setup",{as,method:"POST"})).json;
  assert.match(setup.qrDataUrl,/^data:image\/png/);
  await req("/api/auth/2fa/confirm",{as,method:"POST",data:{code:authenticator.generate(setup.secret)}});
  await req("/api/auth/logout",{as,method:"POST"});
  const r=await req("/api/auth/login",{as,method:"POST",data:{email:as.email,password}});
  assert.equal(r.json.requiresTwoFactor,true);
  await req("/api/auth/2fa/verify-login",{as,method:"POST",data:{
    code:authenticator.generate(setup.secret),challengeToken:r.json.challengeToken,
  }});
  await req("/api/auth/2fa/verify-login",{method:"POST", status:401, data:{
    code:authenticator.generate(setup.secret),challengeToken:r.json.challengeToken,
  }});
  await req("/api/profile",{as});
  await req("/api/auth/2fa/disable",{as,method:"POST",data:{password}});
});
await check("partner onboarding, fleet and route management with synthetic details", async () => {
  const as=reviewer;
  await req("/api/partner",{as,method:"POST",status:201,data:{
    action:"register_partner",businessName:"Local Fixture Fleet",operatorType:"cab_fleet",contactPhone:"9000000001",city:"Mehsana",
  }});
  await req("/api/partner",{as,method:"POST",status:201,data:{
    action:"add_vehicle",vehicleNumber:"GJ-FIXTURE",vehicleType:"Sedan",capacity:4,driverName:"Test Driver",driverPhone:"9000000001",
  }});
  await req("/api/partner",{as,method:"POST",status:201,data:{
    action:"add_route",mode:"cab",originCity:"Mehsana",destCity:"Mumbai",departureTime:"07:30",durationMin:420,fareInr:2000,seatsAvailable:4,
  }});
  assert((await req("/api/partner",{as})).json.partner.routes.length);
});
await check("direct, round-trip, multi-city and exact-pin journey search", async () => {
  const run=(data)=>req("/api/journeys/search",{method:"POST",data:{...tripSearch,...data}});
  const plain=(await run({})).json;
  assert(plain.journeys.length); quote=plain.journeys[0];
  assert((await run({tripType:"round_trip",returnDate:nextDate})).json.returnJourneys.length);
  assert((await run({tripType:"multi_city",extraStops:[{origin:"Mumbai",destination:"Pune",travelDate:nextDate}]})).json.multiCityLegs[0].options.length);
  const exact=(await run({requireDoorPoints:true,originPoint:{lat:23.59,lng:72.37},destinationPoint:{lat:19.097,lng:72.874},destination:"BOM T2"})).json;
  assert(exact.journeys.length);
  assert.equal(exact.journeys[0].segments.at(-1).toName,"BOM T2");
  assert((await req("/api/journeys/search",{method:"POST",status:422,data:{...tripSearch,destination:"Mumbai Airport"}})).json.error.includes("NMI"));
});
const journeyCases = [
  ["Ahmedabad to Mumbai by train", { origin:"Ahmedabad", destination:"Mumbai", preferredModes:["train"] }],
  ["Ahmedabad to Delhi by flight", { origin:"Ahmedabad", destination:"Delhi", preferredModes:["flight"] }],
  ["Mehsana to Ahmedabad by public transport", { origin:"Mehsana", destination:"Ahmedabad", preferredModes:["train","govt_bus"], avoidModes:["flight"] }],
  ["Viramgam to Gandhidham by rail", { origin:"Viramgam", destination:"Gandhidham", preferredModes:["train"] }],
  ["door-to-door cab, train and metro", { origin:"Ahmedabad", destination:"Mumbai",
    originPoint:{lat:23.05,lng:72.47}, destinationPoint:{lat:19.069,lng:72.870}, requireDoorPoints:true, preferredModes:["train"] }],
  ["journey under ₹3,000", { origin:"Ahmedabad", destination:"Mumbai", budgetInr:3000 }],
  ["family with children and heavy luggage", { origin:"Ahmedabad", destination:"Mumbai", adults:2, children:2, luggage:"heavy" }],
  ["senior traveler", { origin:"Ahmedabad", destination:"Mumbai", adults:0, seniors:1, maxTransfers:1 }],
  ["wheelchair-friendly modes, provider confirmation required", { origin:"Ahmedabad", destination:"Mumbai", accessibleOnly:true }],
  ["overnight journey", { origin:"Ahmedabad", destination:"Mumbai", departureTime:"22:30", preferredModes:["train"] }],
];
for (const [name, data] of journeyCases) await check(`planning scenario ${name}`, async () => {
  const { json } = await req("/api/journeys/search", { method: "POST", data: { ...tripSearch, ...data } });
  assert(json.journeys.length, "Expected planning alternatives for this scenario.");
  for (const journey of json.journeys) {
    assert.equal(journey.availabilityStatus, "unverified");
    assert(journey.segments.every(leg => leg.availability === "unverified"));
    for (let i = 1; i < journey.segments.length; i++) {
      assert(Date.parse(journey.segments[i-1].scheduledArriveAt) <= Date.parse(journey.segments[i].scheduledDepartAt));
    }
    if (data.budgetInr) assert(journey.totalFareInr <= data.budgetInr);
    if (data.accessibleOnly) assert(journey.accessibleFriendly);
    if (data.luggage === "heavy") assert(journey.luggageCompatible);
    if (data.maxTransfers) assert(journey.transfersCount <= data.maxTransfers);
  }
  if (name === "overnight journey") assert(json.journeys.some(j => j.totalDurationMin > 180));
  if (name === "door-to-door cab, train and metro") {
    assert(json.journeys.some(j => j.modesUsed.includes("train") && j.modesUsed.includes("cab") && j.modesUsed.includes("metro")));
  }
});
await check("invalid, past and impossible planning requests are rejected", async () => {
  for (const data of [
    { destination:"Unsupported Fixture Place" }, { travelDate:"2000-01-01" },
    { requiredArrivalTime:"07:59" }, { tripType:"multi_city" },
    { tripType:"round_trip", returnDate:date, returnTime:"07:30" },
    { adults:0, children:0, seniors:0 },
  ]) await req("/api/journeys/search", { method:"POST", status:422, data:{...tripSearch,...data} });
  await req("/api/journeys/search", { method:"POST",status:400,data:{...tripSearch,preferredModes:["invalid"]} });
});
await check("no matching routes and overlapping return journeys produce no misleading alternatives", async () => {
  const { json } = await req("/api/journeys/search", {method:"POST",data:{...tripSearch,budgetInr:1}});
  assert.deepEqual(json.journeys, []);
  const round = await req("/api/journeys/search", {method:"POST",data:{
    ...tripSearch, tripType:"round_trip", returnDate:date, returnTime:"08:01",
  }});
  assert.deepEqual(round.json.journeys, []);
});
await check("availability and AI recommendation without paid credentials", async () => {
  assert(quote);
  await req("/api/journeys/availability", {method:"POST", data:{ token:quote.availabilityToken, passengers:quote.availabilityPassengers, legs:quote.segments }});
  const found = await req("/api/journeys/search",{method:"POST",data:tripSearch});
  if (found.json.recommendationToken) {
    await req("/api/journeys/recommendation", {method:"POST", data:{ token:found.json.recommendationToken, priority:"balanced" }});
  }
});
await check("live provider disabled in an unconfigured fixture", async () => {
  const r=await req("/api/journeys/duffel-offers",{method:"POST",data:{...tripSearch,adults:1}});
  assert.equal(r.json.status,"unconfigured");
});
await check("production cannot capture payment or run demo booking", async () => {
  const b=await req("/api/bookings",{method:"POST",as:employee,status:503,data:{}});
  assert.match(b.json.error,/book/i);
  const pay=await req("/api/payments/create",{method:"POST",as:employee,status:503,data:{tripRequestId:syntheticId,approvalId:syntheticId}});
  assert.match(pay.json.error,/no payment/i);
});
await check("AI trip brief and conversation lifecycle", async () => {
  const found=await req("/api/ai/trip/analyze",{method:"POST",data:{prompt:"Mehsana to Mumbai by train tomorrow, one adult"}});
  assert(found.json.requirements);
  const conversation=(await req("/api/ai/conversations",{as:employee,method:"POST",status:201,data:{title:"Local fixture"}})).json.conversation;
  await req("/api/ai/conversations",{as:employee,method:"PATCH",data:{id:conversation.id,title:"Renamed fixture"}});
  await req(`/api/ai/conversations?id=${conversation.id}`,{as:employee,method:"DELETE"});
});
await check("document visibility is isolated across personal accounts", async () => {
  const fixture = await db.document.create({ data: {
    ownerId: employee.id, title: "Local access-control fixture", fileName: "fixture.pdf",
    fileSizeBytes: 10, mimeType: "application/pdf", storageKey: "fixture-only",
    accessScope: "organization",
  } });
  const own = await req("/api/documents", { as: employee });
  const other = await req("/api/documents", { as: reviewer });
  assert(own.json.documents.some(document => document.id === fixture.id));
  assert(!other.json.documents.some(document => document.id === fixture.id));
  await req(`/api/documents/${fixture.id}/download`, { as: reviewer, status: 404 });
});
await check("document storage is not writable without production object storage", async () => {
  const headers={cookie:employee.cookie};
  const form=new FormData();
  form.set("file",new Blob(["fixture file"],{type:"text/plain"}),"local-test.txt");
  form.set("title","Local fixture");
  const r=await fetch(new URL("/api/documents",base),{method:"POST",headers,body:form});
  assert([400,403,503].includes(r.status), `document fixture returned ${r.status}`);
});
await check("unconfigured mobile sign-in creates no account or SMS", async () => {
  const before=await db.user.count();
  const response=await req("/api/auth/otp/request",{method:"POST",status:503,data:{phone:"9000000001"}});
  assert.match(response.json.error,/provider is configured/);
  assert.equal(await db.user.count(),before);
});
await check("clearing an admin alert preserves booking lifecycle", async () => {
  const booking = await db.booking.create({ data: {
    bookingCode: `LOCAL-${suffix}`, userId: employee.id, originAddress: "Ahmedabad", destinationAddress: "Mumbai",
    subtotalInr: 0, totalPayableInr: 0, status: "partial_failure", lifecycleState: "PARTIALLY_BOOKED",
    disruptionAlert: "Isolated fixture",
  } });
  const data = { bookingId: booking.id, action: "mark_resolved" };
  await req("/api/admin/recovery", { method: "POST", as: employee, data, status: 403 });
  await req("/api/admin/recovery", { method: "POST", as: admin, data });
  const saved = await db.booking.findUnique({ where: { id: booking.id } });
  assert.equal(saved.lifecycleState, "PARTIALLY_BOOKED");
  assert.equal(saved.disruptionAlert, null);
  await req("/api/admin/recovery", { method: "POST", as: admin, data: { ...data, action: "mark_completed" }, status: 409 });
});
await check("logout revokes an authenticated session", async () => {
  await req("/api/auth/logout",{method:"POST",as:employee});
  await req("/api/profile",{status:401,as:employee});
});
await db.$disconnect();
console.log(`RESULT ${successes} passed, ${failures.length} failed`);
if (failures.length) process.exitCode=1;
