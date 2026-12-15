import { useEffect, useRef, useState } from "react";
import { OrderTermsFields, validateTerms, type OrderTerms } from "./OrderTerms";
import "./order-editor.css";
import "./order-density.css";
import { RecordPicker } from "./RecordPicker";
import { HorizontalScroller } from "./HorizontalScroller";
import { showToast } from "./Toast";
import "./order-lookups.css";
import "./order-table-responsive.css";
type Product = {
  code: string;
  description: string;
  size: string;
  pack: number;
  stock: number;
  stockUnits: number;
  unitPrice: number;
};
type Client = {
  id: number;
  code: string;
  name: string;
  ruc: string;
  fiscalAddress: string;
  deliveryAddress: string;
  paymentTerms: string;
  sellerCode?: string;
};
type Line = Product & { rowId: string; boxes: number; units: number; price: number; comment: string };
type StockCheck = { productCode:string;description:string;pack:number;requestedUnits:number;availableUnits:number;issuedUnits:number;unmetUnits:number };
const stockLabel=(stockUnits:number,pack:number)=>`${Math.floor(stockUnits/Math.max(pack,1))} cajas + ${stockUnits%Math.max(pack,1)} unidades`;
const req = async (path: string, init?: RequestInit) => {
  const r = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!r.ok) { const message=(await r.json().catch(()=>({message:"No se pudo completar la operación."}))).message; showToast(message,/stock/i.test(message)?"warning":"error"); throw Error(message); }
  return r.json();
};
export function OrderEditor({
  close,
  saved,
  initialData,
}: {
  close: () => void;
  saved: (result?: any) => void;
  initialData?: any;
}) {
  const [terms, setTerms] = useState<OrderTerms>({ condition: "Sale" });
  const [client, setClient] = useState<Client>(),
    [sellerCode, setSellerCode] = useState(""),
    [sellerName, setSellerName] = useState(""),
    [clientPicker, setClientPicker] = useState(false),
    [sellerPicker, setSellerPicker] = useState(false),
    [lines, setLines] = useState<Line[]>([]),
    [picker, setPicker] = useState(false),
    [notes, setNotes] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [stockWarning,setStockWarning]=useState<StockCheck[]>(),
    [originalRequested,setOriginalRequested]=useState<Record<string,number>>({}),
    [confirmedSignature,setConfirmedSignature]=useState("");
  useEffect(()=>{
    if(!initialData)return;
    const header=initialData.header;
    setClient(header.client);
    setSellerCode(header.sellerCode||"");
    setNotes(`Importado de ${header.retailer} · OC ${header.externalOrderNumber}`);
    const importedLines=(initialData.lines||[]).map((x:any)=>({...x,boxes:Math.floor(x.requestedUnits/x.pack),units:x.requestedUnits%x.pack,rowId:`retail-${x.code}-${crypto.randomUUID()}`,stock:Number(x.stockUnits||0),stockUnits:Number(x.stockUnits||0),unitPrice:Number(x.price||0),price:Number(x.price||0),comment:""}));
    setLines(importedLines);
    setOriginalRequested(Object.fromEntries(importedLines.filter((x:any)=>x.requestedUnits!=null).map((x:any)=>[x.code,Number(x.requestedUnits)])));
  },[initialData]);
  const productTable = useRef<HTMLDivElement>(null);
  const [tableEdge, setTableEdge] = useState({ left: true, right: false });
  const syncTableEdge = () => {
    const table = productTable.current;
    if (!table) return;
    setTableEdge({
      left: table.scrollLeft <= 2,
      right: table.scrollLeft + table.clientWidth >= table.scrollWidth - 2,
    });
  };
  const moveTable = (direction: -1 | 1) => {
    const table = productTable.current;
    if (!table) return;
    table.scrollBy({ left: direction * table.clientWidth * 0.72, behavior: "smooth" });
  };
  useEffect(() => {
    const frame = requestAnimationFrame(syncTableEdge);
    window.addEventListener("resize", syncTableEdge);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", syncTableEdge);
    };
  }, [lines.length]);
  useEffect(() => {
    if (!sellerCode) return setSellerName("");
    req("/sellers?q=" + encodeURIComponent(sellerCode)).then((rows) => {
      const exact = rows.find(
        (x: any) => x.code.toLowerCase() === sellerCode.toLowerCase(),
      );
      setSellerName(exact?.name ?? "Código no encontrado");
    });
  }, [sellerCode]);
  const lineUnits = (line: Line) => line.boxes * line.pack + line.units;
  const total = lines.reduce((s, l) => s + lineUnits(l) * l.price, 0);
  const emit = async () => {
    if (busy) return;
    const termsError = validateTerms(terms);
    if (termsError) { showToast(termsError, "warning"); return; }
    if (!client) { showToast("Selecciona un cliente antes de emitir el pedido.", "warning"); return; }
    if (!sellerCode || sellerName === "Código no encontrado") { showToast("Selecciona un código de vendedor válido.", "warning"); return; }
    if (!lines.length) { showToast("Agrega al menos un producto al pedido.", "warning"); return; }
    const invalidQuantity = lines.find((line) => line.boxes < 0 || line.units < 0 || !Number.isInteger(line.boxes) || !Number.isInteger(line.units) || (!originalRequested[line.code]&&line.boxes + line.units <= 0));
    if (invalidQuantity) { showToast(`Ingresa cajas o unidades válidas para ${invalidQuantity.description}.`, "warning"); return; }
    setBusy(true);
    setError("");
    try {
      const requested=lines.map(l=>({productCode:l.code,unitPrice:l.price,boxes:0,units:originalRequested[l.code]??lineUnits(l)}));
      const validation:{items:StockCheck[]}=await req("/orders/stock-validation",{method:"POST",body:JSON.stringify({items:requested})});
      const shortages=validation.items.filter(x=>x.unmetUnits>0);
      const signature=validation.items.map(x=>`${x.productCode}:${x.requestedUnits}:${x.availableUnits}`).join("|");
      if((shortages.length>0||confirmedSignature)&&signature!==confirmedSignature){setStockWarning(validation.items);setBusy(false);return;}
      const created=await req("/orders", {
        method: "POST",
        body: JSON.stringify({
          retailDraftId: initialData?.header?.id,
          stockAdjustmentConfirmed: shortages.length>0&&confirmedSignature===signature,
          clientId: client!.id,
          clientName: client!.name,
          clientCode: client!.code,
          clientRuc: client!.ruc,
          fiscalAddress: client!.fiscalAddress,
          sellerCode,
          deliveryAddress: client!.deliveryAddress,
          deliveryNotes: notes,
          terms,
          paymentTerms: client!.paymentTerms,
          items: lines.map((l) => {
            const checked=validation.items.find(x=>x.productCode===l.code)!;
            return ({
            productCode: l.code,
            unitPrice: l.price,
            boxes: l.boxes,
            units: l.units,
            requestedUnits:checked.requestedUnits,
            stockSnapshotUnits:checked.availableUnits,
          })}),
        }),
      });
      showToast(lines.every(l=>lineUnits(l)===0)?"Demanda no atendida registrada; no se generó una orden vacía.":shortages.length?"Orden emitida y demanda no atendida registrada.":"Orden emitida correctamente.","success");
      saved(created);
    } catch (e: any) {
      setError(e.message);
      if(/stock cambió/i.test(e.message))setConfirmedSignature("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="compact-backdrop">
      <div className="compact-editor">
        <header>
          <div>
            <h2>Datos de la orden</h2>
            <p>
              Completa la información y selecciona productos con stock
              disponible.
            </p>
          </div>
          <button onClick={close}>Cerrar</button>
        </header>
        <div className="compact-scroll">
          <section className="compact-card order-fields">
            <label className="client-field">
              Cliente
              <div className="compact-lookup">
                <input
                  value={client ? `${client.code} · ${client.name}` : ""}
                  readOnly
                  placeholder="Selecciona un cliente"
                />
                <button
                  type="button"
                  onClick={() => setClientPicker(true)}
                  aria-label="Buscar cliente"
                >
                  ⌕
                </button>
              </div>
            </label>
            <label className="wide">
              Razón social / nombre del cliente
              <input value={client?.name || ""} onChange={e=>client&&setClient({...client,name:e.target.value})} disabled={!client} />
            </label>
            <label>
              Código de cliente
              <input value={client?.code || ""} onChange={e=>client&&setClient({...client,code:e.target.value})} />
            </label>
            <label>
              Fecha
              <input value={new Date().toLocaleDateString("es-PE")} readOnly />
            </label>
            <label className="seller-order-field">
              Cód. vendedor
              <div className="compact-lookup">
                <input
                  value={sellerCode}
                  onChange={(e) => setSellerCode(e.target.value)}
                  placeholder="Código"
                />
                <button
                  type="button"
                  onClick={() => setSellerPicker(true)}
                  aria-label="Buscar vendedor"
                >
                  ⌕
                </button>
              </div>
              <small>{sellerName || "Selecciona o escribe un código"}</small>
            </label>
            <label>
              RUC
              <input value={client?.ruc || ""} onChange={e=>client&&setClient({...client,ruc:e.target.value})} />
            </label>
            <label>
              Forma de pago
              <input value={client?.paymentTerms || ""} onChange={e=>client&&setClient({...client,paymentTerms:e.target.value})} />
            </label>
            <label className="wide">
              Dirección fiscal
              <input value={client?.fiscalAddress || ""} onChange={e=>client&&setClient({...client,fiscalAddress:e.target.value})} />
            </label>
            <label className="wide">
              Dirección de entrega
              <input value={client?.deliveryAddress || ""} onChange={e=>client&&setClient({...client,deliveryAddress:e.target.value})} />
            </label>
          </section>
          <OrderTermsFields value={terms} change={setTerms} request={req}/>
          <section className="compact-card products-card">
            <div className="compact-section-head">
              <div>
                <h3>Productos de la orden</h3>
                <p>
                  Selecciona y edita los productos directamente en la tabla.
                </p>
              </div>
              <button onClick={() => setPicker(true)}>+ Agregar ítem</button>
            </div>
            <div className="compact-table">
              <div
                className="compact-table-scroll"
                ref={productTable}
                onScroll={syncTableEdge}
              >
                <table>
                <thead>
                  <tr>
                    <th>Código / Producto</th>
                    <th>Descripción comercial</th>
                    <th>Cajas</th>
                    <th>Unidades</th>
                    <th>Stock disponible</th>
                    <th>Size</th>
                    <th>Pack</th>
                    <th>Precio de venta</th>
                    <th>Importe</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, n) => (
                    <tr key={l.rowId}>
                      <td>
                        <b>{l.code}</b>
                        <button
                          className="mini-search"
                          onClick={() => setPicker(true)}
                        >
                          ⌕
                        </button>
                      </td>
                      <td>{l.description}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={l.boxes}
                          onChange={(e) =>
                            setLines(
                              lines.map((x, i) =>
                                i === n
                                  ? { ...x, boxes: +e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </td>
                      <td><input type="number" min="0" step="1" value={l.units} onChange={e=>setLines(lines.map((x,i)=>i===n?{...x,units:+e.target.value}:x))}/></td>
                      <td><b>{stockLabel(l.stockUnits,l.pack)}</b></td>
                      <td>{l.size || "—"}</td>
                      <td>{l.pack}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step=".01"
                          value={l.price}
                          onChange={(e) =>
                            setLines(
                              lines.map((x, i) =>
                                i === n ? { ...x, price: +e.target.value } : x,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <b>S/ {(lineUnits(l) * l.price).toFixed(2)}</b>
                      </td>
                      <td>
                        <button
                          className="line-remove"
                          onClick={() =>
                            setLines(lines.filter((_, i) => i !== n))
                          }
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
                {!lines.length && (
                  <div className="compact-empty">
                    Agrega una fila para seleccionar productos disponibles.
                  </div>
                )}
              </div>
              <nav className="table-scroll-nav" aria-label="Desplazar tabla de productos">
                {!tableEdge.left && (
                  <button
                    type="button"
                    onClick={() => moveTable(-1)}
                    aria-label="Ver columnas anteriores"
                  >
                    ‹
                  </button>
                )}
                {!tableEdge.right && (
                  <button
                    type="button"
                    onClick={() => moveTable(1)}
                    aria-label="Ver columnas siguientes"
                  >
                    ›
                  </button>
                )}
              </nav>
              <div className="table-summary">
                <span>{lines.length} producto(s)</span>
                <b>Total: S/ {total.toFixed(2)}</b>
              </div>
            </div>
          </section>
          <section className="compact-card">
            <label>
              Observaciones de entrega
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Horario, referencia o indicaciones de entrega"
              />
            </label>
          </section>
        </div>
        <footer>
          <span className="editor-total">
            TOTAL <b>S/ {total.toFixed(2)}</b>
          </span>
          {error && <span className="editor-error">{error}</span>}
          <button className="secondary" onClick={close}>
            Cancelar
          </button>
          <button
            disabled={busy}
            onClick={emit}
          >
            {busy ? "Emitiendo..." : "Emitir orden"}
          </button>
        </footer>
      </div>
      {picker && (
        <ProductPicker
          close={() => setPicker(false)}
          choose={(p) => {
            if(lines.some(line=>line.code===p.code)){showToast("El producto ya está agregado; modifica sus cajas y unidades en la misma fila.","info");setPicker(false);return;}
            setLines([
              ...lines,
              { ...p, rowId: crypto.randomUUID(), boxes: 0, units: 1, price: p.unitPrice, comment: "" },
            ]);
            setPicker(false);
          }}
        />
      )}
      {clientPicker && (
        <RecordPicker
          kind="client"
          close={() => setClientPicker(false)}
          choose={(row) => {
            setClient(row);
            setClientPicker(false);
          }}
        />
      )}
      {sellerPicker && (
        <RecordPicker
          kind="seller"
          close={() => setSellerPicker(false)}
          choose={(row) => {
            setSellerCode(row.code);
            setSellerName(row.name);
            setSellerPicker(false);
          }}
        />
      )}
      {stockWarning&&<StockWarningDialog items={stockWarning} close={()=>setStockWarning(undefined)} accept={()=>{
        const originals={...originalRequested};stockWarning.forEach(x=>originals[x.productCode]=x.requestedUnits);setOriginalRequested(originals);
        setLines(lines.map(l=>{const x=stockWarning.find(s=>s.productCode===l.code);if(!x)return l;return {...l,boxes:Math.floor(x.issuedUnits/l.pack),units:x.issuedUnits%l.pack,stockUnits:x.availableUnits}}));
        setConfirmedSignature(lines.map(l=>{const x=stockWarning.find(s=>s.productCode===l.code);return `${l.code}:${x?.requestedUnits??originals[l.code]??lineUnits(l)}:${x?.availableUnits??l.stockUnits}`}).join("|"));setStockWarning(undefined);showToast("Cantidades ajustadas. Pulsa nuevamente «Emitir orden» para confirmar.","info");
      }}/>} 
    </div>
  );
}
function StockWarningDialog({items,close,accept}:{items:StockCheck[];close:()=>void;accept:()=>void}){
  const units=(n:number,p:number)=>stockLabel(n,p);
  const affected=items.some(x=>x.unmetUnits>0)?items.filter(x=>x.unmetUnits>0):items;
  return <div className="stock-warning-backdrop" role="presentation"><div className="stock-warning-dialog" role="dialog" aria-modal="true" aria-labelledby="stock-warning-title"><header><span className="stock-warning-icon">!</span><div><h2 id="stock-warning-title">{items.some(x=>x.unmetUnits>0)?"Stock insuficiente":"El stock volvió a cambiar"}</h2><p>Revisa el ajuste antes de continuar. La demanda no atendida se guardará al emitir definitivamente.</p></div></header><div className="stock-warning-table"><table><thead><tr><th>Producto</th><th>Solicitado</th><th>Disponible</th><th>No atendido</th></tr></thead><tbody>{affected.map(x=><tr key={x.productCode}><td><b>{x.description}</b><small>{x.productCode}</small></td><td>{units(x.requestedUnits,x.pack)}</td><td>{units(x.availableUnits,x.pack)}</td><td><strong>{units(x.unmetUnits,x.pack)}</strong></td></tr>)}</tbody></table></div><p className="stock-warning-note">Al aceptar se ajustará el pedido al stock disponible. Deberás pulsar nuevamente «Emitir orden».</p>
        <footer><button className="secondary" onClick={close}>Volver sin cambios</button><button onClick={accept}>Aceptar ajuste</button></footer></div></div>;
}
function ProductPicker({
  close,
  choose,
}: {
  close: () => void;
  choose: (p: Product) => void;
}) {
  const [q, setQ] = useState(""),
    [rows, setRows] = useState<Product[]>([]);
  useEffect(() => {
    req("/products?q=" + encodeURIComponent(q)).then(setRows);
  }, [q]);
  return (
    <div className="picker-backdrop">
      <div className="product-modal">
        <header>
          <div>
            <h2>Seleccionar producto</h2>
            <p>
              Busca por código o descripción. Solo se muestran productos con
              stock.
            </p>
          </div>
          <button onClick={close}>×</button>
        </header>
        <div className="product-search">
          <span>⌕</span>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por código o descripción"
          />
        </div>
        <HorizontalScroller className="product-results">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Descripción</th>
                <th>Stock</th>
                <th>Pack</th>
                <th>Presentación</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((p) => p.stockUnits > 0)
                .map((p) => (
                  <tr key={p.code}>
                    <td>
                      <b>{p.code}</b>
                    </td>
                    <td>{p.description}</td>
                    <td>
                          <span className="available">{stockLabel(p.stockUnits,p.pack)}</span>
                    </td>
                    <td>{p.pack}</td>
                    <td>{p.size || "—"}</td>
                    <td>
                      <button
                        onClick={() => choose(p)}
                      >
                        Seleccionar
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </HorizontalScroller>
      </div>
    </div>
  );
}
