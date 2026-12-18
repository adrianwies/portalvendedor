import { formatLimaDate, formatLimaDateTime } from "./dateTime";
import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { OrderTermsDetails, OrderTermsFields, validateTerms, type OrderTerms } from "./OrderTerms";
import "./fulfillment.css";
import { HorizontalScroller } from "./HorizontalScroller";
import "./orders-module.css";
import "./order-fix.css";
import "./order-history.css";
import "./order-approvals.css";
import "./order-review.css";
import { OrderEditor as OrderModal } from "./OrderEditor";
import { RetailOrderImport, retailBatchKey } from "./RetailOrderImport";
import { showToast } from "./Toast";
import { printProfessionalOrder, saveProfessionalOrderPdf } from "./OrderDocument";

const limaDateKey = (value: string) => {
  const parts = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const part = (type: string) => parts.find(item => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

type Product = {
  code: string;
  description: string;
  size: string;
  stock: number;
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
};
type Item = Product & { quantity: number; price: number };
type Order = {
  id: number;
  number: string;
  createdAt: string;
  client: string;
  seller: string;
  total: number;
  status: "Pending" | "Observed" | "Accepted" | "Annulled";
  approvalSummary: string;
  saleCondition?: OrderTerms["condition"];
  fulfillmentStatus: "AwaitingBilling" | "Billed" | "Picking" | "Ready" | "InTransit" | "Delivered" | "DeliveryRejected";
  rejected: boolean;
  approvalCount: number;
  correctionPending: boolean;
  creditsApproval: string;
  commercialApproval: string;
  rejectionStage: string;
  rejectionReason: string;
  hasInvoice: boolean;
  hasDeliveryEvidence: boolean;
  currentUserDecision: "" | "Approved" | "Rejected";
};
type Detail = {
  id: number;
  number: string;
  createdAt: string;
  clientCode: string;
  client: string;
  ruc: string;
  fiscalAddress: string;
  deliveryAddress: string;
  paymentTerms: string;
  deliveryNotes: string;
  terms?: OrderTerms;
  seller: string;
  sellerCode?: string;
  status?: string;
  approvalSummary?: string;
  currentUserDecision?: string;
  rejection?: { reason: string; rejectedBy: string; rejectedAt: string };
  invoice?: { id: number; invoiceNumber: string; fileName: string; fileLength: number; uploadedBy: string; createdAt: string; version: number };
  alfredoApproval?: string;
  creditsApproval?: string;
  commercialApproval?: string;
  correction?: { id:number; reason:string; requestedBy:string; createdAt:string; originalItems:{ProductCode:string;Description:string;Size:string;Pack:number;Boxes:number;Units:number;QuantityUnits:number;UnitPrice:number;Amount:number}[]; items:{productCode:string;boxes:number;units:number}[] };
  deliveryRejection?: {reason:string;rejectedBy:string;rejectedAt:string};
  deliveryEvidence?: {id:number;fileName:string;fileLength:number;uploadedBy:string;createdAt:string};
  items: {
    productCode: string;
    description: string;
    size?: string;
    pack?: number;
    saleType?: string;
    quantity: number;
    quantityUnits?: number;
    boxes?: number;
    units?: number;
    unitPrice: number;
    amount: number;
  }[];
  total: number;
};
type ApprovalAudit = { area: string; userName: string; decision: string; decidedAt: string; action?: string; reason?: string };
type InvoiceAudit = { id:number;version:number;invoiceNumber:string;fileName:string;status:string;uploadedBy:string;createdAt:string;endedAt?:string;endReason?:string };
type HistoricalDocument={sourceDataset:string;invoiceNumber:string;clientCode:string;sellerCode:string;saleDate:string;reasonCode:string;reasonDescription:string;clientName:string;lineCount:number;netAmountPEN:number;sellerName:string;area:string;readOnly:true;timeEstimated:true};
type HistoricalDetail={invoiceNumber:string;clientCode:string;clientName:string;sellerCode:string;sellerName:string;createdAt:string;reasonCode:string;reasonDescription:string;total:number;readOnly:true;timeEstimated:true;items:{sourceRow:number;productCode:string;description:string;brand:string;area:string;quantity:number;amountPEN:number;uom:string;pack:number;boxes:number;units:number}[]};
const approvalAuditLabel=(x:ApprovalAudit)=>({Approved:"Aprobado",Rejected:"Rechazado",Observed:"Observado",Cancelled:"Cancelado",Modified:"Modificado",Reset:"Reevaluación"}[x.decision]||x.decision);
const fulfillmentLabels: Record<Order["fulfillmentStatus"], string> = {
  AwaitingBilling: "Aceptado",
  Billed: "Facturado",
  Picking: "En preparación",
  Ready: "Listo en almacén",
  InTransit: "En tránsito",
  Delivered: "Entregado",
  DeliveryRejected: "Entrega rechazada",
};
const isSample=(order: Order)=>Boolean(order.saleCondition && order.saleCondition!=="Sale");

function visibleOrderStatus(order: Pick<Order, "status" | "fulfillmentStatus" | "rejected" | "correctionPending">) {
  if (order.correctionPending) return "En corrección";
  if (order.status === "Annulled") return order.rejected ? "Rechazado" : "Cancelado";
  if (order.status === "Observed") return "Observado";
  if (order.status === "Pending") return "Pendiente";
  return fulfillmentLabels[order.fulfillmentStatus] || "Aprobado";
}
function visibleOrderStatusClass(order: Pick<Order, "status" | "fulfillmentStatus" | "rejected" | "correctionPending">) {
  if (order.correctionPending) return "in-correction";
  if (order.status === "Annulled") return order.rejected ? "rejected" : "annulled";
  if (order.status === "Observed") return "observed";
  if (order.status !== "Accepted") return order.status.toLowerCase();
  return `accepted fulfillment-${order.fulfillmentStatus.toLowerCase()}`;
}
const request = async (path: string, init?: RequestInit) => {
  const r = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!r.ok) { const message=(await r.json().catch(()=>({message:"No se pudo completar la operación."}))).message; showToast(message,"error"); throw Error(message); }
  return r.status === 204 ? null : r.json();
};

async function printOrder(id: number) {
  const w = window.open("", "_blank", "width=1000,height=800");
  if (!w) return;
  const d: Detail = await request("/workflow/orders/" + id + "/print");
  const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]!));
  const rows = d.items
    .map(
      (i) =>
        `<tr><td>${esc(i.productCode)}</td><td class="n">${i.boxes||0}</td><td class="n">${i.units??i.quantity}</td><td>${esc(i.description)}</td><td>${esc(i.size||"—")}</td><td class="n">${i.pack||1}</td><td class="n">S/ ${i.unitPrice.toFixed(2)}</td><td class="n"><b>S/ ${i.amount.toFixed(2)}</b></td></tr>`,
    )
    .join("");
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.number)}</title><style>@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17252f;font-size:9.5px;margin:0}.head{display:grid;grid-template-columns:150px 1fr 150px;align-items:center;border-bottom:3px solid #0077b6;padding:0 0 10px;margin-bottom:12px}.head img{max-width:135px;max-height:52px;object-fit:contain}.head h1{text-align:center;font-size:21px;color:#003b5c;margin:0}.head address{text-align:right;font-style:normal;color:#52636d;line-height:1.45}.bar,th,.total{background:#0069a6;color:white}.bar{font-weight:bold;padding:6px 8px}.info{display:grid;grid-template-columns:1fr 1fr;border:1px solid #cad6dd}.info div{display:grid;grid-template-columns:115px 1fr;min-height:29px;border-bottom:1px solid #dfe6ea}.info div:nth-child(odd){border-right:1px solid #dfe6ea}.info span{background:#eef5f8;font-weight:bold;padding:7px}.info b{padding:7px;font-weight:500;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin-top:12px;page-break-inside:auto}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{padding:6px 5px;border:1px solid #cad6dd}th{font-size:8px}.n{text-align:right;white-space:nowrap}.total{margin-left:auto;width:280px;display:flex;justify-content:space-between;padding:9px 13px;font-weight:bold;font-size:13px}.notes{margin-top:12px;border:1px solid #cad6dd;padding:8px;min-height:42px}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><div class="head"><img src="${location.origin}/branding/logolcgroup.png" alt="LC Group"><h1>ORDEN DE PEDIDO</h1><address>Jr. Perseo 152 - Urb. La Campina<br>Chorrillos - Lima<br>Teléfono: (01) 467-5800</address></div><div class="bar">DATOS DEL CLIENTE Y DEL PEDIDO</div><div class="info"><div><span>Cliente</span><b>${esc(d.client)}</b></div><div><span>Código de cliente</span><b>${esc(d.clientCode)}</b></div><div><span>Dirección fiscal</span><b>${esc(d.fiscalAddress)}</b></div><div><span>Cód. de vendedor</span><b>${esc(d.seller)}</b></div><div><span>RUC / documento</span><b>${esc(d.ruc)}</b></div><div><span>Fecha</span><b>${formatLimaDate(d.createdAt)}</b></div><div><span>Forma de pago</span><b>${esc(d.paymentTerms)}</b></div><div><span>N.º de pedido</span><b>${esc(d.number)}</b></div><div style="grid-column:1/-1"><span>Dirección de entrega</span><b>${esc(d.deliveryAddress)}</b></div></div><table><thead><tr><th>Código</th><th>Cajas</th><th>Unidades</th><th>Descripción</th><th>Size</th><th>Pack</th><th>Precio de venta</th><th>Importe</th></tr></thead><tbody>${rows}</tbody></table><div class="total"><span>TOTAL GENERAL</span><span>S/ ${d.total.toFixed(2)}</span></div><div class="notes"><b>Observaciones de entrega:</b><br>${esc(d.deliveryNotes || "—")}</div><script>window.onload=()=>setTimeout(()=>window.print(),500)<\/script></body></html>`,
  );
  w.document.close();
}

