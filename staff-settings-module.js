/* GORA 2.0 — Staff, Branches & Settings
 * Staff identities are created through Supabase Auth administration,
 * never by exposing service-role credentials in this browser module.
 * This module lists existing staff and manages branch records only.
 */
(() => {
 "use strict";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const handles=n=>n==="Staff & Settings";
 let ctx,branches=[],staff=[];
 const manager=()=>["SUPER_ADMIN","MANAGER"].includes(ctx.profile?.roleCode);
 async function load(){
  const org=ctx.organization.id;
  const [b,u]=await Promise.all([
   ctx.db.from("branches").select("id,branch_code,branch_name,address,phone,is_head_office,status,created_at").eq("organization_id",org).order("branch_name"),
   ctx.db.from("user_roles").select("id,user_id,role_id,is_active,assigned_at,roles(role_code,role_name)").eq("organization_id",org).order("assigned_at",{ascending:false})
  ]);
  if(b.error)throw b.error;if(u.error)throw u.error;
  branches=b.data||[];
  const ids=[...new Set((u.data||[]).map(x=>x.user_id))];
  const p=ids.length?await ctx.db.from("profiles").select("id,full_name,phone,active").in("id",ids):{data:[],error:null};
  if(p.error)throw p.error;
  const pm=new Map((p.data||[]).map(x=>[x.id,x]));
  staff=(u.data||[]).map(x=>({...x,profile:pm.get(x.user_id)}));
 }
 function render(){
  const p=document.getElementById("pageContent");
  p.innerHTML=`<section class="module-section"><div class="module-header"><div><h2>Staff, Branches & Settings</h2><p>Review organisation access and maintain branch directory.</p></div>${manager()?'<button class="btn btn-primary" id="addBranch">+ Add branch</button>':""}</div>
   <div class="stats-grid"><div class="stat-card stat-blue"><div class="stat-top">Branches</div><strong>${branches.length}</strong></div><div class="stat-card stat-blue"><div class="stat-top">Staff role assignments</div><strong>${staff.length}</strong></div><div class="stat-card stat-blue"><div class="stat-top">Active staff assignments</div><strong>${staff.filter(x=>x.is_active&&x.profile?.active).length}</strong></div></div>
   <section class="panel"><h3>Branch directory</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Code</th><th>Branch</th><th>Phone</th><th>Head office</th><th>Status</th>${manager()?"<th>Action</th>":""}</tr></thead><tbody>${branches.map(b=>`<tr><td>${esc(b.branch_code)}</td><td>${esc(b.branch_name)}<small>${esc(b.address||"")}</small></td><td>${esc(b.phone||"—")}</td><td>${b.is_head_office?"Yes":"No"}</td><td>${esc(b.status)}</td>${manager()?`<td><button class="btn btn-soft" data-edit-branch="${b.id}">Edit</button></td>`:""}</tr>`).join("")||`<tr><td colspan="6">No branches configured.</td></tr>`}</tbody></table></div></section>
   <section class="panel"><h3>Staff access register</h3><p>Staff accounts are provisioned in Supabase Auth. This screen does not create login credentials or expose secret keys.</p><div class="table-wrap"><table class="data-table"><thead><tr><th>Staff member</th><th>Phone</th><th>Role</th><th>Account</th><th>Organisation access</th></tr></thead><tbody>${staff.map(s=>`<tr><td>${esc(s.profile?.full_name||s.user_id)}</td><td>${esc(s.profile?.phone||"—")}</td><td>${esc(s.roles?.role_name||s.roles?.role_code||"—")}</td><td>${s.profile?.active?"Active":"Inactive"}</td><td>${s.is_active?"Enabled":"Disabled"}</td></tr>`).join("")||`<tr><td colspan="5">No staff assignments found.</td></tr>`}</tbody></table></div></section></section>`;
  const add=p.querySelector("#addBranch");if(add)add.onclick=()=>branchForm();
  p.querySelectorAll("[data-edit-branch]").forEach(b=>b.onclick=()=>branchForm(branches.find(x=>x.id===b.dataset.editBranch)));
 }
 function branchForm(b=null){
  const p=document.getElementById("pageContent");p.insertAdjacentHTML("beforeend",`<section class="panel" id="branchFormPanel"><h3>${b?"Edit branch":"Register branch"}</h3><form id="branchForm" class="form-grid">
   <label>Branch code<input name="branch_code" maxlength="20" value="${esc(b?.branch_code||"")}" required></label><label>Branch name<input name="branch_name" maxlength="100" value="${esc(b?.branch_name||"")}" required></label>
   <label>Phone<input name="phone" value="${esc(b?.phone||"")}"></label><label>Address<input name="address" value="${esc(b?.address||"")}"></label>
   <label>Status<select name="status"><option ${b?.status==="ACTIVE"?"selected":""}>ACTIVE</option><option ${b?.status==="INACTIVE"?"selected":""}>INACTIVE</option></select></label>
   <label><input type="checkbox" name="is_head_office" ${b?.is_head_office?"checked":""}> Head office</label>
   <div><button class="btn btn-primary" type="submit">Save branch</button> <button class="btn btn-soft" type="button" id="branchCancel">Cancel</button></div></form></section>`);
  p.querySelector("#branchCancel").onclick=()=>p.querySelector("#branchFormPanel").remove();
  p.querySelector("#branchForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),payload={branch_code:String(f.get("branch_code")).trim().toUpperCase(),branch_name:String(f.get("branch_name")).trim(),phone:String(f.get("phone")||"").trim()||null,address:String(f.get("address")||"").trim()||null,status:f.get("status"),is_head_office:f.get("is_head_office")==="on",organization_id:ctx.organization.id,updated_at:new Date().toISOString()};
   const result=b?await ctx.db.from("branches").update(payload).eq("id",b.id).eq("organization_id",ctx.organization.id):await ctx.db.from("branches").insert(payload);
   if(result.error){ctx.toast(result.error.message,"error");return;}ctx.toast("Branch saved.");await refresh();};
 }
 async function refresh(){const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Refreshing staff and branches…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">${esc(e.message)}</div>`;}}
 async function renderModule(n,c){ctx=c;const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Loading staff and branch settings…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">Staff settings could not load: ${esc(e.message)}. Check organisation RLS policies.</div>`;}}
 window.GORAStaffSettingsModule={handles,render:renderModule};
})();
