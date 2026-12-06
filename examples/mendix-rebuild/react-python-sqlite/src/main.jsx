import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {request} from './api';
import './style.css';

function Login({onLogin}) {
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e){e.preventDefault();setBusy(true);setError('');const data=new FormData(e.target);try{onLogin(await request('/login','POST',Object.fromEntries(data)))}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <main className="login"><h1>Orders</h1><p>Sign in to manage your orders.</p><form onSubmit={submit}><label>Username<input name="username" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>{error&&<p role="alert">{error}</p>}<button disabled={busy}>{busy?'Signing in…':'Sign in'}</button></form></main>
}
function DraftForm({onSaved}) {
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e){e.preventDefault();setBusy(true);setError('');const form=e.target,data=new FormData(form);try{await request('/orders','POST',{number:data.get('number'),quantity:data.get('quantity'),price:data.get('price')});form.reset();onSaved()}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <section aria-labelledby="new-order"><h2 id="new-order">New order</h2><form onSubmit={submit} className="draft-form"><label>Order number<input name="number" maxLength={80} placeholder="e.g. PO-2026-001" /></label><label>Quantity<input name="quantity" inputMode="numeric" type="number" min="1" step="1" required /></label><label>Unit price<input name="price" inputMode="decimal" type="number" min="0" step="0.00000001" required /></label><button disabled={busy}>{busy?'Saving…':'Save draft'}</button>{error&&<p role="alert">{error}</p>}</form><p className="hint">Totals are calculated when you submit an order.</p></section>
}
function OrderTable({user,orders,onChange}) {
 const [busy,setBusy]=useState(null),[error,setError]=useState('');
 async function act(order,action,body={}){setBusy(order.id);setError('');try{await request(`/orders/${order.id}/${action}`,'POST',body);await onChange()}catch(e){setError(e.message)}finally{setBusy(null)}}
 return <>{error&&<p role="alert">{error} <button className="secondary" onClick={onChange}>Refresh orders</button></p>}<div className="table-wrap"><table><thead><tr><th>Order</th><th>Owner</th><th>Quantity</th><th>Unit price</th><th>Total</th><th>Status</th><th>Action</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td>{o.number||'Untitled order'}</td><td>{o.owner}</td><td>{o.quantity}</td><td>{o.price}</td><td>{o.total}</td><td><span className={`status ${o.status.toLowerCase()}`}>{o.status}</span></td><td>{user.role==='employee'&&o.status==='Draft'&&<button disabled={busy===o.id} onClick={()=>act(o,'submit')}>Submit</button>}{user.role==='manager'&&o.status==='Submitted'&&<div className="actions"><button disabled={busy===o.id} onClick={()=>act(o,'review',{approve:true})}>Approve</button><button className="secondary" disabled={busy===o.id} onClick={()=>act(o,'review',{approve:false})}>Reject</button></div>}</td></tr>)}</tbody></table></div>{orders.length===0&&<p className="empty">No orders yet. {user.role==='employee'?'Create a draft to get started.':'Submitted orders will appear here for review.'}</p>}</>
}
function Workspace({user,onLogout}) {
 const [orders,setOrders]=useState([]),[total,setTotal]=useState(0),[offset,setOffset]=useState(0),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 async function load(){setLoading(true);try{const data=await request(`/orders?offset=${offset}&limit=25`);setOrders(data.items);setTotal(data.total);setError('')}catch(e){setError(e.message)}finally{setLoading(false)}}
 useEffect(()=>{load()},[offset]);
 return <><header><strong>Orders</strong><div><span>{user.username} · {user.role} · {user.tenant}</span><button className="secondary" onClick={async()=>{try{await request('/logout','POST',{});onLogout()}catch(e){setError(e.message)}}}>Sign out</button></div></header><main><div className="heading"><div><h1>{user.role==='manager'?'Review orders':'Your orders'}</h1><p>{user.role==='manager'?'Approve or reject submitted orders in your tenant.':'Create a draft, then submit it for review.'}</p></div><button className="secondary" onClick={load} disabled={loading}>Refresh</button></div>{user.role==='employee'&&<DraftForm onSaved={load}/>}<section aria-label="Orders overview"><h2>Orders <span className="count">{total}</span></h2>{error?<p role="alert">{error} <button onClick={load}>Retry</button></p>:<OrderTable user={user} orders={orders} onChange={load}/>}<nav aria-label="Order pages"><button className="secondary" disabled={offset===0||loading} onClick={()=>setOffset(Math.max(0,offset-25))}>Previous</button><span>{total===0?'0 orders':`${offset+1}–${Math.min(offset+25,total)} of ${total}`}</span><button className="secondary" disabled={offset+25>=total||loading} onClick={()=>setOffset(offset+25)}>Next</button></nav></section></main></>
}
function App(){const [user,setUser]=useState(null),[ready,setReady]=useState(false);useEffect(()=>{request('/session').then(setUser).catch(()=>{}).finally(()=>setReady(true))},[]);if(!ready)return <p role="status">Loading…</p>;return user?<Workspace user={user} onLogout={()=>setUser(null)}/>:<Login onLogin={setUser}/>}
createRoot(document.getElementById('root')).render(<App/>);