async function saveOrderPdf(id: number) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"),import("jspdf-autotable")]);
  const d: Detail = await request("/workflow/orders/" + id + "/print");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const logo = await fetch("/branding/logolcgroup.png").then(r=>r.blob()).then(blob=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob)}));
  doc.addImage(logo,"PNG",14,10,40,15,undefined,"FAST");
  doc.setTextColor(0,59,92);doc.setFontSize(17);doc.setFont("helvetica","bold");doc.text("ORDEN DE PEDIDO",105,18,{align:"center"});
  doc.setTextColor(75,92,102);doc.setFontSize(8);doc.setFont("helvetica","normal");doc.text(["Jr. Perseo 152 - Urb. La Campina, Chorrillos - Lima","Teléfono: (01) 467-5800"],196,13,{align:"right"});
  doc.setDrawColor(0,105,166);doc.setLineWidth(0.8);doc.line(14,29,196,29);
  doc.setFontSize(8.5);doc.setTextColor(25,39,48);
  const info=[["Cliente",d.client,"Código de cliente",d.clientCode],["Dirección fiscal",d.fiscalAddress,"RUC / documento",d.ruc],["Código vendedor",d.seller,"Forma de pago",d.paymentTerms],["Fecha",formatLimaDate(d.createdAt),"N.º de pedido",d.number],["Dirección de entrega",d.deliveryAddress,"Observaciones",d.deliveryNotes||"—"]];
  autoTable(doc,{startY:34,body:info,theme:"grid",styles:{fontSize:7.5,cellPadding:2,textColor:[25,39,48]},columnStyles:{0:{fontStyle:"bold",fillColor:[238,245,248],cellWidth:29},1:{cellWidth:61},2:{fontStyle:"bold",fillColor:[238,245,248],cellWidth:29},3:{cellWidth:61}},margin:{left:14,right:14}});
  const start=(doc as any).lastAutoTable.finalY+5;
  autoTable(doc,{startY:start,head:[["Código","Cajas","Unidades","Descripción","Size","Pack","Precio/un.","Importe"]],body:d.items.map(i=>[i.productCode,String(i.boxes||0),String(i.units??i.quantity),i.description,i.size||"—",String(i.pack||1),`S/ ${i.unitPrice.toFixed(2)}`,`S/ ${i.amount.toFixed(2)}`]),theme:"grid",headStyles:{fillColor:[0,105,166],textColor:255,fontSize:7,fontStyle:"bold"},styles:{fontSize:6.8,cellPadding:1.8,overflow:"linebreak"},columnStyles:{0:{cellWidth:20},1:{cellWidth:14,halign:"right"},2:{cellWidth:16,halign:"right"},3:{cellWidth:44},4:{cellWidth:15},5:{cellWidth:12,halign:"right"},6:{cellWidth:25,halign:"right"},7:{cellWidth:25,halign:"right",fontStyle:"bold"}},margin:{left:14,right:14},didDrawPage:()=>{doc.setFontSize(7);doc.setTextColor(100);doc.text(`Pedido ${d.number} · Página ${doc.getNumberOfPages()}`,105,291,{align:"center"})}});
  let y=(doc as any).lastAutoTable.finalY+6;if(y>270){doc.addPage();y=20}doc.setFillColor(0,105,166);doc.rect(126,y,70,10,"F");doc.setTextColor(255);doc.setFontSize(10);doc.setFont("helvetica","bold");doc.text("TOTAL GENERAL",130,y+6.5);doc.text(`S/ ${d.total.toFixed(2)}`,192,y+6.5,{align:"right"});
  doc.save(`Orden-${d.number}.pdf`);showToast("PDF generado correctamente.","success");
}

