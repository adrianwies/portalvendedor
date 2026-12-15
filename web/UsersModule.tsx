import { useEffect, useState } from "react";
import { RecordPicker } from "./RecordPicker";
import { HorizontalScroller } from "./HorizontalScroller";
import "./users-module.css";
import "./user-multicode.css";
import { showToast } from "./Toast";
import { CommercialMovementDialog } from "./CommercialMovementDialog";

const portfolioPermissions=[
  ["Read","Consultar carteras"],["Transfer","Preparar transferencias"],["Import","Leer distribuciones Excel"],
  ["Confirm","Confirmar cambios"],["Reverse","Revertir operaciones"],
];

const api = async (path: string, init?: RequestInit) => {
  const r = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!r.ok) { const message=(await r.json().catch(()=>({message:"No se pudo completar la operación."}))).message; showToast(message,"error"); throw Error(message); }
  return r.json();
};

export function UsersModule({openPortfolio}:{openPortfolio?:(sellerId:number)=>void}={}) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<any | null>(null);
  const [message, setMessage] = useState("");
  const [retiring,setRetiring]=useState<{id:number;name:string;current:number;future:number}>();
  const [keepPending,setKeepPending]=useState(false);
  const [editingRights,setEditingRights]=useState<{id:number;name:string;rights:string[]}>();
  const [accountBusy,setAccountBusy]=useState(false);
  const load = () => api("/users").then(setRows);
  async function updateStatus(id:number,name:string,active:boolean,keep=false){
    setAccountBusy(true);
    try{
      const response=await fetch("/api/workflow/users/"+id+"/status",{
        method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({active,keepPending:keep}),
      });
      const data=await response.json();
      if(data.code==="PortfolioPending"){
        setKeepPending(false);setRetiring({id,name,current:data.current,future:data.future});return;
      }
      if(!response.ok)throw Error(data.message);
      setRetiring(undefined);
      showToast(active?"Cuenta activada.":"Cuenta desactivada.",active?"success":"warning");
      await load();
    }catch(e){showToast((e as Error).message,"error");}finally{setAccountBusy(false);}
  }
  useEffect(() => {
    void load();
  }, []);
  const filtered = rows.filter((x) =>
    `${x.userName} ${(x.sellerCodes || []).join(" ")} ${(x.sellerNames || []).join(" ")}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <section className="entity-page users-page">
      <div className="entity-heading">
        <div>
          <span>SEGURIDAD</span>
          <h1>Usuarios y accesos</h1>
          <p>Administra perfiles de ventas, aprobaciones, facturación y almacén.</p>
        </div>
        <div>
          <button className="primary-action" onClick={() => setEditing({})}>＋ Nuevo usuario</button>
        </div>
      </div>
      <div className="entity-tools">
        <label>
          <span>⌕</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por usuario, código o vendedor"
          />
        </label>
        <small>{filtered.length} cuenta(s)</small>
      </div>
      <HorizontalScroller className="entity-list">
        <table>
          <thead>
            <tr>
              <th>Usuario</th>
              <th>Perfil</th>
              <th>Cód. vendedor</th>
              <th>Vendedor asociado</th>
              <th>Órdenes</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((x) => (
              <tr key={x.id}>
                <td>
                  <b>{x.userName}</b>
                </td>
                <td>{x.role === "Admin" ? "Administrador" : x.role === "Approver" ? `Aprobación · ${x.approvalArea === "Credits" ? "Créditos" : x.approvalArea === "Commercial" ? "Comercial" : "Sin asignar"}` : x.role === "Billing" ? "Facturación" : x.role === "Warehouse" ? "Almacén" : "Vendedor"}</td>
                <td>
                  <div className="multi-code-list">
                    {x.sellerCodes?.length
                      ? x.sellerCodes.map((code: string) => (
                          <span key={code}>{code}</span>
                        ))
                      : "—"}
                  </div>
                </td>
                <td>
                  {x.sellerNames?.length ? x.sellerNames.join(" · ") : "—"}
                </td>
                <td>
                  <span className="order-count">{x.orders}</span>
                </td>
                <td>
                  <span className={x.active ? "active-chip" : "inactive-chip"}>
                    {x.active ? "Activo" : "Inactivo"}
                  </span>
                </td>
                <td>
                  <div className="user-row-actions">
                    <button className="edit-row" onClick={() => setEditing(x)}>Editar</button>
                    {x.role!=="Admin"&&<button className="edit-row" disabled={accountBusy} onClick={async()=>{
                      try{setEditingRights({id:x.id,name:x.userName,rights:await api("/commercial-portfolio/access/"+x.id)});}catch{}
                    }}>Cartera</button>}
                    {x.role !== "Admin" && (
                    <button
                      className="edit-row"
                      disabled={accountBusy}
                      onClick={()=>void updateStatus(x.id,x.userName,!x.active)}
                    >
                      {x.active ? "Desactivar" : "Activar"}
                    </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </HorizontalScroller>
      {retiring&&<CommercialMovementDialog title="Desactivar cuenta con cartera" period={retiring.name} close={()=>{if(!accountBusy)setRetiring(undefined)}} className="portfolio-dialog">
        <div className="portfolio-dialog-body">
          <p>{retiring.current} clientes vigentes · {retiring.future} clientes con asignaciones programadas.</p>
          {retiring.future>0?<p>Revisa las asignaciones programadas antes de desactivar esta cuenta.</p>:
            <label className="portfolio-confirm"><input type="checkbox" checked={keepPending} onChange={e=>setKeepPending(e.target.checked)}/>Confirmo que los clientes quedarán pendientes de reasignación.</label>}
        </div>
        <footer className="portfolio-dialog-footer"><span/>
          {openPortfolio&&<button type="button" className="secondary" disabled={accountBusy} onClick={()=>openPortfolio(retiring.id)}>Redistribuir cartera</button>}
          {retiring.future===0&&<button type="button" disabled={!keepPending||accountBusy} onClick={()=>void updateStatus(retiring.id,retiring.name,false,true)}>Desactivar cuenta</button>}
        </footer>
      </CommercialMovementDialog>}
      {editingRights&&<CommercialMovementDialog title="Permisos de cartera" period={editingRights.name} close={()=>{if(!accountBusy)setEditingRights(undefined)}} className="portfolio-dialog">
        <div className="portfolio-dialog-body">{portfolioPermissions.map(([key,label])=><label className="portfolio-confirm" key={key}>
          <input type="checkbox" checked={editingRights.rights.includes(key)} disabled={accountBusy} onChange={e=>setEditingRights({...editingRights,rights:e.target.checked?[...editingRights.rights,key]:editingRights.rights.filter(right=>right!==key)})}/>{label}
        </label>)}</div>
        <footer className="portfolio-dialog-footer"><span/><button type="button" disabled={accountBusy} onClick={async()=>{
          setAccountBusy(true);
          try{await api("/commercial-portfolio/access/"+editingRights.id,{method:"PUT",body:JSON.stringify(editingRights.rights)});setEditingRights(undefined);showToast("Permisos de cartera actualizados.","success");}catch{}finally{setAccountBusy(false);}
        }}>Guardar permisos</button></footer>
      </CommercialMovementDialog>}
      {editing && (
        <UserForm
          user={editing.id ? editing : undefined}
          close={() => setEditing(null)}
          saved={() => {
            const updated=Boolean(editing.id);
            setEditing(null);
            showToast(updated ? "Usuario actualizado correctamente." : "Usuario creado correctamente.","success");
            load();
          }}
        />
      )}
    </section>
  );
}

function UserForm({ user, close, saved }: { user?: any; close: () => void; saved: () => void }) {
  const [v, setV] = useState({
    userName: user?.userName ?? "",
    password: "",
    role: user?.role ?? "Seller",
    sellerCodes: (user?.sellerCodes ?? []) as string[],
    approvalArea: user?.approvalArea ?? "",
    active: user?.active ?? true,
  });
  const [selected, setSelected] = useState<{ code: string; name: string }[]>(
    (user?.sellerCodes ?? []).map((code: string, index: number) => ({ code, name: user?.sellerNames?.[index] ?? code })),
  );
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState("");
  const [usernameState,setUsernameState]=useState<"idle"|"checking"|"available"|"taken">("idle");
  const [mixedWarning, setMixedWarning] = useState(false);
  const differentPeople =
    new Set(
      selected
        .map((x) => x.name.trim().split(/\s+/)[0]?.toLocaleLowerCase())
        .filter(Boolean),
    ).size > 1;
  useEffect(()=>{const name=v.userName.trim();if(!name){setUsernameState("idle");return;}if(user&&name.toLocaleLowerCase()===user.userName.trim().toLocaleLowerCase()){setUsernameState("available");return;}setUsernameState("checking");const timer=window.setTimeout(()=>{void api(`/users/username-availability?username=${encodeURIComponent(name)}${user?`&excludeId=${user.id}`:""}`).then(x=>setUsernameState(x.available?"available":"taken")).catch(()=>setUsernameState("idle"));},400);return()=>window.clearTimeout(timer);},[v.userName,user?.id]);
  return (
    <div className="entity-backdrop">
      <div className="entity-dialog user-dialog">
        <header>
          <div>
            <h2>{user ? "Editar usuario" : "Nuevo usuario"}</h2>
            <p>{user ? "Actualiza su nombre, perfil, estado y códigos de vendedor." : "Asigna una cuenta personal y sus códigos de vendedor."}</p>
          </div>
          <button onClick={close}>×</button>
        </header>
        <form
          className="entity-form"
          onInvalid={(e) => { e.preventDefault(); showToast("Completa los campos obligatorios. La contraseña debe tener al menos 8 caracteres.", "warning"); }}
          onSubmit={async (e) => {
            e.preventDefault();
            if(usernameState==="taken"||usernameState==="checking")return;
            if (differentPeople && !mixedWarning) {
              setMixedWarning(true);
              showToast("Los códigos seleccionados parecen pertenecer a personas distintas. Confirma para continuar.", "warning");
              return;
            }
            try {
              await api(user ? `/workflow/users/${user.id}` : "/workflow/users", { method: user ? "PUT" : "POST", body: JSON.stringify(v) });
              saved();
            } catch (e: any) {
              setError(e.message);
            }
          }}
        >
          <label>
            Usuario
            <input
              required
              value={v.userName}
              onChange={(e) => setV({ ...v, userName: e.target.value })}
              autoComplete="off"
            />
            <small className={`username-status ${usernameState}`}>{usernameState==="checking"?"Comprobando disponibilidad…":usernameState==="taken"?"Este nombre de usuario ya está en uso":usernameState==="available"&&(!user||v.userName.trim().toLocaleLowerCase()!==user.userName.trim().toLocaleLowerCase())?"Nombre de usuario disponible":""}</small>
          </label>
          <label>
            {user ? "Nueva contraseña" : "Contraseña"}
            <input
              required={!user}
              minLength={8}
              type="password"
              value={v.password}
              onChange={(e) => setV({ ...v, password: e.target.value })}
              autoComplete="new-password"
            />
            <small>{user ? "Déjala vacía para conservar la contraseña actual." : "Mínimo 8 caracteres."}</small>
          </label>
          <label>
            Perfil
            <select
              value={v.role}
              onChange={(e) => {
                const role = e.target.value;
                setV({
                  ...v,
                  role,
                  sellerCodes: role === "Seller" ? v.sellerCodes : [],
                  approvalArea: "",
                });
                if (role !== "Seller") setSelected([]);
              }}
            >
              <option value="Seller">Vendedor</option>
              <option value="Approver">Aprobador de pedidos</option>
              <option value="Billing">Facturación</option>
              <option value="Warehouse">Almacén</option>
              <option value="Admin">Administrador</option>
            </select>
          </label>
          {v.role === "Approver" && <label className="wide">Responsabilidad de aprobación<select value={v.approvalArea} onChange={e=>setV({...v,approvalArea:e.target.value})} required><option value="">Seleccionar responsabilidad</option><option value="Credits">Créditos</option><option value="Commercial">Comercial</option></select><small>La responsabilidad pertenece al rol, no a la persona. Puedes reasignarla desde esta pantalla.</small></label>}
          {v.role === "Seller" && (
            <label className="wide">
              Códigos de vendedor
              <button
                className="multi-seller-add"
                type="button"
                onClick={() => setPicker(true)}
              >
                ＋ Agregar código
              </button>
              <div className="selected-sellers">
                {selected.map((seller) => (
                  <div key={seller.code}>
                    <span>
                      <b>{seller.code}</b>
                      <small>{seller.name}</small>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = selected.filter(
                          (x) => x.code !== seller.code,
                        );
                        setSelected(next);
                        setV({ ...v, sellerCodes: next.map((x) => x.code) });
                        setMixedWarning(false);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
                {!selected.length && (
                  <p>
                    Selecciona uno o varios códigos, por ejemplo Licores y
                    Alimentos.
                  </p>
                )}
              </div>
            </label>
          )}
          {user && (
            <label className="wide user-active-field">
              <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />
              <span>Cuenta activa</span>
            </label>
          )}
          {mixedWarning && (
            <div className="mixed-warning">
              <b>Los vendedores parecen ser personas diferentes.</b>
              <span>
                Seleccionaste {selected.map((x) => x.name).join(" y ")}. Revisa
                la selección o pulsa “Crear de todos modos”.
              </span>
            </div>
          )}
          {error && <div className="user-form-error">{error}</div>}
          <footer>
            <button type="button" className="outline-action" onClick={close}>
              Cancelar
            </button>
            <button disabled={usernameState==="taken"||usernameState==="checking"}>
              {mixedWarning ? (user ? "Guardar de todos modos" : "Crear de todos modos") : (user ? "Guardar cambios" : "Crear usuario")}
            </button>
          </footer>
        </form>
        {picker && (
          <RecordPicker
            kind="seller"
            multiple
            initialSelected={selected}
            close={() => setPicker(false)}
            choose={() => {}}
            chooseMany={(rows) => {
              const next = rows.map((row) => ({
                code: row.code,
                name: row.name,
              }));
              setSelected(next);
              setV({ ...v, sellerCodes: next.map((x) => x.code) });
              setMixedWarning(false);
              setPicker(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
