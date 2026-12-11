import { Component, useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./commercial-movement-dialog.css";

export class CommercialMovementBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(this.state.failed)return <div className="cm-state" role="alert">
      <p>Ocurrió un error al mostrar las ventas.</p>
      <button type="button" onClick={()=>this.setState({failed:false})}>Reintentar</button>
    </div>;
    return this.props.children;
  }
}

export function CommercialMovementDialog({title,period,amount,close,children,className="",icon,summary}:{
  title:string;period:string;amount?:number;close:()=>void;children:ReactNode;className?:string;icon?:ReactNode;summary?:ReactNode;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const titleId=useId();
  useEffect(()=>{
    const dialog=ref.current;
    const previous=document.activeElement;
    const overflow=document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow="hidden";
    return()=>{
      dialog?.close();
      document.body.style.overflow=overflow;
      if(previous instanceof HTMLElement && previous.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return createPortal(<dialog ref={ref} className={`cm-dialog ${className}`} aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();event.stopPropagation();close();}}>
    <div className="cm-shell">
      <header className="cm-header">
        <div>{icon}<h2 id={titleId}>{title}</h2><p>{period}</p></div>
        {amount!==undefined&&<div className="cm-amount"><small>Total seleccionado</small><strong>S/ {amount.toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></div>}
        {summary}
        <button type="button" className="cm-close" onClick={close} aria-label="Cerrar ventana"><X size={19}/></button>
      </header>
      <CommercialMovementBoundary>{children}</CommercialMovementBoundary>
    </div>
  </dialog>,document.body);
}
