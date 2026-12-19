import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { catalog, suppliers, byCode, expiryOverride } from "./catalog.mjs";

const BASE = "http://127.0.0.1:8082";
const getDate = (date, offset=0) => new Date(date.getTime() + (7+24*offset)*3600000).toISOString().slice(0,10);
const rid = () => randomUUID();
const check = (ok, msg) => { if (!ok) throw new Error(msg); };
const short = s => s.code.slice(4);
const passwordOK = s => typeof s==="string" && Buffer.byteLength(s,"utf8")>=12 && Buffer.byteLength(s,"utf8")<=72;
export function plan(now=new Date()) {
  const today=getDate(now), yesterday=getDate(now,-1);
  return {today, yesterday, openingAt:yesterday+"T09:00:00+07:00", issueAt:yesterday+"T16:00:00+07:00",
    date: offset=>getDate(now,offset)};
}
export function validateCatalog() {
  check(new Set(catalog.map(x=>x.code)).size===catalog.length,"Duplicate SKU");
  check(new Set(suppliers.map(x=>x[0])).size===suppliers.length,"Duplicate supplier");
  for (const s of catalog) {
    check(suppliers.some(x=>x[0]===s.supplier),"Unknown supplier");
    check(["g","ml","piece"].includes(s.baseUnit)&&Number.isSafeInteger(s.factor)&&s.factor>=2,"Invalid conversion");
    check(Number.isSafeInteger(s.quantity)&&s.quantity>=0&&s.minStock>=0&&s.cost>0,"Invalid stock");
    check(s.quantity%s.factor===0,"Opening pack count must be integer");
  }
}
export function makeAPI(fetcher=fetch) {
  return async (method,path,token,body) => {
    check(path.startsWith("/api/")&&!path.includes("://"),"Invalid API path");
    const res=await fetcher(BASE+path,{method,redirect:"error",signal:AbortSignal.timeout(30000),
      headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    const raw=await res.text();
    let data; try {data=raw?JSON.parse(raw):null;} catch {throw new Error(method+" "+path+": invalid JSON");}
    if (!res.ok) throw new Error(method+" "+path+": HTTP "+res.status+" "+(data?.code??"ERROR"));
    return data;
  };
}

export async function seed(api, passwords, now=new Date(), log=console.log) {
  validateCatalog();
  const d=plan(now);
  for (const [key,username] of [["owner","demo_owner"],["manager","demo_manager"],["staff","demo_staff"]]) {
    check(passwordOK(passwords[key])&&passwords[key].toLowerCase()!==username,"Invalid password for "+username);
  }
  check(new Set(Object.values(passwords)).size===3,"Use three different demo passwords");
  const login=async(username,password,role)=>{
    const x=await api("POST","/api/auth/login",null,{username,password});
    check(x?.user?.role===role&&x.user.username===username&&x.accessToken,"Unexpected login identity: "+username);
    return x.accessToken;
  };
  const owner=await login("demo_owner",passwords.owner,"OWNER");
  const get=(path,token=owner)=>api("GET",path,token);
  const post=(path,body,token=owner)=>api("POST",path,token,body);
  const page=path=>get(path+(path.includes("?")?"&":"?")+"size=100");
  // Refuse reruns or any populated database. Never delete/replace existing data.
  const users=await page("/api/users");
  check(users.totalItems===1&&users.items?.[0]?.username==="demo_owner","Only fresh demo database with demo_owner is allowed");
  for (const path of ["/api/skus","/api/suppliers","/api/documents","/api/expected-orders"]) {
    check((await page(path)).totalItems===0,"Database is not empty: "+path);
  }
  log("Preflight PASS: fresh demo database.");
  const supplierIds={};
  for (const [key,name,leadTimeDays] of suppliers) supplierIds[key]=(await post("/api/suppliers",{name,leadTimeDays})).id;
  await post("/api/users",{username:"demo_manager",fullName:"Nguyễn Minh - Quản lý kho",role:"MANAGER",password:passwords.manager});
  await post("/api/users",{username:"demo_staff",fullName:"Trần An - Nhân viên kho",role:"STAFF",password:passwords.staff});
  const manager=await login("demo_manager",passwords.manager,"MANAGER");
  const staff=await login("demo_staff",passwords.staff,"STAFF");
  const ids={};
  for (const s of catalog) {
    const sku=await post("/api/skus",{code:s.code,name:s.name,category:s.category,baseUnit:s.baseUnit,trackExpiry:s.trackExpiry,
      supplierId:supplierIds[s.supplier],minStock:s.minStock,reviewDays:5,safetyDays:2,expiryWarnDays:short(s)==="SUA-CHUA"?1:3,
      shelfLifeDays:s.shelfLifeDays,manualDailyUsage:s.manualDailyUsage,orderPackQty:s.factor,moqQty:s.factor},manager);
    const units=await post("/api/skus/"+sku.id+"/units",{code:s.pack,factor:s.factor},manager);
    const base=units.units.find(u=>Number(u.factor)===1), pack=units.units.find(u=>u.code===s.pack);
    check(base&&pack&&Number(pack.factor)===s.factor,"Incorrect returned units "+s.code);
    ids[short(s)]={skuId:sku.id,base:base.id,pack:pack.id};
  }
  log("Catalog PASS: "+catalog.length+" SKU, "+suppliers.length+" suppliers, 3 accounts.");
  const line=(key,qty,inPack=false)=>({skuId:ids[key].skuId,unitId:inPack?ids[key].pack:ids[key].base,enteredQty:qty});
  const inbound=(key,qty,lot,days,orderId,inPack=false)=>({
    ...line(key,qty,inPack),lotCode:"FNB-"+lot,
    ...(byCode[key].trackExpiry?{expiryDate:d.date(days)}:{}),unitCost:byCode[key].cost,
    ...(orderId?{expectedOrderId:orderId}:{})
  });
  const openings=catalog.filter(s=>s.quantity>0).map(s=>inbound(short(s),s.quantity/s.factor,"DAU-KY",expiryOverride[short(s)]??s.shelfLifeDays,undefined,true));
  const opening=await post("/api/openings",{requestId:rid(),occurredAt:d.openingAt,note:"FNB demo | Tồn đầu ca hôm qua",lines:openings},manager);
  // A lot with yesterday's expiry was still valid at yesterday's receipt.
  await post("/api/receipts",{requestId:rid(),occurredAt:d.openingAt,note:"FNB demo | Sữa lô cuối hạn hôm qua",lines:[inbound("SUA-TUOI",3000,"HSD-CU",-1)]},manager);
  const issue=(lines,note,occurredAt,token=staff)=>post("/api/issues",{requestId:rid(),note,lines,...(occurredAt?{occurredAt}:{})},token);
  await issue([line("CF-ARABICA",1200),line("CF-ROBUSTA",900),line("SUA-TUOI",2000),line("CAM",1800),line("CHANH",900),line("LY-500",96),line("NAP-500",96)],"FNB demo | Pha chế ca chiều hôm qua",d.issueAt,manager);
  await issue([line("CF-ARABICA",1500),line("TRA-DEN",300),line("SUA-TUOI",2700),line("DUONG",1100),line("LY-500",110),line("NAP-500",110),line("CROISSANT",8)],"FNB demo | Xuất ca sáng");
  await issue([line("SUA-DAC",380),line("SYRUP-VANI",750),line("DAU",500),line("XOAI",800),line("SANDWICH",5)],"FNB demo | Xuất ca chiều");
  const order=async(key,qty,days)=>post("/api/expected-orders",{requestId:rid(),...line(key,qty,true),expectedDate:d.date(days)},manager);
  const milk=await order("SUA-TUOI",12,2);
  const matcha=await order("MATCHA",20,3);
  const oat=await order("SUA-YEN-MACH",8,0);
  const cups=await order("LY-500",4,1);
  const tea=await order("TRA-NHAI",4,2);
  await post("/api/receipts",{requestId:rid(),note:"FNB demo | Nhận một phần đơn sữa",lines:[inbound("SUA-TUOI",4,"GIAO-1",9,milk.id,true)]},manager);
  await post("/api/receipts",{requestId:rid(),note:"FNB demo | Nhận đủ trà",lines:[inbound("TRA-NHAI",4,"GIAO-1",180,tea.id,true)]},manager);
  await post("/api/expected-orders/"+tea.id+"/close",undefined,manager);
  await post("/api/expected-orders/"+cups.id+"/reschedule",{expectedDate:d.date(4)},manager);
  await post("/api/receipts",{requestId:rid(),note:"FNB demo | Giao bổ sung trái cây và bao bì",lines:[inbound("CAM",5,"GIAO-2",12,undefined,true),inbound("CHANH",3,"GIAO-2",8,undefined,true),inbound("ONG-HUT",3,"GIAO-2",0,undefined,true)]},manager);
  const milkLots=(await page("/api/inventory/lots?skuId="+ids["SUA-TUOI"].skuId)).items;
  const old=milkLots.find(x=>x.lotCode==="FNB-HSD-CU");
  check(old&&Number(old.quantity)===1000,"Expected FEFO consumption of older milk lot");
  await post("/api/wastes",{requestId:rid(),reason:"FNB demo | Hủy một phần sữa hết hạn",lines:[{...line("SUA-TUOI",500),lotId:old.lotId}]},staff);
  // Distinct actor requests and approves; retain a different pending reversal for demo.
  const wrong=await issue([line("DUONG",500)],"FNB demo | Xuất nhầm đường");
  const reversal=await post("/api/reversals",{requestId:rid(),documentId:wrong.id,reason:"FNB demo | Điều chỉnh xuất nhầm"},manager);
  await post("/api/reversals/"+reversal.id+"/approve",{requestId:rid(),reason:"FNB demo | Xác nhận đảo phiếu"},owner);
  const pendingSource=await issue([line("TUI-GIAY",5)],"FNB demo | Phiếu cần đối chiếu");
  const pending=await post("/api/reversals",{requestId:rid(),documentId:pendingSource.id,reason:"FNB demo | Chờ đối chiếu phiếu"},manager);
  const createStocktake=async(keys,reason)=>post("/api/stocktakes",{requestId:rid(),reason,skuIds:keys.map(k=>ids[k].skuId)},manager);
  const closedStocktake=await createStocktake(["CF-ROBUSTA","CACAO"],"FNB demo | Kiểm kê nguyên liệu khô");
  const count=async(st,key,adjustment)=>{
    const details=await get("/api/stocktakes/"+st.id,manager);
    const found=details.lines.items.filter(l=>l.sku.code==="FNB-"+key);
    check(found.length>0,"No stocktake rows "+key);
    for (const l of found) await post("/api/stocktakes/"+st.id+"/counts",{requestId:rid(),lotId:l.lot.id,unitId:ids[key].base,enteredQty:Number(l.currentQty)+adjustment,note:"FNB demo | Đếm thực tế"},staff);
  };
  await count(closedStocktake,"CF-ROBUSTA",-100);
  await count(closedStocktake,"CACAO",0);
  await post("/api/stocktakes/"+closedStocktake.id+"/approve",{requestId:rid(),reason:"FNB demo | Duyệt chênh lệch kiểm kê"},manager);
  const draft=await createStocktake(["LY-500","NAP-500","ONG-HUT"],"FNB demo | Kiểm kê bao bì đang thực hiện");
  await count(draft,"LY-500",-2);
  log("Documents, orders, stocktakes and reversals created.");
  // Real API assertions after all writes; any discrepancy causes nonzero exit.
  const alerts=(await page("/api/alerts")).items;
  const types=new Set(alerts.map(a=>a.type));
  for (const t of ["OUT_OF_STOCK","EXPIRED","LOW_STOCK","NEAR_EXPIRY","EXPIRY_RISK","REORDER"]) check(types.has(t),"Missing demo alert "+t);
  const orders=(await page("/api/expected-orders")).items;
  check(orders.length===5&&orders.filter(o=>o.status==="OPEN").length===4,"Wrong order count");
  const m=orders.find(o=>o.id===milk.id);
  check(Number(m.receivedQty)===4000&&Number(m.remainingQty)===8000,"Wrong partial receipt");
  const st=await get("/api/stocktakes/"+draft.id,manager);
  check(st.status==="DRAFT"&&st.summary.counted>0&&st.summary.uncounted>0,"Wrong draft stocktake");
  const summary={skus:catalog.length,suppliers:suppliers.length,users:3,documents:(await page("/api/documents")).totalItems,
    lots:(await page("/api/inventory/lots?hasStock=false")).totalItems,alerts:Object.fromEntries([...types].sort().map(t=>[t,alerts.filter(a=>a.type===t).length])),
    openOrders:4,closedOrders:1,opening:opening.id,draftStocktake:draft.id,postedStocktake:closedStocktake.id,pendingReversal:pending.id};
  log(JSON.stringify(summary,null,2));
  return summary;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    validateCatalog();
    if (process.argv.length===2||process.argv[2]==="--plan") {
      console.table(catalog.map(s=>({code:s.code,name:s.name,base:s.baseUnit,opening:s.quantity,min:s.minStock,usage:s.manualDailyUsage})));
      console.log("DRY RUN: no server connection; "+catalog.length+" SKUs, "+suppliers.length+" suppliers.");
    } else {
      check(process.argv.length===3&&process.argv[2]==="--seed-fresh-demo","Use --plan or --seed-fresh-demo");
      await seed(makeAPI(),{owner:process.env.SI_DEMO_OWNER_PASSWORD,manager:process.env.SI_DEMO_MANAGER_PASSWORD,staff:process.env.SI_DEMO_STAFF_PASSWORD});
      console.log("DEMO SEED PASS");
    }
  } catch(e) {
    console.error("DEMO SEED FAILED:",e.message,"\nNo automatic retry or deletion. If data was partially written, use a fresh demo database.");
    process.exitCode=1;
  }
}
