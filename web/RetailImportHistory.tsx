import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Eye, FileClock, FileSpreadsheet, Layers3, Play, RefreshCw, Search, Tag, Upload } from "lucide-react";
import { SearchCombobox } from "./SearchCombobox";

export type RetailHistoryRow={id:number;fileName:string;state:"completed"|"progress"|"review";createdAt:string;user:string;orders:number;emitted:number;resolved:number;canContinue:boolean;fileBytes:number};
type HistoryPage={rows:RetailHistoryRow[];pageSize:number;summary:{total:number;completed:number;progress:number;review:number;filtered:number}};
const states=[{id:0,label:"Todos los estados"},{id:1,label:"Completado"},{id:2,label:"En progreso"},{id:3,label:"Requiere revisión"}];
const periods=[{id:0,label:"Todas las fechas"},{id:7,label:"Últimos 7 días"},{id:30,label:"Últimos 30 días"},{id:90,label:"Últimos 90 días"},{id:365,label:"Último año"}];
const statusInfo={
  completed:{label:"Completado",icon:CheckCircle2},
  progress:{label:"En progreso",icon:RefreshCw},
  review:{label:"Requiere revisión",icon:AlertTriangle},
};
export const retailDate=new Intl.DateTimeFormat("es-PE",{timeZone:"America/Lima",day:"2-digit",month:"2-digit",year:"numeric"});
export const retailTime=new Intl.DateTimeFormat("es-PE",{timeZone:"America/Lima",hour:"2-digit",minute:"2-digit"});
export function RetailExcelIcon(){return <span className="retail-excel-icon"><FileSpreadsheet aria-hidden="true"/></span>}

