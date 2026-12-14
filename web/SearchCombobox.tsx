import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { matchesSearch } from "./search-text";
import "./search-combobox.css";

type Option = { id: number; label: string; group?: string; searchText?: string; imageSrc?: string };

export function SearchCombobox({ label, placeholder, empty, options, value, onChange, onQueryChange, autoFocus = false, disabled = false, required = false, errorId, serverFiltered=false }: {
  label: string; placeholder: string; empty: string; options: Option[]; value?: number;
  onChange: (id: number) => void; onQueryChange?: (query:string)=>void; autoFocus?: boolean; disabled?: boolean; required?:boolean; errorId?:string; serverFiltered?:boolean;
}) {
  const id = useId();
  const control = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<number>();
  const [placement, setPlacement] = useState<CSSProperties>();
  const current = options.find(option => option.id === value);
  const shown = serverFiltered?options:options.filter(option => matchesSearch(query, option.label, option.group ?? "", option.searchText ?? ""));
  const activeOption = shown.find(option => option.id === active)??(serverFiltered?shown[0]:undefined);
  const popupRoot = control.current?.closest("dialog") ?? document.body;
  const expanded = open && !disabled;

  useLayoutEffect(() => {
    if (!expanded) return;
    const anchor = control.current;
    if (!anchor) return;
    const update = () => {
      const rect = anchor.getBoundingClientRect();
      const bounds = anchor.closest("dialog")?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = Math.max(bounds?.top ?? 0, viewport?.offsetTop ?? 0) + 8;
      const bottom = Math.min(bounds?.bottom ?? innerHeight, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - 8;
      const below = bottom - rect.bottom - 4;
      const above = rect.top - top - 4;
      const aboveAnchor = below < 190 && above > below;
      const height = Math.max(0, Math.min(272, aboveAnchor ? above : below));
      setPlacement({
        left: rect.left, width: rect.width, maxHeight: height,
        visibility: rect.bottom < top || rect.top > bottom ? "hidden" : "visible",
        ...(aboveAnchor ? { bottom: innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    };
    update();
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !list.current?.contains(event.target)) update();
    };
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, [expanded]);

  useLayoutEffect(() => {
    const option = list.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (!option || !list.current) return;
    const menuBounds = list.current.getBoundingClientRect();
    const optionBounds = option.getBoundingClientRect();
    if (optionBounds.bottom > menuBounds.bottom) list.current.scrollTop += optionBounds.bottom - menuBounds.bottom;
    else if (optionBounds.top < menuBounds.top) list.current.scrollTop -= menuBounds.top - optionBounds.top;
  }, [active, expanded, placement]);

  function close() {
    setOpen(false);
    setQuery("");
    setActive(undefined);
  }

  function show() {
    if (expanded) return;
    setOpen(true);
    setActive(current?.id ?? options[0]?.id);
  }

  function choose(option: Option) {
    onChange(option.id);
    close();
  }

  return <div className="search-combobox">
    <label htmlFor={id}><span>{label}{required&&<span aria-hidden="true" className="rs-required"> *</span>}</span></label>
    <div ref={control} className="search-combobox-control" data-open={expanded}>
      {current?.imageSrc&&<img className="search-combobox-brand" src={current.imageSrc} alt=""/>}
      <input id={id} ref={input} role="combobox" autoFocus={autoFocus} disabled={disabled}
        aria-required={required||undefined} aria-invalid={Boolean(errorId)||undefined} aria-describedby={errorId}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? id+"-list" : undefined}
        aria-activedescendant={expanded && activeOption ? id+"-option-"+activeOption.id : undefined}
        autoComplete="off" placeholder={placeholder} value={expanded ? query : current?.label ?? ""}
        onClick={show} onBlur={close}
        onChange={event => {
          const text = event.target.value;
          setQuery(text);
          onQueryChange?.(text);
          setOpen(true);
          setActive(options.find(option => matchesSearch(text, option.label, option.group ?? "", option.searchText ?? ""))?.id);
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && expanded) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (event.key === "Enter" && expanded) {
            event.preventDefault();
            if (activeOption) choose(activeOption);
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!expanded) { show(); return; }
            const index = shown.findIndex(option => option.id === active);
            const direction = event.key === "ArrowDown" ? 1 : -1;
            setActive(shown[Math.max(0, Math.min(shown.length-1, index+direction))]?.id);
          }
        }}/>
      <button type="button" tabIndex={-1} disabled={disabled} aria-label={expanded ? "Cerrar lista" : "Abrir lista"}
        onPointerDown={event => event.preventDefault()}
        onClick={() => { input.current?.focus(); if (expanded) close(); else show(); }}><ChevronDown aria-hidden="true"/></button>
    </div>
    {expanded && placement && createPortal(
      <div className="search-combobox-menu" style={placement} ref={list}>
        <div id={id+"-list"} role="listbox" aria-label={label}>
          {shown.map(option => <div key={option.id} id={id+"-option-"+option.id} role="option"
            data-active={option.id===activeOption?.id} aria-selected={option.id===value}
            onPointerMove={()=>setActive(option.id)} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(option)}>
            <span className={option.imageSrc?"search-combobox-branded":undefined}>{option.imageSrc&&<img className="search-combobox-brand" src={option.imageSrc} alt=""/>}{option.label}{option.group && <small>{option.group}</small>}</span>
            {option.id===value && <Check aria-hidden="true"/>}
          </div>)}
        </div>
        {!shown.length && <p role="status">{empty}</p>}
      </div>, popupRoot)}
  </div>;
}
