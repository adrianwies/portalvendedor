import { useEffect, useState } from "react";
import { GripVertical } from "lucide-react";
import "./commercial-portfolio.css";

type Seller={id:number;name:string;codes:string;active:boolean;inOthers:boolean|null;position:number|null};
type Revision={version:number;actor:string;at:string;items:{userId:number;inOthers:boolean|null;position:number}[]};
const endpoint="/api/commercial-tracking-layout/";
const fixed=["Alimentos","Limpieza","Autoservicios (Retail)","Oficina","Otros","TOTAL"];

export function CommercialTrackingLayout(){
  const [sellers,setSellers]=useState<Seller[]>([]);
  const [version,setVersion]=useState(0),[history,setHistory]=useState<Revision[]>([]);
  const [dragging,setDragging]=useState<number>(),[error,setError]=useState("");
  const [busy,setBusy]=useState(true),[dirty,setDirty]=useState(false),[notice,setNotice]=useState("");
  async function load(signal?:AbortSignal){
    setBusy(true);setError("");
    try{
      const response=await fetch(endpoint,{signal});
      if(!response.ok)throw Error("No se pudo cargar la configuración.");
      const data=await response.json() as {sellers:Seller[];version:number;history:Revision[]};
      if(signal?.aborted)return;
      const position=(s:Seller)=>s.position??Number.MAX_SAFE_INTEGER;
      setSellers(data.sellers.sort((a,b)=>position(a)-position(b)||a.name.localeCompare(b.name)));
      setVersion(data.version);setHistory(data.history);setDirty(false);
    }catch(e){if(!signal?.aborted)setError((e as Error).message);}
    finally{if(!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[]);
  function move(from:number,to:number){
    if(from===to||from<0||to<0||to>=sellers.length)return;
    setSellers(current=>{const result=[...current];const [seller]=result.splice(from,1);result.splice(to,0,seller);return result;});
    setDirty(true);setNotice("");
  }
  async function save(){
    setBusy(true);setError("");setNotice("");
    try{
      const response=await fetch(endpoint,{method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({version,items:sellers.map((s,position)=>({userId:s.id,inOthers:s.inOthers??null,position}))})});
      const result=await response.json().catch(()=>null);
      if(!response.ok)throw Error(result?.message??"No se pudo guardar la configuración.");
      await load();setNotice("Configuración guardada.");
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="commercial-portfolio tracking-layout-settings" aria-busy={busy}>
    <h2>Seguimiento comercial</h2>
    <p>Ordena las columnas individuales y elige qué vendedores se suman en Otros.</p>
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    <h3>Vista previa</h3>
    <div className="tracking-layout-preview" aria-label="Orden previsto de columnas">
      {[...sellers.filter(s=>!s.inOthers&&(s.active||s.inOthers===false)).map(s=>s.name),...fixed].map((name,i)=><span key={i}>{name}</span>)}
    </div>
    <p>{sellers.filter(s=>s.inOthers).length} vendedores en Otros.</p>
    <div className="portfolio-table"><table>
      <thead><tr><th>Orden</th><th>Vendedor</th><th>Códigos comerciales</th><th>Columna</th></tr></thead>
      <tbody>{sellers.map((s,i)=><tr key={s.id} onDragOver={e=>{if(dragging!==undefined)e.preventDefault()}} onDrop={e=>{
        e.preventDefault();if(dragging!==undefined)move(sellers.findIndex(x=>x.id===dragging),i);setDragging(undefined);
      }}>
        <td><div className="tracking-layout-order">
          <span title="Arrastrar para reordenar" draggable={!busy} onDragStart={e=>{setDragging(s.id);e.dataTransfer.setData("text/plain",String(s.id));e.dataTransfer.effectAllowed="move";}} onDragEnd={()=>setDragging(undefined)}><GripVertical size={16}/></span>
          <button type="button" aria-label={`Subir a ${s.name}`} disabled={busy||i===0} onClick={()=>move(i,i-1)}>↑</button>
          <button type="button" aria-label={`Bajar a ${s.name}`} disabled={busy||i===sellers.length-1} onClick={()=>move(i,i+1)}>↓</button>
        </div></td>
        <td>{s.name}{!s.active&&<small> · Inactivo</small>}</td><td>{s.codes||"Sin códigos"}</td>
        <td><select aria-label={`Columna de ${s.name}`} disabled={busy} value={s.inOthers==null?"default":s.inOthers?"others":"individual"} onChange={e=>{
          const inOthers=e.target.value==="default"?null:e.target.value==="others";setSellers(xs=>xs.map(x=>x.id===s.id?{...x,inOthers}:x));setDirty(true);setNotice("");
        }}><option value="default">Según clasificación actual</option><option value="individual">Individual</option><option value="others">Otros</option></select></td>
      </tr>)}</tbody>
    </table></div>
    <div className="portfolio-toolbar">
      <button type="button" disabled={busy||!dirty} onClick={()=>void save()}>Guardar configuración</button>
      <button type="button" disabled={busy} onClick={()=>void load()}>Recargar</button>
    </div>
    <details><summary>Historial de cambios</summary>
      {history.length===0&&<p>No hay cambios registrados.</p>}
      {history.map(r=><details key={r.version}><summary>Versión {r.version} · {r.actor} · {new Date(r.at+"Z").toLocaleString("es-PE")}</summary>
        <p>Individuales: {r.items.filter(s=>s.inOthers===false).map(s=>sellers.find(x=>x.id===s.userId)?.name??`#${s.userId}`).join(", ")||"—"}</p>
        <p>Otros: {r.items.filter(s=>s.inOthers).map(s=>sellers.find(x=>x.id===s.userId)?.name??`#${s.userId}`).join(", ")||"—"}</p>
      </details>)}
    </details>
  </section>;
}