export function OrdersModule({ user = { role: "Seller" },startOpen=false }: { user?: any;startOpen?:boolean }) {
  const [orders, setOrders] = useState<Order[]>([]),
    [query, setQuery] = useState(""),
    [open, setOpen] = useState(()=>startOpen||Boolean((user.role==="Admin"||user.role==="Seller")&&sessionStorage.getItem("demo.newOrder"))),
    [retailHistoryOpen,setRetailHistoryOpen]=useState(false),
    [retailImportOpen, setRetailImportOpen] = useState(()=>Boolean(localStorage.getItem(retailBatchKey(user)))),
    [retailDraft, setRetailDraft] = useState<any>(),
    [retailRevision,setRetailRevision]=useState(0),
    [users, setUsers] = useState<any[]>([]),
    [userFilter, setUserFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(()=>{const value=sessionStorage.getItem("airy.orders.status")||"";sessionStorage.removeItem("airy.orders.status");return value}),
    [dateFrom, setDateFrom] = useState(""),
    [dateTo, setDateTo] = useState(""),
    [detail, setDetail] = useState<Detail>(),
    [message, setMessage] = useState(""),
    [expanded, setExpanded] = useState<number | null>(null),
    [invoiceTarget, setInvoiceTarget] = useState<Order>(),
    [rejectTarget, setRejectTarget] = useState<number>(),
    [commercialEdit, setCommercialEdit] = useState(false),
    [correctionTarget, setCorrectionTarget] = useState<Detail>(),
    [deliveryTarget, setDeliveryTarget] = useState<Order>(),
    [historyTarget, setHistoryTarget] = useState<Detail>();
  const load = () =>
    request("/workflow/orders" + (userFilter ? `?userId=${userFilter}` : "")).then(
      setOrders,
    );
  useEffect(() => {
    void load();
  }, [userFilter]);
  useEffect(() => {
    let active = true;
    let refreshTimer: number | undefined;
    const refreshVisibleOrder = async () => {
      try {
        const suffix = userFilter ? `?userId=${encodeURIComponent(userFilter)}` : "";
        const ordersResponse = await fetch(`/api/workflow/orders${suffix}`);
        if (ordersResponse.ok && active) setOrders(await ordersResponse.json());
        if (detail?.id) {
          const detailResponse = await fetch(`/api/workflow/orders/${detail.id}`);
          if (detailResponse.ok && active) setDetail(await detailResponse.json());
        }
      } catch {
        // La comprobacion de respaldo es silenciosa; la siguiente alerta o intervalo reintentara.
      }
    };
    const scheduleRefresh = (_event?: Event) => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void refreshVisibleOrder(), 80);
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") scheduleRefresh();
    };
    const fallbackInterval = window.setInterval(scheduleRefresh, 5000);
    window.addEventListener("app:notification", scheduleRefresh);
    window.addEventListener("focus", scheduleRefresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(fallbackInterval);
      window.clearTimeout(refreshTimer);
      window.removeEventListener("app:notification", scheduleRefresh);
      window.removeEventListener("focus", scheduleRefresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [userFilter, detail?.id]);
  useEffect(() => { if(open)sessionStorage.removeItem("demo.newOrder"); }, [open]);
  useEffect(() => { if(startOpen&&(user.role==="Admin"||user.role==="Seller"))setOpen(true); }, [startOpen,user.role]);
  useEffect(() => {
    if (user.role === "Admin") request("/users").then(setUsers);
  }, [user.role]);
  useEffect(()=>{
    const orderId=sessionStorage.getItem("demo.openOrderId");
    if(!orderId)return;
    sessionStorage.removeItem("demo.openOrderId");
    request(`/workflow/orders/${encodeURIComponent(orderId)}`)
      .then(setDetail).catch(()=>setMessage("No se pudo abrir la orden seleccionada."));
  },[]);
  useEffect(()=>{const openNumber=async(number:string)=>{const order=orders.find(x=>x.number===number);if(!order)return;sessionStorage.removeItem("demo.openOrder");try{setDetail(await request(`/workflow/orders/${order.id}`))}catch(e:any){setMessage(e.message)}};const stored=sessionStorage.getItem("demo.openOrder");if(stored)void openNumber(stored);const handler=(e:Event)=>void openNumber((e as CustomEvent<string>).detail);window.addEventListener("demo:open-order",handler);return()=>window.removeEventListener("demo:open-order",handler)},[orders]);
  const filtered = useMemo(
    () =>
      orders.filter((o) => {
        const orderDate = limaDateKey(o.createdAt);
        return (user.role !== "Billing" || o.status === "Accepted") && (user.role !== "Warehouse" || (o.status === "Accepted" && (o.fulfillmentStatus !== "AwaitingBilling" || isSample(o)))) && (!statusFilter || o.status === statusFilter) && (!dateFrom || orderDate >= dateFrom) && (!dateTo || orderDate <= dateTo) && `${o.number} ${o.client} ${o.seller}`
          .toLowerCase()
          .includes(query.toLowerCase());
      }),
    [orders, query, statusFilter, dateFrom, dateTo, user.role],
  );
  const reject=async(reason:string)=>{if(!rejectTarget)return;try{await request(`/workflow/orders/${rejectTarget}/decision`,{method:"POST",body:JSON.stringify({decision:"Rejected",reason})});showToast("Pedido rechazado y motivo registrado.","warning");setRejectTarget(undefined);setDetail(undefined);await load()}catch(e:any){setMessage(e.message)}};
  const resolveObserved=async(id:number,action:"ApproveObserved"|"ConfirmRejection")=>{try{await request(`/workflow/orders/${id}/decision`,{method:"POST",body:JSON.stringify({decision:action})});showToast(action==="ApproveObserved"?"Observación revertida y aprobación registrada.":"Rechazo confirmado y pedido cancelado.",action==="ApproveObserved"?"success":"warning");setDetail(undefined);await load()}catch(e:any){setMessage(e.message)}};
  const saveCommercialItems=async(items:{productCode:string;boxes:number;units:number;unitPrice:number}[],reason:string)=>{if(!detail)return;await request(`/workflow/orders/${detail.id}/items`,{method:"PUT",body:JSON.stringify({items,reason})});showToast("Pedido actualizado. La aprobación de Créditos se conservó.","success");setCommercialEdit(false);setDetail(undefined);await load()};
  const saveSellerOrder=async(data:any)=>{if(!detail)return;await request(`/workflow/orders/${detail.id}/seller-edit`,{method:"PUT",body:JSON.stringify(data)});showToast("Pedido actualizado antes de su aprobación.","success");setCommercialEdit(false);setDetail(undefined);await load()};
  const openLineEditor=async(id:number)=>{const d=await request(`/workflow/orders/${id}`);setDetail(d);setCommercialEdit(true)};
  const requestCorrection=async(items:{productCode:string;boxes:number;units:number}[],reason:string,reasonType:string)=>{if(!correctionTarget)return;await request(`/workflow/orders/${correctionTarget.id}/correction-request`,{method:"POST",body:JSON.stringify({items,reason,reasonType})});showToast("Pedido enviado al vendedor y marcado En corrección.","success");setCorrectionTarget(undefined);await load()};
  const decideCorrection=async(id:number,decision:"Approve"|"Reject",reason:string)=>{const result=await request(`/workflow/orders/${id}/correction-decision`,{method:"POST",body:JSON.stringify({decision,reason})});showToast(decision==="Approve"?(result.awaitingInvoice?"Corrección aprobada. Facturación debe adjuntar una nueva factura PDF.":"Corrección aprobada. La muestra vuelve a Almacén."):"Solicitud de corrección rechazada.",decision==="Approve"?"success":"warning");setDetail(undefined);await load()};
  const bill=async(invoiceNumber:string,file:File)=>{if(!invoiceTarget)return;const form=new FormData();form.append("invoiceNumber",invoiceNumber);form.append("file",file);const response=await fetch(`/api/workflow/orders/${invoiceTarget.id}/invoice`,{method:"POST",body:form});const payload=await response.json().catch(()=>null);if(!response.ok)throw Error(payload?.message||"No se pudo guardar la factura.");showToast("Factura PDF guardada y pedido facturado.","success");setInvoiceTarget(undefined);await load()};
  const decide=async(id:number,decision:"Approved"|"Rejected")=>{if(decision==="Rejected"){setRejectTarget(id);return}try{await request(`/workflow/orders/${id}/decision`,{method:"POST",body:JSON.stringify({decision})});showToast("Aprobación registrada.","success");await load()}catch(e:any){setMessage(e.message)}};
  const advance=async(id:number,status:string,reason="")=>{try{await request(`/workflow/orders/${id}/fulfillment`,{method:"POST",body:JSON.stringify({status,reason})});showToast(status==="DeliveryRejected"?"Entrega rechazada y motivo registrado.":"Estado actualizado.",status==="DeliveryRejected"?"warning":"success");await load();return true}catch(e:any){setMessage(e.message);return false}};
  const deliver=async(file:File)=>{if(!deliveryTarget)return;const form=new FormData();form.append("file",file);const response=await fetch(`/api/workflow/orders/${deliveryTarget.id}/delivery-evidence`,{method:"POST",body:form});const payload=await response.json().catch(()=>null);if(!response.ok)throw Error(payload?.message||"No se pudo guardar la evidencia.");showToast("Evidencia guardada y pedido marcado como entregado.","success");setDeliveryTarget(undefined);await load()};
  const showTracking=(order:Order)=>{setExpanded(order.id);window.setTimeout(()=>document.getElementById(`tracking-${order.id}`)?.scrollIntoView({behavior:"smooth",block:"nearest"}),50)};
  const openHistory=async(order:Order)=>setHistoryTarget(await request(`/workflow/orders/${order.id}`));
  return (
    <section className={"module-page orders-page"+(retailHistoryOpen?" showing-retail-history":"")}>
      {!retailHistoryOpen&&<>
      <div className="module-intro">
        <div>
          <div className="eyebrow">VENTAS</div>
          <h2>Órdenes de pedido</h2>
          <p>
            Gestiona los pedidos de clientes y consulta su historial comercial.
          </p>
        </div>
        {(user.role === "Admin" || user.role === "Seller") && <div className="order-primary-actions">
          <button className="secondary-action import-order-action" onClick={() => setRetailImportOpen(true)}>⇧ Importar pedido</button>
          <button className="primary-action" onClick={() => {setRetailDraft(undefined);setOpen(true)}}>＋ Nueva orden</button>
        </div>}
      </div>
      <div className="summary-row">
        <div className="summary-card">
          <span>Pendientes</span>
          <b>{orders.filter(o=>o.status==="Pending").length}</b>
        </div>
        <div className="summary-card">
          <span>Aceptados y procesados</span>
          <b>{orders.filter(o=>o.status==="Accepted").length}</b>
        </div>
        <div className="summary-card cancelled-summary">
          <span>Rechazados o cancelados</span>
          <b>{orders.filter(o=>o.status==="Annulled").length}</b>
        </div>
      </div>
      <div className="card list-card">
        <div className="list-tools">
          <div className="search-box">
            <span>⌕</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por número, cliente o vendedor"
            />
          </div>
          <div className="order-filters">
            <div className="order-date-filter" aria-label="Filtrar pedidos por fecha">
              <label><span>Desde</span><input type="date" value={dateFrom} max={dateTo||undefined} onChange={e=>setDateFrom(e.target.value)}/></label>
              <label><span>Hasta</span><input type="date" value={dateTo} min={dateFrom||undefined} onChange={e=>setDateTo(e.target.value)}/></label>
              {(dateFrom||dateTo)&&<button type="button" className="clear-date-filter" onClick={()=>{setDateFrom("");setDateTo("")}} aria-label="Limpiar filtro de fechas">×</button>}
            </div>
            <select className="order-status-filter" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">Todos los estados</option><option value="Pending">Pendientes</option><option value="Accepted">Aceptados y procesados</option><option value="Annulled">Rechazados o cancelados</option></select>{user.role === "Admin" ? (
            <select
              className="order-user-filter"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
            >
              <option value="">Todos los usuarios</option>
              {users.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.userName}
                  {x.sellerCode ? ` · ${x.sellerCode}` : ""}
                </option>
              ))}
            </select>
          ) : user.role === "Approver" ? (
            <span className="own-history">Mis aprobaciones</span>
          ) : user.role === "Warehouse" ? (
            <span className="own-history">Almacén · pedidos facturados</span>
          ) : user.role === "Billing" ? (
            <span className="own-history">Facturación · órdenes aprobadas</span>
          ) : (
            <span className="own-history">Mi historial</span>
          )}</div>
        </div>
        <HorizontalScroller className="order-table-wrap">
          <table className={`order-table role-${user.role.toLowerCase()}`}>
            <colgroup><col className="order-col-number"/><col className="order-col-date"/><col className="order-col-client"/><col className="order-col-seller"/><col className="order-col-status"/><col className="order-col-total"/><col className="order-col-actions"/></colgroup>
            <thead>
              <tr>
                <th>N.º de pedido</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th>Vendedor</th>
                <th>Estado</th>
                <th className="money">Total</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <Fragment key={o.id}><tr onClick={() => setExpanded(expanded === o.id ? null : o.id)} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();setExpanded(expanded===o.id?null:o.id)}}} tabIndex={0} className="trackable-row" aria-label={`Seguimiento del pedido ${o.number}`} aria-expanded={expanded === o.id}>
                  <td>
                    <b className="order-number">{o.number}</b>
                  </td>
                  <td>{formatLimaDate(o.createdAt)}</td>
                  <td className="order-client-cell">
                    <b className="order-client-name" title={o.client}>{o.client}</b>
                  </td>
                  <td>{o.seller}</td>
                  <td>
                    <span className={`status-pill ${visibleOrderStatusClass(o)}`}>{visibleOrderStatus(o)}</span>
                    <small className="approval-progress" aria-live="polite">Aprobaciones: {o.approvalSummary}</small>
                  </td>
                  <td className="money">
                    <b>S/ {o.total.toFixed(2)}</b>
                  </td>
                  <td>
                    <div className="document-actions" onClick={e=>e.stopPropagation()}>
                      <button className="view-order" onClick={async()=>setDetail(await request(`/workflow/orders/${o.id}`))}>Ver detalle</button>
                      {false&&(user.role==="Seller"||user.role==="Admin")&&o.correctionPending&&<button className="correction-order" onClick={async()=>setDetail(await request(`/workflow/orders/${o.id}`))}>Revisar corrección</button>}
                      {user.role==="Billing"&&o.status==="Accepted"&&(isSample(o)?<span className="fulfillment-tag">Muestra · sin factura comercial</span>:o.correctionPending?<span className="fulfillment-tag">En revisión del vendedor</span>:o.fulfillmentStatus==="AwaitingBilling"?<button className="bill-order" onClick={()=>setInvoiceTarget(o)}>Refacturar / Facturar</button>:<span className="fulfillment-tag">Facturado</span>)}
                      {user.role==="Warehouse"&&<WarehouseUpdate key={`${o.id}-${o.fulfillmentStatus}`} order={o} save={advance} deliver={()=>setDeliveryTarget(o)}/>}
                      {user.role==="Approver"&&user.approvalArea==="Credits"&&o.status==="Observed"?<div className="approval-actions observed-actions"><button onClick={()=>void resolveObserved(o.id,"ApproveObserved")}>Cambiar a aprobado</button><button className="reject-order" onClick={()=>void resolveObserved(o.id,"ConfirmRejection")}>Confirmar rechazo</button></div>:user.role==="Approver"&&o.status==="Pending"&&!o.currentUserDecision?<div className="approval-actions"><button onClick={()=>decide(o.id,"Approved")}>Aprobar</button><button className="reject-order" onClick={()=>setRejectTarget(o.id)}>Rechazar</button></div>:null}
                      <MoreOptions>
                        {(user.role==="Seller"||user.role==="Admin")&&o.correctionPending&&<button className="more-option" onClick={async()=>setDetail(await request(`/workflow/orders/${o.id}`))}><ActionIcon name="edit"/> Revisar corrección</button>}
                        {o.hasInvoice&&["Admin","Billing","Warehouse","Seller"].includes(user.role)&&<a className="more-option" href={`/api/workflow/orders/${o.id}/invoice`} target="_blank" rel="noreferrer"><ActionIcon name="invoice"/> Ver / descargar factura</a>}
                        {o.hasDeliveryEvidence&&["Admin","Billing","Warehouse","Seller"].includes(user.role)&&<a className="more-option" href={`/api/workflow/orders/${o.id}/delivery-evidence`} target="_blank" rel="noreferrer"><ActionIcon name="image"/> Ver evidencia de entrega</a>}
                        <button className="more-option" onClick={()=>void openHistory(o)}><ActionIcon name="history"/> Historial de actividad</button>
                        <button className="more-option" onClick={()=>showTracking(o)}><ActionIcon name="tracking"/> Seguimiento del pedido</button>
                        {(!o.correctionPending&&((user.role==="Approver"&&user.approvalArea==="Commercial"&&o.status!=="Annulled"&&o.fulfillmentStatus==="AwaitingBilling")||(user.role==="Seller"&&o.status==="Pending"&&o.approvalCount===0)))&&<button className="more-option" onClick={()=>void openLineEditor(o.id)}><ActionIcon name="edit"/> Editar pedido</button>}
                        {user.role==="Warehouse"&&["Billed","Picking","Ready"].includes(o.fulfillmentStatus)&&<button className="more-option" onClick={async()=>setCorrectionTarget(await request(`/workflow/orders/${o.id}`))}>Solicitar corrección</button>}
                        {o.status==="Accepted"&&user.role!=="Approver"&&user.role!=="Warehouse"&&<><button className="more-option" onClick={()=>void printProfessionalOrder(o.id,request)}><ActionIcon name="print"/> Imprimir pedido</button><button className="more-option" onClick={()=>void saveProfessionalOrderPdf(o.id,request)}><ActionIcon name="download"/> Guardar PDF</button></>}
                      </MoreOptions>
                    </div>
                  </td>
                </tr>{expanded === o.id && <tr className="tracking-row" id={`tracking-${o.id}`}><td colSpan={7}><OrderTracking order={o}/></td></tr>}</Fragment>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <div className="airy-empty">
              <div>▤</div>
              <h3>Aún no hay pedidos</h3>
              <p>Crea la primera orden para comenzar el historial.</p>
            </div>
          )}
        </HorizontalScroller>
      </div>
      {(user.role==="Admin"||user.role==="Seller")&&<HistoricalDocuments/>}
      </>}
      {detail&&!(user.role==="Billing"&&detail.correction)&&<DynamicOrderReview detail={detail} close={()=>setDetail(undefined)} decide={user.role==="Approver"&&detail.status==="Pending"&&!detail.currentUserDecision?async decision=>{if(decision==="Rejected"){setRejectTarget(detail.id);return}await decide(detail.id,decision);setDetail(undefined)}:undefined}/>}
      {detail&&(user.role==="Seller"||user.role==="Admin")&&detail.correction&&<CorrectionDecisionDialog detail={detail} close={()=>setDetail(undefined)} save={(decision,reason)=>decideCorrection(detail.id,decision,reason)}/>}
      {detail&&commercialEdit&&(user.role==="Seller"?<SellerEditDialog detail={detail} close={()=>setCommercialEdit(false)} save={saveSellerOrder}/>:<CommercialEditDialog detail={detail} close={()=>setCommercialEdit(false)} save={saveCommercialItems}/>)}
      {correctionTarget&&<CorrectionRequestDialog detail={correctionTarget} close={()=>setCorrectionTarget(undefined)} save={requestCorrection}/>} 
      {invoiceTarget&&<InvoiceDialog order={invoiceTarget} close={()=>setInvoiceTarget(undefined)} save={bill}/>} 
      {deliveryTarget&&<DeliveryEvidenceDialog order={deliveryTarget} close={()=>setDeliveryTarget(undefined)} save={deliver}/>} 
      {historyTarget&&<ActivityHistoryDialog detail={historyTarget} canViewDocuments={["Admin","Billing","Warehouse","Seller"].includes(user.role)} close={()=>setHistoryTarget(undefined)}/>} 
      {rejectTarget!==undefined&&<RejectDialog close={()=>setRejectTarget(undefined)} save={reject}/>} 
      {open && (
        <OrderModal
          initialData={retailDraft}
          close={() => setOpen(false)}
          saved={async (created) => {
            if(retailDraft)setRetailRevision(value=>value+1);
            setOpen(false);
            setRetailDraft(undefined);
            showToast("Pedido emitido correctamente.","success");
            load();
          }}
        />
      )}
      {retailImportOpen&&<div hidden={open||!!detail}><RetailOrderImport user={user} onHistoryChange={setRetailHistoryOpen} revision={retailRevision} close={()=>setRetailImportOpen(false)} onIssued={()=>void load()} onOpenOrder={async id=>setDetail(await request(`/workflow/orders/${id}`))} onOpenDraft={async id=>{const draft=await request(`/retail-import/drafts/${id}`);setRetailDraft(draft);setOpen(true)}}/></div>}
    </section>
  );
}

