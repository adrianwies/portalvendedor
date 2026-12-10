import { useEffect, useState } from "react";
import "./commercial-portfolio.css";

type Client = { id:number; code:string; name:string; sellerUserId:number|null; seller:string|null };
type Seller = { id:number; name:string };
type Move = { clientId:number; code:string; name:string; previousUserId:number|null; sellerUserId:number|null };
type Impact = { seller:string; previous:number; kept:number; gained:number; lost:number; newCount:number; before:number; gain:number; loss:number; after:number };
type Preview = { rows:Impact[]; totalBefore:number; totalAfter:number };
type Operation = { id:number; effectiveDate:string; recordedAt:string; reason:string; actor:string; clients:number; status:string; reversesId:number|null };
type OperationLine = { code:string; name:string; previous:string|null; next:string|null };
const limaToday = () => new Date().toLocaleDateString("sv-SE", {timeZone:"America/Lima"});
const pen = (value:number) => value.toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});

async function api<T>(path:string, init?:RequestInit):Promise<T> {
  const response=await fetch("/api/commercial-portfolio"+path,init);
  const body=await response.json().catch(()=>null);
  if(!response.ok)throw Error(body?.message??"No se pudo completar la consulta.");
  return body;
}
const post=(data:unknown):RequestInit=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});