export function RetailImportHistory({back,create,resume,busy,notice}:{
  back:()=>void;create:()=>void;resume:(row:RetailHistoryRow)=>void;busy:boolean;notice:string;
}){
  const [query,setQuery]=useState(""),[days,setDays]=useState(30),[state,setState]=useState(0),[page,setPage]=useState(1);
  const [data,setData]=useState<HistoryPage>(),[loading,setLoading]=useState(true),[error,setError]=useState(""),[revision,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError("");
    const timeout=window.setTimeout(async()=>{
      try{
        const params=new URLSearchParams({q:query,days:String(days),state:["","completed","progress","review"][state],page:String(page)});
        const response=await fetch("/api/retail-import/history-page?"+params,{signal:controller.signal});
        if(!response.ok)throw Error();
        const result:HistoryPage=await response.json();
        if(controller.signal.aborted)return;
        const last=Math.max(1,Math.ceil(result.summary.filtered/result.pageSize));
        if(page>last){setPage(last);return;}
        setData(result);
      }catch{if(!controller.signal.aborted)setError("No pudimos cargar el historial. Pulsa Actualizar para reintentar.");}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },query?220:0);
    return()=>{clearTimeout(timeout);controller.abort()};
  },[query,days,state,page,revision]);
  const total=data?.summary.filtered??0,size=data?.pageSize??5,pages=Math.max(1,Math.ceil(total/size));
  const firstPage=Math.max(1,Math.min(page-2,pages-4));
  const indicators=[
    {label:"Importaciones totales",count:data?.summary.total,icon:Layers3,tone:"progress"},
    {label:"Completadas",count:data?.summary.completed,icon:CheckCircle2,tone:"completed"},
    {label:"En progreso",count:data?.summary.progress,icon:RefreshCw,tone:"progress"},
    {label:"Requieren revisión",count:data?.summary.review,icon:AlertTriangle,tone:"review"},
  ];
  return <section className="retail-history-page retail-workspace" aria-labelledby="retail-history-title">
    <nav className="retail-crumb" aria-label="Ruta de navegación"><button onClick={back}><ChevronLeft/>Órdenes de pedido</button><span aria-current="page">Historial de importaciones</span></nav>
    <header className="retail-workspace-heading">
      <span className="retail-workspace-icon"><FileClock/></span>
      <div><span className="retail-workspace-eyebrow">Trazabilidad</span><h2 id="retail-history-title">Historial de importaciones</h2><p>Consulta, retoma y da seguimiento a los lotes importados.</p></div>
      <button className="retail-ui-button primary" onClick={create} disabled={busy}><Upload/>Importar nuevo archivo</button>
    </header>
    <dl className="retail-history-indicators">{indicators.map(({label,count,icon:Icon,tone})=><div key={label}>
      <span className={"retail-kpi-icon "+tone}><Icon/></span><div><dd>{count??"—"}</dd><dt>{label}</dt></div>
    </div>)}</dl>
    <div className="retail-history-filters">
      <label className="retail-search-field"><Search/><input aria-label="Buscar por archivo, lote u orden de compra" placeholder="Buscar por archivo, lote u orden de compra…" value={query} onChange={event=>{setQuery(event.target.value);setPage(1)}}/></label>
      <div className="retail-filter"><CalendarDays/><SearchCombobox label="Periodo" placeholder="Periodo" empty="Sin periodos" value={days} options={periods} onChange={id=>{setDays(id);setPage(1)}}/></div>
      <div className="retail-filter"><Tag/><SearchCombobox label="Estado" placeholder="Estado" empty="Sin estados" value={state} options={states} onChange={id=>{setState(id);setPage(1)}}/></div>
      <button type="button" className="retail-ui-button icon" onClick={()=>refresh(value=>value+1)} aria-label="Actualizar historial" title="Actualizar historial"><RefreshCw/></button>
    </div>
    {(error||notice)&&<p className="retail-history-message" role="alert">{error||notice}</p>}
    <div className="retail-data-frame history" aria-busy={loading}>
      <table className="retail-data-table retail-history-table">
        <thead><tr><th>Archivo / Lote</th><th>Fecha de importación</th><th>Usuario</th><th>Órdenes</th><th>Progreso</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>{data?.rows.map(row=>{
          const percent=row.orders?Math.floor(row.resolved*100/row.orders):0;
          const {label,icon:Icon}=statusInfo[row.state];
          return <tr key={row.id}>
            <th scope="row"><div className="retail-history-file"><RetailExcelIcon/><div><strong>{row.fileName}</strong><small>Lote #{row.id}</small></div></div></th>
            <td data-label="Fecha">{retailDate.format(new Date(row.createdAt))}<small>{retailTime.format(new Date(row.createdAt))}</small></td>
            <td data-label="Usuario">{row.user}</td><td data-label="Órdenes" className="retail-history-count">{row.orders}</td>
            <td data-label="Resolución"><div className={"retail-progress "+row.state}><progress value={row.resolved} max={row.orders||1} aria-label={row.resolved+" de "+row.orders+" órdenes resueltas"}/><span>{percent} %</span></div><small><span>{row.emitted} {row.emitted===1?"pedido emitido":"pedidos emitidos"} de {row.orders}</span>{" · "+(row.orders?Math.floor(row.emitted*100/row.orders):0)+" %"}</small></td>
            <td data-label="Estado"><span className={"retail-pill "+row.state}><Icon/>{label}</span></td>
            <td><button className="retail-ui-button" disabled={busy} onClick={()=>resume(row)}>{row.canContinue?<Play/>:<Eye/>}{row.canContinue?"Continuar":"Ver órdenes"}</button></td>
          </tr>;
        })}</tbody>
      </table>
      {!data?.rows.length&&<p className="retail-history-message" role="status">{loading?"Cargando importaciones…":error?"":"No encontramos importaciones con los filtros seleccionados."}</p>}
    </div>
    <footer className="retail-history-paging">
      <span aria-live="polite">{total?`Mostrando ${(page-1)*size+1} – ${Math.min(page*size,total)} de ${total} importaciones`:"0 importaciones"}</span>
      <nav aria-label="Páginas del historial">
        <button className="retail-ui-button icon" aria-label="Página anterior" disabled={page===1||loading} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
        {Array.from({length:Math.min(5,pages)},(_,index)=>firstPage+index).map(number=><button key={number} className={"retail-ui-button icon"+(number===page?" primary":"")} aria-label={"Página "+number} aria-current={number===page?"page":undefined} onClick={()=>setPage(number)}>{number}</button>)}
        <button className="retail-ui-button icon" aria-label="Página siguiente" disabled={page===pages||loading} onClick={()=>setPage(page+1)}><ChevronRight/></button>
      </nav>
    </footer>
  </section>;
}
