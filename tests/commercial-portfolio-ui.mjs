import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import playwright from "../web/node_modules/playwright-core/index.js";

const browser=await playwright.chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
const prefix="QA-CARTERA-1512-";
const functionalSearch="Cliente de prueba";
const date=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Lima"});
const next=new Date(Date.now()+86400000).toLocaleDateString("sv-SE",{timeZone:"America/Lima"});
fs.mkdirSync("artifacts/cartera-clientes",{recursive:true});
try {
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1440,height:900},deviceScaleFactor:1});
  page.setDefaultTimeout(60000);
  const login=await page.request.post("/api/auth/login",{data:{userName:process.env.AIRY_TEST_USER,password:process.env.AIRY_TEST_PASSWORD}});
  assert.equal(login.status(),200);
  const endpoint="/api/commercial-portfolio";
  let serverTiming="";
  async function get(path){
    const response=await page.request.get(endpoint+path);
    serverTiming=response.headers()["server-timing"]??"";
    assert.ok(response.ok(),path+" "+response.status()+" "+(await response.text()).split("\n")[0]);
    return response.json();
  }
  async function send(path,data){
    const response=await page.request.post(endpoint+path,{data});
    serverTiming=response.headers()["server-timing"]??"";
    assert.ok(response.ok(),path+" "+response.status()+" "+(await response.text()).split("\n")[0]);
    return response.json();
  }
  const fixture=await get("/clients?search="+encodeURIComponent(functionalSearch));
  assert.equal(fixture.clients.length,3);
  const [a,b,c]=["a","b","c"].map(letter=>fixture.sellers.find(row=>row.name==="qa-cartera-1512-"+letter).id);
  const [one,two,three]=fixture.clients;
  const move=(clientId,previousUserId,sellerUserId,previousHasAssignment=true)=>({clientId,previousUserId,sellerUserId,previousHasAssignment});
  const body=changes=>({changes,effectiveDate:date,from:"2026-11-01",cutoff:"2026-11-30",confirmed:true});
  await send("/operations",body([move(one.id,null,a,false),move(two.id,null,a,false),move(three.id,null,b,false)]));

  await page.goto("/",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Abrir configuración",exact:true}).click();
  await page.getByRole("button",{name:/Distribución de clientes/}).click();
  await page.getByRole("button",{name:"Filtros",exact:true}).click();
  await page.getByLabel("Ventas desde",{exact:true}).fill("2026-11-01");
  await page.getByLabel("Ventas hasta",{exact:true}).fill("2026-11-30");
  const searchStarted=performance.now();
  await page.getByRole("textbox",{name:"Buscar cliente o vendedor"}).fill(functionalSearch);
  await page.getByText(one.code,{exact:true}).waitFor();
  await page.getByRole("button",{name:"Filtros",exact:true}).click();
  console.log("Búsqueda en Chrome, de la entrada a la fila visible (ms)",Math.round(performance.now()-searchStarted));
  await page.screenshot({path:"artifacts/cartera-clientes/cartera-claro.png"});
  async function reviewQuick(dialogName,screenshot){
    const dialog=page.getByRole("dialog",{name:dialogName,exact:true});
    await dialog.getByRole("combobox",{name:"Nuevo vendedor"}).click();
    assert.equal(await dialog.getByRole("option",{name:"qa-cartera-1512-a",exact:true}).count(),0);
    await dialog.getByRole("option",{name:"qa-cartera-1512-c",exact:true}).click();
    await dialog.getByRole("button",{name:"Ver impacto"}).click();
    await dialog.getByText("La venta neta total se conserva.").waitFor();
    await page.screenshot({path:"artifacts/cartera-clientes/"+screenshot+".png"});
    await dialog.getByRole("button",{name:"Confirmar transferencia"}).click();
    await dialog.waitFor({state:"hidden"});
  }
  await page.getByRole("button",{name:"Transferir "+one.code,exact:true}).click();
  await reviewQuick("Transferir cliente","transferencia-individual");
  assert.equal((await get("/clients?search="+one.code)).clients[0].sellerUserId,c);
  await send("/operations/"+(await get("/operations"))[0].id+"/reverse",{effectiveDate:date});
  await page.getByRole("button",{name:"Transferencias",exact:true}).click();
  await page.getByRole("button",{name:"Cartera por vendedor",exact:true}).click();
  await page.getByRole("button",{name:"Filtros",exact:true}).click();
  await page.getByLabel("Cartera al",{exact:true}).fill(next);
  await page.getByLabel("Cartera al",{exact:true}).fill(date);
  await page.getByRole("checkbox",{name:"Seleccionar "+one.code}).check();
  await page.getByRole("checkbox",{name:"Seleccionar "+two.code}).check();
  await page.getByRole("button",{name:"Transferir a otro vendedor"}).click();
  await reviewQuick("Transferir clientes","transferencia-multiple");
  assert.deepEqual((await get("/clients?search="+encodeURIComponent(functionalSearch))).clients.map(row=>row.sellerUserId),[c,c,b]);
  await send("/operations/"+(await get("/operations"))[0].id+"/reverse",{effectiveDate:date});
  await page.getByRole("button",{name:"Filtros",exact:true}).click();
  await page.locator(".portfolio-actions summary").click();
  await page.getByRole("button",{name:"Repartir cartera",exact:true}).click();
  const wizard=page.getByRole("dialog",{name:"Redistribuir cartera"});
  await wizard.getByRole("checkbox",{name:"Seleccionar "+one.code}).check();
  await wizard.getByRole("checkbox",{name:"Seleccionar "+two.code}).check();
  await wizard.getByRole("checkbox",{name:"Seleccionar "+three.code}).check();
  await page.screenshot({path:"artifacts/cartera-clientes/paso-1-seleccion.png"});
  await wizard.getByRole("button",{name:"Continuar"}).click();
  for(const [client,seller] of [[one,"b"],[two,"c"],[three,"a"]]){
    await wizard.getByRole("combobox",{name:"Nuevo responsable de "+client.code}).click();
    await wizard.getByRole("option",{name:"qa-cartera-1512-"+seller,exact:true}).click();
  }
  await page.screenshot({path:"artifacts/cartera-clientes/paso-2-responsables.png"});
  await wizard.getByRole("button",{name:"Continuar"}).click();
  await wizard.getByText(/Total antes.*Total después/).waitFor();
  await wizard.getByRole("row").filter({hasText:"qa-cartera-1512-b"}).getByText(/^S\/\s*1,?000\.00$/).first().waitFor();
  await page.screenshot({path:"artifacts/cartera-clientes/paso-3-impacto.png"});
  await wizard.getByRole("checkbox",{name:/Confirmo la reasignación/}).check();
  await wizard.getByRole("button",{name:"Confirmar redistribución"}).click();
  await wizard.waitFor({state:"hidden"});
  const moved=await get("/clients?search="+encodeURIComponent(functionalSearch));
  assert.deepEqual(moved.clients.map(row=>row.sellerUserId),[b,c,a]);

  const [operation]=await get("/operations");
  await send("/operations/"+operation.id+"/reverse",{effectiveDate:date,reason:"Prueba de reversión"});
  const reversed=await get("/clients?search="+encodeURIComponent(functionalSearch));
  assert.deepEqual(reversed.clients.map(row=>row.sellerUserId),[a,a,b]);
  await send("/operations",{...body([move(one.id,a,c)]),effectiveDate:next});
  assert.equal((await get("/clients?search="+one.code+"&date="+date)).clients[0].sellerUserId,a);
  assert.equal((await get("/clients?search="+one.code+"&date="+next)).clients[0].sellerUserId,c);
  const scheduled=(await get("/operations?scheduled=true")).find(operation=>operation.effectiveDate===next&&operation.destination==="qa-cartera-1512-c");
  assert.equal(scheduled.origin,"qa-cartera-1512-a");
  await page.getByRole("button",{name:"Transferencias",exact:true}).click();
  await page.getByRole("row").filter({hasText:"qa-cartera-1512-c"}).first().waitFor();
  await page.getByRole("button",{name:"Historial",exact:true}).click();
  await page.getByRole("row").filter({hasText:"Aplicada"}).first().waitFor();
  await page.getByRole("button",{name:"Cartera por vendedor",exact:true}).click();

  const conflict=await page.request.put("/api/workflow/users/"+a+"/status",{data:{active:false}});
  assert.equal(conflict.status(),409);
  assert.equal((await conflict.json()).current,2);
  const optIn=await page.request.put("/api/workflow/users/"+a+"/status",{data:{active:false,keepPending:true}});
  assert.ok(optIn.ok(),await optIn.text());
  const pending=await get("/clients?search="+encodeURIComponent(functionalSearch)+"&unassigned=true");
  assert.equal(pending.clients.length,2);
  assert.ok(pending.clients.every(row=>row.sellerUserId===a&&!row.sellerActive));

  const invalid=await page.request.post(endpoint+"/read-distribution?effectiveDate="+date,{multipart:{
    file:{name:"invalido.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from("archivo de prueba inválido")},
  }});
  assert.equal(invalid.status(),400);
  const template=await page.request.get(endpoint+"/template?effectiveDate="+date);
  assert.ok(template.ok());
  assert.match(template.headers()["content-type"],/spreadsheetml/);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"airy-portfolio-"));
  try {
    async function excel(rows){
      const filename=path.join(temp,"cartera.xlsx");
      fs.writeFileSync(filename,await template.body());
      const data=[["CODIGO_CLIENTE","NUEVO_VENDEDOR"],...rows].map((row,index)=>
        `<row r="${index+1}">${row.map((value,column)=>`<c r="${"AB"[column]}${index+1}" t="inlineStr"><is><t>${value}</t></is></c>`).join("")}</row>`
      ).join("");
      fs.writeFileSync(path.join(temp,"sheet.xml"),`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`);
      execFileSync("powershell.exe",["-NoProfile","-Command",
        "Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::Open((Join-Path $PWD 'cartera.xlsx'),'Update'); try { $zip.GetEntry('xl/worksheets/sheet1.xml').Delete(); [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $PWD 'sheet.xml'),'xl/worksheets/sheet1.xml') } finally { $zip.Dispose() }"],{cwd:temp});
      return page.request.post(endpoint+"/read-distribution?effectiveDate="+date,{multipart:{
        file:{name:"cartera.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:fs.readFileSync(filename)},
      }});
    }
    const proposed=await excel([[two.code,""],[three.code,"qa-cartera-1512-c"]]);
    assert.equal(proposed.status(),200);
    const {changes,errors}=await proposed.json();
    assert.equal(errors.length,0);
    assert.equal(changes.length,1);
    assert.equal((await get("/clients?search="+three.code)).clients[0].sellerUserId,b);
    const contradictory=await excel([[three.code,"qa-cartera-1512-c"],[three.code,"qa-cartera-1512-b"]]);
    assert.equal(contradictory.status(),400);
    assert.match((await contradictory.json()).message,/Fila 3.*repetido/);
    const unknown=await excel([["QA-CLIENTE-INEXISTENTE","qa-cartera-1512-c"]]);
    assert.equal((await unknown.json()).errors[0].row,2);
    const applied=await send("/operations",body(changes));
    assert.equal((await get("/clients?search="+three.code)).clients[0].sellerUserId,c);
    assert.equal((await get("/clients?search="+two.code)).clients[0].sellerUserId,a);
    await send("/operations",body([move(three.id,c,b)]));
    const stale=await page.request.post(endpoint+"/operations/"+applied.id+"/reverse",{data:{effectiveDate:date}});
    assert.equal(stale.status(),409);
    assert.equal((await get("/clients?search="+three.code)).clients[0].sellerUserId,b);
    const concurrent=await Promise.all([c,null].map(sellerUserId=>page.request.post(endpoint+"/operations",{
      data:body([move(three.id,b,sellerUserId)]),
    })));
    assert.deepEqual(concurrent.map(result=>result.status()).sort(),[200,409]);
    console.log("Excel válido, conflicto en fila 3, cliente desconocido en fila 2 y reversión obsoleta bloqueada.");
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  await page.evaluate(()=>{document.documentElement.dataset.theme="dark";});
  await page.screenshot({path:"artifacts/cartera-clientes/cartera-oscuro.png"});
  if(process.env.AIRY_SKIP_PORTFOLIO_BENCHMARK==="1")process.exitCode=0;
  else {
  const samples=[];
  const measure=async (action)=>{
    const start=performance.now();
    const result=await action();
    return [result,Math.round(performance.now()-start),serverTiming];
  };
  let collected=[];
  let pageIndex=1;
  for(const count of [10,100,500]){
    while(collected.length<count){
      const result=await get("/clients?search="+prefix+"PERF-&page="+pageIndex++);
      assert.ok(result.clients.length);
      collected.push(...result.clients);
    }
    const clients=collected.splice(0,count);
    let previous=null;
    for(const [run,target] of [b,c,b].entries()){
      const [,searchMs,searchBackend]=await measure(()=>get("/clients?search="+prefix+"PERF-"));
      const payload=body(clients.map(row=>move(row.id,previous,target)));
      const [impact,previewMs,previewBackend]=await measure(()=>send("/preview",payload));
      assert.equal(impact.totalBefore,impact.totalAfter);
      const [,confirmMs,confirmBackend]=await measure(()=>send("/operations",payload));
      const [report,trackingMs]=await measure(()=>page.request.get("/api/reports/sales-tracking?year=2026&month=11&cutoff=2026-11-30&mode=current"));
      assert.ok(report.ok(),await report.text());
      previous=target;
      samples.push({count,run:run+1,searchMs,previewMs,confirmMs,trackingMs});
      console.log(JSON.stringify({count,run:run+1,searchBackend,previewBackend,confirmBackend}));
    }
  }
  console.table(samples);
  for(const count of [10,100,500]){
    const rows=samples.filter(row=>row.count===count);
    const median=Object.fromEntries(["searchMs","previewMs","confirmMs","trackingMs"].map(key=>
      [key,rows.map(row=>row[key]).sort((a,b)=>a-b)[1]]));
    console.log(JSON.stringify({count,median}));
  }
  }
  console.log("Chrome/API: reparto entre vendedores, intercambio, reversión, vigencia futura, retiro, plantilla y Excel inválido.");
} finally { await browser.close() }
