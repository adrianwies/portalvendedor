import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, ClipboardList, Coins, Download, Layers3, RefreshCw, Search } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { SalesDateRange, shortSalesDate } from "./SalesDateRange";
import "./commercial-sales-detail.css";

type SaleDocument={key:string;date:string;orderNumber?:string;orderId?:number;historical:boolean;document?:string;client?:string;seller?:string;amount:number};
type Report={rows:SaleDocument[];count:number;amount:number;totalCount:number;total:number};
type Line={code?:string;product?:string;quantity?:number;uom?:string;amount:number};
const endpoint="/api/reports/commercial-sales-documents";
const pen=new Intl.NumberFormat("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});
const columns=[
  ["date","Fecha de venta"],["order","N.º de orden"],["document","Documento"],
  ["client","Cliente"],["seller","Vendedor"],["amount","Importe neto (S/)"],
] as const;
type Sort=typeof columns[number][0];

export function CommercialSalesDetail({from,to,cutoff,title,amount,column,layoutVersion,portfolioDate,original,includeFood,includeCleaning,close}:{
  from:string;to:string;cutoff:string;title:string;amount:number;column?:string;layoutVersion?:number;portfolioDate:string;
  original:boolean;includeFood:boolean;includeCleaning:boolean;close:()=>void;
}) {
  const [search,setSearch]=useState("");
  const [range,setRange]=useState({start:from,end:to});
  const [resetDates,setResetDates]=useState(0);
  const [order,setOrder]=useState<{key:Sort;ascending:boolean}>({key:"date",ascending:false});
  const [page,setPage]=useState(1);
  const [report,setReport]=useState<Report>();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [exportError,setExportError]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [document,setDocument]=useState<SaleDocument>();
  const scope=useMemo(()=>{
    const params=new URLSearchParams({from,to,original:String(original),includeAlimentos:String(includeFood),includeLimpieza:String(includeCleaning)});
    if(column)params.set("column",column);
    if(portfolioDate)params.set("portfolioDate",portfolioDate);
    if(layoutVersion!==undefined)params.set("layoutVersion",String(layoutVersion));
    return params.toString();
  },[from,to,original,includeFood,includeCleaning,column,portfolioDate,layoutVersion]);
  const query=new URLSearchParams(scope);
  query.set("start",range.start);query.set("end",range.end);query.set("search",search.trim());
  query.set("sort",order.key);query.set("ascending",String(order.ascending));
  const filters=query.toString();
  const filtered=Boolean(search.trim()||range.start!==from||range.end!==to);

  useEffect(()=>{
    const abort=new AbortController();
    setLoading(true);setError(false);setExportError(false);
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch(endpoint+"?"+filters+"&page="+page,{signal:abort.signal});
        if(!response.ok)throw Error();
        const result:Report=await response.json();
        if(abort.signal.aborted)return;
        if(page>1&&page>Math.ceil(result.count/10)){setPage(Math.max(1,Math.ceil(result.count/10)));return;}
        setReport(result);
      }catch{
        if(!abort.signal.aborted)setError(true);
      }finally{
        if(!abort.signal.aborted)setLoading(false);
      }
    },search.trim()?180:0);
    return()=>{clearTimeout(timer);abort.abort();};
  },[filters,page,retry]);

  async function exportDocuments() {
    if(!report?.count||loading||error||exporting)return;
    setExporting(true);setExportError(false);
    try{
      const response=await fetch(endpoint+"?"+filters+"&export=true");
      if(!response.ok)throw Error();
      const url=URL.createObjectURL(await response.blob());
      const link=window.document.createElement("a");
      link.href=url;link.download=`ventas-documentos-${range.start}-${range.end}.xlsx`;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setExportError(true);}
    finally{setExporting(false);}
  }

  const pages=Math.max(1,Math.ceil((report?.count??0)/10));
  const pageLinks=Array.from(new Set([1,page-1,page,page+1,pages].filter(p=>p>=1&&p<=pages))).sort((a,b)=>a-b);
  const totalChanged=report!==undefined&&Math.round(report.total*100)!==Math.round(amount*100);
  return <CommercialMovementDialog className="sd-dialog" title={"Detalle de ventas — "+title}
    period={`Periodo ${shortSalesDate(from)} – ${shortSalesDate(to)} · Corte ${shortSalesDate(cutoff)}`}
    icon={<Layers3 className="sd-title-icon" aria-hidden="true"/>} close={close}
    summary={<div className="sd-metrics">
      <div><ClipboardList aria-hidden="true"/><span>Documentos<strong>{report?.totalCount??"—"}</strong></span></div>
      <div><Coins aria-hidden="true"/><span>Total seleccionado<strong>S/ {pen.format(amount)}</strong></span></div>
    </div>}>
    <div className="cm-body sd-body">
      <div className="sd-toolbar">
        <label className="sd-search"><Search aria-hidden="true"/>
          <input type="search" aria-label="Buscar por número de orden, documento o cliente"
            placeholder="Buscar por N.º de orden, documento o cliente" value={search}
            onChange={event=>{setSearch(event.target.value);setPage(1);}}/>
        </label>
        <SalesDateRange key={resetDates} from={from} to={to} {...range} onChange={(start,end)=>{
          if(start!==range.start||end!==range.end){setRange({start,end});setPage(1);}
        }}/>
        <div className="sd-actions">
          <button type="button" onClick={()=>{setSearch("");setRange({start:from,end:to});setResetDates(n=>n+1);setPage(1);}}><RefreshCw aria-hidden="true"/>Limpiar filtros</button>
          <button type="button" className="sd-primary" aria-disabled={loading||error||exporting||!report?.count}
            onClick={()=>void exportDocuments()}><Download aria-hidden="true"/>{exporting?"Exportando…":"Exportar a Excel"}</button>
        </div>
      </div>
      <div className="sd-feedback" role="status">
        {loading?"Actualizando documentos…":filtered&&report&&!error?`Subtotal filtrado · S/ ${pen.format(report.amount)}`:null}
        {!loading&&!error&&!report?.count&&"No hay documentos para estos filtros. Limpia los filtros para ampliar la búsqueda."}
      </div>
      {!loading&&!error&&totalChanged&&<p role="alert" className="sd-note">El importe disponible cambió a S/ {pen.format(report.total)}. Actualiza Seguimiento mensual para conciliarlo con la selección.</p>}
      {(error||exportError)&&<div className="sd-note" role="alert">
        {error?"No pudimos cargar los documentos. Vuelve a intentarlo.":"No pudimos preparar el archivo. Vuelve a intentarlo."}
        <button type="button" onClick={()=>error?setRetry(n=>n+1):void exportDocuments()}>Reintentar</button>
      </div>}
      <div className="sd-table-view" aria-busy={loading} tabIndex={0} aria-label="Tabla de documentos de venta">
        <table><thead><tr>{columns.map(([key,label])=><th key={key} scope="col"
          aria-sort={order.key===key?(order.ascending?"ascending":"descending"):undefined}>
          <button type="button" onClick={()=>{setOrder({key,ascending:order.key===key?!order.ascending:!["date","amount"].includes(key)});setPage(1);}}>
            {label}{order.key===key?(order.ascending?<ArrowUp aria-hidden="true"/>:<ArrowDown aria-hidden="true"/>):<ArrowDownUp aria-hidden="true"/>}
          </button>
        </th>)}</tr></thead>
        <tbody>{!error&&report?.rows.map(row=><tr key={row.key}>
          <td>{shortSalesDate(row.date)}</td>
          <td>{row.orderNumber&&row.orderId?<a href={`/?orderId=${row.orderId}`} target="_blank" rel="noopener"
            aria-label={`Abrir orden ${row.orderNumber} en otra pestaña`}>{row.orderNumber}</a>:"—"}</td>
          <td>{!row.orderId&&row.historical?<button type="button" className="sd-link" onClick={()=>setDocument(row)}>{row.document||"Consultar documento"}</button>:row.document||"—"}</td>
          <td title={row.client}>{row.client||"—"}</td><td title={row.seller}>{row.seller||"—"}</td><td>S/ {pen.format(row.amount)}</td>
        </tr>)}</tbody></table>
      </div>
    </div>
    <footer className="sd-footer">
      <span>{report?.count&&!error?`Mostrando ${(page-1)*10+1}–${Math.min(page*10,report.count)} de ${report.count} documentos`:"Sin documentos para mostrar"}</span>
      {pages>1&&<nav aria-label="Paginación de ventas">
        <button type="button" aria-label="Página anterior" disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft aria-hidden="true"/></button>
        {pageLinks.map((number,i)=><span key={number}>
          {i>0&&number>pageLinks[i-1]+1&&<span aria-hidden="true">…</span>}
          <button type="button" aria-label={`Página ${number}`} aria-current={page===number?"page":undefined} onClick={()=>setPage(number)}>{number}</button>
        </span>)}
        <button type="button" aria-label="Página siguiente" disabled={page>=pages} onClick={()=>setPage(page+1)}><ChevronRight aria-hidden="true"/></button>
      </nav>}
    </footer>
    {document&&<SalesDocumentLines document={document} scope={scope} close={()=>setDocument(undefined)}/>}
  </CommercialMovementDialog>;
}

