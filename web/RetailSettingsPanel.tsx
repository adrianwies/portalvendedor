import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, Settings, Info, Eye, Save, ArrowLeft, RefreshCw, MapPin, Coins, Calculator, ClipboardList, AlertTriangle, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Layers3, MoreHorizontal, Pencil, Plus, Search, Store, Upload, Users, X } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { SearchCombobox } from "./SearchCombobox";
import { matchesSearch, normalizeSearch } from "./search-text";
import "./retail-settings.css";

type Tab = "formats" | "products" | "locations";
type Draft = {name:string; retailer:string; detectionPatterns:string[]; headerAliases:Record<string,string[]>; readingRules:Record<string,unknown>; priceIncludesTax:boolean; active:boolean};
type Format = Draft & {id:number; updatedAt:string; retailCode?:string};
type Mapping = {id:number; formatId:number; active:boolean; pending?:boolean; externalCode?:string; ean?:string; presentation?:string; productCode?:string; product?:string;
  externalClient?:string; destinationCode?:string; destination?:string; clientId?:number; clientCode?:string; client?:string; deliveryAddress?:string; sellerCode?:string};
type Sample = {file:string; sheets:{name:string; rows:string[][]}[]};
type Interpreted = {number:string;client:string;destination:string;products:number;net?:number|null;lines:{code:string;description:string;quantity:number;uom:string;unitPrice?:number|null;net?:number|null;conversionPending?:boolean}[]};
type Preview = {taxRate?:number;pendingConversions?:number;retailCodes?:number;destinations?:number;net?:number|null;tax?:number|null;total?:number|null;distinctOrders?:number;file:string; recognized:boolean; missing:string[]; orders:number; lines:number; interpreted?:Interpreted[]; sheets:{name:string; rows:string[][]}[]};
const retailMoney=new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN"});
type Notice = {text:string; error?:boolean};
const sections = {
  formats:{title:"Formatos de órdenes", description:"Configura cómo se leen las órdenes de compra", icon:FileSpreadsheet},
  products:{title:"Equivalencias de productos", description:"Vincula códigos Retail con productos de LC Group", icon:Layers3},
  locations:{title:"Clientes y locales", description:"Gestiona clientes y destinos de entrega", icon:Users},
};
const steps=["Información general","Cargar y relacionar columnas","Verificar y guardar"];
const fields = [
  ["orderNumber","Número de orden de compra"],["externalCode","Código de producto Retail"],["ean","Código de barras"],["description","Descripción del producto"],
  ["quantity","Cantidad solicitada"],["presentation","Presentación o empaque"],["price","Precio unitario"],["uom","Unidad de medida"],
  ["client","Cliente"],["destinationCode","Código de destino"],["destinationName","Nombre de local"],["deliveryAddress","Dirección"],
  ["issueDate","Fecha de emisión"],["receptionStart","Inicio de recepción"],["receptionEnd","Fin de recepción"],["currency","Moneda"],["lineTotal","Importe total de línea"],
];
const emptyFormat:Draft={name:"",retailer:"",detectionPatterns:[],headerAliases:{},readingRules:{scanHeaderRows:80},priceIncludesTax:true,active:true};
const statusOptions=[{id:0,label:"Todos"},{id:1,label:"Activos"},{id:2,label:"Inactivos"}];
const sizeOptions=[10,25,50].map(id=>({id,label:String(id)}));
const toList=(text:string)=>text.split(",").map(x=>x.trim()).filter(Boolean);
const date=new Intl.DateTimeFormat("es-PE",{dateStyle:"short",timeStyle:"short",timeZone:"America/Lima"});

async function call<T>(path:string,init?:RequestInit):Promise<T> {
  const response=await fetch("/api/retail-import"+path,init);
  const body=await response.json().catch(()=>null);
  if(response.status===403)throw Error("Tu perfil no tiene permiso para realizar esta acción.");
  if(!response.ok)throw Error(response.status<500&&body?.message?body.message:"No se pudo completar la operación. Inténtalo nuevamente.");
  return body as T;
}
const write=(method:string,data:unknown):RequestInit=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
const feedback=(error:unknown)=>error instanceof TypeError?"No hay conexión con Airy. Revisa la conexión e inténtalo nuevamente.":error instanceof Error?error.message:"No se pudo completar la operación.";

