import playwright from "../web/node_modules/playwright-core/index.js";
import fs from "node:fs";
const user=process.env.AIRY_TEST_USER,password=process.env.AIRY_TEST_PASSWORD;
if(!user||!password)throw new Error("Faltan credenciales de prueba.");
fs.mkdirSync("docs/evidence",{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const page=await browser.newPage({viewport:{width:1440,height:960}});
try{
  await page.goto("http://127.0.0.1:5183",{waitUntil:"networkidle"});
  await page.getByLabel(/Usuario/i).fill(user);await page.getByLabel(/Contrase/i).fill(password);await page.getByRole("button",{name:/Iniciar sesi/i}).click();
  await page.getByRole("button",{name:/Órdenes de pedido/i}).click();await page.getByRole("button",{name:/Importar pedido/i}).click();
  await page.locator('input[type="file"][multiple]').setInputFiles("C:/Users/Adrian/Downloads/pruebawilsonpelado2.xlsx");
  await page.getByRole("button",{name:/Comprobar formatos/i}).click();await page.getByText("Formato detectado").waitFor({timeout:30000});
  await page.getByRole("button",{name:/Detectar órdenes/i}).click();const row=page.locator('.retail-order-list-v2 article').filter({hasText:'14910366'});await row.waitFor({timeout:30000});
  const rowText=await row.innerText();if(/Duplicada|Pedido ya emitido/i.test(rowText))throw new Error(`La OC continúa bloqueada: ${rowText}`);
  const checkbox=row.locator('input[type="checkbox"]');if(await checkbox.isDisabled())throw new Error(`La OC no quedó habilitada: ${rowText}`);if(!await checkbox.isChecked())await checkbox.check();
  await page.screenshot({path:"docs/evidence/retail-oc-14910366-habilitada.png",fullPage:true});
  await page.getByRole("button",{name:/Generar 1 borrador/i}).click();await page.getByText(/Procesamiento finalizado/i).waitFor({timeout:30000});
  const draft=page.locator('.retail-drafts article').filter({hasText:'14910366'});await draft.waitFor({timeout:30000});if(!await draft.getByRole('button',{name:/Abrir borrador/i}).isVisible())throw new Error('El borrador no puede abrirse.');
  await page.screenshot({path:"docs/evidence/retail-oc-14910366-borrador.png",fullPage:true});
  console.log(JSON.stringify({ok:true,order:"14910366",draftCreated:true,emitted:false}));
}finally{await browser.close()}
