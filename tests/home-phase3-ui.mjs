import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {fileURLToPath} from "node:url";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL=process.env.AIRY_TEST_URL??"http://127.0.0.1:5183";
const chrome=process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe";
const output=new URL("../artifacts/inicio-fase3-2026-12-18/",import.meta.url),shot=name=>fileURLToPath(new URL(name,output));
await fs.mkdir(output,{recursive:true});
const browser=await playwright.chromium.launch({headless:true,executablePath:chrome});
const profiles=[
 {name:"admin",password:"DemoAdmin#2026!",role:"Admin",label:"administrador"},
 {name:"vendedor",password:"DemoSeller#2026!",role:"Seller",label:"vendedor"},
 {name:"alfredo",password:"DemoApprover#2026!",role:"Approver",approvalArea:"Commercial",label:"comercial"},
 {name:"admin",password:"DemoAdmin#2026!",role:"Approver",approvalArea:"Credits",label:"creditos",temporary:true},
 {name:"admin",password:"DemoAdmin#2026!",role:"Billing",label:"facturacion",temporary:true},
 {name:"admin",password:"DemoAdmin#2026!",role:"Warehouse",label:"almacen",temporary:true},
];
async function open(config,viewport={width:1440,height:900},theme="light"){
 const context=await browser.newContext({baseURL,viewport,serviceWorkers:"block"});
 const login=await context.request.post("/api/auth/login",{data:{userName:config.name,password:config.password}});assert.equal(login.status(),200);
 if(config.temporary)await context.route("**/api/auth/me",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({user:`temporal-${config.label}`,role:config.role,sellerCode:"",approvalArea:config.approvalArea??""})}));
 await context.addInitScript(value=>{localStorage.setItem("lc.theme",value);localStorage.setItem("airy-theme",value)},theme);
 const page=await context.newPage();await page.goto("/",{waitUntil:"domcontentloaded"});await page.locator(".home-page").waitFor();await page.waitForFunction(()=>document.querySelector(".home-metric strong")?.textContent!=="—");return{context,page};
}
const results=[];
try{
 for(const profile of profiles){
  const {context,page}=await open(profile);assert.equal(await page.getByRole("heading",{name:"Inicio",exact:true}).count(),1);assert.equal(await page.locator(".bi-tabs").count(),0);assert.equal(await page.locator(".home-metric").count()>0,true);
  const nav=await page.locator(".top-links").innerText();assert.match(nav,/Comercial/);
  if(["Admin","Seller"].includes(profile.role))assert.equal(await page.getByRole("button",{name:/Nueva orden/}).count(),1);else assert.equal(await page.getByRole("button",{name:/Nueva orden/}).count(),0);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);assert.ok(overflow<=1,`${profile.label}: desbordamiento ${overflow}px`);
  await page.screenshot({path:shot(`${profile.label}-claro-1440x900.png`),fullPage:true});if(profile.role==="Seller"){await page.getByRole("button",{name:/Nueva orden/}).click();await page.locator(".orders-page").waitFor();await page.locator(".compact-backdrop").waitFor();await page.locator(".compact-editor").getByRole("button",{name:"Cerrar",exact:true}).click();await page.getByRole("button",{name:"Inicio",exact:true}).click();await page.locator(".home-page").waitFor()}await page.getByRole("button",{name:"Comercial",exact:true}).click();await page.getByRole("menuitem",{name:"Análisis comercial",exact:true}).waitFor();
  results.push({profile:profile.label,mode:profile.temporary?"identidad temporal autorizada":"cuenta local",metrics:await page.locator(".home-metric").count(),overflow});await context.close();
 }
 for(const theme of ["light","dark"])for(const [width,height] of [[1920,1080],[1600,900],[1440,900],[1366,768],[1280,720],[390,844]]){
  const {context,page}=await open(profiles[0],{width,height},theme);const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);assert.ok(overflow<=1,`${theme} ${width}x${height}: ${overflow}px`);if(width===1920||width===390)await page.screenshot({path:shot(`admin-${theme}-${width}x${height}.png`),fullPage:true});await context.close();
 }
 const {context,page}=await open(profiles[0]);const home=await page.evaluate(()=>({nodes:document.querySelectorAll("*").length,resources:performance.getEntriesByType("resource").length,height:document.documentElement.scrollHeight}));await page.getByRole("button",{name:"Comercial",exact:true}).click();await page.getByRole("menuitem",{name:"Análisis comercial",exact:true}).click();await page.locator(".bi-page").waitFor();for(const label of ["Resumen general","Ventas y pedidos","Vendedores y clientes","Stock y demanda","Aprobaciones"])await page.getByRole("button",{name:label,exact:true}).waitFor();const analysis=await page.evaluate(()=>({nodes:document.querySelectorAll("*").length,resources:performance.getEntriesByType("resource").length,height:document.documentElement.scrollHeight}));await page.screenshot({path:shot("analisis-comercial.png"),fullPage:true});const november=await context.request.get("/api/reports/commercial-movements?from=2026-11-01&to=2026-11-30&portfolioDate=2026-12-16&page=1");assert.equal(november.status(),200);const data=await november.json();assert.equal(data.count,2985);assert.equal(Number(data.amount),2459697.42);await context.close();
 console.log(JSON.stringify({profiles:results,responsiveChecks:12,home,analysis,november:{count:2985,amount:2459697.42}},null,2));
}finally{await browser.close()}
