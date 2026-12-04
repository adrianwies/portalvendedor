import playwright from "../web/node_modules/playwright-core/index.js";
import fs from "node:fs";

const user=process.env.AIRY_TEST_USER,password=process.env.AIRY_TEST_PASSWORD;
if(!user||!password)throw new Error("Faltan AIRY_TEST_USER y AIRY_TEST_PASSWORD.");
fs.mkdirSync("docs/evidence",{recursive:true});
const width=Number(process.env.AIRY_VIEWPORT_WIDTH||1440),height=Number(process.env.AIRY_VIEWPORT_HEIGHT||1080);
const browser=await playwright.chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
try{
  await page.goto("http://127.0.0.1:5183",{waitUntil:"networkidle"});
  await page.getByLabel("Usuario").fill(user);await page.getByLabel("Contraseña").fill(password);await page.getByRole("button",{name:"Iniciar sesión"}).click();
  if(width<=900)await page.getByRole("button",{name:"Abrir menú"}).click();await page.getByRole("button",{name:/Órdenes de pedido/}).click();await page.getByRole("button",{name:/Importar pedido/}).click();
  const metrics=await page.evaluate(()=>{const box=(selector)=>{const r=document.querySelector(selector).getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};const main=document.querySelector('.retail-wizard-v3>main');return{modal:box('.retail-wizard-v3'),header:box('.retail-wizard-v3>header'),steps:box('.retail-wizard-v3>.retail-steps'),main:box('.retail-wizard-v3>main'),footer:box('.retail-wizard-v3>footer'),drop:box('.retail-drop'),mainScrollHeight:main.scrollHeight,mainClientHeight:main.clientHeight,mainScrollWidth:main.scrollWidth,mainClientWidth:main.clientWidth}});
  const centerX=(metrics.modal.x+metrics.modal.width/2),dropCenterX=(metrics.drop.x+metrics.drop.width/2),centerY=(metrics.modal.y+metrics.modal.height/2);
  if(Math.abs(centerX-width/2)>1||Math.abs(centerY-height/2)>1)throw new Error(`Modal descentrado: ${JSON.stringify(metrics.modal)}`);
  if(Math.abs(centerX-dropCenterX)>1)throw new Error(`El área de carga no comparte el centro horizontal del modal: ${JSON.stringify({centerX,dropCenterX,metrics})}`);
  if((width>900&&metrics.mainScrollHeight>metrics.mainClientHeight+1)||metrics.mainScrollWidth>metrics.mainClientWidth+1)throw new Error(`El paso inicial tiene scroll innecesario: ${JSON.stringify(metrics)}`);
  if(Math.abs((metrics.steps.x-metrics.modal.x)-(metrics.modal.right-metrics.steps.right))>1||Math.abs(metrics.footer.x-(metrics.modal.x+1))>1)throw new Error("Las regiones principales no están alineadas.");
  const suffix=`-${width}x${height}`;await page.screenshot({path:`docs/evidence/retail-import-redisenado-claro${suffix}.png`});
  await page.evaluate(()=>{localStorage.setItem("lc.theme","dark");document.documentElement.dataset.theme="dark";document.documentElement.style.colorScheme="dark"});
  await page.screenshot({path:`docs/evidence/retail-import-redisenado-oscuro${suffix}.png`});
  await page.evaluate(()=>{localStorage.setItem("lc.theme","light");document.documentElement.dataset.theme="light";document.documentElement.style.colorScheme="light"});
  await page.locator('input[type="file"][multiple]').setInputFiles("C:/Users/Adrian/Downloads/pruebawilsonpelado2.xlsx");await page.getByRole("button",{name:/Comprobar formatos/}).click();await page.getByText("Formato detectado").waitFor({timeout:30000});await page.getByRole("button",{name:/Detectar órdenes/}).click();
  await page.locator('.retail-kpis-v3').waitFor({timeout:30000});const step2=await page.evaluate(()=>({scrollTop:document.querySelector('.retail-wizard-v3>main').scrollTop,kpiTop:document.querySelector('.retail-kpis-v3').getBoundingClientRect().top,mainTop:document.querySelector('.retail-wizard-v3>main').getBoundingClientRect().top}));if(step2.scrollTop!==0||step2.kpiTop<step2.mainTop)throw new Error(`El paso 2 conservó un desplazamiento incorrecto: ${JSON.stringify(step2)}`);
  await page.evaluate(()=>window.scrollTo({top:0,left:0}));
  await page.screenshot({path:`docs/evidence/retail-import-orden-detectada-redisenado${suffix}.png`});
  console.log(JSON.stringify({ok:true,metrics,step2}));
}finally{await browser.close()}
