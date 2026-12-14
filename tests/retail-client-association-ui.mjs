import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const {AIRY_TEST_USER:user,AIRY_TEST_PASSWORD:password,AIRY_MAKRO_TEST_WORKBOOK:workbook,AIRY_TEST_SCREENSHOTS:captures}=process.env;
assert.ok(user&&password&&workbook);
const browser=await playwright.chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const api="/api/retail-import";
const marker="QA-RETAIL-UI-202612146";
const clientCode="QA-MK-202612146";
const ruc="20999121461";
try {
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:900}});
  page.setDefaultTimeout(16000);
  assert.equal((await page.request.post("/api/auth/login",{data:{userName:user,password}})).status(),200);
  async function json(url) {
    const response=await page.request.get(url);
    assert.ok(response.ok(),`${url}: ${response.status()}`);
    return response.json();
  }
  const previous=await json(api+"/formats");
  const existing=previous.find(row=>row.name===marker);
  if(existing)assert.equal(process.env.AIRY_REUSE_QA,"1");
  const formatResponse=existing?undefined:await page.request.post(api+"/formats",{data:{
    name:marker,retailer:"Makro QA 146",active:true,priceIncludesTax:false,detectionPatterns:[
      "Referencia de abastecimiento","Artículo MK","Identificador de sede","Volumen requerido","Tarifa neta PEN",
    ],headerAliases:{orderNumber:["Referencia de abastecimiento"],externalCode:["Artículo MK"],quantity:["Volumen requerido"],
      price:["Tarifa neta PEN"],description:["Denominación comercial"],destinationCode:["Identificador de sede"],destinationName:["Punto receptor"]},
    readingRules:{scanHeaderRows:80,quantityIsCases:false,pricePerPack:false},
  }});
  if(formatResponse)assert.ok(formatResponse.ok(),await formatResponse.text());
  const formatId=existing?.id??(await formatResponse.json()).id;
  const sellers=await json("/api/sellers?q=E0");
  const seller=sellers.find(row=>row.active);
  assert.ok(seller);
  const file=name=>({name,mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:fs.readFileSync(workbook)});
  await page.goto("/");
  await page.getByRole("button",{name:/Órdenes de pedido/}).first().click();
  await page.getByRole("button",{name:/Importar pedido/}).click();
  await page.locator('input[type="file"][multiple]').setInputFiles([file(marker+"-a.xlsx"),file(marker+"-b.xlsx")]);
  await page.getByRole("button",{name:"Comprobar formatos"}).click();
  await page.getByText("Formato detectado",{exact:true}).first().waitFor();
  for (const select of await page.locator(".retail-file-grid select").all()) {
    await select.selectOption(String(formatId));
  }
  await page.getByRole("button",{name:"Detectar órdenes"}).click();
  const link=page.getByRole("button",{name:"Asociar cliente",exact:true});
  await link.first().waitFor();
  assert.equal(await link.count(),6);
  await link.first().click();
  const dialog=page.getByRole("dialog",{name:"Asociar cliente"});
  await dialog.getByText("MK-DEMO-202612-001",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Guardar asociación"}).click();
  await dialog.getByText("Selecciona un cliente para continuar.",{exact:true}).waitFor();
  const find=dialog.getByRole("combobox",{name:"Cliente",exact:true});
  await find.fill("CENCOSUD");
  await dialog.getByRole("option").first().click();
  await dialog.getByRole("button",{name:"Retirar cliente seleccionado"}).click();
  await dialog.getByRole("button",{name:"Crear nuevo cliente"}).click();
  const create=page.getByRole("dialog",{name:"Crear nuevo cliente"});
  await create.getByRole("textbox",{name:"Código",exact:true}).fill(clientCode);
  await create.getByRole("textbox",{name:"Razón social",exact:true}).fill("Cliente de prueba Retail 146");
  await create.getByRole("textbox",{name:"R.U.C.",exact:true}).fill(ruc);
  await create.getByRole("textbox",{name:/Código de vendedor/}).fill(seller.code);
  await create.getByRole("button",{name:"Guardar cliente"}).click();
  await dialog.getByText("Cliente de prueba Retail 146",{exact:true}).waitFor();
  await dialog.getByText(new RegExp(`RUC: ${ruc}.*${clientCode}`)).waitFor();
  const duplicate=await page.request.post("/api/entities/clients",{data:{code:clientCode+"D",name:"Duplicado QA",ruc}});
  assert.equal(duplicate.status(),409);
  const address=await dialog.getByRole("textbox",{name:"Dirección de entrega",exact:true}).inputValue();
  assert.ok(address.includes("Norte"),address);
  const commercial=dialog.getByRole("combobox",{name:"Código comercial",exact:true});
  await page.waitForFunction(expected=>document.querySelector('dialog input[role=combobox][id]:last-child')?.value===expected||
    [...document.querySelectorAll('dialog input[role=combobox]')].some(input=>input.value.startsWith(expected+" —")),seller.code).catch(()=>{});
  assert.match(await commercial.inputValue(),new RegExp(`^${seller.code} —`));
  if(captures)for(const [width,height] of [[1440,900],[820,850],[390,844]])for(const theme of ["light","dark"]){
    await page.setViewportSize({width,height});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const bottom=await dialog.locator("footer").boundingBox();
    assert.ok(bottom&&bottom.y+bottom.height<=height+.5);
    await page.screenshot({path:path.join(captures,`airy-asociar-cliente-${theme}-${width}.png`)});
  }
  const fail=route=>route.abort("internetdisconnected");
  await page.route("**/api/retail-import/orders/*/location",fail);
  await dialog.getByRole("button",{name:"Guardar asociación"}).click();
  await dialog.getByText(/No hay conexión/).waitFor();
  assert.equal(await dialog.getByRole("textbox",{name:"Dirección de entrega",exact:true}).inputValue(),address);
  await page.unroute("**/api/retail-import/orders/*/location",fail);
  await dialog.getByRole("button",{name:"Guardar asociación"}).click();
  await dialog.waitFor({state:"hidden"});
  assert.equal(await link.count(),4);
  const [future]=await (await page.request.post(api+"/upload",{multipart:{files:file(marker+"-c.xlsx"),formatId:String(formatId)}})).json();
  const orders=await json(api+"/imports/"+future.importId);
  const north=orders.find(row=>row.destinationCode==="MK-SEDE-01");
  assert.equal(north?.locationMapped,true);
  assert.equal(orders.filter(row=>row.locationMapped).length,1);
  const associations=await json(api+`/mappings/locations?formatId=${formatId}`);
  assert.equal(associations.length,1);
  assert.equal(associations[0].clientCode,clientCode);
  assert.equal(associations[0].deliveryAddress,address);
  const products=(await json("/api/products?q=VINO")).filter(row=>row.stockUnits>1);
  const lines=await json(api+`/orders/${north.id}/lines`);
  for(const [index,line] of lines.entries()){
    const response=await page.request.put(api+`/lines/${line.id}/mapping`,{data:{productCode:products[index].code}});
    assert.ok(response.ok(),await response.text());
  }
  const draft=(await (await page.request.post(api+"/drafts",{data:{orderIds:[north.id]}})).json()).created?.[0];
  assert.ok(draft,"Se esperaba un borrador sintético.");
  const detail=await json(api+"/drafts/"+draft.draftId);
  assert.equal(detail.header.client.code,clientCode);
  assert.equal(detail.header.client.ruc,ruc);
  assert.equal(detail.header.client.deliveryAddress,address);
  assert.equal(detail.header.sellerCode,seller.code);
  assert.equal(detail.lines.length,lines.length);
  console.log("Makro: cliente existente y nuevo, duplicado, recuperación, código vigente, dos órdenes del mismo local, futura importación y borrador sintético validados.");
}finally{await browser.close();}
