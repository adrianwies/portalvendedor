import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const year=Number(process.env.AIRY_AUTOSAVE_TEST_YEAR);
const month=Number(process.env.AIRY_AUTOSAVE_TEST_MONTH);
assert.ok(year&&month,"Se requiere un periodo de prueba vacío.");
const endpoint="/api/reports/sales-tracking/entries";
const credentials={userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD};
const browser=await playwright.chromium.launch({executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const writer=await playwright.request.newContext({baseURL:"http://127.0.0.1:5183"});
let release;
try {
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:1000}});
  for(const api of [page.request,writer])assert.equal((await api.post("/api/auth/login",{data:credentials})).status(),200);
  const reportPath=`/api/reports/sales-tracking?year=${year}&month=${month}`;
  const before=await writer.get(reportPath);
  assert.ok(before.ok());
  const original=await before.json();
  assert.equal(original.period.exists,false,"Usa un periodo sin datos operativos.");
  const seller=original.rows.find(row=>row.code.startsWith("USER:")&&!row.issue);
  assert.ok(seller);

  const batches=[];
  let reads=0,holdNext=true,failNext=false;
  const firstSent=new Promise(resolve=>{release={arrived:resolve};});
  const firstResponse=new Promise(resolve=>{release.send=resolve;});
  page.on("request",request=>{
    if(request.method()==="GET"&&request.url().includes("/api/reports/sales-tracking?"))reads++;
  });
  await page.route(`**${endpoint}`,async route=>{
    batches.push(route.request().postDataJSON());
    if(failNext){failNext=false;await route.abort("internetdisconnected");return;}
    if(holdNext){
      holdNext=false;
      const response=await route.fetch();
      release.arrived();
      await firstResponse;
      await route.fulfill({response});
    }else await route.continue();
  });
  const waitStatus=text=>page.locator(".st-save-state [role=status]").filter({hasText:text}).waitFor();
  await page.goto("/");
  await page.getByRole("button",{name:"Seguimiento mensual",exact:true}).click();
  await page.getByRole("combobox",{name:"Año",exact:true}).selectOption(String(year));
  await page.getByRole("combobox",{name:"Mes",exact:true}).selectOption(String(month));
  await waitStatus("Todos los cambios guardados");
  const activeReads=reads;
  const operational=page.locator(".st-matrix").first();
  const input=field=>operational.getByRole("textbox",{name:`${field} · ${seller.name}`,exact:true});
  const quota=input("CUOTA"), confirmed=input("CONFIRMADO"), opportunity=input("OPORTUNIDAD");
  assert.equal(await quota.inputValue(),"");
  assert.equal(await quota.getAttribute("placeholder"),"0");
  await quota.click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await quota.evaluate(element=>element===document.activeElement));
  await page.waitForTimeout(900);
  assert.equal(batches.length,0,"El foco no debe guardar ni crear registros.");

  await quota.fill("1000");
  await confirmed.fill("750");
  await waitStatus("Cambios pendientes");
  await operational.locator("tr.projected td").last().getByText("750",{exact:true}).waitFor();
  await operational.locator("tr.projectedVsQuota td").last().getByText("-25%",{exact:true}).waitFor();
  await firstSent;
  assert.equal(batches[0].changes.length,2);
  await confirmed.fill("800");
  release.send();
  await waitStatus("Todos los cambios guardados");
  assert.equal(batches.length,2);
  assert.deepEqual(batches[1].changes,[{code:seller.code,field:"confirmed",value:800,expected:750}]);
  assert.equal(await confirmed.inputValue(),"800");
  assert.ok(await confirmed.evaluate(element=>element===document.activeElement));
  assert.equal(await quota.inputValue(),new Intl.NumberFormat("es-PE").format(1000));
  await confirmed.blur();
  await confirmed.click();
  assert.deepEqual(await confirmed.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,3]);

  failNext=true;
  await opportunity.fill("75.25");
  await waitStatus("Error al guardar");
  const dialog=page.waitForEvent("dialog");
  const leave=page.locator(".bi-tabs button:not(.active):not(.bi-collapse)").first().click();
  const warning=await dialog;
  assert.match(warning.message(),/importes sin guardar/);
  await warning.dismiss();
  await leave;
  await page.getByRole("button",{name:"Reintentar",exact:true}).click();
  await waitStatus("Todos los cambios guardados");
  assert.equal(await opportunity.inputValue(),"75.25");

  const concurrent=await writer.patch(endpoint,{data:{year,month,cutoffDate:batches[0].cutoffDate,
    changes:[{code:seller.code,field:"confirmed",expected:800,value:810}]}});
  assert.equal(concurrent.status(),200);
  await confirmed.fill("900");
  await waitStatus("Error al guardar");
  const checked=await (await writer.get(reportPath)).json();
  assert.equal(checked.rows.find(row=>row.code===seller.code).confirmed,810);
  await page.getByRole("button",{name:"Usar el del servidor",exact:true}).click();
  await waitStatus("Todos los cambios guardados");
  assert.equal(await confirmed.inputValue(),"810");

  const beforeInvalid=batches.length;
  await confirmed.fill("-15");
  await operational.getByText(/Ingresa un importe positivo/).waitFor();
  assert.equal(await confirmed.getAttribute("aria-invalid"),"true");
  await page.waitForTimeout(900);
  assert.equal(batches.length,beforeInvalid);
  await confirmed.fill("");
  await waitStatus("Todos los cambios guardados");
  assert.equal((await (await writer.get(reportPath)).json()).rows.find(row=>row.code===seller.code).confirmed,0);
  assert.equal(reads,activeReads,"Guardar no debe recargar la tabla.");
  console.log("OK: debounce, cálculos locales, teclado, foco, reintento, conflicto, cero y guardado sin recargas.");
} finally {
  release?.send();
  await writer.dispose();
  await browser.close();
}
