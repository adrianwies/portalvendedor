import { formatLimaDate, formatLimaDateTime } from "./dateTime";
import { showToast } from "./Toast";
import { describeOrderTerms, describeProvinceDelivery, type OrderTerms } from "./OrderTerms";

type Approval = { userName: string; decision: string; decidedAt: string };
type PrintableOrder = {
  id:number;number:string;createdAt:string;clientCode:string;client:string;ruc:string;
  fiscalAddress:string;deliveryAddress:string;paymentTerms:string;deliveryNotes:string;seller:string;total:number;terms?:OrderTerms;
  items:{productCode:string;description:string;size?:string;pack?:number;quantity:number;boxes?:number;units?:number;unitPrice:number;amount:number}[];
};
type ApiRequest = (path:string,init?:RequestInit)=>Promise<any>;

const escapeHtml=(value:unknown)=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]!));
const formatDate = formatLimaDateTime;

async function loadOrder(id:number,request:ApiRequest){
  const [order,history]:[PrintableOrder,Approval[]]=await Promise.all([
    request(`/workflow/orders/${id}/print`),
    request(`/workflow/orders/${id}/history`).catch(()=>[]),
  ]);
  return {order,approvals:history.filter(x=>x.decision==="Approved")};
}

export function buildOrderHtml(order:PrintableOrder,approvals:Approval[],autoPrint=false){
  const provinceFields = describeProvinceDelivery(order.terms);
  const renderFields = (fields: [string, string][]) => fields.map(([label, value]) => `<div><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`).join("");
  const termsFields = describeOrderTerms(order.terms && { ...order.terms, provinceDelivery: null });
  const province = provinceFields.length ? `<section class="province"><div class="section-title">ENTREGA A PROVINCIA</div><div class="info">${renderFields(provinceFields)}</div></section>` : "";
  const rows=order.items.map(item=>`<tr><td>${escapeHtml(item.productCode)}</td><td class="number">${item.boxes||0}</td><td class="number">${item.units??item.quantity}</td><td class="description">${escapeHtml(item.description)}</td><td>${escapeHtml(item.size||"—")}</td><td class="number">${item.pack||1}</td><td class="money">S/ ${item.unitPrice.toFixed(2)}</td><td class="money strong">S/ ${item.amount.toFixed(2)}</td></tr>`).join("");
  const approvalRows=approvals.length?approvals.map(x=>`<div class="approval"><span class="approval-check">✓</span><div><b>${escapeHtml(x.userName)}</b><small>${escapeHtml(formatDate(x.decidedAt))}</small></div></div>`).join(""):`<p class="approval-pending">Pendiente de aprobación</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Orden ${escapeHtml(order.number)}</title><style>
  @page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#e7edf1;color:#17252f;font-family:Arial,sans-serif}.document{width:210mm;min-height:297mm;margin:0 auto;padding:12mm;background:#fff;font-size:9.2px}.header{display:grid;grid-template-columns:42mm 1fr 48mm;align-items:center;gap:5mm;padding-bottom:4mm;border-bottom:1mm solid #0069a6}.logo-wrap{width:38mm;height:16mm;display:flex;align-items:center;justify-content:flex-start}.logo-wrap img{display:block;width:auto;height:auto;max-width:38mm;max-height:16mm;object-fit:contain}.header h1{margin:0;color:#003b5c;font-size:20px;text-align:center;white-space:nowrap}.header address{color:#52636d;font-size:8px;font-style:normal;line-height:1.45;text-align:right}.section-title{margin-top:4mm;padding:1.8mm 2.3mm;background:#0069a6;color:#fff;font-size:8.5px;font-weight:700;letter-spacing:.03em}.info{display:grid;grid-template-columns:1fr 1fr;border:1px solid #cad6dd;border-top:0}.info>div{display:grid;grid-template-columns:29mm 1fr;min-height:8mm;border-bottom:1px solid #dfe6ea}.info>div:nth-child(odd){border-right:1px solid #dfe6ea}.info>div.full{grid-column:1/-1;border-right:0}.info span{padding:2mm;background:#eef5f8;font-weight:700}.info b{padding:2mm;font-weight:400;overflow-wrap:anywhere}.products{width:100%;margin-top:4mm;border-collapse:collapse;table-layout:fixed}.products col.code{width:11%}.products col.qty{width:7%}.products col.type{width:9%}.products col.desc{width:39%}.products col.size{width:8%}.products col.pack{width:6%}.products col.price{width:10%}.products col.amount{width:10%}.products thead{display:table-header-group}.products tr{break-inside:avoid;page-break-inside:avoid}.products th,.products td{padding:1.7mm 1.25mm;border:1px solid #cad6dd;vertical-align:top;overflow-wrap:anywhere}.products th{background:#0069a6;color:#fff;font-size:7.5px;text-align:left;white-space:nowrap}.products td{font-size:7.8px;line-height:1.3}.products .description{font-size:8.2px}.products .number,.products .money{text-align:right;white-space:nowrap}.products .strong{font-weight:700}.total{width:72mm;margin-left:auto;display:flex;justify-content:space-between;padding:2.5mm 3.5mm;background:#0069a6;color:#fff;font-size:11px;font-weight:700}.notes,.approvals{margin-top:3mm;border:1px solid #cad6dd;padding:2.5mm;break-inside:avoid;page-break-inside:avoid}.notes{min-height:13mm}.notes b,.approvals>h2{display:block;margin:0 0 1.5mm;color:#003b5c;font-size:8.5px}.approval-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2mm}.approval{display:flex;align-items:center;gap:2mm;padding:2mm;background:#eef5f8;border-radius:1.5mm}.approval-check{display:grid;place-items:center;width:6mm;height:6mm;border-radius:50%;background:#16855b;color:#fff;font-weight:700}.approval b,.approval small{display:block}.approval small{margin-top:.6mm;color:#52636d}.approval-pending{margin:0;color:#687b86;font-style:italic}.footer{margin-top:4mm;color:#71818a;font-size:7px;text-align:center}
.province{break-inside:avoid;page-break-inside:avoid}.province .info>div:last-child{grid-column:1/-1;border-right:0}.province .info b{white-space:pre-wrap}
  @media print{html,body{background:#fff}.document{margin:0;box-shadow:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body><main class="document"><header class="header"><div class="logo-wrap"><img src="${location.origin}/branding/logolcgroup.png" alt="LC Group"></div><h1>ORDEN DE PEDIDO</h1><address>Jr. Perseo 152 - Urb. La Campina<br>Chorrillos - Lima<br>Teléfono: (01) 467-5800</address></header><div class="section-title">DATOS DEL CLIENTE Y DEL PEDIDO</div><section class="info"><div><span>Cliente</span><b>${escapeHtml(order.client)}</b></div><div><span>Código de cliente</span><b>${escapeHtml(order.clientCode)}</b></div><div><span>Dirección fiscal</span><b>${escapeHtml(order.fiscalAddress)}</b></div><div><span>Cód. de vendedor</span><b>${escapeHtml(order.seller)}</b></div><div><span>RUC / documento</span><b>${escapeHtml(order.ruc)}</b></div><div><span>Fecha</span><b>${escapeHtml(formatLimaDate(order.createdAt))}</b></div><div><span>Forma de pago</span><b>${escapeHtml(order.paymentTerms)}</b></div><div><span>N.º de pedido</span><b>${escapeHtml(order.number)}</b></div><div class="full"><span>Dirección de entrega</span><b>${escapeHtml(order.deliveryAddress)}</b></div>${renderFields(termsFields)}</section>${province}<table class="products"><colgroup><col class="code"><col class="qty"><col class="qty"><col class="desc"><col class="size"><col class="pack"><col class="price"><col class="amount"></colgroup><thead><tr><th>Código</th><th>Cajas</th><th>Unidades</th><th>Descripción</th><th>Size</th><th>Pack</th><th>Precio/un.</th><th>Importe</th></tr></thead><tbody>${rows}</tbody></table><div class="total"><span>TOTAL GENERAL</span><span>S/ ${order.total.toFixed(2)}</span></div><section class="notes"><b>Observaciones de entrega</b>${escapeHtml(order.deliveryNotes||"—")}</section><section class="approvals"><h2>Orden aprobada</h2><div class="approval-list">${approvalRows}</div></section><div class="footer">Pedido ${escapeHtml(order.number)}</div></main>${autoPrint?`<script>window.onload=()=>setTimeout(()=>window.print(),500)<\/script>`:""}</body></html>`;
}

