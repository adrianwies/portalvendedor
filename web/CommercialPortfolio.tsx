import { useEffect, useState } from "react";
import { useRef } from "react";
import { ArrowLeftRight, ChevronDown, Download, Filter, Search, TriangleAlert, Upload, UserRound, Users } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { SearchCombobox } from "./SearchCombobox";
import { showToast } from "./Toast";
import "./commercial-portfolio.css";

type Client={id:number;code:string;name:string;ruc?:string;sellerUserId:number|null;seller:string|null;sellerActive?:boolean;hasExplicitAssignment:boolean;historical?:number;netSales?:number};
type Seller={id:number;name:string;active:boolean;clients:number;historical:number};
type Move={clientId:number;code:string;name:string;previousUserId:number|null;sellerUserId:number|null;previousHasAssignment:boolean};
type Impact={seller:string;previous:number;kept:number;gained:number;lost:number;newCount:number;before:number;after:number};
type Preview={rows:Impact[];totalBefore:number;totalAfter:number};
type Operation={id:number;effectiveDate:string;recordedAt:string;reason:string;actor:string;clients:number;status:string;reversesId:number|null;origin:string;destination:string};
type Rights={read:boolean;transfer:boolean;import:boolean;confirm:boolean;reverse:boolean};
type ImportIssue={clientCode:string;sellerCode:string;message:string};
type PortfolioPage={clients:Client[];sellers:Seller[];total:number;summary:{clients:number;unassigned:number;transfers:number}};
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Lima"});
const yearStart=()=>{const date=new Date(today()+"T12:00:00Z");date.setUTCFullYear(date.getUTCFullYear()-1);date.setUTCDate(date.getUTCDate()+1);return date.toISOString().slice(0,10);};
const amount=new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN"});
const post=(data:unknown):RequestInit=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
async function api<T>(path:string,init?:RequestInit):Promise<T>{
  let response:Response;
  try {
    response=await fetch("/api/commercial-portfolio"+path,init);
  } catch(error) {
    if(init?.signal?.aborted)throw error;
    throw Error("No pudimos conectar con Airy. Inténtalo de nuevo.");
  }
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(result?.message??"No se pudo completar la consulta.");
  return result;
}

