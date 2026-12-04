import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, Clock3, Database, Download, Eye, HardDrive, History, RefreshCw, RotateCcw, Settings2, ShieldCheck } from "lucide-react";
import "./backup-maintenance.css";
import "./backup-restore.css";

type Config={fullBackupTime:string;differentialIntervalHours:number;transactionLogIntervalMinutes:number;retentionDays:number;minimumFreeSpaceGB:number;timeZone:string;verifyAfterBackup:boolean;allowRestore:boolean};
type Status={enabled:boolean;automaticEnabled:boolean;environment:string;message?:string;serviceStatus?:string;lastSuccessfulAt?:string;lastRecoveryPoint?:string;backupCount?:number;usedBytes?:number;freeBytes?:number;configuration:Config};
type Backup={id:string;type:string;status:string;origin:string;sizeBytes:number;durationSeconds:number;startedAt:string;completedAt?:string;error?:string};

async function request<T>(path:string, init?:RequestInit):Promise<T>{
  const response=await fetch(`/api/backups${path}`,{credentials:"include",headers:{"Content-Type":"application/json",...(init?.headers||{})},...init});
  if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.message||"No se pudo completar la operación.");}
  return response.json();
}
const date=(value?:string)=>value?new Intl.DateTimeFormat("es-PE",{dateStyle:"short",timeStyle:"short",timeZone:"America/Lima"}).format(new Date(value)):"N/D";
const bytes=(value?:number)=>value==null?"N/D":new Intl.NumberFormat("es-PE",{style:"unit",unit:value>=1073741824?"gigabyte":"megabyte",maximumFractionDigits:1}).format(value/(value>=1073741824?1073741824:1048576));

