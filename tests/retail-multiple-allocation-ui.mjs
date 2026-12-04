import playwright from "../web/node_modules/playwright-core/index.js";
import fs from "node:fs";

const user=process.env.AIRY_TEST_USER,password=process.env.AIRY_TEST_PASSWORD;
if(!user||!password)throw new Error("Faltan AIRY_TEST_USER y AIRY_TEST_PASSWORD.");
fs.mkdirSync("docs/evidence",{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const page=await browser.newPage({viewport:{width:1440,height:960}});
try{
  await page.goto("http://127.0.0.1:5183",{waitUntil:"networkidle"});
  await page.getByLabel("Usuario").fill(user);await page.getByLabel("Contraseña").fill(password);await page.getByRole("button",{name:"Iniciar sesión"}).click();
  await page.getByRole("button",{name:/Órdenes de pedido/}).click();await page.getByRole("button",{name:/Importar pedido/}).click();
  await page.locator('input[type="file"][multiple]').setInputFiles("C:/Users/Adrian/Downloads/ORDEN DE COMPRA 27-11-2026 (1).xls");
  await page.getByRole("button",{name:/Comprobar formatos/}).click();await page.getByText("Formato detectado").waitFor({timeout:30000});
  await page.getByRole("button",{name:/Detectar órdenes/}).click();await page.getByRole("button",{name:/Revisar/}).first().waitFor({timeout:30000});
  await page.route(/\/api\/retail-import\/orders\/\d+\/lines/,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{id:900001,description:"Producto con presentación anterior y nueva",externalCode:"EXT-15",ean:"",presentation:"CAJA",uom:"CAJA",quantity:180,matchStatus:"Pending",observations:"2 productos equivalentes disponibles.",assignedQuantity:0,pendingQuantity:180,equivalentCount:2}])}));
  await page.route(/\/api\/retail-import\/lines\/900001\/equivalents/,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({requestedQuantity:180,assignedQuantity:0,pendingQuantity:180,products:[{code:"P-ANT",description:"Presentación antigua",size:"12 UND",pack:12,stockUnits:84,stockBoxes:7,stockRemainder:0,allocationBoxes:0,allocationRemainder:0,selected:false},{code:"P-NUE",description:"Presentación nueva",size:"12 UND",pack:12,stockUnits:96,stockBoxes:8,stockRemainder:0,allocationBoxes:0,allocationRemainder:0,selected:false}]})}));
  await page.route(/\/api\/retail-import\/lines\/900001\/allocations/,async route=>{const data=route.request().postDataJSON();if(data.items.length!==2)throw new Error("No se enviaron las dos distribuciones.");await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({requestedQuantity:180,assignedQuantity:180,pendingQuantity:0})})});
  await page.getByRole("button",{name:/Revisar/}).first().click();await page.locator('.retail-allocation').waitFor();
  const picker=page.locator('.retail-equivalent-picker select');await picker.selectOption("P-ANT");await picker.selectOption("P-NUE");
  const rows=page.locator('.retail-allocation-list>div');await rows.nth(0).getByLabel("Cajas").fill("7");await rows.nth(1).getByLabel("Cajas").fill("8");
  await page.locator('.retail-allocation>footer span').filter({hasText:/Asignada\s*180/}).waitFor();await page.locator('.retail-allocation>footer span').filter({hasText:/Pendiente\s*0/}).waitFor();
  await page.screenshot({path:"docs/evidence/retail-distribucion-multiple-claro.png",fullPage:true});
  await page.evaluate(()=>{localStorage.setItem("lc.theme","dark");document.documentElement.dataset.theme="dark";document.documentElement.style.colorScheme="dark"});
  await page.screenshot({path:"docs/evidence/retail-distribucion-multiple-oscuro.png",fullPage:true});
  console.log(JSON.stringify({ok:true,requested:180,assigned:180,pending:0,products:2}));
}finally{await browser.close()}