function HistoricalDocuments(){
 const now=new Date(),[open,setOpen]=useState(false),[rows,setRows]=useState<HistoricalDocument[]>([]),[detail,setDetail]=useState<HistoricalDetail>(),[q,setQ]=useState(""),[area,setArea]=useState(""),[year,setYear]=useState(now.getFullYear()),[month,setMonth]=useState(0),[loading,setLoading]=useState(false);
 const load=async()=>{setLoading(true);try{const from=new Date(year,month?month-1:0,1),to=month?new Date(year,month,0):new Date(year,11,31),params=new URLSearchParams({from:`${from.getFullYear()}-${String(from.getMonth()+1).padStart(2,"0")}-01`,to:`${to.getFullYear()}-${String(to.getMonth()+1).padStart(2,"0")}-${String(to.getDate()).padStart(2,"0")}`,q,area});setRows(await request(`/workflow/historical-documents?${params}`))}finally{setLoading(false)}};
 useEffect(()=>{if(open)void load()},[open,area,year,month]);
 const show=async(row:HistoricalDocument)=>{const params=new URLSearchParams({sourceDataset:row.sourceDataset,invoiceNumber:row.invoiceNumber,clientCode:row.clientCode,sellerCode:row.sellerCode,saleDate:row.saleDate.slice(0,10),reasonCode:row.reasonCode});setDetail(await request(`/workflow/historical-documents/detail?${params}`))};
 return <section className="historical-orders"><button className="historical-toggle" onClick={()=>setOpen(v=>!v)}><span><b>Documentos históricos</b><small>Ventas reales importadas · solo lectura</small></span><strong>{open?"Ocultar":"Consultar"}</strong></button>{open&&<div className="historical-body"><div className="historical-tools"><input value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>e.key==="Enter"&&void load()} placeholder="Factura, cliente o código"/><select value={year} onChange={e=>setYear(+e.target.value)}><option value={2026}>2026</option><option value={2025}>2025</option></select><select value={month} onChange={e=>setMonth(+e.target.value)}><option value={0}>Todo el año</option>{["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"].map((x,i)=><option value={i+1} key={x}>{x}</option>)}</select><select value={area} onChange={e=>setArea(e.target.value)}><option value="">Todas las áreas</option><option value="ALIMENTOS">Alimentos</option><option value="LIMPIEZA">Limpieza</option></select><button onClick={()=>void load()}>Buscar</button></div><HorizontalScroller className="historical-table-wrap"><table className="historical-table"><thead><tr><th>Documento</th><th>Fecha</th><th>Cliente</th><th>Vendedor</th><th>Motivo</th><th>Líneas</th><th>Importe neto</th><th/></tr></thead><tbody>{rows.map((x,i)=><tr key={`${x.invoiceNumber}-${x.clientCode}-${x.sellerCode}-${x.saleDate}-${x.reasonCode}-${i}`}><td><b>{x.invoiceNumber}</b><small>Histórico · solo lectura</small></td><td>{new Date(x.saleDate).toLocaleDateString("es-PE")}</td><td><b>{x.clientName}</b><small>{x.clientCode}</small></td><td>{x.sellerName}<small>{x.sellerCode}</small></td><td>{x.reasonDescription}</td><td>{x.lineCount}</td><td className="money"><b>S/ {x.netAmountPEN.toLocaleString("es-PE",{minimumFractionDigits:2})}</b></td><td><button onClick={()=>void show(x)}>Ver productos</button></td></tr>)}</tbody></table>{loading&&<div className="historical-state">Cargando documentos…</div>}{!loading&&!rows.length&&<div className="historical-state">No hay documentos históricos para estos filtros.</div>}</HorizontalScroller></div>}{detail&&<div className="workflow-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setDetail(undefined)}><div className="workflow-modal historical-detail"><header><div><span>DOCUMENTO HISTÓRICO · SOLO LECTURA</span><h2>{detail.invoiceNumber}</h2><p>{detail.clientName} · {detail.sellerName}</p></div><button onClick={()=>setDetail(undefined)}>×</button></header><div className="workflow-modal-body"><div className="historical-detail-meta"><span>Fecha estimada <b>{new Date(detail.createdAt).toLocaleString("es-PE")}</b></span><span>Motivo <b>{detail.reasonDescription}</b></span><span>Código vendedor <b>{detail.sellerCode}</b></span><span>Total neto <b>S/ {detail.total.toLocaleString("es-PE",{minimumFractionDigits:2})}</b></span></div><HorizontalScroller><table className="historical-lines"><thead><tr><th>Código</th><th>Producto</th><th>Área</th><th>Cajas</th><th>Unidades</th><th>Cantidad</th><th>Importe neto</th></tr></thead><tbody>{detail.items.map(x=><tr key={x.sourceRow}><td>{x.productCode}</td><td><b>{x.description}</b><small>{x.brand}</small></td><td>{x.area}</td><td>{x.boxes}</td><td>{x.units}</td><td>{x.quantity} {x.uom}</td><td className="money"><b>S/ {x.amountPEN.toLocaleString("es-PE",{minimumFractionDigits:2})}</b></td></tr>)}</tbody></table></HorizontalScroller><p className="historical-note">La hora 12:00 es estimada. Este documento conserva devoluciones y anulaciones y no afecta stock, aprobaciones, notificaciones ni pedidos actuales.</p></div><footer><span/><button className="secondary" onClick={()=>setDetail(undefined)}>Cerrar</button></footer></div></div>}</section>
}

function CommercialEditDialog({detail,close,save}:{detail:Detail;close:()=>void;save:(items:{productCode:string;boxes:number;units:number;unitPrice:number}[],reason:string)=>Promise<void>}) {
  const[rows,setRows]=useState(()=>detail.items.map(x=>({productCode:x.productCode,description:x.description,boxes:x.boxes??0,units:x.units??x.quantity,unitPrice:x.unitPrice,pack:x.pack||1})));const[reason,setReason]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(rows.some(x=>!Number.isInteger(x.boxes)||!Number.isInteger(x.units)||x.boxes<0||x.units<0||x.boxes+x.units<=0||x.unitPrice<0)){setError("Cajas y unidades deben ser enteras no negativas y el precio debe ser válido.");return}setBusy(true);setError("");try{await save(rows.map(({productCode,boxes,units,unitPrice})=>({productCode,boxes,units,unitPrice})),reason)}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop"><form className="workflow-modal commercial-edit-modal" onSubmit={submit}><header><div><span>COMERCIAL</span><h2>Editar pedido</h2><p>{detail.number} · la aprobación de Créditos se conservará.</p></div><button type="button" onClick={close} disabled={busy}>×</button></header><div className="workflow-modal-body"><div className="commercial-edit-lines">{rows.map((row,index)=><article key={row.productCode}><div><b>{row.description}</b><small>{row.productCode} · Pack {row.pack}</small></div><label>Cajas<input type="number" min="0" step="1" value={row.boxes} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,boxes:Number(e.target.value)}:x))}/></label><label>Unidades<input type="number" min="0" step="1" value={row.units} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,units:Number(e.target.value)}:x))}/></label><label>Precio por unidad<input type="number" min="0" step="0.01" value={row.unitPrice} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,unitPrice:Number(e.target.value)}:x))}/></label><strong>S/ {((row.boxes*row.pack+row.units)*row.unitPrice).toFixed(2)}</strong></article>)}</div><label>Motivo del cambio<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={300} rows={2}/></label>{error&&<div className="workflow-error">{error}</div>}<div className="commercial-edit-total">Nuevo total <b>S/ {rows.reduce((sum,x)=>sum+(x.boxes*x.pack+x.units)*x.unitPrice,0).toFixed(2)}</b></div></div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button><button disabled={busy}>{busy?"Guardando...":"Guardar cambios"}</button></footer></form></div>;
}

