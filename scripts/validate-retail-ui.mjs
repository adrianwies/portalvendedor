import playwright from "../web/node_modules/playwright-core/index.js";
import fs from "node:fs";
const base="http://127.0.0.1:5183",user=process.env.AIRY_TEST_USER,password=process.env.AIRY_TEST_PASSWORD;
if(!user||!password)throw new Error("Faltan AIRY_TEST_USER y AIRY_TEST_PASSWORD.");
fs.mkdirSync("docs/evidence",{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const page=await browser.newPage({viewport:{width:1440,height:960},deviceScaleFactor:1});
try{
 await page.goto(base,{waitUntil:"networkidle"});
 await page.getByLabel("Usuario").fill(user);await page.getByLabel("Contraseña").fill(password);await page.getByRole("button",{name:"Iniciar sesión"}).click();
 await page.getByRole("button",{name:/Órdenes de pedido/}).click();await page.getByRole("button",{name:/Importar pedido/}).click();
 const files=["C:/Users/Adrian/Downloads/ORDEN DE COMPRA 27-11-2026 (1).xls","C:/Users/Adrian/Downloads/O-C 27-11-2026 (03) (1).xlsx","C:/Users/Adrian/Downloads/WONG O-C (02) (1).xls"];
 await page.locator('input[type="file"][multiple]').setInputFiles(files);await page.getByRole("button",{name:/Comprobar formatos/}).click();
 await page.getByText("Formato detectado").first().waitFor({timeout:30000});
 if(await page.locator('.retail-file-grid article').count()!==3)throw new Error("No se mostraron los tres archivos.");
 await page.screenshot({path:"docs/evidence/retail-import-formatos.png",fullPage:true});
 await page.getByRole("button",{name:/Detectar órdenes/}).click();await page.locator('.retail-order-list-v2 article').first().waitFor({timeout:30000}).catch(async e=>{await page.screenshot({path:"docs/evidence/retail-import-error.png",fullPage:true});throw new Error(`No se mostraron órdenes: ${await page.locator('.retail-error').allTextContents()} · ${e.message}`)});
 const orderCount=await page.locator('.retail-order-list-v2 article').count();if(orderCount<8)throw new Error(`Se esperaban al menos 8 órdenes y se mostraron ${orderCount}.`);
 await page.screenshot({path:"docs/evidence/retail-import-ordenes.png",fullPage:true});
 await page.getByRole("button",{name:/Revisar/}).first().click();await page.locator('.retail-resolve-head').waitFor();
 if(await page.locator('.retail-lines-v3>article').count()===0)throw new Error("No se mostraron productos para resolver.");
 await page.screenshot({path:"docs/evidence/retail-import-equivalencias.png",fullPage:true});
 const modal=await page.locator('.retail-wizard-v3').boundingBox();const viewport=page.viewportSize();
 if(!modal||!viewport||Math.abs((viewport.width-modal.width)/2-modal.x)>2||Math.abs((viewport.height-modal.height)/2-modal.y)>2)throw new Error("El modal no quedó centrado simétricamente.");
 console.log(JSON.stringify({ok:true,files:3,orders:orderCount,lines:await page.locator('.retail-lines-v3>article').count(),modal,url:page.url()}));
}finally{await browser.close()}
