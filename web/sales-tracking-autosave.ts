import { useEffect, useRef, useState } from "react";

export const amountFields = ["quota", "confirmed", "opportunity", "noOrders"] as const;
export type AmountField = typeof amountFields[number];
export const isAmountField = (field: string): field is AmountField => amountFields.some(value => value === field);
type Scope = { year: number; month: number; cutoffDate: string };
type Cell = { code: string; field: AmountField; value: number };
type Change = Cell & { expected: number; serverValue?: number };
type Result = Cell & { conflict: boolean };
const cellKey = ({code,field}: Pick<Cell,"code"|"field">) => `${code}/${field}`;
const periodKey = ({year,month}: Scope) => `${year}/${month}`;
const leaveMessage = "Hay importes sin guardar. Si sales, perderás los cambios pendientes. Los importes ya enviados podrían guardarse. ¿Quieres salir?";

export function useSalesTrackingAutosave(scope: Scope) {
  const [revision, render] = useState(0);
  const state = useRef({
    queue: new Map<string,Change>(),
    invalid: new Map<string,string>(),
    confirmed: new Map<string,Cell & {revision:number}>(),
    sent: new Map<string,Change>(),
    scope, revision:0, generation:0, lastEdit:0,
    timer:undefined as ReturnType<typeof setTimeout>|undefined,
    error:"",
  }).current;

  function notify() { render(value=>value+1); }
  function dirty() { return Boolean(state.queue.size || state.sent.size || state.invalid.size); }
  function cancelTimer() { clearTimeout(state.timer); state.timer=undefined; }
  function schedule() {
    cancelTimer();
    if(state.error||state.sent.size||![...state.queue].some(([key,item])=>!state.invalid.has(key)&&item.serverValue===undefined))return;
    state.timer=setTimeout(()=>void flush(),Math.max(0,800-(Date.now()-state.lastEdit)));
  }
  async function flush() {
    cancelTimer();
    if(state.sent.size)return;
    const changes=[...state.queue].filter(([key,item])=>!state.invalid.has(key)&&item.serverValue===undefined).slice(0,500);
    if(!changes.length)return;
    const generation=state.generation;
    state.sent=new Map(changes);
    state.error="";
    notify();
    try {
      const response=await fetch("/api/reports/sales-tracking/entries",{
        method:"PATCH", headers:{"Content-Type":"application/json"},
        signal:AbortSignal.timeout(15000),
        body:JSON.stringify({...state.scope,changes:changes.map(([,item])=>item)}),
      });
      if(!response.ok)throw Error(response.status===409
        ?"El periodo está cerrado o ya no permite esta edición."
        :response.status===403?"Ya no tienes permiso para editar estos importes.":"");
      const result: {results:Result[]} = await response.json();
      if(generation!==state.generation)return;
      for(const cell of result.results) {
        const key=cellKey(cell);
        state.confirmed.set(key,{...cell,revision:++state.revision});
        const latest=state.queue.get(key);
        if(!latest)continue;
        if(latest.value===cell.value)state.queue.delete(key);
        else state.queue.set(key,{...latest,expected:cell.value,serverValue:cell.conflict?cell.value:undefined});
      }
    } catch(error) {
      if(generation===state.generation)state.error=(error instanceof Error&&
        (error.message.startsWith("El periodo")||error.message.startsWith("Ya no tienes")))
        ?error.message:"Los cambios siguen pendientes. Verifica la conexión y vuelve a intentar.";
    } finally {
      if(generation===state.generation){
        state.sent.clear();
        notify();
        schedule();
      }
    }
  }
  function edit(code:string,field:AmountField,value:number|null,baseline:number,raw:string) {
    if(periodKey(state.scope)!==periodKey(scope))state.confirmed.clear();
    const key=cellKey({code,field});
    const previous=state.queue.get(key);
    if(value===null)state.invalid.set(key,raw);
    else {
      state.invalid.delete(key);
      const expected=previous?.expected??state.confirmed.get(key)?.value??baseline;
      if(value===expected&&!state.sent.has(key))state.queue.delete(key);
      else state.queue.set(key,{code,field,value,expected,serverValue:previous?.serverValue});
    }
    if(!state.queue.size&&!state.sent.size)state.error="";
    state.scope=scope;
    state.lastEdit=Date.now();
    notify();
    schedule();
  }
  function resolve(code:string,field:AmountField,keepMine:boolean) {
    const key=cellKey({code,field});
    const change=state.queue.get(key);
    if(change?.serverValue===undefined)return;
    if(keepMine)state.queue.set(key,{...change,expected:change.serverValue,serverValue:undefined});
    else state.queue.delete(key);
    state.invalid.delete(key);
    state.lastEdit=Date.now();
    notify();
    schedule();
  }
  function reset() {
    cancelTimer();
    state.generation++;
    state.queue.clear();state.invalid.clear();state.confirmed.clear();state.sent.clear();state.error="";
    notify();
  }
  function canLeave() {
    if(!dirty())return true;
    if(!window.confirm(leaveMessage))return false;
    reset();
    return true;
  }
  useEffect(()=>{
    function unload(event:BeforeUnloadEvent) {
      if(dirty()){event.preventDefault();event.returnValue="";}
    }
    function navigate(event:MouseEvent) {
      if(!(event.target instanceof Element)||
        !event.target.closest(".bi-tabs > button:not(.active):not(.bi-collapse), .top-links > button:not(.on), .top-settings:not(.on), .app-logo-link, .account-dropdown > button"))return;
      if(!canLeave()){event.preventDefault();event.stopImmediatePropagation();}
    }
    window.addEventListener("beforeunload",unload);
    document.addEventListener("click",navigate,true);
    return()=>{
      cancelTimer();
      state.generation++;
      window.removeEventListener("beforeunload",unload);
      document.removeEventListener("click",navigate,true);
    };
  },[]);

  const isSamePeriod=periodKey(state.scope)===periodKey(scope);
  return {
    revision, edit, resolve, dirty:dirty(),
    state: state.error||[...state.queue.values()].some(change=>change.serverValue!==undefined)
      ?"error":state.sent.size?"saving":dirty()?"pending":"saved",
    error:state.error,
    retry:()=>{state.error="";notify();void flush();},
    canLeave,
    rememberRequest:()=>state.revision,
    reconcile:(requestRevision:number,loadedScope:Scope)=>{
      if(periodKey(state.scope)!==periodKey(loadedScope))return;
      for(const [key,item] of state.confirmed)if(item.revision<=requestRevision)state.confirmed.delete(key);
    },
    value:(code:string,field:AmountField)=>isSamePeriod
      ?state.queue.get(cellKey({code,field}))?.value??state.confirmed.get(cellKey({code,field}))?.value:undefined,
    conflict:(code:string,field:AmountField)=>isSamePeriod
      ?state.queue.get(cellKey({code,field}))?.serverValue:undefined,
    invalidText:(code:string,field:AmountField)=>isSamePeriod
      ?state.invalid.get(cellKey({code,field})):undefined,
  };
}
