import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, Info, Layers3, Package, Search, UserRound, X } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { SearchCombobox } from "./SearchCombobox";
import { matchesSearch } from "./search-text";
import { showToast } from "./Toast";
import "./sales-code-configuration.css";

type Group = { id: number; name: string; channel: boolean };
type SaleCode = { code: string; description: string; groupId: number | null };
type Catalog = { groups: Group[]; codes: SaleCode[] };

const endpoint = "/api/reports/sales-tracking/groups";
const displayName = (group: Group) => group.channel ? group.name.toLocaleUpperCase("es")
  : group.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("es").replace(/(^|[\s-])\p{L}/gu, letter=>letter.toLocaleUpperCase("es"));

async function readResponse(response: Response, fallback: string) {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.message || fallback);
  return result;
}

export function SalesCodeConfiguration({ close, saved }: { close: () => void; saved: () => void }) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [channel, setChannel] = useState(false);
  const [groupId, setGroupId] = useState<number>();
  const [unassigned, setUnassigned] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const [changes, setChanges] = useState<Record<string, number | null>>({});
  const [moveTarget, setMoveTarget] = useState<number>();
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const saving = useRef(false);

  useEffect(() => {
    const request = new AbortController();
    fetch(endpoint, { signal: request.signal })
      .then(response => readResponse(response, "No se pudo cargar el catálogo de códigos."))
      .then(setCatalog)
      .catch(error => { if (!request.signal.aborted) setError(error.message); });
    return () => request.abort();
  }, [retry]);

  const destinations = catalog?.groups ?? [];
  const groups = destinations.filter(group => channel
    ? group.channel && ["RETAIL", "OFICINA"].includes(group.name.toUpperCase())
    : !group.channel);
  const group = groups.find(item => item.id === groupId);
  const codes = catalog?.codes ?? [];
  const owner = (code: SaleCode) => Object.hasOwn(changes, code.code) ? changes[code.code] : code.groupId;
  const ownerName = (id: number | null) => {
    const destination=destinations.find(item=>item.id===id);
    return destination?displayName(destination):id===null?"Sin asignar":"Asociación registrada";
  };
  const associated = group ? codes.filter(code => owner(code) === group.id) : [];
  const available = group ? codes.filter(code => owner(code) !== group.id && (!unassigned || owner(code) === null)) : [];
  const pending = codes.flatMap(code => owner(code) === code.groupId ? [] : [{
    code: code.code, previousGroupId: code.groupId, groupId: owner(code),
  }]);
  const added = pending.filter(item => item.previousGroupId === null).length;
  const removed = pending.filter(item => item.groupId === null).length;
  const moved = pending.length - added - removed;
  const fromCatalog = available.filter(code => selected.has(code.code));
  const fromAssigned = associated.filter(code => selected.has(code.code));
  const otherDestinations = destinations.filter(item => item.id !== groupId &&
    (!item.channel || ["RETAIL", "OFICINA"].includes(item.name.toUpperCase())));

  function selectGroup(id?: number) {
    setGroupId(id);
    setSelected(new Set());
    setMoving(false);
    setMoveTarget(undefined);
  }

  function selectCodes(items: SaleCode[], checked: boolean) {
    setSelected(previous => {
      const next = new Set(previous);
      for (const item of items) {
        if (checked) next.add(item.code);
        else next.delete(item.code);
      }
      return next;
    });
  }

  function stage(items: SaleCode[], destination: number | null) {
    if (!items.length || saving.current) return;
    const reassigned = items.filter(item => owner(item) !== null);
    if (reassigned.length) {
      const origins = new Map<string, string[]>();
      for (const item of reassigned) {
        const name = ownerName(owner(item));
        origins.set(name, [...(origins.get(name) ?? []), item.code]);
      }
      const summary = [...origins].map(([name, list]) => name + ": " + list.join(", ")).join("\n");
      const action = destination === null ? "¿Retirar estas asociaciones?" : "¿Mover los códigos a " + ownerName(destination) + "?";
      if (!window.confirm(action + "\n\nOrigen en la vista previa:\n" + summary + "\n\nLos cambios se aplicarán al guardar.")) return;
    }
    setChanges(previous => {
      const next = { ...previous };
      for (const item of items) {
        if (item.groupId === destination) delete next[item.code];
        else next[item.code] = destination;
      }
      return next;
    });
    setSelected(new Set());
    setMoving(false);
    setNotice(items.length + (items.length === 1 ? " código actualizado" : " códigos actualizados") + " en la vista previa.");
  }

  function requestClose() {
    if (saving.current) return;
    if (pending.length && !window.confirm("Hay cambios sin guardar. ¿Quieres salir y descartarlos?")) return;
    close();
  }

  async function save() {
    if (!pending.length || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pending),
      });
      await readResponse(response, "No se pudieron guardar las asociaciones.");
      showToast("Cambios de códigos de venta guardados.", "success");
      saved();
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudieron guardar las asociaciones.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function tab(value: boolean) {
    setChannel(value);
    selectGroup();
  }

  function panelProps(items: SaleCode[]) {
    return {
      items, selected, selectCodes, ownerName: (code: SaleCode) => ownerName(owner(code)),
      changed: (code: SaleCode) => owner(code) !== code.groupId,
    };
  }

  return <CommercialMovementDialog title="Gestionar códigos de venta" className="sc-dialog"
    icon={<Layers3 className="sc-title-icon" aria-hidden="true"/>}
    period="Asigna, mueve o retira códigos de un vendedor o canal comercial."
    close={requestClose}>
    <div className="sc-navigation" role="group" aria-label="Tipo de asociación">
      <button type="button" aria-pressed={!channel} disabled={busy} onClick={() => tab(false)}><UserRound/>Vendedores</button>
      <button type="button" aria-pressed={channel} disabled={busy} onClick={() => tab(true)}><Layers3/>Canales comerciales</button>
    </div>
    <div className="cm-body sc-body" aria-busy={busy}>
      {error && <p className="sc-error" role="alert">{error}{catalog && " Tus cambios siguen pendientes."}</p>}
      {!catalog ? <div className="sc-empty">
        {error ? <button type="button" onClick={() => { setError(""); setRetry(value => value + 1); }}>Reintentar</button>
          : <p role="status">Cargando códigos de venta…</p>}
      </div> : <fieldset className="sc-fields" disabled={busy}>
        <legend className="sc-hidden">Asignaciones de códigos de venta</legend>
        <div className="sc-context">
          <div>
            <p className="sc-callout"><Info aria-hidden="true"/><span>{!channel
              ? "Cada código puede pertenecer a un vendedor o a un canal comercial."
              : group?.name.toUpperCase() === "RETAIL"
                ? "Los códigos asignados a este canal contabilizan únicamente las ventas de LICORES. Los productos de Alimentos y Limpieza mantienen su clasificación correspondiente."
                : group?.name.toUpperCase() === "OFICINA"
                  ? "Las ventas de los códigos asignados a este canal se contabilizan en Oficina, independientemente de la categoría del producto."
                  : "RETAIL y OFICINA se administran por código de venta y no requieren cuentas de usuario."}</span></p>
            <div className="sc-destination">
              <SearchCombobox key={String(channel)} label={channel ? "Canal comercial" : "Vendedor"}
                placeholder={channel?"Selecciona o busca un canal":"Selecciona o busca un vendedor"}
                empty={channel?"No se encontraron canales comerciales":"No se encontraron vendedores"}
                options={groups.map(item=>({id:item.id,label:displayName(item),searchText:item.name}))}
                value={groupId} onChange={selectGroup} disabled={busy}/>
            </div>
          </div>
          <details className="sc-rules">
            <summary>Reglas de clasificación</summary>
            <ul>
              <li><b>OFICINA:</b> tiene prioridad sobre las categorías.</li>
              <li><b>ALIMENTOS:</b> se clasifica por producto e incluye MENAJE.</li>
              <li><b>LIMPIEZA:</b> se clasifica por producto.</li>
              <li><b>RETAIL:</b> solo LICORES de los códigos asignados.</li>
              <li><b>Vendedores:</b> según las asociaciones y reglas históricas vigentes.</li>
              <li><b>OTROS:</b> agrupa los vendedores definidos en el seguimiento. Los movimientos sin asociación se señalan para revisión.</li>
            </ul>
          </details>
        </div>
        {!group ? <p className="sc-empty">Selecciona un vendedor o canal para gestionar sus códigos.</p> :
          <div className="sc-workbench">
            <CodePanel key={"catalog-" + group.id} title="Catálogo de códigos" icon={<Package/>} {...panelProps(available)}
              searchLabel="Buscar en el catálogo" filter={<label className="sc-check"><input type="checkbox" checked={unassigned}
                onChange={event => {
                  setUnassigned(event.target.checked);
                  selectCodes(available, false);
                }}/>Solo códigos sin asignar</label>}/>
            <div className="sc-transfer" role="group" aria-label="Acciones sobre códigos">
              <button type="button" disabled={!fromCatalog.length} onClick={() => stage(fromCatalog, group.id)}><ArrowRight/>Asignar</button>
              <button type="button" disabled={!fromAssigned.length} onClick={() => stage(fromAssigned, null)}><ArrowLeft/>Retirar</button>
              <button type="button" disabled={!fromAssigned.length || !otherDestinations.length} aria-expanded={moving}
                onClick={() => setMoving(value => !value)}><ArrowLeftRight/>Mover a</button>
              <p className="sc-muted">Selecciona códigos del catálogo para asignar, o códigos asignados para retirar o mover.</p>
            </div>
            <CodePanel key={"assigned-" + group.id} title={"Códigos asignados a " + displayName(group)} icon={channel ? <Layers3/> : <UserRound/>}
              {...panelProps(associated)} searchLabel="Buscar en códigos asignados"/>
            {moving && <div className="sc-move">
              <SearchCombobox autoFocus label="Destino del movimiento" placeholder="Selecciona o busca un destino"
                empty="No se encontraron destinos"
                options={otherDestinations.map(item=>({id:item.id,label:displayName(item),group:item.channel?"Canal comercial":"Vendedor"}))}
                value={moveTarget} onChange={setMoveTarget} disabled={busy}/>
              <button type="button" disabled={!moveTarget || !fromAssigned.length}
                onClick={() => { if (moveTarget) stage(fromAssigned, moveTarget); }}>Revisar movimiento</button>
            </div>}
          </div>}
      </fieldset>}
      <p className="sc-hidden" role="status">{notice}</p>
    </div>
    <footer className="sc-footer">
      <div aria-live="polite">
        <strong>{selected.size} seleccionados</strong>
        <small>{pending.length ? added + " por asignar · " + removed + " por retirar · " + moved + " por mover" : "Sin cambios pendientes"}</small>
      </div>
      <button type="button" disabled={busy} onClick={requestClose}>Cancelar</button>
      <button type="button" className="sc-save" disabled={busy || !pending.length} onClick={save}>
        <Check aria-hidden="true"/>{busy ? "Guardando…" : error && pending.length ? "Reintentar guardado" : "Guardar cambios"}
      </button>
    </footer>
  </CommercialMovementDialog>;
}

