/* GORA 2.0 — Meetings & Fines
 * Uses existing chama_meetings, chama_meeting_attendance,
 * chama_memberships, members and new gora_fine_assessments.
 * Fine assessment is not a payment and does not post a journal.
 */
(() => {
 "use strict";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=v=>new Intl.NumberFormat("en-KE",{style:"currency",currency:"KES",maximumFractionDigits:2}).format(Number(v||0));
 const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Nairobi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const handles=n=>n==="Meetings & Fines";
 let ctx,groups=[],meetings=[],members=[],assessments=[],tab="meetings",selectedMeeting=null;
 const manager=()=>["SUPER_ADMIN","MANAGER"].includes(ctx.profile?.roleCode);
 async function load(){
  const org=ctx.organization.id;
  const [g,m,mem,f]=await Promise.all([
   ctx.db.from("chama_groups").select("id,group_name").eq("organization_id",org).order("group_name"),
   ctx.db.from("chama_meetings").select("id,group_id,meeting_date,meeting_time,venue,notes").eq("organization_id",org).order("meeting_date",{ascending:false}).limit(300),
   ctx.db.from("members").select("id,full_name,chama_group_id,status").eq("organization_id",org).order("full_name").limit(2000),
   ctx.db.from("gora_fine_assessments").select("id,member_id,group_id,fine_date,category,description,amount,status,created_at").eq("organization_id",org).order("fine_date",{ascending:false}).limit(1000)
  ]);
  for(const r of [g,m,mem,f])if(r.error)throw r.error;
  groups=g.data||[];meetings=m.data||[];members=mem.data||[];assessments=f.data||[];
 }
 const groupName=id=>groups.find(x=>x.id===id)?.group_name||"—";
 const memberName=id=>members.find(x=>x.id===id)?.full_name||"—";
 function render(){
  const p=document.getElementById("pageContent");
  p.innerHTML=`<section class="module-section"><div class="module-header"><div><h2>Meetings & Fines</h2><p>Record chama meetings, attendance and assessed fines.</p></div>${manager()?'<button class="btn btn-primary" id="newMeeting">+ Schedule meeting</button>':""}</div>
  <div class="profile-tabs"><button class="profile-tab ${tab==="meetings"?"active":""}" data-tab="meetings">Meetings & Attendance</button><button class="profile-tab ${tab==="fines"?"active":""}" data-tab="fines">Fine Assessments</button></div>
  ${tab==="meetings"?meetingView():fineView()}</section>`;
  p.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;selectedMeeting=null;render();});
  const add=p.querySelector("#newMeeting");if(add)add.onclick=meetingForm;
  p.querySelectorAll("[data-attendance]").forEach(b=>b.onclick=()=>attendanceView(b.dataset.attendance));
  const back=p.querySelector("#backMeetings");if(back)back.onclick=()=>{selectedMeeting=null;render();};
  const fine=p.querySelector("#newFine");if(fine)fine.onclick=fineForm;
 }
 function meetingView(){
  if(selectedMeeting){const m=meetings.find(x=>x.id===selectedMeeting);return `<section class="panel"><div class="panel-head"><div><h3>${esc(groupName(m?.group_id))}</h3><p>${esc(m?.meeting_date)} · ${esc(m?.venue||"")}</p></div><button class="btn btn-soft" id="backMeetings">Back</button></div><button class="btn btn-primary" data-attendance="${m.id}">Take attendance</button><div id="attendanceArea"></div></section>`;}
  return `<section class="panel"><h3>Meeting register</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Group</th><th>Time</th><th>Venue</th><th></th></tr></thead><tbody>${meetings.map(m=>`<tr><td>${esc(m.meeting_date)}</td><td>${esc(groupName(m.group_id))}</td><td>${esc(m.meeting_time||"—")}</td><td>${esc(m.venue||"—")}</td><td><button class="btn btn-soft" data-attendance="${m.id}">Attendance</button></td></tr>`).join("")||`<tr><td colspan="5">No meetings recorded.</td></tr>`}</tbody></table></div></section>`;
 }
 function fineView(){return `<section class="panel"><div class="panel-head"><div><h3>Fine assessments</h3><p>Outstanding assessments are not treated as received money.</p></div>${manager()?'<button class="btn btn-primary" id="newFine">+ Assess fine</button>':""}</div><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Member</th><th>Group</th><th>Category</th><th>Amount</th><th>Status</th></tr></thead><tbody>${assessments.map(f=>`<tr><td>${esc(f.fine_date)}</td><td>${esc(memberName(f.member_id))}</td><td>${esc(groupName(f.group_id))}</td><td>${esc(f.category)}</td><td>${money(f.amount)}</td><td>${esc(f.status)}</td></tr>`).join("")||`<tr><td colspan="6">No fine assessments recorded.</td></tr>`}</tbody></table></div></section>`;}
 function meetingForm(){
  const p=document.getElementById("pageContent");p.insertAdjacentHTML("beforeend",`<section class="panel" id="meetingFormPanel"><h3>Schedule chama meeting</h3><form id="meetingForm" class="form-grid"><label>Group<select name="group_id" required><option value="">Select group</option>${groups.map(g=>`<option value="${g.id}">${esc(g.group_name)}</option>`).join("")}</select></label><label>Date<input name="meeting_date" type="date" value="${today()}" required></label><label>Time<input name="meeting_time" type="time"></label><label>Venue<input name="venue"></label><label class="full-width">Agenda / Notes<textarea name="notes" rows="3"></textarea></label><div><button class="btn btn-primary">Save meeting</button> <button class="btn btn-soft" type="button" id="cancelMeeting">Cancel</button></div></form></section>`);
  p.querySelector("#cancelMeeting").onclick=()=>p.querySelector("#meetingFormPanel").remove();
  p.querySelector("#meetingForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),payload={organization_id:ctx.organization.id,group_id:f.get("group_id"),meeting_date:f.get("meeting_date"),meeting_time:f.get("meeting_time")||null,venue:String(f.get("venue")||"").trim()||null,notes:String(f.get("notes")||"").trim()||null,recorded_by:ctx.authUser.id};const {error}=await ctx.db.from("chama_meetings").insert(payload);if(error){ctx.toast(error.message,"error");return;}ctx.toast("Meeting saved.");await refresh();};
 }
 async function attendanceView(meetingId){
  selectedMeeting=meetingId;render();
  const area=document.getElementById("attendanceArea"),m=meetings.find(x=>x.id===meetingId);
  const {data:links,error}=await ctx.db.from("chama_memberships").select("member_id").eq("organization_id",ctx.organization.id).eq("group_id",m.group_id).eq("status","ACTIVE");
  if(error){area.textContent=error.message;return;}
  const ids=(links||[]).map(x=>x.member_id),list=members.filter(x=>ids.includes(x.id));
  const {data:existing}=await ctx.db.from("chama_meeting_attendance").select("member_id,attendance_status").eq("meeting_id",meetingId).eq("organization_id",ctx.organization.id);
  const map=new Map((existing||[]).map(x=>[x.member_id,x.attendance_status]));
  area.innerHTML=`<form id="attendanceForm">${list.map(x=>`<label class="list-row"><span>${esc(x.full_name)}</span><select name="${x.id}"><option value="PRESENT" ${map.get(x.id)==="PRESENT"?"selected":""}>Present</option><option value="ABSENT" ${map.get(x.id)==="ABSENT"?"selected":""}>Absent</option><option value="EXCUSED" ${map.get(x.id)==="EXCUSED"?"selected":""}>Excused</option></select></label>`).join("")}<button class="btn btn-primary" type="submit">Save attendance</button></form>`;
  area.querySelector("#attendanceForm").onsubmit=async e=>{e.preventDefault();const form=new FormData(e.currentTarget);for(const x of list){const status=form.get(x.id);const prior=map.has(x.id);const payload={organization_id:ctx.organization.id,meeting_id:meetingId,group_id:m.group_id,member_id:x.id,attendance_status:status,recorded_by:ctx.authUser.id};const r=prior?await ctx.db.from("chama_meeting_attendance").update({attendance_status:status,recorded_by:ctx.authUser.id}).eq("meeting_id",meetingId).eq("member_id",x.id):await ctx.db.from("chama_meeting_attendance").insert(payload);if(r.error){ctx.toast(r.error.message,"error");return;}}ctx.toast("Attendance saved.");};
 }
 function fineForm(){
  const p=document.getElementById("pageContent");p.insertAdjacentHTML("beforeend",`<section class="panel" id="fineFormPanel"><h3>Assess member fine</h3><form id="fineForm" class="form-grid"><label>Group<select name="group_id" id="fineGroup" required><option value="">Select group</option>${groups.map(g=>`<option value="${g.id}">${esc(g.group_name)}</option>`).join("")}</select></label><label>Member<select name="member_id" id="fineMember" required><option value="">Select member</option></select></label><label>Date<input name="fine_date" type="date" value="${today()}" required></label><label>Category<select name="category"><option>ABSENCE</option><option>LATE_ATTENDANCE</option><option>MISSED_SAVINGS</option><option>OTHER</option></select></label><label>Amount (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label class="full-width">Description<textarea name="description" rows="2"></textarea></label><div><button class="btn btn-primary">Save assessment</button> <button class="btn btn-soft" type="button" id="cancelFine">Cancel</button></div></form></section>`);
  const group=p.querySelector("#fineGroup"),member=p.querySelector("#fineMember");
  group.onchange=()=>{member.innerHTML='<option value="">Select member</option>'+members.filter(x=>x.chama_group_id===group.value).map(x=>`<option value="${x.id}">${esc(x.full_name)}</option>`).join("");};
  p.querySelector("#cancelFine").onclick=()=>p.querySelector("#fineFormPanel").remove();
  p.querySelector("#fineForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),amount=Number(f.get("amount"));if(!Number.isFinite(amount)||amount<=0){ctx.toast("Enter a valid fine amount.","error");return;}const payload={organization_id:ctx.organization.id,group_id:f.get("group_id"),member_id:f.get("member_id"),fine_date:f.get("fine_date"),category:f.get("category"),description:String(f.get("description")||"").trim()||null,amount,status:"OUTSTANDING",created_by:ctx.authUser.id};const {error}=await ctx.db.from("gora_fine_assessments").insert(payload);if(error){ctx.toast(error.message,"error");return;}ctx.toast("Fine assessment saved as outstanding. No payment or journal was recorded.");tab="fines";await refresh();};
 }
 async function refresh(){const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Refreshing meetings and fines…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">${esc(e.message)}</div>`;}}
 async function renderModule(n,c){ctx=c;const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Loading meetings and fines…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">Meetings & Fines could not load: ${esc(e.message)}. Apply the module SQL migration and check access.</div>`;}}
 window.GORAMeetingsFinesModule={handles,render:renderModule};
})();
