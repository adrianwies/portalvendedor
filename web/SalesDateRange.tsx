import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

export const shortSalesDate = (iso: string) => iso.split("-").reverse().join("/");
const isoDate = (date: Date) => date.toISOString().slice(0,10);
function parseDate(value: string) {
  const text=value.trim();
  const iso=/^\d{4}-\d{2}-\d{2}$/.test(text)?text:/^\d{2}\/\d{2}\/\d{4}$/.test(text)?text.split("/").reverse().join("-"):"";
  const date=new Date(iso+"T00:00:00Z");
  return iso&&!Number.isNaN(date.valueOf())&&isoDate(date)===iso?iso:null;
}

export function SalesDateRange({from,to,start,end,onChange}:{
  from:string;to:string;start:string;end:string;onChange:(start:string,end:string)=>void;
}) {
  const id=useId();
  const [draft,setDraft]=useState<[string,string]>([shortSalesDate(start),shortSalesDate(end)]);
  const trigger=useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded]=useState(false);
  const [calendar,setCalendar]=useState<0|1>();
  const [month,setMonth]=useState(from.slice(0,7));
  const [problem,setProblem]=useState<{field:number;text:string}>();
  const buttons=useRef<(HTMLButtonElement|null)[]>([]);
  const calendarPanel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(calendar===undefined)return;
    const panel=calendarPanel.current;
    (panel?.querySelector<HTMLButtonElement>('.sd-calendar-days [aria-pressed="true"]:not(:disabled)')??
      panel?.querySelector<HTMLButtonElement>('.sd-calendar-days button:not(:disabled)'))?.focus();
  },[calendar]);
  const monthStart=new Date(month+"-01T00:00:00Z");
  const monthOffset=(monthStart.getUTCDay()+6)%7;
  const monthDelta=(delta:number)=>isoDate(new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+delta,1))).slice(0,7);
  const days=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+1,0)).getUTCDate();
  const daysOfMonth=Array.from({length:days},(_,i)=>month+"-"+String(i+1).padStart(2,"0"));

  function check(values:[string,string],field:number) {
    const a=parseDate(values[0]),b=parseDate(values[1]);
    if(!a||!b){setProblem({field:!a?0:1,text:"Escribe la fecha con el formato DD/MM/AAAA."});return;}
    if(a<from||a>to||b<from||b>to){
      setProblem({field:a<from||a>to?0:1,text:`Usa una fecha entre ${shortSalesDate(from)} y ${shortSalesDate(to)}. Para otro periodo, vuelve a Seguimiento mensual.`});
      return;
    }
    if(a>b){setProblem({field,text:"La fecha inicial debe ser anterior o igual a la final."});return;}
    setProblem(undefined);
    onChange(a,b);
  }

  function pick(date:string) {
    if(calendar===undefined)return;
    const field=calendar;
    const values:[string,string]=[...draft];
    values[field]=shortSalesDate(date);
    setDraft(values);
    setCalendar(undefined);
    buttons.current[field]?.focus();
    check(values,field);
  }

  return <fieldset className="sd-dates" onKeyDown={event=>{
    if(event.key==="Escape"&&calendar!==undefined){
      event.stopPropagation();event.preventDefault();
      setCalendar(undefined);buttons.current[calendar]?.focus();
    }else if(event.key==="Escape"&&expanded){
      event.stopPropagation();event.preventDefault();setExpanded(false);trigger.current?.focus();
    }
  }}>
    <legend>Fecha de venta</legend>
    <button type="button" className="sd-range-trigger" ref={trigger} aria-label="Fecha de venta"
      aria-expanded={expanded} aria-controls={expanded?id+"-range":undefined}
      onClick={()=>{setExpanded(!expanded);setCalendar(undefined);}}>
      <span>{shortSalesDate(start)} – {shortSalesDate(end)}</span><CalendarDays aria-hidden="true"/>
    </button>
    {expanded&&<div className="sd-range-editor" id={id+"-range"} role="group" aria-label="Editar rango de fechas">
    <div className="sd-date-fields">{([0,1] as const).map(field=><div key={field}>
      <label htmlFor={id+"-"+field}>{field===0?"Desde":"Hasta"}</label>
      <input id={id+"-"+field} type="text" inputMode="text" maxLength={10} placeholder="DD/MM/AAAA" value={draft[field]}
        aria-invalid={problem?.field===field} aria-describedby={problem?.field===field?id+"-error":undefined}
        onChange={event=>{
          const values:[string,string]=[...draft];values[field]=event.target.value;setDraft(values);
          if(values[field].length===10)check(values,field);
        }}
        onBlur={()=>check(draft,field)}
        onKeyDown={event=>{if(event.key==="Enter")check(draft,field);}}/>
      <button type="button" aria-label={field===0?"Calendario desde":"Calendario hasta"} aria-expanded={calendar===field}
        ref={element=>{buttons.current[field]=element;}} onClick={()=>{
          if(calendar===field){setCalendar(undefined);return;}
          const selected=parseDate(draft[field])??(field===0?start:end);
          setMonth((selected>=from&&selected<=to?selected:from).slice(0,7));
          setCalendar(field);
        }}><CalendarDays aria-hidden="true"/></button>
    </div>)}</div>
    {problem&&<p role="alert" id={id+"-error"} className="sd-date-error">{problem.text}</p>}
    {calendar!==undefined&&<div ref={calendarPanel} className="sd-calendar" role="group" aria-label="Calendario de fechas de venta">
      <div className="sd-calendar-head">
        <button type="button" aria-label="Mes anterior" disabled={month<=from.slice(0,7)} onClick={()=>setMonth(monthDelta(-1))}><ChevronLeft aria-hidden="true"/></button>
        <b>{monthStart.toLocaleDateString("es-PE",{month:"long",year:"numeric",timeZone:"UTC"})}</b>
        <button type="button" aria-label="Mes siguiente" disabled={month>=to.slice(0,7)} onClick={()=>setMonth(monthDelta(1))}><ChevronRight aria-hidden="true"/></button>
      </div>
      <div className="sd-calendar-days">
        {["L","M","X","J","V","S","D"].map(day=><small key={day} aria-hidden="true">{day}</small>)}
        {daysOfMonth.map((date,index)=><button type="button" key={date}
          style={index===0?{gridColumn:monthOffset+1}:undefined}
          aria-label={shortSalesDate(date)} aria-pressed={date===parseDate(draft[calendar])}
          disabled={date<from||date>to} onClick={()=>pick(date)}
          onKeyDown={event=>{
            const delta:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
            const move=delta[event.key];
            if(!move)return;
            event.preventDefault();
            const target=daysOfMonth[index+move];
            if(target)event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[aria-label="${shortSalesDate(target)}"]:not(:disabled)`)?.focus();
          }}>{index+1}</button>)}
      </div>
    </div>}
    <button type="button" onClick={()=>{check(draft,0); if(parseDate(draft[0])===start&&parseDate(draft[1])===end){setExpanded(false);trigger.current?.focus();}}}>Listo</button>
    </div>}
  </fieldset>;
}