function SellerEditDialog({detail,close,save}:{detail:Detail;close:()=>void;save:(data:any)=>Promise<void>}){
  const [terms,setTerms]=useState<OrderTerms>(detail.terms??{condition:"Sale"});
  const[form,setForm]=useState({clientName:detail.client,clientCode:detail.clientCode,clientRuc:detail.ruc,fiscalAddress:detail.fiscalAddress,deliveryAddress:detail.deliveryAddress,deliveryNotes:detail.deliveryNotes,paymentTerms:detail.paymentTerms,sellerCode:detail.sellerCode||""});
  const[rows,setRows]=useState(()=>detail.items.map(x=>({productCode:x.productCode,description:x.description,size:x.size||"—",pack:x.pack||1,boxes:x.boxes??0,units:x.units??x.quantity,unitPrice:x.unitPrice})));const[productQuery,setProductQuery]=useState("");const[products,setProducts]=useState<any[]>([]);const[clientQuery,setClientQuery]=useState("");const[clients,setClients]=useState<any[]>([]);const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  useEffect(()=>{if(productQuery.trim().length<2){setProducts([]);return}request(`/products?q=${encodeURIComponent(productQuery)}`).then(setProducts).catch(()=>setProducts([]))},[productQuery]);
  useEffect(()=>{if(clientQuery.trim().length<2){setClients([]);return}request(`/clients?q=${encodeURIComponent(clientQuery)}`).then(setClients).catch(()=>setClients([]))},[clientQuery]);
  const submit=async(e:React.FormEvent)=>{e.preventDefault();const termsError=validateTerms(terms);if(termsError){setError(termsError);return;}if(!rows.length||rows.some(x=>x.boxes<0||x.units<0||!Number.isInteger(x.boxes)||!Number.isInteger(x.units)||x.boxes+x.units<=0||x.unitPrice<0)){setError("Revisa productos, cajas, unidades y precios.");return}setBusy(true);setError("");try{await save({...form,terms,items:rows.map(({productCode,boxes,units,unitPrice})=>({productCode,boxes,units,unitPrice}))})}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop"><form className="workflow-modal seller-full-edit" onSubmit={submit}><header><div><span>VENDEDOR</span><h2>Editar pedido completo</h2><p>{detail.number} · disponible únicamente antes de la primera aprobación.</p></div><button type="button" onClick={close}>×</button></header><div className="workflow-modal-body"><OrderTermsFields value={terms} change={setTerms} request={request}/><div className="seller-edit-grid"><label>Buscar otro cliente<input value={clientQuery} onChange={e=>setClientQuery(e.target.value)} placeholder="Código, RUC o nombre"/></label>{clients.length>0&&<div className="seller-edit-results">{clients.slice(0,8).map(c=><button type="button" key={c.id} onClick={()=>{setForm({...form,clientName:c.name,clientCode:c.code,clientRuc:c.ruc,fiscalAddress:c.fiscalAddress,deliveryAddress:c.deliveryAddress,paymentTerms:c.paymentTerms});setClientQuery("");setClients([])}}>{c.code} · {c.name}</button>)}</div>}<label>Cliente<input value={form.clientName} onChange={e=>setForm({...form,clientName:e.target.value})}/></label><label>Código cliente<input value={form.clientCode} onChange={e=>setForm({...form,clientCode:e.target.value})}/></label><label>RUC/documento<input value={form.clientRuc} onChange={e=>setForm({...form,clientRuc:e.target.value})}/></label><label>Código vendedor<input value={form.sellerCode} onChange={e=>setForm({...form,sellerCode:e.target.value})}/></label><label className="wide">Dirección fiscal<input value={form.fiscalAddress} onChange={e=>setForm({...form,fiscalAddress:e.target.value})}/></label><label className="wide">Dirección de entrega<input value={form.deliveryAddress} onChange={e=>setForm({...form,deliveryAddress:e.target.value})}/></label><label>Forma de pago<input value={form.paymentTerms} onChange={e=>setForm({...form,paymentTerms:e.target.value})}/></label><label className="wide">Observaciones<textarea value={form.deliveryNotes} onChange={e=>setForm({...form,deliveryNotes:e.target.value})}/></label></div><label>Agregar producto<input value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="Código o descripción"/></label>{products.length>0&&<div className="seller-edit-results">{products.filter(p=>!rows.some(x=>x.productCode===p.code)).slice(0,10).map(p=><button type="button" key={p.code} onClick={()=>{setRows([...rows,{productCode:p.code,description:p.description,size:p.size||"—",pack:p.pack||1,boxes:0,units:1,unitPrice:p.unitPrice}]);setProductQuery("");setProducts([])}}>{p.code} · {p.description}</button>)}</div>}<div className="correction-table-wrap"><table className="correction-table"><thead><tr><th>Código</th><th>Producto</th><th>Size</th><th>Pack</th><th>Cajas</th><th>Unidades</th><th>Precio/un.</th><th>Importe</th><th/></tr></thead><tbody>{rows.map((row,index)=><tr key={row.productCode}><td>{row.productCode}</td><td>{row.description}</td><td>{row.size}</td><td>{row.pack}</td><td><input type="number" min="0" step="1" value={row.boxes} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,boxes:+e.target.value}:x))}/></td><td><input type="number" min="0" step="1" value={row.units} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,units:+e.target.value}:x))}/></td><td><input type="number" min="0" step=".01" value={row.unitPrice} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,unitPrice:+e.target.value}:x))}/></td><td>S/ {((row.boxes*row.pack+row.units)*row.unitPrice).toFixed(2)}</td><td><button type="button" className="danger-action" onClick={()=>setRows(rows.filter((_,i)=>i!==index))}>×</button></td></tr>)}</tbody></table></div>{error&&<div className="workflow-error">{error}</div>}</div><footer><button type="button" className="secondary" onClick={close}>Cancelar</button><button disabled={busy}>{busy?"Guardando...":"Guardar pedido"}</button></footer></form></div>
}

function CorrectionRequestDialog({detail,close,save}:{detail:Detail;close:()=>void;save:(items:{productCode:string;boxes:number;units:number}[],reason:string,reasonType:string)=>Promise<void>}) {
  const[rows,setRows]=useState(()=>detail.items.map(x=>({productCode:x.productCode,description:x.description,size:x.size||"—",pack:x.pack||1,originalBoxes:x.boxes??0,originalUnits:x.units??x.quantity,boxes:x.boxes??0,units:x.units??x.quantity,unitPrice:x.unitPrice})));const[reason,setReason]=useState("");const[reasonType,setReasonType]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!reasonType){setError("Selecciona el tipo de corrección.");return}if(reason.trim().length<3){setError("Indica el motivo de la diferencia física.");return}if(rows.some(x=>!Number.isInteger(x.boxes)||!Number.isInteger(x.units)||x.boxes<0||x.units<0||x.boxes+x.units<=0||(x.boxes*x.pack+x.units)>(x.originalBoxes*x.pack+x.originalUnits))){setError("La corrección solo puede reducir el total equivalente del producto.");return}setBusy(true);setError("");try{await save(rows.map(({productCode,boxes,units})=>({productCode,boxes,units})),reason.trim(),reasonType)}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop"><form className="workflow-modal correction-modal" onSubmit={submit}><header><div><span>ALMACÉN</span><h2>Solicitar corrección de factura</h2><p>{detail.number} · solo se permiten reducciones.</p></div><button type="button" onClick={close} disabled={busy}>×</button></header><div className="workflow-modal-body"><div className="correction-table-wrap"><table className="correction-table"><thead><tr><th>Código</th><th>Descripción</th><th>Size</th><th>Pack</th><th>Original</th><th>Cajas</th><th>Unidades</th><th>Precio/un.</th><th>Importe</th></tr></thead><tbody>{rows.map((row,index)=><tr key={row.productCode}><td><b>{row.productCode}</b></td><td>{row.description}</td><td>{row.size}</td><td>{row.pack}</td><td>{row.originalBoxes} cajas + {row.originalUnits} unidades</td><td><input type="number" min="0" step="1" value={row.boxes} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,boxes:Number(e.target.value)}:x))}/></td><td><input type="number" min="0" step="1" value={row.units} onChange={e=>setRows(rows.map((x,i)=>i===index?{...x,units:Number(e.target.value)}:x))}/></td><td>S/ {row.unitPrice.toFixed(2)}</td><td><b>S/ {((row.boxes*row.pack+row.units)*row.unitPrice).toFixed(2)}</b></td></tr>)}</tbody></table></div><label>Tipo de corrección<select value={reasonType} onChange={e=>setReasonType(e.target.value)} required><option value="">Seleccionar motivo</option><option value="StockShortage">Falta de stock</option><option value="Other">Otro motivo</option></select><small>Solo las reducciones por falta de stock actualizan la demanda no atendida.</small></label><label>Motivo de corrección obligatorio<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} rows={3}/></label><small>El vendedor revisará la solicitud; el pedido quedará En corrección hasta su respuesta.</small>{error&&<div className="workflow-error">{error}</div>}</div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button><button disabled={busy||!reasonType||reason.trim().length<3}>{busy?"Enviando...":"Enviar al vendedor"}</button></footer></form></div>;
}

