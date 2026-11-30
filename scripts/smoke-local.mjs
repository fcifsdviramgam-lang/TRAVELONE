// Run only against a disposable local database and a local production-mode server.
// Never pass real credentials or point the app at real inventory, email, SMS or payments.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";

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
  const { method = "GET", data, status = 200, as = guest, html = false } = options;
  const headers = { ...(as.cookie ? { cookie: as.cookie } : {}), ...(data === undefined ? {} : { "content-type": "application/json" }) };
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
await check("logout revokes an authenticated session", async () => {
  await req("/api/auth/logout",{method:"POST",as:employee});
  await req("/api/profile",{status:401,as:employee});
});
await db.$disconnect();
console.log(`RESULT ${successes} passed, ${failures.length} failed`);
if (failures.length) process.exitCode=1;
