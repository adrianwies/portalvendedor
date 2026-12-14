import assert from "node:assert/strict";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const {AIRY_TEST_USER:user,AIRY_TEST_PASSWORD:password,AIRY_MAKRO_TEST_WORKBOOK:workbook,AIRY_TEST_SCREENSHOTS:captures,AIRY_FORMAT_TEST_MARKER:marker}=process.env;
assert.ok(user&&password&&workbook,"Configura las credenciales locales y el Excel de prueba de Makro.");
const browser=await playwright.chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
try{
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1536,height:1024}});
  page.setDefaultTimeout(15000);
  assert.equal((await page.request.post("/api/auth/login",{data:{userName:user,password}})).status(),200);
  const history="/api/retail-import/history";
  const before=await (await page.request.get(history)).json();
  await page.goto("/");
  await page.locator('button[title*="Configur"],button[aria-label*="Configur"]').first().click();
  await page.getByRole("button",{name:/Parámetros generales/}).first().click();
  await page.getByRole("button",{name:"Nuevo formato"}).click();
  const modal=page.getByRole("dialog",{name:"Nuevo formato"});
  await modal.getByRole("combobox",{name:"Cadena comercial"}).click();
  await modal.getByRole("option",{name:"Agregar otra cadena",exact:true}).click();
  await modal.getByRole("textbox",{name:"Nombre de la cadena"}).fill(marker?"Makro QA":"Makro");
  if(marker)await modal.getByLabel("Nombre del formato").fill(marker);
  await modal.getByRole("checkbox",{name:/El precio incluye IGV/}).uncheck();
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByLabel("Seleccionar Excel de ejemplo").setInputFiles({name:"invalido.txt",mimeType:"text/plain",buffer:Buffer.from("no Excel")});
  await modal.getByText(/Selecciona un archivo Excel válido/).waitFor();
  await modal.getByLabel("Reemplazar",{exact:true}).setInputFiles(workbook);
  await modal.getByText("Archivo analizado",{exact:true}).waitFor();
  const metrics=modal.locator(".rs-analysis-metrics");
  await metrics.getByText("Estructura válida",{exact:true}).waitFor();
  for(const [index,value] of [3,5,13].entries())assert.equal(await metrics.locator("strong").nth(index).innerText(),String(value));
  assert.equal(await modal.locator(".rs-analysis-preview").isVisible(),false);
  assert.equal(await modal.getByLabel("Texto distintivo del formato").count(),0);
  await modal.getByText("Ver archivo de ejemplo",{exact:true}).click();
  assert.equal(await modal.locator(".rs-analysis-preview tbody tr").count(),5);
  await modal.getByText("Ver archivo de ejemplo",{exact:true}).click();
  assert.equal(await modal.getByRole("combobox",{name:"Columna para Número de orden de compra",exact:true}).inputValue(),"Referencia de abastecimiento");
  assert.equal(await modal.getByRole("combobox",{name:"Columna para Cantidad solicitada",exact:true}).inputValue(),"Volumen requerido");
  assert.equal(await modal.getByRole("combobox",{name:"Columna para Código de producto Retail",exact:true}).inputValue(),"Artículo MK");
  assert.ok(await modal.getByRole("radio",{name:"Unidades",exact:true}).isChecked());
  await modal.getByRole("radio",{name:"Cajas",exact:true}).check();
  assert.ok(await modal.getByRole("radio",{name:"Cajas",exact:true}).isChecked());
  await modal.getByRole("radio",{name:"Según el Excel",exact:true}).check();
  await modal.getByRole("combobox",{name:"Columna de unidad de medida"}).waitFor();
  assert.equal(await modal.getByRole("combobox",{name:"Columna de unidad de medida"}).inputValue(),"Unidad logística");
  await modal.getByRole("radio",{name:"Unidades",exact:true}).check();
  assert.equal(await modal.getByRole("combobox",{name:"¿A qué corresponde el precio del Excel?"}).count(),0);
  await modal.getByRole("button",{name:"Continuar"}).click();
  await modal.getByText("3 órdenes y 5 líneas leídas",{exact:true}).waitFor();
  const totals=modal.locator(".rs-verify-metrics");
  for(const [label,expected] of [["Destinos identificados","3"],["Códigos Retail diferentes","5"],["Importe neto","2,281.80"]]){
    const entry=totals.getByText(label,{exact:true}).locator("..");
    assert.ok((await entry.locator("strong").innerText()).includes(expected),label);
  }
  const order=modal.getByRole("button",{name:/MK-DEMO-202612-001/});
  await order.click();
  await modal.getByRole("table",{name:/Productos de MK-DEMO-202612-001/}).waitFor();
  await order.click();
  assert.equal(await order.getAttribute("aria-expanded"),"false");
  await modal.getByRole("button",{name:"Ver archivo",exact:true}).click();
  await modal.getByRole("button",{name:"Descargar Excel completo"}).waitFor();
  await modal.getByRole("button",{name:"Ver archivo",exact:true}).click();
  for(const [width,height] of [[1536,1024],[820,900],[390,844]])for(const theme of ["light","dark"]){
    await page.setViewportSize({width,height});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const footer=await modal.locator("footer").boundingBox();
    assert.ok(footer&&footer.y+footer.height<=height+.5);
    if(captures)await page.screenshot({path:path.join(captures,`airy-retail-verificar-${theme}-${width}.png`)});
  }
  if(marker){
    assert.match(marker,/^QA-RETAIL-UI-\d+$/);
    await page.setViewportSize({width:1440,height:900});
    await modal.getByRole("button",{name:"Guardar formato"}).click();
    await modal.waitFor({state:"hidden"});
    const formats="/api/retail-import/formats";
    const saved=(await (await page.request.get(formats)).json()).find(row=>row.name===marker);
    assert.ok(saved&&saved.headerAliases.orderNumber.includes("Referencia de abastecimiento"));
    assert.equal(saved.priceIncludesTax,false);
    await page.reload();
    const heading=page.getByRole("heading",{name:"Configuración Retail"});
    if(!(await heading.isVisible())){
      await page.locator('button[title*="Configur"],button[aria-label*="Configur"]').first().click();
      await page.getByRole("button",{name:/Parámetros generales/}).first().click();
    }
    await page.getByRole("button",{name:`Editar ${marker}`,exact:true}).click();
    const edit=page.getByRole("dialog",{name:"Editar formato"});
    assert.equal(await edit.getByLabel("Nombre del formato").inputValue(),marker);
    for(let i=0;i<2;i++)await edit.getByRole("button",{name:"Continuar"}).click();
    await edit.getByRole("button",{name:"Guardar formato"}).click();
    await edit.waitFor({state:"hidden"});
  }else{
    await modal.getByRole("button",{name:"Anterior"}).click();
    await modal.getByRole("button",{name:"Retirar Excel"}).click();
    await modal.getByLabel("Seleccionar Excel de ejemplo").waitFor();
    await modal.getByRole("button",{name:"Cancelar"}).click();
    await modal.getByRole("button",{name:"Descartar cambios"}).click();
  }
  assert.deepEqual(await (await page.request.get(history)).json(),before);
  console.log("Makro: 3 órdenes, 5 líneas, 13 encabezados. Reconocimiento automático, vista previa bajo demanda, navegación y reemplazo. Historial intacto.");
}finally{await browser.close();}