function SalesDocumentLines({document,scope,close}:{document:SaleDocument;scope:string;close:()=>void}) {
  const [lines,setLines]=useState<Line[]>();
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    setError(false);
    fetch(endpoint+"?"+scope+"&documentKey="+encodeURIComponent(document.key),{signal:abort.signal})
      .then(response=>{if(!response.ok)throw Error();return response.json();})
      .then(setLines).catch(()=>{if(!abort.signal.aborted)setError(true);});
    return()=>abort.abort();
  },[document.key,scope,retry]);
  return <CommercialMovementDialog className="sd-dialog sd-lines" title={document.document??"Documento de venta"}
    period={`${shortSalesDate(document.date)} · ${document.client??"Cliente sin descripción"}`} amount={document.amount} close={close}>
    <div className="cm-body sd-body">
      <p>Productos del documento incluidos en el importe seleccionado.</p>
      {error?<div role="alert">No pudimos cargar los productos. <button type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div>
        : !lines?<p role="status">Cargando productos…</p>:<div className="sd-table-view" tabIndex={0} aria-label="Productos del documento">
          <table><thead><tr><th scope="col">Producto</th><th scope="col">Cantidad</th><th scope="col">Importe neto (S/)</th></tr></thead>
          <tbody>{lines.map((line,index)=><tr key={index}><td title={line.product}>{line.product||line.code||"—"}</td>
            <td>{line.quantity??"—"} {line.uom}</td><td>S/ {pen.format(line.amount)}</td></tr>)}</tbody></table>
        </div>}
    </div>
  </CommercialMovementDialog>;
}
