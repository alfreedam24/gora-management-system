/* GORA 2.0 — Calendar & Reminders
 * Calendar events are stored in gora_calendar_events.
 * Existing chama meetings and loan schedules are shown as linked read-only items.
 */
(() => {
 "use strict";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Nairobi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const monthEnd=m=>new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),0).getDate();
 const handles=n=>n==="Calendar"||n==="Calendar & Reminders";
 let ctx,events=[],meetings=[],schedules=[],groups=[],month=today().slice(0,7),selectedDate=today();
 const canManage=()=>["SUPER_ADMIN","MANAGER"].includes(ctx.profile?.roleCode);
 async function load(){
  const org=ctx.organization.id;
  const [e,m,s,g]=await Promise.all([
   ctx.db.from("gora_calendar_events").select("*").eq("organization_id",org).gte("event_date",`${month}-01`).lte("event_date",`${month}-${String(monthEnd(month)).padStart(2,"0")}`).order("event_date"),
   ctx.db.from("chama_meetings").select("id,group_id,meeting_date,meeting_time,venue,notes").eq("organization_id",org).gte("meeting_date",`${month}-01`).lte("meeting_date",`${month}-${String(monthEnd(month)).padStart(2,"0")}`).order("meeting_date"),
   ctx.db.from("gora2_loan_schedules").select("id,loan_account_id,due_date,total_due,status").eq("organization_id",org).gte("due_date",`${month}-01`).lte("due_date",`${month}-${String(monthEnd(month)).padStart(2,"0")}`).order("due_date"),
   ctx.db.from("chama_groups").select("id,group_name").eq("organization_id",org)
  ]);
  for(const r of [e,m,s,g])if(r.error)throw r.error;
  events=e.data||[];meetings=m.data||[];schedules=s.data||[];groups=g.data||[];
 }
 function groupName(id){return groups.find(x=>x.id===id)?.group_name||"Chama meeting";}
 function dayItems(date){return [
  ...events.filter(x=>x.event_date===date).map(x=>({kind:"Event",title:x.title,time:x.event_time,detail:x.description||"",id:x.id})),
  ...meetings.filter(x=>x.meeting_date===date).map(x=>({kind:"Meeting",title:groupName(x.group_id),time:x.meeting_time,detail:x.venue||x.notes||"",id:x.id})),
  ...schedules.filter(x=>x.due_date===date).map(x=>({kind:"Loan due",title:`Loan ${x.loan_account_id.slice(0,8)}`,time:"",detail:`Due ${Number(x.total_due||0).toLocaleString("en-KE")} KES · ${x.status}`,id:x.id}))
 ].sort((a,b)=>String(a.time||"").localeCompare(String(b.time||"")));}
 function render(){
  const p=document.getElementById("pageContent"),days=Array.from({length:monthEnd(month)},(_,i)=>`${month}-${String(i+1).padStart(2,"0")}`);
  p.innerHTML=`<section class="module-section"><div class="module-header"><div><h2>Calendar & Reminders</h2><p>Events, chama meetings and scheduled loan dues.</p></div>${canManage()?'<button class="btn btn-primary" id="newCalEvent">+ Add event</button>':""}</div>
  <div class="toolbar"><label>Month <input id="calMonth" type="month" value="${esc(month)}"></label><button class="btn btn-soft" id="calRefresh">Refresh</button></div>
  <div class="stats-grid">${[["Events",events.length],["Meetings",meetings.length],["Loan instalments",schedules.length]].map(([k,v])=>`<div class="stat-card stat-blue"><div class="stat-top">${k}</div><strong>${v}</strong></div>`).join("")}</div>
  <div class="panel"><div class="calendar-grid">${days.map(d=>`<button class="calendar-day ${selectedDate===d?"active":""} ${dayItems(d).length?"has-items":""}" data-day="${d}"><b>${Number(d.slice(-2))}</b><small>${dayItems(d).length} item(s)</small></button>`).join("")}</div></div>
  <section class="panel"><h3>${esc(selectedDate)} schedule</h3>${dayItems(selectedDate).map(x=>`<article class="list-row"><div><b>${esc(x.title)}</b><small>${esc(x.kind)} · ${esc(x.time||"All day")} · ${esc(x.detail)}</small></div></article>`).join("")||"<p>No scheduled items on this date.</p>"}</section></section>`;
  p.querySelector("#calMonth").onchange=async e=>{if(e.target.value){month=e.target.value;selectedDate=`${month}-01`;await refresh();}};
  p.querySelector("#calRefresh").onclick=refresh;
  p.querySelectorAll("[data-day]").forEach(b=>b.onclick=()=>{selectedDate=b.dataset.day;render();});
  const add=p.querySelector("#newCalEvent");if(add)add.onclick=eventForm;
 }
 function eventForm(){
  const p=document.getElementById("pageContent");
  p.insertAdjacentHTML("beforeend",`<div class="panel" id="calFormPanel"><h3>New calendar event</h3><form id="calForm" class="form-grid">
   <label>Title<input name="title" maxlength="120" required></label><label>Date<input name="event_date" type="date" value="${esc(selectedDate)}" required></label><label>Time<input name="event_time" type="time"></label>
   <label>Category<select name="category"><option>GENERAL</option><option>MEETING</option><option>FOLLOW_UP</option><option>DEADLINE</option><option>TRAINING</option></select></label>
   <label class="full-width">Description<textarea name="description" rows="3"></textarea></label>
   <div><button class="btn btn-primary" type="submit">Save event</button> <button class="btn btn-soft" id="calCancel" type="button">Cancel</button></div></form></div>`);
  p.querySelector("#calCancel").onclick=()=>p.querySelector("#calFormPanel").remove();
  p.querySelector("#calForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const payload={organization_id:ctx.organization.id,title:String(f.get("title")).trim(),event_date:f.get("event_date"),event_time:f.get("event_time")||null,category:f.get("category"),description:String(f.get("description")||"").trim()||null,created_by:ctx.authUser.id};
   const {error}=await ctx.db.from("gora_calendar_events").insert(payload);if(error){ctx.toast(error.message,"error");return;}selectedDate=payload.event_date;month=selectedDate.slice(0,7);ctx.toast("Calendar event saved.");await refresh();};
 }
 async function refresh(){const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Refreshing calendar…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">${esc(e.message)}</div>`;}}
 async function renderModule(n,c){ctx=c;const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Loading calendar…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">Calendar could not load: ${esc(e.message)}. Apply the calendar SQL migration and confirm access.</div>`;}}
 window.GORACalendarModule={handles,render:renderModule};
})();