export function CommercialPortfolio({initialSeller}:{initialSeller?:number}){
  const [rights,setRights]=useState<Rights>();
  const [date,setDate]=useState(today),[effective,setEffective]=useState(today),[from,setFrom]=useState(yearStart),[to,setTo]=useState(today);
  const [seller,setSeller]=useState(initialSeller??0),[search,setSearch]=useState(""),[unassigned,setUnassigned]=useState(false),[page,setPage]=useState(1);
  const [data,setData]=useState<PortfolioPage>(),[revision,refresh]=useState(0),[loading,setLoading]=useState(true);
  const [step,setStep]=useState(initialSeller?1:0),[people,setPeople]=useState<Record<number,Client>>({}),[targets,setTargets]=useState<Record<number,number>>({});
  const [tab,setTab]=useState<"portfolio"|"scheduled"|"history">("portfolio");
  const [mode,setMode]=useState<"split"|"one"|"many"|"excel">("split");
  const [filtersOpen,setFiltersOpen]=useState(false),[quickTarget,setQuickTarget]=useState<number>();
  const [groupIds,setGroupIds]=useState<number[]>([]);
  const menu=useRef<HTMLDetailsElement>(null);
  const previousSelection=useRef<Record<number,Client>|undefined>(undefined);
  const [bulk,setBulk]=useState<number>(),[reason,setReason]=useState(""),[preview,setPreview]=useState<Preview>(),[confirmed,setConfirmed]=useState(false);
  const [issues,setIssues]=useState<ImportIssue[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const operationInFlight=useRef(false);
  const [operations,setOperations]=useState<Operation[]>(),[operation,setOperation]=useState<Operation>(),[opPage,setOpPage]=useState(1);
  const [details,setDetails]=useState<{code:string;name:string;previous:string|null;next:string|null}[]>([]);
  const [reverseReason,setReverseReason]=useState(""),[reverseConfirm,setReverseConfirm]=useState(false);
  const selected=Object.values(people);
  const quick=mode==="one"||mode==="many";
  const sellers=data?.sellers??[];
  const sellerName=(id:number|null)=>sellers.find(person=>person.id===id)?.name??"Sin asignación";
  const moves:Move[]=selected.flatMap(c=>{
    const target=quick?quickTarget:targets[c.id];
    return target===undefined||(target||null)===c.sellerUserId?[]:[{
      clientId:c.id,code:c.code,name:c.name,previousUserId:c.sellerUserId,sellerUserId:target||null,previousHasAssignment:c.hasExplicitAssignment,
    }];
  });
  const validPeriod=!!from&&!!to&&from<=to;
  const filterDate=step===1&&!quick&&mode!=="excel"?effective:date;
  const showSeller=seller===0;
  const payload={effectiveDate:effective,from,cutoff:to,reason,changes:moves};

  useEffect(()=>{api<Rights>("/access").then(setRights).catch(e=>setError(e.message));},[]);
  useEffect(()=>{
    if(!rights?.read||!filterDate||!validPeriod)return;
    const controller=new AbortController();
    setLoading(true);
    const params=new URLSearchParams({date:filterDate,search,unassigned:String(unassigned),page:String(page),from,to,sellerSales:String(filtersOpen)});
    if(seller)params.set("seller",String(seller));
    const timer=window.setTimeout(()=>{
      api<PortfolioPage>("/clients?"+params,{signal:controller.signal}).then(result=>{
        if(controller.signal.aborted)return;
        setData(result);
      }).catch(e=>{if(!controller.signal.aborted)setError(e.message);})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    },search?300:0);
    return()=>{clearTimeout(timer);controller.abort();};
  },[rights?.read,filterDate,search,unassigned,seller,page,revision,from,to,validPeriod,filtersOpen]);
  useEffect(()=>{setPreview(undefined);setConfirmed(false);},[people,targets,effective,from,to,quickTarget]);
  const run=async(action:()=>Promise<void>)=>{
    if(operationInFlight.current)return;
    operationInFlight.current=true;
    setBusy(true);setError("");
    try{await action();}catch(e){setError((e as Error).message);}finally{operationInFlight.current=false;setBusy(false);}
  };
  function select(client:Client,enabled:boolean){
    setPeople(current=>{
      const next={...current};
      if(enabled)next[client.id]=client;else delete next[client.id];
      return next;
    });
  }
  function start(next:typeof mode,client?:Client){
    if(menu.current?.open){
      menu.current.querySelector("summary")?.focus({preventScroll:true});
      menu.current.open=false;
    }
    if(!step)previousSelection.current=people;
    if(next==="one")setPeople(client?{[client.id]:client}:{});
    if(next==="excel")setPeople({});
    setMode(next);setEffective(today());setTargets({});setQuickTarget(undefined);setGroupIds([]);
    setBulk(undefined);setReason("");setIssues([]);setPreview(undefined);setConfirmed(false);setError("");setStep(1);
  }
  function close(){
    if(busy)return;
    if(!quick&&selected.length&&!window.confirm("¿Cerrar el asistente y descartar la selección?"))return;
    if(quick&&previousSelection.current)setPeople(previousSelection.current);
    setTargets({});setIssues([]);setPreview(undefined);setError("");setStep(0);
  }
  const importDistribution=(file:File)=>run(async()=>{
    const form=new FormData();form.append("file",file);
    const result=await api<{changes:Move[];errors:ImportIssue[];unchanged:number}>("/read-distribution?effectiveDate="+effective,{method:"POST",body:form});
    setIssues(result.errors);
    setPeople(Object.fromEntries(result.changes.map(m=>[m.clientId,{id:m.clientId,code:m.code,name:m.name,sellerUserId:m.previousUserId,seller:null,hasExplicitAssignment:m.previousHasAssignment}])));
    setTargets(Object.fromEntries(result.changes.map(m=>[m.clientId,m.sellerUserId??0])));
    if(result.changes.length||result.errors.length)setStep(2);
    else showToast("El archivo no contiene cambios de cartera.","info");
  });
  const filters=(actions=false)=><div className="portfolio-toolbar portfolio-controls">
    <SearchCombobox label="Vendedor" placeholder="Todos los vendedores" empty="No encontramos vendedores" value={unassigned?-1:seller}
      options={[{id:0,label:"Todos los vendedores"},{id:-1,label:"Sin asignar"},...sellers.map(s=>({id:s.id,label:s.name+(s.active?"":" · Inactivo")}))]}
      onChange={id=>{setSeller(id===-1?0:id);setUnassigned(id===-1);setPage(1)}}/>
    <label className="portfolio-search"><Search aria-hidden="true"/><input aria-label="Buscar cliente o vendedor" placeholder="Buscar por código, RUC o razón social" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label>
    {actions&&<><button type="button" className="secondary" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(value=>!value)}><Filter/>Filtros</button>
      {rights?.transfer&&<details className="portfolio-actions" ref={menu}
        onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))event.currentTarget.open=false;}}
        onKeyDown={event=>{if(event.key==="Escape"&&menu.current){menu.current.open=false;menu.current.querySelector("summary")?.focus();}}}>
        <summary><ArrowLeftRight/>Asignar / Transferir<ChevronDown/></summary>
        <div>
          <button type="button" onClick={()=>start("one",selected.length===1?selected[0]:undefined)}><UserRound/>Un cliente</button>
          <button type="button" disabled={selected.length<2} onClick={()=>start("many")}><Users/>Varios clientes</button>
          <button type="button" onClick={()=>start("split")}><ArrowLeftRight/>Repartir cartera</button>
          {rights.import&&<button type="button" onClick={()=>start("excel")}><Upload/>Importar desde Excel</button>}
        </div>
      </details>}
    </>}
  </div>;
  const table=(selectable:boolean,rowActions=false)=><>
    <div className="portfolio-table portfolio-client-table" aria-busy={loading}>
      <table><thead><tr>{selectable&&<th><input type="checkbox" aria-label="Seleccionar clientes de esta página"
        disabled={loading||!data?.clients.length} checked={!!data?.clients.length&&data.clients.every(c=>people[c.id])}
        onChange={e=>data?.clients.forEach(c=>select(c,e.target.checked))}/></th>}<th>Código</th><th>RUC</th><th>Razón social</th>{showSeller&&<th>Vendedor actual</th>}<th className="portfolio-money">Venta neta ({from===yearStart()&&to===today()?"últ. 12 meses":"periodo"})</th>{rowActions&&rights?.transfer&&<th>Acciones</th>}</tr></thead>
      <tbody>{data?.clients.map(c=><tr key={c.id} className={people[c.id]?"portfolio-selected":undefined}>
        {selectable&&<td><input aria-label={"Seleccionar "+c.code} type="checkbox" checked={!!people[c.id]} disabled={loading} onChange={e=>select(c,e.target.checked)}/></td>}
        <td data-label="Código"><strong>{c.code}</strong></td><td data-label="RUC">{c.ruc}</td><td data-label="Cliente">{c.name}</td>
        {showSeller&&<td data-label="Vendedor">{c.seller??"Sin asignación"}{c.seller&&!c.sellerActive&&<small> · Inactivo</small>}</td>}
        <td data-label="Venta neta" className="portfolio-money">{amount.format(c.netSales??c.historical??0)}</td>
        {rowActions&&rights?.transfer&&<td><button type="button" className="secondary" disabled={loading} aria-label={(c.sellerUserId?"Transferir ":"Asignar ")+c.code} onClick={()=>start("one",c)}>{c.sellerUserId?"Transferir":"Asignar"}</button></td>}
      </tr>)}</tbody></table>
      {!data?.clients.length&&<p role="status">{loading?"Consultando cartera…":"No encontramos clientes para estos filtros."}</p>}
    </div>
    <div className="portfolio-toolbar portfolio-pagination">
      <span>Página {page} · {data?.total??0} clientes</span>
      <button type="button" className="secondary" disabled={page===1||loading} onClick={()=>setPage(page-1)}>Anterior</button>
      <button type="button" className="secondary" disabled={loading||page*50>=(data?.total??0)} onClick={()=>setPage(page+1)}>Siguiente</button>
    </div>
  </>;
  const sellerOptions=[{id:0,label:"Dejar sin asignar"},...sellers.filter(s=>s.active).map(s=>({id:s.id,label:s.name}))];
  const affected=[...new Set(moves.flatMap(m=>[m.previousUserId,m.sellerUserId]))];
  const apply=()=>run(async()=>{
    await api("/operations",post({...payload,confirmed:true}));
    setPeople({});setTargets({});setBulk(undefined);setIssues([]);setPreview(undefined);setStep(0);setPage(1);
    refresh(v=>v+1);showToast("Redistribución registrada.","success");
  });
  const operationPath=(index:number,view=tab)=>"/operations?page="+index+"&scheduled="+(view==="scheduled");
  const loadOperations=(index:number,view=tab)=>run(async()=>{setOperations(await api(operationPath(index,view)));setOpPage(index)});

  return <section className="commercial-portfolio portfolio-workspace">
    {error&&!step&&!operation&&<p role="alert" className="portfolio-alert">{error}</p>}
    <dl className="portfolio-metrics">
      <div><span className="portfolio-icon"><Users/></span><dt>Clientes totales</dt><dd>{data?.summary.clients??"—"}</dd></div>
      <div><span className="portfolio-icon"><UserRound/></span><dt>Con vendedor</dt><dd>{data?data.summary.clients-data.summary.unassigned:"—"}</dd></div>
      <div><span className="portfolio-icon"><TriangleAlert/></span><dt>Sin asignar</dt><dd>{data?.summary.unassigned??"—"}</dd></div>
      <div><span className="portfolio-icon"><ArrowLeftRight/></span><dt>Transferencias (30 días)</dt><dd>{data?.summary.transfers??"—"}</dd></div>
    </dl>
    <nav className="portfolio-tabs" aria-label="Distribución de clientes">{([["portfolio","Cartera por vendedor"],["scheduled","Transferencias"],["history","Historial"]] as const).map(([key,label])=>
      <button key={key} type="button" aria-current={tab===key?"page":undefined} disabled={busy} onClick={()=>{if(tab===key)return;setTab(key);setError("");if(key!=="portfolio"){setOperations(undefined);void loadOperations(1,key);}}}>{label}</button>
    )}</nav>
    {tab==="portfolio"&&<>
    {filters(true)}
    {filtersOpen&&<div className="portfolio-toolbar portfolio-secondary-filters"><label>Cartera al<input type="date" value={date} onChange={e=>{setDate(e.target.value);setPage(1)}}/></label>
      <label>Ventas desde<input type="date" value={from} max={to} onChange={e=>{setFrom(e.target.value);setPage(1)}}/></label>
      <label>Ventas hasta<input type="date" value={to} min={from} onChange={e=>{setTo(e.target.value);setPage(1)}}/></label>
    </div>}
    {!validPeriod&&<p className="portfolio-alert" role="alert">Selecciona un inicio y un fin de periodo válidos.</p>}
    <h3 className="portfolio-list-heading">{unassigned?"Clientes sin asignar":seller?"Clientes de "+sellerName(seller):"Todos los clientes"} <small>({data?.total??"—"})</small></h3>
    {table(!!rights?.transfer,true)}
    {rights?.transfer&&selected.length>0&&<div className="portfolio-selection"><span role="status">{selected.length} {selected.length===1?"cliente seleccionado":"clientes seleccionados"}</span>
      <button type="button" className="secondary" onClick={()=>setPeople({})}>Limpiar selección</button>
      <button type="button" onClick={()=>start(selected.length===1?"one":"many",selected[0])}><ArrowLeftRight/>Transferir a otro vendedor</button>
    </div>}
    {filtersOpen&&<details className="portfolio-seller-summary"><summary>Resumen por vendedor</summary>
      <div className="portfolio-table"><table><thead><tr><th>Vendedor</th><th>Estado</th><th>Clientes</th><th>Venta histórica</th></tr></thead>
      <tbody>{sellers.map(s=><tr key={s.id}><td data-label="Vendedor"><button type="button" className="secondary" onClick={()=>{setSeller(s.id);setUnassigned(false);setPage(1)}}>{s.name}</button></td>
        <td data-label="Estado">{s.active?"Activo":"Inactivo"}</td><td data-label="Clientes">{s.clients}</td><td data-label="Venta histórica" className="portfolio-money">{amount.format(s.historical)}</td></tr>)}</tbody></table></div>
    </details>}
    </>}
    {tab!=="portfolio"&&!operations&&busy&&<p role="status">Consultando operaciones…</p>}
    {tab!=="portfolio"&&operations&&<><div className="portfolio-table"><table><thead><tr><th>Fecha de vigencia</th><th>Origen</th><th>Destino</th><th>Clientes</th><th>Responsable</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
      {operations.map(o=><tr key={o.id}><td data-label="Vigencia">{o.effectiveDate}</td><td data-label="Origen">{o.origin}</td><td data-label="Destino">{o.destination}</td>
        <td data-label="Clientes">{o.clients}</td><td data-label="Responsable">{o.actor}</td><td data-label="Estado"><span className="portfolio-status">{o.status}</span></td>
        <td><button type="button" className="secondary" disabled={busy} onClick={()=>void run(async()=>{setDetails(await api("/operations/"+o.id));setReverseReason("");setReverseConfirm(false);setOperation(o);})}>Ver detalle</button></td>
      </tr>)}
    </tbody></table>{!operations.length&&<p role="status">{tab==="scheduled"?"No hay transferencias programadas.":"Todavía no hay operaciones aplicadas."}</p>}</div><div className="portfolio-toolbar portfolio-pagination"><span>Página {opPage}</span><button className="secondary" disabled={opPage===1||busy} onClick={()=>void loadOperations(opPage-1)}>Anterior</button><button className="secondary" disabled={operations.length<50||busy} onClick={()=>void loadOperations(opPage+1)}>Siguiente</button></div></>}
    {step>0&&rights?.transfer&&<CommercialMovementDialog
      title={mode==="one"?(selected.length?"Transferir cliente":"Seleccionar cliente"):mode==="many"?"Transferir clientes":mode==="excel"?"Importar desde Excel":"Redistribuir cartera"}
      period={quick?"":mode==="excel"?"Revisa los cambios del archivo antes de aplicarlos.":"Las asignaciones se aplican en la fecha de vigencia."}
      close={close} className={quick&&selected.length?"portfolio-dialog portfolio-quick":"portfolio-dialog"}>
      {quick?<><div className="portfolio-dialog-body">
        {error&&<p role="alert" className="portfolio-alert">{error}</p>}
        {!selected.length?<>{filters()}{table(false,true)}</>:<>
          <div className="portfolio-quick-summary"><strong>{mode==="one"?selected[0].name:selected.length+" clientes seleccionados"}</strong>
            <span>{mode==="one"?selected[0].code+" · Vendedor actual: "+sellerName(selected[0].sellerUserId):"Transferencia a un mismo vendedor"}</span>
          </div>
          <div className="portfolio-quick-fields">
            <SearchCombobox label="Nuevo vendedor" placeholder="Selecciona un vendedor" empty="No encontramos vendedores"
              options={sellerOptions.filter(s=>s.id!==0&&!selected.some(c=>c.sellerUserId===s.id))} value={quickTarget}
              disabled={busy} onChange={setQuickTarget}/>
            <label>Fecha de vigencia<input type="date" value={effective} disabled={busy} aria-describedby="portfolio-effective-help" onChange={e=>setEffective(e.target.value)}/>
              <small id="portfolio-effective-help">El nuevo vendedor asume la cartera desde este día.</small></label>
          </div>
          {preview&&<section aria-label="Impacto comercial" className="portfolio-impact">
            <strong>Impacto comercial</strong>
            <div className="portfolio-table"><table><thead><tr><th>Vendedor</th><th>Gana</th><th>Pierde</th><th>Conserva</th><th>Variación neta</th></tr></thead>
              <tbody>{preview.rows.filter(r=>r.gained||r.lost||r.before!==r.after).map(r=><tr key={r.seller}><td data-label="Vendedor">{r.seller}</td><td data-label="Gana">{r.gained}</td><td data-label="Pierde">{r.lost}</td><td data-label="Conserva">{r.kept}</td><td data-label="Variación neta" className="portfolio-money">{amount.format(r.after-r.before)}</td></tr>)}</tbody>
            </table></div>
            <small>{preview.totalBefore===preview.totalAfter?"La venta neta total se conserva.":"La venta neta total no coincide."}</small>
          </section>}
        </>}
      </div><footer className="portfolio-dialog-footer"><span role="status">{busy?"Procesando…":""}</span>
        <button type="button" className="secondary" disabled={busy} onClick={close}>Cancelar</button>
        {!!selected.length&&(preview?rights.confirm&&<button type="button" disabled={busy||preview.totalBefore!==preview.totalAfter} onClick={()=>void apply()}>Confirmar transferencia</button>:
          <button type="button" disabled={busy||!effective||!validPeriod||moves.length!==selected.length} onClick={()=>void run(async()=>setPreview(await api("/preview",post(payload))))}>Ver impacto</button>)}
      </footer></>:<>
      {mode!=="excel"&&
      <nav className="portfolio-steps" aria-label="Pasos de redistribución">{["Seleccionar clientes","Asignar responsables","Revisar y confirmar"].map((label,i)=><span key={label} aria-current={step===i+1?"step":undefined}><b>{i+1}</b>{label}</span>)}</nav>
      }
      <div className="portfolio-dialog-body">
        {error&&<p role="alert" className="portfolio-alert">{error}</p>}
        {step===1&&<>
          <div className="portfolio-toolbar">
            <label>Fecha de vigencia<input type="date" value={effective} disabled={busy} aria-describedby="portfolio-effective-help" onChange={e=>{setEffective(e.target.value);setPage(1)}}/>
              <small id="portfolio-effective-help">El cambio se aplica desde este día.</small></label>
            {selected.length>0&&<button className="secondary" onClick={()=>{setPeople({});setTargets({})}}>Limpiar selección</button>}
            {mode==="excel"&&rights.import&&<><a className="portfolio-link" href={"/api/commercial-portfolio/template?effectiveDate="+effective}><Download/>Descargar plantilla</a>
              <label className="portfolio-file"><Upload/>Leer Excel<input type="file" accept=".xls,.xlsx" disabled={busy||!effective} onChange={e=>{const file=e.target.files?.[0];if(file)void importDistribution(file);e.target.value=""}}/></label></>}
          </div>
          {mode!=="excel"&&<>{filters()}{table(true)}</>}
        </>}
        {step===2&&<>
          {!!issues.length&&<div className="portfolio-alert" role="alert"><b>Corrige las filas del Excel antes de continuar.</b><ul>{issues.map(issue=><li key={issue.clientCode}>{issue.clientCode} · {issue.message}</li>)}</ul></div>}
          {mode!=="excel"&&<div className="portfolio-toolbar"><SearchCombobox label="Nuevo responsable para la selección" value={bulk} placeholder="Selecciona un vendedor" empty="No encontramos vendedores" options={sellerOptions} onChange={setBulk}/>
            <button type="button" disabled={bulk===undefined||!groupIds.length||selected.some(c=>groupIds.includes(c.id)&&c.sellerUserId===(bulk||null))} onClick={()=>setTargets(current=>({...current,...Object.fromEntries(groupIds.map(id=>[id,bulk!]))}))}>Asignar al grupo ({groupIds.length})</button>
          </div>}
          <div className="portfolio-table"><table><thead><tr>{mode!=="excel"&&<th><input type="checkbox" aria-label="Seleccionar todo el grupo" checked={!!selected.length&&groupIds.length===selected.length} onChange={e=>setGroupIds(e.target.checked?selected.map(c=>c.id):[])}/></th>}<th>Cliente</th><th>Vendedor actual</th><th>Nuevo vendedor</th>{mode!=="excel"&&<th>Venta neta</th>}</tr></thead><tbody>
            {selected.map(c=><tr key={c.id}>{mode!=="excel"&&<td><input type="checkbox" aria-label={"Agregar "+c.code+" al grupo"} checked={groupIds.includes(c.id)} onChange={e=>setGroupIds(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/></td>}<td data-label="Cliente"><strong>{c.code}</strong> · {c.name}</td><td data-label="Actual">{sellerName(c.sellerUserId)}</td>
              <td><SearchCombobox label={"Nuevo responsable de "+c.code} placeholder="Selecciona un vendedor" empty="No encontramos vendedores" options={sellerOptions.filter(option=>(option.id||null)!==c.sellerUserId)} value={targets[c.id]} onChange={id=>setTargets(map=>({...map,[c.id]:id}))}/></td>
              {mode!=="excel"&&<td data-label="Venta neta" className="portfolio-money">{amount.format(c.netSales??c.historical??0)}</td>}</tr>)}
          </tbody></table></div>
          {!!affected.length&&<div className="portfolio-table"><table><thead><tr><th>Vendedor</th><th>Recibe</th><th>Pierde</th><th>Conserva</th></tr></thead><tbody>{affected.map(id=>{
            const gain=moves.filter(m=>m.sellerUserId===id).length,loss=moves.filter(m=>m.previousUserId===id).length;
            const baseline=sellers.find(s=>s.id===id)?.clients;
            return <tr key={id??0}><td data-label="Vendedor">{sellerName(id)}</td><td data-label="Recibe">{gain}</td><td data-label="Pierde">{loss}</td><td data-label="Conserva">{baseline===undefined?"—":baseline-loss}</td></tr>;
          })}</tbody></table></div>}
        </>}
        {step===3&&<>
          <div className="portfolio-toolbar"><label>Ventas desde<input type="date" disabled={busy} value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label>
            <label>Ventas hasta<input type="date" disabled={busy} value={to} min={from} onChange={e=>setTo(e.target.value)}/></label>
            <label>Motivo opcional<input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
            <button type="button" className="secondary" disabled={busy||!validPeriod} onClick={()=>void run(async()=>setPreview(await api("/preview",post(payload))))}>Calcular impacto</button>
          </div>
          {preview&&<>
            <p className="portfolio-totals">Total antes {amount.format(preview.totalBefore)} · Total después {amount.format(preview.totalAfter)}</p>
            {preview.totalBefore!==preview.totalAfter&&<p className="portfolio-alert" role="alert">Los totales no coinciden. No se puede confirmar la operación.</p>}
            <div className="portfolio-table"><table><thead><tr>{["Vendedor","Actuales","Ganados","Perdidos","Nueva cartera","Venta anterior","Venta ajustada","Diferencia","Variación"].map(label=><th key={label}>{label}</th>)}</tr></thead>
              <tbody>{preview.rows.filter(r=>r.gained||r.lost||r.before!==r.after).map(r=><tr key={r.seller}>
                <td data-label="Vendedor">{r.seller}</td><td data-label="Actuales">{r.previous}</td><td data-label="Ganados">{r.gained}</td><td data-label="Perdidos">{r.lost}</td><td data-label="Nueva cartera">{r.newCount}</td>
                <td data-label="Venta anterior" className="portfolio-money">{amount.format(r.before)}</td><td data-label="Venta ajustada" className="portfolio-money">{amount.format(r.after)}</td>
                <td data-label="Diferencia" className="portfolio-money">{amount.format(r.after-r.before)}</td><td data-label="Variación">{r.before?((r.after-r.before)/Math.abs(r.before)*100).toFixed(1)+" %":"—"}</td>
              </tr>)}</tbody></table></div>
            {rights.confirm&&<label className="portfolio-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo la reasignación de {moves.length} clientes desde el {effective}.</label>}
          </>}
        </>}
      </div>
      <footer className="portfolio-dialog-footer"><span role="status">{busy?"Procesando la redistribución…":`${selected.length} seleccionados · ${moves.length} cambios`}</span>
        <button type="button" className="secondary" disabled={busy} onClick={step===1?close:()=>setStep(step-1)}>{step===1?"Cancelar":"Anterior"}</button>
        {step===1&&mode==="excel"?null:step<3?<button type="button" disabled={busy||(step===1?!selected.length||!effective:!moves.length||!!issues.length||selected.some(c=>targets[c.id]===undefined)||!validPeriod)}
          onClick={()=>{if(step===1){setGroupIds(selected.map(c=>c.id));setStep(2);}else{setStep(3);void run(async()=>setPreview(await api("/preview",post(payload))))}}}>Continuar</button>
          :rights.confirm&&<button type="button" disabled={busy||!confirmed||!preview||preview.totalBefore!==preview.totalAfter} onClick={()=>void apply()}>Confirmar redistribución</button>}
      </footer></>}
    </CommercialMovementDialog>}
    {operation&&<CommercialMovementDialog title={"Redistribución #"+operation.id} period={operation.effectiveDate+" · "+operation.actor} close={()=>{if(!busy)setOperation(undefined)}} className="portfolio-dialog">
      <div className="portfolio-dialog-body">
        {error&&<p role="alert" className="portfolio-alert">{error}</p>}
        {operation.reason&&<p>{operation.reason}</p>}
        <div className="portfolio-table"><table><thead><tr><th>Cliente</th><th>Vendedor anterior</th><th>Nuevo vendedor</th></tr></thead><tbody>{details.map(l=><tr key={l.code}><td data-label="Cliente">{l.code} · {l.name}</td><td data-label="Anterior">{l.previous??"Sin asignación"}</td><td data-label="Nuevo">{l.next??"Sin asignación"}</td></tr>)}</tbody></table></div>
        {rights?.reverse&&rights.confirm&&<div className="portfolio-toolbar"><label>Motivo de reversión<input value={reverseReason} maxLength={500} onChange={e=>setReverseReason(e.target.value)}/></label>
          <label><input type="checkbox" checked={reverseConfirm} onChange={e=>setReverseConfirm(e.target.checked)}/>Confirmo crear una operación de reversión</label></div>}
      </div>
      <footer className="portfolio-dialog-footer"><span/><button className="secondary" type="button" disabled={busy} onClick={()=>setOperation(undefined)}>Cerrar</button>
        {rights?.reverse&&rights.confirm&&<button type="button" disabled={busy||!reverseConfirm} onClick={()=>void run(async()=>{
          await api("/operations/"+operation.id+"/reverse",post({effectiveDate:today(),reason:reverseReason}));setOperation(undefined);
          setOperations(await api(operationPath(opPage)));refresh(v=>v+1);showToast("Reversión registrada.","success");
        })}>Revertir operación</button>}
      </footer>
    </CommercialMovementDialog>}
  </section>;
}
