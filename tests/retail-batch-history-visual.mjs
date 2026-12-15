import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import playwright from "../web/node_modules/playwright-core/index.js";

const { AIRY_TEST_USER, AIRY_TEST_PASSWORD } = process.env;
assert.ok(AIRY_TEST_USER && AIRY_TEST_PASSWORD);
const output = path.resolve("artifacts/retail-lote-historial");
fs.mkdirSync(output, { recursive: true });
const browser = await playwright.chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const sizes = [[1920,1080],[1600,900],[1440,900],[1366,768],[1280,720]];

try {
  const page = await browser.newPage({ baseURL: "http://127.0.0.1:5183", deviceScaleFactor: 1 });
  page.setDefaultTimeout(15000);
  const login = await page.request.post("/api/auth/login", { data: { userName: AIRY_TEST_USER, password: AIRY_TEST_PASSWORD } });
  assert.equal(login.status(), 200);
  const testHistory = await page.request.get("/api/retail-import/history-page?days=0&q=MK-DEMO");
  assert.ok(testHistory.ok(), await testHistory.text());
  assert.ok((await testHistory.json()).rows.length);
  await page.goto("/");
  await page.getByRole("button", { name: /Órdenes de pedido/ }).first().click();
  const typography=locator=>locator.evaluate(el=>{
    const {fontFamily,fontSize,fontWeight,lineHeight}=getComputedStyle(el);
    return {fontFamily,fontSize,fontWeight,lineHeight};
  });
  const orderTypes={
    title:await typography(page.locator(".module-intro h2")),
    heading:await typography(page.locator(".order-table th").first()),
    cell:await typography(page.locator(".order-table td").first()),
  };
  await page.getByRole("button", { name: /Importar pedido/ }).click();
  const history = page.getByRole("region", {name:"Historial de importaciones"});
  const batch = page.getByRole("dialog", {name:"Importar pedidos Retail"});

  async function openHistory() {
    await page.getByRole("button", {name:"Historial",exact:true}).click();
    await history.locator("tbody tr").first().waitFor();
  }
  async function screenshot(view, label, width, height, mode="claro") {
    await page.setViewportSize({width,height});
    await page.evaluate(dark=>{document.documentElement.dataset.theme=dark?"dark":"light"},mode==="oscuro");
    await page.evaluate(()=>document.fonts.ready);
    await view.waitFor();
    await page.screenshot({path:path.join(output,`${label}-${width}x${height}-${mode}.png`),animations:"disabled"});
  }
  async function checkFit(selector) {
    const dimensions=await page.locator(selector).evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight}));
    assert.ok(dimensions.scroll<=dimensions.width+1,JSON.stringify(dimensions));
    return dimensions;
  }

  for (const [width,height,theme] of [[1280,720,"claro"],[1366,768,"claro"],[1440,900,"oscuro"]]) {
    await screenshot(batch,"carga-inicial",width,height,theme);
    const body=await checkFit(".retail-batch-body");
    assert.ok(body.scrollHeight<=body.height+1,JSON.stringify({width,height,body}));
    const dropTitle=await typography(batch.locator(".retail-drop > b"));
    assert.equal(dropTitle.fontFamily,orderTypes.title.fontFamily);
    assert.equal(dropTitle.fontWeight,orderTypes.title.fontWeight);
  }
  await openHistory();
  assert.deepEqual(await typography(history.getByRole("heading",{level:2})),orderTypes.title);
  assert.deepEqual(await typography(history.getByRole("columnheader",{name:"Archivo / Lote"})),orderTypes.heading);
  assert.deepEqual(await typography(history.locator("tbody td").first()),orderTypes.cell);
  for (const [width,height] of sizes) {
    await screenshot(history,"historial",width,height);
    await checkFit(".retail-data-frame.history");
  }
  await screenshot(history,"historial",1440,900,"oscuro");
  await history.getByRole("button",{name:"Página siguiente"}).click();
  await history.getByText(/Mostrando 6 – 10 de/).waitFor();
  await history.getByRole("button",{name:"Página anterior"}).click();
  const search=history.getByRole("textbox",{name:/Buscar por archivo/});
  await search.fill("MK-DEMO-202612-005");
  const makro=history.locator("tbody tr").filter({hasText:"MAKRO_Ordenes_Prueba_02.xlsx"}).first();
  await makro.getByRole("button",{name:/Continuar|Ver órdenes/}).click();
  await batch.getByText("MK-DEMO-202612-005",{exact:true}).waitFor();
  assert.deepEqual(await typography(batch.getByRole("heading",{level:2})),orderTypes.title);
  for (const [width,height] of sizes) {
    await screenshot(batch,"lote",width,height);
    const body=await checkFit(".retail-batch-body");
    assert.ok(body.scrollHeight<=body.height+1,JSON.stringify({width,height,body}));
    const bounds=await batch.boundingBox();
    assert.ok(bounds && Math.abs(bounds.x+ bounds.width/2-width/2)<2 && bounds.y+bounds.height<=height);
    await page.locator(".retail-batch-table tbody tr").last().waitFor();
    await assertCompactOrders(".retail-batch-table tbody tr");
    await batch.getByRole("button",{name:"Volver a órdenes",exact:true}).click();
    await screenshot(batch,"ordenes-detectadas",width,height);
    assert.deepEqual(await batch.boundingBox(),bounds);
    await assertCompactOrders(".retail-detected-list > article");
    await batch.getByRole("button",{name:/Gestión del lote/}).click();
  }
  await screenshot(batch,"lote",1440,900,"oscuro");
  await screenshot(batch,"lote",1366,768);
  const frame=await batch.boundingBox();
  await batch.getByRole("button",{name:"Volver a órdenes",exact:true}).click();
  await batch.locator(".retail-steps [aria-current=step]").filter({hasText:"Órdenes detectadas"}).waitFor();
  await screenshot(batch,"ordenes-detectadas",1366,768);
  assert.deepEqual(await batch.boundingBox(),frame);
  assert.ok(await batch.getByRole("button",{name:/Equivalencias/}).isDisabled());
  const revise=batch.locator(".retail-order-list article").filter({hasText:"MK-DEMO-202612-004"})
    .getByRole("button",{name:"Revisar",exact:false});
  if(await revise.isVisible()){
    await revise.click();
    await batch.locator(".retail-resolve-head").getByText("OC MK-DEMO-202612-004",{exact:true}).waitFor();
    await screenshot(batch,"equivalencias",1366,768);
    assert.deepEqual(await batch.boundingBox(),frame);
    await batch.getByRole("button",{name:"Atrás",exact:true}).click();
  }
  await batch.getByRole("button",{name:/Gestión del lote/}).click();
  await batch.locator(".retail-steps [aria-current=step]").filter({hasText:"Gestión del lote"}).waitFor();
  const action=batch.getByRole("button",{name:/Acciones de la OC/}).first();
  if(await action.isVisible()){
    await action.click();
    await batch.getByRole("button",{name:"Seleccionar para emitir"}).click();
    await batch.getByRole("button",{name:"Emitir seleccionados (1)"}).waitFor();
  }
  await screenshot(batch,"lote",390,844);
  await checkFit(".retail-batch-body");
  await page.setViewportSize({width:1280,height:720});
  await openHistory();
  await history.getByRole("combobox",{name:"Periodo",exact:true}).click();
  await page.getByRole("option",{name:"Todas las fechas",exact:true}).click();
  await history.getByRole("textbox",{name:/Buscar por archivo/}).fill("oc-4884321-distributions-details");
  await history.locator("tbody tr").filter({hasText:"oc-4884321-distributions-details"}).getByRole("button",{name:"Continuar"}).click();
  await batch.getByText("17 órdenes en el lote",{exact:true}).waitFor();
  const large=await checkFit(".retail-batch-body");
  assert.ok(large.scrollHeight>large.height);
  await page.locator(".retail-batch-body").evaluate(el=>{el.scrollTop=el.scrollHeight/2});
  const tableHead=await batch.getByRole("columnheader",{name:"Orden de compra",exact:true}).boundingBox();
  const content=await page.locator(".retail-batch-body").boundingBox();
  await screenshot(batch,"lote-17-ordenes",1280,720);
  const sticky=await batch.getByRole("columnheader",{name:"Orden de compra",exact:true}).evaluate(el=>{
    const info=[];
    for(let node=el;node&&info.length<7;node=node.parentElement){
      const css=getComputedStyle(node);
      info.push([node.tagName,node.className,css.position,css.top,css.overflowY,node.scrollTop]);
    }
    return info;
  });
  assert.ok(tableHead&&content&&Math.abs(tableHead.y-content.y)<2,JSON.stringify({tableHead,content,sticky}));
  console.log("Capturas reales del historial y el lote en cinco resoluciones, y tema oscuro en 1440 × 900.");

  async function assertCompactOrders(selector) {
    const rows=page.locator(selector);
    assert.equal(await rows.count(),3);
    const issues=await rows.evaluateAll(items=>{
      const area=document.querySelector(".retail-batch-body");
      const bounds=area.getBoundingClientRect();
      const failures=[];
      for(const row of items){
        const icon=row.querySelector(".retail-detected-store");
        if(icon){
          const box=icon.getBoundingClientRect(), glyph=icon.querySelector("svg").getBoundingClientRect();
          if(Math.abs(box.x+box.width/2-glyph.x-glyph.width/2)>1||
             Math.abs(box.y+box.height/2-glyph.y-glyph.height/2)>1)failures.push("Icono de tienda descentrado");
        }
        const code=row.querySelector(".retail-oc-number");
        const range=document.createRange();
        range.selectNodeContents(code);
        const text=range.getBoundingClientRect(), available=code.parentElement.getBoundingClientRect();
        if(range.getClientRects().length!==1||text.right>available.right+1)failures.push(code.textContent);
        if(row.getBoundingClientRect().bottom>bounds.bottom+1)failures.push("Fila fuera del área visible");
        for(const button of row.querySelectorAll(".retail-ui-button")){
          const style=getComputedStyle(button);
          if(style.whiteSpace!=="nowrap"||button.scrollWidth>button.clientWidth+1)failures.push(button.innerText);
        }
      }
      return failures;
    });
    assert.deepEqual(issues,[]);
    const body=await checkFit(".retail-batch-body");
    assert.ok(body.scrollHeight<=body.height+1,JSON.stringify(body));
  }
} finally {
  await browser.close();
}
