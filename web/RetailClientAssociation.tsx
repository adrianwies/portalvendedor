import { useEffect, useId, useRef, useState } from "react";
import { Check, MapPin, Plus, Save, Store, Users, X } from "lucide-react";
import { CommercialMovementDialog } from "./CommercialMovementDialog";
import { ClientForm } from "./EntityModules";
import { SearchCombobox } from "./SearchCombobox";
import { normalizeSearch } from "./search-text";
import "./retail-client-association.css";

type SourceOrder={id:number;retailer:string;orderNumber:string;client:string;destinationCode:string;destination:string;deliveryAddress:string};
type ClientRecord={id:number;code:string;name:string;ruc:string};
type CommercialCode={code:string;name:string;assigned:boolean};
type Errors={client?:string;address?:string;code?:string};

const brands:Record<string,string>={cencosud:"cencosud.ico",tottus:"tottus.png",spsa:"spsa.png","supermercados peruanos":"spsa.png"};

async function request<T>(path:string,init?:RequestInit):Promise<T>{
  const response=await fetch("/api/retail-import"+path,init);
  if(!response.ok){
    const body=await response.json().catch(()=>null);
    throw Error(response.status<500&&body?.message?body.message:"No se pudo completar la operación. Inténtalo nuevamente.");
  }
  return response.json() as Promise<T>;
}
const errorText=(error:unknown)=>error instanceof TypeError?"No hay conexión con Airy. Puedes volver a intentarlo.":error instanceof Error?error.message:"No se pudo completar la operación.";

