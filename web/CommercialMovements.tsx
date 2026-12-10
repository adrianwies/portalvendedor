import { useEffect, useState } from "react";
import "./commercial-portfolio.css";

type Movement = {
  dataset:string; row:number; date:string; document:string; clientCode:string; client:string;
  productCode:string; product:string; category:string; originalCode:string; originalSeller:string;
  portfolioUserId:number|null; column:string; amount:number; assignedSeller:string|null; reason?:string;
};
type Report = { rows:Movement[]; amount:number; count:number };
const pen=(n:number)=>n.toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});

export function CommercialMovements({from,to,portfolioDate,original,column,includeFood,includeCleaning,selectedAmount,columnNames,layoutVersion}:{
  from:string;to:string;portfolioDate:string;original:boolean;column?:string;includeFood:boolean;includeCleaning:boolean;
  selectedAmount?:number;layoutVersion?:number;columnNames:Record<string,string>;
}){
  const [search,setSearch]=useState(""),[page,setPage]=useState(1),[report,setReport]=useState<Report>(),[error,setError]=useState("");
  const [category,setCategory]=useState(""),[origin,setOrigin]=useState("");
  const [loading,setLoading]=useState(true),[retry,setRetry]=useState(0),[exporting,setExporting]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);
    setError("");
    const timer=setTimeout(async()=>{
      try{
        const query=new URLSearchParams({from,to,search,category,origin,page:String(page),original:String(original),includeAlimentos:String(includeFood),includeLimpieza:String(includeCleaning)});
        if(portfolioDate)query.set("portfolioDate",portfolioDate);
        if(column)query.set("column",column);
        if(layoutVersion!==undefined)query.set("layoutVersion",String(layoutVersion));
        const load=async(params:URLSearchParams):Promise<Report>=>{
          const response=await fetch("/api/reports/commercial-movements?"+params,{signal:controller.signal});
          const data=await response.json().catch(()=>null);
          if(!response.ok)throw Error(data?.message??"No se pudo consultar los movimientos.");
          if(!data || !Array.isArray(data.rows) || !Number.isFinite(data.amount) || !Number.isFinite(data.count))
            throw Error("La API devolvió un resumen incompleto.");
          return data;
        };
        const current=await load(query);
        if(!controller.signal.aborted)setReport(current);
      }catch(e){if(!controller.signal.aborted){setReport(undefined);setError((e as Error).message);}}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },200);
    return()=>{clearTimeout(timer);controller.abort();};
  },[from,to,portfolioDate,original,column,search,page,includeFood,includeCleaning,category,origin,retry,layoutVersion]);
  const exportMovements=async()=>{
    setExporting(true);
    try{
      const query=new URLSearchParams({from,to,search,category,origin,original:String(original),export:"true",includeAlimentos:String(includeFood),includeLimpieza:String(includeCleaning)});
      if(portfolioDate)query.set("portfolioDate",portfolioDate);
      if(column)query.set("column",column);
      if(layoutVersion!==undefined)query.set("layoutVersion",String(layoutVersion));
      const response=await fetch("/api/reports/commercial-movements?"+query);
      if(!response.ok)throw Error((await response.json().catch(()=>null))?.message??"No se pudo exportar.");
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");
      link.href=url;link.download=`ventas-${from}-${to}.xlsx`;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError((e as Error).message);}finally{setExporting(false);}
  };
  const filtersActive=Boolean(search.trim()||category||origin);
  return <section className="cm-body" aria-busy={loading}>
    <div className="cm-toolbar">
      <label>Buscar movimiento<input value={search} placeholder="Código, cliente, producto o documento" onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label>
      <label>Línea comercial<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Todas</option>{["LICORES","ALIMENTOS","LIMPIEZA","AUTOSERVICIOS","OFICINA","OTROS"].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Origen<select value={origin} onChange={e=>{setOrigin(e.target.value);setPage(1)}}><option value="">Todos</option><option value="historic">Histórico</option><option value="orders">Pedidos entregados</option></select></label>
      <button type="button" onClick={()=>void exportMovements()} disabled={loading||exporting||!report?.count}>{exporting?"Exportando…":"Exportar a Excel"}</button>
    </div>
    {loading&&<p role="status">Cargando movimientos…</p>}
    {error&&<div className="cm-toolbar" role="alert"><p>{error}</p><button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div>}
    {!loading&&report&&<>
      <p>{report.count} movimientos · {filtersActive?"Subtotal filtrado":"Venta neta"} S/ {pen(report.amount)}</p>
      {!filtersActive&&selectedAmount!==undefined&&Math.round((report.amount-selectedAmount)*100)!==0&&<p role="alert">El total cambió desde que se cargó el seguimiento. Actualiza la tabla principal para comparar los mismos datos.</p>}
      {!report.rows.length?<p role="status">No hay movimientos con estos filtros.</p>:<div className="cm-scroll"><table><thead><tr>{["Fecha","Documento","Cliente","Producto","Línea","Vendedor original","Asignación","Motivo","Origen","VN"].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{report.rows.map((r,i)=><tr key={`${r.dataset}:${r.row}:${i}`}><td>{r.date?.slice(0,10)??"—"}</td><td>{r.document}</td><td>{r.clientCode} · {r.client}</td><td>{r.productCode} · {r.product}</td><td>{r.category||"Sin clasificación"}</td><td>{r.originalCode} · {r.originalSeller}</td><td>{r.assignedSeller??columnNames[r.column]??r.column}</td><td>{r.reason??"—"}</td><td>{r.dataset} · {r.row}</td><td>S/ {pen(r.amount)}</td></tr>)}</tbody>
      </table></div>}
      {report.count>0&&<div className="cm-toolbar"><button disabled={page===1} onClick={()=>setPage(x=>x-1)}>Anterior</button><span>Página {page} de {Math.ceil(report.count/100)}</span><button disabled={page*100>=report.count} onClick={()=>setPage(x=>x+1)}>Siguiente</button></div>}
    </>}
  </section>;
}
