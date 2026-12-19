import test from "node:test";
import assert from "node:assert/strict";
import { catalog, suppliers } from "./catalog.mjs";
import { plan, validateCatalog, seed, makeAPI } from "./seed.mjs";
const passwords={owner:"demo-owner-test-pw",manager:"demo-manager-test-pw",staff:"demo-staff-test-pw"};
test("catalog and VN date boundaries; opening never older than 48h",()=>{
  validateCatalog(); assert.equal(catalog.length,24); assert.equal(suppliers.length,6);
  for(const timestamp of ["2026-12-19T16:59:59Z","2026-12-19T17:00:00Z","2026-01-01T00:00:00Z"]){
    const now=new Date(timestamp), d=plan(now);
    assert.equal(d.date(-1),d.yesterday);
    assert.ok(now-new Date(d.openingAt)<48*3600000);
    assert.ok(now-new Date(d.issueAt)>0);
  }
  assert.equal(plan(new Date("2026-12-19T17:00:00Z")).today,"2026-12-20");
});
test("refuses populated DB before any write other than login",async()=>{
  const calls=[];
  const api=async(method,path,token,body)=>{
    calls.push([method,path]);
    if(path==="/api/auth/login") return {accessToken:"OWNER",user:{username:body.username,role:"OWNER"}};
    if(path.startsWith("/api/users")) return {totalItems:1,items:[{username:"demo_owner"}]};
    return {totalItems:1,items:[]};
  };
  await assert.rejects(seed(api,passwords,new Date(),()=>{}),/not empty/);
  assert.deepEqual(calls.filter(c=>c[0]==="POST"),[["POST","/api/auth/login"]]);
});
test("refuses invalid credentials locally",async()=>{
  let called=false;
  await assert.rejects(seed(async()=>{called=true;}, {...passwords,staff:passwords.owner}),/different/);
  assert.equal(called,false);
});
test("HTTP client limits target and does not follow redirects",async()=>{
  let called=false;
  const api=makeAPI(async(url,opts)=>{
    called=true; assert.equal(url,"http://127.0.0.1:8082/api/auth/me");
    assert.equal(opts.redirect,"error"); assert.equal(opts.headers.Authorization,"Bearer sample");
    return new Response('{"role":"OWNER"}',{status:200});
  });
  await assert.rejects(api("GET","https://example.org",null),/Invalid API/);
  assert.equal(called,false);
  assert.deepEqual(await api("GET","/api/auth/me","sample"),{role:"OWNER"});
});
test("full seed orchestration using in-memory fake API; no PostgreSQL",async()=>{
  let next=1; const sku=new Map(), lots=[], orders=[], stocks=[], docs=[], reversals=[];
  const doc=type=>{const x={id:next++,type,status:"POSTED"};docs.push(x);return x;};
  const page=items=>({items,totalItems:items.length});
  const unitsFor=id=>sku.get(id).units;
  const convert=l=>l.enteredQty*unitsFor(l.skuId).find(u=>u.id===l.unitId).factor;
  const api=async(method,path,actor,b)=>{
    const u=new URL(path,"http://fake"), p=u.pathname, q=u.searchParams;
    if(p==="/api/auth/login") {const role=b.username.slice(5).toUpperCase();return {accessToken:role,user:{username:b.username,role}};}
    if(method==="GET"){
      if(p==="/api/users")return page([{username:"demo_owner"}]);
      if(p==="/api/suppliers")return page([]);
      if(p==="/api/skus")return page([...sku.values()]);
      if(p==="/api/documents")return page(docs);
      if(p==="/api/expected-orders")return page(orders);
      if(p==="/api/inventory/lots")return page(lots.filter(l=>!q.has("skuId")||l.skuId===Number(q.get("skuId"))));
      if(p==="/api/alerts")return page(["OUT_OF_STOCK","EXPIRED","LOW_STOCK","NEAR_EXPIRY","EXPIRY_RISK","REORDER"].map(type=>({type})));
      if(p.startsWith("/api/stocktakes/"))return stocks.find(s=>s.id===Number(p.split("/")[3]));
    }
    if(p==="/api/users"||p==="/api/suppliers")return {id:next++};
    if(p==="/api/skus"){const id=next++,x={...b,id,units:[{id:next++,code:b.baseUnit,factor:1}]};sku.set(id,x);return x;}
    if(p.endsWith("/units")){const x=sku.get(Number(p.split("/")[3]));x.units.push({...b,id:next++});return x;}
    if(p==="/api/openings"||p==="/api/receipts"){
      assert.notEqual(actor,"STAFF");
      for(const l of b.lines){
        const amount=convert(l);assert.ok(amount>0);
        lots.push({skuId:l.skuId,lotId:next++,lotCode:l.lotCode,expiryDate:l.expiryDate,quantity:amount});
        if(l.expectedOrderId){const o=orders.find(x=>x.id===l.expectedOrderId);assert.equal(o.skuId,l.skuId);o.receivedQty+=amount;o.remainingQty=o.orderedQty-o.receivedQty;}
      }
      return doc(p);
    }
    if(p==="/api/issues"){
      if(b.occurredAt)assert.equal(actor,"MANAGER","staff cannot backdate");
      for(const l of b.lines){
        let remaining=convert(l);
        const at=b.occurredAt?b.occurredAt.slice(0,10):"2026-12-19";
        for(const lot of lots.filter(x=>x.skuId===l.skuId&&(!x.expiryDate||x.expiryDate>=at)).sort((a,b)=>(a.expiryDate??"9999").localeCompare(b.expiryDate??"9999"))){
          const qty=Math.min(remaining,lot.quantity);lot.quantity-=qty;remaining-=qty;
        }
        assert.equal(remaining,0);
      } return doc(p);
    }
    if(p==="/api/wastes"){for(const l of b.lines){const lot=lots.find(x=>x.lotId===l.lotId);lot.quantity-=convert(l);assert.ok(lot.quantity>=0);}return doc(p);}
    if(p==="/api/expected-orders"){const x={id:next++,skuId:b.skuId,orderedQty:convert(b),receivedQty:0,remainingQty:convert(b),status:"OPEN"};orders.push(x);return x;}
    if(p.endsWith("/reschedule"))return {};
    if(p.endsWith("/close")){orders.find(x=>x.id===Number(p.split("/")[3])).status="CLOSED";return {};}
    if(p==="/api/reversals"){assert.equal(actor,"MANAGER");const x=doc(p);x.status="DRAFT";reversals.push(x);return x;}
    if(p.startsWith("/api/reversals/")&&p.endsWith("/approve")){assert.equal(actor,"OWNER");reversals.find(x=>x.id===Number(p.split("/")[3])).status="POSTED";return {};}
    if(p==="/api/stocktakes"){
      const x=doc(p);x.status="DRAFT";const items=lots.filter(l=>b.skuIds.includes(l.skuId)&&l.quantity>0).map(l=>({sku:{code:sku.get(l.skuId).code},lot:{id:l.lotId},currentQty:l.quantity}));
      x.lines={items};x.summary={counted:0,uncounted:items.length};stocks.push(x);return x;
    }
    if(p.endsWith("/counts")){assert.equal(actor,"STAFF");const x=stocks.find(s=>s.id===Number(p.split("/")[3]));assert.ok(x.lines.items.some(l=>l.lot.id===b.lotId));assert.ok(b.enteredQty>=0);x.summary.counted++;x.summary.uncounted--;return {};}
    if(p.startsWith("/api/stocktakes/")&&p.endsWith("/approve")){assert.equal(actor,"MANAGER");const x=stocks.find(s=>s.id===Number(p.split("/")[3]));assert.equal(x.summary.uncounted,0);x.status="POSTED";return {};}
    throw new Error("Unmocked "+method+" "+path);
  };
  const summary=await seed(api,passwords,new Date("2026-12-19T12:00:00Z"),()=>{});
  assert.equal(summary.skus,24);assert.equal(summary.suppliers,6);assert.equal(summary.openOrders,4);
  assert.equal(summary.closedOrders,1);assert.equal(stocks.length,2);assert.equal(reversals.length,2);
});
