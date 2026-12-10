import { useEffect, useId, useState } from "react";
import { Truck } from "lucide-react";
import "./order-terms.css";

const conditions = { Sale: "Venta", SampleNoReturn: "Muestra sin retorno", SampleReturn: "Muestra con retorno" };
const deliveryFields = {
  agency: "Nombre de agencia",
  agencyAddress: "Dirección de agencia",
  agencyContact: "Contacto de agencia",
};
type Delivery = { agency: string; agencyAddress: string; agencyContact?: string | null };
export type OrderTerms = { condition: keyof typeof conditions; returnDate?: string; returnNotes?: string; provinceDelivery?: Delivery | null };
const emptyDelivery: Delivery = { agency: "", agencyAddress: "", agencyContact: "" };

export function validateTerms(terms: OrderTerms) {
  if (terms.condition === "SampleReturn" && !terms.returnDate) return "Indica la fecha estimada de devolución.";
  const p = terms.provinceDelivery;
  if (!p) return "";
  for (const key of Object.keys(deliveryFields) as (keyof typeof deliveryFields)[]) {
    if (!p[key]?.trim()) return `Completa el campo «${deliveryFields[key]}».`;
  }
  return "";
}

export function OrderTermsFields({ value, change, request }: {
  value: OrderTerms; change: (value: OrderTerms) => void;
  request: (path: string) => Promise<Delivery[]>;
}) {
  const p = value.provinceDelivery;
  const enabled = Boolean(p);
  const listId = useId();
  const [agencies, setAgencies] = useState<Delivery[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    request("/order-agencies").then(data => { if (active) setAgencies(data); }).catch(() => { if (active) setAgencies([]); });
    return () => { active = false; };
  }, [enabled, request]);
  const updateDelivery = (patch: Partial<Delivery>) => change({ ...value, provinceDelivery: { ...emptyDelivery, ...p, ...patch } });

  return <section className="compact-card order-terms">
    <div className="order-terms-grid">
      <label>Condición de venta<select required value={value.condition} onChange={e => change({ ...value, condition: e.target.value as OrderTerms["condition"] })}>
        {Object.entries(conditions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <button
        type="button"
        className="order-terms-switch"
        role="switch"
        aria-checked={enabled}
        onClick={() => change({ ...value, provinceDelivery: enabled ? null : { ...emptyDelivery } })}
      >
        <Truck className="order-terms-switch-icon" aria-hidden="true"/>
        <span>Entrega a provincia</span>
        <span className="order-terms-switch-track" aria-hidden="true"/>
      </button>
      {value.condition === "SampleReturn" && <>
        <label>Fecha estimada de devolución<input required type="date" value={value.returnDate ?? ""} onChange={e => change({ ...value, returnDate: e.target.value || undefined })}/></label>
        <label>Observaciones de devolución<textarea maxLength={500} rows={2} value={value.returnNotes ?? ""} onChange={e => change({ ...value, returnNotes: e.target.value })}/></label>
      </>}
    </div>
    {p && <div className="order-terms-grid order-terms-province">
      <label>{deliveryFields.agency}<input required maxLength={250} list={listId} value={p.agency} onChange={e => {
        const agency = e.target.value;
        const matches = agencies.filter(item => item.agency === agency);
        updateDelivery(matches.length === 1 ? matches[0] : { agency });
      }}/></label>
      <datalist id={listId}>{[...new Set(agencies.map(item => item.agency))].map(name => <option key={name} value={name}/>)}</datalist>
      <label>{deliveryFields.agencyAddress}<input required maxLength={250} value={p.agencyAddress} onChange={e => updateDelivery({ agencyAddress: e.target.value })}/></label>
      <label>{deliveryFields.agencyContact}<input required maxLength={250} value={p.agencyContact ?? ""} onChange={e => updateDelivery({ agencyContact: e.target.value })}/></label>
    </div>}
  </section>;
}

export function describeOrderTerms(terms?: OrderTerms): [string, string][] {
  if (!terms) return [];
  const result: [string, string][] = [["Condición de venta", conditions[terms.condition]]];
  if (terms.condition === "SampleReturn") {
    if (terms.returnDate) result.push(["Devolución estimada", terms.returnDate.split("-").reverse().join("/")]);
    if (terms.returnNotes) result.push(["Observaciones de devolución", terms.returnNotes]);
  }
  return [...result, ...describeProvinceDelivery(terms)];
}

export function describeProvinceDelivery(terms?: OrderTerms): [string, string][] {
  const delivery = terms?.provinceDelivery;
  if (!delivery) return [];
  const result: [string, string][] = [];
  for (const key of Object.keys(deliveryFields) as (keyof Delivery)[]) {
    const value = delivery[key];
    if (value) result.push([deliveryFields[key], value]);
  }
  return result;
}

export function OrderTermsDetails({ terms }: { terms?: OrderTerms }) {
  const fields = describeOrderTerms(terms);
  return fields.length > 0 && <dl className="order-terms-grid order-terms-details">
    {fields.map(([name, info]) => <div key={name}><dt>{name}</dt><dd>{info}</dd></div>)}
  </dl>;
}