export function RetailClientAssociation({order,role,close,saved}:{
  order:SourceOrder;role:string;close:()=>void;saved:(ids:number[])=>void;
}){
  const id=useId();
  const destination=order.destination.trim()||order.deliveryAddress.trim()||order.destinationCode.trim();
  const [address,setAddress]=useState(destination);
  const [client,setClient]=useState<ClientRecord>();
  const [clients,setClients]=useState<ClientRecord[]>([]);
  const [clientQuery,setClientQuery]=useState("");
  const [clientState,setClientState]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const [code,setCode]=useState<CommercialCode>();
  const [codes,setCodes]=useState<CommercialCode[]>([]);
  const [codeQuery,setCodeQuery]=useState("");
  const [codeState,setCodeState]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const [assignedCount,setAssignedCount]=useState(0);
  const [create,setCreate]=useState(false);
  const [errors,setErrors]=useState<Errors>({});
  const [error,setError]=useState("");
  const [sending,setSending]=useState(false);
  const saving=useRef(false);
  const brand=brands[normalizeSearch(order.retailer)];

  useEffect(()=>{
    const query=clientQuery.trim();
    if(query.length<2){setClients([]);setClientState("idle");return;}
    const controller=new AbortController();
    setClientState("loading");
    setClients([]);
    const timer=setTimeout(()=>{
      void request<ClientRecord[]>("/location-clients?q="+encodeURIComponent(query),{signal:controller.signal})
        .then(rows=>{if(!controller.signal.aborted){setClients(rows);setClientState("ready");}})
        .catch(()=>{if(!controller.signal.aborted)setClientState("error");});
    },180);
    return()=>{clearTimeout(timer);controller.abort();};
  },[clientQuery]);

  useEffect(()=>{
    if(!client)return;
    const controller=new AbortController();
    setCodeState("loading");
    const query=codeQuery.trim();
    const timer=setTimeout(()=>{
      void request<CommercialCode[]>(`/location-clients/${client.id}/codes?q=${encodeURIComponent(query)}`,{signal:controller.signal})
        .then(rows=>{
          if(controller.signal.aborted)return;
          setCodes(rows);
          setCodeState("ready");
          if(!query){
            const assigned=rows.filter(row=>row.assigned);
            setAssignedCount(assigned.length);
            if(assigned.length===1)setCode(current=>current??assigned[0]);
          }
        })
        .catch(()=>{if(!controller.signal.aborted){setCodes([]);setCodeState("error");}});
    },query?160:0);
    return()=>{clearTimeout(timer);controller.abort();};
  },[client,codeQuery]);

  function selectClient(next?:ClientRecord){
    setClient(next);setClientQuery("");setCode(undefined);setCodeQuery("");setCodes([]);setAssignedCount(0);
    setCodeState(next?"loading":"idle");setErrors({});setError("");
  }

  async function save(){
    const validation:Errors={};
    if(!client)validation.client="Selecciona un cliente para continuar.";
    if(!address.trim())validation.address="Completa el destino de entrega.";
    if(!code)validation.code="Selecciona un código comercial.";
    setErrors(validation);
    if(!client||!code||!address.trim()||saving.current)return;
    saving.current=true;setSending(true);setError("");
    try{
      const response=await request<{affected:number[]}>(`/orders/${order.id}/location`,{
        method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({clientId:client.id,deliveryAddress:address.trim(),sellerCode:code.code}),
      });
      saved(response.affected);
    }catch(ex){setError(errorText(ex));}
    finally{saving.current=false;setSending(false);}
  }

  const availableCodes=code&&!codes.some(row=>row.code===code.code)?[code,...codes]:codes;
  const externalName=order.client.trim();
  const externalRuc=/^\d{11}$/.test(externalName)?externalName:undefined;
  const dismiss=()=>{if(!sending){if(create)setCreate(false);else close();}};
  return <CommercialMovementDialog className="rl-dialog" title={create?"Crear nuevo cliente":"Asociar cliente"}
    period={create?"Completa los datos comerciales del cliente.":"Relaciona el local de la orden de compra con un cliente de tu base de datos."}
    icon={<span className="rl-icon"><Store aria-hidden="true"/></span>} close={dismiss}>
    {create?<div className="cm-body rl-create">
      <ClientForm role={role} embedded defaults={{name:externalRuc?"":externalName,ruc:externalRuc??"",deliveryAddress:destination}}
        close={()=>setCreate(false)} saved={created=>{if(created)selectClient(created);setCreate(false);}}/>
    </div>:<>
      <div className="cm-body rl-body">
        <dl className="rl-order">
          <div><span className="rl-icon">{brand?<img src={`/retail-brands/${brand}`} alt=""/>:<Store aria-hidden="true"/>}</span>
            <div><dt>Cadena comercial</dt><dd>{order.retailer}</dd></div></div>
          <div><dt>Local / Destino</dt><dd>{destination||"Sin destino en el Excel"}</dd></div>
          <div><dt>Orden de compra</dt><dd>{order.orderNumber}</dd></div>
          <div><dt>Código de local</dt><dd className="rl-local-code">{order.destinationCode||"—"}</dd></div>
        </dl>
        <div className="rl-client-search">
          <SearchCombobox label="Cliente" placeholder="Buscar cliente por nombre, RUC o código"
            empty={clientState==="loading"?"Buscando clientes…":clientState==="error"?"No se pudo buscar. Vuelve a intentarlo.":clientQuery.trim().length<2?"Escribe al menos dos caracteres.":"No encontramos clientes con esa búsqueda."}
            serverFiltered required errorId={errors.client?id+"-client":undefined} disabled={sending}
            options={clients.map(row=>({id:row.id,label:row.name,group:`RUC ${row.ruc} · Código ${row.code}`,searchText:`${row.ruc} ${row.code}`}))}
            onQueryChange={setClientQuery} onChange={key=>selectClient(clients.find(row=>row.id===key))}/>
          {role==="Admin"&&<button type="button" className="rl-secondary" disabled={sending} onClick={()=>setCreate(true)}><Plus aria-hidden="true"/>Crear nuevo cliente</button>}
        </div>
        {errors.client&&<p id={id+"-client"} className="rl-error" role="alert">{errors.client}</p>}
        {client&&<div className="rl-selected">
          <span className="rl-icon"><Users aria-hidden="true"/></span><div><strong>{client.name}</strong>
            <p>RUC: {client.ruc} <span aria-hidden="true">·</span> Código: {client.code}</p></div>
          <button type="button" className="rl-remove" aria-label="Retirar cliente seleccionado" disabled={sending} onClick={()=>selectClient()}><X aria-hidden="true"/></button>
        </div>}
        <div className="rl-fields">
          <label className="rl-address"><span>Dirección de entrega <b aria-hidden="true">*</b></span>
            <span className="rl-input"><MapPin aria-hidden="true"/><input value={address} maxLength={250} disabled={sending}
              aria-required="true" aria-invalid={Boolean(errors.address)} aria-describedby={errors.address?id+"-address":undefined}
              onChange={event=>{setAddress(event.target.value);setErrors(current=>({...current,address:undefined}));}}/></span>
            {errors.address&&<small id={id+"-address"} className="rl-error" role="alert">{errors.address}</small>}
          </label>
          <div>
            <SearchCombobox label="Código comercial" placeholder="Selecciona un código comercial" serverFiltered required disabled={!client||sending}
              errorId={errors.code?id+"-code":undefined}
              empty={codeState==="loading"?"Buscando códigos…":codeState==="error"?"No se pudieron cargar los códigos. Vuelve a buscar.":"No encontramos códigos comerciales válidos."}
              options={availableCodes.map((row,index)=>({id:index,label:`${row.code} — ${row.name}`}))}
              value={code?availableCodes.findIndex(row=>row.code===code.code):undefined}
              onQueryChange={setCodeQuery} onChange={index=>{setCode(availableCodes[index]);setErrors(current=>({...current,code:undefined}));}}/>
            {errors.code?<p id={id+"-code"} className="rl-error" role="alert">{errors.code}</p>:!client?<small>Selecciona primero un cliente.</small>:
              codeState==="error"?<small role="status">No se pudieron cargar los códigos. Vuelve a buscar.</small>:
              codeState==="ready"&&!assignedCount?<small>El cliente no tiene un código vigente. Selecciona uno activo.</small>:null}
          </div>
        </div>
        <div className="rl-note"><span><Check aria-hidden="true"/></span><div><strong>Se guardará la asociación</strong>
          <p>Airy reutilizará esta asociación cuando el mismo local aparezca en futuras importaciones.</p></div></div>
        {error&&<p className="rl-error" role="alert">{error}</p>}
      </div>
      <footer className="rl-footer">
        <button type="button" className="rl-secondary" disabled={sending} onClick={dismiss}>Cancelar</button>
        <button type="button" className="rl-primary" disabled={sending} onClick={()=>void save()}><Save aria-hidden="true"/>{sending?"Guardando…":"Guardar asociación"}</button>
      </footer>
    </>}
  </CommercialMovementDialog>;
}
