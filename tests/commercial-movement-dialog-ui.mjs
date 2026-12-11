import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const browser=await playwright.chromium.launch({
  executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try{
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:900}});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto("/");
  const login=await page.request.post("/api/auth/login",{data:{userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD}});
  assert.equal(login.status(),200);
  await page.reload();
  await page.getByRole("button",{name:"Seguimiento mensual",exact:true}).click();
  await page.getByRole("combobox",{name:"Año",exact:true}).selectOption("2025");
  await page.getByRole("combobox",{name:"Mes",exact:true}).selectOption("11");
  await page.getByLabel("Fecha de corte",{exact:true}).evaluate(input=>{
    if(input.value!=="2025-11-30")throw Error("El corte no corresponde a noviembre.");
  });
  const movementRoute="**/api/reports/commercial-sales-documents?*";
  assert.equal(await page.getByRole("button",{name:"Conciliación de ventas",exact:true}).count(),0);
  assert.equal((await page.request.get("/api/commercial-portfolio/reconciliation-template")).status(),404);
  assert.equal((await page.request.post("/api/commercial-portfolio/reconcile")).status(),404);
  const total=page.locator(".st-matrix tr.actualToDate").locator("td").last().getByRole("button");
  const dialog=page.getByRole("dialog");
  await page.route(movementRoute,route=>route.fulfill({status:500,json:{message:"Fallo de prueba"}}));
  await total.click();
  await dialog.getByRole("alert").getByText(/No pudimos cargar los documentos/).waitFor();
  await page.unroute(movementRoute);
  await dialog.getByRole("button",{name:"Reintentar"}).click();
  await dialog.getByRole("columnheader",{name:"Documento",exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Cerrar ventana"}).click();
  await dialog.waitFor({state:"hidden"});
  const food=page.getByRole("switch",{name:"Alimentos"});
  const filtered=page.waitForResponse(r=>r.url().includes("/api/reports/sales-tracking?")&&r.url().includes("includeAlimentos=false")&&r.ok());
  await food.click();
  const report=await (await filtered).json();
  const movement=page.waitForResponse(r=>r.url().includes("/api/reports/commercial-sales-documents?")&&r.ok());
  await total.click();
  const detail=await (await movement).json();
  assert.equal(Math.round(detail.amount*100),Math.round(report.totals.actualToDate*100));
  assert.ok(detail.rows.length<=10);
  await dialog.getByRole("heading",{name:/Detalle de ventas.*Total de ventas/}).waitFor();
  await dialog.getByRole("columnheader",{name:"Vendedor",exact:true}).waitFor();
  assert.equal(await dialog.getByRole("columnheader",{name:"Documento",exact:true}).evaluate(node=>getComputedStyle(node).position),"sticky");
  const download=page.waitForEvent("download");
  await dialog.getByRole("button",{name:"Exportar a Excel"}).click();
  assert.match((await download).suggestedFilename(),/\.xlsx$/);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.documentElement.dataset.theme="dark");
  const rect=await dialog.boundingBox();
  assert.ok(rect.width<=390&&rect.height<=844);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.equal(await food.isChecked(),false);
  await total.evaluate(button=>{if(button!==document.activeElement)throw Error("No se restauró el foco en el total.");});
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("OK: sin acceso a conciliación, error y reintento del detalle, total filtrado, Excel, cabecera fija, móvil oscuro y Escape.");
}finally{await browser.close();}
