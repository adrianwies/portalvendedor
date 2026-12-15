import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const { AIRY_TEST_USER, AIRY_TEST_PASSWORD } = process.env;
assert.ok(AIRY_TEST_USER && AIRY_TEST_PASSWORD);
const browser = await playwright.chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
});

try {
  const page = await browser.newPage({ baseURL: "http://127.0.0.1:5183" });
  page.setDefaultTimeout(12000);
  const login = await page.request.post("/api/auth/login", {
    data: { userName: AIRY_TEST_USER, password: AIRY_TEST_PASSWORD },
  });
  assert.equal(login.status(), 200);
  const history = await (await page.request.get("/api/retail-import/history")).json();
  const fixture = history.find(row => row.fileName === "QA-Retail-Lote-1512.xlsx");
  assert.ok(fixture, "Se necesita el lote sintético local de 4 OC y 10 unidades.");
  const getOrders = async () => (await page.request.get("/api/retail-import/imports/" + fixture.id)).json();
  const row = n => page.getByRole("row").filter({ hasText: "QA-LOTE-00" + n });
  await page.goto("/");
  await page.getByRole("button", { name: /Órdenes de pedido/ }).first().click();
  await page.getByRole("button", { name: /Importar pedido/ }).click();
  await page.getByRole("button", { name: "Historial", exact: true }).click();
  await page.getByRole("textbox", { name: /Buscar por archivo/ }).fill(fixture.fileName);
  await page.locator(".retail-history-table tbody tr").filter({ hasText: fixture.fileName })
    .getByRole("button", { name: "Continuar" }).click();
  const sufficient = process.env.AIRY_TEST_SUFFICIENT === "1";
  if (sufficient) {
    const [, second] = await getOrders();
    await page.route("**/api/retail-import/drafts/" + second.draftId + "/emit", route =>
      route.fulfill({ status: 503, json: { message: "Servicio temporalmente no disponible" } }), { times: 1 });
  }
  await page.getByRole("checkbox", { name: "Seleccionar todos los borradores disponibles" }).check();
  await page.getByRole("button", { name: "Emitir seleccionados (4)" }).click();
  if (sufficient) {
    await row(2).getByText("Error de emisión", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Emitir seleccionados (1)" }).click();
    await page.getByText("Proceso completado", { exact: true }).waitFor();
    assert.equal((await getOrders()).filter(order => order.convertedOrderId).length, 4);
    console.log("Chrome: los cuatro pedidos se emitieron y el lote quedó completado.");
  } else {
  await row(2).getByText("Requiere revisión", { exact: true }).waitFor();
  await row(3).getByText("Requiere revisión", { exact: true }).waitFor();
  await row(4).getByText("Emitido", { exact: true }).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Stock insuficiente" }).count(), 0);
  const firstPass = await getOrders();
  assert.deepEqual(firstPass.map(order => !!order.convertedOrderId), [true, false, false, true]);
  assert.deepEqual(firstPass.map(order => order.issueState), [null, "Stock", "Stock", null]);
  assert.equal((await page.request.post("/api/retail-import/drafts/" + firstPass[0].draftId + "/emit")).status(), 404);
  const unconfirmed=await (await page.request.get("/api/retail-import/drafts/"+firstPass[1].draftId)).json();
  const blocked=await page.request.post("/api/orders",{data:{
    clientId:unconfirmed.header.client.id,sellerCode:unconfirmed.header.sellerCode,retailDraftId:firstPass[1].draftId,
    items:[{productCode:unconfirmed.lines[0].code,boxes:0,units:3,unitPrice:4,requestedUnits:6,stockSnapshotUnits:3}],
  }});
  assert.equal(blocked.status(),400);
  assert.match((await blocked.json()).message,/Confirma el ajuste/);

  await page.reload();
  const nav = page.getByRole("button", { name: /Órdenes de pedido/ }).first();
  if (!await row(2).isVisible()) await nav.click();
  await row(2).getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Emitir orden", exact: true }).click();
  await page.getByRole("button", { name: "Aceptar ajuste" }).click();
  await page.getByRole("button", { name: "Emitir orden", exact: true }).click();
  await row(2).getByText("Emitido", { exact: true }).waitFor();
  await row(3).getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Emitir orden", exact: true }).click();
  await page.getByRole("button", { name: "Aceptar ajuste" }).click();
  await page.getByRole("button", { name: "Emitir orden", exact: true }).click();
  await page.getByText("Lote gestionado", { exact: true }).waitFor();
  const final = await getOrders();
  assert.equal(final.filter(order => order.convertedOrderId).length, 3);
  assert.equal(final[1].adjusted, true);
  assert.equal(final[2].demandOnly, true);
  const demand=await (await page.request.get("/api/retail-import/drafts/"+final[2].demandDraftId+"/demand")).json();
  assert.ok(demand.confirmedAt);
  assert.equal(demand.lines[0].unmet,6);
  console.log("Chrome: emisión parcial, competencia por stock, revisión manual, recarga y cierre comprobados.");
  }
} finally {
  await browser.close();
}