export function RetailSettingsPanel({isAdmin}:{isAdmin:boolean}) {
  const [tab,setTab]=useState<Tab>("formats");
  const [formats,setFormats]=useState<Format[]>([]);
  const [mappings,setMappings]=useState<Mapping[]>([]);
  const [formatId,setFormatId]=useState(0);
  const [status,setStatus]=useState(0);
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [size,setSize]=useState(10);
  const [loading,setLoading]=useState(true);
  const [failure,setFailure]=useState(false);
  const [refresh,reload]=useState(0);
  const [notice,setNotice]=useState<Notice>();
  const [formatEditor,setFormatEditor]=useState<Format|null>();
  const [mappingEditor,setMappingEditor]=useState<Mapping>();
  const [action,setAction]=useState<{row:Format|Mapping; tab:Tab; label:string}>();
  const [busy,setBusy]=useState(false);
  const formatsTab=tab==="formats";
  const current=sections[tab];
  const pendingProducts=tab==="products"&&status===3;

  useEffect(()=>{
    const abort=new AbortController();
    setLoading(true);
    setFailure(false);
    const init={signal:abort.signal};
    const request=tab==="formats"||!isAdmin
      ?call<Format[]>("/formats",init).then(data=>{if(!abort.signal.aborted)setFormats(data);})
      :Promise.all([call<Format[]>("/formats",init),call<Mapping[]>(`/mappings/${tab}${pendingProducts?"/pending":""}${formatId?`?formatId=${formatId}`:""}`,init)]).then(([available,data])=>{
        if(!abort.signal.aborted){setFormats(available);setMappings(data);}
      });
    void request.catch(()=>{if(!abort.signal.aborted)setFailure(true);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[tab,formatId,refresh,isAdmin,pendingProducts]);

  function selectTab(next:Tab) {
    if(next===tab)return;
    setTab(next);setSearch("");setStatus(0);setPage(1);setFormatId(0);setNotice(undefined);setMappings([]);
  }
  const matchesState=(active:boolean)=>status===0||(status===1)===active;
  const filteredFormats=formats.filter(row=>matchesState(row.active)&&matchesSearch(search,row.name,row.retailer,row.retailCode??""));
  const filteredMappings=mappings.filter(row=>(pendingProducts?row.pending:!row.pending&&matchesState(row.active))&&matchesSearch(search,
    formats.find(format=>format.id===row.formatId)?.retailer??"",row.externalCode??"",row.ean??"",row.productCode??"",row.product??"",
    row.destination??"",row.destinationCode??"",row.externalClient??"",row.client??"",row.clientCode??"",row.sellerCode??""));
  const count=formatsTab?filteredFormats.length:filteredMappings.length;
  const last=Math.max(1,Math.ceil(count/size));
  const currentPage=Math.min(page,last);
  const offset=(currentPage-1)*size;
  const options=[{id:0,label:"Todas las cadenas"},...formats.map(row=>({id:row.id,label:`${row.retailer} · ${row.name}`}))];

  function saved(text:string) {
    setFormatEditor(undefined);setMappingEditor(undefined);setAction(undefined);
    setNotice({text});reload(value=>value+1);
  }

  async function toggle() {
    if(!action||busy)return;
    setBusy(true);setNotice(undefined);
    try {
      if(action.tab==="formats")await call(`/formats/${action.row.id}`,write("PUT",{...action.row,active:!action.row.active}));
      else await call(`/mappings/${action.tab}/${action.row.id}`,{method:"DELETE"});
      saved(action.row.active?"Registro desactivado.":"Formato activado.");
    } catch(error) {setNotice({text:feedback(error),error:true});}
    finally{setBusy(false);}
  }

  async function upload(file:File) {
    if(!formatId||busy)return;
    const data=new FormData();data.append("formatId",String(formatId));data.append("file",file);
    setBusy(true);setNotice(undefined);
    try{
      const result=await call<{saved:number;errors:{row:number;message:string}[]}>("/mappings/products/upload",{method:"POST",body:data});
      saved(`${result.saved} equivalencias guardadas.`);
      if(result.errors.length) setNotice({error:true,text:`${result.saved} guardadas. ${result.errors.length} filas requieren revisión. ${result.errors.slice(0,3).map(error=>`Fila ${error.row}: ${error.message}`).join(" ")}`});
    }catch(error){setNotice({text:feedback(error),error:true});}
    finally{setBusy(false);}
  }

  return <section className="rs">
    <header className="rs-heading"><span className="rs-icon"><Store/></span><div>
      <h1>Configuración Retail</h1><p>Administra los formatos de compra, productos y destinos de entrega.</p>
    </div></header>
    <nav className="rs-tabs" aria-label="Secciones Retail">{(Object.keys(sections) as Tab[]).map(key=>{
      const entry=sections[key]; const Icon=entry.icon;
      return <button key={key} type="button" aria-current={key===tab?"page":undefined} onClick={()=>selectTab(key)}>
        <span className="rs-icon"><Icon/></span><span><strong>{entry.title}</strong><small>{entry.description}</small></span>
      </button>;
    })}</nav>
    <section className="rs-card" aria-busy={loading}>
      <header className="rs-card-head">
        <div className="rs-heading"><span className="rs-icon"><current.icon/></span><div>
          <h3>{formatsTab?"Formatos de órdenes de compra":current.title}</h3><p>{current.description}.</p>
        </div></div>
        {isAdmin&&<div className="rs-actions">
          {tab==="products"&&formatId!==0&&<>
            <a className="rs-button" href={`/api/retail-import/mappings/products/template?formatId=${formatId}`}><Download/>Plantilla Excel</a>
            <FileButton label={busy?"Importando…":"Importar Excel"} disabled={busy} onFile={upload}/>
          </>}
          <button className="rs-primary" type="button" onClick={()=>formatsTab?setFormatEditor(null):setMappingEditor({id:0,formatId,active:true})}>
            <Plus/>{formatsTab?"Nuevo formato":tab==="products"?"Nueva equivalencia":"Nuevo destino"}
          </button>
        </div>}
      </header>
      <div className="rs-filters">
        <div className="rs-search"><Search/><input type="search" aria-label={formatsTab?"Buscar formatos":"Buscar asociaciones"}
          placeholder={formatsTab?"Buscar por cadena, formato o código":"Buscar por código, cliente o descripción"} value={search}
          onChange={event=>{setSearch(event.target.value);setPage(1);}}/>
          {search&&<button aria-label="Limpiar búsqueda" type="button" onClick={()=>setSearch("")}><X/></button>}
        </div>
        {!formatsTab&&<SearchCombobox label="Cadena / formato" placeholder="Todas las cadenas" empty="No encontramos formatos" options={options}
          value={formatId} onChange={id=>{setFormatId(id);setPage(1);}}/>}
        <SearchCombobox label="Estado" placeholder="Todos" empty="No encontramos estados" options={tab==="products"?[...statusOptions,{id:3,label:"Pendientes de vinculación"}]:statusOptions} value={status}
          onChange={id=>{setStatus(id);setPage(1);}}/>
      </div>
      {tab==="products"&&!formatId&&isAdmin&&<p className="rs-hint">Selecciona una cadena para descargar la plantilla o importar equivalencias.</p>}
      {!isAdmin&&!formatsTab?<p className="rs-empty">Solo un administrador puede consultar y modificar las asociaciones.</p>:
       failure?<p className="rs-empty" role="alert">No se pudo cargar la información. <button onClick={()=>reload(x=>x+1)}>Reintentar</button></p>:
       loading&&count===0?<p className="rs-empty" role="status">Cargando configuración…</p>:
       count===0?<p className="rs-empty">No encontramos registros con estos filtros.</p>:
       <div className={`rs-table rs-table-${tab}`} tabIndex={0} aria-label={current.title}><table>
        <thead><tr>{(formatsTab?["Cadena comercial","Formato","Código Retail","Última actualización","Estado"]:
          tab==="products"?["Cadena / formato","Código Retail","EAN","Presentación","Producto LC Group","Estado"]:
          ["Cadena / formato","Destino externo","Cliente interno","Dirección","Código comercial","Estado"]).map(label=><th scope="col" key={label}>{label}</th>)}
          {isAdmin&&<th scope="col">Acciones</th>}</tr></thead>
        <tbody>{formatsTab?filteredFormats.slice(offset,offset+size).map(row=><tr key={row.id}>
          <td><Chain name={row.retailer}/></td><td>{row.name}</td><td>{row.retailCode||"—"}</td>
          <td>{row.updatedAt?date.format(new Date(row.updatedAt.endsWith("Z")?row.updatedAt:row.updatedAt+"Z")):"—"}</td>
          <td><Status active={row.active}/></td>{isAdmin&&<td><RowActions name={row.name} edit={()=>setFormatEditor(row)}
            action={row.active?"Desactivar":"Activar"} select={()=>{setNotice(undefined);setAction({row,tab,label:row.active?"Desactivar formato":"Activar formato"});}}/></td>}
        </tr>):filteredMappings.slice(offset,offset+size).map(row=>{
          const format=formats.find(entry=>entry.id===row.formatId);
          return <tr key={row.id}><td><Chain name={format?.retailer??"—"} detail={format?.name}/></td>
            {tab==="products"?<>
              <td><b>{row.externalCode||"—"}</b></td><td>{row.ean||"—"}</td><td>{row.presentation||"—"}</td>
              <td><b>{row.productCode}</b><small>{row.product}</small></td>
            </>:<>
              <td><b>{row.destination||row.destinationCode||"—"}</b><small>{row.externalClient}</small></td>
              <td><b>{row.clientCode}</b><small>{row.client}</small></td><td>{row.deliveryAddress||"—"}</td><td>{row.sellerCode||"—"}</td>
            </>}
            <td>{row.pending?<span className="rs-status">Pendiente de vinculación</span>:<Status active={row.active}/>}</td>{isAdmin&&<td>{row.pending?<button className="rs-button" type="button" onClick={()=>setMappingEditor({...row,id:0,active:true})}>Vincular</button>:<RowActions name={row.externalCode||row.destination||row.destinationCode||row.client||"asociación"}
              edit={()=>setMappingEditor(row)} action={row.active?"Desactivar":undefined}
              select={()=>{setNotice(undefined);setAction({row,tab,label:tab==="products"?"Desactivar equivalencia":"Desactivar destino"});}}/>}</td>}
          </tr>;
        })}</tbody>
      </table></div>}
      <footer className="rs-page"><span>{count?`Mostrando ${offset+1}–${Math.min(offset+size,count)} de ${count} registros`:"0 registros"}</span>
        <SearchCombobox label="Registros por página" placeholder="10" empty="Sin coincidencias" options={sizeOptions} value={size}
          onChange={value=>{setSize(value);setPage(1);}}/>
        <nav aria-label="Paginación Retail">
          <button type="button" aria-label="Página anterior" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}><ChevronLeft/></button>
          <button type="button" aria-current="page" aria-label={`Página ${currentPage} de ${last}`}>{currentPage}</button>
          <button type="button" aria-label="Página siguiente" disabled={currentPage>=last} onClick={()=>setPage(currentPage+1)}><ChevronRight/></button>
        </nav>
      </footer>
      {!action&&notice&&<p className="rs-notice" role={notice.error?"alert":"status"}>{notice.text}</p>}
    </section>
    {formatEditor!==undefined&&<FormatEditor existing={formatEditor} formats={formats} close={()=>setFormatEditor(undefined)} saved={saved}/>}
    {mappingEditor&&tab!=="formats"&&<MappingEditor existing={mappingEditor} kind={tab} formats={formats} close={()=>setMappingEditor(undefined)} saved={saved}/>}
    {action&&<CommercialMovementDialog className="rs-dialog rs-confirm" title={action.label} period="" close={()=>{if(!busy){setAction(undefined);setNotice(undefined);}}}>
      <div className="cm-body"><p>Este cambio afecta el uso del registro en futuras importaciones. ¿Deseas continuar?</p>
        {notice&&<p role="alert">{notice.text}</p>}</div>
      <footer><button disabled={busy} onClick={()=>setAction(undefined)}>Cancelar</button>
        <button className="rs-primary" disabled={busy} onClick={()=>void toggle()}>{busy?"Aplicando…":"Confirmar"}</button></footer>
    </CommercialMovementDialog>}
  </section>;
}

function Chain({name,detail}:{name:string;detail?:string}) {
  const brand=normalizeSearch(name);
  const logo=brand==="cencosud"?"cencosud.ico":brand==="tottus"?"tottus.png":brand==="spsa"||brand==="supermercados peruanos"?"spsa.png":undefined;
  return <div className="rs-chain"><span className="rs-icon">{logo?<img src={`/retail-brands/${logo}`} alt="" onError={event=>{event.currentTarget.hidden=true;}}/>:null}<Store/></span><span><b>{name}</b>{detail&&<small>{detail}</small>}</span></div>;
}
function Status({active}:{active:boolean}) {
  return <span className={`rs-status${active?" is-active":""}`}>{active?"Activo":"Inactivo"}</span>;
}
function RowActions({name,edit,action,select}:{name:string;edit:()=>void;action?:string;select:()=>void}) {
  const menu=useRef<HTMLDivElement>(null);
  const id=useId();
  return <div className="rs-row-actions">
    <button type="button" aria-label={`Editar ${name}`} onClick={edit}><Pencil/></button>
    {action&&<>
      <button type="button" aria-label={`Más acciones para ${name}`} popoverTarget={id} onClick={event=>{
        if(!menu.current)return;
        const anchor=event.currentTarget.getBoundingClientRect();
        menu.current.style.right=`${Math.max(8,innerWidth-anchor.right)}px`;
        menu.current.style.top=`${anchor.bottom+48<innerHeight?anchor.bottom+4:Math.max(8,anchor.top-46)}px`;
      }}><MoreHorizontal/></button>
      <div id={id} ref={menu} popover="auto" className="rs-row-menu">
        <button type="button" onClick={()=>{menu.current?.hidePopover();select();}}>{action}</button>
      </div>
    </>}
  </div>;
}
function FileButton({label,disabled,onFile}:{label:string;disabled?:boolean;onFile:(file:File)=>void}) {
  return <label className="rs-button rs-file"><Upload/>{label}
    <input type="file" accept=".xls,.xlsx" aria-label={label} disabled={disabled} onChange={event=>{
      const file=event.target.files?.[0];if(file)onFile(file);event.currentTarget.value="";
    }}/></label>;
}
function Field({label,error,required,children}:{label:string;error?:string;required?:boolean;children:ReactNode}) {
  return <label className="rs-field"><span>{label}{required&&<span className="rs-required" aria-hidden="true"> *</span>}</span>{children}{error&&<small role="alert" className="rs-error">{error}</small>}</label>;
}

const wizardHelp=[
  ["¿Qué es un formato?","Define cómo se lee un archivo de orden de compra para importarlo en Airy."],
  ["¿Cómo se reconoce el archivo?","Airy busca textos característicos al inicio de cada hoja. Usa un Excel de ejemplo para comprobarlos."],
  ["¿Cómo se vinculan las columnas?","Indica dónde aparece cada dato que necesita el pedido. Puedes guardar varios nombres para un mismo campo."],
  ["Revisa antes de guardar","Confirma las opciones y, si tienes un Excel, comprueba cómo Airy interpretará sus órdenes."],
];
const brandPaths:Record<string,string>={cencosud:"cencosud.ico",tottus:"tottus.png",spsa:"spsa.png","supermercados peruanos":"spsa.png"};
const fieldHints:Record<string,string[]>={orderNumber:["N° OC","OC","ORDEN DE COMPRA","NUMERO DE OC","NÚMERO DE OC"],quantity:["CANT.","CANT","QTY","CANTIDAD"],externalCode:["SKU","CÓDIGO","CÓDIGO PRODUCTO","CÓDIGO EXTERNO"],description:["PRODUCTO","DESCRIPCIÓN PRODUCTO","DESCRIPCIÓN"],ean:["EAN","UPC"]};
const semanticFields:Record<string,RegExp>={
  orderNumber:/\b(?:referencia|numero|nro|id)\b.*\b(?:orden|abastecimiento|pedido|oc)\b/,
  externalCode:/^(?:articulo|sku)\b|\bcodigo\b.*\b(?:articulo|producto)\b/,
  quantity:/\b(?:cantidad|volumen|unidades)\b.*\b(?:requerid[oa]|solicitad[oa]|pedid[oa])\b/,
  description:/\b(?:denominacion|descripcion)\b.*\b(?:comercial|producto|articulo)\b/,
  destinationCode:/\b(?:identificador|codigo)\b.*\b(?:sede|local|destino)\b/,
  destinationName:/\b(?:punto receptor|nombre del local)\b/,
  price:/\b(?:tarifa|precio)\b.*\b(?:net[oa]|unitari[oa])\b/,
  ean:/^gtin\b/,
  uom:/^unidad\b.*\b(?:medida|logistica)\b/,
  issueDate:/^fecha de (?:solicitud|emision)\b/,
  receptionStart:/^entrega programada\b/,
  lineTotal:/\b(?:valor neto|importe neto|total de linea)\b/,
};
function sampleColumns(sample:Sample|undefined, formats:Format[], retailer:string, sheetIndex?:number, headerRow?:number) {
  const known=formats.filter(row=>normalizeSearch(row.retailer)===normalizeSearch(retailer));
  const namesFor=(key:string,label:string)=>[label,...(fieldHints[key]??[]),...known.flatMap(row=>row.headerAliases[key]??[])].map(normalizeSearch);
  const candidates=sample?.sheets.flatMap((sheet,sheetId)=>sheet.rows.map((row,index)=>{
    const columns=row.flatMap((header,column)=>{
      if(!header.trim())return [];
      const normalized=normalizeSearch(header);
      const exact=fields.filter(([key,label])=>namesFor(key,label).includes(normalized)).map(([key])=>key);
      const keys=exact.length?exact:fields.filter(([key])=>semanticFields[key]?.test(normalized)).map(([key])=>key);
      const example=sheet.rows.slice(index+1,index+5).map(value=>value[column]).find(Boolean);
      return [{header,column,example,key:keys.length===1?keys[0]:undefined}];
    });
    return {sheet:sheet.name,sheetId,row:index,columns,rows:sheet.rows.slice(index+1).filter(row=>row.some(Boolean)).slice(0,5),score:new Set(columns.flatMap(column=>column.key?[column.key]:[])).size};
  }))??[];
  if(headerRow!==undefined)return candidates.find(candidate=>candidate.sheetId===sheetIndex&&candidate.row===headerRow);
  const best=candidates.filter(candidate=>sheetIndex===undefined||candidate.sheetId===sheetIndex).reduce<typeof candidates[number]|undefined>((winner,candidate)=>!winner||candidate.score>winner.score?candidate:winner,undefined);
  if(!best||best.score<2)return undefined;
  const fingerprint=(candidate:typeof best)=>candidate.columns.map(column=>normalizeSearch(column.header)).join("|");
  const ties=candidates.filter(candidate=>candidate.score===best.score&&(sheetIndex===undefined||candidate.sheetId===sheetIndex));
  if(ties.some(candidate=>candidate.sheetId!==best.sheetId||fingerprint(candidate)!==fingerprint(best)))return undefined;
  return best;
}

function FormatEditor({existing,formats,close,saved}:{existing:Format|null;formats:Format[];close:()=>void;saved:(message:string)=>void}) {
  const initial=existing??emptyFormat;
  const [form,setForm]=useState(initial);
  const [patterns,setPatterns]=useState(initial.detectionPatterns.join(", "));
  const [aliases,setAliases]=useState(Object.fromEntries(Object.entries(initial.headerAliases).map(([key,values])=>[key,values.join(", ")])));
  const [rules,setRules]=useState(initial.readingRules);
  const [step,setStep]=useState(0);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [error,setError]=useState("");
  const [preview,setPreview]=useState<Preview>();
  const [busy,setBusy]=useState(false);
  const [discard,setDiscard]=useState(false);
  const [file,setFile]=useState<File>();
  const [sample,setSample]=useState<Sample>();
  const [sampleError,setSampleError]=useState("");
  const [reading,setReading]=useState(false);
  const inspection=useRef<AbortController|null>(null);
  const bodyRef=useRef<HTMLDivElement>(null);
  const suggestedName=useRef("");
  const [customChain,setCustomChain]=useState(false);
  const [verification,setVerification]=useState("");
  const wizardId=useId();
  const choices=Array.from(new Map([...formats.map(row=>row.retailer),"Cencosud","Tottus","Supermercados Peruanos","Wong",initial.retailer].filter(Boolean)
    .map(name=>[normalizeSearch(name),name])).values());
  const chainOptions=choices.map((label,index)=>({id:index+1,label,imageSrc:brandPaths[normalizeSearch(label)]?"/retail-brands/"+brandPaths[normalizeSearch(label)]:undefined}));
  const chainValue=chainOptions.find(option=>normalizeSearch(option.label)===normalizeSearch(form.retailer))?.id;
  const [sampleSheet,setSampleSheet]=useState<number>();
  const [sampleRow,setSampleRow]=useState<number>();
  const [analysisResult,setAnalysis]=useState<{request:string;preview:Preview}>();
  const [analysisError,setAnalysisError]=useState("");




  const [dragging,setDragging]=useState(false);
  const sampleCandidate=sampleColumns(sample,formats,form.retailer,sampleSheet,sampleRow);
  const sheetId=sampleSheet??sampleCandidate?.sheetId??0;
  const sampleMatches=sampleCandidate?.columns.filter(column=>column.key&&sampleCandidate.columns.filter(other=>other.key===column.key).length===1)??[];
  const manualPatterns=toList(patterns);
  const headerValues=sampleCandidate?.columns.map(column=>column.header)??[];
  const identificationRows=sampleCandidate?sample?.sheets[sampleCandidate.sheetId]?.rows.slice(0,sampleCandidate.row+1):undefined;
  const recognitionFields=["orderNumber","externalCode","destinationCode","quantity","price"];
  const recognitionRank=(header:string)=>{
    const index=recognitionFields.indexOf(sampleMatches.find(column=>column.header===header)?.key??"");
    return index<0?recognitionFields.length:index;
  };
  const suggestedTags=headerValues.filter((header,index)=>headerValues.findIndex(value=>normalizeSearch(value)===normalizeSearch(header))===index&&
    /\p{L}{2}/u.test(header)&&!/[0-9]{2}/.test(header)&&!sampleCandidate?.rows.some(row=>row.some(value=>normalizeSearch(value)===normalizeSearch(header))))
    .sort((a,b)=>recognitionRank(a)-recognitionRank(b)).slice(0,5);
  const supportedPatterns=existing||patterns!==initial.detectionPatterns.join(", ")?manualPatterns:suggestedTags;
  const evidenceRows=sample?.sheets.flatMap(sheet=>sheet.rows.slice(0,Number(rules.scanHeaderRows??80)))??[];
  const identity=(value:string)=>normalizeSearch(value.replace(/[^\p{L}\p{N}]+/gu," "));
  const score=(tokens:string[])=>Math.max(0,...evidenceRows.map(row=>tokens.filter(token=>identity(token)&&row.some(cell=>identity(cell).includes(identity(token)))).length));
  const recognitionScore=score(supportedPatterns);
  const collision=Boolean(sampleCandidate&&formats.some(item=>item.active&&item.id!==existing?.id&&
    score(item.detectionPatterns)>0&&score(item.detectionPatterns)>=recognitionScore));
  const missingTags=identificationRows?supportedPatterns.filter(tag=>!identificationRows.some(row=>
    row.some(cell=>identity(cell).includes(identity(tag))))):[];
  const recognitionIssue=Boolean(sampleCandidate&&(!supportedPatterns.length||collision||missingTags.length));
  const detectedAliases=Object.fromEntries(sampleMatches.map(column=>[column.key!,[column.header]]));
  const sampleAliases=Object.fromEntries(fields.flatMap(([key])=>{
    const saved=toList(aliases[key]??"").filter(value=>headerValues.some(header=>normalizeSearch(header)===normalizeSearch(value)));
    const values=key in aliases?saved:detectedAliases[key];
    return values?.length?[[key,values]]:[];
  }));
  const fixed=rules.fixedColumns as Record<string,number>|undefined;
  const isFixed=Boolean(fixed&&Object.keys(fixed).length);
  const sampleColumn=(key:string)=>sampleCandidate?.columns.find(column=>sampleAliases[key]?.some(alias=>identity(alias)===identity(column.header)));
  const unitsColumn=sampleColumn("uom");
  const units=sampleCandidate?.rows.map(row=>identity(row[unitsColumn?.column??-1]??"")).filter(Boolean)??[];
  const allUnits=units.length>0&&units.every(value=>/^(?:und|un|unidad(?:es)?|units?|each|ea)$/.test(value));
  const allCases=units.length>0&&units.every(value=>/^(?:caja(?:s)?|caj|cj|case(?:s)?)$/.test(value));
  const quantityColumn=sampleColumn("quantity");
  const priceColumn=sampleColumn("price");
  const totalColumn=sampleColumn("lineTotal")??sampleCandidate?.columns.find(column=>/\b(?:total|valor neto|importe neto)\b/.test(identity(column.header)));
  const numeric=(value:string|undefined)=>value?.trim()&&/^-?\d+(?:[.,]\d+)?$/.test(value.trim())?Number(value.replace(",",".")):NaN;
  const priceChecks=sampleCandidate?.rows.map(row=>[
    numeric(row[quantityColumn?.column??-1]),numeric(row[priceColumn?.column??-1]),numeric(row[totalColumn?.column??-1]),
  ]).filter(([quantity,price,total])=>quantity>0&&price>0&&Number.isFinite(total))??[];
  const priceMatchesQuantity=priceChecks.length>0&&priceChecks.every(([quantity,price,total])=>Math.abs(quantity*price-total)<=.02);
  const inferCases=allUnits?false:allCases?true:undefined;
  const sourceCases=rules.quantityFromUom===true?inferCases:typeof rules.quantityIsCases==="boolean"?rules.quantityIsCases:inferCases;
  const priceLabel=identity(priceColumn?.header??"");
  const explicitPrice=/\b(?:unitario|unitaria|por unidad)\b/.test(priceLabel)?false:
    /\b(?:por caja|por empaque)\b/.test(priceLabel)?true:undefined;
  const inferPack=explicitPrice??(priceMatchesQuantity?sourceCases:undefined);
  const readingRules:Record<string,unknown>={...rules,
    ...(!existing?{requireNumericPack:true}:{}),
    ...(!existing&&sampleCandidate&&sampleCandidate.row+1>Number(rules.scanHeaderRows??80)?{scanHeaderRows:sampleCandidate.row+1}:{}),
    ...(!existing&&typeof rules.quantityIsCases!=="boolean"&&inferCases!==undefined?{quantityIsCases:inferCases}:{}),
    ...(!existing&&typeof rules.pricePerPack!=="boolean"&&inferPack!==undefined?{pricePerPack:inferPack}:{})};
  const quantityMode=readingRules.quantityFromUom===true?"excel":readingRules.quantityIsCases===true?"cases":readingRules.quantityIsCases===false||existing?"units":undefined;
  const needsQuantity=Boolean(sampleCandidate)&&(!quantityMode||quantityMode==="excel"&&!sampleAliases.uom);
  const needsPrice=!existing&&Boolean(sampleAliases.price)&&readingRules.pricePerPack===undefined;
  const packColumn=sampleColumn("presentation");
  const requiresPack=readingRules.requireNumericPack===true&&Boolean(sampleCandidate)&&(readingRules.quantityIsCases===true||readingRules.pricePerPack===true||(readingRules.quantityFromUom===true&&!allUnits));
  const packUnconfirmed=requiresPack&&(!packColumn||!sampleCandidate?.rows.length||
    !sampleCandidate.rows.every(row=>numeric(row[packColumn.column])>0));
  const sampleRequest=sample&&sampleCandidate?JSON.stringify({
    sheet:sampleCandidate.sheet,headerRow:sampleCandidate.row+1,formatId:existing?.id,
    configuration:{...form,headerAliases:sampleAliases,detectionPatterns:supportedPatterns,readingRules},
  }):"";
  useEffect(()=>{
    if(!file||!sampleRequest)return;
    const controller=new AbortController();
    const data=JSON.parse(sampleRequest);
    const body=new FormData();
    body.append("file",file);if(data.formatId)body.append("formatId",String(data.formatId));body.append("sheet",data.sheet);body.append("headerRow",String(data.headerRow));body.append("configuration",JSON.stringify(data.configuration));
    const timer=setTimeout(()=>{
      void call<Preview>("/preview-format",{method:"POST",body,signal:controller.signal}).then(value=>{
        if(!controller.signal.aborted){setAnalysis({request:sampleRequest,preview:value});setAnalysisError("");}
      }).catch(ex=>{if(!controller.signal.aborted){setAnalysis(undefined);setAnalysisError(feedback(ex));}});
    },220);
    return()=>{clearTimeout(timer);controller.abort();};
  },[file,sampleRequest]);
  const analysis=analysisResult?.request===sampleRequest?analysisResult.preview:undefined;
  const signature=JSON.stringify([form,patterns,aliases,rules]);
  const result=signature===verification?preview:analysis;
  useEffect(()=>()=>inspection.current?.abort(),[]);
  useEffect(()=>{
    bodyRef.current?.scrollTo({top:0});
    bodyRef.current?.querySelector<HTMLElement>("h3")?.focus({preventScroll:true});
  },[step]);

  function chooseChain(retailer:string) {
    const display=retailer===retailer.toUpperCase()?retailer.toLowerCase().replace(/\p{L}+/gu,word=>word[0].toUpperCase()+word.slice(1)):retailer;
    const next=retailer.trim()?"Orden de compra – "+display:"";
    const replaceName=!form.name.trim()||form.name===suggestedName.current;
    setForm(current=>({...current,retailer,name:replaceName?next:current.name}));
    suggestedName.current=next;
    setErrors(previous=>({...previous,retailer:""}));
  }

  async function inspect(file?:File) {
    inspection.current?.abort();
    setFile(file);setSample(undefined);setSampleSheet(undefined);setSampleRow(undefined);setAnalysis(undefined);setAnalysisError("");setPreview(undefined);setSampleError("");setReading(false);
    if(!file)return;
    if(!/\.(xls|xlsx)$/i.test(file.name)||file.size===0){setSampleError("Selecciona un archivo Excel válido (.xls o .xlsx).");return;}
    const request=new AbortController();
    inspection.current=request;
    const body=new FormData();body.append("file",file);body.append("mode","inspect");
    setReading(true);
    try{
      const seen=await call<Sample>("/preview-format",{method:"POST",body,signal:request.signal});
      if(!request.signal.aborted)setSample(seen);
    }catch(ex){if(!request.signal.aborted)setSampleError(feedback(ex));}
    finally{if(!request.signal.aborted)setReading(false);}
  }

  const dirty=JSON.stringify(form)!==JSON.stringify(initial)||patterns!==initial.detectionPatterns.join(", ")||JSON.stringify(rules)!==JSON.stringify(initial.readingRules)||
    Object.entries(aliases).some(([key,text])=>text!==(initial.headerAliases[key]??[]).join(", "));
  const update=(patch:Partial<Draft>)=>setForm(current=>({...current,...patch}));
  function cancel(){if(!busy){if(dirty)setDiscard(true);else close();}}

  function configuration(validateThrough:number):Draft|undefined {
    const problems:Record<string,string>={};
    if(!form.name.trim())problems.name="Completa el nombre del formato.";
    else if(formats.some(item=>item.id!==existing?.id&&normalizeSearch(item.name)===normalizeSearch(form.name)))problems.name="Ya existe un formato con este nombre.";
    if(!form.retailer.trim())problems.retailer="Indica la cadena comercial.";
    if(validateThrough>=1){
      if(!existing&&!file)problems.file="Selecciona un archivo Excel para continuar.";
      if(file&&!sample)problems.file=sampleError||"Espera a que se analice el archivo o reemplázalo.";
      if(sample&&!sampleCandidate&&!isFixed)problems.file="Selecciona la fila donde aparecen los encabezados.";
      if(!supportedPatterns.length)problems.patterns="Agrega un texto que permita distinguir este formato.";
      else if(collision)problems.patterns="Este archivo tiene una estructura similar a otro formato existente. Agrega un encabezado distintivo.";
      else if(missingTags.length&&!isFixed)problems.patterns=`Estos textos no aparecen en los títulos o encabezados: ${missingTags.join(", ")}. Retíralos o corrígelos.`;
    }
    const headerAliases={...Object.fromEntries(Object.entries(detectedAliases).filter(([key])=>!(key in aliases))),...Object.fromEntries(Object.entries(aliases).map(([key,text])=>[key,toList(text)] as const).filter(([,values])=>values.length))};
    if(validateThrough>=1){
      if(needsQuantity)problems.quantityUnit="Confirma si la cantidad indica unidades o cajas.";
      if(needsPrice)problems.priceUnit="Confirma si el precio es por unidad o por empaque.";
      if(quantityMode==="excel"&&!headerAliases.uom?.length)problems.uom="Selecciona la columna de unidad de medida.";
      const fixed=readingRules.fixedColumns as Record<string,number>|undefined;
      const usesFixed=!!fixed&&Object.keys(fixed).length>0;
      const has=(key:string)=>usesFixed?Number.isInteger(fixed[key])&&fixed[key]>0:!!headerAliases[key]?.length;
      if(!has("orderNumber")&&!(usesFixed&&Number(readingRules.orderNumberHeaderColumn)>0))problems.orderNumber="Indica cómo identificar el número de OC.";
      for(const [key,label] of fields.filter(([key])=>key==="quantity")){
        if(!has(key))problems[key]=`Configura el campo «${label}».`;
      }
      if(!has("externalCode")&&!has("ean"))problems.externalCode="Asocia el código Retail o el código de barras.";
      if(sampleCandidate&&!isFixed){
        for(const key of ["orderNumber","quantity"])if(!sampleAliases[key])problems[key]="Selecciona una columna del Excel.";
        if(!sampleAliases.externalCode&&!sampleAliases.ean)problems.externalCode="Selecciona el código Retail o el código de barras.";
      }
      if(!usesFixed){
        const seen=new Map<string,string>();
        for(const [key,values] of Object.entries(headerAliases)){
          for(const value of values){
            const normalized=normalizeSearch(value);
            const other=seen.get(normalized);
            if(other&&other!==key){problems[key]=`«${value}» ya identifica otro campo.`;problems[other]=problems[key];}
            seen.set(normalized,key);
          }
        }
      }
    }
    setErrors(problems);
    return Object.keys(problems).length?undefined:{...form,name:form.name.trim(),retailer:form.retailer.trim(),detectionPatterns:supportedPatterns,headerAliases,readingRules};
  }

  async function perform(file?:File){
    if(file&&(!/\.(xls|xlsx)$/i.test(file.name)||file.size===0)){
      setError("Selecciona un archivo Excel válido (.xls o .xlsx).");return;
    }
    const data=configuration(2);
    if(!data){setError("Revisa los campos indicados antes de continuar.");return;}
    if(!file&&!existing&&(!analysis||!analysis.recognized||analysis.missing.length>0||analysis.lines===0)){
      setError(analysisError||"Espera la verificación del Excel. Si sigue pendiente, vuelve al paso anterior y revisa las asociaciones.");
      return;
    }
    setBusy(true);setError("");
    if(file)setPreview(undefined);
    try{
      if(file){
        const body=new FormData();body.append("file",file);if(existing)body.append("formatId",String(existing.id));body.append("configuration",JSON.stringify(data));
        setPreview(await call<Preview>("/preview-format",{method:"POST",body}));
        setVerification(signature);
      }else{
        await call(existing?`/formats/${existing.id}`:"/formats",write(existing?"PUT":"POST",data));
        saved("El formato se guardó correctamente.");
      }
    }catch(ex){setError(feedback(ex));}
    finally{setBusy(false);}
  }
  function goTo(target:number) {setStep(target);setError("");}
  return <CommercialMovementDialog className={`rs-dialog rs-wizard${step===1?" rs-analyzing":step===2?" rs-verify":""}`} title={existing?"Editar formato":"Nuevo formato"}
    icon={<span className="rs-icon"><FileSpreadsheet aria-hidden="true"/></span>}
    period="Configura la lectura de las órdenes de compra de un supermercado." close={cancel}>
    <ol className="rs-steps" aria-label="Progreso del formato">{steps.map((label,index)=>
      <li aria-current={step===index?"step":undefined} key={label} data-complete={index<step}>
        {index<step?<button type="button" disabled={busy} onClick={()=>goTo(index)}><b><Check aria-hidden="true"/></b><span>{label}</span></button>:
          <span className="rs-step-label"><b>{index+1}</b><span>{label}</span></span>}
      </li>)}</ol>
    <div className="cm-body" ref={bodyRef}>
      <div className={`rs-wizard-layout${step>0?" rs-wizard-single":""}`}>
        {step===0&&<aside className="rs-wizard-help">
          <div className="rs-wizard-art" aria-hidden="true"><i className="rs-art-sheet"/><i className="rs-art-excel"><b>X</b></i><span><Upload/></span></div>
          <h4>{wizardHelp[step][0]}</h4>
          <p>{wizardHelp[step][1]}</p>
        </aside>}
        <div className="rs-wizard-content">
          {step===0&&<>
            <h3 tabIndex={-1}><FileSpreadsheet aria-hidden="true"/>Datos del formato</h3>
            <div className="rs-grid">
              <Field label="Nombre del formato" required error={errors.name}><input maxLength={120} value={form.name}
                placeholder="Ej. Orden de compra – Cencosud" aria-required="true" aria-invalid={Boolean(errors.name)}
                onChange={event=>{update({name:event.target.value});setErrors(previous=>({...previous,name:""}));}}/></Field>
              <div className="rs-wizard-chain">
                <SearchCombobox label="Cadena comercial" placeholder="Selecciona una cadena" empty="No encontramos esa cadena" required
                  options={[...chainOptions,{id:0,label:"Agregar otra cadena"}]} value={customChain?0:chainValue} errorId={errors.retailer?wizardId+"-chain-error":undefined}
                  onChange={id=>{setCustomChain(id===0);if(id!==0)chooseChain(chainOptions.find(option=>option.id===id)!.label);else update({retailer:""});}}/>
                {customChain&&<Field label="Nombre de la cadena" required><input maxLength={120} value={form.retailer} onChange={event=>chooseChain(event.target.value)}/></Field>}
                {errors.retailer&&<small id={wizardId+"-chain-error"} className="rs-error" role="alert">{errors.retailer}</small>}
              </div>
            </div>
            <div className="rs-wizard-options">
              <h3><Settings aria-hidden="true"/>Opciones del formato</h3>
              <div className="rs-grid">
                <label className="rs-option"><input type="checkbox" checked={form.priceIncludesTax} onChange={event=>update({priceIncludesTax:event.target.checked})}/>
                  <span className="rs-option-check" aria-hidden="true"><Check/></span>
                  <span><strong>El precio incluye IGV <Info aria-hidden="true"/></strong><small>Marca esta opción si los precios del archivo ya incluyen el impuesto.</small></span></label>
                <label className="rs-option"><input type="checkbox" checked={form.active} onChange={event=>update({active:event.target.checked})}/>
                  <span className="rs-option-check" aria-hidden="true"><Check/></span>
                  <span><strong>Formato activo <Info aria-hidden="true"/></strong><small>Permite utilizar este formato al importar órdenes de compra.</small></span></label>
              </div>
            </div>
          </>}
          {step===1&&<>
            <h3 tabIndex={-1}>Cargar y relacionar columnas</h3>
            <p className="rs-hint">Selecciona un Excel de una orden de compra de esta cadena.</p>
            <div className="rs-analysis-upload" data-dragging={dragging} onDragOver={event=>{event.preventDefault();setDragging(true);}}
              onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);void inspect(event.dataTransfer.files[0]);}}>
              {file?<><span className="rs-icon"><FileSpreadsheet aria-hidden="true"/></span><div className="rs-analysis-filename">
                <strong>{file.name}</strong><small>{new Intl.NumberFormat("es-PE",{maximumFractionDigits:1}).format(file.size/1024)} KB · Excel ({file.name.split(".").at(-1)?.toUpperCase()})</small>
              </div><span role="status" className={`rs-analysis-state ${sampleError?"is-error":sampleCandidate?"is-ready":""}`}>
                {reading?"Analizando archivo…":sampleError?"No se pudo analizar el archivo":sampleCandidate?"Archivo analizado":"Archivo con observaciones"}
              </span><button type="button" className="rs-button" aria-label="Retirar Excel" onClick={()=>void inspect()}><X aria-hidden="true"/></button>
              <FileButton label="Reemplazar" onFile={next=>void inspect(next)}/></>:
                <><span className="rs-icon"><FileSpreadsheet aria-hidden="true"/></span><div className="rs-analysis-filename"><strong>Arrastra un archivo aquí o selecciónalo</strong><small>Excel .xls o .xlsx</small></div>
                <FileButton label="Seleccionar Excel de ejemplo" onFile={next=>void inspect(next)}/></>}
            </div>
            {(sampleError||errors.file)&&<p className="rs-error" role="alert">{sampleError||errors.file}</p>}
            {file&&sample&&<>
            <div className="rs-analysis-metrics">
              {[
                {icon:FileSpreadsheet,title:"Órdenes detectadas",value:analysis&&!analysis.missing.length&&analysis.lines>0?analysis.distinctOrders??analysis.orders:"Pendiente de identificar"},
                {icon:Layers3,title:"Líneas de productos",value:analysis&&!analysis.missing.length&&analysis.lines>0?analysis.lines:"Pendiente de identificar"},
                {icon:FileSpreadsheet,title:"Columnas identificadas",value:sampleCandidate?.columns.length??"Pendiente de identificar"},
                {icon:Check,title:"Estado",value:analysis?.recognized&&!analysis.missing.length&&analysis.lines>0&&!recognitionIssue&&!needsQuantity&&!needsPrice&&!packUnconfirmed?"Estructura válida":"Provisional"},
              ].map(({icon:Icon,title,value})=><div key={title} data-ready={value==="Estructura válida"}><span className="rs-icon"><Icon aria-hidden="true"/></span>
                <span><small>{title}</small><strong>{value}</strong></span></div>)}
            </div>
            {analysisError&&<p className="rs-error" role="alert">{analysisError}</p>}
            {recognitionIssue&&<Field label="Texto distintivo del formato" error={errors.patterns}>
              <input value={patterns} placeholder={suggestedTags.join(", ")} onChange={event=>{setPatterns(event.target.value);setErrors(current=>({...current,patterns:""}));}}/>
            </Field>}
            {recognitionIssue&&!errors.patterns&&<p className="rs-hint" role="status">{collision?"Este archivo tiene una estructura similar a otro formato existente. Indica un encabezado que lo distinga.":"Comprueba los textos de reconocimiento antes de continuar."}</p>}
            {!sampleCandidate&&sample.sheets.length>1&&<SearchCombobox label="Hoja que contiene las órdenes" placeholder="Selecciona una hoja" empty="No hay hojas" value={sampleSheet}
              options={sample.sheets.map((sheet,id)=>({id,label:sheet.name}))} onChange={id=>{setSampleSheet(id);setSampleRow(undefined);}}/>}
            {!sampleCandidate&&(sample.sheets.length===1||sampleSheet!==undefined)&&<>
              <p role="status">No pudimos identificar los encabezados. Selecciona la fila que los contiene.</p>
              <SearchCombobox label="Fila de encabezados" placeholder="Selecciona una fila" empty="No encontramos esa fila"
                options={sample.sheets[sheetId]?.rows.flatMap((row,id)=>row.some(Boolean)?[{id,label:`Fila ${id+1}`,group:row.filter(Boolean).slice(0,3).join(" · ")}]:[])??[]}
                onChange={id=>{setSampleSheet(sheetId);setSampleRow(id);setErrors(current=>({...current,file:""}));}}/>
            </>}
            {sampleCandidate&&<details className="rs-details rs-example-preview"><summary>Ver archivo de ejemplo</summary>
              <p className="rs-hint">{sampleCandidate.sheet} · Fila {sampleCandidate.row+1} · Hasta cinco filas</p>
              {file&&<button type="button" className="rs-button" onClick={()=>{
                const url=URL.createObjectURL(file);
                const link=document.createElement("a");
                link.href=url;link.download=file.name;link.click();
                setTimeout(()=>URL.revokeObjectURL(url),1000);
              }}><Download aria-hidden="true"/>Descargar Excel completo</button>}
              <div className="rs-table rs-analysis-preview" tabIndex={0} aria-label="Vista previa del Excel"><table><thead><tr>
                {sampleCandidate.columns.map(column=><th scope="col" key={column.column}>{column.header}</th>)}</tr></thead><tbody>
                {sampleCandidate.rows.map((row,index)=><tr key={index}>{sampleCandidate.columns.map(column=><td key={column.column}>{row[column.column]??""}</td>)}</tr>)}
              </tbody></table></div>
            </details>}
            </>}
            {errors.patterns&&!recognitionIssue&&<p className="rs-error" role="alert">{errors.patterns}</p>}
            {existing&&isFixed&&<details className="rs-details"><summary>Lectura del formato existente</summary>
              <p>Este formato utiliza posiciones y separadores guardados. Sus reglas se conservarán al guardar.</p>
            </details>}
            {sampleCandidate&&!isFixed&&<div className="rs-field-review">
              <h4>Relaciona las columnas</h4>
              <MappingTable items={fields.filter(([key])=>["orderNumber","externalCode","quantity","price","destinationCode","destinationName"].includes(key))}
                required={["orderNumber","quantity",...(sampleAliases.ean?[]:["externalCode"])]} columns={sampleCandidate.columns} values={sampleAliases} errors={errors}
                onChange={(key,value)=>{setAliases(current=>({...current,[key]:value}));setErrors(current=>({...current,[key]:""}));}}/>
              <details className="rs-details" open={errors.presentation||errors.ean?true:undefined}><summary>Campos complementarios</summary>
                <MappingTable items={[...fields.filter(([key])=>!["orderNumber","externalCode","quantity","price","destinationCode","destinationName","currency","lineTotal",...(quantityMode==="excel"?["uom"]:[])].includes(key)),
                  ["currency","Moneda"],["lineTotal","Importe total de línea"]]} required={packUnconfirmed?["presentation"]:[]} columns={sampleCandidate.columns} values={sampleAliases} errors={errors}
                  onChange={(key,value)=>{setAliases(current=>({...current,[key]:value}));setErrors(current=>({...current,[key]:""}));}}/>
              </details>
            </div>}
            {(file||existing)&&<fieldset className="rs-quantity-mode">
              <legend>¿Cómo están expresadas las cantidades del Excel?</legend>
              <div className="rs-segmented-quantity">
                {([["units","Unidades"],["cases","Cajas"],["excel","Según el Excel"]] as const).map(([mode,label])=>
                  <label key={mode}><input type="radio" name={wizardId+"-quantity"} value={mode} checked={quantityMode===mode}
                    onChange={()=>setRules(current=>({...current,quantityIsCases:mode==="cases",quantityFromUom:mode==="excel",requireNumericPack:true}))}/><span>{label}</span></label>)}
              </div>
              <p className="rs-hint">Esta configuración permite interpretar correctamente las cantidades solicitadas en las órdenes de compra.</p>
              {quantityMode==="excel"&&<SearchCombobox label="Columna de unidad de medida" placeholder="Selecciona una columna" empty="No encontramos esa columna"
                required errorId={errors.uom?wizardId+"-uom":undefined}
                value={unitsColumn?.column}
                options={(sampleCandidate?.columns??[]).map(column=>({id:column.column,label:column.header,group:column.example}))}
                onChange={id=>{const column=sampleCandidate?.columns.find(item=>item.column===id);if(column)setAliases(current=>({...current,uom:column.header}));}}/>}
              {quantityMode==="excel"&&errors.uom&&<p id={wizardId+"-uom"} className="rs-error" role="alert">{errors.uom}</p>}
              {needsQuantity&&errors.quantityUnit&&<p className="rs-error" role="alert">{errors.quantityUnit}</p>}
              {packUnconfirmed&&<p className="rs-hint">Si el Excel carece de unidades por caja, la conversión se completará con la presentación del producto LC al importar.</p>}
            </fieldset>}
            {needsPrice&&<SearchCombobox label="¿A qué corresponde el precio del Excel?" placeholder="Selecciona una opción" empty="Sin coincidencias" required
              options={[{id:0,label:"Precio por unidad"},{id:1,label:"Precio por caja"}]} errorId={errors.priceUnit?wizardId+"-price":undefined}
              onChange={id=>setRules(current=>({...current,pricePerPack:id===1}))}/>}
            {needsPrice&&errors.priceUnit&&<p id={wizardId+"-price"} className="rs-error" role="alert">{errors.priceUnit}</p>}
            {sampleCandidate&&!existing&&typeof rules.pricePerPack==="boolean"&&
              <button type="button" className="rs-button" onClick={()=>setRules(({pricePerPack,...remaining})=>remaining)}>Revisar interpretación del precio</button>}
          </>}
          {step===2&&<FormatVerification form={form} file={file} result={result} mode={quantityMode}
            analysisError={analysisError} busy={busy} columnsConfirmed={!needsQuantity&&!needsPrice&&!recognitionIssue}
            openColumns={()=>goTo(1)} replace={next=>{goTo(1);void inspect(next);}}
            retry={()=>file&&void perform(file)}/>}
          {error&&<p className="rs-error" role="alert">{error}</p>}
          {discard&&<div className="rs-discard" role="alert">Hay cambios sin guardar. <button type="button" onClick={close}>Descartar cambios</button><button type="button" onClick={()=>setDiscard(false)}>Seguir editando</button></div>}
        </div>
      </div>
    </div>
    <footer><span className="rs-step-counter" aria-live="polite">Paso {step+1} de 3</span>
      <button type="button" disabled={busy} onClick={cancel}>Cancelar</button>
      {step>0&&<button type="button" disabled={busy} onClick={()=>goTo(step-1)}><ArrowLeft aria-hidden="true"/>Anterior</button>}
      {step<2?<button className="rs-primary" type="button" onClick={()=>{
        if(configuration(step))goTo(step+1);
        else requestAnimationFrame(()=>bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      }}>Continuar<ArrowRight aria-hidden="true"/></button>:
        <button className="rs-primary" type="button" disabled={busy} onClick={()=>void perform()}><Save aria-hidden="true"/>{busy?"Procesando…":"Guardar formato"}</button>}
    </footer>
  </CommercialMovementDialog>;
}