function SearchField({label,value,onChange}:{label:string;value:string;onChange:(value:string)=>void}) {
  const input=useRef<HTMLInputElement>(null);
  return <div className="sc-search"><Search aria-hidden="true"/>
    <input ref={input} type="search" aria-label={label} placeholder={label} value={value} onChange={event=>onChange(event.target.value)}/>
    {value&&<button type="button" aria-label={`Limpiar búsqueda: ${label}`}
      onClick={()=>{onChange("");input.current?.focus();}}><X aria-hidden="true"/></button>}
  </div>;
}

function CodePanel({title,icon,items,selected,selectCodes,ownerName,changed,searchLabel,filter}:{
  title:string;icon:ReactNode;items:SaleCode[];selected:Set<string>;
  selectCodes:(items:SaleCode[],checked:boolean)=>void;ownerName:(code:SaleCode)=>string;
  changed:(code:SaleCode)=>boolean;searchLabel:string;filter?:ReactNode;
}) {
  const heading=useId();
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(0);
  const results=items.filter(code=>matchesSearch(search,code.code,code.description));
  const pageCount=Math.max(1,Math.ceil(results.length/7));
  const index=Math.min(page,pageCount-1);
  const visible=results.slice(index*7,index*7+7);
  const checked=visible.length>0&&visible.every(code=>selected.has(code.code));
  const count=items.filter(code=>selected.has(code.code)).length;
  const updateSearch=(value:string)=>{setSearch(value);setPage(0);};
  return <section className="sc-panel" aria-labelledby={heading}>
    <h3 id={heading}>{icon}<span>{title}</span><b>{items.length}</b></h3>
    <SearchField label={searchLabel} value={search} onChange={updateSearch}/>
    <div className="sc-panel-filters">{filter}<small role="status">{results.length} resultados · {count} seleccionados</small></div>
    {visible.length ? <>
      <table className="sc-table">
        <thead><tr>
          <th scope="col"><input type="checkbox" aria-label={"Seleccionar esta página: "+title}
            checked={checked} ref={input=>{if(input)input.indeterminate=!checked&&visible.some(code=>selected.has(code.code));}}
            onChange={event=>selectCodes(visible,event.target.checked)}/></th>
          <th scope="col">Código</th><th scope="col">Descripción y asociación</th>
        </tr></thead>
        <tbody>{visible.map(code=><tr key={code.code} data-selected={selected.has(code.code)}>
          <td><input type="checkbox" aria-label={code.code+" — "+(code.description||"Sin descripción")}
            checked={selected.has(code.code)} onChange={event=>selectCodes([code],event.target.checked)}/></td>
          <th scope="row">{code.code}</th><td>{code.description||"Sin descripción"}
            <div className="sc-tags"><small>{ownerName(code)}</small>{changed(code)&&<small className="sc-pending">Pendiente</small>}</div>
          </td>
        </tr>)}</tbody>
      </table>
      <div className="sc-pagination">
        <button type="button" disabled={index===0} onClick={()=>setPage(index-1)}>Anterior</button>
        <small>{index*7+1}–{Math.min((index+1)*7,results.length)} de {results.length}</small>
        <button type="button" disabled={index+1>=pageCount} onClick={()=>setPage(index+1)}>Siguiente</button>
      </div>
    </> : <div className="sc-empty">
      <p>{search ? "No hay códigos que coincidan con la búsqueda." : "No hay códigos en este panel con los filtros actuales."}</p>
      {search && <button type="button" onClick={()=>updateSearch("")}>Limpiar filtro</button>}
    </div>}
  </section>;
}
