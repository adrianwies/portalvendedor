import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Box, Check, CheckCircle2, ChevronDown, Coins, Eye, Send, Download, FileSpreadsheet, History, Info, MapPin, Search, ShoppingCart, Store, Tags, Trash2, Upload, X } from "lucide-react";
import { RetailImportHistory, RetailExcelIcon, retailDate, retailTime } from "./RetailImportHistory";
import { RetailClientAssociation } from "./RetailClientAssociation";
import "./retail-import.css";
import "./retail-import-v2.css";
import "./retail-import-v3.css";
import "./retail-batch.css";
import { showToast } from "./Toast";

const api=async(path:string,init?:RequestInit)=>{const r=await fetch("/api/retail-import"+path,init);const body=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(body.message||"No se pudo completar la operación."),{stockChanged:body.stockChanged});return body};
type Candidate={id:number;name:string;retailer:string;score:number;missing:string[]};
type Analysis={file:string;status:string;recommendedFormatId?:number;selectedFormatId?:number;candidates:Candidate[];sheets?:{name:string;rows:string[][]}[];message?:string};
type UploadResult={importId?:number;file:string;status:string;orders?:number;pending?:number;duplicates?:number;message?:string;fileBytes?:number;createdAt?:string};
type DetectedOrder={id:number;retailer:string;orderNumber:string;client:string;destinationCode:string;destination:string;deliveryAddress:string;status:string;lines:number;matched:number;pending:number;locationMapped:boolean;draftId?:number;convertedOrderId?:number;demandOnly?:boolean;issueState?:"Stock"|"Error";issueMessage?:string;internalNumber?:string;resolvedAddress?:string;resolvedClient?:string;amount?:number;adjusted?:boolean;resolution?:"Issued"|"Demand"|"DemandLegacy"|"Audit"|"Ready"|"Review"|"Retry"|"Prepare";demandDraftId?:number};
type RetailDemandDetail={orderNumber:string;closedAt?:string;confirmedAt?:string;lines:{code:string;product:string;requested:number;issued:number;unmet:number;stock:number}[]};
type DraftResult={created:{orderId:number;draftId:number}[];existing:{orderId:number;draftId:number}[];errors:{orderId:number;message:string}[]};
const canDraft=(o:DetectedOrder)=>!completed(o)&&o.resolution!=="Audit"&&(o.status==="Ready"||o.status==="Changed")&&o.locationMapped&&o.lines>0&&o.pending===0;

const completed=(o:DetectedOrder)=>o.resolution==="Issued"||o.resolution==="Demand"||o.resolution==="DemandLegacy"||Boolean(o.convertedOrderId||o.demandOnly);
const canIssue=(o:DetectedOrder)=>!!o.draftId&&(o.resolution==="Ready"||o.resolution==="Retry");
export const retailBatchKey=(user:any)=>"airy.retail.batch."+(user.id??user.user??user.userName??user.role);
type BatchFile=Pick<UploadResult,"importId"|"file"|"status"|"fileBytes"|"createdAt">;

