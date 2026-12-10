import assert from "node:assert/strict";
import playwright from "../web/node_modules/playwright-core/index.js";

const baseURL = process.env.AIRY_TEST_URL || "http://127.0.0.1:5183";
const user = process.env.AIRY_TEST_ADMIN;
const password = process.env.AIRY_TEST_ADMIN_PASSWORD;
if (!user || !password) throw Error("Define AIRY_TEST_ADMIN y AIRY_TEST_ADMIN_PASSWORD.");
const browser = await playwright.chromium.launch({
  executablePath: process.env.AIRY_TEST_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);
  await page.goto("/");
  const login = await page.request.post("/api/auth/login", { data: { userName: user, password } });
  assert.equal(login.status(), 200, "Inicio de sesión de administrador");
  const json = async (path) => {
    const response = await page.request.get(path);
    assert.equal(response.status(), 200, path);
    return response.json();
  };
  const [current, original, movements] = await Promise.all([
    json("/api/reports/sales-tracking?year=2025&month=11&cutoff=2025-11-30&comparisonYear=2026&mode=current"),
    json("/api/reports/sales-tracking?year=2025&month=11&cutoff=2025-11-30&comparisonYear=2026&mode=original"),
    json("/api/reports/commercial-movements?from=2025-11-01&to=2025-11-30"),
  ]);
  const cents = (amount) => Math.round(amount * 100);
  assert.equal(cents(current.totals.actualToDate), cents(original.totals.actualToDate), "Conservación entre modos");
  assert.equal(cents(current.totals.actualToDate), cents(movements.amount), "Movimiento y seguimiento concilian");
  assert.ok(movements.rows.length <= 100, "Paginación del detalle");
  assert.ok(current.rows.some((r) => r.code === "BRAND:AUTOSERVICIOS"));
  await json("/api/reports/sales-tracking/closures?year=2025&month=11");
  await json("/api/commercial-portfolio/clients?date=2026-12-10");
  await json("/api/commercial-portfolio/operations");
  await json("/api/commercial-portfolio/rules");
  await json("/api/commercial-historical-imports/");
  const template = await page.request.get("/api/commercial-historical-imports/template");
  assert.equal(template.status(), 200);
  const workbook = await template.body();
  assert.equal(workbook.subarray(0,2).toString(), "PK");
  const emptyPreview = await page.request.post("/api/commercial-historical-imports/preview", {
    multipart: { file: { name: "plantilla.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook } },
  });
  assert.equal(emptyPreview.status(), 400);
  assert.match((await emptyPreview.json()).message, /no contiene movimientos/i);
  const exportFile = await page.request.get("/api/reports/commercial-movements?from=2025-11-01&to=2025-11-30&export=true");
  assert.equal(exportFile.status(), 200);
  assert.equal((await exportFile.body()).subarray(0,2).toString(), "PK");

  await page.reload();
  await page.getByTitle("Configuración", { exact:true }).click();
  await page.getByText("Distribución de clientes", { exact:true }).first().click();
  await page.getByRole("heading", { name:"Distribución de clientes", exact:true }).last().waitFor();
  await page.getByRole("button", { name:"Previsualizar impacto" }).waitFor();
  await page.setViewportSize({ width:390, height:844 });
  assert.ok(await page.locator(".commercial-portfolio").isVisible());
  const seller = process.env.AIRY_TEST_SELLER;
  const sellerPassword = process.env.AIRY_TEST_SELLER_PASSWORD;
  if (seller && sellerPassword) {
    const sellerSession = await browser.newContext({baseURL});
    const response = await sellerSession.request.post("/api/auth/login", {data:{userName:seller,password:sellerPassword}});
    assert.equal(response.status(),200);
    assert.equal((await sellerSession.request.get("/api/commercial-portfolio/clients")).status(),403);
    assert.equal((await sellerSession.request.get("/api/commercial-historical-imports/")).status(),403);
    assert.equal((await sellerSession.request.get("/api/reports/commercial-movements?from=2025-11-01&to=2025-11-30&column=BRAND:OFICINA")).status(),403);
    const restricted = await sellerSession.request.get("/api/reports/sales-tracking?year=2025&month=11");
    assert.equal(restricted.status(),200);
    assert.ok((await restricted.json()).rows.every(r=>r.mine),"El vendedor solo recibe sus columnas");
    await sellerSession.close();
  }
  console.log("OK: conciliación entre modos, detalle, Excel, cartera responsive y permisos.");
} finally {
  await browser.close();
}
