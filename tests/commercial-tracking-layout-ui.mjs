import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL="http://127.0.0.1:5183";
const route="/api/commercial-tracking-layout/";
const period="/api/reports/sales-tracking?year=2026&month=11&cutoff=2026-11-30&comparisonYear=2025";
const browser=await playwright.chromium.launch({
  executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try{
  const page=await browser.newPage({baseURL,viewport:{width:1440,height:900}});
  await page.goto("/");
  const login=await page.request.post("/api/auth/login",{data:{userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD}});
  assert.equal(login.status(),200);
  const get=async path=>{
    const response=await page.request.get(path);
    assert.equal(response.status(),200,path);
    return response.json();
  };
  const before=await get(route);
  const baseline=before.history[0]?.items??[];
  const sellers=before.sellers;
  const manuel=sellers.find(x=>x.name.toLowerCase()==="manuel");
  const patricia=sellers.find(x=>x.name.toLowerCase().startsWith("patricia"));
  assert.ok(manuel&&patricia);
  const initial=await get(period);
  const moves=report=>report.rows.find(x=>x.code==="BRAND:OTROS");
  const own=(report,seller)=>report.rows.find(x=>x.code===`USER:${seller.id}`);
  const metrics=["quota","confirmed","opportunity","noOrders","projected","actualToDate","priorYearToDate","priorYearMonth"];
  const cents=n=>Math.round(n*100);
  await page.reload();
  await page.getByTitle("Configuración",{exact:true}).click();
  await page.getByText("Seguimiento comercial",{exact:true}).first().click();
  const section=page.locator(".tracking-layout-settings");
  await section.getByRole("combobox",{name:`Columna de ${manuel.name}`,exact:true}).selectOption("others");
  await section.getByRole("combobox",{name:`Columna de ${patricia.name}`,exact:true}).selectOption("individual");
  const preview=section.locator(".tracking-layout-preview");
  assert.equal(await preview.getByText(manuel.name,{exact:true}).count(),0);
  assert.equal(await preview.getByText(patricia.name,{exact:true}).count(),1);
  const rows=section.locator("tbody tr");
  const patriciaRow=rows.filter({has:page.getByRole("combobox",{name:`Columna de ${patricia.name}`,exact:true})});
  await patriciaRow.locator("[draggable=true]").dragTo(rows.first());
  assert.equal(await rows.first().getByRole("combobox").getAttribute("aria-label"),`Columna de ${patricia.name}`);
  try{
    await section.getByRole("button",{name:"Guardar configuración",exact:true}).click();
    await section.getByText("Configuración guardada.",{exact:true}).waitFor();
    const changed=await get(period);
    assert.equal(own(changed,manuel),undefined);
    assert.ok(own(changed,patricia));
    assert.equal(changed.rows[0].code,`USER:${patricia.id}`);
    assert.ok(changed.layoutVersion>initial.layoutVersion);
    for(const metric of metrics){
      assert.equal(cents(changed.totals[metric]),cents(initial.totals[metric]),`Total ${metric}`);
      assert.equal(cents(moves(changed)[metric]+own(changed,patricia)[metric]),
        cents(moves(initial)[metric]+own(initial,manuel)[metric]+(own(initial,patricia)?.[metric]??0)),`Redistribución ${metric}`);
    }
    const detail="/api/reports/commercial-movements?from=2026-11-01&to=2026-11-30&column=BRAND:OTROS";
    assert.equal(cents((await get(detail+`&layoutVersion=${changed.layoutVersion}`)).amount),cents(moves(changed).actualToDate));
    assert.equal(cents((await get(detail+`&layoutVersion=${initial.layoutVersion}`)).amount),cents(moves(initial).actualToDate));
    assert.equal((await page.request.get(detail+`&layoutVersion=${changed.layoutVersion}&export=true`)).status(),200);
    if(process.env.AIRY_TEST_SELLER&&process.env.AIRY_TEST_SELLER_PASSWORD){
      const seller=await browser.newContext({baseURL});
      try{
        const auth=await seller.request.post("/api/auth/login",{data:{userName:process.env.AIRY_TEST_SELLER,password:process.env.AIRY_TEST_SELLER_PASSWORD}});
        assert.equal(auth.status(),200);
        assert.equal((await seller.request.get(route)).status(),403);
        assert.equal((await seller.request.get(detail)).status(),403);
        const ownReport=await (await seller.request.get(period)).json();
        assert.ok(ownReport.rows.length>0&&ownReport.rows.every(x=>x.mine));
      }finally{await seller.close();}
    }
  }finally{
    const current=await get(route);
    if(current.version!==before.version){
      const restore=await page.request.put(route,{data:{version:current.version,items:baseline}});
      assert.equal(restore.status(),200,"Restauración de las preferencias locales");
    }
  }
  console.log("OK: intercambio de vendedores, totales y proyecciones, detalle por versión y restauración local.");
}finally{await browser.close();}