export function CommercialPortfolio(){
  const [date,setDate]=useState(limaToday),[effectiveDate,setEffectiveDate]=useState(limaToday),[cutoff,setCutoff]=useState(limaToday);
  const [search,setSearch]=useState(""),[seller,setSeller]=useState(""),[unassigned,setUnassigned]=useState(false),[page,setPage]=useState(1);
  const [clients,setClients]=useState<Client[]>([]),[sellers,setSellers]=useState<Seller[]>([]),[total,setTotal]=useState(0);
  const [moves,setMoves]=useState<Move[]>([]),[reason,setReason]=useState(""),[preview,setPreview]=useState<Preview>();
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[version,refresh]=useState(0);
  const [importIssues,setImportIssues]=useState<{clientCode:string;sellerCode:string;message:string}[]>([]);
  const [operations,setOperations]=useState<Operation[]|null>(null),[operation,setOperation]=useState<Operation>(),[lines,setLines]=useState<OperationLine[]>([]);

  useEffect(()=>{
    const controller=new AbortController();
    if(!date)return;
    const url=new URLSearchParams({date,search,unassigned:String(unassigned),page:String(page)});
    if(seller)url.set("seller",seller);
    const timer=setTimeout(()=>api<{clients:Client[];sellers:Seller[];total:number}>("/clients?"+url,{signal:controller.signal})
      .then(x=>{setClients(x.clients);setSellers(x.sellers);setTotal(x.total);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);}),200);
    return()=>{clearTimeout(timer);controller.abort();};
  },[date,search,seller,unassigned,page,version]);
  useEffect(()=>setPreview(undefined),[moves,effectiveDate,cutoff,reason]);

  const run=async(action:()=>Promise<void>)=>{
    setBusy(true);setError("");
    try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const payload={effectiveDate,cutoff,reason,changes:moves};
  const importDistribution=(file:File)=>run(async()=>{
    const body=new FormData();body.append("file",file);
    const result=await api<{changes:Move[];errors:typeof importIssues}>("/read-distribution?effectiveDate="+encodeURIComponent(effectiveDate),{method:"POST",body});
    setImportIssues(result.errors);setMoves(result.changes);
  });
  const viewOperations=()=>run(async()=>setOperations(await api<Operation[]>("/operations")));

  return <section className="commercial-portfolio">
    <h2>Distribución de clientes</h2>
    {error&&<p role="alert">{error}</p>}
    <div className="portfolio-toolbar">
      <label>Cartera al<input type="date" value={date} onChange={e=>{setDate(e.target.value);setPage(1)}}/></label>
      <label>Cliente<input placeholder="Código o nombre" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label>
      <label>Vendedor<select value={seller} onChange={e=>{setSeller(e.target.value);setPage(1)}}><option value="">Todos</option>{sellers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label><input type="checkbox" checked={unassigned} onChange={e=>{setUnassigned(e.target.checked);setPage(1)}}/>Sin asignación</label>
    </div>
    <div className="portfolio-table"><table><thead><tr><th>Código</th><th>Cliente</th><th>Vendedor asignado</th><th>Nuevo vendedor</th></tr></thead>
      <tbody>{clients.map(c=><tr key={c.id}><td>{c.code}</td><td>{c.name}</td><td>{c.seller??"Sin asignación"}</td><td><select aria-label={`Nuevo vendedor para ${c.code}`} value={moves.find(x=>x.clientId===c.id)?.sellerUserId??""} onChange={e=>{
        const id=Number(e.target.value)||null;
        setMoves(xs=>[...xs.filter(x=>x.clientId!==c.id),...(id===null||id===c.sellerUserId?[]:[{clientId:c.id,code:c.code,name:c.name,previousUserId:c.sellerUserId,sellerUserId:id}])]);
      }}><option value="">Sin cambio</option>{sellers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></td></tr>)}</tbody>
    </table></div>
    <div className="portfolio-toolbar"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page} · {total} clientes</span><button disabled={page*50>=total} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>
    <h3>Redistribución</h3>
    <div className="portfolio-toolbar">
      <label>Fecha de aplicación<input type="date" value={effectiveDate} onChange={e=>setEffectiveDate(e.target.value)}/></label>
      <label>Corte histórico para el impacto<input type="date" value={cutoff} onChange={e=>setCutoff(e.target.value)}/></label>
      <label>Motivo<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
      <label>Leer distribución Excel<input type="file" accept=".xls,.xlsx" disabled={busy||!effectiveDate} onChange={e=>{const f=e.target.files?.[0];if(f)void importDistribution(f);e.target.value=""}}/></label>
      <a download href="/api/commercial-portfolio/template">Plantilla Excel</a>
    </div>
    {importIssues.length>0&&<details open><summary>{importIssues.length} observaciones de importación</summary><ul>{importIssues.map(x=><li key={x.clientCode}>{x.clientCode} / {x.sellerCode} · {x.message}</li>)}</ul></details>}
    <details><summary>{moves.length} clientes seleccionados</summary><div className="portfolio-changes">{moves.map(m=><div key={m.clientId}>{m.code} · {m.name} → {sellers.find(s=>s.id===m.sellerUserId)?.name}<button onClick={()=>setMoves(xs=>xs.filter(x=>x.clientId!==m.clientId))}>Quitar</button></div>)}</div></details>
    <div className="portfolio-toolbar">
      <button disabled={busy||!moves.length||!reason.trim()||!effectiveDate||!cutoff} onClick={()=>void run(async()=>setPreview(await api("/preview",post(payload))))}>Previsualizar impacto</button>
      {preview&&<button disabled={busy||preview.totalBefore!==preview.totalAfter} onClick={()=>void run(async()=>{
        if(!window.confirm(`¿Confirmar la redistribución de ${moves.length} clientes?`))return;
        await api("/operations",post(payload));setMoves([]);setPreview(undefined);refresh(v=>v+1);
      })}>Confirmar redistribución</button>}
    </div>
    {preview&&<><p>Total antes S/ {pen(preview.totalBefore)} · Total después S/ {pen(preview.totalAfter)}</p>
      <div className="portfolio-table"><table><thead><tr>{["Vendedor","Anteriores","Conservados","Ganados","Perdidos","Nueva cartera","Venta anterior","Importe ganado","Importe perdido","Venta ajustada"].map(n=><th key={n}>{n}</th>)}</tr></thead>
        <tbody>{preview.rows.map((r,i)=><tr key={i}><td>{r.seller}</td><td>{r.previous}</td><td>{r.kept}</td><td>{r.gained}</td><td>{r.lost}</td><td>{r.newCount}</td><td>{pen(r.before)}</td><td>{pen(r.gain)}</td><td>{pen(r.loss)}</td><td>{pen(r.after)}</td></tr>)}</tbody></table></div></>}
    <h3>Historial de redistribuciones</h3>
    <button disabled={busy} onClick={()=>void viewOperations()}>Consultar historial</button>
    {operations&&<div className="portfolio-table"><table><thead><tr><th>Fecha de aplicación</th><th>Estado</th><th>Responsable</th><th>Motivo</th><th>Clientes</th></tr></thead><tbody>{operations.map(o=><tr key={o.id}><td>{o.effectiveDate}</td><td>{o.status}</td><td>{o.actor}</td><td>{o.reason}</td><td><button onClick={()=>void run(async()=>{setLines(await api("/operations/"+o.id));setOperation(o);})}>{o.clients} · Ver</button></td></tr>)}</tbody></table></div>}
    {operation&&<div><h4>Operación #{operation.id}</h4><div className="portfolio-changes">{lines.map(l=><p key={l.code}>{l.code} · {l.name} · {l.previous??"Sin cartera"} → {l.next??"Sin cartera"}</p>)}</div><button disabled={busy} onClick={()=>void run(async()=>{
      const why=window.prompt("Motivo de la reversión");
      if(!why?.trim())return;
      await api(`/operations/${operation.id}/reverse`,post({effectiveDate:limaToday(),reason:why}));
      setOperation(undefined);setOperations(await api("/operations"));refresh(v=>v+1);
    })}>Revertir mediante nueva operación</button></div>}
  </section>;
}