function FormatVerification({form,file,result,mode,analysisError,busy,columnsConfirmed,openColumns,replace,retry}:{
  form:Draft;file?:File;result?:Preview;mode?:"excel"|"cases"|"units";analysisError:string;busy:boolean;columnsConfirmed:boolean;
  openColumns:()=>void;replace:(file:File)=>void;retry:()=>void;
}) {
  const [expanded,setExpanded]=useState<number[]>([]);
  const [showSource,setShowSource]=useState(false);
  const structure=Boolean(result?.recognized);
  const ordersFound=Boolean(result?.orders&&result.lines);
  const required=Boolean(result&&!result.missing.length&&columnsConfirmed);
  const conversionPending=Boolean(result?.pendingConversions);
  const priced=result?.net!=null&&!conversionPending;
  const ready=structure&&ordersFound&&required&&priced;
  const amount=(value:number|null|undefined)=>value==null?"—":retailMoney.format(value);
  const checks=[
    {ok:structure,label:"Se reconoció la estructura del archivo.",issue:"Revisa la hoja y los encabezados del Excel."},
    {ok:ordersFound,label:"Se identificaron las órdenes y productos.",issue:"Comprueba las columnas de orden, producto y cantidad."},
    {ok:required,label:"Las columnas obligatorias están configuradas.",issue:"Completa las columnas obligatorias en el paso anterior."},
    {ok:priced,label:"Las cantidades y precios se interpretaron correctamente.",issue:conversionPending
      ?"Falta convertir algunas cajas o precios. Confirma la presentación LC al importar."
      :"Revisa si el archivo indica precios para todas las líneas."},
  ];
  const metrics=[
    {icon:ClipboardList,label:"Órdenes detectadas",value:result?.distinctOrders??result?.orders??"—"},
    {icon:Layers3,label:"Líneas de productos",value:result?.lines??"—"},
    {icon:FileSpreadsheet,label:"Códigos Retail diferentes",value:result?.retailCodes??"—"},
    {icon:MapPin,label:"Destinos identificados",value:result?.destinations??"—"},
    {icon:Coins,label:"Importe neto",value:amount(result?.net)},
    {icon:Calculator,label:result?.taxRate===undefined?"IGV":`IGV (${Math.round(result.taxRate*10000)/100} %)`,value:amount(result?.tax)},
    {icon:Coins,label:"Importe total",value:amount(result?.total)},
  ];
  function download() {
    if(!file)return;
    const url=URL.createObjectURL(file);
    const link=document.createElement("a");link.href=url;link.download=file.name;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function toggle(index:number){setExpanded(current=>current.includes(index)?current.filter(item=>item!==index):[...current,index]);}
  return <>
    <div className="rs-verify-banner" data-state={ready?"ok":analysisError?"error":"warning"} role="status">
      <span>{ready?<Check aria-hidden="true"/>:<AlertTriangle aria-hidden="true"/>}</span>
      <div><h3 tabIndex={-1}>{ready?"Formato listo para guardar":result?"Revisa las observaciones del formato":"Formato sin verificar"}</h3>
        <p>{ready?"Se analizó el archivo y se detectó correctamente la información de las órdenes.":analysisError||
          (conversionPending?"El formato conserva los valores originales hasta confirmar la presentación del producto.":"Consulta el panel de validación para revisar lo que falta.")}</p></div>
    </div>
    <div className="rs-verify-file">
      <span className="rs-icon"><FileSpreadsheet aria-hidden="true"/></span>
      <div className="rs-analysis-filename"><strong>{file?.name??"Sin archivo de ejemplo"}</strong>
        <small>{file?`${new Intl.NumberFormat("es-PE",{maximumFractionDigits:1}).format(file.size/1024)} KB · Excel (${file.name.split(".").at(-1)?.toUpperCase()})`:form.name}</small></div>
      {file&&<button type="button" className="rs-button" aria-expanded={showSource} onClick={()=>setShowSource(value=>!value)}><Eye aria-hidden="true"/>Ver archivo</button>}
      <FileButton label={file?"Reemplazar":"Elegir Excel"} onFile={replace} disabled={busy}/>
      <div className="rs-verify-file-badges"><span>Precios: {form.priceIncludesTax?"Con IGV":"Sin IGV"}</span>
        <span>Cantidades: {mode==="excel"?"Según el Excel":mode==="cases"?"Cajas":"Unidades"}</span></div>
    </div>
    {file&&showSource&&<div className="rs-details">
      <button type="button" className="rs-button" onClick={download}><Download aria-hidden="true"/>Descargar Excel completo</button>
      {result?.sheets.slice(0,1).map(sheet=><div className="rs-table rs-analysis-preview" tabIndex={0} aria-label={sheet.name} key={sheet.name}>
        <table><thead><tr>{sheet.rows[0]?.map((cell,index)=><th key={index} scope="col">{cell}</th>)}</tr></thead>
          <tbody>{sheet.rows.slice(1).map((row,index)=><tr key={index}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>)}</tbody></table>
      </div>)}
    </div>}
    <div className="rs-verify-metrics">
      {metrics.map(({icon:Icon,label,value})=><div key={label}><span className="rs-icon"><Icon aria-hidden="true"/></span><div><small>{label}</small><strong>{value}</strong></div></div>)}
    </div>
    <div className="rs-verify-grid">
      <div className="rs-verify-orders">
        <h4>Vista previa de las órdenes</h4>
        {result&&result.lines>0&&<p className="rs-verify-count">{result.distinctOrders??result.orders} órdenes y {result.lines} líneas leídas</p>}
        {result?.interpreted?.length?<table className="rs-verify-table">
          <thead><tr><th scope="col">N.º de orden</th><th scope="col">Destino</th><th scope="col">Productos</th><th scope="col">Importe neto</th></tr></thead>
          {result.interpreted.map((order,index)=><tbody key={index}><tr>
            <th scope="row"><button type="button" aria-expanded={expanded.includes(index)} onClick={()=>toggle(index)}>
              <ChevronRight aria-hidden="true"/>{order.number}</button></th>
            <td>{order.destination||"—"}</td><td>{order.products}</td><td>{amount(order.net)}</td></tr>
            {expanded.includes(index)&&<tr><td colSpan={4} className="rs-verify-lines">
              <table aria-label={`Productos de ${order.number}`}><thead><tr>{["Código Retail","Descripción","Cantidad solicitada","Unidad de medida","Precio unitario","Importe neto"].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{order.lines.map((line,index)=><tr key={index}>
                  <td>{line.code||"—"}</td><td>{line.description||"—"}</td><td>{line.quantity}</td><td>{line.uom||"—"}</td>
                  <td>{amount(line.unitPrice)}</td><td>{line.conversionPending?"Conversión pendiente":amount(line.net)}</td>
                </tr>)}</tbody></table></td></tr>}
          </tbody>)}
        </table>:<p className="rs-hint">{busy?"Procesando el Excel…":"Aún no hay órdenes interpretadas."}</p>}
        {result&&result.orders>(result.interpreted?.length??0)&&<p className="rs-hint">Se muestran las primeras {result.interpreted?.length} órdenes de la muestra.</p>}
      </div>
      <section className="rs-verify-validation" aria-label="Validación del formato">
        <h4>Validación del formato</h4>
        <ul>{checks.map(({ok,label,issue},index)=><li key={label} data-state={ok?"ok":analysisError||result&&index<3?"error":"warning"}>
          {ok?<Check aria-hidden="true"/>:<AlertTriangle aria-hidden="true"/>}<span>{ok?label:issue}</span></li>)}</ul>
        {!ready&&<button type="button" className="rs-button" onClick={openColumns}>Revisar columnas</button>}
        {file&&!result&&!busy&&<button type="button" className="rs-button" onClick={retry}><RefreshCw aria-hidden="true"/>Reintentar prueba</button>}
      </section>
    </div>
  </>;
}

function MappingTable({items,required,columns,values,errors,onChange}:{
  items:string[][];required:string[];columns:{header:string;column:number;example?:string}[];
  values:Record<string,string[]>;errors:Record<string,string>;onChange:(key:string,value:string)=>void;
}) {
  const id=useId();
  return <table className="rs-column-mapping">
    <thead><tr><th scope="col">Información que necesita el sistema</th><th scope="col">Columna del Excel</th><th scope="col">Estado</th></tr></thead>
    <tbody>{items.map(([key,label])=>{
      const current=columns.find(column=>values[key]?.some(alias=>normalizeSearch(alias)===normalizeSearch(column.header)));
      const must=required.includes(key);
      const problem=errors[key];
      return <tr key={key}><th scope="row">{label}{must&&<span className="rs-required"> *</span>}</th><td>
        <SearchCombobox label={`Columna para ${label}`} placeholder="Selecciona una columna" empty="No encontramos esa columna"
          required={must} errorId={problem?id+"-"+key:undefined} value={current?.column??-1}
          options={[{id:-1,label:"Sin asociar"},...columns.map(column=>({id:column.column,label:column.header,group:column.example}))]}
          onChange={option=>onChange(key,columns.find(column=>column.column===option)?.header??"")}/>
        {current?.example&&<small className="rs-hint">Ejemplo: {current.example}</small>}
        {problem&&<small className="rs-error" id={id+"-"+key} role="alert">{problem}</small>}
      </td><td><span className={`rs-status${current&&!problem?" is-active":""}`}>{problem?"Revisar":current?"Asociada":must?"Pendiente":"Opcional"}</span></td></tr>;
    })}</tbody>
  </table>;
}

function MappingEditor({existing,kind,formats,close,saved}:{existing:Mapping;kind:"products"|"locations";formats:Format[];close:()=>void;saved:(message:string)=>void}) {
  const [data,setData]=useState(existing);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [discard,setDiscard]=useState(false);
  const product=kind==="products";
  const update=(patch:Partial<Mapping>)=>setData(current=>({...current,...patch}));
  const cancel=()=>{if(!busy){if(data!==existing)setDiscard(true);else close();}};
  async function save() {
    const issues:Record<string,string>={};
    if(!data.formatId)issues.format="Selecciona una cadena comercial.";
    if(product){
      if(!data.externalCode?.trim()&&!data.ean?.trim())issues.externalCode="Completa el código Retail o el EAN.";
      if(!data.productCode?.trim())issues.productCode="Completa el código interno del producto.";
    }else{
      if(!data.externalClient?.trim())issues.externalClient="Completa el cliente externo tal como figura en la OC.";
      if(!data.clientId)issues.clientId="Selecciona el cliente interno.";
      if(!data.sellerCode?.trim())issues.sellerCode="Completa el código comercial.";
    }
    setErrors(issues);
    if(Object.keys(issues).length)return;
    setBusy(true);setError("");
    try {
      const payload=product?{externalCode:"",ean:"",presentation:"",...data}:{destinationCode:"",destination:"",deliveryAddress:"",...data};
      await call(`/mappings/${kind}${existing.id?"/"+existing.id:""}`,write(existing.id?"PUT":"POST",payload));
      saved(product?"La equivalencia se guardó correctamente.":"El destino se guardó correctamente.");
    }catch(ex){setError(feedback(ex));}
    finally{setBusy(false);}
  }
  function text(key:keyof Mapping,label:string,length:number) {
    return <Field label={label} error={errors[key]}><input maxLength={length} value={String(data[key]??"")} onChange={event=>update({[key]:event.target.value})}/></Field>;
  }
  return <CommercialMovementDialog className="rs-dialog rs-mapping-dialog"
    title={`${existing.id?"Editar":"Nuevo"} ${product?"vínculo de producto":"destino"}`}
    period={product?"Puedes vincular el mismo código Retail a varios productos LC.":"Usa los datos con los que el destino figura en la orden de compra."} close={cancel}>
    <div className="cm-body"><div className="rs-grid">
      <div><SearchCombobox label="Cadena / formato (obligatorio)" placeholder="Seleccionar" empty="No encontramos formatos"
        options={formats.map(row=>({id:row.id,label:`${row.retailer} · ${row.name}`}))} value={data.formatId||undefined}
        onChange={id=>update({formatId:id})}/>
        {errors.format&&<small className="rs-error" role="alert">{errors.format}</small>}</div>
      {product?<>{text("externalCode","Código Retail",100)}{text("ean","EAN",40)}{text("presentation","Presentación",100)}
        {text("productCode","Código de producto LC (obligatorio)",30)}</>:<>
        {text("externalClient","Cliente externo (obligatorio)",160)}{text("destinationCode","Código de destino",100)}
        {text("destination","Nombre del local",200)}
        <ClientPicker existing={existing} error={errors.clientId} change={clientId=>update({clientId})}/>
        {text("deliveryAddress","Dirección de entrega",300)}{text("sellerCode","Código comercial (obligatorio)",30)}
        {!!existing.id&&<label className="rs-check"><input type="checkbox" checked={data.active} onChange={event=>update({active:event.target.checked})}/>Destino activo</label>}
      </>}
    </div>
    {product&&!!existing.id&&!existing.active&&<p className="rs-hint">Al guardar esta equivalencia, volverá a estar activa.</p>}
    {error&&<p role="alert" className="rs-error">{error}</p>}
    {discard&&<div className="rs-discard" role="alert">Hay cambios sin guardar. <button type="button" onClick={close}>Descartar cambios</button><button type="button" onClick={()=>setDiscard(false)}>Seguir editando</button></div>}
    </div>
    <footer><button type="button" disabled={busy} onClick={cancel}>Cancelar</button>
      <button type="button" className="rs-primary" disabled={busy} onClick={()=>void save()}>{busy?"Guardando…":"Guardar asociación"}</button></footer>
  </CommercialMovementDialog>;
}

function ClientPicker({existing,error,change}:{existing:Mapping;error?:string;change:(id:number)=>void}) {
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState(existing.clientId);
  const [clients,setClients]=useState<{id:number;code:string;name:string}[]>(existing.clientId?[{id:existing.clientId,code:existing.clientCode??"",name:existing.client??""}]:[]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(query.trim().length<2)return;
    const abort=new AbortController();
    setFailed(false);
    const timer=setTimeout(async()=>{
      try{const response=await fetch(`/api/clients?q=${encodeURIComponent(query.trim())}`,{signal:abort.signal});
        if(!response.ok)throw Error();
        const rows=await response.json() as typeof clients;
        if(!abort.signal.aborted)setClients(previous=>[...previous.filter(row=>row.id===selected&&!rows.some(candidate=>candidate.id===selected)),...rows]);
      }catch{if(!abort.signal.aborted)setFailed(true);}
    },200);
    return()=>{clearTimeout(timer);abort.abort();};
  },[query,selected]);
  return <div><SearchCombobox label="Cliente interno (obligatorio)" placeholder="Buscar por código o razón social"
    empty={failed?"No se pudo buscar. Vuelve a escribir para reintentar.":"Escribe dos caracteres o revisa la búsqueda."}
    options={clients.map(row=>({id:row.id,label:`${row.code} · ${row.name}`}))} value={selected}
    onQueryChange={setQuery} onChange={id=>{setSelected(id);change(id);}}/>
    {error&&<small className="rs-error" role="alert">{error}</small>}</div>;
}
