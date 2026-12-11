import { CommercialSalesDetail } from "./CommercialSalesDetail";
import { SalesCodeConfiguration } from "./SalesCodeConfiguration";
import { SalesTrackingAmountInput } from "./SalesTrackingAmountInput";
import { amountFields, isAmountField, useSalesTrackingAutosave, type AmountField } from "./sales-tracking-autosave";
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from "react";
import {AlertCircle,CalendarDays,ChartNoAxesColumnIncreasing,Download,History,Hourglass,Info,Layers3,Lock,RefreshCw,Settings2,Target,TrendingUp,Unlock,UserRound,UsersRound,X} from "lucide-react";
import "./monthly-sales-tracking.css";
import "./monthly-sales-tracking-theme.css";
import "./sales-tracking-groups.css";
import "./sales-tracking-columns.css";
import "./sales-tracking-interactions.css";
import "./sales-tracking-visual-fixes.css";
import "./sales-tracking-header-fixes.css";
import "./sales-tracking-elegant-matrix.css";
import "./monthly-sales-modern.css";
import "./sales-tracking-query.css";
import "./sales-tracking-autosave.css";

type Row={code:string;name:string;division:string;quota:number;confirmed:number;opportunity:number;noOrders:number;projected:number;projectedVsQuota:number|null;actualToDate:number;reachVsQuota:number|null;priorYearToDate:number;priorYearDifference:number|null;priorYearMonth:number;quotaVsPriorYear:number|null;projectedVsPriorYear:number|null;updatedAt:string|null;updatedBy:string;system?:boolean;issue?:boolean;mine?:boolean};
type Data={layoutVersion?:number;period:{status:string};permissions:{canSeeAll:boolean;isAdmin:boolean;canManageQuota:boolean;canClose:boolean;canReopen:boolean};rows:Row[];totals:Row;issues:{unassignedCodes:number;unassignedAmount:number;codes:string;unclassifiedNonzeroCount?:number}};
type Closure={id:number;version:number;cutoff:string;comparisonYear:number;actor:string};
type Audit={cutoffDate:string;action:string;confirmed:number|null;opportunity:number|null;actor:string;createdAt:string};
type Metric=[keyof Row,string,string,"money"|"percent",ReactNode];
const months=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const entryMetrics:Metric[]=[
 ["quota","CUOTA","Ingresada por Comercial","money",<Target/>],["confirmed","CONFIRMADO","Ingresado por el vendedor","money",<TrendingUp/>],["opportunity","OPORTUNIDAD","Ingresado por el vendedor","money",<History/>],["noOrders","SIN PEDIDOS","Ingresado por el vendedor","money",<X/>],["projected","PROYECTADO","Confirmado + Oportunidad − Sin pedidos","money",<ChartNoAxesColumnIncreasing/>],["projectedVsQuota","PROYECTADO VS. CUOTA","Proyección frente a la cuota asignada","percent",<Target/>]
];
const calculatedMetrics:Metric[]=[
 ["actualToDate","Al día de la fecha de corte","Venta efectivamente entregada","money",<CalendarDays/>],["reachVsQuota","Alcance vs. cuota","Venta al día / cuota","percent",<Target/>],["priorYearToDate","Al mismo corte del año anterior","Venta histórica comparable","money",<CalendarDays/>],["priorYearDifference","Dif. mismo día vs. año anterior","Variación contra el mismo corte","percent",<TrendingUp/>],["priorYearMonth","Total del mismo mes del año anterior","Venta histórica del mes completo","money",<Layers3/>],["quotaVsPriorYear","Dif. cuota vs. año anterior","Cuota frente a la venta histórica","percent",<Target/>],["projectedVsPriorYear","Proyectado vs. año anterior","Proyección frente al mes histórico","percent",<ChartNoAxesColumnIncreasing/>]
];
const moneyFormat=new Intl.NumberFormat("es-PE",{maximumFractionDigits:2});
const percentFormat=new Intl.NumberFormat("es-PE",{maximumFractionDigits:1});
const money=(v:number)=>moneyFormat.format(v||0);
const pct=(v:number|null)=>v===null?"N/D":`${v>0?"+":""}${percentFormat.format(v)}%`;
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const monthEnd=(y:number,m:number)=>new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
function calculateAmounts(row:Row):Row {
 const projected=(Math.round(row.confirmed*100)+Math.round(row.opportunity*100)-Math.round(row.noOrders*100))/100;
 const ratio=(value:number,reference:number,variation=false)=>{
   if(!reference)return null;
   const numerator=Math.round(value*100),denominator=Math.round(reference*100);
   if(!Number.isSafeInteger(numerator)||!Number.isSafeInteger(denominator)||!denominator)
     return Number(((value/reference-(variation?1:0))*100).toFixed(2));
   // Match decimal midpoint-to-even rounding on the server.
   const sign=denominator<0?-1n:1n;
   const divisor=BigInt(denominator)*sign;
   const scaled=(BigInt(numerator)-(variation?BigInt(denominator):0n))*sign*10000n;
   const whole=scaled/divisor,remainder=2n*(scaled<0n?-scaled%divisor:scaled%divisor);
   const roundUp=remainder>divisor||remainder===divisor&&whole%2n!==0n;
   return Number(whole+(roundUp?(scaled<0n?-1n:1n):0n))/100;
 };
 return {...row,projected,projectedVsQuota:ratio(projected,row.quota,true),reachVsQuota:ratio(row.actualToDate,row.quota),
   quotaVsPriorYear:ratio(row.quota,row.priorYearMonth,true),projectedVsPriorYear:ratio(projected,row.priorYearMonth,true)};
}

