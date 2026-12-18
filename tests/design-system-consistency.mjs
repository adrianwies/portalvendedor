import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL=process.env.AIRY_TEST_URL??"http://127.0.0.1:5183";
const browser=await playwright.chromium.launch({headless:true,executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const context=await browser.newContext({baseURL,viewport:{width:1440,height:900}});
if(process.env.AIRY_MOCK==="1"){
  await context.route("**/api/**",route=>{
    const path=new URL(route.request().url()).pathname;
    const body=path.endsWith("/auth/me")?{user:"visual-admin",role:"Admin",sellerCode:"",approvalArea:""}
      :path.endsWith("/commercial-portfolio/access")?{read:true,transfer:true,import:true,confirm:true,reverse:true}
      :path.endsWith("/commercial-portfolio/clients")?{clients:[],sellers:[],total:0,summary:{clients:0,unassigned:0,transfers:0}}
      :[];
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body)});
  });
}else{
  const login=await context.request.post("/api/auth/login",{data:{userName:"admin",password:"DemoAdmin#2026!"}});assert.equal(login.status(),200);
}
const page=await context.newPage();
await page.goto("/",{waitUntil:"domcontentloaded"});await page.locator(".top-navigation").waitFor();

const computed=selector=>page.locator(selector).first().evaluate(node=>{const s=getComputedStyle(node),r=node.getBoundingClientRect();return{fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,color:s.color,background:s.backgroundColor,borderColor:s.borderColor,width:s.width,height:s.height,padding:s.padding,left:Math.round(r.left),right:Math.round(innerWidth-r.right),top:Math.round(r.top)}});
const snapshot=async(name,selectors)=>{const values={};for(const [key,selector] of Object.entries(selectors))if(await page.locator(selector).count())values[key]=await computed(selector);const layout=await page.evaluate(()=>{const main=document.querySelector(".top-main"),r=main?.getBoundingClientRect();return{viewport:innerWidth,mainLeft:r&&Math.round(r.left),mainRight:r&&Math.round(innerWidth-r.right),overflow:document.documentElement.scrollWidth-innerWidth}});return{name,values,layout}};
const go=async(group,item)=>{await page.locator(".top-links").getByRole("button",{name:group,exact:true}).click();await page.getByRole("menuitem",{name:item,exact:true}).click();await page.waitForTimeout(250)};
const modules=[];

await page.reload({waitUntil:"domcontentloaded"});await page.locator(".top-navigation").waitFor();await go("Pedidos","Pedidos");
modules.push(await snapshot("Pedidos",{title:".module-intro h2",body:".module-intro p",input:".search-box input",action:".primary-action",table:".order-table th",page:".orders-page"}));
await go("Comercial","Clientes");modules.push(await snapshot("Clientes",{title:".entity-heading h1",body:".entity-heading p",input:".entity-tools input",action:".entity-heading button",table:".entity-list th",page:".entity-page"}));
await go("Comercial","Vendedores");modules.push(await snapshot("Vendedores",{title:".entity-heading h1",body:".entity-heading p",input:".entity-tools input",action:".entity-heading button",table:".entity-list th",page:".entity-page"}));
await go("Administración","Usuarios y permisos");modules.push(await snapshot("Usuarios",{title:".entity-heading h1",body:".entity-heading p",input:".entity-tools input",action:".entity-heading button",table:".entity-list th",page:".entity-page"}));
await go("Comercial","Distribución de clientes");modules.push(await snapshot("Distribución",{title:".portfolio-heading h1",body:".portfolio-heading p",input:".portfolio-search input",action:".portfolio-heading button",table:".portfolio-table th",page:".portfolio-page"}));
await go("Administración","Configuración Retail");modules.push(await snapshot("Administración",{title:".settings-detail-hero h1",body:".settings-detail-description",input:".settings-content input",action:".settings-content button",table:".settings-content th",page:".settings-page"}));

const base=modules[0].values;
for(const module of modules.slice(1)){
  if(module.values.title){assert.equal(module.values.title.fontFamily,base.title.fontFamily,`${module.name}: familia de título`);assert.equal(module.values.title.fontSize,base.title.fontSize,`${module.name}: tamaño de título`);assert.equal(module.values.title.lineHeight,base.title.lineHeight,`${module.name}: interlineado de título`)}
  if(module.values.input){assert.equal(module.values.input.fontFamily,base.input.fontFamily,`${module.name}: familia de campo`)}
  assert.ok(module.layout.overflow<=1,`${module.name}: desbordamiento global`);
}
assert.equal(modules[0].values.page.left,modules[1].values.page.left,"Pedidos y entidades deben compartir margen exterior");
assert.equal(modules.at(-1).values.input.fontSize,"12px","Administración debe usar la escala de campos");
assert.equal(modules.at(-1).values.action.fontSize,"10.5px","Administración debe usar la escala de acciones compactas");

await page.reload({waitUntil:"domcontentloaded"});await page.locator(".top-navigation").waitFor();await go("Pedidos","Pedidos");
await page.getByRole("button",{name:/Nueva orden/}).click();await page.locator(".compact-editor,.order-dialog").waitFor();const modal=await snapshot("Modal",{title:".compact-editor h2,.dialog-header h2",field:".compact-editor input,.dialog-body input",surface:".compact-editor,.order-dialog"});await page.getByRole("button",{name:/Cerrar/}).first().click();
await page.getByRole("button",{name:/Notificaciones/}).click();const notification=await snapshot("Notificaciones",{title:".notice-panel header b",body:".notice-list em",surface:".notice-panel",filter:".notice-filters button"});await page.getByRole("button",{name:"Cerrar",exact:true}).click();
assert.equal(notification.values.surface.width,"400px");assert.equal(notification.values.surface.padding,"0px");assert.equal(notification.values.filter.height,"30px");assert.equal(notification.values.filter.fontSize,"10.5px");
await page.evaluate(()=>window.dispatchEvent(new CustomEvent("app:toast",{detail:{message:"Comprobación visual",kind:"success",duration:0}})));await page.locator(".app-toast").waitFor();await page.waitForTimeout(250);const toast=await snapshot("Toast",{body:".app-toast",icon:".app-toast>i"});assert.ok(toast.values.body.right>=12,"El toast debe conservar separación del borde");
await page.locator(".top-links").getByRole("button",{name:"Comercial",exact:true}).click();const dropdown=await snapshot("Desplegable",{item:".nav-group-menu button",surface:".nav-group-menu"});

const cdp=await context.newCDPSession(page);await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2});await page.waitForTimeout(150);const zoom=await page.evaluate(()=>({scale:visualViewport?.scale??1,overflow:document.documentElement.scrollWidth-innerWidth,title:getComputedStyle(document.querySelector(".module-intro h2")??document.body).fontSize}));assert.equal(zoom.scale,2);

const corporate=await page.evaluate(()=>{const s=getComputedStyle(document.documentElement);return{blue:s.getPropertyValue("--lc-blue").trim(),navy:s.getPropertyValue("--lc-navy").trim(),cyan:s.getPropertyValue("--lc-cyan").trim()}});
assert.deepEqual(corporate,{blue:"#0879b7",navy:"#123a58",cyan:"#0ba3ce"});
console.log(JSON.stringify({modules,shared:{modal,notification,toast,dropdown},zoom,corporate},null,2));
await browser.close();
