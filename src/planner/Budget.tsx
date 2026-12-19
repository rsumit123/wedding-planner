import { useEffect, useMemo, useState } from "react";
import { Phone, Plus, Receipt } from "lucide-react";
import { api, type ApiVendor, type BudgetSummary, type Payment } from "../api";
import { MoneyInput } from "../components/MoneyInput";
import { money, shortDate, sideLabel, todayISO } from "./format";
import { PhotoStrip, Segmented, Sheet, useSheetClose, useToast } from "./ui";

type Side = "bride" | "groom" | "both";
const SIDES: { value: Side; label: string }[] = [{ value: "bride", label: "Bride" }, { value: "groom", label: "Groom" }, { value: "both", label: "Both" }];
const due = (v: ApiVendor) => Math.max(0, v.amount - v.paid_amount);

export function Budget() {
  const [vendors, setVendors] = useState<ApiVendor[]>([]);
  const [summary, setSummary] = useState<BudgetSummary | null>(null);
  const [hidden, setHidden] = useState<number[]>([]);
  const [openId, setOpenId] = useState<number | "new" | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();
  const load = async () => {
    try {
      const [v, s] = await Promise.all([api.vendors(), api.budgetSummary()]);
      setVendors(v); setSummary(s); setError("");
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { void load(); }, []);

  const list = useMemo(
    () => vendors.filter((v) => !hidden.includes(v.id)).sort((a, b) => due(b) - due(a) || a.name.localeCompare(b.name)),
    [vendors, hidden],
  );
  const open = typeof openId === "number" ? vendors.find((v) => v.id === openId) ?? null : null;
  const pct = summary && summary.planned_total ? Math.min(100, Math.round((summary.paid_total / summary.planned_total) * 100)) : 0;

  const remove = (v: ApiVendor) => toast.undoable({
    message: `${v.name} deleted`,
    hide: () => setHidden((h) => [...h, v.id]),
    restore: () => setHidden((h) => h.filter((id) => id !== v.id)),
    commit: async () => { await api.deleteVendor(v.id); await load(); setHidden((h) => h.filter((id) => id !== v.id)); },
  });

  return (
    <section className="p-screen">
      <div className="p-card p-money">
        <span className="p-label">Still to pay</span>
        <strong className="p-big">{summary ? money(summary.due_total) : "—"}</strong>
        <div className="p-bar" role="progressbar" aria-label="Paid so far" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <small>{summary ? `${money(summary.paid_total)} paid of ${money(summary.planned_total)} planned` : "Loading…"}</small>
      </div>

      <div className="p-list-head">
        <h2>Bookings <span>{list.length}</span></h2>
        <button type="button" className="p-add-btn" onClick={() => setOpenId("new")}><Plus size={18} /> Vendor</button>
      </div>
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-list">
        {list.map((v) => {
          const paidPct = v.amount ? Math.min(100, Math.round((v.paid_amount / v.amount) * 100)) : 100;
          const left = due(v);
          return (
            <article key={v.id} className="p-row p-vendor">
              <button type="button" className="p-row-main" onClick={() => setOpenId(v.id)} aria-label={`Open ${v.name}`}>
                <span className="p-row-title">{v.name}</span>
                <span className="p-row-meta">{v.category} · {sideLabel(v.side)}</span>
                <span className="p-bar thin"><i style={{ width: `${paidPct}%` }} className={left ? "" : "done"} /></span>
                <span className="p-row-money">
                  <b className={left ? "due" : "paid"}>{left ? `${money(left)} due` : "Fully paid"}</b>
                  <small>{money(v.paid_amount)} / {money(v.amount)}</small>
                </span>
              </button>
              <div className="p-row-side">
                {v.attachments.length > 0 && (
                  <span className="p-badge" title={`${v.attachments.length} receipt photo(s)`}><Receipt size={14} aria-hidden="true" />{v.attachments.length}</span>
                )}
                {v.phone && (
                  <a className="p-icon-btn" href={`tel:${v.phone.replace(/[^+\d]/g, "")}`} aria-label={`Call ${v.name} (${v.phone})`}><Phone size={18} /></a>
                )}
              </div>
            </article>
          );
        })}
        {!list.length && !error && <p className="p-empty">No bookings yet — tap “+ Vendor” to add the first one.</p>}
      </div>

      {openId !== null && (
        <Sheet title={open ? open.name : "New vendor"} onClose={() => setOpenId(null)}>
          <VendorSheet
            vendor={open}
            onSaved={async (saved) => { await load(); if (openId === "new") setOpenId(saved.id); }}
            onDelete={open ? () => remove(open) : undefined}
            reload={load}
          />
        </Sheet>
      )}
    </section>
  );
}

function VendorSheet({ vendor, onSaved, onDelete, reload }: {
  vendor: ApiVendor | null; onSaved: (v: ApiVendor) => Promise<void>; onDelete?: () => void; reload: () => Promise<void>;
}) {
  const close = useSheetClose();
  const toast = useToast();
  const [name, setName] = useState(vendor?.name ?? "");
  const [category, setCategory] = useState(vendor?.category ?? "");
  const [phone, setPhone] = useState(vendor?.phone ?? "");
  const [side, setSide] = useState<Side>(vendor?.side ?? "both");
  const [amount, setAmount] = useState(vendor ? String(vendor.amount) : "");
  const [paidNow, setPaidNow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = !vendor || name !== vendor.name || category !== vendor.category || phone !== vendor.phone || side !== vendor.side || amount !== String(vendor.amount);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !category.trim() || amount === "") { setError("Name, category and total cost are needed."); return; }
    setBusy(true); setError("");
    try {
      const saved = await api.saveVendor(vendor?.id ?? null, {
        name: name.trim(), category: category.trim(), phone: phone.trim(), side, amount: Number(amount),
        ...(!vendor && paidNow ? { paid_amount: Number(paidNow) } : {}),
      });
      toast.show(vendor ? "Vendor saved" : `${saved.name} added — add receipts below`);
      await onSaved(saved);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="p-stack">
      <form className="p-form" onSubmit={save}>
        <label className="p-field"><span className="p-label">Vendor name</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label className="p-field"><span className="p-label">Category</span><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Tent, band, caterer…" /></label>
        <label className="p-field"><span className="p-label">Contact number <em>optional</em></span><input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" placeholder="+91 98765 43210" /></label>
        <Segmented label="Family side" value={side} options={SIDES} onChange={setSide} />
        <label className="p-field"><span className="p-label">Total cost (₹)</span><MoneyInput value={amount} onChange={setAmount} /></label>
        {!vendor && <label className="p-field"><span className="p-label">Already paid (₹) <em>optional</em></span><MoneyInput value={paidNow} onChange={setPaidNow} /></label>}
        {error && <p className="p-error" role="alert">{error}</p>}
        {dirty && <button type="submit" className="p-primary" disabled={busy}>{busy ? "Saving…" : vendor ? "Save changes" : "Add vendor"}</button>}
      </form>

      {vendor && (
        <>
          <Payments vendor={vendor} reload={reload} />
          <section className="p-section">
            <h3>Receipts &amp; photos</h3>
            <PhotoStrip attachments={vendor.attachments} owner="vendors" ownerId={vendor.id} title={vendor.name}
              caption={`${money(vendor.paid_amount)} paid of ${money(vendor.amount)}`} onChanged={reload} />
          </section>
          {onDelete && <button type="button" className="p-danger-link" onClick={() => { onDelete(); close(); }}>Delete vendor</button>}
        </>
      )}
    </div>
  );
}

function Payments({ vendor, reload }: { vendor: ApiVendor; reload: () => Promise<void> }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Payment | "new" | null>(null);
  const left = due(vendor);
  const payments = vendor.payments ?? [];
  const markPaid = async () => {
    await api.addPayment(vendor.id, left, todayISO(), "Final payment");
    toast.show(`${money(left)} recorded — fully paid`);
    await reload();
  };
  return (
    <section className="p-section">
      <div className="p-section-head">
        <h3>Payments</h3>
        <span className={left ? "p-due" : "p-paid"}>{left ? `${money(left)} due` : "Fully paid"}</span>
      </div>
      <ul className="p-payments">
        {payments.map((p) => (
          <li key={p.id}>
            {editing !== null && editing !== "new" && editing.id === p.id ? (
              <PaymentForm vendorId={vendor.id} payment={p} onDone={async () => { setEditing(null); await reload(); }} />
            ) : (
              <button type="button" onClick={() => setEditing(p)} aria-label={`Edit payment of ${money(p.amount)}`}>
                <b>{money(p.amount)}</b>
                <span>{p.paid_on ? shortDate(p.paid_on) : "No date"}{p.note ? ` · ${p.note}` : ""}</span>
              </button>
            )}
          </li>
        ))}
        {!payments.length && <li className="p-empty">No payments yet.</li>}
      </ul>
      {editing === "new" ? (
        <PaymentForm vendorId={vendor.id} suggested={left} onDone={async () => { setEditing(null); await reload(); }} />
      ) : (
        <div className="p-inline-actions">
          <button type="button" className="p-secondary" onClick={() => setEditing("new")}><Plus size={16} /> Add payment</button>
          {left > 0 && <button type="button" className="p-secondary" onClick={markPaid}>Mark fully paid</button>}
        </div>
      )}
    </section>
  );
}

function PaymentForm({ vendorId, payment, suggested, onDone }: { vendorId: number; payment?: Payment; suggested?: number; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [amount, setAmount] = useState(payment ? String(payment.amount) : "");
  const [paidOn, setPaidOn] = useState<string>(payment ? payment.paid_on ?? "" : todayISO());
  const [note, setNote] = useState(payment?.note ?? "");
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number(amount)) { setError("Enter the amount paid."); return; }
    try {
      if (payment) await api.updatePayment(payment.id, Number(amount), paidOn || null, note.trim());
      else await api.addPayment(vendorId, Number(amount), paidOn || null, note.trim());
      toast.show(payment ? "Payment updated" : `${money(Number(amount))} recorded`);
      await onDone();
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form className="p-payment-form" onSubmit={submit} aria-label={payment ? "Edit payment" : "New payment"}>
      <label className="p-field"><span className="p-label">Amount (₹)</span>
        <MoneyInput value={amount} onChange={setAmount} autoFocus placeholder={suggested ? `${suggested.toLocaleString("en-IN")} still due` : undefined} /></label>
      <label className="p-field"><span className="p-label">Date paid <em>optional</em></span>
        <span className="p-date-row">
          <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} max="2030-12-31" />
          {paidOn && <button type="button" className="p-link" onClick={() => setPaidOn("")}>No date</button>}
        </span>
      </label>
      <label className="p-field"><span className="p-label">Note <em>optional</em></span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Advance, cash, UPI…" /></label>
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-inline-actions">
        <button type="submit" className="p-primary">{payment ? "Save payment" : "Record payment"}</button>
        <button type="button" className="p-secondary" onClick={() => void onDone()}>Cancel</button>
        {payment && (
          <button type="button" className="p-danger-link" onClick={async () => { await api.deletePayment(payment.id); toast.show("Payment removed"); await onDone(); }}>Delete</button>
        )}
      </div>
    </form>
  );
}
