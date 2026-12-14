"use client";
import { useEffect, useState } from "react";

async function api(url, body) {
  const response = await fetch(`/api${url}`, { method: body === undefined ? "GET" : "POST", headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) { const error = new Error(result.error ?? "Request failed"); error.status = response.status; throw error; }
  return result;
}
const money = value => "$" + value.replace(/(\.\d{2}\d*?)0+$/, "$1");
export default function Orders() {
  const [user, setUser] = useState(null), [orders, setOrders] = useState([]), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [number, setNumber] = useState(""), [quantity, setQuantity] = useState("1"), [price, setPrice] = useState("");
  useEffect(() => { let active = true; api("/me").then(async current => { const rows = await api("/orders"); if (active) { setUser(current); setOrders(rows); } }).catch(err => { if (active && err.status !== 401) setError(err.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  async function run(action) {
    if (busy) return; setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (err) { setError(err.message); if (err.status === 401) { setUser(null); setOrders([]); } } finally { setBusy(false); }
  }
  async function refresh() { setOrders(await api("/orders")); }
  function login(event) { event.preventDefault(); run(async () => { const current = await api("/auth/login", { username, password }); const rows = await api("/orders"); setPassword(""); setUser(current); setOrders(rows); }); }
  function create(event) { event.preventDefault(); run(async () => { await api("/orders", { number, quantity: Number(quantity), price }); await refresh(); setNotice(`Order ${number} created`); setNumber(""); }); }
  function transition(order, action, approve) { run(async () => { await api(`/orders/${order.id}/${action}`, action === "review" ? { approve } : {}); await refresh(); setNotice(`Order ${order.number} updated`); }); }
  if (loading) return <main><p role="status">Loading your workspace…</p></main>;
  return <main>
    <header><div><h1>Orders</h1><p>Create, submit and review your team’s orders.</p></div>{user ? <div className="account"><span>{user.name} · {user.role} · Team {user.tenant}</span><button disabled={busy} onClick={() => run(async () => { await api("/auth/logout", {}); setUser(null); setOrders([]); })}>Sign out</button></div> : null}</header>
    {error ? <p role="alert" className="error">{error}</p> : null}<p role="status" className="notice">{notice}</p>
    {!user ? <section className="login"><h2>Sign in</h2><form onSubmit={login}><label>Username<input name="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required /></label><label>Password<input name="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label><button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></form></section> : <>
      {user.role === "employee" ? <section aria-labelledby="new-order"><h2 id="new-order">New order</h2><form className="order-form" onSubmit={create}><label>Order number<input value={number} onChange={e => setNumber(e.target.value)} maxLength={80} required /></label><label>Quantity<input type="number" value={quantity} onChange={e => setQuantity(e.target.value)} min="1" max="10000" step="1" required /></label><label>Unit price (USD)<input type="number" value={price} onChange={e => setPrice(e.target.value)} min="0" max="1000000" step="0.00000001" required /></label><button className="primary" disabled={busy}>{busy ? "Working…" : "Create order"}</button></form></section> : null}
      <section aria-labelledby="order-list"><div className="section-heading"><h2 id="order-list">{user.role === "manager" ? "Team orders" : "Your orders"}</h2><button disabled={busy} onClick={() => run(refresh)}>Refresh</button></div><div className="table-wrap" role="region" aria-label="Orders table" tabIndex="0"><table><thead><tr><th scope="col">Order</th><th scope="col">Owner</th><th scope="col">Quantity</th><th scope="col">Unit price</th><th scope="col">Total</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>{orders.map(order => <tr key={order.id}><th scope="row">{order.number}</th><td>{order.owner}</td><td>{order.quantity}</td><td>{money(order.price)}</td><td>{money(order.total)}</td><td><span className={`status ${order.status.toLowerCase()}`}>{order.status}</span></td><td className="actions">{order.status === "Draft" && user.role === "employee" && order.owner === user.name ? <button disabled={busy} aria-label={`Submit ${order.number}`} onClick={() => transition(order, "submit")}>Submit</button> : null}{order.status === "Submitted" && user.role === "manager" ? <><button disabled={busy} aria-label={`Approve ${order.number}`} onClick={() => transition(order, "review", true)}>Approve</button><button disabled={busy} aria-label={`Reject ${order.number}`} onClick={() => transition(order, "review", false)}>Reject</button></> : null}</td></tr>)}</tbody></table></div>{orders.length === 0 ? <p className="empty">No orders yet. Create an order to get started.</p> : null}</section>
    </>}
  </main>;
}
