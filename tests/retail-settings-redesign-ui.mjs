import assert from "node:assert/strict";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const user=process.env.AIRY_TEST_USER;
const password=process.env.AIRY_TEST_PASSWORD;
const marker=process.env.AIRY_RETAIL_TEST_MARKER;
assert.ok(user&&password&&process.env.AIRY_RETAIL_TEST_WORKBOOK&&/^QA-RETAIL-UI-\d+$/.test(marker??""));
const browser=await playwright.chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const prefix="/api/retail-import";
try{
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:920}});
  page.setDefaultTimeout(14000);
  assert.equal((await page.request.post("/api/auth/login",{data:{userName:user,password}})).status(),200);
  async function json(url){const result=await page.request.get(url);assert.ok(result.ok(),url+" "+result.status());return result.json();}
  async function open(){
    await page.goto("/");
    await page.locator('button[title*="Configur"],button[aria-label*="Configur"]').first().click();
    await page.getByRole("button",{name:/Parámetros generales/}).first().click();
    await page.getByRole("heading",{name:"Configuración Retail"}).waitFor();
  }
  await open();
  const formats=await json(prefix+"/formats");
  assert.ok(formats.length>0);
  const section=page.locator(".rs");
  const start=()=>section.getByRole("button",{name:"Nuevo formato",exact:true}).click();
  await start();
  let modal=page.getByRole("dialog",{name:"Nuevo formato"});
  if(process.env.AIRY_TEST_SCREENSHOTS){
    for(const theme of ["light","dark"])for(const width of [1440,820,390]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
      assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await modal.screenshot({path:path.join(process.env.AIRY_TEST_SCREENSHOTS,`asistente-retail-${theme}-${width}.png`)});
    }
    await page.setViewportSize({width:1440,height:920});
  }
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByText("Completa el nombre del formato.").waitFor();
  await modal.getByLabel("Nombre del formato").fill(marker);
  await modal.getByRole("combobox",{name:"Cadena comercial"}).click();
  await modal.getByRole("option",{name:"Agregar otra cadena",exact:true}).click();
  await modal.getByLabel("Nombre de la cadena").fill("QA Retail");
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByText("Selecciona un archivo Excel para continuar.",{exact:true}).waitFor();
  await modal.getByLabel("Seleccionar Excel de ejemplo").setInputFiles(process.env.AIRY_RETAIL_TEST_WORKBOOK);
  await modal.getByText("Archivo analizado",{exact:true}).waitFor();
  await modal.getByRole("button",{name:"Anterior"}).click();
  assert.equal(await modal.getByLabel("Nombre del formato").inputValue(),marker);
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByText(process.env.AIRY_RETAIL_TEST_WORKBOOK.split(/[\\/]/).at(-1),{exact:true}).waitFor();
  const quantityUnit=modal.getByRole("combobox",{name:"¿Cómo están expresadas las cantidades del Excel?"});
  if(await quantityUnit.count()){
    await quantityUnit.click();
    await modal.getByRole("option",{name:"Unidades",exact:true}).click();
  }
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByText(/1 órdenes y 1 líneas/).waitFor();
  const simulateFailure=route=>route.abort("internetdisconnected");
  const save=modal.getByRole("button",{name:"Guardar formato"});
  await page.route("**/api/retail-import/formats",simulateFailure);
  await save.click();
  await modal.getByRole("alert").filter({hasText:"No hay conexión"}).waitFor();
  await page.unroute("**/api/retail-import/formats",simulateFailure);
  await save.click();
  await modal.waitFor({state:"hidden"});
  const format=(await json(prefix+"/formats")).find(row=>row.name===marker);
  assert.ok(format);
  await section.getByRole("searchbox",{name:"Buscar formatos"}).fill("qá retail");
  await section.getByRole("cell",{name:marker,exact:true}).waitFor();
  await section.getByRole("button",{name:`Más acciones para ${marker}`}).click();
  await section.getByRole("button",{name:"Desactivar",exact:true}).click();
  await page.getByRole("dialog",{name:"Desactivar formato"}).getByRole("button",{name:"Confirmar"}).click();
  const row=section.getByRole("row").filter({hasText:marker});
  await row.getByText("Inactivo",{exact:true}).waitFor();
  await row.getByRole("button",{name:`Más acciones para ${marker}`}).click();
  await section.getByRole("button",{name:"Activar",exact:true}).click();
  await page.getByRole("dialog",{name:"Activar formato"}).getByRole("button",{name:"Confirmar"}).click();
  await row.getByText("Activo",{exact:true}).waitFor();
  await row.getByRole("button",{name:`Editar ${marker}`}).click();
  modal=page.getByRole("dialog",{name:"Editar formato"});
  await modal.getByRole("checkbox",{name:/El precio incluye IGV/}).uncheck();
  for(let index=0;index<2;index++)await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByRole("button",{name:"Guardar formato"}).click();
  await modal.waitFor({state:"hidden"});
  assert.equal((await json(prefix+"/formats")).find(row=>row.id===format.id).priceIncludesTax,false);
  await open();
  await section.getByRole("cell",{name:marker,exact:true}).waitFor();
  const productRows=(await json("/api/products?q=VINO")).filter(row=>Number(row.stockUnits)>0);
  assert.ok(productRows.length>=2);
  await section.getByRole("button",{name:/Equivalencias de productos/}).click();
  for(const product of productRows.slice(0,2)){
    await section.getByRole("button",{name:"Nueva equivalencia"}).click();
    modal=page.getByRole("dialog",{name:"Nuevo vínculo de producto"});
    await modal.getByRole("combobox",{name:/Cadena \/ formato/}).fill(marker);
    await modal.getByRole("option",{name:new RegExp(marker)}).click();
    await modal.getByLabel("Código Retail",{exact:true}).fill(marker);
    await modal.getByLabel(/Código de producto LC/).fill(product.code);
    await modal.getByRole("button",{name:"Guardar asociación"}).click();
    await modal.waitFor({state:"hidden"});
  }
  assert.equal((await json(prefix+`/mappings/products?formatId=${format.id}`)).length,2);
  await section.getByRole("searchbox",{name:"Buscar asociaciones"}).fill(marker);
  await section.getByText("Mostrando 1–2 de 2 registros").waitFor();
  await section.getByRole("button",{name:`Editar ${marker}`,exact:true}).first().click();
  modal=page.getByRole("dialog",{name:"Editar vínculo de producto"});
  await modal.getByLabel("Presentación",{exact:true}).fill("Caja QA");
  await modal.getByRole("button",{name:"Guardar asociación"}).click();
  await modal.waitFor({state:"hidden"});
  await section.getByText("Caja QA",{exact:true}).waitFor();
  await section.getByRole("button",{name:/Clientes y locales/}).click();
  await section.getByRole("button",{name:"Nuevo destino"}).click();
  modal=page.getByRole("dialog",{name:"Nuevo destino"});
  await modal.getByRole("combobox",{name:/Cadena \/ formato/}).fill(marker);
  await modal.getByRole("option",{name:new RegExp(marker)}).click();
  const sellers=await json("/api/sellers?q=E0");
  assert.ok(sellers.length);
  await modal.getByLabel(/Cliente externo/).fill("QA Retail");
  await modal.getByLabel("Código de destino",{exact:true}).fill(marker);
  await modal.getByRole("combobox",{name:/Cliente interno/}).fill("CENCOSUD");
  await modal.getByRole("option").first().click();
  await modal.getByLabel(/Código comercial/).fill(sellers[0].code);
  await modal.getByRole("button",{name:"Guardar asociación"}).click();
  await modal.waitFor({state:"hidden"});
  const locations=await json(prefix+`/mappings/locations?formatId=${format.id}`);
  assert.equal(locations.length,1);
  await section.getByRole("searchbox",{name:"Buscar asociaciones"}).fill(marker);
  await section.getByRole("button",{name:`Editar ${marker}`,exact:true}).click();
  modal=page.getByRole("dialog",{name:"Editar destino"});
  await modal.getByLabel("Dirección de entrega",{exact:true}).fill("Dirección de prueba");
  await modal.getByRole("button",{name:"Guardar asociación"}).click();
  await modal.waitFor({state:"hidden"});
  assert.equal((await json(prefix+`/mappings/locations?formatId=${format.id}`))[0].deliveryAddress,"Dirección de prueba");
  const response=await page.request.post(prefix+"/mappings/locations",{data:{...locations[0],sellerCode:sellers[0].code}});
  assert.equal(response.status(),409);
  const capture=process.env.AIRY_TEST_SCREENSHOTS;
  if(capture)for(const theme of ["light","dark"])for(const width of [1440,820,390]){
    await page.setViewportSize({width,height:920});
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
    for(const [index,label] of ["Formatos de órdenes","Equivalencias de productos","Clientes y locales"].entries()){
      await section.getByRole("button",{name:new RegExp(label)}).click();
      await section.locator(".rs-card[aria-busy=false]").waitFor();
      assert.ok(await section.evaluate(element=>element.scrollWidth<=element.clientWidth+1));
      await page.screenshot({path:path.join(capture,`retail-${index}-${theme}-${width}.png`)});
    }
  }
  if(process.env.AIRY_RETAIL_TEST_WORKBOOK){
    await page.setViewportSize({width:1440,height:920});
    await page.getByRole("button",{name:/Órdenes de pedido/}).first().click();
    await page.getByRole("button",{name:/Importar pedido/}).click();
    await page.locator('input[type="file"][multiple]').setInputFiles(process.env.AIRY_RETAIL_TEST_WORKBOOK);
    await page.getByRole("button",{name:/Comprobar formatos/}).click();
    await page.getByText("Formato detectado",{exact:true}).waitFor();
    await page.getByRole("button",{name:/Detectar órdenes/}).click();
    await page.getByRole("button",{name:"Revisar",exact:true}).click();
    const allocation=page.locator(".retail-allocation");
    for(const [index,product] of productRows.slice(0,2).entries()){
      await allocation.locator("select").selectOption(product.code);
      await allocation.locator(".retail-allocation-list > div").nth(index).getByLabel(product.pack===1?"Cajas":"Unidades",{exact:true}).fill("1");
    }
    const assigned=page.waitForResponse(response=>response.url().endsWith("/allocations")&&response.request().method()==="PUT");
    await allocation.getByRole("button",{name:"Guardar distribución"}).click();
    const assignment=await assigned;
    assert.equal(assignment.status(),200);
    assert.equal((await assignment.json()).assignedQuantity,2);
    console.log("Chrome: Excel sintético leído, importado y distribuido entre dos códigos. No se generaron borradores ni pedidos.");
  }
  console.log("Chrome: formato creado, editado y persistido, activación, recuperación de conexión, equivalencias múltiples, destinos y duplicado.");
}finally{await browser.close();}
