import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, ClipboardList, Coins, Download, Layers3, RefreshCw, Search } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { SalesDateRange, shortSalesDate } from "./SalesDateRange";
import { SearchCombobox } from "./SearchCombobox";
import "./commercial-sales-detail.css";

type SaleDocument={key:string;date:string;referenceDate?:string;orderNumber?:string;orderId?:number;historical:boolean;adjustment?:boolean;document?:string;client?:string;seller?:string;amount:number};
type Report={rows:SaleDocument[];count:number;amount:number;totalCount:number;total:number};
type Line={code?:string;product?:string;quantity?:number;uom?:string;amount:number;boxes?:number;units?:number};
const endpoint="/api/reports/commercial-sales-documents";
const pen=new Intl.NumberFormat("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});
const pageSizes=[10,25,50].map(id=>({id,label:String(id)}));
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
  const [pageSize,setPageSize]=useState(10);
  const [loaded,setLoaded]=useState<{report:Report;page:number;size:number;request:string}>();
  const report=loaded?.report;
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [exportError,setExportError]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [document,setDocument]=useState<SaleDocument>();
  const showSeller=column===undefined||["BRAND:AUTOSERVICIOS","BRAND:OFICINA","BRAND:ALIMENTOS","BRAND:LIMPIEZA","BRAND:OTROS"].includes(column);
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
  const request=filters+"&page="+page+"&pageSize="+pageSize;
  const pending=loading||(!error&&loaded?.request!==request);
  const filtered=Boolean(search.trim()||range.start!==from||range.end!==to);

  useEffect(()=>{
    const abort=new AbortController();
    setLoading(true);setError(false);setExportError(false);
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch(endpoint+"?"+request,{signal:abort.signal});
        if(!response.ok)throw Error();
        const result:Report=await response.json();
        if(abort.signal.aborted)return;
        if(page>1&&page>Math.ceil(result.count/pageSize)){setPage(Math.max(1,Math.ceil(result.count/pageSize)));return;}
        setLoaded({report:result,page,size:pageSize,request});
      }catch{
        if(!abort.signal.aborted)setError(true);
      }finally{
        if(!abort.signal.aborted)setLoading(false);
      }
    },search.trim()?180:0);
    return()=>{clearTimeout(timer);abort.abort();};
  },[request,page,pageSize,retry]);

  async function exportDocuments() {
    if(!report?.count||pending||error||exporting)return;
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

  const pages=Math.max(1,Math.ceil((report?.count??0)/pageSize));
  const pageLinks=pages<=6?Array.from({length:pages},(_,i)=>i+1):Array.from(new Set([1,page-1,page,page+1,pages].filter(p=>p>=1&&p<=pages))).sort((a,b)=>a-b);
  const displayTitle=title===title.toLocaleUpperCase("es-PE") ? title.toLocaleLowerCase("es-PE").replace(/\p{L}+/gu,word=>word[0].toLocaleUpperCase("es-PE")+word.slice(1)) : title;
  const totalChanged=report!==undefined&&Math.round(report.total*100)!==Math.round(amount*100);
  return <CommercialMovementDialog className={`sd-dialog${showSeller?"":" sd-no-seller"}`} title={"Detalle de ventas — "+displayTitle}
    period={`Periodo ${shortSalesDate(from)} – ${shortSalesDate(to)} · Corte ${shortSalesDate(cutoff)}`}
    icon={<Layers3 className="sd-title-icon" aria-hidden="true"/>} close={close}
    summary={<div className="sd-metrics">
      <div><ClipboardList aria-hidden="true"/><span>Documentos<strong>{report?.totalCount??"—"}</strong></span></div>
      <div><Coins aria-hidden="true"/><span>Total (S/)<strong>{pen.format(amount)}</strong></span></div>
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
          <button type="button" className="sd-primary" aria-disabled={pending||error||exporting||!report?.count}
            onClick={()=>void exportDocuments()}><Download aria-hidden="true"/>{exporting?"Exportando…":"Exportar a Excel"}</button>
        </div>
      </div>
      <div className="sd-feedback" role="status">
        {pending?"Actualizando documentos…":filtered&&report&&!error?`Subtotal filtrado · S/ ${pen.format(report.amount)}`:null}
        {!pending&&!error&&!report?.count&&"No hay documentos para estos filtros. Limpia los filtros para ampliar la búsqueda."}
      </div>
      {!pending&&!error&&totalChanged&&<p role="alert" className="sd-note">El importe disponible cambió a S/ {pen.format(report.total)}. Actualiza Seguimiento mensual para conciliarlo con la selección.</p>}
      {(error||exportError)&&<div className="sd-note" role="alert">
        {error?"No pudimos cargar los documentos. Vuelve a intentarlo.":"No pudimos preparar el archivo. Vuelve a intentarlo."}
        <button type="button" onClick={()=>error?setRetry(n=>n+1):void exportDocuments()}>Reintentar</button>
      </div>}
      <div className="sd-table-view" aria-busy={pending} tabIndex={0} aria-label="Tabla de documentos de venta">
        <table><thead><tr>{columns.filter(([key])=>key!=="seller"||showSeller).map(([key,label])=><th key={key} scope="col"
          aria-sort={order.key===key?(order.ascending?"ascending":"descending"):undefined}>
          <button type="button" onClick={()=>{setOrder({key,ascending:order.key===key?!order.ascending:!["date","amount"].includes(key)});setPage(1);}}>
            {label}{order.key===key?(order.ascending?<ArrowUp aria-hidden="true"/>:<ArrowDown aria-hidden="true"/>):<ArrowDownUp aria-hidden="true"/>}
          </button>
        </th>)}</tr></thead>
        <tbody>{report?.rows.map(row=><tr key={row.key}>
          <td>{shortSalesDate(row.date)}</td>
          <td>{row.orderNumber&&row.orderId?<a href={`/?orderId=${row.orderId}`} target="_blank" rel="noopener"
            aria-label={`Abrir orden ${row.orderNumber} en otra pestaña`}>{row.orderNumber}</a>
            :row.historical&&row.orderNumber?<a href="#detalle-referencia-historica" aria-haspopup="dialog"
              onClick={event=>{event.preventDefault();setDocument(row);}}>{row.orderNumber}</a>:"—"}</td>
          <td>{row.document||"—"}</td>
          <td title={row.client}>{row.client||"—"}</td>{showSeller&&<td title={row.seller}>{row.seller||"—"}</td>}<td>S/ {pen.format(row.amount)}</td>
        </tr>)}</tbody></table>
      </div>
    </div>
    <footer className="sd-footer">
      <span>{loaded&&report?.count?`Mostrando ${(loaded.page-1)*loaded.size+1}–${Math.min(loaded.page*loaded.size,report.count)} de ${report.count} documentos`:"Sin documentos para mostrar"}</span>
      <div className="sd-page-size"><span aria-hidden="true">Registros por página:</span><SearchCombobox label="Registros por página" placeholder="10" empty="Sin coincidencias" options={pageSizes} value={pageSize} onChange={size=>{setPageSize(size);setPage(1);}}/></div>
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
  return <CommercialMovementDialog className="sd-dialog sd-lines"
    title={document.orderNumber??"Referencia histórica"}
    period={document.adjustment?"Documento de ajuste · Referencia histórica reconstruida":"Referencia histórica reconstruida · Solo lectura"}
    amount={document.amount} close={close}>
    <div className="cm-body sd-body">
      <div className="historical-detail-meta">
        <span>Documento <b>{document.document??"—"}</b></span>
        <span>Cliente <b>{document.client??"—"}</b></span>
        <span>Vendedor <b>{document.seller??"—"}</b></span>
        <span>Fecha de venta <b>{shortSalesDate(document.date)}</b></span>
        {document.referenceDate&&document.referenceDate!==document.date&&
          <span>Fecha de la referencia <b>{shortSalesDate(document.referenceDate)}</b></span>}
      </div>
      <p>Productos del documento incluidos en el importe seleccionado.</p>
      {error?<div role="alert">No pudimos cargar los productos. <button type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div>
        : !lines?<p role="status">Cargando productos…</p>:<div className="sd-table-view" tabIndex={0} aria-label="Productos del documento">
          <table><thead><tr><th scope="col">Código</th><th scope="col">Producto</th><th scope="col">Cantidad</th><th scope="col">Cajas</th><th scope="col">Unidades</th><th scope="col">Importe neto (S/)</th></tr></thead>
          <tbody>{lines.map((line,index)=><tr key={index}><td>{line.code??"—"}</td><td title={line.product}>{line.product??"—"}</td>
            <td>{line.quantity??"—"} {line.uom}</td><td>{line.boxes??"—"}</td><td>{line.units??"—"}</td><td>S/ {pen.format(line.amount)}</td></tr>)}</tbody></table>
        </div>}
    </div>
  </CommercialMovementDialog>;
}