export function RetailOrderImport({close,onOpenDraft,onOpenOrder,onIssued,revision,user,onHistoryChange}:{close:()=>void;onOpenDraft:(id:number)=>Promise<void>;onOpenOrder:(id:number)=>Promise<void>;onIssued:()=>void;revision:number;user:any;onHistoryChange:(open:boolean)=>void}){
 const mainRef=useRef<HTMLElement>(null);
 const[step,setStep]=useState(1),[managed,setManaged]=useState(false),[files,setFiles]=useState<File[]>([]),[busy,setBusy]=useState(false),[analyses,setAnalyses]=useState<Analysis[]>([]),[results,setResults]=useState<UploadResult[]>([]),[orders,setOrders]=useState<DetectedOrder[]>([]),[selection,setSelection]=useState<Record<number,boolean>>({}),[issueIds,setIssueIds]=useState<number[]>([]),[issuing,setIssuing]=useState<number>(),[demandDetail,setDemandDetail]=useState<RetailDemandDetail>(),[draftErrors,setDraftErrors]=useState<DraftResult["errors"]>([]),[activeOrder,setActiveOrder]=useState<number>(),[lines,setLines]=useState<any[]>([]),[historyOpen,setHistoryOpen]=useState(false),[locationOrder,setLocationOrder]=useState<DetectedOrder>(),[error,setError]=useState(""),[retailers,setRetailers]=useState<string[]>([]);
 useEffect(()=>{void api("/formats").then((x:any[])=>setRetailers([...new Set(x.filter(f=>f.active).map(f=>f.retailer))] as string[])).catch(()=>{})},[]);
 useEffect(()=>{onHistoryChange(historyOpen);if(historyOpen)return;const y=window.scrollY,previous=document.body.style.overflow;document.body.style.overflow="hidden";window.scrollTo({top:0,left:0});return()=>{document.body.style.overflow=previous;window.scrollTo({top:y,left:0})}},[historyOpen,onHistoryChange]);
 const selectedAnalysis=(name:string)=>analyses.find(x=>x.file===name);
 useEffect(()=>{mainRef.current?.scrollTo({top:0,left:0})},[step]);
 const analyze=async()=>{if(!files.length)return;setBusy(true);setError("");try{const form=new FormData();files.forEach(f=>form.append("files",f));const data:Analysis[]=await api("/analyze",{method:"POST",body:form});setAnalyses(data.map(x=>({...x,selectedFormatId:x.recommendedFormatId})));}catch(e:any){setError(e.message)}finally{setBusy(false)}};
 const process=async()=>{if(files.some(f=>!selectedAnalysis(f.name)?.selectedFormatId)){setError("Selecciona un formato para cada archivo antes de continuar.");return}setBusy(true);setError("");try{const imported:UploadResult[]=[];for(const file of files){const form=new FormData();form.append("files",file);form.append("formatId",String(selectedAnalysis(file.name)!.selectedFormatId));const response:UploadResult[]=await api("/upload",{method:"POST",body:form});imported.push(...response)}setResults(imported);const ids=imported.flatMap(x=>x.importId?[x.importId]:[]);const detected:DetectedOrder[]=(await Promise.all(ids.map(id=>api(`/imports/${id}`)))).flat();setOrders(detected);setSelection({});setIssueIds([]);setDraftErrors([]);setManaged(false);setStep(2)}catch(e:any){setError(e.message)}finally{setBusy(false)}};
 const key=retailBatchKey(user);
 const readBatch=async(batch:BatchFile[],failed=new Map<number,string>())=>{
   const ids=batch.flatMap(row=>row.importId?[row.importId]:[]);
   const rows:DetectedOrder[]=(await Promise.all(ids.map(id=>api("/imports/"+id)))).flat();
   setOrders(rows.map(row=>failed.has(row.id)&&!completed(row)&&!row.issueState
     ?{...row,resolution:"Retry",issueState:"Error",issueMessage:failed.get(row.id)}:row));
   return rows;
 };
 const resume=async(batch:BatchFile[])=>{
   setError("");setBusy(true);
   try{
     await readBatch(batch);
     setResults(batch);setDemandDetail(undefined);setSelection({});setIssueIds([]);setDraftErrors([]);setHistoryOpen(false);
     setManaged(true);setStep(4);
     localStorage.setItem(key,JSON.stringify(batch));
   }catch(e:any){setError(e.message)}finally{setBusy(false)}
 };
 useEffect(()=>{
   try {
     const previous:BatchFile[]=JSON.parse(localStorage.getItem(key)||"[]");
     if(previous.length)void resume(previous);
   } catch { localStorage.removeItem(key); }
 },[key]);
 const lastRevision=useRef(revision);
 useEffect(()=>{
   if(lastRevision.current===revision)return;
   lastRevision.current=revision;
   void readBatch(results).catch(()=>setError("No pudimos actualizar el lote. Puedes retomarlo desde Historial."));
 },[revision]);
 const leave=()=>{localStorage.removeItem(key);onHistoryChange(false);close()};
 const newBatch=()=>{
   localStorage.removeItem(key);setOrders([]);setResults([]);setFiles([]);setAnalyses([]);setError("");setHistoryOpen(false);setManaged(false);setStep(1);
 };
 const openDetail=async(order:DetectedOrder)=>{
   setBusy(true);setError("");
   try{
     if(order.convertedOrderId)await onOpenOrder(order.convertedOrderId);
     else if(order.demandDraftId)setDemandDetail(await api("/drafts/"+order.demandDraftId+"/demand"));
     else if(order.draftId&&!completed(order))await onOpenDraft(order.draftId);
     else if(!completed(order)&&order.status!=="Duplicate")await inspect(order.id);
   }catch(e:any){setError(e.message)}finally{setBusy(false)}
 };
 const inspect=async(id:number)=>{setActiveOrder(id);setLines(await api(`/orders/${id}/lines`));setStep(3)};
 const refreshLines=async()=>{if(!activeOrder)return;const next=await api(`/orders/${activeOrder}/lines`);setLines(next);const allMatched=next.length&&next.every((x:any)=>x.matchStatus==="Matched");setOrders(rows=>rows.map(x=>x.id===activeOrder?{...x,status:(x.status==="Ready"||x.status==="Blocked")?(allMatched?"Ready":"Blocked"):x.status,matched:next.filter((l:any)=>l.matchStatus==="Matched").length,pending:next.filter((l:any)=>l.matchStatus!=="Matched").length}:x));};
 const ready=orders.filter(canDraft);
 const selected=ready.filter(order=>selection[order.id]??order.status==="Ready").map(order=>order.id);
 const setSelected=(ids:number[])=>setSelection(current=>({...current,...Object.fromEntries(ready.map(order=>[order.id,ids.includes(order.id)]))}));
 const existingDrafts=orders.filter(order=>order.status==="DraftCreated"&&order.draftId&&!completed(order));
 const resolvedCount=orders.filter(completed).length;
 const pending=orders.filter(order=>!canDraft(order)&&order.status!=="Duplicate"&&order.status!=="DraftCreated");
 const selectedForIssue=orders.filter(order=>canIssue(order)&&issueIds.includes(order.id));
 const emitSelected=async()=>{
   if(busy||!selectedForIssue.length)return;
   setBusy(true);setError("");
   let emitted=0,failed=0;
   const stock:string[]=[];
   const retryable=new Map<number,string>();
   try{
     for(const order of selectedForIssue){
       setIssuing(order.id);
       try{
         const result=await api("/drafts/"+order.draftId+"/emit",{method:"POST"});
         if(!result.existing&&result.id)emitted++;
         setOrders(rows=>rows.map(row=>row.id===order.id?{...row,convertedOrderId:result.id,internalNumber:result.number,resolution:result.id?"Issued":row.resolution,issueState:undefined,issueMessage:undefined}:row));
         setIssueIds(ids=>ids.filter(id=>id!==order.id));
       }catch(e:any){
         const shortage=e.stockChanged===true;
         if(shortage)stock.push(order.orderNumber);
         else {failed++;retryable.set(order.id,e.message);}
         setOrders(rows=>rows.map(row=>row.id===order.id?{...row,resolution:shortage?"Review":"Retry",issueState:shortage?"Stock":"Error",issueMessage:e.message}:row));
         if(shortage)setIssueIds(ids=>ids.filter(id=>id!==order.id));
       }
     }
     if(emitted)showToast(emitted===1?"Se emitió 1 pedido correctamente.":"Se emitieron "+emitted+" pedidos correctamente.","success");
     if(stock.length)showToast(stock.length===1?"La OC "+stock[0]+" requiere revisión por stock insuficiente.":stock.length+" pedidos requieren revisión por stock insuficiente.","warning");
     if(failed)showToast("Revisa los errores de emisión en el lote.","error");
     await readBatch(results,retryable);
     onIssued();
   }catch{setError("No pudimos actualizar el lote. Vuelve a abrirlo para consultar el estado guardado.")}
   finally{setIssuing(undefined);setBusy(false)}
 };
 const drafts=async()=>{
   if(busy||!selected.length)return;
   setBusy(true);setError("");
   try{
     const result:DraftResult=await api("/drafts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({orderIds:selected})});
     const generated=new Map([...result.created,...result.existing].map(row=>[row.orderId,row.draftId]));
     setOrders(rows=>rows.map(order=>generated.has(order.id)?{...order,status:"DraftCreated",draftId:generated.get(order.id)}:order));
     localStorage.setItem(key,JSON.stringify(results));
     setDraftErrors(previous=>[...previous.filter(row=>!selected.includes(row.orderId)),...result.errors]);
     setManaged(true);setStep(4);await readBatch(results);
   }catch(e:any){setError(e.message)}finally{setBusy(false)}
 };
 const titleId=useId();
 const steps=["Archivos y formatos","Órdenes detectadas","Equivalencias","Gestión del lote"];
 const goToOrders=()=>{setDemandDetail(undefined);setActiveOrder(undefined);setLines([]);setStep(2)};
 if(historyOpen)return <RetailImportHistory back={leave} create={newBatch} busy={busy} notice={error}
   resume={row=>void resume([{importId:row.id,file:row.fileName,status:row.state,fileBytes:row.fileBytes,createdAt:row.createdAt}])}/>;
 return <div className="retail-backdrop retail-batch-backdrop"><section role="dialog" aria-modal="true" aria-labelledby={titleId} className="retail-workspace retail-modal-frame retail-batch-modal retail-import-frame" data-size="extra-wide">
 <header><div className="retail-title-icon"><FileSpreadsheet/></div><div><span>ÓRDENES RETAIL</span><h2 id={titleId}>Importar pedidos Retail</h2><p>{step===4?"Gestión del lote importado":step===3?"Revisión de productos de la orden":"Carga y revisa tus órdenes de compra."}</p></div><button className="retail-history-button" disabled={busy} onClick={()=>setHistoryOpen(true)}><History/>Historial</button><button className="retail-close" disabled={busy} onClick={leave} aria-label="Cerrar"><X/></button></header>
 <nav className="retail-steps" aria-label="Pasos de la importación">{steps.map((label,index)=>{
   const number=index+1;
   const enabled=number===2&&orders.length>0||number===1&&!managed||number===4&&managed;
   return <button key={label} type="button" aria-current={step===number?"step":undefined}
     className={step===number?"active":step>number?"done":""} disabled={busy||!enabled||step===number}
     onClick={()=>number===2?goToOrders():setStep(number)}><b>{step>number?<Check aria-hidden="true"/>:number}</b><span>{label}</span></button>;
 })}</nav>
 <div ref={node=>{mainRef.current=node}} className="retail-batch-body">
 {step===1&&<LoadStep files={files} setFiles={value=>{setFiles(value);setAnalyses([])}} analyses={analyses} setAnalyses={setAnalyses} busy={busy} analyze={analyze} retailers={retailers}/>}
 {step===2&&<OrdersStep results={results} orders={orders} selected={selected} setSelected={setSelected} inspect={inspect} user={user} mapLocation={setLocationOrder} openDraft={onOpenDraft} openOrder={onOpenOrder} openDemand={order=>{setStep(4);void openDetail(order)}}/>}
 {step===3&&<ResolveStep order={orders.find(x=>x.id===activeOrder)} lines={lines} back={goToOrders} refresh={refreshLines}/>}
 {step===4&&demandDetail&&<DemandDetail detail={demandDetail} back={()=>setDemandDetail(undefined)}/>}
 {step===4&&!demandDetail&&<RetailBatch files={results} orders={orders} issues={draftErrors} selected={issueIds} change={setIssueIds} busy={busy} issuing={issuing} open={openDetail} associate={user.role==="Admin"?setLocationOrder:undefined}/>}
 {error&&<div className="retail-error"><AlertTriangle/>{error}</div>}
 </div>{step===4&&demandDetail?<footer><button type="button" className="secondary" onClick={()=>setDemandDetail(undefined)}>Volver al lote</button></footer>:step===4?<footer><div className="retail-footer-status" aria-live="polite">{issuing?"Emitiendo pedidos…":orders.length+" órdenes en el lote"}</div><button className="secondary" disabled={busy} onClick={goToOrders}>Volver a órdenes</button>{orders.length>0&&orders.every(completed)?<><button className="secondary" onClick={leave}>Ver listado general</button><button onClick={newBatch}>Importar otro archivo</button></>:<><button className="secondary" disabled={busy} onClick={leave}>Continuar más tarde</button><button disabled={busy||!selectedForIssue.length} onClick={()=>void emitSelected()}><Send/>Emitir seleccionados ({selectedForIssue.length})</button></>}</footer>:<footer><div className="retail-footer-status">{busy?<><span className="retail-spinner"/>Procesando…</>:step===1?<><Info/>Se validarán encabezados y formatos antes de continuar.</>:step===2?<>{ready.length} listas · {pending.length} con pendientes · {existingDrafts.length} con borrador · {resolvedCount} resueltas</>:null}</div><button className="secondary" onClick={step===1?leave:step===3?goToOrders:()=>managed?setStep(4):setStep(1)}>{step===1?"Cancelar":step===4?"Volver a órdenes":"Atrás"}</button>{step===1&&(!analyses.length?<button disabled={!files.length||busy} onClick={()=>void analyze()}>Analizar formatos <ArrowRight/></button>:<button disabled={busy||analyses.some(x=>!x.selectedFormatId)} onClick={()=>void process()}>Detectar órdenes <ArrowRight/></button>)}{step===2&&<button disabled={!selected.length||busy} onClick={()=>void drafts()}>Generar {selected.length} borrador{selected.length===1?"":"es"}</button>}</footer>}
 {locationOrder&&<RetailClientAssociation order={locationOrder} role={user.role} close={()=>setLocationOrder(undefined)} saved={affected=>{setOrders(rows=>rows.map(row=>affected.includes(row.id)?{...row,locationMapped:true}:row));setLocationOrder(undefined);}}/>}
 </section></div>
}

function LoadStep({files,setFiles,analyses,setAnalyses,busy,analyze,retailers}:{files:File[];setFiles:(x:File[])=>void;analyses:Analysis[];setAnalyses:(x:Analysis[])=>void;busy:boolean;analyze:()=>void;retailers:string[]}){return <div className={`retail-load-step retail-load-v3${files.length?" has-files":""}`}><label className="retail-drop"><span className="retail-upload-icon"><Upload/></span><b>Selecciona tus órdenes de compra</b><span>Puedes cargar varios archivos .xls y .xlsx al mismo tiempo</span><input type="file" multiple accept=".xls,.xlsx" onChange={e=>setFiles([...e.target.files||[]])}/></label>{retailers.length>0&&<div className="retail-provider-row"><strong>Proveedores compatibles:</strong>{retailers.map((name,i)=><span key={name} className={`tone-${i%3}`}><Store/>{name}</span>)}</div>}<div className="retail-load-info"><article><FileSpreadsheet/><span><b>Plantilla sugerida</b><small>Configura el formato para cada cadena.</small></span><Download/></article><article><Box/><span><b>Formatos admitidos</b><small>Archivos .xls y .xlsx</small></span></article></div>{files.length>0&&<div className="retail-file-grid">{files.map((f,i)=>{const a=analyses.find(x=>x.file===f.name);return <article key={`${f.name}-${i}`}><FileSpreadsheet/><div><b>{f.name}</b><small>{(f.size/1024).toFixed(1)} KB</small>{a&&<span className={`retail-detection ${a.status.toLowerCase()}`}>{a.status==="Detected"?"Formato detectado":"Requiere selección manual"}</span>}</div><button onClick={()=>setFiles(files.filter((_,x)=>x!==i))}><X/></button>{a&&<label>Formato<select value={a.selectedFormatId||""} onChange={e=>setAnalyses(analyses.map(x=>x.file===a.file?{...x,selectedFormatId:+e.target.value}:x))}><option value="">Seleccionar…</option>{a.candidates.map(c=><option key={c.id} value={c.id}>{c.name}{c.score?` · coincidencia ${c.score}`:""}</option>)}</select>{a.candidates.find(c=>c.id===a.selectedFormatId)?.missing?.length?<small className="retail-missing">Faltan: {a.candidates.find(c=>c.id===a.selectedFormatId)!.missing.join(", ")}</small>:null}</label>}</article>})}</div>}{!analyses.length&&files.length>0&&<button className="retail-inline-analyze" disabled={busy} onClick={()=>void analyze()}><Search/>Comprobar formatos</button>}</div>}

function OrdersStep({results,orders,selected,setSelected,inspect,user,mapLocation,openDraft,openOrder,openDemand}:{
 results:UploadResult[];orders:DetectedOrder[];selected:number[];setSelected:(x:number[])=>void;inspect:(id:number)=>void;
 user:{role:string};mapLocation:(x:DetectedOrder)=>void;openDraft:(id:number)=>void;openOrder:(id:number)=>void;openDemand:(order:DetectedOrder)=>void;
}){
 const metrics=[
   {icon:FileSpreadsheet,value:results.length,label:"Archivos"},
   {icon:ShoppingCart,value:orders.length,label:"Órdenes"},
   {icon:Box,value:orders.reduce((total,order)=>total+order.pending,0),label:"Productos por resolver"},
   {icon:Tags,value:orders.filter(order=>order.pending>0||!order.locationMapped).length,label:"Equivalencias pendientes"},
 ];
 return <section className="retail-detected" aria-label="Órdenes detectadas">
   <dl className="retail-detected-kpis">{metrics.map(({icon:Icon,value,label})=><div key={label}><span><Icon aria-hidden="true"/></span><div><dd>{value}</dd><dt>{label}</dt></div></div>)}</dl>
   <header className="retail-detected-heading"><h3>Órdenes detectadas</h3><span className="retail-pill done"><CheckCircle2/>Detección completada</span></header>
   <div className="retail-result-files">{results.map((file,index)=><span key={file.importId??index}><FileSpreadsheet/>{file.file}<em className={"retail-status "+file.status.toLowerCase()}>{file.status}</em></span>)}</div>
   <div className="retail-order-list retail-detected-list">{orders.map(o=>{
     const valid=canDraft(o),hasDraft=o.status==="DraftCreated"&&!!o.draftId&&!completed(o);
     return <article key={o.id} className={valid||hasDraft?"is-valid":"needs-review"}>
       <input type="checkbox" aria-label={"Seleccionar OC "+o.orderNumber} checked={selected.includes(o.id)} disabled={!valid}
         onChange={e=>setSelected(e.target.checked?[...selected,o.id]:selected.filter(id=>id!==o.id))}/>
       <span className="retail-detected-store" title={o.retailer}><Store aria-hidden="true"/></span>
       <div className="retail-detected-identity"><strong className="retail-oc-number">{o.orderNumber}</strong><small>{o.retailer}</small></div>
       <span className="retail-detected-destination"><MapPin aria-hidden="true"/>{o.destination||o.client||"Destino sin asociar"}</span>
       <div className="retail-detected-products"><strong>{o.matched}/{o.lines}</strong><small>productos vinculados</small></div>
       <div className="retail-detected-flags">
         {!o.locationMapped&&<span className="retail-pill review">Local pendiente</span>}
         {o.pending>0&&<span className="retail-pill review">{o.pending} productos pendientes</span>}
         {o.convertedOrderId?<span className="retail-pill done">Emitido</span>:o.status==="Duplicate"&&!o.demandOnly&&<span className="retail-pill review">Duplicada</span>}
         {o.demandOnly&&<span className="retail-pill done">Demanda registrada</span>}
         {o.status==="Changed"&&<span className="retail-pill review">OC modificada</span>}
         {hasDraft&&<span className="retail-pill progress">Borrador existente</span>}
         {valid&&<span className="retail-pill ready">Preparada</span>}
       </div>
       <div className="retail-detected-actions">
         {!o.locationMapped&&user.role==="Admin"&&<button className="retail-ui-button" onClick={()=>mapLocation(o)}>Asociar cliente</button>}
         {o.convertedOrderId?<button className="retail-ui-button" onClick={()=>openOrder(o.convertedOrderId!)}>Ver pedido <ArrowRight/></button>
           :o.demandDraftId?<button className="retail-ui-button" onClick={()=>openDemand(o)}>Ver demanda <ArrowRight/></button>
           :hasDraft?<button className="retail-ui-button" onClick={()=>openDraft(o.draftId!)}>Abrir borrador <ArrowRight/></button>
           :!completed(o)&&o.status!=="Duplicate"&&<button className="retail-ui-button" onClick={()=>void inspect(o.id)}>Revisar <ArrowRight/></button>}
       </div>
     </article>;
   })}</div>
   {user.role!=="Admin"&&orders.some(order=>!order.locationMapped)&&
     <p className="retail-note">Las equivalencias de clientes y locales pendientes deben ser confirmadas por un administrador.</p>}
 </section>;
}

function ResolveStep({order,lines,back,refresh}:{order?:DetectedOrder;lines:any[];back:()=>void;refresh:()=>void}){const pending=lines.filter(x=>x.matchStatus!=="Matched");return <><div className="retail-resolve-head"><button className="retail-back" onClick={back}><ArrowLeft/>Órdenes</button><div><h3>OC {order?.orderNumber}</h3><p>{pending.length?`${pending.length} productos requieren asociación`:"Distribuye las cantidades entre los productos equivalentes"}</p></div></div><div className="retail-lines retail-lines-v3">{lines.map(l=><article key={l.id} className={l.matchStatus==="Matched"?"matched":"pending"}><header><div>{l.matchStatus==="Matched"?<CheckCircle2/>:<AlertTriangle/>}<span><b>{l.description}</b><small>Externo {l.externalCode||"—"} · EAN {l.ean||"—"} · {l.presentation||l.uom||"sin presentación"}</small></span></div><div className="retail-quantity-summary"><span>Solicitada <b>{l.quantity}</b></span><span>Asignada <b>{l.assignedQuantity||0}</b></span><span className={l.pendingQuantity>0?"has-pending":""}>Pendiente <b>{l.pendingQuantity||0}</b></span></div></header>{l.equivalentCount>0&&!l.matchMethod?.startsWith("PackPending")?<AllocationResolver lineId={l.id} done={refresh}/>:<div className="retail-no-equivalence"><span><b>{l.matchMethod?.startsWith("PackPending")?"Conversión pendiente":"Sin asociación confirmada"}</b><small>{l.observations}</small></span><ProductResolver lineId={l.id} done={refresh}/></div>}</article>)}</div></>}

type Equivalent={code:string;description:string;size:string;pack:number;stockUnits:number;stockBoxes:number;stockRemainder:number;allocationBoxes:number;allocationRemainder:number;selected:boolean};
function AllocationResolver({lineId,done}:{lineId:number;done:()=>void}){const[data,setData]=useState<any>(),[selected,setSelected]=useState<Record<string,{boxes:number;units:number}>>({}),[busy,setBusy]=useState(false),[error,setError]=useState("");const load=()=>api(`/lines/${lineId}/equivalents`).then((value:any)=>{setData(value);setSelected(Object.fromEntries(value.products.filter((p:Equivalent)=>p.selected).map((p:Equivalent)=>[p.code,{boxes:Number(p.allocationBoxes),units:Number(p.allocationRemainder)}])))});useEffect(()=>{void load()},[lineId]);if(!data)return <div className="retail-allocation-loading"><span className="retail-spinner"/>Cargando equivalencias…</div>;const units=(p:Equivalent,value:{boxes:number;units:number})=>Number(value.boxes||0)*p.pack+Number(value.units||0);const assigned=Object.entries(selected).reduce((sum,[code,value])=>sum+units(data.products.find((p:Equivalent)=>p.code===code),value),0);const pending=Math.max(0,Number(data.requestedQuantity)-assigned);const add=(p:Equivalent)=>setSelected(x=>({...x,[p.code]:{boxes:0,units:0}}));const invalid=Object.entries(selected).some(([code,value])=>{const p:Equivalent=data.products.find((x:Equivalent)=>x.code===code);return value.boxes<0||value.units<0||!Number.isInteger(value.boxes)||!Number.isInteger(value.units)||value.units>=p.pack||units(p,value)>p.stockUnits});const save=async()=>{setBusy(true);setError("");try{await api(`/lines/${lineId}/allocations`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({items:Object.entries(selected).map(([productCode,value])=>({productCode,...value}))})});await load();done()}catch(e:any){setError(e.message)}finally{setBusy(false)}};return <div className="retail-allocation"><div className="retail-equivalent-picker"><label>Producto equivalente<select value="" onChange={e=>{const p=data.products.find((x:Equivalent)=>x.code===e.target.value);if(p)add(p)}}><option value="">Agregar presentación…</option>{data.products.filter((p:Equivalent)=>!selected[p.code]).map((p:Equivalent)=><option key={p.code} value={p.code}>{p.code} · {p.description} · {p.size} · stock {p.stockBoxes} cajas + {p.stockRemainder} und.</option>)}</select></label></div><div className="retail-allocation-list">{Object.entries(selected).map(([code,value])=>{const p:Equivalent=data.products.find((x:Equivalent)=>x.code===code);const used=units(p,value),overStock=used>p.stockUnits||value.units>=p.pack;return <div className={overStock?"over-stock":""} key={code}><span className="retail-product-ident"><b>{p.code} · {p.description}</b><small>{p.size} · Pack {p.pack} · Disponible: {p.stockBoxes} cajas y {p.stockRemainder} unidades</small></span><label>Cajas<input type="number" min="0" step="1" value={value.boxes} onChange={e=>setSelected(x=>({...x,[code]:{...x[code],boxes:+e.target.value}}))}/></label><label>Unidades<input type="number" min="0" max={p.pack-1} step="1" value={value.units} onChange={e=>setSelected(x=>({...x,[code]:{...x[code],units:+e.target.value}}))}/></label><button title="Quitar" onClick={()=>setSelected(x=>{const next={...x};delete next[code];return next})}><Trash2/></button></div>})}</div><footer><div><span>Solicitada <b>{data.requestedQuantity}</b></span><span>Asignada <b>{assigned}</b></span><span className={pending>0?"has-pending":""}>Pendiente <b>{pending}</b></span></div>{error&&<small>{error}</small>}<button disabled={busy||!Object.keys(selected).length||assigned>Number(data.requestedQuantity)||invalid} onClick={()=>void save()}>{busy?"Guardando…":"Guardar distribución"}</button></footer></div>}

