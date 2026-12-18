import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {fileURLToPath} from "node:url";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL=process.env.AIRY_TEST_URL??"http://127.0.0.1:5183";
const chrome=process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe";
const out=new URL("../artifacts/design-system-2026-12-17/",import.meta.url);
const file=name=>fileURLToPath(new URL(name,out));
await fs.mkdir(out,{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:chrome});
const viewports=[[1920,1080],[1600,900],[1440,900],[1366,768],[1280,720],[390,844]];
const report=[];
const moduleChecks=[];

async function session(viewport,theme="light",role="Admin"){
  const context=await browser.newContext({baseURL,viewport:{width:viewport[0],height:viewport[1]}});
  const login=await context.request.post("/api/auth/login",{data:{userName:"admin",password:"DemoAdmin#2026!"}});
  assert.equal(login.status(),200);
  if(role!=="Admin")await context.route("**/api/auth/me",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({user:`visual-${role.toLowerCase()}`,role,sellerCode:"",approvalArea:""})}));
  await context.addInitScript(value=>localStorage.setItem("lc.theme",value),theme);
  const page=await context.newPage();
  await page.goto("/",{waitUntil:"domcontentloaded"});
  await page.locator(".top-navigation").waitFor();
  return {context,page};
}

async function openOrders(page){
  if((await page.viewportSize()).width<=980)await page.getByRole("button",{name:"Abrir menú"}).click();
  await page.getByRole("button",{name:"Pedidos",exact:true}).click();
  await page.getByRole("menuitem",{name:"Pedidos",exact:true}).click();
  await page.locator(".orders-page").waitFor();
}

try{
  for(const theme of ["light","dark"]){
    for(const viewport of viewports){
      const {context,page}=await session(viewport,theme);
      await openOrders(page);
      const styles=await page.evaluate(()=>{
        const read=(selector)=>{const node=document.querySelector(selector);if(!node)return null;const s=getComputedStyle(node);return {fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,color:s.color,height:s.height,padding:s.padding}};
        return {title:read(".module-intro h2"),input:read(".search-box input"),button:read(".primary-action"),th:read(".order-table th"),body:read("body"),overflow:document.documentElement.scrollWidth-window.innerWidth};
      });
      assert.match(styles.title.fontFamily,/Inter/i);assert.equal(styles.title.fontSize,viewport[0]<=800?"19px":"23px");
      assert.equal(styles.input.fontSize,"12px");assert.equal(styles.button.fontSize,"11px");assert.equal(styles.th.fontSize,viewport[0]<=760?"9.5px":"10.5px");
      assert.ok(styles.overflow<=1,`Desbordamiento global ${theme} ${viewport.join("x")}: ${styles.overflow}px`);
      const name=`pedidos-${theme}-${viewport[0]}x${viewport[1]}.png`;
      if([1920,1366,390].includes(viewport[0]))await page.screenshot({path:file(name),fullPage:true});
      report.push({theme,viewport:viewport.join("x"),styles});
      await context.close();
    }
  }

  const {context,page}=await session([1440,900],"light");
  await page.screenshot({path:file("inicio-despues.png"),fullPage:true});
  await page.getByRole("button",{name:/Notificaciones/}).click();
  const notice=await page.locator(".notice-panel").evaluate(node=>{const s=getComputedStyle(node);return{width:s.width,borderRadius:s.borderRadius,background:s.backgroundColor}});
  await page.screenshot({path:file("notificaciones-despues.png"),fullPage:true});
  assert.equal(notice.borderRadius,"13px");
  await page.getByRole("button",{name:"Cerrar",exact:true}).click();
  const destinations={
    Comercial:["Seguimiento mensual","Clientes","Distribución de clientes","Vendedores","Códigos y canales comerciales","Stock"],
    Administración:["Usuarios y permisos","Configuración Retail","Fuentes e histórico","Diseño del seguimiento","Integraciones","Respaldos y mantenimiento"]
  };
  for(const [group,items] of Object.entries(destinations))for(const item of items){
    await page.locator(".top-links").getByRole("button",{name:group,exact:true}).click();
    await page.getByRole("menuitem",{name:item,exact:true}).click();
    await page.waitForTimeout(250);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    assert.ok(overflow<=1,`${item} genera desbordamiento global de ${overflow}px`);
    moduleChecks.push(item);
    if(await page.locator(".sc-dialog").count())await page.getByRole("button",{name:"Cerrar ventana"}).click();
  }
  await page.getByRole("button",{name:/Cuenta de/}).click();
  await page.locator(".account-dropdown nav").getByRole("button",{name:"Mi cuenta",exact:true}).click();
  await page.locator(".settings-page").waitFor();
  moduleChecks.push("Mi cuenta");
  const november=await context.request.get("/api/reports/commercial-movements?from=2026-11-01&to=2026-11-30&portfolioDate=2026-12-16&page=1");
  assert.equal(november.status(),200);const novemberData=await november.json();
  assert.equal(novemberData.count,2985);assert.equal(Number(novemberData.amount),2459697.42);
  await context.close();

  for(const role of ["Billing","Warehouse"]){
    const temporary=await session([1366,768],"light",role);
    const nav=await temporary.page.locator(".top-links").innerText();
    assert.doesNotMatch(nav,/Administración/);assert.match(nav,/Comercial/);
    await temporary.context.close();
  }
  console.log(JSON.stringify({checks:report.length,moduleChecks,november:{count:2985,amount:2459697.42},notice,reference:report[0]},null,2));
}finally{await browser.close()}
