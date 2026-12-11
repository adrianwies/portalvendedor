import { useEffect, useState } from "react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { CommercialMovements } from "./CommercialMovements";
import "./commercial-portfolio.css";

type Batch={id:string;file:string;actor:string;createdAt:string;appliedCount:number|null;reason:string|null};
type Report={
  id:string;file:string;applied:boolean;appliedCount:number;fingerprint:string;
  totals:{state:string;count:number;amount:number}[];
  rows:{line:number;key:string;date:string;document:string;amount:number|null;state:string;observation:string|null}[];
};
type Rule={id:number;source:string;sellerCode:string;target:string|null;reason:string;actor:string};
const importPath="/api/commercial-historical-imports";
const rulesPath="/api/commercial-portfolio/rules";
const post=(body:unknown):RequestInit=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function read<T>(path:string,init?:RequestInit):Promise<T>{
  const response=await fetch(path,init);const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(result?.message??"No se pudo completar la operación.");
  return result;
}

export function CommercialHistoricalSettings(){
  const [reviewMonth,setReviewMonth]=useState(()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Lima",year:"numeric",month:"2-digit"}).format(new Date()));
  const [reviewPeriod,setReviewPeriod]=useState<{from:string;to:string}>();
  const review=()=>{
    const [year,month]=reviewMonth.split("-").map(Number);
    if(!year||!month)return;
    setReviewPeriod({from:reviewMonth+"-01",to:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)});
  };
  const [section,setSection]=useState<"imports"|"rules">("imports"),[batches,setBatches]=useState<Batch[]>([]);
  const [rules,setRules]=useState<Rule[]>([]),[report,setReport]=useState<Report>(),[sourceRow,setSourceRow]=useState<unknown>();
  const [page,setPage]=useState(1),[reason,setReason]=useState(""),[allow,setAllow]=useState(false),[file,setFile]=useState<File>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [rule,setRule]=useState({source:"",sellerCode:"",target:"",reason:""});
  const run=async(action:()=>Promise<void>)=>{
    setError("");setBusy(true);
    try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  useEffect(()=>{
    const controller=new AbortController();
    const options={signal:controller.signal};
    (section==="imports"?read<Batch[]>(importPath+"/",options).then(setBatches):read<Rule[]>(rulesPath,options).then(setRules))
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return()=>controller.abort();
  },[section]);
  const canConfirm=report?.totals.some(x=>x.state==="Válido"||x.state==="Corrección");
  const requiresReason=report?.totals.some(x=>x.state==="Corrección");
  const show=async(id:string,p:number)=>{
    setReport(await read<Report>(`${importPath}/${id}?page=${p}`));setPage(p);setSourceRow(undefined);
  };
  return <section className="commercial-portfolio">
    <div className="portfolio-toolbar">
      <label>Mes de revisión<input type="month" value={reviewMonth} onChange={e=>setReviewMonth(e.target.value)}/></label>
      <button type="button" disabled={!reviewMonth} onClick={review}>Revisar movimientos sin clasificar</button>
    </div>
    {reviewPeriod&&<CommercialMovementDialog title="Movimientos sin clasificar" period={`${reviewPeriod.from} a ${reviewPeriod.to}`} close={()=>setReviewPeriod(undefined)}>
      <CommercialMovements {...reviewPeriod} column="UNCLASSIFIED" portfolioDate="" original={false}
        includeFood includeCleaning columnNames={{UNCLASSIFIED:"Pendiente de revisión"}}/>
    </CommercialMovementDialog>}
    <div className="portfolio-toolbar"><button aria-pressed={section==="imports"} onClick={()=>setSection("imports")}>Histórico de ventas</button><button aria-pressed={section==="rules"} onClick={()=>setSection("rules")}>Reglas de seguimiento</button></div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {section==="imports"?<>
      <h2>Importar histórico</h2>
      <div className="portfolio-toolbar"><label>Archivo Excel<input type="file" accept=".xls,.xlsx" onChange={e=>setFile(e.target.files?.[0])}/></label>
      <button disabled={!file||busy} onClick={()=>void run(async()=>{
        const body=new FormData();body.append("file",file!);
        setReport(await read<Report>(importPath+"/preview",{method:"POST",body}));setPage(1);setSourceRow(undefined);setAllow(false);setReason("");
        setBatches(await read(importPath+"/"));
      })}>Validar y previsualizar</button><a href={importPath+"/template"} download>Descargar plantilla Excel</a></div>
      <p>Usa códigos e identificadores en formato texto. Para corregir una línea anterior, indica su origen y número de fila, disponibles en el detalle exportado.</p>
      {report&&<>
        <h3>{report.file}{report.applied?` · ${report.appliedCount} movimientos aplicados`:""}</h3>
        <div className="portfolio-toolbar">{report.totals.map(s=><span key={s.state}>{s.state}: {s.count} · S/ {s.amount.toFixed(2)}</span>)}</div>
        <div className="portfolio-table"><table><thead><tr>{["Fila","Identificador","Fecha","Documento","VN","Resultado","Observación"].map(x=><th key={x}>{x}</th>)}</tr></thead>
          <tbody>{report.rows.map(r=><tr key={r.line}><td><button onClick={()=>void run(async()=>setSourceRow(await read(`${importPath}/${report.id}/rows/${r.line}`)))}>{r.line}</button></td><td>{r.key}</td><td>{r.date}</td><td>{r.document}</td><td>{r.amount?.toFixed(2)}</td><td>{r.state}</td><td>{r.observation}</td></tr>)}</tbody>
        </table></div>
        {sourceRow!==undefined&&<details open><summary>Datos originales de la fila</summary><pre className="portfolio-changes">{JSON.stringify(sourceRow,null,2)}</pre></details>}
        <div className="portfolio-toolbar"><button disabled={busy||page<=1} onClick={()=>void run(()=>show(report.id,page-1))}>Anterior</button><span>Página {page}</span><button disabled={busy||report.totals.reduce((n,s)=>n+s.count,0)<=page*100} onClick={()=>void run(()=>show(report.id,page+1))}>Siguiente</button></div>
        {canConfirm&&!report.applied&&<>
          {requiresReason&&<div className="portfolio-toolbar"><label><input type="checkbox" checked={allow} onChange={e=>setAllow(e.target.checked)}/>Confirmar nuevas versiones de movimientos corregidos</label><label>Motivo<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label></div>}
          <button disabled={busy||!!requiresReason&&(!allow||reason.trim().length<5)} onClick={()=>void run(async()=>{
            if(!window.confirm("¿Aplicar los movimientos válidos y las correcciones autorizadas?"))return;
            const result=await read<{applied:number}>(`${importPath}/${report.id}/confirm`,post({allowCorrections:allow,reason,fingerprint:report.fingerprint}));
            setNotice(`${result.applied} movimientos aplicados.`);await show(report.id,1);setBatches(await read(importPath+"/"));
          })}>Confirmar importación</button>
        </>}
      </>}
      <h3>Importaciones realizadas y vistas previas</h3>
      <div className="portfolio-table"><table><thead><tr><th>Archivo</th><th>Responsable</th><th>Fecha</th><th>Estado</th><th>Motivo</th></tr></thead><tbody>
      {batches.map(b=><tr key={b.id}><td><button onClick={()=>void run(()=>show(b.id,1))}>{b.file}</button></td><td>{b.actor}</td><td>{b.createdAt.slice(0,16).replace("T"," ")}</td><td>{b.appliedCount===null?"Previsualizado":`${b.appliedCount} aplicados`}</td><td>{b.reason}</td></tr>)}
      </tbody></table></div>
    </>:<>
      <h2>Reglas de seguimiento</h2>
      <p>Una excepción por código tiene prioridad sobre la regla de categoría. En su ausencia aplican Menaje → Alimentos, Art. Limpieza → Limpieza y los canales configurados. Solo Licores se redistribuye por cartera.</p>
      <div className="portfolio-toolbar">
        <label>Categoría de origen<input value={rule.source} maxLength={100} onChange={e=>setRule({...rule,source:e.target.value})}/></label>
        <label>Código comercial (opcional)<input value={rule.sellerCode} maxLength={30} onChange={e=>setRule({...rule,sellerCode:e.target.value})}/></label>
        <label>Clasificar como<select value={rule.target} onChange={e=>setRule({...rule,target:e.target.value})}><option value="">Volver a regla general</option>{["LICORES","ALIMENTOS","LIMPIEZA","OFICINA","OTROS"].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Motivo<input value={rule.reason} maxLength={500} onChange={e=>setRule({...rule,reason:e.target.value})}/></label>
        <button disabled={busy||!rule.source.trim()||rule.reason.trim().length<5} onClick={()=>void run(async()=>{
          await read(rulesPath,post({...rule,target:rule.target||null}));setRules(await read(rulesPath));setNotice("Regla registrada.");
        })}>Registrar versión</button>
      </div>
      <div className="portfolio-table"><table><thead><tr><th>Versión</th><th>Origen</th><th>Código</th><th>Destino</th><th>Motivo</th><th>Usuario</th></tr></thead><tbody>
      {rules.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.source}</td><td>{r.sellerCode||"Todos"}</td><td>{r.target??"Regla general"}</td><td>{r.reason}</td><td>{r.actor}</td></tr>)}
      </tbody></table></div>
    </>}
  </section>;
}
