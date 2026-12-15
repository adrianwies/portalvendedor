import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const browser=await playwright.chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
try {
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1366,height:768}});
  const login=await page.request.post("/api/auth/login",{data:{
    userName:process.env.AIRY_TEST_USER,password:process.env.AIRY_TEST_PASSWORD,
  }});
  assert.equal(login.status(),200);
  async function get(url){
    const response=await page.request.get("/api/retail-import"+url);
    assert.ok(response.ok(),url+": "+response.status()+" "+await response.text());
    return response.json();
  }
  const statuses={};
  const first=await get("/history-page?days=0");
  for(let index=1;index<=Math.ceil(first.summary.total/first.pageSize);index++){
    const history=index===1?first:await get("/history-page?days=0&page="+index);
    const batches=await Promise.all(history.rows.map(row=>get("/imports/"+row.id)));
    history.rows.forEach((row,position)=>{
      const orders=batches[position];
      assert.equal(row.orders,orders.length);
      assert.equal(row.emitted,orders.filter(order=>order.resolution==="Issued").length);
      assert.equal(row.resolved,orders.filter(order=>["Issued","Demand","DemandLegacy"].includes(order.resolution)).length);
      assert.equal(row.state==="completed",row.orders>0&&row.resolved===row.orders);
      for(const order of orders) statuses[order.resolution]=(statuses[order.resolution]??0)+1;
    });
  }
  console.log("Lotes auditados:",first.summary.total,"Estados OC:",JSON.stringify(statuses));
  const [original,reimport]=await Promise.all([get("/imports/40002"),get("/imports/40007")]);
  for(const rows of [original,reimport]){
    assert.deepEqual(rows.map(row=>row.resolution),["Issued","DemandLegacy","DemandLegacy"]);
    assert.equal(rows[0].convertedOrderId,4042);
    assert.equal(rows[0].internalNumber,"E07-12-2026-0004");
    assert.equal((await get("/drafts/"+rows[1].demandDraftId+"/demand")).lines.reduce((sum,line)=>sum+line.unmet,0),11);
    assert.equal((await get("/drafts/"+rows[2].demandDraftId+"/demand")).lines.reduce((sum,line)=>sum+line.unmet,0),5);
  }
  await page.goto("/");
  await page.getByRole("button",{name:/Órdenes de pedido/}).first().click();
  await page.getByRole("button",{name:/Importar pedido/}).click();
  await page.getByRole("button",{name:"Historial",exact:true}).click();
  await page.getByRole("textbox",{name:/Buscar por archivo/}).fill("40002");
  const historyRow=page.getByRole("row").filter({hasText:"Lote #40002"});
  await historyRow.getByText("100 %",{exact:true}).waitFor();
  await historyRow.getByText("1 pedido emitido de 3",{exact:true}).waitFor();
  await historyRow.getByRole("button",{name:"Ver órdenes"}).click();
  assert.ok(await page.getByRole("checkbox",{name:"Seleccionar OC MK-DEMO-202612-004"}).isDisabled());
  await page.getByRole("row").filter({hasText:"MK-DEMO-202612-004"}).getByRole("button",{name:"Ver pedido"}).click();
  await page.locator(".review-dialog").getByRole("heading",{name:"E07-12-2026-0004"}).waitFor();
  await page.locator(".review-dialog header").getByRole("button",{name:"Cerrar",exact:true}).click();
  await page.getByRole("row").filter({hasText:"MK-DEMO-202612-005"}).getByRole("button",{name:"Ver demanda"}).click();
  const detail=page.getByRole("region",{name:"Detalle de demanda"});
  await detail.getByText(/no guardó una constancia separada/).waitFor();
  assert.equal(await detail.locator("tbody tr").count(),2);
  console.log("Chrome: lote original al 100 %, acceso al pedido y detalle de demanda anterior comprobados.");
} finally { await browser.close() }