function ProductResolver({lineId,done}:{lineId:number;done:()=>void}){const[open,setOpen]=useState(false),[query,setQuery]=useState(""),[rows,setRows]=useState<any[]>([]),[busy,setBusy]=useState(false);useEffect(()=>{if(!open)return;api(`/product-suggestions?lineId=${lineId}`).then(setRows)},[open,lineId]);useEffect(()=>{if(query.trim().length<2)return;const timer=setTimeout(()=>fetch(`/api/products?q=${encodeURIComponent(query)}`).then(r=>r.json()).then(setRows),250);return()=>clearTimeout(timer)},[query]);const choose=async(code:string)=>{setBusy(true);try{await api(`/lines/${lineId}/mapping`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({productCode:code})});done()}finally{setBusy(false)}};return <div className="retail-product-resolver"><button onClick={()=>setOpen(!open)}>{open?"Cerrar":"Asociar"}</button>{open&&<div className="retail-product-popover"><label><Search/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Código o descripción interna"/></label>{rows.slice(0,8).map(x=><button disabled={busy} key={x.code} onClick={()=>void choose(x.code)}><b>{x.code}</b><span>{x.description}</span><small>Pack {x.pack}</small></button>)}{!rows.length&&<p>Escribe al menos dos caracteres.</p>}</div>}</div>}

function RetailBatch({files,orders,issues,selected,change,busy,issuing,open,associate}:{
 files:BatchFile[];
 orders:DetectedOrder[];issues:DraftResult["errors"];selected:number[];change:(ids:number[])=>void;busy:boolean;issuing?:number;
 open:(order:DetectedOrder)=>void;associate?:(order:DetectedOrder)=>void;
}){
 const ready=orders.filter(canIssue);
 const emitted=orders.filter(order=>order.resolution==="Issued");
 const demandOnly=orders.filter(order=>order.demandOnly);
 const revision=orders.filter(order=>!completed(order)&&!canIssue(order));
 const allDone=orders.length>0&&orders.every(completed);
 const adjusted=emitted.filter(order=>order.adjusted).length;
 const money=new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN"});
 const amounts=orders.flatMap(order=>order.amount==null?[]:[order.amount]);
 const total=amounts.length?money.format(amounts.reduce((sum,amount)=>sum+amount,0)):"—";
 const allSelected=ready.length>0&&ready.every(order=>selected.includes(order.id));
 return <section className="retail-batch" aria-label="Gestión del lote">
   {allDone&&<div className="retail-batch-complete" role="status"><CheckCircle2/><strong>{demandOnly.length?"Lote gestionado":"Proceso completado"}</strong><p>{emitted.length} {emitted.length===1?"pedido emitido":"pedidos emitidos"} · {adjusted} con ajustes{demandOnly.length>0&&" · "+demandOnly.length+" con demanda registrada"}</p></div>}
   <div className="retail-batch-overview">
     <div className="retail-batch-files">{files.map(file=><div key={file.importId??file.file} className="retail-batch-file">
       <RetailExcelIcon/><div><strong>{file.file}</strong><small>{file.fileBytes!=null&&new Intl.NumberFormat("es-PE",{maximumFractionDigits:1}).format(file.fileBytes/1024)+" KB"}{file.fileBytes!=null&&file.createdAt&&" · "}{file.createdAt&&"Cargado el "+retailDate.format(new Date(file.createdAt))+", "+retailTime.format(new Date(file.createdAt))}</small></div>
       {file.importId&&<CheckCircle2 className="retail-file-check" aria-label="Archivo cargado"/>}
     </div>)}</div>
     <dl className="retail-batch-counts">
       <div><ShoppingCart/><div><dt>Órdenes detectadas</dt><dd>{orders.length}</dd></div></div>
       <div><Box/><div><dt>Productos</dt><dd>{orders.reduce((sum,order)=>sum+order.lines,0)}</dd></div></div>
       <div><Coins/><div><dt>Importe total</dt><dd>{total}</dd></div></div>
     </dl>
   </div>
   <div className="retail-data-frame batch" role="region" aria-label="Órdenes del lote"><table className="retail-data-table retail-batch-table">
     <colgroup><col/><col/><col/><col/><col/><col/><col/><col/></colgroup><thead><tr><th><input type="checkbox" aria-label="Seleccionar todos los borradores disponibles" disabled={busy||!ready.length} checked={allSelected} onChange={e=>change(e.target.checked?ready.map(order=>order.id):[])}/></th><th>Orden de compra</th><th>Cliente</th><th>Destino de entrega</th><th>Productos</th><th>Importe</th><th>Estado</th><th>Acciones</th></tr></thead>
     <tbody>{orders.map(o=>{
       const failure=issues.find(issue=>issue.orderId===o.id)?.message;
       const state=issuing===o.id?"working":completed(o)?"done":o.issueState==="Error"||failure?"error":canIssue(o)?"ready":"review";
       const label=issuing===o.id?"Emitiendo…":o.demandOnly?"Demanda registrada":o.resolution==="Issued"?"Emitido":o.resolution==="Audit"?"Requiere auditoría":state==="error"?"Error de emisión":state==="ready"?"Listo para emitir":"Requiere revisión";
       const note=o.internalNumber||(o.resolution==="Issued"?"Pedido existente":o.resolution==="Audit"?"Cierre sin respaldo suficiente":o.resolution==="DemandLegacy"?"Registro anterior sin constancia de confirmación":null)||o.issueMessage||failure||(!completed(o)&&o.status!=="Duplicate"&&!o.draftId?(!o.locationMapped?"Falta asociar cliente y destino":o.pending?o.pending+" productos pendientes":"Pendiente de generar borrador"):null);
       return <tr key={o.id}>
         <td><input type="checkbox" aria-label={"Seleccionar OC "+o.orderNumber} disabled={busy||!canIssue(o)} checked={canIssue(o)&&selected.includes(o.id)} onChange={e=>change(e.target.checked?[...selected,o.id]:selected.filter(id=>id!==o.id))}/></td>
         <th scope="row"><span className="retail-oc-number">{o.orderNumber}</span></th><td data-label="Cliente">{o.resolvedClient||o.client||"—"}</td><td data-label="Destino">{o.resolvedAddress||o.destination||"—"}</td><td data-label="Productos" className="retail-batch-numeric">{o.lines}</td><td data-label="Importe" className="retail-batch-numeric">{o.amount==null?"—":money.format(o.amount)}</td>
         <td data-label="Estado"><strong className={"retail-pill "+state}>{state==="working"?<i className="retail-spinner"/>:<i className="retail-state-dot" aria-hidden="true"/>}{label}</strong>{note&&<small>{note}</small>}</td>
         <td>{o.convertedOrderId||o.demandDraftId||!completed(o)&&o.resolution!=="Audit"&&o.status!=="Duplicate"?<RetailBatchActions
           label={o.convertedOrderId?"Ver pedido":o.demandDraftId?"Ver demanda":!o.draftId&&!o.locationMapped&&associate?"Asociar cliente":o.issueState||!o.draftId?"Revisar pedido":"Revisar"}
           order={o.orderNumber} busy={busy} selected={selected.includes(o.id)} toggle={canIssue(o)?()=>change(selected.includes(o.id)?selected.filter(id=>id!==o.id):[...selected,o.id]):undefined}
           open={()=>!o.convertedOrderId&&!o.demandDraftId&&!o.draftId&&!o.locationMapped&&associate?associate(o):void open(o)}/>:null}</td>
       </tr>;
     })}</tbody>
   </table></div>
   {!allDone&&<p className="retail-batch-help">{ready.length} pendientes de emisión · {revision.length} para revisión · {emitted.length} emitidas</p>}
 </section>;
}

function RetailBatchActions({label,order,busy,selected,open,toggle}:{label:string;order:string;busy:boolean;selected:boolean;open:()=>void;toggle?:()=>void}){
 const id=useId();
 const anchor=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null);
 const position=()=>{
   const rect=anchor.current?.getBoundingClientRect(),menu=popup.current;
   if(!rect||!menu)return;
   menu.style.right=Math.max(8,innerWidth-rect.right)+"px";
   const above=innerHeight-rect.bottom<115;
   menu.style.top=above?"auto":rect.bottom+4+"px";
   menu.style.bottom=above?innerHeight-rect.top+4+"px":"auto";
 };
 return <div className="retail-split-action">
   <button className="retail-ui-button" type="button" disabled={busy} onClick={open}><Eye/>{label}</button>
   {toggle&&<><button ref={anchor} type="button" className="retail-ui-button icon" disabled={busy} popoverTarget={id} onClick={position} aria-label={"Acciones de la OC "+order}><ChevronDown/></button>
   <div ref={popup} id={id} popover="auto" className="retail-batch-popover">
     <button type="button" onClick={()=>{popup.current?.hidePopover();open()}}>Abrir borrador</button>
     <button type="button" onClick={()=>{popup.current?.hidePopover();toggle()}}>{selected?"Quitar selección":"Seleccionar para emitir"}</button>
   </div></>}
 </div>;
}

