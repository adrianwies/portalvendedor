import assert from "node:assert/strict";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const browser=await playwright.chromium.launch({executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe"});
try {
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:900}});
  const endpoint="/api/reports/sales-tracking/groups";
  assert.equal((await page.request.get(endpoint)).status(),401);
  assert.equal((await page.request.post("/api/auth/login",{data:{
    userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD,
  }})).status(),200);
  const catalog=await (await page.request.get(endpoint)).json();
  const retail=catalog.groups.find(group=>group.name==="RETAIL");
  const office=catalog.groups.find(group=>group.name==="OFICINA");
  const seller=catalog.groups.find(group=>!group.channel&&catalog.codes.some(code=>code.groupId===group.id));
  assert.ok(retail&&office&&seller);

  await page.goto("/");
  await page.getByRole("button",{name:"Seguimiento mensual",exact:true}).click();
  const trigger=page.getByRole("button",{name:"Gestionar códigos de venta"});
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Gestionar códigos de venta"});
  const available=dialog.getByRole("region",{name:/Catálogo de códigos/});
  const assigned=dialog.getByRole("region",{name:/Códigos asignados a/});
  const save=dialog.getByRole("button",{name:"Guardar cambios",exact:true});
  const searchAvailable=dialog.getByRole("searchbox",{name:"Buscar en el catálogo"});
  const searchAssigned=dialog.getByRole("searchbox",{name:"Buscar en códigos asignados"});
  const confirm=async (button,text,accept=true)=>{
    const next=page.waitForEvent("dialog");
    const clicking=button.click();
    const message=await next;
    const content=message.message();
    await (accept?message.accept():message.dismiss());
    await clicking;
    assert.match(content,text);
  };
  const choose=async (field,name)=>{
    await field.click();
    await field.fill(name);
    await dialog.getByRole("option",{name:new RegExp("^"+name,"i")}).first().waitFor();
    await field.press("Enter");
    assert.equal(await field.getAttribute("aria-expanded"),"false");
  };

  await dialog.getByText("Selecciona un vendedor o canal para gestionar sus códigos.").waitFor();
  assert.ok(await save.isDisabled());
  const sellerInput=dialog.getByRole("combobox",{name:"Vendedor",exact:true});
  await sellerInput.click();
  await sellerInput.fill("ZZZ-SIN-VENDEDOR");
  await dialog.getByText("No se encontraron vendedores").waitFor();
  await sellerInput.press("Escape");
  assert.ok(await dialog.isVisible());
  await choose(sellerInput,seller.name);
  await sellerInput.press("ArrowDown");
  await dialog.locator('[role=option][aria-selected=true]').waitFor();
  await sellerInput.press("ArrowDown");
  assert.ok(await sellerInput.getAttribute("aria-activedescendant"));
  await sellerInput.press("Escape");
  await searchAvailable.fill("ZZZ-CODIGO-INEXISTENTE");
  await available.getByText("No hay códigos que coincidan con la búsqueda.").waitFor();
  await available.getByRole("button",{name:"Limpiar filtro"}).click();
  await available.getByRole("checkbox",{name:"Solo códigos sin asignar"}).check();
  assert.ok(await dialog.getByRole("button",{name:"Asignar",exact:true}).isDisabled());
  await dialog.getByRole("checkbox",{name:"Solo códigos sin asignar"}).uncheck();
  if(process.env.AIRY_TEST_SCREENSHOTS)await dialog.screenshot({path:path.join(process.env.AIRY_TEST_SCREENSHOTS,"airy-codigos-vendedores.png")});

  await dialog.getByRole("button",{name:"Canales comerciales"}).click();
  const channel=dialog.getByRole("combobox",{name:"Canal comercial"});
  await choose(channel,"RETAIL");
  await dialog.getByText(/contabilizan únicamente las ventas de LICORES/).waitFor();
  await assigned.getByRole("checkbox",{name:/Seleccionar esta página/}).check();
  await confirm(dialog.getByRole("button",{name:"Retirar",exact:true}),/RETAIL/,false);
  assert.ok(await save.isDisabled());
  await assigned.getByRole("checkbox",{name:/Seleccionar esta página/}).uncheck();
  await searchAssigned.fill("  céncosud  46 ");
  const code=assigned.getByRole("checkbox",{name:/^E46 —/});
  await code.check();
  await searchAssigned.fill("ZZZ-SIN-CODIGO");
  await assigned.getByText("0 resultados · 1 seleccionados").waitFor();
  await assigned.getByRole("button",{name:"Limpiar búsqueda: Buscar en códigos asignados"}).click();
  await searchAssigned.fill("46");
  assert.ok(await code.isChecked());
  await dialog.getByRole("button",{name:"Mover a",exact:true}).click();
  await choose(dialog.getByRole("combobox",{name:"Destino del movimiento"}),"OFICINA");
  await confirm(dialog.getByRole("button",{name:"Revisar movimiento"}),/OFICINA[\s\S]*RETAIL: E46/);
  await dialog.getByText("0 por asignar · 0 por retirar · 1 por mover").waitFor();
  await confirm(dialog.getByRole("button",{name:"Cancelar",exact:true}),/sin guardar/,false);
  await choose(channel,"OFICINA");
  await dialog.getByText(/independientemente de la categoría del producto/).waitFor();
  await searchAssigned.fill("E46");
  await assigned.getByText("Pendiente", {exact:true}).waitFor();

  await page.route("**"+endpoint, async route=>{
    if(route.request().method()!=="PUT") return route.continue();
    assert.deepEqual(route.request().postDataJSON(),[{code:"E46",previousGroupId:retail.id,groupId:office.id}]);
    await route.fulfill({status:503,json:{message:"Error simulado"}});
  });
  await save.click();
  await dialog.getByRole("alert").filter({hasText:"Tus cambios siguen pendientes"}).waitFor();
  assert.ok(await dialog.getByRole("button",{name:"Reintentar guardado"}).isEnabled());
  await page.unroute("**"+endpoint);
  await confirm(dialog.getByRole("button",{name:"Cancelar",exact:true}),/sin guardar/);
  await dialog.waitFor({state:"hidden"});
  assert.ok(await trigger.evaluate(element=>element===document.activeElement));
  assert.equal((await page.request.put(endpoint,{data:[{code:"E46",previousGroupId:-1,groupId:null}]})).status(),409);

  const fixture=process.env.AIRY_TEST_SALE_CODE;
  if(fixture){
    await trigger.click();
    await dialog.getByRole("button",{name:"Canales comerciales"}).click();
    await choose(channel,"RETAIL");
    await searchAvailable.fill(fixture);
    await available.getByRole("checkbox",{name:new RegExp("^"+fixture+" —")}).check();
    await dialog.getByRole("button",{name:"Asignar",exact:true}).click();
    await save.click();
    await dialog.waitFor({state:"hidden"});
    let updated=await (await page.request.get(endpoint)).json();
    assert.equal(updated.codes.find(code=>code.code===fixture).groupId,retail.id);
    await trigger.click();
    await dialog.getByRole("button",{name:"Canales comerciales"}).click();
    await choose(channel,"RETAIL");
    await searchAssigned.fill(fixture);
    await assigned.getByRole("checkbox",{name:new RegExp("^"+fixture+" —")}).check();
    await dialog.getByRole("button",{name:"Mover a",exact:true}).click();
    await choose(dialog.getByRole("combobox",{name:"Destino del movimiento"}),"OFICINA");
    await confirm(dialog.getByRole("button",{name:"Revisar movimiento"}),/OFICINA[^]*RETAIL/);
    await save.click();
    await dialog.waitFor({state:"hidden"});
    updated=await (await page.request.get(endpoint)).json();
    assert.equal(updated.codes.find(code=>code.code===fixture).groupId,office.id);
    await trigger.click();
    await dialog.getByRole("button",{name:"Canales comerciales"}).click();
    await choose(channel,"OFICINA");
    await searchAssigned.fill(fixture);
    await assigned.getByRole("checkbox",{name:new RegExp("^"+fixture+" —")}).check();
    await confirm(dialog.getByRole("button",{name:"Retirar",exact:true}),/OFICINA/);
    await save.click();
    await dialog.waitFor({state:"hidden"});
    updated=await (await page.request.get(endpoint)).json();
    assert.equal(updated.codes.find(code=>code.code===fixture).groupId,null);
    console.log("Chrome: asignación, traslado y retiro guardados y verificados con código temporal.");
  }

  await page.setViewportSize({width:390,height:740});
  await page.evaluate(()=>{document.documentElement.dataset.theme="dark";document.documentElement.style.colorScheme="dark";});
  await trigger.click();
  await dialog.getByRole("button",{name:"Canales comerciales"}).click();
  await choose(channel,"RETAIL");
  for(const width of [820,390]){
    await page.setViewportSize({width,height:740});
    assert.ok(await dialog.getByRole("button",{name:"Cancelar",exact:true}).isVisible());
    assert.ok(await dialog.evaluate(element=>element.scrollWidth===element.clientWidth));
    await channel.click();
    const popup=await dialog.locator(".search-combobox-menu").boundingBox();
    const box=await dialog.boundingBox();
    assert.ok(popup&&box&&popup.y>=box.y&&popup.y+popup.height<=box.y+box.height+1);
    await channel.press("Escape");
  }
  if(process.env.AIRY_TEST_SCREENSHOTS)await dialog.screenshot({path:path.join(process.env.AIRY_TEST_SCREENSHOTS,"airy-codigos-canales-oscuro.png")});
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.equal((await (await page.request.get(endpoint)).json()).codes.find(code=>code.code==="E46").groupId,retail.id);
  console.log("Chrome: búsqueda, selección, movimiento, descarte, conflicto, recuperación ante error y diseño móvil oscuro.");
} finally {
  await browser.close();
}
