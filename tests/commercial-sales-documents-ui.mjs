import assert from "node:assert/strict";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const browser=await playwright.chromium.launch({
  executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const endpoint="/api/reports/commercial-sales-documents";
const cents=value=>Math.round(Number(value)*100);
try{
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:950}});
  page.setDefaultTimeout(20000);
  const login=await page.request.post("/api/auth/login",{data:{
    userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD,
  }});
  assert.equal(login.status(),200);
  async function json(url){
    const response=await page.request.get(url);
    assert.ok(response.ok(),`${response.status()} ${url}`);
    return response.json();
  }
  const scope={from:"2026-11-01",to:"2026-11-30"};
  for(const year of [2025,2026]){
    const base=await json(`/api/reports/sales-tracking?year=${year}&month=11&cutoff=${year}-11-30`);
    for(const row of [...base.rows,base.totals]){
      const query=new URLSearchParams({from:`${year}-11-01`,to:`${year}-11-30`,layoutVersion:String(base.layoutVersion)});
      if(row.code!=="TOTAL")query.set("column",row.code);
      const documents=await json(endpoint+"?"+query);
      assert.equal(cents(documents.total),cents(row.actualToDate),`${year}: ${row.name}`);
      assert.equal(documents.rows.length,Math.min(documents.count,10));
      assert.ok(documents.rows.every(item=>!item.historical||item.orderNumber));
    }
    console.log(`Noviembre ${year}: ${base.rows.length} columnas y total conciliados.`);
  }
  const params=new URLSearchParams(scope);
  const exceptionResults=[];
  for(const month of [11,12]){
    const end=month===11?30:31;
    const result=await json(endpoint+`?from=2025-${month}-01&to=2025-${month}-${end}&search=CFN01002062`);
    assert.equal(result.count,1);
    exceptionResults.push(result.rows[0]);
  }
  assert.ok(exceptionResults.every(row=>row.adjustment&&row.orderNumber==="E01-11-2025-0004"&&!row.orderId));
  assert.equal(cents(exceptionResults.reduce((sum,row)=>sum+row.amount,0)),-416760);
  const all=await json(endpoint+"?"+params);
  const next=await json(endpoint+"?"+params+"&page=2");
  assert.equal(new Set([...all.rows,...next.rows].map(row=>row.key)).size,20);
  const historical=all.rows.find(row=>row.historical&&row.document&&!row.orderId);
  assert.ok(historical);
  const token=historical.client?.match(/[a-z]{4,}/i)?.[0]?.toLowerCase();
  const vowels={a:"á",e:"é",i:"í",o:"ó",u:"ú"};
  if(token){
    const accented=token.slice(0,7).replace(/[aeiou]/,letter=>vowels[letter]);
    assert.ok((await json(endpoint+"?"+params+"&search="+encodeURIComponent(accented))).count>0);
  }
  const historicLines=await json(endpoint+"?"+params+"&documentKey="+historical.key);
  assert.equal(cents(historicLines.reduce((sum,line)=>sum+line.amount,0)),cents(historical.amount));
  const outside=await page.request.get(endpoint+"?"+params+"&start=2026-10-31");
  assert.equal(outside.status(),400);

  await page.goto("/");
  await page.getByRole("button",{name:"Seguimiento mensual",exact:true}).click();
  await page.getByRole("combobox",{name:"Año",exact:true}).selectOption("2026");
  await page.getByRole("combobox",{name:"Mes",exact:true}).selectOption("11");
  const nov=await json("/api/reports/sales-tracking?year=2026&month=11&cutoff=2026-11-30");
  const sellerIndex=nov.rows.findIndex(row=>row.code.startsWith("USER:")&&row.actualToDate!==0);
  assert.ok(sellerIndex>=0);
  const amounts=page.locator(".st-matrix tr.actualToDate td");
  await amounts.nth(sellerIndex).getByRole("button").click();
  await page.getByRole("dialog",{name:/Detalle de ventas/}).locator("tbody tr").first().waitFor();
  assert.equal(await page.getByRole("dialog",{name:/Detalle de ventas/}).locator("thead th").count(),5);
  await page.keyboard.press("Escape");
  for(const [index,row] of nov.rows.entries()){
    if(!["BRAND:AUTOSERVICIOS","BRAND:OFICINA","BRAND:ALIMENTOS","BRAND:LIMPIEZA","BRAND:OTROS"].includes(row.code))continue;
    const button=amounts.nth(index).getByRole("button");
    if(!await button.count())continue;
    await button.click();
    const grouped=page.getByRole("dialog",{name:/Detalle de ventas/});
    await grouped.getByRole("columnheader",{name:"Vendedor"}).waitFor();
    await page.keyboard.press("Escape");
    await grouped.waitFor({state:"hidden"});
  }
  const total=amounts.last().getByRole("button");
  await total.click();
  const dialog=page.getByRole("dialog",{name:/Detalle de ventas/});
  await dialog.locator("tbody tr").first().waitFor();
  assert.equal(await dialog.locator("thead th").count(),6);
  assert.equal(await dialog.locator("tbody tr").count(),10);
  const search=dialog.getByRole("searchbox");
  await search.fill(historical.document.toLowerCase());
  await dialog.getByText(/Subtotal filtrado/).waitFor();
  assert.equal(await dialog.getByRole("button",{name:historical.document,exact:true}).count(),0);
  await dialog.getByRole("link",{name:historical.orderNumber,exact:true}).first().click();
  const lines=page.getByRole("dialog",{name:historical.orderNumber,exact:true});
  await lines.getByRole("columnheader",{name:"Producto"}).waitFor();
  await page.keyboard.press("Escape");
  await lines.waitFor({state:"hidden"});
  assert.ok(await dialog.isVisible());
  assert.equal(await search.inputValue(),historical.document.toLowerCase());
  await dialog.getByRole("button",{name:"Limpiar filtros"}).click();
  await dialog.getByRole("button",{name:"Importe neto (S/)",exact:true}).click();
  await dialog.locator('th[aria-sort=descending]').filter({hasText:"Importe neto"}).waitFor();
  await dialog.getByRole("button",{name:"Página 2",exact:true}).click();
  await dialog.getByText(/Mostrando 11–20/).waitFor();
  const size=dialog.getByRole("combobox",{name:"Registros por página"});
  await size.click();
  await dialog.getByRole("option",{name:"25",exact:true}).click();
  await dialog.getByText(/Mostrando 1–25/).waitFor();
  assert.equal(await dialog.locator("tbody tr").count(),25);
  await size.click();
  await dialog.getByRole("option",{name:"10",exact:true}).click();
  await dialog.getByText(/Mostrando 1–10/).waitFor();
  await dialog.locator(".sd-range-trigger").click();
  await dialog.getByLabel("Desde",{exact:true}).fill("31/10/2026");
  await dialog.getByRole("alert").filter({hasText:/Usa una fecha entre/}).waitFor();
  await dialog.getByRole("button",{name:"Calendario desde"}).click();
  const calendar=dialog.getByRole("group",{name:"Calendario de fechas de venta"});
  await calendar.getByRole("button",{name:"10/11/2026",exact:true}).click();
  await dialog.getByText(/Subtotal filtrado/).waitFor();
  await dialog.getByRole("button",{name:"Listo",exact:true}).click();
  const download=page.waitForEvent("download");
  await dialog.getByRole("button",{name:"Exportar a Excel"}).click();
  assert.match((await download).suggestedFilename(),/2026-11-10-2026-11-30\.xlsx$/);
  await dialog.getByRole("button",{name:"Limpiar filtros"}).click();

  await dialog.getByText("Actualizando documentos…",{exact:true}).waitFor({state:"hidden"});
  for(const theme of ["light","dark"]){
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
    for(const width of [1440,820,390]){
      await page.setViewportSize({width,height:850});
      assert.ok(await dialog.evaluate(element=>element.scrollWidth===element.clientWidth));
      assert.ok(await dialog.locator(".sd-footer").isVisible());
      if(process.env.AIRY_TEST_SCREENSHOTS)
        await dialog.screenshot({path:path.join(process.env.AIRY_TEST_SCREENSHOTS,`airy-ventas-${theme}-${width}.png`)});
    }
  }
  const [order]=await json("/api/workflow/orders");
  if(order){
    // The local historical lots have no delivered order linked. Exercise the real route with an existing order.
    await page.route("**"+endpoint+"?*",route=>route.fulfill({json:{
      rows:[{...historical,document:null,historical:false,orderId:order.id,orderNumber:order.number}],
      count:1,amount:historical.amount,totalCount:all.totalCount,total:all.total,
    }}));
    await search.fill(order.number);
    const popup=page.waitForEvent("popup");
    await dialog.getByRole("link",{name:`Abrir orden ${order.number} en otra pestaña`}).click();
    const orderPage=await popup;
    await orderPage.getByRole("heading",{name:order.number,exact:true}).waitFor();
    await orderPage.close();
    assert.ok(await dialog.isVisible());
    assert.equal(await search.inputValue(),order.number);
    console.log("Chrome: ruta de la orden existente comprobada con un vínculo simulado y regreso al mismo modal.");
  }
  console.log("Chrome: documentos agrupados, búsqueda, fechas, ordenamiento, paginación, Excel, detalle y restauración del modal.");
}finally{await browser.close();}
