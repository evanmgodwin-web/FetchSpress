// Checks the money rules (src/lib/totals.ts) and the forecast logic (src/lib/forecast.ts). Run: npm run test:logic
import fs from "fs";
import ts from "typescript";
import os from "os"; import path from "path"; import { pathToFileURL } from "url";
const tmp = fs0();
function fs0() { return fs.mkdtempSync(path.join(os.tmpdir(), "logic-")); }
for (const f of ["totals","forecast","margin","trends","orderLineEdit","calendar","costInput","sort","timing","activity","duplicateProduct","tasks","chartLabels","aiSummary","stackOrder","orderTimeline","csv","etsySales","listingMatch","salesDraft","noteRefs","listingSimilar","orderBoard"]) {
  const out = ts.transpileModule(fs.readFileSync(`src/lib/${f}.ts`,"utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText;
  fs.writeFileSync(path.join(tmp, `${f}.mjs`), out);
}
fs.writeFileSync(path.join(tmp, "etsySales.mjs"), fs.readFileSync(path.join(tmp, "etsySales.mjs"), "utf8").replace(/from "@\/lib\/csv"/g, 'from "./csv.mjs"'));
fs.writeFileSync(path.join(tmp, "salesDraft.mjs"), fs.readFileSync(path.join(tmp, "salesDraft.mjs"), "utf8").replace(/from "@\/lib\/listingMatch"/g, 'from "./listingMatch.mjs"'));
fs.writeFileSync(path.join(tmp, "listingSimilar.mjs"), fs.readFileSync(path.join(tmp, "listingSimilar.mjs"), "utf8").replace(/from "@\/lib\/listingMatch"/g, 'from "./listingMatch.mjs"'));
// sort imports paging under the alias path
fs.writeFileSync(path.join(tmp, "sort.mjs"), fs.readFileSync(path.join(tmp, "sort.mjs"), "utf8").replace(/from "@\/lib\/paging"/g, 'from "./paging.mjs"'));
fs.writeFileSync(path.join(tmp, "aiSummary.mjs"), fs.readFileSync(path.join(tmp, "aiSummary.mjs"), "utf8").replace(/from "@\/lib\/forecast"/g, 'from "./forecast.mjs"'));
// forecast is imported by trends under the alias path; point it at the temp copy
fs.writeFileSync(path.join(tmp, "trends.mjs"), fs.readFileSync(path.join(tmp, "trends.mjs"), "utf8").replace(/from "@\/lib\/forecast"/g, 'from "./forecast.mjs"'));
const mg = await import(pathToFileURL(path.join(tmp, "margin.mjs")).href); const tr = await import(pathToFileURL(path.join(tmp, "trends.mjs")).href);
fs.writeFileSync(path.join(tmp, "config.mjs"), ts.transpileModule(fs.readFileSync("src/lib/supabase/config.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
fs.writeFileSync(path.join(tmp, "files.mjs"), ts.transpileModule(fs.readFileSync("src/lib/files.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const fl = await import(pathToFileURL(path.join(tmp, "files.mjs")).href);
fs.writeFileSync(path.join(tmp, "qr.mjs"), ts.transpileModule(fs.readFileSync("src/lib/qr.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
fs.writeFileSync(path.join(tmp, "thumbs.mjs"), ts.transpileModule(fs.readFileSync("src/lib/thumbs.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
fs.writeFileSync(path.join(tmp, "pictures.mjs"), ts.transpileModule(fs.readFileSync("src/lib/pictures.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
fs.writeFileSync(path.join(tmp, "thumbs.mjs"), fs.readFileSync(path.join(tmp, "thumbs.mjs"), "utf8").replace(/from "@\/lib\/pictures"/g, 'from "./pictures.mjs"'));
const th = await import(pathToFileURL(path.join(tmp, "thumbs.mjs")).href);
const qr = await import(pathToFileURL(path.join(tmp, "qr.mjs")).href);
const cfg = await import(pathToFileURL(path.join(tmp, "config.mjs")).href);
const t = await import(pathToFileURL(path.join(tmp, "totals.mjs")).href); const f = await import(pathToFileURL(path.join(tmp, "forecast.mjs")).href);
fs.writeFileSync(path.join(tmp, "csv.mjs"), ts.transpileModule(fs.readFileSync("src/lib/csv.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
fs.writeFileSync(path.join(tmp, "shopify.mjs"), ts.transpileModule(fs.readFileSync("src/lib/shopifyImport.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText.replace(/from "@\/lib\/csv"/g, 'from "./csv.mjs"'));
fs.writeFileSync(path.join(tmp, "wspick.mjs"), ts.transpileModule(fs.readFileSync("src/lib/workspacePick.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const wp = await import(pathToFileURL(path.join(tmp, "wspick.mjs")).href);
fs.writeFileSync(path.join(tmp, "orderDraft.mjs"), ts.transpileModule(fs.readFileSync("src/lib/orderDraft.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const cl = await import(pathToFileURL(path.join(tmp, "chartLabels.mjs")).href);
const tk = await import(pathToFileURL(path.join(tmp, "tasks.mjs")).href);
const od = await import(pathToFileURL(path.join(tmp, "orderDraft.mjs")).href);
const le = await import(pathToFileURL(path.join(tmp, "orderLineEdit.mjs")).href);
const cal = await import(pathToFileURL(path.join(tmp, "calendar.mjs")).href);
const ci = await import(pathToFileURL(path.join(tmp, "costInput.mjs")).href);
const tm = await import(pathToFileURL(path.join(tmp, "timing.mjs")).href);
const fc = await import(pathToFileURL(path.join(tmp, "forecast.mjs")).href);
fs.writeFileSync(path.join(tmp, "redirectDigest.mjs"), ts.transpileModule(fs.readFileSync("src/lib/redirectDigest.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const rdg = await import(pathToFileURL(path.join(tmp, "redirectDigest.mjs")).href);
fs.writeFileSync(path.join(tmp, "liveSearch.mjs"), ts.transpileModule(fs.readFileSync("src/lib/liveSearch.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const ls = await import(pathToFileURL(path.join(tmp, "liveSearch.mjs")).href);
fs.writeFileSync(path.join(tmp, "quickView.mjs"), ts.transpileModule(fs.readFileSync("src/lib/quickView.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const qv = await import(pathToFileURL(path.join(tmp, "quickView.mjs")).href);
fs.writeFileSync(path.join(tmp, "memberships.mjs"), ts.transpileModule(fs.readFileSync("src/lib/memberships.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const mem = await import(pathToFileURL(path.join(tmp, "memberships.mjs")).href);
fs.writeFileSync(path.join(tmp, "fun.mjs"), ts.transpileModule(fs.readFileSync("src/lib/fun.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const fun = await import(pathToFileURL(path.join(tmp, "fun.mjs")).href);
fs.writeFileSync(path.join(tmp, "reorder.mjs"), ts.transpileModule(fs.readFileSync("src/lib/reorder.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const reorder = await import(pathToFileURL(path.join(tmp, "reorder.mjs")).href);
fs.writeFileSync(path.join(tmp, "hoverPosition.mjs"), ts.transpileModule(fs.readFileSync("src/lib/hoverPosition.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const hp = await import(pathToFileURL(path.join(tmp, "hoverPosition.mjs")).href);
fs.writeFileSync(path.join(tmp, "paging.mjs"), ts.transpileModule(fs.readFileSync("src/lib/paging.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const pg = await import(pathToFileURL(path.join(tmp, "paging.mjs")).href);
const so = await import(pathToFileURL(path.join(tmp, "sort.mjs")).href);
const ac = await import(pathToFileURL(path.join(tmp, "activity.mjs")).href);
const dp = await import(pathToFileURL(path.join(tmp, "duplicateProduct.mjs")).href);

const csvm = await import(pathToFileURL(path.join(tmp, "csv.mjs")).href); const sh = await import(pathToFileURL(path.join(tmp, "shopify.mjs")).href);
const eq=(a,b,m)=>{ if(JSON.stringify(a)!==JSON.stringify(b)){console.log("FAIL",m,a,b);process.exitCode=1} else console.log("ok",m)};
// Estimated arrival follows the ready to ship date (decision 296)
{
  fs.writeFileSync(path.join(tmp, "orderBoard.mjs"), fs.readFileSync(path.join(tmp, "orderBoard.mjs"), "utf8").replace(/from "@\/lib\/forecast"/g, 'from "./forecast.mjs"'));
  const ob = await import(pathToFileURL(path.join(tmp, "orderBoard.mjs")).href);
  const typ = { days: 30, orders: 2, basis: "supplier" };
  const hist = [
    { supplier_id: "s", status: "delivered", order_date: "2026-10-01", production_done_on: "2026-10-10", delivered_on: "2026-10-20" },
    { supplier_id: "s", status: "delivered", order_date: "2026-10-01", production_done_on: "2026-10-10", delivered_on: "2026-10-24" },
    { supplier_id: "s", status: "delivered", order_date: "2026-10-01", production_done_on: "2026-10-10", delivered_on: "2026-10-10" },
  ];
  const times = (over) => ob.transitTimes([{ id: "s", default_ship_days: 20, use_actual_shipping: true, ...over }], over.history ?? hist).get("s") ?? null;
  eq(times({}), { days: 12, basis: "actual", orders: 2 }, "shipping time: the supplier's real average, same-day entries left out");
  eq(times({ use_actual_shipping: false }), { days: 20, basis: "default", orders: 0 }, "shipping time: the default when its own data is off");
  eq(times({ history: [] }), { days: 20, basis: "default", orders: 0 }, "shipping time: the default until there is data");
  eq(times({ history: [], default_ship_days: null }), null, "shipping time: none without a default or data");
  const o = { status: "in_production", order_date: "2026-11-30", cycle_started_on: "2026-12-01", delivered_on: null, production_ends_on: "2026-12-08", production_done_on: null };
  const at = (over, transit = { days: 12, basis: "actual", orders: 2 }, today = "2026-12-08") => ob.orderPace({ ...o, ...over }, today, typ, transit);
  eq([at({}).arrival, at({}).shift], ["2026-12-20", null], "arrival: estimated ship date plus shipping time");
  eq([at({ production_done_on: "2026-12-07" }).arrival, at({ production_done_on: "2026-12-07" }).shift], ["2026-12-19", -1], "arrival: a day early moves it a day earlier");
  eq(at({ production_done_on: "2026-12-11" }).arrival, "2026-12-23", "arrival: ready late moves it later");
  eq([at({}, null).arrival, at({}, null).expected], [null, null], "arrival: no estimate without a shipping time");
  eq([at({ production_done_on: "2026-12-07", arrival_set_on: "2027-01-15" }).arrival, at({ production_done_on: "2026-12-07", arrival_set_on: "2027-01-15" }).shift], ["2027-01-15", null], "arrival: a date the user set wins");
  const swap = at({ production_done_on: "2026-12-08", arrival_set_on: "2026-12-05", arrival_typed_on: "2026-12-01" }, { days: 20, basis: "default", orders: 0 });
  eq([swap.arrival, swap.replaced, swap.basis], ["2026-12-28", "2026-12-05", "default"], "arrival: ready after the typed date gives ready plus shipping time");
  eq(at({ production_done_on: "2026-12-08", arrival_set_on: "2026-12-05", arrival_typed_on: "2026-12-01" }, null).arrival, "2026-12-08", "arrival: with no shipping time it is the ready date");
  const note = ob.arrivalShift(at({ production_done_on: "2026-12-06" }), "2026-12-08", (x) => x);
  eq([note.label, note.days], ["2 days early", -2], "arrival: the marker says how early");
  eq(ob.arrivalShift(at({}), "2026-12-08", (x) => x), null, "arrival: no marker without a ready date");
  const t12 = { days: 12, basis: "actual", orders: 2 };
  const lateWait = at({}, t12, "2026-12-18");
  eq([lateWait.arrival, lateWait.originalArrival, lateWait.shift, lateWait.waiting], ["2026-12-30", "2026-12-20", 10, 10], "late: not ready, arrival counts from today");
  eq([lateWait.expected, lateWait.elapsed], [19, 17], "late: progress is judged against the original arrival");
  eq([at({}, t12, "2026-12-22").state, at({}, t12, "2026-12-22").delta], ["over", 2], "late: over once the original arrival passes");
  const typedLate = { arrival_set_on: "2027-01-15", arrival_typed_on: "2026-12-18" };
  eq(at(typedLate, t12, "2026-12-20").arrival, "2027-01-17", "late: a typed date gains only the delay after it was typed");
  eq(at({ arrival_set_on: "2027-01-15", arrival_typed_on: "2026-12-02", production_done_on: "2026-12-05" }, t12, "2026-12-08").arrival, "2027-01-12", "early: a typed date moves earlier");
  const gone = at({ status: "shipped", production_done_on: "2026-12-08" }, t12, "2026-12-23");
  eq([gone.arrival, gone.overdue, ob.arrivalShift(gone, "2026-12-08", (x) => x).label], ["2026-12-20", 3, "3 days late"], "late: a shipped order keeps its arrival date and shows how late");
  const readyLate = at({ production_done_on: "2026-12-11" }, t12, "2026-12-28");
  eq([readyLate.arrival, ob.arrivalShift(readyLate, "2026-12-08", (x) => x).label], ["2026-12-23", "5 days late"], "late: counted from the arrival date shown");
  eq([at({ status: "pending" }).expected, at({ status: "pending" }).arrival], [null, null], "pending: nothing is estimated");
  const judged = at({ status: "delivered", delivered_on: "2026-12-22", delivered_estimate_on: "2026-12-20" }, t12, "2026-12-28");
  eq([judged.basis, judged.expected, judged.delta, judged.state], ["saved", 19, 2, "done_slow"], "delivered: judged against its own saved estimate");
  const kept = at({ status: "shipped", production_done_on: "2026-12-08", frozen_ship_on: "2026-12-08", frozen_ship_days: 5 }, t12, "2026-12-23");
  eq([kept.arrival, kept.overdue], ["2026-12-13", 10], "frozen: a passed arrival does not follow the new average");
  eq(at({ status: "shipped", production_done_on: "2026-12-09", frozen_ship_on: "2026-12-08", frozen_ship_days: 5 }, t12, "2026-12-10").arrival, "2026-12-21", "frozen: a new ready date estimates afresh");
  eq(ob.balanceDueOn(o, "2026-12-18"), "2026-12-18", "balance: a late order is due today");
  eq(ob.balanceDueOn(o, "2026-12-05"), "2026-12-08", "balance: otherwise on the estimated ship date");
  eq(ob.balanceDueOn({ ...o, production_done_on: "2026-12-05" }, "2026-12-18"), "2026-12-05", "balance: on the ready date once there is one");
}
// requirements example: 1000 merch, 300 deposit, 120 freight charged -> 820; shipping payment -> 700
eq(t.orderTotals([{quantity:100,unit_cost:"10"}],[{amount:120}],[{type:"deposit",amount:300}]).net,820,"example 820");
eq(t.orderTotals([{quantity:100,unit_cost:"10"}],[{amount:120}],[{type:"deposit",amount:300},{type:"shipping",amount:120}]).net,700,"example 700");
const inf=t.orderTotals([{quantity:100,unit_cost:"10"}],[],[{type:"deposit",amount:300},{type:"shipping",amount:120}]);
eq([inf.net,inf.basis],[700,"inferred"],"inferred freight");
eq(t.orderTotals([{quantity:1,unit_cost:"1"}],[],[]).basis,"unrecorded","unrecorded");
eq(t.orderTotals([{quantity:1,unit_cost:"1"}],[],[{type:"deposit",amount:5,voided_at:"x"}]).paid,0,"void ignored");
eq(t.orderTotals([{quantity:3,unit_cost:"0.3333"}],[],[]).sub,1,"line rounding 3x0.3333=0.9999->1.00");
eq(t.orderTotals([{quantity:1,unit_cost:"10"}],[],[{type:"deposit",amount:15}]).net,-5,"credit");
eq(t.orderTotals([{quantity:1,unit_cost:"10"}],[{amount:20}],[{type:"shipping",amount:30}]).discrepancy,10,"discrepancy");
eq(f.bizDaysUntil("2026-12-11","2026-12-14"),1,"fri->mon is 1 biz day");
eq(f.readyInfo("in_production","2026-12-18","2026-12-11").state,"soon","soon");
eq(f.readyInfo("in_production","2026-12-10","2026-12-11").state,"overdue","overdue");
eq(f.readyInfo("shipped","2026-12-10","2026-12-11").state,"done","shipped done");
const rows=[{order_id:"a",order_number:"PO-1",supplier_id:"s",due_on:"2026-12-01",balance_due:"100"},{order_id:"b",order_number:"PO-2",supplier_id:"s",due_on:"2026-12-11",balance_due:"50.5"},{order_id:"c",order_number:"PO-3",supplier_id:"s",due_on:"2027-01-10",balance_due:"20"},{order_id:"d",order_number:"PO-4",supplier_id:"s",due_on:"2027-01-11",balance_due:"7"}];
const r=f.rollup(rows,"2026-12-11");
eq([r.sumPast,r.sum30,r.sumLater,r.n30.length,r.later.length],[100,50.5+20,7,2,1],"rollup (day 30 inclusive)");
const m=(n)=>"$"+n;
const wk=f.forecastBuckets(r.list,"2026-12-11",30,"week",m); eq([wk.buckets[0].label,wk.buckets[0].value,wk.buckets.length,wk.shown,wk.outsideCount],["Past due",100,6,3,1],"week buckets");
eq(wk.buckets[1].value,50.5,"first week bucket");
const mo=f.forecastBuckets(r.list,"2026-12-11",90,"month",m); eq(mo.buckets.map(b=>b.label+":"+b.value),["Past due:100","Dec 2026:50.5","Jan 2027:27","Feb:0","Mar:0"],"month buckets");
const h=f.historyBuckets([{payment_date:"2026-12-10",amount:"10",what:"PO-1"},{payment_date:"2026-11-02",amount:"5",what:"PO-2"},{payment_date:"2026-06-01",amount:"99",what:"PO-3"}],"2026-12-11",60,"week",m);
eq([h.buckets.length,h.buckets.at(-1).value,h.shown,h.outsideCount],[9,10,2,1],"history week");
const hm=f.historyBuckets([{payment_date:"2026-12-10",amount:"10",what:"x"},{payment_date:"2026-11-02",amount:"5",what:"y"}],"2026-12-11",60,"month",m);
eq(hm.buckets.map(b=>b.label+":"+b.value),["Oct 2026:0","Nov:5","Dec:10"],"history month");

// margin basis (decision 17): latest order cost wins unless a later explicit tick on another supplier
const P=(id,sup,cost,flag,at=null)=>({id,supplier_id:sup,cost,use_for_margin:flag,flagged_at:at});
const L={order_id:"o1",order_number:"PO-1",supplier_id:"A",unit_cost:8.4,created_at:"2026-12-05T10:00:00Z"};
eq(mg.marginBasis([P("a","A",9,true),P("b","B",7,false)],L).cost,8.4,"margin uses latest order cost");
eq(mg.marginBasis([P("a","A",9,false),P("b","B",7,true,"2026-12-06T00:00:00Z")],L).cost,7,"later tick on another supplier wins");
eq(mg.marginBasis([P("a","A",9,false),P("b","B",7,true,"2026-12-01T00:00:00Z")],L).cost,8.4,"earlier tick loses to the order");
eq(mg.marginBasis([P("a","A",9,true)],null).locked,true,"sole supplier is locked");
eq(mg.marginBasis([P("a","A",9,false),P("b","B",7,false)],null).cost,null,"no tick, no order: unavailable");
eq(mg.marginPct(10,6),40,"margin percent");
eq(mg.marginPct(null,6),null,"no msrp, no margin");
// unit buckets
const ub=tr.unitBuckets([{date:"2026-12-10",qty:5,unit_cost:1,freight_per_unit:0,label:"PO-1"},{date:"2026-12-10",qty:3,unit_cost:1,freight_per_unit:0,label:"PO-2"}],Date.UTC(2026,11,1),Date.UTC(2026,11,11));
eq([ub.length,ub[9].value,ub.reduce((n,b)=>n+b.value,0)],[11,8,8],"daily unit buckets");
// order values (decision 278)
const ov=(o,p,f)=>tr.orderValue({order_date:"2026-10-05",cycle_started_on:null,status:"pending",totals:{sub:1000,grand:1100},...o},p,f);
const pay=(amount,payment_date,type="deposit",voided_at=null)=>({amount,payment_date,type,voided_at});
eq(ov({},[],false),{date:"2026-10-05",value:1000,open:1000},"a pending unpaid order sits on its order date, all unpaid");
eq(ov({},[pay(500,"2026-11-03")],false),{date:"2026-11-03",value:1000,open:500},"the first payment moves a pending order to its month");
eq(ov({status:"delivered",cycle_started_on:"2026-11-03"},[pay(500,"2026-11-03"),pay(500,"2026-12-02","balance")],false),{date:"2026-11-03",value:1000,open:0},"a later balance does not move it");
eq(ov({status:"in_production",cycle_started_on:"2026-10-20"},[pay(500,"2026-11-03")],false).date,"2026-10-20","in production: the day production started");
eq(ov({},[pay(500,"2026-11-03","deposit","2026-11-04")],false),{date:"2026-10-05",value:1000,open:1000},"a voided payment does not count");
eq([ov({},[pay(100,"2026-11-03","shipping")],false).open,ov({},[pay(100,"2026-11-03","shipping")],true).open],[1000,1000],"shipping pays freight, not goods");
const vb=tr.sumBuckets([{date:"2026-12-10",value:1000,open:400,label:"PO-1"},{date:"2026-12-10",value:200,label:"PO-2"}],Date.UTC(2026,11,10),Date.UTC(2026,11,10),String);
eq([vb[0].value,vb[0].open],[1200,400],"a bar carries its unpaid part");
eq(tr.valueBuckets([{date:"2026-12-10",value:1000,open:400,label:"PO-1"}],Date.UTC(2026,11,10),Date.UTC(2026,11,10),String)[0].tip.endsWith(": Paid 600 · Outstanding 400"),true,"hover gives paid and outstanding, no order numbers");

// Est. delivery sort (decisions 282, 283)
{ const n = await import(pathToFileURL(path.join(tmp,"noteRefs.mjs")).href);
  eq(n.orderRefs("See PO-00009 and PO-00012, then PO-00009"), ["PO-00009","PO-00012"], "notes: order numbers mentioned, once each");
  eq(n.noteParts("Ship with PO-00009 not PO-99999.", { "PO-00009": "a" }), [{ text: "Ship with " }, { text: "PO-00009", orderId: "a" }, { text: " not PO-99999." }], "notes: only real orders link");
  eq([n.pickerQuery("see \\000", 4, 8), n.pickerQuery("see \\ then", 4, 10), n.pickerQuery("see x", 4, 5)], ["000", null, null], "notes: the picker follows the text after the backslash"); }
{ const ot = await import(pathToFileURL(path.join(tmp,"orderTimeline.mjs")).href);
  const o=(n,status,left,delivered_on=null)=>({order_number:n,status,left,delivered_on});
  const list=[o("1","delivered",null,"2026-12-01"),o("2","in_production",55),o("3","shipped",42),o("4","delivered",null,"2026-12-21"),o("5","pending",null),o("6","in_production",-3),o("7","canceled",null),o("8","in_production",9)];
  eq(ot.sortByEstimate(list,(x)=>x.left,"asc").map((x)=>x.order_number),["6","8","3","2","5","4","1","7"],"soonest first: fewest days left, then delivered newest first, canceled last");
  eq(ot.sortByEstimate(list,(x)=>x.left,"desc").map((x)=>x.order_number),["2","3","8","6","5","4","1","7"],"latest first: most days left, delivered still at the end");
  eq([ot.daysLeft({expected:58,elapsed:25}),ot.daysLeft({expected:58,elapsed:61}),ot.daysLeft({expected:null,elapsed:4})],[33,-3,null],"days left, below zero when over, none without a typical time"); }

// Etsy sales file and listing matching (decision 284). The names and addresses below are invented.
{ const es = await import(pathToFileURL(path.join(tmp,"etsySales.mjs")).href); const lm = await import(pathToFileURL(path.join(tmp,"listingMatch.mjs")).href);
  const csv = 'Sale Date,Item Name,Buyer,Quantity,Price,Discount Amount,Order Shipping,Currency,Transaction ID,Listing ID,Ship Name,Order ID,Variations,SKU\n'
    + '03/09/26,"Retro Stand &quot;Mini&quot;",Pat Example,2,12.50,2.50,4.00,USD,900,L1,Pat Example,7,Color: Clear,AB-1\n'
    + 'bad,No date,Pat Example,1,1,0,0,USD,901,L1,Pat,8,,\n';
  const f = es.readEtsySales(csv);
  eq(f.rows, [{line_id:"900",order_ref:"7",sold_on:"2026-03-09",quantity:2,revenue:22.5,currency:"USD",listing_id:"L1",variation:"Color: Clear",title:'Retro Stand "Mini"',sku:"AB-1"}], "Etsy file: US dates, revenue after discount without shipping, no buyer details kept");
  eq(f.skipped, 1, "Etsy file: a row without a real date is left out and counted");
  eq(!!es.readEtsySales("Sale Date,Order ID\n1,2").error, true, "Etsy file: the wrong download is refused");
  eq([es.etsyDate("12/31/2025"), es.etsyDate("02/30/26")], ["2025-12-31", ""], "Etsy dates: four-digit years work, impossible dates do not");
  const find = lm.matcher([{id:"a",name:"Game Boy Color Display Stand",sku:"1",extra:""},{id:"b",name:"Game Boy Advance SP Display Stand",sku:"2",extra:""},{id:"c",name:"Leather Cartridge Wallet",sku:"3",extra:""},{id:"d",name:"Nintendo 64 Controller Holder",sku:"4",extra:""}]);
  const top = (t, v = "") => { const r = find(t, v); return r ? [r.id, r.band] : null; };
  eq(top("Game Boy Advance SP Stand, Retro Gamer Gift for Him"), ["b","High"], "matching: a search-written title still finds the product");
  eq(top("Game Boy Advance SP Stand", "Color: Clear"), ["b","High"], "matching: an option name such as Color is not read as part of the product");
  eq(top("Gameboy Color Dispaly Stand"), ["a","High"], "matching: run-together words and a typo are forgiven");
  eq(top("GBA SP acrylic stand")[0], "b", "matching: initials such as GBA stand for the words");
  eq(top("Leather wallet for game cartridges")[0], "c", "matching: word order does not matter");
  eq(find("Display Stand", "").band, "Low", "matching: words several products share give low confidence");
  eq(find("Game Boy Advance SP Display Stand", "").confidence <= 95, true, "matching: never claims certainty");
  eq(find("Wooden Coffee Table", ""), null, "matching: nothing is recommended when nothing is shared"); }

// An unsaved sales file (decision 286)
{ const sd = await import(pathToFileURL(path.join(tmp,"salesDraft.mjs")).href);
  const row=(line_id,listing_id,sku,quantity=1,revenue=5)=>({line_id,listing_id,variation:"",sku,quantity,revenue,title:listing_id,sold_on:"2026-01-01",currency:"USD",order_ref:""});
  const prods=[{id:"p",sku:"AB-1",archived:false},{id:"q",sku:"CD-2",archived:true}];
  const rows=sd.mergeRows([row("1","L1","ab-1",2,10)],[row("1","L1","ab-1",2,10),row("2","L1","ab-1"),row("3","L2","cd-2")]);
  const d=sd.draftListings(rows,[],prods,{});
  eq(d.map((l)=>[l.listing_id,l.product_id,l.matched_by,l.sold,l.revenue]),[["L1","p","sku",3,15],["L2",null,null,1,5]],"unsaved file: lines counted once, SKU linked, archived products left alone");
  const off=sd.applyChange(d[0],{productId:null});
  eq(sd.draftListings(rows,[],prods,{[sd.listingKey(d[0])]:off})[0].matched_by,"you","unsaved file: an unlink holds and is not re-matched");
  const kept={...d[1],id:"x",product_id:"p",matched_by:"you"};
  eq(sd.draftListings(rows,[kept],prods,{})[1].product_id,"p","unsaved file: a saved choice carries over"); }

// Look-alike listings offered after a manual match (decision 290)
{ const ls = await import(pathToFileURL(path.join(tmp,"listingSimilar.mjs")).href); const lm = await import(pathToFileURL(path.join(tmp,"listingMatch.mjs")).href);
  const prods=[{id:"sp",name:"Game Boy Advance SP Display Stand",sku:"1",extra:""},{id:"gbc",name:"Game Boy Color Display Stand",sku:"2",extra:""}];
  const item=(listing_id,title,revenue=10)=>({listing_id,variation:"",title,revenue});
  const out=ls.similarListings(item("a","PSP-3000 Metal Sticker, Carbon Skin"),[item("b","PSP 3000 Metal Sticker, Retro Skin",50),item("c","Wooden Coffee Table"),item("d","Game Boy Color Display Stand")],prods[0],prods.map((p)=>p.name),lm.matcher(prods));
  eq(out.map((o)=>[o.listing.listing_id,o.ticked]),[["b",true]],"look-alikes: a shared title is offered ticked, unrelated and other products are not offered");
  const doubt=ls.similarListings(item("a","SP stand retro gamer"),[item("e","Color stand retro gamer")],prods[0],prods.map((p)=>p.name),lm.matcher(prods));
  eq(doubt.map((o)=>o.ticked),[false],"look-alikes: one that may be another product starts unticked"); }

{ const sd = await import(pathToFileURL(path.join(tmp,"salesDraft.mjs")).href);
  eq([["Set of 5 N64 Box",""],["Case","Configuration:3 cases, 3 bases"],["Set of 3x Cases","Configuration:6 cases, 0 bases"],["ClearStand 6GB 6 Cartridge",""],["Game Case","Set:Set of 1 Case"],["3DS XL Case",""]].map(([t,v])=>sd.guessPieces(t,v)),[5,3,6,1,1,1],"pieces per sale: read from a set or the chosen option, never from a model name"); }

// Supabase settings: bad values give a plain-words reason instead of a crash
const setEnv=(u,k)=>{process.env.NEXT_PUBLIC_SUPABASE_URL=u;process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY=k;delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY};
const KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def";
setEnv("https://abcd.supabase.co",KEY); eq(cfg.getSupabaseConfigProblem(),null,"valid settings");
setEnv("https://abcd.supabase.co/",KEY); eq(cfg.getSupabaseConfigProblem(),null,"trailing slash is fine");
setEnv("  https://abcd.supabase.co\n",KEY+" "); eq(cfg.getSupabaseConfigProblem(),null,"surrounding spaces are trimmed");
setEnv("","" ); eq(/not connected/.test(cfg.getSupabaseConfigProblem()),true,"missing settings");
setEnv("the staging Project URL",KEY); eq(/not a web address/.test(cfg.getSupabaseConfigProblem()),true,"placeholder text as address");
setEnv("https://abcd.supabase.co/rest/v1/",KEY); eq(/extra text/.test(cfg.getSupabaseConfigProblem()),true,"address with /rest/v1/");
setEnv("https://abcd.supabase.co","the staging anon key"); eq(/does not look like a key/.test(cfg.getSupabaseConfigProblem()),true,"placeholder text as key");
eq(cfg.getSupabaseConfig(),null,"bad settings give no client config");

// file names for storage paths
eq(fl.safeFileName("My Photo (1).JPG"),"My-Photo-1-.JPG","file name is made storage-safe");
eq(fl.safeFileName("../../etc/passwd"),"etc-passwd","path tricks are removed");
eq(fl.safeFileName("日本語"),"file","an all-symbol name becomes 'file'");
eq(fl.storagePath("w","f","a b.jpg"),"w/f/a-b.jpg","storage path layout");
{
  // Pictures have one lasting address each, so the browser keeps its copy; nothing is looked up or signed (decision 325).
  const prods = Array.from({ length: 10 }, (_, i) => ({ id: "p" + i, primary_image_file_id: i % 5 === 4 ? null : "f" + i }));
  const urls = await th.productImageUrls(null, "ws", prods);
  eq([urls.size, urls.get("p0"), urls.has("p4")], [8, "/img/f0?s=thumb", false], "pictures: a small-size address per product with a picture");
  eq((await th.productImageUrls(null, "ws", prods, "large")).get("p1"), "/img/f1?s=large", "pictures: the product page asks for the large size");
}
eq(fl.photoPath("w","r","p","image/jpeg"),"w/receipts/r/p.jpg","member photo path");
eq(fl.photoPath("w","r","p","image/png","L"),"w/receipts/r/L/p.png","phone photo path carries the link id");
const qm = qr.qrMatrix("https://fetchspress.vercel.app/capture/aaaaaaaa-0000-4000-8000-000000000001");
eq([qm.length, qm.every((row) => row.length === qm.length), qm[0].slice(0,7).every(Boolean), qm[3][3]], [33, true, true, true], "QR code: 33 modules for a capture address, finder pattern in the corner");
eq(qr.qrMatrix("hello").length, 21, "QR code: shortest text is version 1");
eq(fl.docMimeType("inv.PDF",""),"application/pdf","document type from the extension when the browser gives none");
eq(fl.docMimeType("sheet.xlsx","application/octet-stream"),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","unknown browser type falls back to the extension");
eq(fl.docMimeType("run.exe","application/x-msdownload"),null,"executables are refused");
eq([fl.documentTypeLabel("bill_of_lading"),fl.documentTypeLabel(null)],["Bill of lading","Document"],"document type labels");
eq([fl.fileSizeLabel(500),fl.fileSizeLabel(2097152)],["1 KB","2.0 MB"],"file size labels");

// ---- Shopify import (CSV) ----
eq(csvm.parseCsv('a,b\r\n"x, y","he said ""hi"""\n\n1,2'),[["a","b"],["x, y",'he said "hi"'],["1","2"]],"CSV: quotes, doubled quotes, CRLF, blank lines");
eq(csvm.parseCsv('\ufeffa,b\n"line1\nline2",c\n'),[["a","b"],["line1\nline2","c"]],"CSV: byte-order mark dropped, line break inside quotes kept, no empty last row");
const HDR="Handle,Title,Body (HTML),Vendor,Type,Option1 Name,Option1 Value,Variant SKU,Variant Price,Variant Barcode,Image Src,Cost per item,Status";
const feedCsv=[HDR,
 "snes-game,Super Game,<p>x</p>,Nintendo,Super Nintendo,Title,Default Title,BL-001,24.99,012345678905,http://i/1.jpg,10.50,active",
 "snes-game,,,,,,,,,,http://i/2.jpg,,",
 "shirt,Logo Shirt,,BitLounger,Apparel,Size,S,BL-S,19.00,,,6,active",
 "shirt,,,,,Size,M,BL-M,19.00,,,6,",
 "shirt,,,,,Size,L,bl-s,19.00,,,6,",
 "old,Old Thing,,Sega,Saturn,Title,Default Title,BL-OLD,5.5,123,,,draft",
 "nosku,No SKU,,Sony,PSP,Title,Default Title,,9.99,,,,active"].join("\n");
const rd=sh.readShopifyCsv(feedCsv);
eq([rd.products[0].image,rd.products[1].image],["http://i/1.jpg",""],"Shopify CSV: the first listed picture is the product picture");
eq([rd.products.length,rd.products[0].variants.length,rd.products[1].variants.length],[4,1,3],"Shopify CSV: image-only rows are not variants; variants group under their handle");
eq(sh.readShopifyCsv("Name,Price\nx,1").error?.startsWith("This does not look like a Shopify"),true,"Shopify CSV: other files are refused with guidance");
const lk={categories:[{id:"c1",name:"Nintendo"}],subcategories:[{id:"s1",name:"Super Nintendo",category_id:"c1"}]};
const ex=[{id:"p1",sku:"bl-001",name:"Super Game",gtin:null,msrp:20,categoryName:"Nintendo",subcategoryName:"",hasImage:false}];
const opt={map:sh.DEFAULT_MAP,variants:"each",create:true,update:true,drafts:false};
const rv=sh.buildReview(rd.products,opt,ex,lk);
eq(rv.map((r)=>r.status),["update","new","new","err","err"],"review: existing SKU updates (case-insensitive), repeats and missing SKUs are errors, drafts excluded");
eq([rv[0].changes,rv[0].existingId],[["GTIN","MSRP","Subcategory"],"p1"],"review: an update lists only the fields that change (the picture link is not a Shopify address here, so no image)");
eq(rv[1].name,"Logo Shirt – S","review: variant title is appended to the name");
eq(rv[1].issues.map((i)=>i.text),["New category “BitLounger” will be created.","New subcategory “Apparel” under BitLounger will be created."],"review: new category and subcategory are announced");
eq(sh.buildReview(rd.products,{...opt,drafts:true},ex,lk).map((r)=>[r.sku,r.gtin,r.issues.some((i)=>i.text.startsWith("Barcode"))]).filter((r)=>r[0]==="BL-OLD"),[["BL-OLD","",true]],"review: an invalid barcode is imported blank with a warning");
eq(sh.buildReview(rd.products,{...opt,create:false},ex,lk).filter((r)=>r.sku==="BL-S")[0].category,"","review: unknown category is left blank when creating is off");
eq(sh.buildReview(rd.products,{...opt,variants:"first"},ex,lk).map((r)=>r.sku),["BL-001","BL-S",""],"review: first-variant mode keeps one row per product");
eq(sh.buildReview(rd.products,{...opt,update:false},ex,lk)[0].status,"skip","review: updating off skips existing products");
eq([sh.gtinValid("012345678905"),sh.gtinValid("012345678900"),sh.gtinValid("123")],[true,false,false],"GTIN check digit");
eq([sh.readPrice("24.99").value,sh.readPrice("").value,sh.readPrice("1.234").error!==undefined,sh.readPrice("$5").error!==undefined],[24.99,null,true,true],"price reading: 2 decimals, blank allowed, no silent rounding");
eq(sh.mapErrors({...sh.DEFAULT_MAP,title:"skip"}),["Map a Shopify field to Name."],"mapping: Name is required");
eq(sh.mapErrors({...sh.DEFAULT_MAP,type:"category"}),["Category is mapped more than once."],"mapping: no field mapped twice");

const imgCsv=[HDR,
 "a,Alpha,,V,T,Title,Default Title,A-1,1.00,,https://cdn.shopify.com/s/files/1/0001/products/a.jpg?v=123,,active",
 "b,Beta,,V,T,Title,Default Title,B-1,2.00,,https://evil.example.com/b.jpg,,active",
 "c,Gamma,,V,T,Title,Default Title,C-1,3.00,,http://cdn.shopify.com/c.jpg,,active"].join("\n");
const ip=sh.readShopifyCsv(imgCsv).products;
const ir=sh.buildReview(ip,opt,[],{categories:[],subcategories:[]});
eq(ir.map((r)=>r.image),["https://cdn.shopify.com/s/files/1/0001/products/a.jpg?v=123","",""],"images: only https cdn.shopify.com links are kept");
eq(ir.slice(1).map((r)=>r.issues.some((i)=>i.text.startsWith("The image address"))),[true,true],"images: a link to another site is warned about and not used");
eq([sh.shopifyImageUrl("https://cdn.shopify.com:8443/x.jpg"),sh.shopifyImageUrl("https://user@cdn.shopify.com/x.jpg"),sh.shopifyImageUrl("https://cdn.shopify.com.evil.com/x.jpg"),sh.shopifyImageUrl("javascript:alert(1)")],[null,null,null,null],"images: ports, credentials, look-alike hosts and odd schemes are refused");
const ex2=[{id:"p9",sku:"A-1",name:"Alpha",gtin:null,msrp:1,categoryName:"",subcategoryName:"",hasImage:false}];
eq(sh.buildReview(ip,opt,ex2,{categories:[],subcategories:[]})[0].status,"update","images: an unchanged product with no picture becomes an update to add one");
eq(sh.buildReview(ip,opt,[{...ex2[0],hasImage:true}],{categories:[],subcategories:[]})[0].status,"update","images: a product that already has a picture still updates when other fields change");
eq(sh.buildReview(ip,{...opt,map:{...sh.DEFAULT_MAP,vendor:"skip",type:"skip"}},[{...ex2[0],hasImage:true}],{categories:[],subcategories:[]})[0].status,"same","images: an existing picture is never replaced, so nothing to do");

// ---- workspace switcher ----
const wsl=[{id:"a",name:"Acme"},{id:"b",name:"BitLounger"}];
eq([wp.pickWorkspace(wsl,"b").id,wp.pickWorkspace(wsl,undefined).id,wp.pickWorkspace(wsl,"gone").id,wp.pickWorkspace([],"a")],["b","a","a",undefined],"workspace choice: remembered one if still a member, otherwise the first, none when there are none");

// ---- new order screen ----
const oh=[{id:"p1",name:"HDMI Cable",sku:"HD-1",gtin:null,linked:false,cost:null},{id:"p3",name:"Zed Cable",sku:"ZC-3",gtin:null,linked:true,cost:2.5},{id:"p2",name:"Adapter",sku:"AD-9",gtin:null,linked:false,cost:null}];
eq(od.rankHits(oh).map((h)=>h.id),["p3","p2","p1"],"order search: products linked to the supplier come first, then by name");
eq(od.rankHits(oh,2).length,2,"order search: results are capped");
eq([od.parseCost("1.2345").value,od.parseCost("1.23456").error!==undefined,od.parseCost("").error!==undefined,od.parseCost("-1").error!==undefined],[1.2345,true,true,true],"order cost: up to 4 decimals, no silent rounding");
eq([od.parseQty("12"),od.parseQty("0"),od.parseQty("1.5"),od.parseQty("")],[12,null,null,null],"order quantity: whole numbers of 1 or more");
const ln=(cost,def)=>({productId:"p1",qty:"1",cost,defaultCost:def,update:false});
eq([od.costPrompt(ln("2.5",2.5)),od.costPrompt(ln("3",2.5)),od.costPrompt(ln("3",null)),od.costPrompt(ln("",2.5)),od.costPrompt(ln("2.50",2.5))],["none","change","link","none","none"],"order cost prompt: asks only when the cost differs or the product is not linked");

{
  const L=(q,c,m)=>({quantity:q,unit_cost:c,msrp:m});
  const a=t.orderRevenue([L(10,5,12.99),L(3,2.5,9)],20,"entered");
  eq(JSON.stringify([a.revenue,a.cost,a.shipping,a.net,a.priced,a.missing]),JSON.stringify([156.9,57.5,20,79.4,2,0]),"order revenue: qty x MSRP, minus product cost and shipping");
  eq(Math.round(a.marginPct*10)/10,50.6,"order revenue: margin percent is net over revenue");
  const b=t.orderRevenue([L(10,5,12.99),L(4,3,null)],20,"entered");
  eq(JSON.stringify([b.revenue,b.cost,b.net,b.priced,b.missing]),JSON.stringify([129.9,50,59.9,1,1]),"order revenue: a line without an MSRP is left out of revenue and of cost");
  const c=t.orderRevenue([L(10,5,12.99)],0,"unrecorded");
  eq(JSON.stringify([c.shippingKnown,c.shipping,c.net]),JSON.stringify([false,0,79.9]),"order revenue: net is before shipping until shipping is recorded");
  const d=t.orderRevenue([L(3,1.1,0.3)],0.1,"inferred");
  eq(JSON.stringify([d.revenue,d.cost,d.net]),JSON.stringify([0.9,3.3,-2.5]),"order revenue: cents are exact and a loss is negative");
  const e=t.orderRevenue([L(2,4,null)],5,"entered");
  eq(JSON.stringify([e.revenue,e.net,e.marginPct,e.priced]),JSON.stringify([0,-5,null,0]),"order revenue: no MSRP anywhere gives no margin percent");
}
{
  const H=(id,cost)=>({id,name:id,sku:id,gtin:null,linked:cost!==null,cost});
  const f=(n)=>n.toFixed(2);
  const base=[{productId:"a",qty:"5",cost:"1.00",defaultCost:1,update:false}];
  const out=od.addPickedLines(base,[H("a",9),H("b",2.5),H("c",null),H("b",2.5)],f);
  eq(out.map((l)=>l.productId).join(),"a,b,c","order multi-pick: adds each new product once, in pick order, skipping ones already on the order");
  eq(out[0].qty,"5","order multi-pick: existing lines are untouched");
  eq(JSON.stringify([out[1].cost,out[1].defaultCost,out[2].cost,out[2].defaultCost]),JSON.stringify(["2.50",2.5,"",null]),"order multi-pick: linked products get the supplier price, unlinked start blank");
  eq(JSON.stringify(out.slice(1).map((l)=>l.update)),JSON.stringify([false,true]),"order multi-pick: \"save this cost\" starts ticked only for a product the supplier has no price for");
  eq(od.addPickedLines(base,[H("a",1)],f)===base,true,"order multi-pick: nothing new returns the same lines");
}eq([fc.addBizDays("2026-12-04",1),fc.addBizDays("2026-12-04",5),fc.addBizDays("2026-12-04",20)],["2026-12-07","2026-12-11","2027-01-01"],"addBizDays skips weekends");

// ---- saving in place ----
const dg=(u)=>({digest:`NEXT_REDIRECT;replace;${u};307;`});
eq([rdg.redirectTarget(dg("/orders/abc")),rdg.redirectTarget(dg("/orders/abc?error=Bad%3B%20one")),rdg.redirectTarget(new Error("x")),rdg.redirectTarget(null),rdg.redirectTarget({digest:"NEXT_NOT_FOUND"})],["/orders/abc","/orders/abc?error=Bad%3B%20one",null,null,null],"redirect digest: the address is read, other errors are not redirects");
eq(rdg.redirectTarget({digest:"NEXT_REDIRECT;push;/a?x=1;y;307;"}),"/a?x=1;y","redirect digest: a semicolon inside the address survives");
eq(rdg.readRedirect("/orders/abc?error=Enter%20a%20quantity.","/orders/abc"),{ok:false,error:"Enter a quantity."},"redirect result: an error message becomes an error");
eq(rdg.readRedirect("/orders/abc","/orders/abc"),{ok:true,message:null,redirectTo:null},"redirect result: back to the same page is saved in place");
eq(rdg.readRedirect("/workspace?ok=Invite%20created.","/workspace"),{ok:true,message:"Invite created.",redirectTo:null},"redirect result: the ok message is passed on");
eq(rdg.readRedirect("/suppliers/9","/suppliers/new"),{ok:true,message:null,redirectTo:"/suppliers/9"},"redirect result: another page is opened");
// ---- live search ----
const lh=ls.searchText("HDMI Cable","HD-1",null,"Cables");
eq([ls.matchesSearch(lh,""),ls.matchesSearch(lh,"hdmi"),ls.matchesSearch(lh,"CABLE hd-1"),ls.matchesSearch(lh,"hdmi zzz"),ls.matchesSearch(lh,"  ")],[true,true,true,false,true],"live search: every word must match, any case, blank shows all");
eq([ls.matchesSearch("zorbix game boy pocket case","gameboy"),ls.matchesSearch("zorbix gameboy case","game boy"),ls.matchesSearch("bl-cvr-gbcs-001","blcvr"),ls.matchesSearch("game boy color","gameboy colour"),ls.matchesSearch("game boy","---"),ls.squash("Game-Boy 2!")],[true,true,true,false,false,"gameboy2"],"live search: spaces and punctuation are ignored (gameboy finds Game Boy)");
eq([ls.searchAttrs(lh,"hdmi")["data-hide"],ls.searchAttrs(lh,"nope")["data-hide"],ls.searchAttrs(lh,"nope")["data-search"]===lh],[undefined,"",true],"live search: non-matching items start hidden");

// ---- product memberships (decision 156) ----
{
  const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", S1 = "33333333-3333-4333-8333-333333333333", S2 = "44444444-4444-4444-8444-444444444444";
  eq(mem.keyOf({ categoryId: A, subcategoryId: null }), "b:" + A, "memberships: a bare category key");
  eq(mem.keyOf({ categoryId: A, subcategoryId: S1 }), "s:" + A + ":" + S1, "memberships: a subcategory key");
  eq(mem.fromKey("x:" + A), null, "memberships: an unknown key is refused");
  eq(mem.fromKey("s:" + A), null, "memberships: a subcategory key needs both ids");
  eq(mem.fromKey("b:not-a-uuid"), null, "memberships: a bad id is refused");
  eq(mem.parseKeys(["b:" + A, "b:" + A, "b:" + B]).items.length, 2, "memberships: repeats are dropped");
  eq(mem.parseKeys(["b:" + A, "s:" + A + ":" + S1, "s:" + A + ":" + S2]).items.map(mem.keyOf), ["s:" + A + ":" + S1, "s:" + A + ":" + S2], "memberships: a bare category is dropped when a subcategory of it is chosen; several subcategories stay");
  eq(mem.parseKeys(["b:" + A, "nope"]).error, "Choose categories from the list.", "memberships: a bad key is an error");
  eq(mem.parseKeys([]).items, [], "memberships: no categories is fine");
  eq(mem.toRpc([{ categoryId: A, subcategoryId: S1 }, { categoryId: B, subcategoryId: null }]), [{ c: A, s: S1 }, { c: B, s: null }], "memberships: the database list shape");
  const cats = [{ id: B, name: "System" }, { id: A, name: "Brand" }], subs = [{ id: S2, name: "NES", category_id: B }, { id: S1, name: "Nintendo", category_id: A }];
  eq(mem.describe([{ categoryId: A, subcategoryId: S1 }, { categoryId: B, subcategoryId: S2 }, { categoryId: B, subcategoryId: null }], cats, subs).map((d) => d.label), ["System", "System · NES", "Brand · Nintendo"], "memberships: labels follow the arranged order, a bare category first");
  eq(mem.describe([{ categoryId: "99999999-9999-4999-8999-999999999999", subcategoryId: null }], cats, subs), [], "memberships: unknown categories are left out");
}
// ---- quick view ----
eq([qv.sizeLabel(120,"80","40","cm"),qv.sizeLabel(null,null,null,"mm"),qv.sizeLabel(10,20,null,"mm"),qv.sizeLabel("12.5",1,1,"in")],["120 × 80 × 40 cm",null,null,"12.5 × 1 × 1 in"],"quick view: size shown only when all three sides are set");

// ---- loader ----
eq([fun.funPercent(0,10),fun.funPercent(3,10),fun.funPercent(10,10),fun.funPercent(12,10),fun.funPercent(1,0),fun.funPercent(undefined,5),fun.funPercent(5,undefined)],[0,30,100,100,null,null,null],"loader: percent is clamped, and unknown totals give no percent");
eq([fun.funMessage("upload",0)!==fun.funMessage("upload",1),fun.funMessage("import",0)===fun.funMessage("import",5),fun.funMessage("work",-1).length>0],[true,true,true],"loader: messages rotate and wrap around");
eq([fun.holdRemaining(1000,1300),fun.holdRemaining(1000,5000),fun.holdRemaining(1000,1000,500)],[900,0,500],"loader: quick work is held on screen for a minimum time");
eq([reorder.moveItem(["a","b","c","d"],0,2),reorder.moveItem(["a","b","c","d"],3,0),reorder.moveItem(["a","b"],0,5),reorder.moveItem(["a","b"],1,1)],[["b","c","a","d"],["d","a","b","c"],["a","b"],["a","b"]],"reorder: moves an item, and ignores moves out of range");

// ---- ticking a margin price shows at once
{
  const Pm=(id,sid,cost,flag,at=null)=>({id,supplier_id:sid,cost,use_for_margin:flag,flagged_at:at});
  const Lm={order_id:"o1",order_number:"PO-00004",supplier_id:"Y",unit_cost:2.89,created_at:"2026-12-13T03:00:00+00:00"};
  const before=[Pm("t","T",1.29,true,"2026-12-01T00:00:00+00:00"),Pm("y","Y",2.62,false)];
  eq([mg.marginBasis(before,Lm).flagId,mg.marginBasis(before,Lm).cost],["y",2.89],"margin: an old tick loses to the latest order");
  const after=mg.tickPrice(before,"t",Lm,Date.parse("2026-12-13T04:30:00Z"));
  const b2=mg.marginBasis(after,Lm);
  eq([b2.flagId,b2.cost,b2.picked,after.filter((x)=>x.use_for_margin).length],["t",1.29,true,1],"margin: ticking a price makes it the one in use and clears the others");
  const early=mg.tickPrice(before,"t",Lm,Date.parse("2026-12-13T02:00:00Z"));
  eq(mg.marginBasis(early,Lm).flagId,"t","margin: a tick still counts when this computer's clock is behind the server's");
  eq([mg.priceHint(b2,"t"),mg.priceHint(b2,"y")],["Margin uses this price. Tick another supplier's price to switch.","Tick to use this price for margin until your next order."],"margin: card notes follow the choice");
  eq(mg.marginNote(b2,2,{T:"Test Supplier 1",Y:"Yageli"}),"Cost from Test Supplier 1's current price, which you chose. It stays until your next order.","margin: note names the chosen supplier");
  eq(mg.marginNote(mg.marginBasis(before,Lm),2,{Y:"Yageli"}),"Cost from PO-00004, your latest order (Yageli).","margin: note names the latest order");
}

// ---- hover card placement and the supplier summary
{
  const vp={width:1000,height:700};
  const mid=hp.placeCard({anchor:{left:480,top:300,width:40,height:20},card:{width:200,height:60},viewport:vp});
  eq([mid.side,mid.left,mid.top,mid.arrow],["top",400,232,100],"hover: centred above the thing it describes");
  const nearTop=hp.placeCard({anchor:{left:480,top:20,width:40,height:20},card:{width:200,height:60},viewport:vp});
  eq([nearTop.side,nearTop.top],["bottom",48],"hover: flips below when there is no room above");
  const nearLeft=hp.placeCard({anchor:{left:2,top:300,width:20,height:20},card:{width:200,height:60},viewport:vp});
  eq([nearLeft.left,nearLeft.arrow],[8,14],"hover: stays on screen on the left and the arrow still points at it");
  const nearRight=hp.placeCard({anchor:{left:980,top:300,width:16,height:20},card:{width:200,height:60},viewport:vp});
  eq([nearRight.left,nearRight.arrow<=186],[792,true],"hover: stays on screen on the right");
  eq([hp.supplierSummary([]),hp.supplierSummary(["A"]),hp.supplierSummary(["A","B","C"])],[{first:null,more:0},{first:"A",more:0},{first:"A",more:2}],"supplier column: first supplier and how many more");
}

// ---- paging
{
  eq([pg.parsePaging({}),pg.parsePaging({page:"3",pp:"100"}),pg.parsePaging({page:"-2",pp:"7"}),pg.parsePaging({page:"abc"}),pg.parsePaging({page:"2.9"})],
     [{page:1,pageSize:50,offset:0},{page:3,pageSize:100,offset:200},{page:1,pageSize:50,offset:0},{page:1,pageSize:50,offset:0},{page:2,pageSize:50,offset:50}],"paging: reads the page and size, with safe fallbacks");
  eq([pg.lastPage(0,50),pg.lastPage(50,50),pg.lastPage(51,50),pg.lastPage(2340,50)],[1,1,2,47],"paging: number of pages");
  eq([pg.rangeLabel(1,50,0),pg.rangeLabel(1,50,30),pg.rangeLabel(2,50,2340),pg.rangeLabel(47,50,2340)],["No results","Showing 1–30 of 30","Showing 51–100 of 2,340","Showing 2,301–2,340 of 2,340"],"paging: the range label");
  eq([pg.pageWindow(1,1),pg.pageWindow(1,5),pg.pageWindow(3,5),pg.pageWindow(10,20),pg.pageWindow(2,20),pg.pageWindow(20,20)],
     [[1],[1,2,"gap",5],[1,2,3,4,5],[1,"gap",9,10,11,"gap",20],[1,2,3,"gap",20],[1,"gap",19,20]],"paging: page numbers with gaps");
  eq([pg.pagingHref("/catalogue",{q:"game boy",view:"cards"},1),pg.pagingHref("/catalogue",{q:"",view:undefined},3,100),pg.pagingHref("/inventory",{page:"9",pp:"25"},2,50),pg.pagingHref("/catalogue",{},1,50)],
     ["/catalogue?q=game+boy&view=cards","/catalogue?pp=100&page=3","/inventory?page=2","/catalogue"],"paging: addresses keep the search and layout, and leave out defaults");
  eq([pg.chunk([1,2,3,4,5],2),pg.chunk([],3)],[[[1,2],[3,4],[5]],[]],"paging: splitting a list into groups");
}
eq([pg.searchWords("  PO-12  Acme,  (x)% "),pg.searchWords("a a b"),pg.searchWords("")],[["po-12","acme","x"],["a","b"],[]],"paging: search words are split, de-duplicated and made safe for a filter");
// ---- field errors (decision 107)
{
  const f = encodeURIComponent(JSON.stringify({ name: "Enter a product name.", sku: "Enter a SKU." }));
  const r = rdg.readRedirect(`/catalogue/new?error=${encodeURIComponent("Enter a product name.")}&fields=${f}`, "/catalogue/new");
  eq([r.ok, r.error, r.fields], [false, "Enter a product name.", { name: "Enter a product name.", sku: "Enter a SKU." }], "field errors: every problem comes back with its field");
  const plain = rdg.readRedirect(`/catalogue/new?error=${encodeURIComponent("Boom")}`, "/catalogue/new");
  eq([plain.ok, plain.fields], [false, undefined], "field errors: an error with no fields stays a plain message");
  eq([rdg.readFields("not json"), rdg.readFields("[1]"), rdg.readFields('{"a":1}'), rdg.readFields(null), rdg.readFields('{"a":"x"}')], [undefined, undefined, undefined, undefined, { a: "x" }], "field errors: bad input is ignored");
}

// order lines editor (decision 116)
eq(le.isEdited("1.29","1.29"),false,"lines: same value is not edited");
eq(le.isEdited("1.29","1.290"),false,"lines: same number typed differently is not edited");
eq(le.isEdited("200","250"),true,"lines: a different quantity is edited");
eq(le.isEdited("200",""),true,"lines: a blank value is edited");
eq(le.isEdited("200","200"),false,"lines: changing back to the original clears the edit");
const U1="11111111-1111-4111-8111-111111111111", U2="22222222-2222-4222-8222-222222222222";
eq(Object.keys(le.checkLineRows([{id:"a",qty:"0",cost:""}],[{key:"n1",productId:"",qty:"",cost:"x"}])).sort(),["cost:a","cost:n1","product:n1","qty:a","qty:n1"],"lines: every problem is reported at once");
eq(le.checkLineRows([{id:"a",qty:"5",cost:"1.2345"}],[{key:"n1",productId:U1,qty:"3",cost:""}]),{},"lines: valid edits and a new row with a blank cost pass");
eq(le.checkLineRows([],[{key:"n1",productId:U1,qty:"1",cost:""},{key:"n2",productId:U1,qty:"1",cost:""}])["product:n2"],"That product is already in another new row.","lines: the same product twice in new rows is refused");
eq(le.checkLineRows([{id:"a",qty:"5",cost:"1.23456"}],[])["cost:a"]?.startsWith("Unit cost must"),true,"lines: more than 4 decimals is refused");
eq(le.checkLineRows([],[{key:"n1",productId:U2,qty:"10000000",cost:""}])["qty:n1"]?.startsWith("Quantity"),true,"lines: quantity above 7 digits is refused");

// date picker arithmetic (decision 125)
eq(cal.parseIso("2026-12-13"),{y:2026,m:12,d:13},"calendar: a real date parses");
eq(cal.parseIso("2026-02-30"),null,"calendar: an impossible date is refused");
eq(cal.parseIso("2028-02-29")?.d,29,"calendar: leap day exists in a leap year");
eq(ci.limitDecimals("12.345"),"12.34","cost input: a third decimal is not accepted");
eq(ci.limitDecimals("12.3"),"12.3","cost input: one decimal stays");
eq(ci.limitDecimals("12."),"12.","cost input: a trailing point stays while typing");
eq(ci.limitDecimals("$1,234.567"),"1234.56","cost input: pasted symbols and commas are dropped, decimals limited");
eq(ci.limitDecimals("1.2.3"),"1.23","cost input: only the first point counts");
eq(ci.limitDecimals("abc"),"","cost input: letters are not accepted");
eq(ci.limitDecimals("1234567890123"),"123456789","cost input: at most 9 digits before the point");
eq(ci.limitDecimals("8.4125", 4),"8.4125","cost input: the limit can be widened");
eq(ci.fmtCost(8.4),"8.40","cost format: 8.4 shows as 8.40");
eq(ci.fmtCost(8),"8.00","cost format: whole numbers show 2 decimals");
eq(ci.fmtCost(8.41),"8.41","cost format: two decimals stay");
eq(ci.fmtCost(8.4125),"8.4125","cost format: an older 4-decimal cost shows in full");
eq(ci.fmtCost(8.412),"8.412","cost format: an older 3-decimal cost shows in full");

const COLS = ["name","msrp"];
eq(so.parseSort({sort:"msrp"},COLS),{key:"msrp",dir:"asc"},"sort: a known column sorts ascending by default");
eq(so.parseSort({sort:"msrp",dir:"desc"},COLS),{key:"msrp",dir:"desc"},"sort: dir=desc sorts descending");
eq(so.parseSort({sort:"msrp",dir:"sideways"},COLS),{key:"msrp",dir:"asc"},"sort: an unknown direction means ascending");
eq(so.parseSort({sort:"password"},COLS),null,"sort: a column the screen does not offer is ignored");
eq(so.parseSort({},COLS),null,"sort: no sort in the address means the normal order");
eq(so.nextSort(null,"name"),{key:"name",dir:"asc"},"sort: the first click sorts ascending");
eq(so.nextSort({key:"name",dir:"asc"},"name"),{key:"name",dir:"desc"},"sort: the second click reverses");
eq(so.nextSort({key:"name",dir:"desc"},"name"),null,"sort: the third click goes back to the normal order");
eq(so.nextSort(null,"activity"),{key:"activity",dir:"desc"},"sort: a date column (last activity) starts newest first");
eq(so.nextSort({key:"activity",dir:"desc"},"activity"),{key:"activity",dir:"asc"},"sort: second click on last activity reverses to oldest first");
eq(so.nextSort({key:"activity",dir:"asc"},"activity"),null,"sort: third click on last activity goes back to the normal order");
eq(so.nextSort({key:"name",dir:"asc"},"activity"),{key:"activity",dir:"desc"},"sort: switching to last activity starts newest first");
eq(dp.parseCopy("name,image,msrp"),{name:true,image:true,categories:false,msrp:true,suppliers:false},"duplicate: only the named choices are copied");
eq(dp.parseCopy(undefined),{name:false,image:false,categories:false,msrp:false,suppliers:false},"duplicate: nothing named copies nothing");
eq(dp.parseCopy("sku,gtin,name"),{name:true,image:false,categories:false,msrp:false,suppliers:false},"duplicate: SKU and barcode can never be asked for");
eq(dp.copyHref("abc",{name:true,image:false,categories:true,msrp:true,suppliers:true}),"/catalogue/new?from=abc&copy=name,categories,msrp,suppliers","duplicate: the address lists what to copy");
eq(ac.activityLabel("order"),"Order","activity: order label");
eq(ac.activityLabel("adjusted"),"Count corrected","activity: adjusted label");
eq(ac.activityLabel("received"),"Inventory received","activity: received label");
eq(ac.activityLabel("something_new"),"Updated","activity: an unknown kind still reads sensibly");
eq(ac.fmtActivityDate("2026-12-19T03:30:00Z","America/Chicago"),"Dec 18, 2026","activity: the date is shown in the workspace time zone (9:30 PM the evening before)");
eq(ac.fmtActivityFull("2026-12-19T03:30:00Z","America/Chicago"),"Dec 18, 2026, 9:30 PM","activity: the hover time is in the workspace time zone");
eq(so.nextSort({key:"name",dir:"desc"},"msrp"),{key:"msrp",dir:"asc"},"sort: another column starts ascending");
eq(so.sortParams(null),{},"sort: no sort writes nothing to the address");
eq(so.sortParams({key:"name",dir:"asc"}),{sort:"name",dir:undefined},"sort: ascending leaves dir out");
eq(so.sortParams({key:"name",dir:"desc"}),{sort:"name",dir:"desc"},"sort: descending writes dir");
eq(so.sortHref("/catalogue",{q:"game",view:"cards"},null,"msrp",100),"/catalogue?q=game&view=cards&sort=msrp&pp=100","sort: a title link keeps the search, view and page size and goes to page 1");
eq(so.sortHref("/orders",{status:"shipped"},{key:"total",dir:"asc"},"total"),"/orders?status=shipped&sort=total&dir=desc","sort: the second click on a title asks for descending");
eq(so.sortHref("/orders",{status:"shipped"},{key:"total",dir:"desc"},"total"),"/orders?status=shipped","sort: the third click drops the sort from the address");

eq(cal.parseIso("2027-02-29"),null,"calendar: no leap day in a normal year");
eq(cal.parseIso("12/13/2026"),null,"calendar: only YYYY-MM-DD is accepted");
eq(cal.addDays("2026-12-31",1),"2027-01-01","calendar: a day after New Year's Eve");
eq(cal.addDays("2026-03-01",-1),"2026-02-28","calendar: a day before March 1");
eq(cal.addMonths("2026-01-31",1),"2026-02-28","calendar: Jan 31 plus a month lands on Feb 28");
eq(cal.addMonths("2028-01-31",1),"2028-02-29","calendar: Jan 31 plus a month in a leap year");
eq(cal.addMonths("2026-12-15",1),"2027-01-15","calendar: December plus a month rolls the year");
eq(cal.addMonths("2026-01-15",-1),"2025-12-15","calendar: January minus a month rolls the year back");
eq(cal.addMonths("2026-03-31",-12),"2025-03-31","calendar: a year back");
eq(cal.weekday("2026-12-13"),0,"calendar: Dec 13 2026 is a Sunday");
const g=cal.monthGrid(2026,12);
eq(g.length,42,"calendar: the grid is always six weeks");
eq(g[0].iso,"2026-11-29","calendar: December 2026 grid starts on Sunday Nov 29");
eq(g.filter(c=>c.inMonth).length,31,"calendar: 31 days are in December");
eq(g[41].iso,"2027-01-09","calendar: grid ends on Jan 9");
eq(cal.monthGrid(2026,2)[0].iso,"2026-02-01","calendar: Feb 2026 starts on a Sunday so no lead-in days");
eq(cal.longDate("2026-12-13"),"Sunday, December 13, 2026","calendar: long date for screen readers");
// timing logs (decision 142): short readable names for calls
eq(tm.callLabel("GET","https://x.supabase.co/rest/v1/products?select=id&limit=50"),"GET db/products","timing: a table read");
eq(tm.callLabel("POST","https://x.supabase.co/rest/v1/rpc/search_products"),"POST rpc/search_products","timing: a database function");
eq(tm.callLabel("get","https://x.supabase.co/auth/v1/user"),"GET auth/user","timing: the sign-in check");
eq(tm.callLabel("POST","https://x.supabase.co/storage/v1/object/sign/workspace-files/a/b.png"),"POST storage/object/sign","timing: file storage");
eq(tm.callLabel("GET","/odd/path/that/is/long"),"GET odd/path/that","timing: an unknown address keeps its first three parts");
// Shopify connection (decision 148): the shop name rule, the secret box and the signed redirect checks
{
  const tsm = (f) => ts.transpileModule(fs.readFileSync(`src/lib/${f}.ts`,"utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText;
  fs.writeFileSync(path.join(tmp, "shopifyShop.mjs"), tsm("shopifyShop"));
  fs.writeFileSync(path.join(tmp, "secretBox.mjs"), tsm("secretBox"));
  fs.writeFileSync(path.join(tmp, "shopifyAuth.mjs"), tsm("shopifyAuth").replace(/from "@\/lib\/shopifyShop"/g, 'from "./shopifyShop.mjs"'));
  const sh = await import(pathToFileURL(path.join(tmp, "shopifyShop.mjs")).href);
  const sb = await import(pathToFileURL(path.join(tmp, "secretBox.mjs")).href);
  const sa = await import(pathToFileURL(path.join(tmp, "shopifyAuth.mjs")).href);
  fs.writeFileSync(path.join(tmp, "shopifyProducts.mjs"), tsm("shopifyProducts").replace(/from "@\/lib\/shopifyAuth"/g, 'from "./shopifyAuth.mjs"').replace(/from "@\/lib\/shopifyImport"/g, 'from "./shopify.mjs"'));
  const sp = await import(pathToFileURL(path.join(tmp, "shopifyProducts.mjs")).href);
  const gq = sp.feedFromProducts([
    { id: "gid://shopify/Product/1", handle: "retro-drawer", title: " Retro Drawer ", vendor: "BitLounger", productType: "Storage", status: "ACTIVE", featuredMedia: { preview: { image: { url: "https://cdn.shopify.com/a.jpg" } } },
      variants: { pageInfo: { hasNextPage: false }, nodes: [
        { id: "gid://shopify/ProductVariant/11", sku: "RD-S", barcode: "", price: "24.99", selectedOptions: [{ value: "Small" }, { value: "Clear" }], image: null },
        { id: "gid://shopify/ProductVariant/12", sku: "RD-L", barcode: "012345678905", price: "29.00", selectedOptions: [{ value: "Large" }], image: { url: "https://cdn.shopify.com/b.jpg" } } ] } },
    { id: "gid://shopify/Product/9", handle: "col", title: "Col", collections: { nodes: [{ title: "Home page" }, { title: "Storage" }] }, variants: { nodes: [{ id: "v9", sku: "C9", price: "1.00", selectedOptions: [] }] } },
    { id: "gid://shopify/Product/2", handle: "plain", title: "Plain", status: "DRAFT", variants: { pageInfo: { hasNextPage: true }, nodes: [{ id: "v", sku: "P", price: "1.00", selectedOptions: [{ value: "Default Title" }] }] } },
    { id: "gid://shopify/Product/3", handle: "empty", title: "No variants", variants: { nodes: [] } },
  ]);
  eq(gq.products.length,3,"shopify sync: a product with no variants is left out");
  eq(gq.products[1].collection,"Storage","shopify sync: the first collection other than Home page becomes the category");
  eq(gq.truncated,1,"shopify sync: a product with more variants than were read is counted");
  eq(gq.products[0].variants[0].variantTitle,"Small / Clear","shopify sync: option values make the variant title");
  eq(gq.products[1].variants[0].variantTitle,"","shopify sync: the Default Title option is not a variant title");
  eq(gq.products[0].title + "|" + gq.products[0].status,"Retro Drawer|active","shopify sync: title is trimmed and the status is lower case");
  eq(gq.products[0].image + "|" + gq.products[0].variants[1].image,"https://cdn.shopify.com/a.jpg|https://cdn.shopify.com/b.jpg","shopify sync: product and variant pictures are carried over");
  eq(gq.products[0].variants[1].shopifyId,"gid://shopify/ProductVariant/12","shopify sync: the Shopify variant id is kept for linking later");
  const shm = await import(pathToFileURL(path.join(tmp, "shopify.mjs")).href);
  const rv = shm.buildReview(gq.products, { map: shm.SYNC_MAP, variants: "each", create: true, update: true, drafts: false }, [], { categories: [], subcategories: [] });
  const ex1 = { id: "p1", shopifyVariantId: "gid://shopify/ProductVariant/11", sku: "RD-S-OLD", name: "Retro Drawer – Small / Clear", gtin: null, msrp: 24.99, categoryName: "", subcategoryName: "", hasImage: true };
  const ex2 = { id: "p2", shopifyVariantId: null, sku: "RD-L", name: "Retro Drawer – Large", gtin: "012345678905", msrp: 29, categoryName: "", subcategoryName: "", hasImage: true };
  const rl = shm.buildReview(gq.products, { map: shm.SYNC_MAP, variants: "each", create: true, update: true, drafts: false }, [ex1, ex2], { categories: [], subcategories: [] });
  const r1 = rl.find((r) => r.variantId === "gid://shopify/ProductVariant/11"), r2 = rl.find((r) => r.variantId === "gid://shopify/ProductVariant/12");
  eq(r1.existingId + "|" + r1.status,"p1|update","shopify sync: a variant is matched by its Shopify link even when the SKU changed");
  eq(r1.changes.includes("SKU"),true,"shopify sync: a changed SKU on a linked product is flagged as a change");
  eq(r2.existingId + "|" + r2.changes.join(","),"p2|Shopify link","shopify sync: a product matched by SKU gets its Shopify link added");
  eq(rl.find((r) => r.sku === "C9").status,"new","shopify sync: a product not in the catalogue is new");
  eq(rv.find((r) => r.sku === "C9").category,"Storage","shopify sync: with the sync mapping the collection fills Category");
  eq(rv.map((r) => r.sku + ":" + r.name).join(","),"RD-S:Retro Drawer – Small / Clear,RD-L:Retro Drawer – Large,C9:Col","shopify sync: a synced feed goes through the same review as a file (drafts excluded)");
  eq(sh.normalizeShop("bitlounger"),"bitlounger.myshopify.com","shopify: a bare store name gets the Shopify domain");
  eq(sh.normalizeShop("  https://BitLounger.myshopify.com/admin "),"bitlounger.myshopify.com","shopify: a pasted address is cleaned up");
  eq(sh.normalizeShop("https://admin.shopify.com/store/BitLounger/products?x=1"),"bitlounger.myshopify.com","shopify: a pasted admin address gives the store");
  eq(sh.normalizeShop("https://bitlounger.com/"),null,"shopify: a store's own public website is refused");
  eq(sh.normalizeShop("evil.example.com"),null,"shopify: a store outside myshopify.com is refused");
  eq(sh.normalizeShop("a.myshopify.com.evil.com"),null,"shopify: a look-alike address is refused");
  eq(sh.normalizeShop(""),null,"shopify: nothing typed is refused");
  const key = Buffer.alloc(32, 7).toString("base64");
  const enc = sb.encryptSecret("shpat_abc123", key);
  eq(enc.startsWith("v1.") && !enc.includes("shpat_abc123"),true,"secret box: the saved form hides the token");
  eq(sb.decryptSecret(enc, key),"shpat_abc123","secret box: decrypts what it encrypted");
  eq(sb.encryptSecret("shpat_abc123", key)===enc,false,"secret box: a fresh random value each time");
  let threw = false; try { sb.decryptSecret(enc, Buffer.alloc(32, 8).toString("base64")); } catch { threw = true; }
  eq(threw,true,"secret box: the wrong key does not decrypt");
  threw = false; try { sb.decryptSecret(enc.slice(0, -2) + "xx", key); } catch { threw = true; }
  eq(threw,true,"secret box: a changed value does not decrypt");
  threw = false; try { sb.encryptSecret("x", "short"); } catch { threw = true; }
  eq(threw,true,"secret box: a missing or short key is refused");
  const { createHmac } = await import("node:crypto");
  const secret = "app-secret";
  const q = new URLSearchParams({ code: "abc", shop: "bitlounger.myshopify.com", state: "s1", timestamp: "1700000000" });
  const msg = [...q.entries()].sort(([a],[b]) => a < b ? -1 : 1).map(([k,v]) => `${k}=${v}`).join("&");
  q.set("hmac", createHmac("sha256", secret).update(msg).digest("hex"));
  eq(sa.verifyShopifyHmac(q, secret),true,"shopify: a genuine redirect passes the signature check");
  q.set("shop", "other.myshopify.com");
  eq(sa.verifyShopifyHmac(q, secret),false,"shopify: an altered redirect fails the signature check");
  eq(sa.verifyShopifyHmac(new URLSearchParams({ code: "abc" }), secret),false,"shopify: a redirect with no signature fails");
  const cookie = sa.signAttempt({ state: "s1", workspaceId: "w1", shop: "bitlounger.myshopify.com", exp: 2000 }, secret);
  eq(sa.readAttempt(cookie, secret, 1000)?.state,"s1","shopify: a fresh attempt cookie is read back");
  eq(sa.readAttempt(cookie, secret, 3000),null,"shopify: an expired attempt cookie is refused");
  const tampered = cookie.slice(0, 5) + (cookie[5] === "A" ? "B" : "A") + cookie.slice(6);
  eq(sa.readAttempt(tampered, secret, 1000),null,"shopify: a changed attempt cookie is refused");
  eq(sa.readAttempt(cookie, "other-secret", 1000),null,"shopify: an attempt cookie signed with another secret is refused");
  const b = sa.bundleFromResponse({ access_token: "a1", expires_in: 3600, refresh_token: "r1", refresh_token_expires_in: 7776000 }, 1_000_000);
  eq(b.accessToken + "|" + b.refreshToken,"a1|r1","shopify: an expiring token response is kept as a bundle");
  eq(b.expiresAt,1_000_000 + 3_600_000,"shopify: the access token expiry is worked out from expires_in");
  eq(sa.bundleFromResponse({ access_token: "a1" }, 0),null,"shopify: a permanent token (no refresh token) is not accepted");
  eq(sa.needsRefresh(b, 1_000_000 + 3_400_000),false,"shopify: a token with plenty of time left is used as it is");
  eq(sa.needsRefresh(b, 1_000_000 + 3_500_000),true,"shopify: a token within two minutes of expiring is renewed first");
  eq(sa.refreshExpired(b, 1_000_000 + 7_776_001_000),true,"shopify: an expired refresh token is noticed");
  eq(JSON.stringify(sa.unpackBundle(sa.packBundle(b))),JSON.stringify(b),"shopify: a bundle survives saving and reading back");
  eq(sa.unpackBundle("shpat_oldpermanenttoken"),null,"shopify: an older plain token is recognised as the old kind");
  eq(sa.authorizeUrl("bitlounger.myshopify.com","cid","https://x.app/api/shopify/callback","st").startsWith("https://bitlounger.myshopify.com/admin/oauth/authorize?client_id=cid&scope=read_products"),true,"shopify: the approve link asks only for read_products");
}

// ---- chart value labels (decision 173) ----
{
  const o = { minX: 60, maxX: 700, minY: 6, maxY: 220 };
  const apart = cl.placeLabels([{ x: 100, y: 100, text: "$2.89" }, { x: 300, y: 100, text: "$2.42" }], o);
  eq(apart.map((l) => l.show), [true, true], "chart labels: labels with room are both shown");
  const same = cl.placeLabels([{ x: 200, y: 100, text: "$2.89", below: true }, { x: 200, y: 108, text: "$2.42", below: true }], o);
  eq(same.map((l) => l.show), [true, true], "chart labels: a clustered second label moves below its dot");
  eq((same[1].y > same[0].y), true, "chart labels: the moved label is below the first");
  const stuck = cl.placeLabels([{ x: 200, y: 100, text: "$2.89" }, { x: 202, y: 100, text: "$2.42" }], o);
  eq(stuck.map((l) => l.show), [true, false], "chart labels: with no free side the later label is hidden (shown on hover)");
  const pri = cl.placeLabels([{ x: 200, y: 100, text: "$2.89", priority: 1 }, { x: 202, y: 100, text: "$2.42", priority: 3 }], o);
  eq(pri.map((l) => l.show), [false, true], "chart labels: the higher priority label wins a contested spot");
  const edge = cl.placeLabels([{ x: 61, y: 100, text: "$10,000" }, { x: 699, y: 100, text: "$10,000" }], o);
  eq((edge[0].x - 25 >= 60 - 0.01 && edge[1].x + 25 <= 700 + 0.01), true, "chart labels: labels stay inside the plot edges");
  const dot = cl.placeLabels([{ x: 100, y: 100, text: "$1.00" }], { ...o, obstacles: [{ l: 80, r: 120, t: 80, b: 95 }] });
  eq(dot[0].show, false, "chart labels: a label never covers a neighbouring mark");
  eq(cl.labelPriorities([2, 5, 1, 3]), [1, 2, 2, 3], "chart labels: newest, highest and lowest get the priority");
}

// ---- home to-do list (decision 175) ----
{
  eq(tk.checkTask("  Call supplier ", "2026-12-30"), { ok: true, title: "Call supplier", due: "2026-12-30" }, "tasks: a title is trimmed and a due date kept");
  eq(tk.checkTask("Call supplier", ""), { ok: true, title: "Call supplier", due: null }, "tasks: the due date is optional");
  eq(tk.checkTask("", "").fields, { title: "Enter what needs to be done." }, "tasks: a blank title is refused");
  eq(tk.checkTask("x", "2026-02-30").fields, { due: "Choose a real date." }, "tasks: an impossible date is refused");
  eq(Object.keys(tk.checkTask(" ", "nope").fields).sort(), ["due", "title"], "tasks: every problem is returned at once");
  eq(tk.checkTask("x".repeat(301), "").ok, false, "tasks: a title over 300 characters is refused");
  const rows = [
    { id: "a", title: "A", due_on: null, status: "open", completed_at: null, created_at: "2026-12-01", sort_order: 3 },
    { id: "b", title: "B", due_on: "2026-12-30", status: "open", completed_at: null, created_at: "2026-12-02", sort_order: 2 },
    { id: "c", title: "C", due_on: "2026-12-22", status: "open", completed_at: null, created_at: "2026-12-03", sort_order: 1 },
    { id: "d", title: "D", due_on: null, status: "completed", completed_at: "2026-12-10T10:00:00Z", created_at: "2026-11-01", sort_order: 5 },
    { id: "e", title: "E", due_on: null, status: "completed", completed_at: "2026-12-15T10:00:00Z", created_at: "2026-11-02", sort_order: 6 },
    { id: "f", title: "F", due_on: null, status: "on_hold", completed_at: null, created_at: "2026-12-04", sort_order: 4 },
  ];
  eq(tk.tasksFor(rows, "open").map((r) => r.id), ["c", "b", "a"], "tasks: Open shows the order the person set");
  eq(tk.tasksFor(rows, "completed").map((r) => r.id), ["e", "d"], "tasks: Completed shows the latest finished first");
  eq(tk.tasksFor(rows, "on_hold").map((r) => r.id), ["f"], "tasks: each tab shows only its own status");
  const moved = tk.reorderTasks(rows, ["a", "c", "b"]);
  eq(tk.tasksFor(moved, "open").map((r) => r.id), ["a", "c", "b"], "tasks: dropping a task first puts it first");
  eq(moved.filter((r) => r.status !== "open").map((r) => r.sort_order), [5, 6, 4], "tasks: reordering leaves other tasks alone");
  eq(moved.filter((r) => r.status === "open").map((r) => r.sort_order).sort(), [1, 2, 3], "tasks: the same order numbers are handed out again");
  eq([tk.dueState(null, "2026-12-20"), tk.dueState("2026-12-19", "2026-12-20"), tk.dueState("2026-12-20", "2026-12-20"), tk.dueState("2026-12-21", "2026-12-20")], ["none", "overdue", "today", "later"], "tasks: due date against today");
}

// ---- cycle time does not run while Pending (decision 177) ----
{
  const base = { order_date: "2026-12-01", cycle_started_on: null, delivered_on: null };
  eq(f.cycleDays({ ...base, status: "pending" }, "2026-12-20"), null, "cycle: a Pending order has no cycle time");
  eq(f.cycleDays({ ...base, status: "in_production" }, "2026-12-20"), 19, "cycle: an order that never was Pending counts from its order date");
  eq(f.cycleDays({ ...base, cycle_started_on: "2026-12-15", status: "in_production" }, "2026-12-20"), 5, "cycle: an order that left Pending counts from that day");
  eq(f.cycleDays({ ...base, cycle_started_on: "2026-12-15", status: "pending" }, "2026-12-20"), null, "cycle: back in Pending hides the cycle time again");
  eq(f.cycleDays({ ...base, cycle_started_on: "2026-12-15", delivered_on: "2026-12-18", status: "delivered" }, "2026-12-20"), 3, "cycle: a delivered order is frozen from its start day to delivery");
  eq(f.cycleDays({ ...base, status: "canceled" }, "2026-12-20"), null, "cycle: a canceled order has none");
  const shipped = { ...base, cycle_started_on: "2026-11-16", production_done_on: "2026-11-26", status: "shipped" };
  eq(f.cycleDays(shipped, "2026-12-24"), 38, "cycle: keeps counting after shipping is paid (decision 287)");
  eq(f.productionDays(shipped, "2026-12-24"), 10, "production time: first payment to shipping payment");
  eq(f.productionDays({ ...shipped, production_done_on: null, status: "in_production" }, "2026-12-24"), 38, "production time: counts while in production");
  eq(f.productionDays({ ...shipped, production_done_on: null }, "2026-12-24"), null, "production time: unknown once shipped with no ready date");
  eq(f.cycleDays({ ...shipped, delivered_on: "2026-12-20", status: "delivered" }, "2026-12-24"), 34, "cycle: ends at delivery");
  eq(f.averageCycle([shipped, { ...shipped, delivered_on: "2026-12-20", status: "delivered" }]), { days: 34, orders: 1 }, "cycle: the average takes delivered orders only");
{
  const base = { order_date: "2026-11-01", cycle_started_on: "2026-11-01", delivered_on: "2026-11-21", status: "delivered" };
  eq(f.supplierAverages([{ ...base, production_done_on: "2026-11-11" }, { ...base, production_done_on: "2026-11-01" }, { ...base, production_done_on: null }]),
    { production: 5, shipping: 15, cycle: 20, orders: 2 }, "averages: same orders for all three, 0-day production included, no ready date left out");
  eq(f.supplierAverages([{ ...base, production_done_on: null }]), null, "averages: nothing to average");
}
}

// ---- no estimated completion while Pending (decision 178) ----
{
  eq(f.readyInfo("pending", "2026-12-30", "2026-12-20"), null, "ready: a Pending order has no estimated completion");
  eq(f.readyInfo("in_production", "2026-12-30", "2026-12-20")?.state, "ok", "ready: an In Production order still has one");
}

// ---- AI daily summary (decision 181) ----
{
  const ai = await import(pathToFileURL(path.join(tmp, "aiSummary.mjs")).href);
  const o = (id, n, st, extra = {}) => ({ id, order_number: n, supplier_id: "s1", supplier_name: "Acme", status: st, order_date: "2026-12-01", production_ends_on: "2026-12-18", delivered_on: null, cycle_started_on: "2026-12-01", grand: 1000, paid: 400, net: 600, freightRecorded: true, received: true, ...extra });
  const { facts, keys } = ai.buildFacts({
    today: "2026-12-20", currency: "USD",
    orders: [o("o1", "PO-00001", "in_production"), o("o2", "PO-00002", "canceled"), o("o3", "PO-00003", "delivered", { delivered_on: "2026-12-10", net: 0, paid: 1000, received: false })],
    due: [{ order_id: "o1", due_on: "2026-12-18", balance_due: 600 }, { order_id: "o9", due_on: "2026-12-19", balance_due: 5 }],
    reorder: [{ product_id: "p1", name: "HDMI cable", cartons: 0, status: "out" }], openTasks: ["Call freight forwarder"],
  });
  eq(facts.orders.length, 2, "ai facts: canceled orders are left out");
  eq(facts.orders[0].ready_in_days, -2, "ai facts: an In production order two days past its ready date is -2");
  eq(facts.payments_due_within_30_days_or_late.length, 1, "ai facts: payments for orders not in the sheet are dropped");
  eq(facts.payments_due_within_30_days_or_late[0].due_in_days, -2, "ai facts: a late payment is negative");
  eq(JSON.stringify(facts).includes("o1"), false, "ai facts: raw ids never reach the AI");
  eq(keys.get("O1").id, "o1", "ai keys: O1 maps back to its order");
  const good = '```json\n{"insights":[{"title":"  PO-00001 is late  ","why":"w","next":"n","todo":"Chase Acme","refs":["O1","o1","S1","X9","P1"]},{"title":"","why":"x"}]}\n```';
  const r = ai.parseInsights(good, keys);
  eq(r.length, 1, "ai parse: an insight with no title is dropped");
  eq(r[0].title, "PO-00001 is late", "ai parse: text is trimmed");
  eq(r[0].links.map((l) => l.kind + ":" + l.label).join(","), "order:PO-00001,supplier:Acme,product:HDMI cable", "ai parse: links use our labels, skip repeats and unknown keys");
  eq(ai.parseInsights("not json", keys), null, "ai parse: unusable reply gives null");
  eq(ai.parseInsights('{"insights":[]}', keys), null, "ai parse: no insights gives null");
  eq(ai.parseInsights(JSON.stringify({ insights: Array.from({ length: 9 }, (_, n) => ({ title: "t" + n })) }), keys).length, 5, "ai parse: at most five insights");
}

// ---- Home card order (decision 187) ----
{
  const so = await import(pathToFileURL(path.join(tmp, "stackOrder.mjs")).href);
  const d = ["coming", "reorder", "summary", "todo"];
  eq(so.stackOrder(d, []), d, "stack: no saved order shows the default");
  eq(so.stackOrder(d, ["todo", "summary", "reorder", "coming"]), ["todo", "summary", "reorder", "coming"], "stack: the saved order is used");
  eq(so.stackOrder(["coming", "summary", "todo"], ["todo", "reorder", "summary", "coming"]), ["todo", "summary", "coming"], "stack: a card that is not there today is skipped");
  eq(so.stackOrder(d, ["todo", "summary", "coming"]), ["todo", "summary", "coming", "reorder"], "stack: a new card goes after the card it follows by default");
  eq(so.stackOrder(d, ["summary", "coming"]), ["summary", "todo", "coming", "reorder"], "stack: several new cards each find their place");
  eq(so.stackOrder(d, ["coming", "coming", "ghost", "todo"]), ["coming", "reorder", "summary", "todo"], "stack: repeats and unknown cards are dropped");
}

// ---- Working capital: costs from MSRP use your typical margin (decision 210) ----
{
  fs.writeFileSync(path.join(tmp, "workingCapital.mjs"), ts.transpileModule(fs.readFileSync("src/lib/workingCapital.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText.replace(/from "@\/lib\/forecast"/g, 'from "./forecast.mjs"'));
  const wc = await import(pathToFileURL(path.join(tmp, "workingCapital.mjs")).href);
  const sku = (id, msrp, unitCost, paidUnitCost = null, recentRestock = null) => ({ id, msrp, unitCost, paidUnitCost, recentRestock, intervalDays: null });
  const base = { today: "2026-12-21", currency: "USD", medianQty: 10, cycleDays: 45, spend90: 0, orders90: 0, monthlySpend: [0,0,0,0,0,0], dueNext30: 0, dueNext60: 0, overdue: 0, outstanding: 0, ordersTotal: 0 };
  const m1 = wc.typicalMargin([sku("a", 100, 40), sku("b", 100, 50), sku("c", 100, 60), sku("d", 80, null)]);
  eq([Math.round(m1.pct * 100), m1.source, m1.products], [50, "yours", 3], "capital margin: the middle margin of products with an MSRP and a cost");
  const m2 = wc.typicalMargin([sku("a", 100, 40, 70)]);
  eq([Math.round(m2.pct * 100), m2.fromOrders], [30, 1], "capital margin: what was paid on orders is preferred over the supplier price");
  const m3 = wc.typicalMargin([sku("a", 100, null), sku("b", null, 20)]);
  eq([m3.source, m3.pct], ["default", wc.DEFAULT_MARGIN], "capital margin: the default only when no product has both");
  const b = wc.baselineEstimate({ ...base, skus: [sku("a", 100, 40), sku("b", 100, 60), sku("c", 200, null)] });
  eq([b.basisCounts.msrp, Math.round(b.margin.pct * 100)], [1, 50], "capital: a product with only an MSRP is estimated at your margin");
  eq(b.avgRestock, Math.round(((400 + 600 + 200 * 0.5 * 10) / 3) * 100) / 100, "capital: MSRP 200 at a 50% margin, 10 pieces, restocks at 1000 (not 2000)");
  const facts = wc.buildCapitalFacts({ ...base, skus: [] }, b);
  eq([facts.typical_margin.percent, facts.skus_cost_estimated_from_msrp_less_typical_margin], [50, 1], "capital facts: the AI is told the margin used");
  const fin = wc.formulaFinal({ ...base, skus: [] }, b, (n) => "$" + n);
  eq(fin.narrative.drivers.some((d) => d.includes("estimated from MSRP at your typical 50% margin")), true, "capital formula text names the margin");
  const ap = (a) => wc.baselineEstimate({ ...base, skus: [sku("a", 100, 40), sku("b", 100, 60), sku("c", 200, null), sku("d", 100, 50)], dueNext30: 500 }, a);
  eq(ap("moderate").baseline, wc.baselineEstimate({ ...base, skus: [sku("a", 100, 40), sku("b", 100, 60), sku("c", 200, null), sku("d", 100, 50)], dueNext30: 500 }).baseline, "capital approach: Moderate is the original formula, unchanged");
  eq(ap("conservative").baseline > ap("moderate").baseline && ap("moderate").baseline > ap("aggressive").baseline, true, "capital approach: Conservative > Moderate > Aggressive");
  eq(ap("aggressive").baseline >= 500, true, "capital approach: what is already due is always included");
  eq([ap("conservative").approach, ap("aggressive").low <= ap("aggressive").baseline, ap("conservative").low <= ap("conservative").baseline], ["conservative", true, true], "capital approach: carried on the result and low never exceeds the target");
  eq([wc.asApproach("aggressive"), wc.asApproach("nonsense"), wc.asApproach(null)], ["aggressive", "moderate", "moderate"], "capital approach: unknown values mean Moderate");
  eq(wc.buildCapitalFacts({ ...base, skus: [] }, ap("conservative")).chosen_approach.name, "Conservative", "capital facts: the AI is told the approach chosen");
}

// Shopify sales counting (decision 326).
fs.writeFileSync(path.join(tmp, "shopifySales.mjs"), ts.transpileModule(fs.readFileSync("src/lib/shopifySales.ts","utf8"),{compilerOptions:{module:"ES2022",target:"ES2022"}}).outputText);
const ss = await import(pathToFileURL(path.join(tmp, "shopifySales.mjs")).href);
{
  const usd = (a) => ({ shopMoney: { amount: String(a), currencyCode: "USD" } });
  const line = (id, price, q, cur = q, extra = {}) => ({ id, title: id, variantTitle: "Default Title", sku: id, quantity: q, currentQuantity: cur, variant: { id: "v" + id }, discountedUnitPriceAfterAllDiscountsSet: usd(price), taxLines: [], ...extra });
  const order = (lines, extra = {}) => ({ id: "o", name: "#1", createdAt: "2026-03-01T03:00:00Z", displayFinancialStatus: "PAID", totalRefundedSet: usd(0), totalRefundedShippingSet: usd(0), refunds: [], lineItems: { nodes: lines }, ...extra });
  const run = (o) => ss.saleRows([o], "America/Chicago").map((r) => [r.quantity, r.revenue]);
  eq(ss.saleRows([order([line("a", 10, 2)])], "America/Chicago")[0].sold_on, "2026-02-28", "the store's clock decides the day");
  eq(run(order([line("a", 10, 2)])), [[2, 20]], "price after discounts times units");
  eq(run(order([line("a", 10, 2)], { displayFinancialStatus: "PENDING" })), [], "unpaid orders wait");
  eq(run(order([line("a", 10, 2)], { test: true })), [], "test orders are left out");
  eq(run(order([line("a", 10, 2)], { cancelledAt: "2026-03-02T00:00:00Z", displayFinancialStatus: "VOIDED" })), [[0, 0]], "canceled counts nothing");
  eq(run(order([line("g", 50, 1, 1, { isGiftCard: true }), line("a", 10, 1)])), [[1, 10]], "gift cards are left out");
  eq(run(order([line("a", 10, 2, 1)], { totalRefundedSet: usd(11), displayFinancialStatus: "PARTIALLY_REFUNDED", refunds: [{ refundLineItems: { nodes: [{ quantity: 1, lineItem: { id: "a" }, subtotalSet: usd(10), totalTaxSet: usd(1) }] } }] })), [[1, 10]], "a returned unit is taken off once");
  eq(run(order([line("a", 30, 1), line("b", 10, 1)], { totalRefundedSet: usd(8), totalRefundedShippingSet: usd(3) })), [[1, 26.25], [1, 8.75]], "money back with no item comes off revenue only; shipping refunds do not");
  eq(run(order([line("a", 10, 3, 2)], { totalRefundedSet: usd(10) })), [[2, 20]], "money back for an item edited off is not taken twice");
  eq(run(order([line("a", 11, 1, 1, { taxLines: [{ priceSet: usd(1) }] })], { taxesIncluded: true })), [[1, 10]], "tax inside the price is taken out");
  eq(ss.newProducts([{ shopifyId: "p", title: "P", image: "", status: "active", variants: [{ shopifyId: "1", sku: "A", price: "1" }, { shopifyId: "2", sku: "b", price: "1" }, { shopifyId: "3", sku: "", price: "1" }] }], new Set(["1"]), new Set(["b"]), new Set()).map((p) => p.variants.map((v) => v.id)), [["3"]], "only variants the catalogue does not have are new");
}
