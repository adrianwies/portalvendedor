import { useId, useLayoutEffect, useRef, useState } from "react";

const format = new Intl.NumberFormat("es-PE",{maximumFractionDigits:2});
function parseAmount(text:string):number|null {
  const value=text.trim().replace(/[\u00a0\u202f ]/g,"");
  if(!value)return 0;
  const normalized=/^\d+,\d{0,2}$/.test(value)?value.replace(",",".")
    : /^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(value)?value.replaceAll(",",""):value;
  if(!/^(?:\d{1,13}(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized))return null;
  return Number(normalized);
}

export function SalesTrackingAmountInput({value,label,conflict,invalidText,onChange,onResolve}:{
  value:number; label:string; conflict?:number; invalidText?:string;
  onChange:(amount:number|null,raw:string)=>void; onResolve:(keepMine:boolean)=>void;
}) {
  const id=useId();
  const input=useRef<HTMLInputElement>(null);
  const selectOnMouseUp=useRef(false);
  const [editing,setEditing]=useState(false);
  const [text,setText]=useState("");
  const invalid=invalidText!==undefined;
  useLayoutEffect(()=>{if(editing)input.current?.select();},[editing]);

  return <div className="st-amount-editor">
    <div className="st-input">
      <input ref={input} inputMode="decimal" type="text" autoComplete="off" placeholder="0"
        aria-label={label} aria-invalid={invalid||conflict!==undefined}
        aria-describedby={invalid||conflict!==undefined?id:undefined}
        value={editing?text:invalid?invalidText:value?format.format(value):""}
        onMouseDown={event=>{selectOnMouseUp.current=document.activeElement!==event.currentTarget;}}
        onMouseUp={event=>{
          if(!selectOnMouseUp.current)return;
          selectOnMouseUp.current=false;
          event.preventDefault();event.currentTarget.select();
        }}
        onFocus={()=>{
          setText(invalid?invalidText:value?String(value):"");
          setEditing(true);
        }}
        onBlur={()=>setEditing(false)}
        onChange={event=>{
          const raw=event.target.value;
          setText(raw);
          onChange(parseAmount(raw),raw);
        }}/>
    </div>
    {(invalid||conflict!==undefined)&&<div className="st-amount-validation" id={id}>
      {invalid?<span role="alert">Ingresa un importe positivo o cero, con hasta 13 dígitos enteros y 2 decimales.</span>:<>
        <span>En el servidor: S/ {format.format(conflict!)}.</span>
        <button type="button" onClick={()=>onResolve(false)}>Usar el del servidor</button>
        <button type="button" onClick={()=>onResolve(true)}>Guardar el mío</button>
      </>}
    </div>}
  </div>;
}
