import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL=process.env.AIRY_TEST_URL??"http://127.0.0.1:5183";
const chrome=process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe";
const output=new URL("../artifacts/navegacion-2026-12-17/",import.meta.url);
const shot=name=>fileURLToPath(new URL(name,output));
await fs.mkdir(output,{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:chrome});
const results=[];

async function openRole({name,password,role,simulated=false,viewport={width:1440,height:960}}){
  const context=await browser.newContext({baseURL,viewport});
  const login=await context.request.post("/api/auth/login",{data:{userName:name,password}});
  assert.equal(login.status(),200,`No se pudo preparar la sesión de ${name}`);
  if(simulated){
    await context.route("**/api/auth/me",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({user:`demo-${role.toLowerCase()}`,role,sellerCode:"",approvalArea:""})}));
  }
  const page=await context.newPage();
  await page.goto("/",{waitUntil:"domcontentloaded"});
  await page.locator(".top-links").waitFor();
  return {context,page};
}

async function checkRole(config){
  const {context,page}=await openRole(config);
  const labels=await page.locator(".top-links").innerText();
  assert.match(labels,/Inicio/);
  assert.match(labels,/Pedidos/);
  if(config.role==="Admin"){
    assert.match(labels,/Comercial/);assert.match(labels,/Administración/);
    await page.getByRole("button",{name:"Comercial",exact:true}).click();
    for(const item of ["Seguimiento mensual","Clientes","Distribución de clientes","Vendedores","Códigos y canales comerciales","Stock"])
      await page.getByRole("menuitem",{name:item,exact:true}).waitFor();
    await page.screenshot({path:shot("admin-claro.png"),fullPage:true});
    await page.getByRole("button",{name:"Administración",exact:true}).click();
    await page.getByRole("menuitem",{name:"Usuarios y permisos",exact:true}).click();
    await page.goBack();
    await page.getByRole("button",{name:"Administración",exact:true}).waitFor();
  }else if(config.role==="Seller"){
    assert.match(labels,/Comercial/);assert.doesNotMatch(labels,/Administración/);
  }else{
    assert.doesNotMatch(labels,/Administración/);assert.match(labels,/Comercial/);
  }
  await page.getByRole("button",{name:/Cuenta de/}).click();
  const accountMenu=page.locator(".account-dropdown nav");
  for(const item of ["Mi cuenta","Notificaciones","Dispositivos","Apariencia","Privacidad","Seguridad","Acerca de Airy"])
    await accountMenu.getByRole("button",{name:item,exact:true}).waitFor();
  results.push({role:config.role,mode:config.simulated?"identidad temporal no persistente":"cuenta demo",navigation:labels.replaceAll("\n"," > ")});
  await context.close();
}

try{
  await checkRole({name:"admin",password:"DemoAdmin#2026!",role:"Admin"});
  await checkRole({name:"vendedor",password:"DemoSeller#2026!",role:"Seller"});
  await checkRole({name:"alfredo",password:"DemoApprover#2026!",role:"Approver"});
  await checkRole({name:"admin",password:"DemoAdmin#2026!",role:"Billing",simulated:true});
  await checkRole({name:"admin",password:"DemoAdmin#2026!",role:"Warehouse",simulated:true});

  const dark=await openRole({name:"admin",password:"DemoAdmin#2026!",role:"Admin",viewport:{width:1280,height:800}});
  await dark.page.evaluate(()=>{localStorage.setItem("airy-theme","dark");document.documentElement.dataset.theme="dark"});
  await dark.page.getByRole("button",{name:"Comercial",exact:true}).click();
  await dark.page.screenshot({path:shot("admin-oscuro.png"),fullPage:true});
  await dark.context.close();

  const mobile=await openRole({name:"vendedor",password:"DemoSeller#2026!",role:"Seller",viewport:{width:390,height:844}});
  await mobile.page.getByRole("button",{name:"Abrir menú"}).click();
  await mobile.page.getByRole("button",{name:"Comercial",exact:true}).click();
  await mobile.page.screenshot({path:shot("vendedor-movil.png"),fullPage:true});
  await mobile.page.keyboard.press("Escape");
  assert.equal(await mobile.page.getByRole("button",{name:"Abrir menú"}).getAttribute("aria-expanded"),"false");
  await mobile.context.close();
  console.log(JSON.stringify(results,null,2));
}finally{await browser.close()}
