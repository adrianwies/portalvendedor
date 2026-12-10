import assert from "node:assert/strict";
import { createRequire } from "node:module";
import playwright from "../web/node_modules/playwright-core/index.js";

const require = createRequire(new URL("../web/package.json",import.meta.url));
const { unzipSync,zipSync,strFromU8,strToU8 } = require("fflate");
const prefix=process.env.AIRY_IMPORT_FIXTURE;
if(!/^AIRY_QA_[A-Z0-9]{8,20}$/.test(prefix??""))throw Error("Define un prefijo de prueba AIRY_QA_ seguido de 8–20 caracteres alfanuméricos.");
const api=await playwright.request.newContext({baseURL:"http://127.0.0.1:5183"});
const root="/api/commercial-historical-imports";
const xml=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
try{
  const login=await api.post("/api/auth/login",{data:{userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD}});
  assert.equal(login.status(),200);
  const clients=await (await api.get("/api/commercial-portfolio/clients")).json();
  const sellers=await (await api.get("/api/sellers")).json();
  const client=clients.clients[0].code,seller=sellers[0].code;
  const template=await (await api.get(root+"/template")).body();
  const stage=async (name,amount)=>{
    const parts=unzipSync(template);
    const rows=[
      [prefix+"_1","2098-11-26",prefix+"_DOC",client,seller,"QA-PRODUCTO","LICORES",amount,195],
      [prefix+"_2","2098-11-26",prefix+"_DOC",client,seller,"QA-PRODUCTO","MENAJE",-20,-25],
    ].map((values,index)=>{
      const n=index+2;
      return `<row r="${n}">${values.map((value,col)=>`<c r="${String.fromCharCode(65+col)}${n}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`).join("")}</row>`;
    }).join("");
    const sheet="xl/worksheets/sheet1.xml";
    parts[sheet]=strToU8(strFromU8(parts[sheet]).replace("A1:K1","A1:K3").replace("</sheetData>",rows+"</sheetData>"));
    const response=await api.post(root+"/preview",{multipart:{file:{name:`${prefix}_${name}.xlsx`,mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(zipSync(parts))}}});
    assert.equal(response.status(),200,await response.text());
    const report=await response.json();console.log("Fixture",report.id);
    return report;
  };
  const confirm=(report,allowCorrections=false,reason="")=>api.post(`${root}/${report.id}/confirm`,{data:{allowCorrections,reason,fingerprint:report.fingerprint}});
  const first=await stage("initial",100);
  assert.equal(first.totals.find(x=>x.state==="Válido")?.amount,80);
  const result=await confirm(first);
  assert.equal(result.status(),200,await result.text());assert.equal((await result.json()).applied,2);
  const duplicate=await stage("duplicate",100);
  assert.equal(duplicate.totals.find(x=>x.state==="Duplicado")?.count,2);
  const revision=await stage("revision",125);
  assert.equal(revision.totals.find(x=>x.state==="Corrección")?.count,1);
  assert.equal((await confirm(revision)).status(),409);
  const corrected=await confirm(revision,true,"Corrección sintética de prueba");
  assert.equal(corrected.status(),200,await corrected.text());assert.equal((await corrected.json()).applied,1);
  const report=await (await api.get(`/api/reports/commercial-movements?from=2098-11-01&to=2098-11-30&search=${prefix}`)).json();
  assert.equal(report.amount,105);assert.equal(report.count,2);
  console.log("OK: importación, detección de duplicados, revisión explícita y VN neto concilian.");
}finally{await api.dispose();}
