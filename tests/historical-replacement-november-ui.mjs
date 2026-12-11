import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import playwright from "../web/node_modules/playwright-core/index.js";

const file=process.env.AIRY_HISTORICAL_SQL;
if(!file)throw Error("Define AIRY_HISTORICAL_SQL con el archivo de origen.");
const source=await readFile(file,"utf8");
const block=source.split("INSERT INTO #ControlSeguimientoNoviembre")[1].split("-- Validacion interna")[0];
const controls=[...block.matchAll(/\((202[56]), 11, N'([^']+)', (-?\d+\.\d{2})\)/g)];
assert.equal(controls.length,32);
const browser=await playwright.chromium.launch({
  executablePath:process.env.AIRY_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try{
  const page=await browser.newPage({baseURL:"http://127.0.0.1:5183",viewport:{width:1600,height:1000}});
  const response=await page.request.post("/api/auth/login",{data:{
    userName:process.env.AIRY_TEST_ADMIN,password:process.env.AIRY_TEST_ADMIN_PASSWORD,
  }});
  assert.equal(response.status(),200);
  await page.goto("/");
  await page.getByRole("button",{name:"Seguimiento mensual",exact:true}).click();
  const selectYear=page.getByRole("combobox",{name:"Año",exact:true});
  await page.getByRole("combobox",{name:"Mes",exact:true}).selectOption("11");
  const table=page.locator(".st-matrix table").last();
  const formatter=new Intl.NumberFormat("es-PE",{maximumFractionDigits:2});
  for(const year of ["2025","2026"]){
    await selectYear.selectOption(year);
    await page.waitForFunction(y=>document.querySelector(".st-query-period-fields input[type=date]")?.value===y+"-11-30",year);
    const expected=Object.fromEntries(controls.filter(m=>m[1]===year).map(m=>[m[2],Number(m[3])]));
    await table.locator("tr.actualToDate td").last().getByRole("button").filter({hasText:formatter.format(expected["TOTAL GENERAL"])}).waitFor();
    const [header,values]=await table.evaluate(el=>[
      Array.from(el.querySelectorAll("thead th"),x=>x.textContent.trim().toUpperCase()),
      Array.from(el.querySelectorAll("tr.actualToDate td"),x=>x.textContent.trim()),
    ]);
    const find=name=>header.indexOf(name);
    for(const [name,amount] of Object.entries(expected)){
      if(name==="TOTAL")continue; // The sheet also has a subtotal excluding Oficina and Limpieza.
      const col=find(name==="HOTELES"?"ROMMEL":name==="TOTAL GENERAL"?"TOTAL":name==="AUTOSERVICIOS"?"RETAIL":name);
      assert.ok(col>0,`${year} ${name} visible en Chrome`);
      assert.equal(values[col-1].trim(),formatter.format(amount),`${year} ${name}`);
    }
    await table.locator("tr.actualToDate td").nth(find("RETAIL")-1).getByRole("button").click();
    const detail = page.getByRole("dialog");
    const retailAmount = expected.AUTOSERVICIOS.toLocaleString("es-PE", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    await detail.getByText(`S/ ${retailAmount}`, { exact: true }).waitFor();
    await detail.locator("tbody tr").first().waitFor();
    assert.equal(await detail.getByRole("combobox").count(),0);
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "hidden" });
    console.log(`Chrome ${year}-11: ${formatter.format(expected["TOTAL GENERAL"])}; todos los vendedores y grupos coinciden.`);
  }
}finally{await browser.close();}