function DemandDetail({detail,back}:{detail:RetailDemandDetail;back:()=>void}){
 return <section className="retail-batch" aria-label="Detalle de demanda">
   <div className="retail-resolve-head"><button className="retail-back" onClick={back}><ArrowLeft/>Lote</button>
     <div><h3>Demanda no atendida · OC {detail.orderNumber}</h3>
     <p>{detail.confirmedAt?"Ajuste confirmado el "+retailDate.format(new Date(detail.confirmedAt))+" a las "+retailTime.format(new Date(detail.confirmedAt)):
       "Cierre anterior. La aplicación no guardó una constancia separada de la confirmación del ajuste."}</p></div>
   </div>
   {detail.lines.length>0?<div className="retail-data-frame"><table className="retail-data-table retail-history-table">
     <thead><tr><th>Producto</th><th>Unidades solicitadas</th><th>Disponibles</th><th>Emitidas</th><th>No atendidas</th></tr></thead>
     <tbody>{detail.lines.map((line,index)=><tr key={line.code+"-"+index}><th scope="row">{line.product}<small>{line.code}</small></th>
       <td data-label="Unidades solicitadas">{line.requested}</td><td data-label="Stock disponible">{line.stock}</td><td data-label="Emitidas">{line.issued}</td><td data-label="No atendidas">{line.unmet}</td></tr>)}</tbody>
   </table></div>:<p role="status">No encontramos movimientos de demanda que permitan comprobar este cierre. Solicita una revisión.</p>}
 </section>;
}