export async function printProfessionalOrder(id:number,request:ApiRequest){
  const w=window.open("","_blank","width=1000,height=850");if(!w){showToast("El navegador bloqueó la vista de impresión.","warning");return}
  const {order,approvals}=await loadOrder(id,request);w.document.open();w.document.write(buildOrderHtml(order,approvals,true));w.document.close();
}

export async function saveProfessionalOrderPdf(id:number,request:ApiRequest){
  const [{jsPDF},{default:html2canvas}]=await Promise.all([import("jspdf"),import("html2canvas")]);
  const {order,approvals}=await loadOrder(id,request);const frame=document.createElement("iframe");frame.style.cssText="position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0";document.body.appendChild(frame);
  try{frame.srcdoc=buildOrderHtml(order,approvals,false);await new Promise<void>((resolve,reject)=>{frame.onload=()=>resolve();setTimeout(()=>reject(Error("No se pudo preparar el PDF.")),10000)});const doc=frame.contentDocument!;await Promise.all(Array.from(doc.images).map(img=>img.complete?Promise.resolve():new Promise<void>(resolve=>{img.onload=()=>resolve();img.onerror=()=>resolve()})));const element=doc.querySelector<HTMLElement>(".document")!;const canvas=await html2canvas(element,{scale:2,useCORS:true,backgroundColor:"#ffffff",logging:false});const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});const pageHeightPx=Math.floor(canvas.width*297/210);const province = element.querySelector(".province")?.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    const scale = canvas.width / bounds.width;
    const provinceTop = province ? Math.floor((province.top - bounds.top) * scale) : -1;
    const provinceBottom = province ? Math.ceil((province.bottom - bounds.top) * scale) : -1;
    let offset=0,page=0;while(offset<canvas.height){
      const boundary = offset + pageHeightPx;
      const avoidProvinceSplit = provinceTop > offset && provinceTop < boundary && provinceBottom > boundary && provinceBottom - provinceTop <= pageHeightPx;
      const height = Math.min(avoidProvinceSplit ? provinceTop - offset : pageHeightPx, canvas.height - offset);const slice=document.createElement("canvas");slice.width=canvas.width;slice.height=height;slice.getContext("2d")!.drawImage(canvas,0,offset,canvas.width,height,0,0,canvas.width,height);if(page++)pdf.addPage();pdf.addImage(slice.toDataURL("image/png"),"PNG",0,0,210,height*210/canvas.width,undefined,"FAST");offset+=height}pdf.save(`Orden-${order.number}.pdf`);showToast("PDF generado correctamente.","success");}
  finally{frame.remove()}
}
