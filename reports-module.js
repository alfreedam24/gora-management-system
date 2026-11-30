/* GORA 2.0 — Reports module (read-only)
 * Uses existing members, chama_groups, gora2_loan_accounts,
 * gora2_loan_schedules, gora2_loan_repayments, expense_requests,
 * gora_journal_entries and gora_journal_entry_lines.
 */
(() => {
  "use strict";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money = v => new Intl.NumberFormat("en-KE",{style:"currency",currency:"KES",maximumFractionDigits:2}).format(Number(v||0));
  const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Nairobi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const handles = n => n === "Reports";
  let ctx, from = `${today().slice(0,4)}-01-01`, to = today(), tab = "overview", data = {};
  async function rows(table, select, dateCol) {
    let q = ctx.db.from(table).select(select).eq("organization_id",ctx.organization.id);
    if (dateCol) q = q.gte(dateCol,from).lte(dateCol,to);
    const {data:d,error} = await q.limit(5000);
    if(error) throw new Error(`${table}: ${error.message}`);
    return d || [];
  }
  async function load() {
    const org = ctx.organization.id;
    const [members,groups,loans,schedules,repayments,expenses,journals] = await Promise.all([
      rows("members","id,full_name,status,registration_date,branch_id","registration_date"),
      rows("chama_groups","id,group_name,status,created_at"),
      rows("gora2_loan_accounts","id,account_number,borrower_type,principal_amount,total_repayment,status,disbursed_on,member_id,individual_borrower_id,group_id","disbursed_on"),
      rows("gora2_loan_schedules","id,loan_account_id,due_date,total_due,status","due_date"),
      rows("gora2_loan_repayments","id,loan_account_id,payment_date,amount,status","payment_date"),
      rows("expense_requests","id,expense_date,category,amount_requested,settled_amount,status","expense_date"),
      rows("gora_journal_entries","id,entry_date,status,description","entry_date")
    ]);
    data={members,groups,loans,schedules,repayments,expenses,journals};
  }
  const sum=(xs,k)=>xs.reduce((s,x)=>s+Number(x[k]||0),0);
  function card(label,value,note=""){return `<article class="stat-card stat-blue"><div class="stat-top">${esc(label)}</div><strong>${value}</strong><small>${esc(note)}</small></article>`;}
  function table(headers,body){return `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${body||`<tr><td colspan="${headers.length}">No records for this period.</td></tr>`}</tbody></table></div>`;}
  function overview(){
    const paid=data.repayments.filter(x=>x.status==="POSTED");
    const posted=data.journals.filter(x=>x.status==="posted");
    return `<div class="stats-grid">
      ${card("Members registered",data.members.length,`${from} – ${to}`)}
      ${card("Groups",data.groups.length,"All statuses")}
      ${card("Loans disbursed",money(sum(data.loans,"principal_amount")),`${data.loans.length} accounts`)}
      ${card("Repayments received",money(sum(paid,"amount")),`${paid.length} posted repayments`)}
      ${card("Expenses requested",money(sum(data.expenses,"amount_requested")),`${data.expenses.length} requests`)}
      ${card("Posted journals",posted.length,"Accounting records")}
    </div>
    <section class="panel"><h3>Reporting notes</h3><p>Reports use the selected date range and the active organisation. Repayments are counted only when status is POSTED. Loan principal is based on disbursement dates. These operational summaries do not replace a reconciled trial balance.</p></section>`;
  }
  function reportTable(){
    if(tab==="members") return `<section class="panel"><h3>Member register</h3>${table(["Member","Status","Registration date"],data.members.map(x=>`<tr><td>${esc(x.full_name)}</td><td>${esc(x.status)}</td><td>${esc(x.registration_date)}</td></tr>`).join(""))}</section>`;
    if(tab==="loans") return `<section class="panel"><h3>Loan portfolio</h3>${table(["Account","Borrower type","Principal","Total repayment","Status","Disbursed"],data.loans.map(x=>`<tr><td>${esc(x.account_number)}</td><td>${esc(x.borrower_type)}</td><td>${money(x.principal_amount)}</td><td>${money(x.total_repayment)}</td><td>${esc(x.status)}</td><td>${esc(x.disbursed_on)}</td></tr>`).join(""))}</section>`;
    if(tab==="repayments") return `<section class="panel"><h3>Repayment register</h3>${table(["Date","Loan account","Amount","Status"],data.repayments.map(x=>`<tr><td>${esc(x.payment_date)}</td><td>${esc(x.loan_account_id)}</td><td>${money(x.amount)}</td><td>${esc(x.status)}</td></tr>`).join(""))}</section>`;
    if(tab==="groups") return `<section class="panel"><h3>Chama register</h3>${table(["Group","Status","Created"],data.groups.map(x=>`<tr><td>${esc(x.group_name)}</td><td>${esc(x.status)}</td><td>${esc(String(x.created_at||"").slice(0,10))}</td></tr>`).join(""))}</section>`;
    if(tab==="expenses") return `<section class="panel"><h3>Expense requests</h3>${table(["Date","Category","Requested","Settled","Status"],data.expenses.map(x=>`<tr><td>${esc(x.expense_date)}</td><td>${esc(x.category)}</td><td>${money(x.amount_requested)}</td><td>${money(x.settled_amount)}</td><td>${esc(x.status)}</td></tr>`).join(""))}</section>`;
    return overview();
  }
  function render(){
    const p=document.getElementById("pageContent");
    p.innerHTML=`<section class="module-section"><div class="module-header"><div><h2>Reports & Analytics</h2><p>Organisation-level operational reports. Read-only.</p></div></div>
      <div class="toolbar"><label>From <input id="repFrom" type="date" value="${esc(from)}"></label><label>To <input id="repTo" type="date" value="${esc(to)}"></label><button class="btn btn-primary" id="repApply">Apply</button><button class="btn btn-soft" id="repRefresh">Refresh</button></div>
      <div class="profile-tabs">${[["overview","Overview"],["members","Members"],["groups","Chamas"],["loans","Loans"],["repayments","Repayments"],["expenses","Expenses"]].map(([k,v])=>`<button class="profile-tab ${tab===k?"active":""}" data-report="${k}">${v}</button>`).join("")}</div><div id="reportBody">${reportTable()}</div></section>`;
    p.querySelectorAll("[data-report]").forEach(b=>b.onclick=()=>{tab=b.dataset.report;render();});
    p.querySelector("#repApply").onclick=async()=>{const f=p.querySelector("#repFrom").value,t=p.querySelector("#repTo").value;if(!f||!t||f>t){ctx.toast("Choose a valid date range.","error");return;}from=f;to=t;await refresh();};
    p.querySelector("#repRefresh").onclick=refresh;
  }
  async function refresh(){try{await load();render();}catch(e){ctx.toast(e.message,"error");}}
  async function renderModule(name,context){ctx=context;const p=document.getElementById("pageContent");p.innerHTML='<div class="loading-panel">Loading reports…</div>';try{await load();render();}catch(e){p.innerHTML=`<div class="warning-box">Reports could not load: ${esc(e.message)}. Check table permissions and schema.</div>`;}}
  window.GORAReportsModule={handles,render:renderModule};
})();
