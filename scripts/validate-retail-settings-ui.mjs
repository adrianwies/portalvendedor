import playwright from "../web/node_modules/playwright-core/index.js";
import fs from "node:fs";
const user=process.env.AIRY_TEST_USER,password=process.env.AIRY_TEST_PASSWORD,base="http://127.0.0.1:5183";
if(!user||!password)throw new Error("Faltan credenciales de prueba en variables de entorno.");
fs.mkdirSync("docs/evidence",{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const context=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true});
const page=await context.newPage();
try{
  await page.goto(base,{waitUntil:"networkidle"});
  await page.getByLabel(/Usuario/i).fill(user);await page.getByLabel(/Contrase/i).fill(password);await page.getByRole("button",{name:/Iniciar sesi/i}).click();
  await page.locator('button[title*="Configur"],button[aria-label*="Configur"]').first().click();
  await page.getByText(/Par.metros generales/i).first().click();
  await page.getByRole("heading",{name:"Configuración Retail"}).waitFor({timeout:20000});
  await page.screenshot({path:"docs/evidence/retail-parametros-formatos.png",fullPage:true});
  await page.getByRole("button",{name:/Productos Códigos equivalentes/i}).click();
  const select=page.locator('.retail-mapping-filter select');await select.selectOption({index:1});
  await page.getByText("Plantilla Excel").waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByText("Plantilla Excel").click()]);
  const templatePath="docs/evidence/Plantilla_equivalencias_validacion.xlsx";await download.saveAs(templatePath);
  if(fs.readFileSync(templatePath).subarray(0,2).toString()!=="PK")throw new Error("La plantilla descargada no es un XLSX válido.");
  await page.screenshot({path:"docs/evidence/retail-parametros-productos.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:"docs/evidence/retail-parametros-movil.png",fullPage:true});
  console.log(JSON.stringify({ok:true,template:true,formats:await select.locator('option').count()}));
}finally{await browser.close()}