export function BackupMaintenance(){
  const [status,setStatus]=useState<Status|null>(null),[history,setHistory]=useState<Backup[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [restoreOpen,setRestoreOpen]=useState(false),[restorePoint,setRestorePoint]=useState(""),[restorePassword,setRestorePassword]=useState(""),[restoreConfirmation,setRestoreConfirmation]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{const [s,h]=await Promise.all([request<Status>("/status"),request<Backup[]>("/history")]);setStatus(s);setHistory(h);}catch(e){setError(e instanceof Error?e.message:"Error al consultar respaldos.");}finally{setLoading(false);}},[]);
  useEffect(()=>{void load();},[load]);
  const generate=async()=>{setBusy(true);setError("");try{await request("/requests",{method:"POST",body:JSON.stringify({type:"FULL"})});await load();}catch(e){setError(e instanceof Error?e.message:"No se pudo solicitar el respaldo.");}finally{setBusy(false);}};
  const restore=async()=>{if(!restorePoint)return;setBusy(true);setError("");try{await request("/restore-requests",{method:"POST",body:JSON.stringify({restorePoint:new Date(restorePoint).toISOString(),confirmation:restoreConfirmation,password:restorePassword})});setRestoreOpen(false);setRestorePassword("");setRestoreConfirmation("");await load();}catch(e){setError(e instanceof Error?e.message:"No se pudo solicitar la restauración.");}finally{setBusy(false);}};
  const cfg=status?.configuration;
  const next=useMemo(()=>cfg?`Diario · ${cfg.fullBackupTime} (${cfg.timeZone})`:"N/D",[cfg]);
  if(loading&&!status)return <div className="backup-loading"><RefreshCw/> Consultando el servicio de respaldos…</div>;
  return <div className="backup-view settings-full">
    {!status?.enabled&&<div className="backup-disabled"><ShieldCheck/><div><b>Protección del entorno activa</b><span>{status?.message||"El servicio de respaldos no está habilitado."}</span></div></div>}
    {error&&<div className="backup-error" role="alert"><AlertTriangle/><span>{error}</span><button onClick={()=>void load()}>Reintentar</button></div>}
    <section className="backup-status-grid" aria-label="Estado de respaldos">
      <Stat icon={CheckCircle2} title="Último respaldo exitoso" value={date(status?.lastSuccessfulAt)}/>
      <Stat icon={CalendarClock} title="Próximo respaldo" value={status?.automaticEnabled?next:"No programado"}/>
      <Stat icon={Clock3} title="Punto de recuperación" value={date(status?.lastRecoveryPoint)}/>
      <Stat icon={History} title="Respaldos registrados" value={String(status?.backupCount??0)}/>
      <Stat icon={HardDrive} title="Espacio utilizado" value={bytes(status?.usedBytes)}/>
      <Stat icon={Database} title="Espacio disponible" value={bytes(status?.freeBytes)}/>
    </section>
    <div className="backup-primary-grid">
      <article className="backup-action-card"><span className="backup-card-icon blue"><Database/></span><div><h2>Crear respaldo</h2><p>Genera una copia completa verificada de la base de datos de Airy.</p><small>Los respaldos manuales se solicitan como COPY_ONLY.</small></div><button className="primary" disabled={!status?.enabled||busy} onClick={()=>void generate()}><Download/>{busy?"Solicitando…":"Generar respaldo"}</button></article>
      <article className="backup-action-card"><span className="backup-card-icon violet"><RotateCcw/></span><div><h2>Restaurar respaldo</h2><p>Recupera Airy desde un punto validado de la cadena.</p><small>{cfg?.allowRestore?"Requiere reautenticación y confirmación.":"Restauración no habilitada."}</small></div><button disabled={!status?.enabled||!cfg?.allowRestore} onClick={()=>setRestoreOpen(true)}><RotateCcw/>Restaurar respaldo</button></article>
    </div>
    <article className="backup-schedule-card"><span className="backup-card-icon green"><CalendarClock/></span><div><h2>Respaldo automático</h2><p>{status?.automaticEnabled?"Servicio programado activo.":"Servicio programado desactivado."}</p></div><div className="backup-schedule-values"><span><b>Completo</b>{cfg?.fullBackupTime||"N/D"}</span><span><b>Diferencial</b>{cfg?`Cada ${cfg.differentialIntervalHours} h`:"N/D"}</span><span><b>Transacciones</b>{cfg?`Cada ${cfg.transactionLogIntervalMinutes} min`:"N/D"}</span><span><b>Conservación</b>{cfg?`${cfg.retentionDays} días`:"N/D"}</span></div><button disabled={!status?.enabled}><Settings2/>Configurar</button></article>
    <section className="backup-history-card"><header><div><span className="backup-card-icon amber"><History/></span><div><h2>Historial de respaldos</h2><p>Copias registradas y verificadas por el servicio independiente.</p></div></div><button onClick={()=>void load()} disabled={loading}><RefreshCw/>Actualizar</button></header>
      <div className="backup-table-wrap"><table><thead><tr><th>Fecha y hora</th><th>Tipo</th><th>Tamaño</th><th>Duración</th><th>Estado</th><th>Origen</th><th>Acciones</th></tr></thead><tbody>{history.length?history.map(x=><tr key={x.id}><td>{date(x.startedAt)}</td><td>{x.type}</td><td>{bytes(x.sizeBytes)}</td><td>{x.durationSeconds}s</td><td><em className={`backup-state ${x.status.toLowerCase()}`}>{x.status}</em></td><td>{x.origin}</td><td className="backup-row-actions"><button title="Ver detalles"><Eye/></button>{x.status==="Succeeded"&&<a href={`/api/backups/${x.id}/download`} title="Descargar"><Download/></a>}</td></tr>):<tr><td colSpan={7} className="backup-empty">No existen respaldos registrados en este entorno.</td></tr>}</tbody></table></div>
    </section>
    {restoreOpen&&<div className="backup-modal-layer" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setRestoreOpen(false)}}><section className="backup-restore-modal" role="dialog" aria-modal="true" aria-labelledby="backup-restore-title"><header><span className="backup-card-icon violet"><RotateCcw/></span><div><h2 id="backup-restore-title">Restaurar Airy</h2><p>Se validará la cadena y se generará un respaldo preventivo.</p></div></header><div className="backup-restore-form"><label>Punto de recuperación<input type="datetime-local" value={restorePoint} onChange={e=>setRestorePoint(e.target.value)}/></label><label>Contraseña actual<input type="password" autoComplete="current-password" value={restorePassword} onChange={e=>setRestorePassword(e.target.value)}/></label><label>Escribe RESTAURAR AIRY<input value={restoreConfirmation} onChange={e=>setRestoreConfirmation(e.target.value)} placeholder="RESTAURAR AIRY"/></label><div className="backup-restore-warning"><AlertTriangle/>La información posterior al punto seleccionado podría perderse. Airy entrará en mantenimiento.</div></div><footer><button onClick={()=>setRestoreOpen(false)}>Cancelar</button><button className="danger" disabled={busy||!restorePoint||!restorePassword||restoreConfirmation!=="RESTAURAR AIRY"} onClick={()=>void restore()}>{busy?"Solicitando…":"Confirmar restauración"}</button></footer></section></div>}
  </div>;
}
function Stat({icon:Icon,title,value}:{icon:typeof Database;title:string;value:string}){return <article className="backup-stat"><Icon/><span><small>{title}</small><b>{value}</b></span></article>}