function CorrectionDecisionDialog({detail,close,save}:{detail:Detail;close:()=>void;save:(decision:"Approve"|"Reject",reason:string)=>Promise<void>}){const c=detail.correction!;const[reason,setReason]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");const act=async(decision:"Approve"|"Reject")=>{if(decision==="Reject"&&reason.trim().length<3){setError("Indica el motivo del rechazo.");return}setBusy(true);setError("");try{await save(decision,reason.trim())}catch(e:any){setError(e.message)}finally{setBusy(false)}};return <div className="workflow-modal-backdrop"><div className="workflow-modal correction-modal"><header><div><span>VENDEDOR</span><h2>Revisar solicitud de Almacén</h2><p>{detail.number} · solicitada por {c.requestedBy}</p></div><button onClick={close}>×</button></header><div className="workflow-modal-body"><div className="correction-reason"><b>Motivo</b><p>{c.reason}</p></div><div className="correction-table-wrap"><table className="correction-table"><thead><tr><th>Código</th><th>Descripción</th><th>Size</th><th>Pack</th><th>Original</th><th>Solicitada</th><th>Precio/un.</th><th>Importe</th></tr></thead><tbody>{c.originalItems.map(o=>{const p=c.items.find(x=>x.productCode===o.ProductCode);const units=(p?.boxes||0)*o.Pack+(p?.units||0);return <tr key={o.ProductCode}><td><b>{o.ProductCode}</b></td><td>{o.Description}</td><td>{o.Size}</td><td>{o.Pack}</td><td>{o.Boxes} cajas + {o.Units} unidades</td><td>{p?.boxes||0} cajas + {p?.units||0} unidades</td><td>S/ {o.UnitPrice.toFixed(2)}</td><td><b>S/ {(units*o.UnitPrice).toFixed(2)}</b></td></tr>})}</tbody></table></div><label>Respuesta del vendedor<textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3} maxLength={500}/></label>{error&&<div className="workflow-error">{error}</div>}</div><footer><button className="danger-action" onClick={()=>void act("Reject")} disabled={busy}>Rechazar solicitud</button><button onClick={()=>void act("Approve")} disabled={busy}>{busy?"Procesando...":"Autorizar y aplicar"}</button></footer></div></div>}

function InvoiceDialog({order,close,save}:{order:Order;close:()=>void;save:(invoiceNumber:string,file:File)=>Promise<void>}) {
  const[number,setNumber]=useState("");const[file,setFile]=useState<File>();const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!number.trim()){setError("Ingresa el número de factura.");return}if(!file){setError("Adjunta la factura en PDF.");return}if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf")){setError("Selecciona un archivo PDF válido.");return}setBusy(true);setError("");try{await save(number.trim(),file)}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)close()}}><form className="workflow-modal" onSubmit={submit}><header><div><span>FACTURACIÓN</span><h2>Adjuntar factura</h2><p>{order.number} · {order.client}</p></div><button type="button" onClick={close} disabled={busy} aria-label="Cerrar">×</button></header><div className="workflow-modal-body"><label>Ingresar número de factura del sistema MGSA<input autoFocus value={number} onChange={e=>setNumber(e.target.value)} maxLength={60} placeholder="Ej. número generado en MGSA" disabled={busy}/></label><label>Factura PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0])} disabled={busy}/><small>Archivo obligatorio, máximo 15 MB.</small></label>{error&&<div className="workflow-error" role="alert">{error}</div>}</div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button><button disabled={busy||!file||!number.trim()}>{busy?"Guardando...":"Guardar y facturar"}</button></footer></form></div>;
}

function DeliveryEvidenceDialog({order,close,save}:{order:Order;close:()=>void;save:(file:File)=>Promise<void>}) {
  const[file,setFile]=useState<File>();const[preview,setPreview]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview]);
  const choose=(next?:File)=>{if(preview)URL.revokeObjectURL(preview);setPreview(next?URL.createObjectURL(next):"");setFile(next);setError("")};
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!file){setError("Adjunta la imagen de la factura firmada.");return}const valid=["image/jpeg","image/png","image/webp"].includes(file.type)||/\.(jpe?g|png|webp)$/i.test(file.name);if(!valid){setError("Selecciona una imagen JPG, PNG o WEBP válida.");return}if(file.size>10*1024*1024){setError("La imagen no debe superar 10 MB.");return}setBusy(true);setError("");try{await save(file)}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)close()}}><form className="workflow-modal evidence-modal" onSubmit={submit}><header><div><span>EVIDENCIA DE ENTREGA</span><h2>Confirmar entrega</h2><p>{order.number} · {order.client}</p></div><button type="button" onClick={close} disabled={busy} aria-label="Cerrar">×</button></header><div className="workflow-modal-body"><p className="evidence-help">Adjunta una foto legible de la factura firmada por el cliente. El pedido se marcará como entregado únicamente después de guardarla.</p><label>Factura firmada<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={e=>choose(e.target.files?.[0])} disabled={busy}/><small>JPG, PNG o WEBP · máximo 10 MB.</small></label>{preview&&<img className="evidence-preview" src={preview} alt="Vista previa de la evidencia"/>}{error&&<div className="workflow-error" role="alert">{error}</div>}</div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>Cancelar</button><button disabled={busy||!file}>{busy?"Guardando...":"Guardar y confirmar entrega"}</button></footer></form></div>;
}

function ActivityHistoryDialog({detail:d,canViewDocuments,close}:{detail:Detail;canViewDocuments:boolean;close:()=>void}) {
 const[history,setHistory]=useState<ApprovalAudit[]>([]),[invoices,setInvoices]=useState<InvoiceAudit[]>([]);
 useEffect(()=>{request(`/workflow/orders/${d.id}/history`).then(setHistory).catch(()=>setHistory([]));if(canViewDocuments)request(`/workflow/orders/${d.id}/invoice-history`).then(setInvoices).catch(()=>setInvoices([]))},[d.id,canViewDocuments]);
 return <div className="review-backdrop" role="dialog" aria-modal="true" aria-label="Historial de actividad"><div className="review-dialog activity-dialog"><header><div><span>AUDITORÍA</span><h2>Historial de actividad</h2><p>{d.number} · acciones y documentos registrados</p></div><button onClick={close} aria-label="Cerrar">×</button></header><div className="review-body"><OrderTermsDetails terms={d.terms}/><section className="activity-panel">{d.rejection&&<article className="activity-alert rejected"><b>Pedido rechazado</b><p>{d.rejection.reason}</p><small>{d.rejection.rejectedBy} · {formatLimaDateTime(d.rejection.rejectedAt)}</small></article>}{d.deliveryRejection&&<article className="activity-alert rejected"><b>Entrega rechazada</b><p>{d.deliveryRejection.reason}</p><small>{d.deliveryRejection.rejectedBy} · {formatLimaDateTime(d.deliveryRejection.rejectedAt)}</small></article>}{history.length?<div className="activity-timeline">{[...history].reverse().map((x,i)=><article key={`${x.userName}-${x.decidedAt}-${i}`}><i/><div><b>{approvalAuditLabel(x)}</b><span>{x.area} · {x.userName}</span>{x.reason&&<p>{x.reason}</p>}<time>{formatLimaDateTime(x.decidedAt)}</time></div></article>)}</div>:<p className="activity-empty">Todavía no hay aprobaciones, comentarios o modificaciones registradas.</p>}{canViewDocuments&&<div className="activity-invoices"><h3>Documentos</h3>{invoices.map(x=><article key={x.id}><div><b>{x.invoiceNumber} · versión {x.version}</b><small>{x.fileName} · {x.uploadedBy} · {formatLimaDateTime(x.createdAt)}</small>{x.endReason&&<small>{x.endReason}</small>}</div><span className={`invoice-state ${x.status.toLowerCase()}`}>{x.status==="Active"?"Vigente":"Reemplazada"}</span></article>)}{d.deliveryEvidence&&<article><div><b>Evidencia de entrega</b><small>{d.deliveryEvidence.fileName} · {d.deliveryEvidence.uploadedBy} · {formatLimaDateTime(d.deliveryEvidence.createdAt)}</small></div><a className="history-document-link" href={`/api/workflow/orders/${d.id}/delivery-evidence`} target="_blank" rel="noreferrer">Ver</a></article>}{!invoices.length&&!d.deliveryEvidence&&<p className="activity-empty">No hay documentos registrados.</p>}</div>}</section></div><footer><span/><button className="secondary" onClick={close}>Cerrar</button></footer></div></div>;
}

function RejectDialog({close,save}:{close:()=>void;save:(reason:string)=>Promise<void>}) {
  const[reason,setReason]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(reason.trim().length<3){setError("Escribe el motivo del rechazo.");return}setBusy(true);setError("");try{await save(reason.trim())}catch(ex:any){setError(ex.message)}finally{setBusy(false)}};
  return <div className="workflow-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)close()}}><form className="workflow-modal reject-modal" onSubmit={submit}><header><div><span>RECHAZO</span><h2>Rechazar pedido</h2><p>El vendedor podrá consultar este motivo.</p></div><button type="button" onClick={close} disabled={busy} aria-label="Cerrar">×</button></header><div className="workflow-modal-body"><label>Motivo obligatorio<textarea autoFocus value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} rows={4} placeholder="Explica brevemente por qué se rechaza el pedido" disabled={busy}/><small>{reason.length}/500 caracteres</small></label>{error&&<div className="workflow-error" role="alert">{error}</div>}</div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>Volver</button><button className="danger-action" disabled={busy||reason.trim().length<3}>{busy?"Registrando...":"Confirmar rechazo"}</button></footer></form></div>;
}