export function MonthlySalesTracking(){
 const now=new Date(),[year,setYear]=useState(now.getFullYear()),[month,setMonth]=useState(now.getMonth()+1),[cutoff,setCutoff]=useState(today()),[data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[selected,setSelected]=useState<Row|null>(null),[audit,setAudit]=useState<Audit[]>([]),[groupsOpen,setGroupsOpen]=useState(false),[includeFood,setIncludeFood]=useState(true),[includeCleaning,setIncludeCleaning]=useState(true);
 const autosave=useSalesTrackingAutosave({year,month,cutoffDate:cutoff});
 const [comparisonYear,setComparisonYear]=useState(now.getFullYear()-1);
 const [mode,setMode]=useState("current"),[portfolioDate,setPortfolioDate]=useState("");
 const [closures,setClosures]=useState<Closure[]>([]),[closureId,setClosureId]=useState<number>();
 const [movements,setMovements]=useState<{from:string;to:string;column?:string;title:string;amount:number}>();
 const loadSequence=useRef(0);
 const [cutoffDraft,setCutoffDraft]=useState(cutoff),[cutoffError,setCutoffError]=useState("");
 const [closurePeriod,setClosurePeriod]=useState(""),[closureLoading,setClosureLoading]=useState(false);
 const [closureError,setClosureError]=useState(false),[closureRetry,setClosureRetry]=useState(0);
 const [statusPending,setStatusPending]=useState(false),[notice,setNotice]=useState("");
 const [actionError,setActionError]=useState("");
 const [loadedUrl,setLoadedUrl]=useState("");
 const periodKey=`${year}-${String(month).padStart(2,"0")}`;
 const firstDay=`${periodKey}-01`, lastDay=monthEnd(year,month);
 const historical=mode==="closed";
 const selectedClosure=historical&&closurePeriod===periodKey?closures.find(item=>item.id===closureId):undefined;
 const reportUrl=historical
   ? selectedClosure?`/api/reports/sales-tracking/closures/${selectedClosure.id}`:""
   : `/api/reports/sales-tracking?year=${year}&month=${month}&cutoff=${cutoff}&comparisonYear=${comparisonYear}&mode=${mode}${portfolioDate?`&portfolioDate=${portfolioDate}`:""}&includeAlimentos=${includeFood}&includeLimpieza=${includeCleaning}`;
 const load=()=>{
   const sequence=++loadSequence.current;
   setError("");
   if(!reportUrl){setLoading(false);return;}
   setLoading(true);
   const requestRevision=autosave.rememberRequest();
   fetch(reportUrl).then(async response=>{
     if(!response.ok)throw Error();
     return await response.json() as Data;
   }).then(report=>{
     if(sequence!==loadSequence.current)return;
     if(!historical)autosave.reconcile(requestRevision,{year,month,cutoffDate:cutoff});
     setData(report);
     setLoadedUrl(reportUrl);
   }).catch(()=>{
     if(sequence===loadSequence.current){
       setLoadedUrl("");
       setError("No pudimos cargar el seguimiento. Vuelve a intentarlo.");
     }
   }).finally(()=>{if(sequence===loadSequence.current)setLoading(false);});
 };
 useEffect(()=>{load();return()=>{loadSequence.current++;};},[reportUrl]);
 useEffect(()=>{
   if(!historical)return;
   const controller=new AbortController();
   setClosureLoading(true);setClosureError(false);setClosurePeriod("");
   fetch(`/api/reports/sales-tracking/closures?year=${year}&month=${month}`,{signal:controller.signal})
     .then(response=>{if(!response.ok)throw Error();return response.json();})
     .then((list:Closure[])=>{
       if(controller.signal.aborted)return;
       setClosures(list);setClosureId(list[0]?.id);setClosurePeriod(periodKey);
     })
     .catch(()=>{if(!controller.signal.aborted)setClosureError(true);})
     .finally(()=>{if(!controller.signal.aborted)setClosureLoading(false);});
   return()=>controller.abort();
 },[historical,periodKey,closureRetry]);
 const queryBusy=loading||historical&&(closureLoading||closurePeriod!==periodKey&&!closureError);
 const ready=!!reportUrl&&loadedUrl===reportUrl&&!queryBusy;
 function selectPeriod(nextYear:number,nextMonth:number){
   if(!autosave.canLeave())return;
   const current=today();
   const nextPeriod=`${nextYear}-${String(nextMonth).padStart(2,"0")}`;
   const nextCutoff=current.startsWith(nextPeriod)?current:monthEnd(nextYear,nextMonth);
   setYear(nextYear);setMonth(nextMonth);setCutoff(nextCutoff);setCutoffDraft(nextCutoff);
   setCutoffError("");setNotice("");setActionError("");
   if(historical){setClosurePeriod("");setClosureError(false);}
 }
 function updateCutoff(value:string){
   setCutoffDraft(value);
   if(!value){setCutoffError("Completa este campo o restablece la fecha anterior.");return;}
   if(value<firstDay||value>lastDay){
     const [targetYear,targetMonth]=value.split("-").map(Number);
     const target=months[targetMonth-1]?.toLocaleLowerCase("es");
     setCutoffError(`La fecha debe pertenecer a ${months[month-1].toLocaleLowerCase("es")} de ${year}. ${target?`Para consultar esa fecha, selecciona ${target} de ${targetYear} en Año y Mes.`:"Corrige el año y el mes de la fecha."}`);
     return;
   }
   setCutoffError("");setCutoff(value);setNotice("");
 }
 useEffect(()=>{if(!data?.rows.some(r=>r.mine))return;requestAnimationFrame(()=>document.querySelectorAll<HTMLElement>('.st-matrix [data-mine="true"]').forEach(th=>{const box=th.closest('.st-matrix>div') as HTMLElement|null;if(box)box.scrollTo({left:Math.max(0,th.offsetLeft-box.clientWidth/2),behavior:"smooth"})}))},[data]);
 const rows=useMemo(()=>historical?data?.rows??[]:data?.rows.map(row=>{
   const amounts=Object.fromEntries(amountFields.map(field=>[field,autosave.value(row.code,field)??row[field]]));
   return amountFields.some(field=>amounts[field]!==row[field])?calculateAmounts({...row,...amounts}):row;
 })??[],[data,autosave.revision,year,month,historical]);
 const totals=useMemo(()=>{
   if(!data)return undefined;
   const changes=Object.fromEntries(amountFields.map(field=>{
     const cents=rows.reduce((sum,row,index)=>{
       if(!historical&&((!includeFood&&row.code==="BRAND:ALIMENTOS")||(!includeCleaning&&row.code==="BRAND:LIMPIEZA")))return sum;
       return sum+Math.round(row[field]*100)-Math.round(data.rows[index][field]*100);
     },0);
     return [field,(Math.round(data.totals[field]*100)+cents)/100];
   }));
   return amountFields.some(field=>changes[field]!==data.totals[field])?calculateAmounts({...data.totals,...changes}):data.totals;
 },[data,rows,historical,includeFood,includeCleaning]);
 const editCell=(code:string,field:AmountField,value:number|null,raw:string)=>{
   const row=data?.rows.find(item=>item.code===code);
   if(row)autosave.edit(code,field,value,row[field],raw);
 };
 const editable=(key:keyof Row,row:Row)=>!historical&&!!data&&data.period.status!=="Closed"&&((key==="quota"&&data.permissions.canManageQuota)||(["confirmed","opportunity","noOrders"].includes(key)&&(data.permissions.isAdmin||!!row.mine)));
 const status=async(next:"Open"|"Closed")=>{
   const closing=next==="Closed";
   const explanation=closing?"Al cerrar el periodo, los importes quedarán en solo lectura.":"Al reabrir el periodo, las personas con permiso podrán editar los importes.";
   if(!ready||statusPending||cutoffError||autosave.dirty||!window.confirm(`${closing?"¿Cerrar":"¿Reabrir"} ${months[month-1]} de ${year}? ${explanation}`))return;
   const sequence=loadSequence.current;
   setStatusPending(true);setActionError("");setNotice("");
   try{
     const response=await fetch("/api/reports/sales-tracking/period/status",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({year,month,cutoffDate:cutoff,status:next,comparisonYear,portfolioDate:portfolioDate||null})});
     if(!response.ok)throw Error();
     if(sequence===loadSequence.current){setNotice(closing?"Periodo cerrado correctamente.":"Periodo reabierto correctamente.");load();}
   }catch{
     if(sequence===loadSequence.current)setActionError("No pudimos cambiar el estado del periodo. Vuelve a intentarlo.");
   }finally{setStatusPending(false);}
 };
 const movementDetail=(key:keyof Row,r:Row)=>{
   if(mode==="closed")return false;
   const position=["actualToDate","priorYearToDate","priorYearMonth"].indexOf(key);
   if(position<0)return false;
   const y=position===0?year:comparisonYear;
   const prefix=`${y}-${String(month).padStart(2,"0")}`;
   const last=monthEnd(y,month);
   const day=Math.min(Number(cutoff.slice(-2)),Number(last.slice(-2)));
   setMovements({from:`${prefix}-01`,to:position===2?last:`${prefix}-${String(day).padStart(2,"0")}`,column:r.code==="TOTAL"?undefined:r.code,title:r.code==="TOTAL"?"Total de ventas":r.name,amount:Number(r[key])});
   return true;
 };
 const detail=(r:Row)=>{setSelected(r);fetch(`/api/reports/sales-tracking/${encodeURIComponent(r.code)}/history`).then(x=>x.ok?x.json():[]).then(setAudit)};
 const exportExcel=()=>{if(!totals)return;const visible=rows.filter(r=>mode==="closed"||((includeFood||r.code!=="BRAND:ALIMENTOS")&&(includeCleaning||r.code!=="BRAND:LIMPIEZA"))),cols=[...visible,totals],all=[...entryMetrics,...calculatedMetrics],esc=(v:unknown)=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;"),matrix=[["Indicador",...cols.map(x=>x.name)],...all.map(([key,label,,type])=>[label,...cols.map(x=>type==="percent"?pct(x[key] as number|null):String(x[key]??0))])],html=`<html><meta charset="utf-8"><table border="1">${matrix.map((r,i)=>`<tr>${r.map(v=>`<${i?"td":"th"}>${esc(v)}</${i?"td":"th"}>`).join("")}</tr>`).join("")}</table></html>`,a=document.createElement("a");a.href=URL.createObjectURL(new Blob([html],{type:"application/vnd.ms-excel"}));a.download=`seguimiento-${year}-${String(month).padStart(2,"0")}.xls`;a.click();URL.revokeObjectURL(a.href)};
 const hintId=useId();
 const closedPeriod=ready&&data?.period.status==="Closed";
 const periodAction=ready&&data&&(closedPeriod?data.permissions.canReopen:data.permissions.canClose);
 return <section className="st-module">
  <div className="st-query">
    <header className="st-query-head">
      <div className="st-query-title">
        <span className="st-query-icon"><ChartNoAxesColumnIncreasing aria-hidden="true"/></span>
        <div><h2>Seguimiento de ventas mensual</h2><p>Consulta el avance mensual y compáralo con ventas históricas.</p></div>
      </div>
      <div className="st-query-actions">
        {data?.permissions.isAdmin&&<button type="button" onClick={()=>setGroupsOpen(true)}><Settings2 aria-hidden="true"/>Gestionar códigos de venta</button>}
        <button type="button" className="st-query-primary" aria-disabled={!ready||!!cutoffError}
          aria-describedby={!ready||cutoffError?`${hintId}-export`:undefined}
          onClick={()=>{if(ready&&!cutoffError)exportExcel();}}><Download aria-hidden="true"/>Exportar</button>
        {(!ready||cutoffError)&&<small id={`${hintId}-export`} className="st-query-export-note">
          {cutoffError?"Corrige la fecha de corte para exportar.":queryBusy?"Podrás exportar cuando termine la carga.":"Carga un resultado para exportar."}
        </small>}
      </div>
    </header>

    <div className="st-query-card st-query-filters">
      <div role="region" aria-labelledby={`${hintId}-period`}>
        <h3 id={`${hintId}-period`}><CalendarDays aria-hidden="true"/>Periodo de consulta</h3>
        <div className="st-query-fields st-query-period-fields">
          <label>Año<select value={year} onChange={event=>selectPeriod(Number(event.target.value),month)}>
            {Array.from({length:8},(_,i)=>now.getFullYear()+2-i).map(value=><option key={value}>{value}</option>)}
          </select></label>
          <label>Mes<select value={month} onChange={event=>selectPeriod(year,Number(event.target.value))}>
            {months.map((name,index)=><option value={index+1} key={name}>{name}</option>)}
          </select></label>
          {!historical&&<label>Fecha de corte<input type="date" value={cutoffDraft} min={firstDay} max={lastDay} required
            aria-invalid={!!cutoffError} aria-describedby={`${hintId}-cutoff`}
            onChange={event=>updateCutoff(event.target.value)}/></label>}
        </div>
        {!historical&&<div className={`st-query-hint${cutoffError?" st-query-invalid":""}`}>
          <p id={`${hintId}-cutoff`} role={cutoffError?"alert":undefined}>
            {cutoffError||"La fecha de corte indica hasta qué día del mes se incluyen las ventas."}
          </p>
          {cutoffError&&<button className="st-query-text-button" type="button" onClick={()=>{setCutoffDraft(cutoff);setCutoffError("");}}>
            Restablecer fecha anterior
          </button>}
        </div>}
        {historical&&<p className="st-query-hint">{selectedClosure
          ? `Corte guardado: ${new Date(`${selectedClosure.cutoff}T12:00:00`).toLocaleDateString("es-PE")}. Comparado con ${selectedClosure.comparisonYear}.`
          : "El corte se obtiene de la versión del cierre que selecciones."}</p>}
      </div>
      <div role="region" aria-labelledby={`${hintId}-compare`}>
        <h3 id={`${hintId}-compare`}><History aria-hidden="true"/>Comparación histórica</h3>
        <div className={`st-query-fields st-query-compare-fields${historical?" is-historical":""}`}>
          {!historical&&<label>Comparar con<select value={comparisonYear} onChange={event=>{setComparisonYear(Number(event.target.value));setNotice("");}}>
            {Array.from({length:15},(_,i)=>now.getFullYear()+1-i).map(value=><option key={value}>{value}</option>)}
          </select></label>}
          <label>Modo<select value={mode} aria-describedby={`${hintId}-mode`} onChange={event=>{
            if(event.target.value==="closed"&&!autosave.canLeave())return;
            setMode(event.target.value);setNotice("");setClosurePeriod("");setClosureError(false);
          }}>
            <option value="current">Cartera vigente</option><option value="original">Vendedor original</option><option value="closed">Cierre histórico</option>
          </select></label>
          {mode==="current"&&<label>Cartera al<input type="date" value={portfolioDate} aria-describedby={`${hintId}-mode`}
            onChange={event=>{setPortfolioDate(event.target.value);setNotice("");}}/></label>}
          {historical&&closurePeriod===periodKey&&closures.length>0&&<label>Versión del cierre
            <select value={closureId??""} onChange={event=>setClosureId(Number(event.target.value)||undefined)}>
              {closures.map(item=><option key={item.id} value={item.id}>V{item.version} · {item.cutoff} · {item.actor}</option>)}
            </select></label>}
        </div>
        <p className="st-query-hint" id={`${hintId}-mode`}>{historical
                ? "El cierre conserva los resultados, el corte y el año comparado que se guardaron en esa versión."
                : mode==="original"
                  ? "Las ventas históricas se muestran con el vendedor que las registró."
                  : "Las ventas históricas se muestran según la cartera elegida. Si dejas la fecha vacía, se usa la cartera de hoy."}</p>
      </div>
    </div>

    <div className="st-query-card st-query-summary">
      <h3><CalendarDays aria-hidden="true"/>{months[month-1]} de {year}</h3>
      {ready&&data?<>
        <span className={`st-query-badge ${closedPeriod?"is-closed":"is-open"}`}>
          {closedPeriod?<Lock aria-hidden="true"/>:<Unlock aria-hidden="true"/>}{closedPeriod?"Periodo cerrado":"Periodo abierto"}
        </span>
        <p>{closedPeriod
          ? "Los importes guardados están en solo lectura."
          : "Puedes ajustar los importes para los que tengas permiso."}</p>
        {periodAction&&<button type="button" aria-disabled={statusPending||!!cutoffError||autosave.dirty}
          aria-describedby={cutoffError?`${hintId}-cutoff`:autosave.dirty?`${hintId}-status-wait`:undefined}
          onClick={()=>void status(closedPeriod?"Open":"Closed")}>
          {statusPending?"Actualizando estado…":closedPeriod?"Reabrir periodo":"Cerrar periodo"}
        </button>}
        {periodAction&&autosave.dirty&&<small id={`${hintId}-status-wait`}>Resuelve los cambios pendientes antes de cambiar el estado.</small>}
      </>:<p>{queryBusy?"Consultando el estado del periodo…":"El estado estará disponible cuando se cargue un resultado."}</p>}
    </div>

    {!historical&&<div className="st-query-card st-query-categories" role="region" aria-labelledby={`${hintId}-areas`}>
      <h3 id={`${hintId}-areas`}><Layers3 aria-hidden="true"/>Incluir en el análisis</h3>
      <div className="st-query-switches">
        <label><input type="checkbox" role="switch" checked={includeFood} onChange={event=>setIncludeFood(event.target.checked)}
          aria-describedby={`${hintId}-area-help`}/><span className="st-query-track" aria-hidden="true"/><span>Alimentos</span></label>
        <label><input type="checkbox" role="switch" checked={includeCleaning} onChange={event=>setIncludeCleaning(event.target.checked)}
          aria-describedby={`${hintId}-area-help`}/><span className="st-query-track" aria-hidden="true"/><span>Limpieza</span></label>
      </div>
      <p id={`${hintId}-area-help`}>Al desactivar una categoría, su columna sigue visible y sus importes se excluyen de los totales y reportes. Alimentos incluye Menaje.</p>
    </div>}
    {notice&&<p className="st-query-feedback is-success" role="status">{notice}</p>}
    {actionError&&<div className="st-query-feedback is-error" role="alert">
      <AlertCircle aria-hidden="true"/><span>{actionError}</span>
      <button type="button" onClick={()=>setActionError("")}>Descartar aviso</button>
    </div>}
    {(error||closureError)&&<div className="st-query-feedback is-error" role="alert">
      <AlertCircle aria-hidden="true"/>
      <span>{closureError?"No pudimos cargar las versiones del cierre. Vuelve a intentarlo.":error}</span>
      <button type="button" onClick={()=>{if(closureError){setClosureError(false);setClosureRetry(value=>value+1);}else load();}}>Reintentar</button>
    </div>}
  </div>
  {ready&&!!data?.issues?.unassignedCodes&&<div className="st-alert warning"><AlertCircle/>Hay {data.issues.unassignedCodes} código(s) sin asociación por S/ {money(data.issues.unassignedAmount)}: {data.issues.codes||"revisar configuración"}. El importe permanece íntegro y requiere asociación administrativa.{data.permissions.isAdmin&&<button onClick={()=>setGroupsOpen(true)}>Revisar códigos</button>}</div>}
  {ready&&data?.permissions.isAdmin&&!!data.issues?.unclassifiedNonzeroCount&&<p className="st-alert warning" role="status"><AlertCircle/>Hay {data.issues.unclassifiedNonzeroCount} movimiento(s) sin clasificar con importe en el periodo o en el comparativo. Revísalos en Configuración → Histórico de ventas. Sus importes están incluidos en el total.</p>}
  {movements&&mode!=="closed"&&<CommercialSalesDetail {...movements} cutoff={movements.to}
    layoutVersion={data?.layoutVersion} close={()=>setMovements(undefined)}
    portfolioDate={portfolioDate} original={mode==="original"} includeFood={includeFood} includeCleaning={includeCleaning}/>}
  {queryBusy?<div className="st-state" role="status"><RefreshCw aria-hidden="true" className="spin"/>Cargando seguimiento mensual…</div>
    : historical&&closurePeriod===periodKey&&!closures.length?<div className="st-state" role="status">No hay cierres guardados para este periodo. Selecciona otro mes o cambia el modo de comparación.</div>
    : !ready||!data||!totals?null
    : !rows.length?<div className="st-state" role="status">No hay vendedores o canales disponibles para este perfil.</div>:<>
   <Matrix title="Seguimiento operativo" metrics={entryMetrics} rows={rows} total={totals} editable={editable} autosave={autosave} edit={editCell} detail={detail} includeFood={mode==="closed"||includeFood} includeCleaning={mode==="closed"||includeCleaning}/>
   <Matrix title="Indicadores calculados automáticamente" metrics={calculatedMetrics} rows={rows} total={totals} editable={()=>false} detail={detail} movementDetail={mode==="closed"?undefined:movementDetail} includeFood={mode==="closed"||includeFood} includeCleaning={mode==="closed"||includeCleaning}/>
   <div className="st-bottom"><article><h3><Info/>Reglas del cálculo</h3><ul><li>Cuota: ingresada por Comercial.</li><li>Confirmado, oportunidad y sin pedidos: ingresados por el vendedor.</li><li>Proyectado = confirmado + oportunidad − sin pedidos.</li><li>Los indicadores se calculan según el mes y la fecha de corte.</li></ul></article><article className="st-summary"><h3><Layers3/>Resumen operativo del mes</h3><div><span><CalendarDays/> {months[month-1]} {year}<b>S/ {money(totals.actualToDate)}</b></span><span><Target/>Alcance de cuota<b>{pct(totals.reachVsQuota)}</b></span><span><ChartNoAxesColumnIncreasing/>Proyectado vs. año anterior<b className={Number(totals.projectedVsPriorYear)>=0?"positive":"negative"}>{pct(totals.projectedVsPriorYear)}</b></span></div></article></div>
  </>}
  {selected&&<div className="st-overlay" onMouseDown={e=>e.target===e.currentTarget&&setSelected(null)}><aside><header><div><span>{selected.code}</span><h2>{selected.name}</h2><p>{months[month-1]} {year} · detalle individual</p></div><button onClick={()=>setSelected(null)}><X/></button></header><div className="st-detail-kpis"><div><span>Cuota</span><b>S/ {money(selected.quota)}</b></div><div><span>Venta real</span><b>S/ {money(selected.actualToDate)}</b></div><div><span>Proyectado</span><b>S/ {money(selected.projected)}</b></div><div><span>Alcance</span><b>{pct(selected.reachVsQuota)}</b></div></div>{mode!=="closed"&&<div className="portfolio-toolbar">{[["Avance",year,cutoff],["Comparativo al corte",comparisonYear,`${comparisonYear}-${String(month).padStart(2,"0")}-${String(Math.min(Number(cutoff.slice(-2)),Number(monthEnd(comparisonYear,month).slice(-2)))).padStart(2,"0")}`],["Comparativo mensual",comparisonYear,monthEnd(comparisonYear,month)]].map(([label,y,end])=><button key={label} onClick={()=>{setMovements({from:`${y}-${String(month).padStart(2,"0")}-01`,to:String(end),column:selected.code,title:selected.name,amount:label==="Avance"?selected.actualToDate:label==="Comparativo al corte"?selected.priorYearToDate:selected.priorYearMonth});setSelected(null);}}>{label}</button>)}</div>}<h3><History/>Historial de actualizaciones</h3><div className="st-audit">{audit.length?audit.map((a,i)=><div key={i}><i/><p><b>{a.action==="Updated"?"Importes actualizados":a.action}</b><span>{a.actor} · {new Date(a.createdAt).toLocaleString("es-PE")}</span><small>Corte {new Date(a.cutoffDate).toLocaleDateString("es-PE")} · Confirmado S/ {money(a.confirmed||0)} · Oportunidad S/ {money(a.opportunity||0)}</small></p></div>):<p>Sin actualizaciones registradas.</p>}</div></aside></div>}
  {groupsOpen&&<SalesCodeConfiguration close={()=>setGroupsOpen(false)} saved={()=>{setGroupsOpen(false);load()}}/>}
 </section>
}

function Matrix({title,metrics,rows,total,editable,edit,autosave,detail,movementDetail,includeFood,includeCleaning}:{
 title:string;metrics:Metric[];rows:Row[];total:Row;editable:(k:keyof Row,r:Row)=>boolean;
 edit?:(code:string,field:AmountField,value:number|null,raw:string)=>void;
 autosave?:ReturnType<typeof useSalesTrackingAutosave>;detail:(r:Row)=>void;
 movementDetail?:(key:keyof Row,r:Row)=>boolean;includeFood:boolean;includeCleaning:boolean;
}){
 const excluded=(row:Row)=>row.code==="BRAND:ALIMENTOS"&&!includeFood||row.code==="BRAND:LIMPIEZA"&&!includeCleaning;
 const columnIcon=(row:Row)=>row.issue?<Hourglass/>:row.system?<Layers3/>:row.division==="Retail"?<UsersRound/>:<UserRound/>;
 const density=rows.length>11?" is-ultra-dense":rows.length>7?" is-dense":"";
 const movement=(key:keyof Row)=>["actualToDate","priorYearToDate","priorYearMonth"].includes(key);
 const cellClass=(row:Row)=>`${row.issue?"issue ":""}${row.mine?"mine ":""}${excluded(row)?"excluded":""}`;
 const text=(value:number|null,type:Metric[3])=>type==="percent"?pct(value):money(value||0);
 const tone=(value:number|null,type:Metric[3])=>type==="percent"&&value!==null?(value>=0?"positive":"negative"):"";

 return <article className={`st-matrix${density}${autosave?" st-matrix-operational":""}`}>
   <header className="st-matrix-heading">
     <h3><ChartNoAxesColumnIncreasing/>{title}</h3>
     {autosave&&(autosave.dirty||rows.some(row=>!row.issue&&amountFields.some(field=>editable(field,row))))&&<div className={`st-save-state is-${autosave.state}`}>
       <span role="status">
         {autosave.state==="saving"?"Guardando cambios…":autosave.state==="pending"?"Cambios pendientes"
           :autosave.state==="error"?"Error al guardar":"Todos los cambios guardados"}
       </span>
       {autosave.error?<><small>{autosave.error}</small><button type="button" onClick={autosave.retry}>Reintentar</button></>
         :autosave.state==="error"?<small>El importe cambió en otra edición. Elige qué valor conservar en la celda indicada.</small>:null}
     </div>}
   </header>
   <DragViewport>
     <table>
       <colgroup><col className="st-concept-col"/>{rows.map(row=><col key={row.code}/>)}<col className="st-total-col"/></colgroup>
       <thead><tr><th>Concepto</th>{rows.map(row=>
         <th data-mine={row.mine||undefined} className={cellClass(row)} key={row.code}>
           <button onClick={()=>detail(row)} title={`${row.name} · ${row.division}`}>
             <i>{columnIcon(row)}</i><span>{row.name}{row.mine&&<small>Mi seguimiento</small>}</span>
           </button>
         </th>)}
         <th>TOTAL</th>
       </tr></thead>
       <tbody>{metrics.map(([key,label,description,type,icon])=><tr key={key} className={key}>
         <th><i>{icon}</i><span>{label}<small>{description}</small></span></th>
         {rows.map(row=>{
           const value=row[key] as number|null;
           return <td className={cellClass(row)} key={row.code}>
             {edit&&autosave&&isAmountField(key)&&editable(key,row)&&!row.issue
               ? <SalesTrackingAmountInput label={`${label} · ${row.name}`} value={value??0}
                   conflict={autosave.conflict(row.code,key)} invalidText={autosave.invalidText(row.code,key)}
                   onChange={(amount,raw)=>edit(row.code,key,amount,raw)}
                   onResolve={keep=>autosave.resolve(row.code,key,keep)}/>
               : movementDetail&&!excluded(row)&&movement(key)
                 ? <button className="st-movement-link" onClick={()=>movementDetail(key,row)}>{text(value,type)}</button>
                 : <span className={tone(value,type)}>{text(value,type)}</span>}
           </td>;
         })}
         <td>{movementDetail&&movement(key)
           ? <button className="st-movement-link" onClick={()=>movementDetail(key,total)}>{text(total[key] as number|null,type)}</button>
           : <strong className={tone(total[key] as number|null,type)}>{text(total[key] as number|null,type)}</strong>}
         </td>
       </tr>)}</tbody>
     </table>
   </DragViewport>
 </article>;
}

function DragViewport({children}:{children:ReactNode}){const ref=useRef<HTMLDivElement>(null),drag=useRef({active:false,moved:false,x:0,left:0}),[active,setActive]=useState(false);const stop=(e:React.PointerEvent<HTMLDivElement>)=>{if(!drag.current.active)return;drag.current.active=false;setActive(false);try{e.currentTarget.releasePointerCapture(e.pointerId)}catch{}};return <div ref={ref} className={`st-drag-viewport${active?" is-dragging":""}`} onPointerDown={e=>{if(e.pointerType!=="mouse"||e.button!==0||(e.target as HTMLElement).closest("input,button,select,a"))return;drag.current={active:true,moved:false,x:e.clientX,left:e.currentTarget.scrollLeft};e.currentTarget.setPointerCapture(e.pointerId);setActive(true)}} onPointerMove={e=>{if(!drag.current.active)return;const delta=e.clientX-drag.current.x;if(Math.abs(delta)>3)drag.current.moved=true;if(drag.current.moved){e.preventDefault();e.currentTarget.scrollLeft=drag.current.left-delta}}} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={()=>{drag.current.active=false;setActive(false)}}>{children}</div>}