const warehouseStages: Record<string, { label: string; next?: string; nextLabel?: string }> = {
  Billed: { label: "Pendiente de preparación", next: "Picking", nextLabel: "En preparación" },
  Picking: { label: "En preparación", next: "Ready", nextLabel: "Listo en almacén" },
  Ready: { label: "Listo en almacén", next: "InTransit", nextLabel: "En ruta" },
  InTransit: { label: "En ruta", next: "Delivered", nextLabel: "Entregado" },
  Delivered: { label: "Entregado" },
  DeliveryRejected: { label: "Entrega rechazada" },
};
function ActionIcon({name}:{name:"print"|"download"|"edit"|"invoice"|"image"|"history"|"tracking"}) { const paths={invoice:"M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6",image:"M4 5h16v14H4z M8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M4 17l5-5 4 4 2-2 5 5",history:"M12 8v5l3 2 M3.5 9a9 9 0 1 1 0 6 M3 4v5h5",tracking:"M5 19V5 M5 7h9l-2 3 2 3H5 M19 5v14"};return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name==="print"?<><path d="M6 9V3h12v6M6 17H4V9h16v8h-2M6 14h12v7H6z"/><path d="M17 11h.01"/></>:name==="edit"?<><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></>:name==="download"?<><path d="M12 3v12m-4-4 4 4 4-4"/><path d="M4 16v4h16v-4"/></>:<path d={paths[name]}/>}</svg> }
function MoreOptions({children}:{children:React.ReactNode}){const[open,setOpen]=useState(false),[position,setPosition]=useState({top:0,left:0,above:false});const trigger=useRef<HTMLButtonElement>(null);const items=React.Children.toArray(children).filter(Boolean);if(!items.length)return null;const toggle=()=>{if(!open&&trigger.current){const r=trigger.current.getBoundingClientRect(),width=250,estimatedHeight=Math.min(360,items.length*44+12),above=window.innerHeight-r.bottom<estimatedHeight&&r.top>estimatedHeight;setPosition({top:above?Math.max(8,r.top-6):Math.min(window.innerHeight-8,r.bottom+6),left:Math.max(8,Math.min(window.innerWidth-width-8,r.right-width)),above})}setOpen(!open)};return <div className="order-more"><button ref={trigger} className="order-more-trigger" aria-label="Más opciones" title="Más opciones" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>⋮</button>{open&&createPortal(<><button className="order-more-dismiss" aria-label="Cerrar menú" onClick={()=>setOpen(false)}/><div className={`order-more-menu order-more-portal${position.above?" opens-above":""}`} style={{top:position.top,left:position.left}} role="menu" onClick={()=>setOpen(false)}>{items}</div></>,document.body)}</div>}
function WarehouseUpdate({order,save,deliver}:{order:Order;save:(id:number,status:string,reason?:string)=>Promise<boolean>;deliver:()=>void}) {
  const stage=warehouseStages[order.fulfillmentStatus==="AwaitingBilling"&&isSample(order)?"Billed":order.fulfillmentStatus];
  const [selected,setSelected]=useState("");
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [open,setOpen]=useState(false);
  if(!stage) return null;
  return <div className="warehouse-update">{stage.next ? <button className="warehouse-open" onClick={()=>setOpen(true)}>Actualizar estado</button> : <span className="fulfillment-tag">{stage.label}</span>}{open && <div className="warehouse-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setOpen(false)}}><div className="warehouse-dialog" role="dialog" aria-modal="true" aria-labelledby={`warehouse-title-${order.id}`}><h3 id={`warehouse-title-${order.id}`}>Actualizar pedido</h3><p>{order.number} · {order.client}</p><div className="warehouse-current">Estado actual <strong>{stage.label}</strong></div><label>Nuevo estado<select value={selected} onChange={e=>setSelected(e.target.value)} disabled={busy}><option value="">Seleccionar siguiente paso</option><option value={stage.next}>{stage.nextLabel}</option>{order.fulfillmentStatus==="InTransit"&&<option value="DeliveryRejected">Entrega rechazada</option>}</select></label>{selected==="DeliveryRejected"&&<label>Motivo obligatorio<textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3} maxLength={500} placeholder="Indica por qué se rechazó la entrega"/></label>}<div className="warehouse-dialog-actions"><button className="secondary" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button><button disabled={!selected||busy||(selected==="DeliveryRejected"&&reason.trim().length<3)} onClick={async()=>{if(selected==="Delivered"){setOpen(false);deliver();return}setBusy(true);try{if(await save(order.id,selected,reason.trim()))setOpen(false)}finally{setBusy(false)}}}>{selected==="Delivered"?"Adjuntar evidencia":busy?"Guardando...":"Guardar estado"}</button></div></div></div>}</div>;
}
const trackingSteps = [
  {label:"Enviado",path:"M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5"},
  {label:"Aprobaciones",path:"M4 12l5 5L20 6 M5 4h14v4 M5 8v12h14v-8"},
  {label:"Facturación",path:"M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"},
  {label:"En preparación",path:"M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10"},
  {label:"Listo",path:"M3 10l9-7 9 7v11H3z M7 21v-7h10v7 M8 10h8"},
  {label:"En ruta",path:"M2 6h12v11H2z M14 10h4l4 4v3h-8z M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4"},
  {label:"Entregado",path:"M3 11l9-8 9 8v10H3z M8 14l3 3 5-6"},
];
function OrderTracking({order}:{order:Order}) {
  const fulfillment=order.fulfillmentStatus;const approvalCount=Number(order.creditsApproval==="Approved")+Number(order.commercialApproval==="Approved");const completed=[true,approvalCount===2,(isSample(order)&&approvalCount===2)||["Billed","Picking","Ready","InTransit","Delivered","DeliveryRejected"].includes(fulfillment),["Picking","Ready","InTransit","Delivered","DeliveryRejected"].includes(fulfillment),["Ready","InTransit","Delivered","DeliveryRejected"].includes(fulfillment),["InTransit","Delivered","DeliveryRejected"].includes(fulfillment),fulfillment==="Delivered"];
  const failureIndex=fulfillment==="DeliveryRejected"?6:order.status==="Observed"?1:order.status==="Annulled"?(["Credits","Commercial"].includes(order.rejectionStage)?1:0):-1;const observed=order.status==="Observed";const current=failureIndex>=0?failureIndex:completed.lastIndexOf(true)+1<trackingSteps.length?completed.lastIndexOf(true)+1:trackingSteps.length-1;
  const statusText=observed?"Pedido observado en Aprobaciones":fulfillment==="DeliveryRejected"?"Entrega rechazada":order.status==="Annulled"?(["Credits","Commercial"].includes(order.rejectionStage)?"Pedido cancelado en Aprobaciones":"Pedido cancelado o rechazado"):"Seguimiento del pedido";
  return <div className="tracking"><strong>{statusText}</strong><div className="tracking-scroll"><div className="tracking-steps">{trackingSteps.map(({label,path},i)=>{const failed=i===failureIndex;const partial=i===1&&approvalCount===1&&!failed;const moving=failureIndex<0&&current>0&&i===current-1;const visibleLabel=fulfillment==="DeliveryRejected"&&i===6?"Rechazado":i===2&&isSample(order)?"Sin factura":label;return <div key={label} className={`tracking-step ${completed[i]&&!failed?"complete":""} ${partial?"partial":""} ${i===current&&!failed?"current":""} ${failed?(observed?"observed-failure":"rejected-step"):""}`}><span className="tracking-icon"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg></span><b>{visibleLabel}{i===1&&<small className="tracking-approval-count">{approvalCount}/2</small>}</b>{i<trackingSteps.length-1&&<span className={`tracking-link ${completed[i]&&completed[i+1]?"done":failed||i+1===failureIndex?"rejected-link":moving?"in-progress":""}`}><i/></span>}</div>})}</div></div>{failureIndex>=0?<small className={`tracking-state-message ${observed?"observed":"rejected"}`} aria-live="polite"><i aria-hidden="true">!</i>{order.rejectionReason|| (observed?"Pedido observado en Aprobaciones.":"Pedido rechazado o cancelado.")}</small>:<small className="tracking-state-message normal" aria-live="polite">{approvalCount===1?"Aprobaciones en proceso: 1 de 2 completada.":"El pedido se encuentra en la etapa indicada."}</small>}</div>;
}

function DynamicOrderReview(props:{detail:Detail;close:()=>void;decide?:((x:"Approved"|"Rejected")=>void)}){return <DynamicOrderReviewBase {...props}/>}
function DynamicOrderReviewBase({detail:d,close,decide}:{detail:Detail;close:()=>void;decide?:((x:"Approved"|"Rejected")=>void)}){
 const label=(s?:string)=>s==="Accepted"?"Aceptado":s==="Observed"?"Observado":s==="Annulled"?"Cancelado":"Pendiente";
 return <div className="review-backdrop" role="dialog" aria-modal="true"><div className="review-dialog"><header><div><span>DETALLE DEL PEDIDO</span><h2>{d.number}</h2><p>Información principal y productos vigentes.</p></div><button onClick={close} aria-label="Cerrar">×</button></header><div className="review-body"><OrderTermsDetails terms={d.terms}/><div className="review-status"><span className={`status-pill ${(d.status||"").toLowerCase()}`}>{label(d.status)}</span><div><b>Aprobaciones completadas</b><b>{d.approvalSummary||"0/0"}</b></div></div><section className="review-info"><div><span>Cliente</span><b>{d.client}</b></div><div><span>Código de cliente</span><b>{d.clientCode}</b></div><div><span>RUC</span><b>{d.ruc}</b></div><div><span>Fecha</span><b>{formatLimaDateTime(d.createdAt)}</b></div><div><span>Vendedor</span><b>{d.seller}</b></div><div><span>Código vendedor</span><b>{d.sellerCode||d.seller}</b></div><div className="wide"><span>Dirección fiscal</span><b>{d.fiscalAddress||"—"}</b></div><div className="wide"><span>Dirección de entrega</span><b>{d.deliveryAddress||"—"}</b></div><div><span>Forma de pago</span><b>{d.paymentTerms||"—"}</b></div><div className="wide"><span>Observaciones</span><b>{d.deliveryNotes||"Sin observaciones"}</b></div></section><HorizontalScroller className="review-lines"><table><thead><tr><th>Código</th><th>Descripción</th><th>Presentación</th><th>Cajas</th><th>Unidades</th><th>Precio unit.</th><th>Importe</th></tr></thead><tbody>{d.items.map(x=><tr key={x.productCode}><td><b>{x.productCode}</b></td><td>{x.description}</td><td>{x.size||"—"}</td><td>{x.boxes||0}</td><td>{x.units??x.quantity}</td><td>S/ {x.unitPrice.toFixed(2)}</td><td><b>S/ {x.amount.toFixed(2)}</b></td></tr>)}</tbody></table></HorizontalScroller></div><footer><div><span>TOTAL</span><b>S/ {d.total.toFixed(2)}</b></div><div><button className="secondary" onClick={close}>Cerrar</button>{decide&&<><button className="review-reject" onClick={()=>decide("Rejected")}>Rechazar</button><button onClick={()=>decide("Approved")}>Aprobar orden</button></>}</div></footer></div></div>
}

function OrderReview({detail:d,close,decide,area}:{detail:Detail;close:()=>void;decide?:((x:"Approved"|"Rejected")=>void);area?:string}){
 const[history,setHistory]=useState<ApprovalAudit[]>([]);
 useEffect(()=>{request(`/orders/${d.id}/approval-history`).then(setHistory).catch(()=>setHistory([]))},[d.id]);
 const label=(s?:string)=>s==="Accepted"?"Aceptado":s==="Annulled"?"Cancelado":"Pendiente";
 const approval=(s?:string)=>s==="Approved"?"Aprobado":s==="Rejected"?"Rechazado":"Pendiente";
 const canDecide=decide&&((area==="Alfredo"&&!d.alfredoApproval)||(area==="Credits"&&!d.creditsApproval));
 return <div className="review-backdrop" role="dialog" aria-modal="true"><div className="review-dialog"><header><div><span>REVISIÓN DE PEDIDO</span><h2>{d.number}</h2><p>Revisa todos los datos antes de aprobar o rechazar.</p></div><button onClick={close}>×</button></header><div className="review-body"><OrderTermsDetails terms={d.terms}/><div className="review-status"><span className={`status-pill ${(d.status||"").toLowerCase()}`}>{label(d.status)}</span><div><b>Alfredo: {approval(d.alfredoApproval)}</b><b>Créditos: {approval(d.creditsApproval)}</b></div></div><div className="approval-history"><div className="approval-history-title"><b>Registro de aprobaciones</b><small>Decisiones guardadas con fecha y hora</small></div>{history.length?<div className="approval-history-list">{history.map(x=><div key={`${x.area}-${x.decidedAt}`}><span className={x.decision.toLowerCase()}>{x.decision==="Approved"?"Aprobado":"Rechazado"}</span><b>{x.area==="Credits"?"Créditos":x.area}</b><small>por {x.userName}</small><time>{formatLimaDateTime(x.decidedAt)}</time></div>)}</div>:<p className="approval-history-empty">Aún no se registraron decisiones.</p>}</div><section className="review-info"><div><span>Cliente</span><b>{d.client}</b></div><div><span>Código de cliente</span><b>{d.clientCode}</b></div><div><span>RUC</span><b>{d.ruc}</b></div><div><span>Fecha</span><b>{formatLimaDateTime(d.createdAt)}</b></div><div><span>Vendedor</span><b>{d.seller}</b></div><div><span>Código vendedor</span><b>{d.sellerCode||d.seller}</b></div><div className="wide"><span>Dirección fiscal</span><b>{d.fiscalAddress||"—"}</b></div><div className="wide"><span>Dirección de entrega</span><b>{d.deliveryAddress||"—"}</b></div><div><span>Forma de pago</span><b>{d.paymentTerms||"—"}</b></div><div className="wide"><span>Observaciones</span><b>{d.deliveryNotes||"Sin observaciones"}</b></div></section><HorizontalScroller className="review-lines"><table><thead><tr><th>Código</th><th>Descripción</th><th>Presentación</th><th>Cajas</th><th>Unidades</th><th>Precio unit.</th><th>Importe</th></tr></thead><tbody>{d.items.map(x=><tr key={x.productCode}><td><b>{x.productCode}</b></td><td>{x.description}</td><td>{(x as any).size||"—"}</td><td>{x.boxes||0}</td><td>{x.units??x.quantity}</td><td>S/ {x.unitPrice.toFixed(2)}</td><td><b>S/ {x.amount.toFixed(2)}</b></td></tr>)}</tbody></table></HorizontalScroller></div><footer><div><span>TOTAL</span><b>S/ {d.total.toFixed(2)}</b></div><div><button className="secondary" onClick={close}>Cerrar</button>{canDecide&&<><button className="review-reject" onClick={()=>decide!("Rejected")}>Rechazar</button><button onClick={()=>decide!("Approved")}>Aprobar orden</button></>}</div></footer></div></div>
}

function LegacyOrderModal({
  close,
  saved,
}: {
  close: () => void;
  saved: () => void;
}) {
  const [clients, setClients] = useState<Client[]>([]),
    [products, setProducts] = useState<Product[]>([]),
    [client, setClient] = useState<Client>(),
    [cq, setCq] = useState(""),
    [pq, setPq] = useState(""),
    [items, setItems] = useState<Item[]>([]),
    [notes, setNotes] = useState(""),
    [error, setError] = useState(""),
    [seller, setSeller] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    request("/clients?q=" + encodeURIComponent(cq)).then(setClients);
  }, [cq]);
  useEffect(() => {
    request("/products?q=" + encodeURIComponent(pq)).then(setProducts);
  }, [pq]);
  useEffect(() => {
    request("/auth/me").then((x) => setSeller(x.user));
  }, []);
  const total = items.reduce((a, i) => a + i.quantity * i.price, 0);
  const submit = async () => {
    if (busy) return;
    if (!client) { showToast("Selecciona un cliente antes de emitir el pedido.", "warning"); return; }
    if (!items.length) { showToast("Agrega al menos un producto al pedido.", "warning"); return; }
    const invalidQuantity = items.find((item) => item.quantity <= 0);
    if (invalidQuantity) { showToast(`Ingresa una cantidad válida para ${invalidQuantity.description}.`, "warning"); return; }
    const withoutStock = items.find((item) => item.quantity > item.stock);
    if (withoutStock) { showToast(`Stock insuficiente para ${withoutStock.description}. Disponible: ${withoutStock.stock}.`, "warning"); return; }
    setBusy(true);
    setError("");
    try {
      const created = await request("/orders", {
        method: "POST",
        body: JSON.stringify({
          clientId: client!.id,
          deliveryAddress: client!.deliveryAddress,
          deliveryNotes: notes,
          paymentTerms: client!.paymentTerms,
          items: items.map((i) => ({
            productCode: i.code,
            quantity: i.quantity,
            unitPrice: i.price,
          })),
        }),
      });
      await printOrder(created.id);
      saved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal order-modal" role="dialog" aria-modal="true">
      <div className="order-dialog">
        <div className="dialog-header">
          <div>
            <span className="eyebrow">NUEVO PEDIDO</span>
            <h2>Crear orden de pedido</h2>
            <p>Completa los datos y agrega productos con stock disponible.</p>
          </div>
          <button className="close-button" onClick={close}>
            ×
          </button>
        </div>
        <div className="dialog-body">
          <div className="form-section">
            <div className="section-title">
              <span>1</span>
              <div>
                <b>Datos del cliente y del pedido</b>
                <small>Información del formato oficial</small>
              </div>
            </div>
            <label>
              Cliente
              <div className="lookup">
                <input
                  value={cq}
                  onChange={(e) => {
                    setCq(e.target.value);
                    setClient(undefined);
                  }}
                  placeholder="Buscar por código, RUC o nombre"
                />
                <span>⌕</span>
              </div>
            </label>
            {!client && cq && (
              <div className="picker-panel">
                {clients.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setClient(c);
                      setCq(c.name);
                    }}
                  >
                    <div>
                      <b>{c.name}</b>
                      <small>
                        {c.code} · RUC {c.ruc}
                      </small>
                    </div>
                    <span>Seleccionar</span>
                  </button>
                ))}
              </div>
            )}
            {client && (
              <div className="order-data-grid">
                <label>
                  Cliente
                  <input value={client.name} readOnly />
                </label>
                <label>
                  Código de cliente
                  <input value={client.code} readOnly />
                </label>
                <label>
                  Dirección fiscal
                  <input value={client.fiscalAddress || ""} readOnly />
                </label>
                <label>
                  Cód. de vendedor
                  <input value={seller} readOnly />
                </label>
                <label>
                  RUC
                  <input value={client.ruc} readOnly />
                </label>
                <label>
                  Fecha
                  <input
                    value={new Date().toLocaleDateString("es-PE")}
                    readOnly
                  />
                </label>
                <label>
                  Forma de pago
                  <input value={client.paymentTerms || ""} readOnly />
                </label>
                <label>
                  Dirección de entrega
                  <input value={client.deliveryAddress || ""} readOnly />
                </label>
              </div>
            )}
          </div>
          <div className="form-section">
            <div className="section-title">
              <span>2</span>
              <div>
                <b>Productos del pedido</b>
                <small>Código, cantidad, descripción, precio e importe</small>
              </div>
            </div>
            <label>
              Buscar producto
              <div className="lookup">
                <input
                  value={pq}
                  onChange={(e) => setPq(e.target.value)}
                  placeholder="Escribe el código o descripción"
                />
                <span>⌕</span>
              </div>
            </label>
            {pq && (
              <div className="picker-panel product-picker">
                {products
                  .filter(
                    (p) => p.stock > 0 && !items.some((i) => i.code === p.code),
                  )
                  .slice(0, 6)
                  .map((p) => (
                    <button
                      key={p.code}
                      onClick={() => {
                        setItems([
                          ...items,
                          { ...p, quantity: 1, price: p.unitPrice },
                        ]);
                        setPq("");
                      }}
                    >
                      <div>
                        <b>{p.description}</b>
                        <small>
                          {p.code} · {p.size}
                        </small>
                      </div>
                      <span className="stock-chip">Stock {p.stock}</span>
                    </button>
                  ))}
              </div>
            )}
            <div className="dialog-table">
              <table>
                <thead>
                  <tr>
                    <th>Cód. producto</th>
                    <th>Cantidad</th>
                    <th>Descripción</th>
                    <th>Stock</th>
                    <th>Precio unit.</th>
                    <th>Importe</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i, n) => (
                    <tr key={i.code}>
                      <td>
                        <b>{i.code}</b>
                      </td>
                      <td>
                        <input
                          type="number"
                          min=".001"
                          max={i.stock}
                          value={i.quantity}
                          onChange={(e) =>
                            setItems(
                              items.map((x, k) =>
                                k === n
                                  ? { ...x, quantity: +e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>{i.description}</td>
                      <td>{i.stock}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step=".01"
                          value={i.price}
                          onChange={(e) =>
                            setItems(
                              items.map((x, k) =>
                                k === n ? { ...x, price: +e.target.value } : x,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <b>S/ {(i.quantity * i.price).toFixed(2)}</b>
                      </td>
                      <td>
                        <button
                          className="remove-line"
                          onClick={() =>
                            setItems(items.filter((_, k) => k !== n))
                          }
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!items.length && (
                <div className="line-empty">
                  Agrega productos usando el buscador.
                </div>
              )}
            </div>
          </div>
          <div className="form-section">
            <div className="section-title">
              <span>3</span>
              <div>
                <b>Observaciones de entrega</b>
                <small>Indicaciones adicionales</small>
              </div>
            </div>
            <label>
              Obs. de entrega
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Horario, referencia o indicaciones para la entrega"
              />
            </label>
          </div>
        </div>
        <div className="dialog-footer">
          <div>
            {error && <span className="inline-error">{error}</span>}
            <span className="grand-total">
              TOTAL <b>S/ {total.toFixed(2)}</b>
            </span>
          </div>
          <div>
            <button className="secondary" onClick={close}>
              Cancelar
            </button>
            <button
              disabled={busy}
              onClick={submit}
            >
              {busy ? "Emitiendo..." : "Emitir e imprimir PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
