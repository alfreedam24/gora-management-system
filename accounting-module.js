/* GORA 2.0 — Accounting & Ledger (read-only reporting module)
 * Uses existing gora_chart_of_accounts, gora_journal_entries,
 * and gora_journal_entry_lines. It does not create, edit, post,
 * reverse, or delete financial transactions.
 */
(() => {
  "use strict";

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  const money = value => new Intl.NumberFormat("en-KE", {
    style: "currency", currency: "KES", minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));

  const dateToday = () => {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Nairobi", year:"numeric", month:"2-digit", day:"2-digit"
    }).formatToParts(new Date());
    const x = Object.fromEntries(p.map(v => [v.type, v.value]));
    return `${x.year}-${x.month}-${x.day}`;
  };

  const handles = name => name === "Accounting";

  let ctx;
  let accounts = [];
  let entries = [];
  let lines = [];
  let activeTab = "overview";
  let selectedAccount = "";
  let fromDate = `${dateToday().slice(0, 4)}-01-01`;
  let toDate = dateToday();
  let selectedEntry = null;

  async function fetchAll(queryFactory, pageSize = 1000) {
    let result = [];
    let start = 0;
    while (true) {
      const { data, error } = await queryFactory()
        .range(start, start + pageSize - 1);
      if (error) throw error;
      result = result.concat(data || []);
      if (!data || data.length < pageSize) break;
      start += pageSize;
      if (start >= 20000) break;
    }
    return result;
  }

  async function load(c) {
    ctx = c;
    const orgId = ctx.organization?.id;
    if (!orgId) throw new Error("The active organization could not be identified.");

    const [a, e, l] = await Promise.all([
      fetchAll(() => ctx.db.from("gora_chart_of_accounts")
        .select("id,account_code,account_name,account_type,is_active,is_system_account")
        .order("account_code", {ascending:true})),
      fetchAll(() => ctx.db.from("gora_journal_entries")
        .select("id,journal_number,organization_id,entry_date,description,status,created_at,posted_at,created_by,posted_by")
        .eq("organization_id", orgId)
        .order("entry_date", {ascending:false})),
      fetchAll(() => ctx.db.from("gora_journal_entry_lines")
        .select("id,journal_entry_id,organization_id,account_id,debit,credit,line_description,created_at")
        .eq("organization_id", orgId))
    ]);

    accounts = a || [];
    entries = e || [];
    lines = l || [];
    render();
  }

  function dateInRange(value) {
    const d = String(value || "").slice(0, 10);
    return d >= fromDate && d <= toDate;
  }

  function entryById(id) {
    return entries.find(x => x.id === id);
  }

  function linesFor(entryId) {
    return lines.filter(x => x.journal_entry_id === entryId);
  }

  function accountById(id) {
    return accounts.find(x => x.id === id);
  }

  function postedLines(predicate = () => true) {
    return lines.filter(line => {
      const entry = entryById(line.journal_entry_id);
      return entry && entry.status === "posted" &&
        dateInRange(entry.entry_date) && predicate(line, entry);
    });
  }

  function totalsForAccount(accountId, period = "range") {
    const matching = lines.filter(line => {
      if (line.account_id !== accountId) return false;
      const entry = entryById(line.journal_entry_id);
      if (!entry || entry.status !== "posted") return false;
      const entryDate = String(entry.entry_date || "").slice(0, 10);
      if (period === "range") return dateInRange(entryDate);
      if (period === "through") return entryDate <= toDate;
      return true;
    });
    return matching.reduce((t, x) => ({
      debit: t.debit + Number(x.debit || 0),
      credit: t.credit + Number(x.credit || 0)
    }), {debit:0, credit:0});
  }

  function normalNet(account, totals) {
    const type = String(account.account_type || "").toLowerCase();
    return ["liability","equity","income"].includes(type)
      ? totals.credit - totals.debit
      : totals.debit - totals.credit;
  }

  function fmtDate(value) {
    return value ? String(value).slice(0, 10) : "—";
  }

  function shell() {
    document.getElementById("pageTitle").textContent = "Accounting & Ledger";
    document.getElementById("pageContent").innerHTML = `
      <div class="page-heading">
        <div>
          <h2>Accounting &amp; Ledger</h2>
          <p>View posted journals, account balances and financial reports.</p>
        </div>
      </div>
      <div class="toolbar" style="margin-bottom:16px">
        <label>From <input id="acctFrom" type="date" value="${esc(fromDate)}"></label>
        <label>To <input id="acctTo" type="date" value="${esc(toDate)}"></label>
        <button class="btn btn-primary" id="acctApply">Apply dates</button>
        <button class="btn btn-soft" id="acctRefresh">Refresh</button>
      </div>
      <div class="profile-tabs" id="acctTabs">
        ${[
          ["overview","Overview"],["chart","Chart of Accounts"],
          ["journals","Journal Entries"],["ledger","General Ledger"],
          ["trial","Trial Balance"],["income","Income Statement"],
          ["balance","Balance Sheet"]
        ].map(([id,label]) => `<button class="profile-tab ${activeTab===id?"active":""}" data-acct-tab="${id}">${label}</button>`).join("")}
      </div>
      <div id="acctContent"><div class="loading-panel">Loading accounting records…</div></div>
    `;

    document.querySelectorAll("[data-acct-tab]").forEach(button => {
      button.onclick = () => {
        activeTab = button.dataset.acctTab;
        selectedEntry = null;
        render();
      };
    });
    document.getElementById("acctApply").onclick = () => {
      const f = document.getElementById("acctFrom").value;
      const t = document.getElementById("acctTo").value;
      if (!f || !t || f > t) {
        ctx.toast("Select a valid date range.", "error");
        return;
      }
      fromDate = f; toDate = t; render();
    };
    document.getElementById("acctRefresh").onclick = () => load(ctx);
  }

  function stat(label, value, hint = "") {
    return `<div class="stat-card stat-blue"><div class="stat-top">${esc(label)}</div><strong>${value}</strong><small>${esc(hint)}</small></div>`;
  }

  function renderOverview() {
    const p = postedLines();
    const debit = p.reduce((s,x)=>s+Number(x.debit||0),0);
    const credit = p.reduce((s,x)=>s+Number(x.credit||0),0);
    const postedCount = entries.filter(x=>x.status==="posted" && dateInRange(x.entry_date)).length;
    const draftCount = entries.filter(x=>x.status==="draft").length;
    return `
      <div class="stats-grid">
        ${stat("Posted journals", postedCount, `${fromDate} to ${toDate}`)}
        ${stat("Draft journals", draftCount, "Not included in reports")}
        ${stat("Total debits", money(debit), "Posted journal lines")}
        ${stat("Total credits", money(credit), "Posted journal lines")}
      </div>
      <section class="panel">
        <h3>Accounting controls</h3>
        <p>Financial reports below include posted journal entries only. Draft and void entries are excluded.</p>
        <p class="note-box">This first release is read-only. It does not create or post manual journals, change account mappings, or reverse transactions. Existing transaction workflows remain responsible for financial posting.</p>
      </section>
      ${renderRecentJournals(8)}
    `;
  }

  function renderRecentJournals(limit = 100) {
    const rows = entries.slice().sort((a,b) =>
      String(b.entry_date||"").localeCompare(String(a.entry_date||""))
    ).slice(0, limit);
    return `
      <section class="panel">
        <div class="panel-head"><div><h3>Journal history</h3><p>Most recent journal entries</p></div></div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Journal no.</th><th>Date</th><th>Description</th><th>Status</th><th>Debit</th><th>Credit</th><th></th></tr></thead>
          <tbody>${rows.length ? rows.map(e => {
            const ls = linesFor(e.id);
            const d = ls.reduce((s,x)=>s+Number(x.debit||0),0);
            const cr = ls.reduce((s,x)=>s+Number(x.credit||0),0);
            return `<tr>
              <td>${esc(e.journal_number ?? e.id.slice(0,8))}</td>
              <td>${esc(fmtDate(e.entry_date))}</td>
              <td>${esc(e.description || "—")}</td>
              <td>${esc(e.status)}</td>
              <td>${money(d)}</td><td>${money(cr)}</td>
              <td><button class="btn btn-soft acct-entry" data-id="${esc(e.id)}">View</button></td>
            </tr>`;
          }).join("") : `<tr><td colspan="7">No journal entries found.</td></tr>`}</tbody>
        </table></div>
      </section>`;
  }

  function renderChart() {
    const rows = accounts.filter(a => a.is_active !== false);
    return `<section class="panel">
      <div class="panel-head"><div><h3>Chart of Accounts</h3><p>Existing shared GORA account catalogue</p></div></div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Code</th><th>Account name</th><th>Type</th><th>Normal balance</th><th>System account</th></tr></thead>
        <tbody>${rows.map(a=>`<tr>
          <td>${esc(a.account_code)}</td><td>${esc(a.account_name)}</td>
          <td>${esc(a.account_type)}</td><td>${esc(a.normal_balance||"—")}</td>
          <td>${a.is_system_account ? "Yes" : "No"}</td>
        </tr>`).join("") || `<tr><td colspan="5">No accounts found.</td></tr>`}</tbody>
      </table></div>
      <p class="small-note">Account creation and editing are intentionally disabled until the account ownership and permission model is confirmed.</p>
    </section>`;
  }

  function renderJournals() {
    if (selectedEntry) return renderEntryDetail(selectedEntry);
    return renderRecentJournals(500);
  }

  function renderEntryDetail(id) {
    const e = entryById(id);
    if (!e) return `<section class="panel">Journal entry not found.</section>`;
    const ls = linesFor(id);
    const debit = ls.reduce((s,x)=>s+Number(x.debit||0),0);
    const credit = ls.reduce((s,x)=>s+Number(x.credit||0),0);
    return `<section class="panel">
      <div class="panel-head">
        <div><h3>Journal ${esc(e.journal_number ?? id.slice(0,8))}</h3><p>${esc(fmtDate(e.entry_date))} · ${esc(e.description||"")}</p></div>
        <button class="btn btn-neutral" id="acctBackJournals">Back</button>
      </div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Account</th><th>Description</th><th>Debit</th><th>Credit</th></tr></thead>
        <tbody>${ls.map(l=>{
          const a=accountById(l.account_id);
          return `<tr><td>${esc(a ? `${a.account_code} — ${a.account_name}` : l.account_id)}</td>
            <td>${esc(l.line_description||"—")}</td><td>${money(l.debit)}</td><td>${money(l.credit)}</td></tr>`;
        }).join("")}</tbody>
        <tfoot><tr><th colspan="2">Totals</th><th>${money(debit)}</th><th>${money(credit)}</th></tr></tfoot>
      </table></div>
      <p>Status: <b>${esc(e.status)}</b> · Posted: ${esc(e.posted_at||"Not posted")}</p>
      ${Math.abs(debit-credit) < 0.005 ? `<p class="success-box">Debits and credits balance.</p>` : `<p class="warning-box">Warning: this journal does not balance. Do not alter it here; investigate the source posting workflow.</p>`}
    </section>`;
  }

  function renderLedger() {
    const options = accounts.map(a=>`<option value="${esc(a.id)}" ${selectedAccount===a.id?"selected":""}>${esc(a.account_code)} — ${esc(a.account_name)}</option>`).join("");
    const chosen = accounts.find(a=>a.id===selectedAccount);
    const rows = chosen ? lines.filter(l=>{
      if(l.account_id!==selectedAccount) return false;
      const e=entryById(l.journal_entry_id);
      return e && e.status==="posted" && dateInRange(e.entry_date);
    }).sort((a,b)=>String(entryById(a.journal_entry_id).entry_date).localeCompare(String(entryById(b.journal_entry_id).entry_date))) : [];
    let running = 0;
    const normal = chosen ? ["liability","equity","income"].includes(chosen.account_type) ? -1 : 1 : 1;
    return `<section class="panel">
      <h3>General Ledger</h3>
      <label>Account
        <select id="acctLedgerAccount"><option value="">Choose an account</option>${options}</select>
      </label>
      ${chosen ? `<p><b>${esc(chosen.account_code)} — ${esc(chosen.account_name)}</b></p>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Date</th><th>Journal</th><th>Description</th><th>Debit</th><th>Credit</th><th>Running balance</th></tr></thead>
        <tbody>${rows.map(l=>{
          const e=entryById(l.journal_entry_id);
          running += normal*(Number(l.debit||0)-Number(l.credit||0));
          return `<tr><td>${esc(fmtDate(e.entry_date))}</td><td>${esc(e.journal_number??e.id.slice(0,8))}</td><td>${esc(l.line_description||e.description||"")}</td><td>${money(l.debit)}</td><td>${money(l.credit)}</td><td>${money(Math.abs(running))} ${running<0?"Cr":"Dr"}</td></tr>`;
        }).join("") || `<tr><td colspan="6">No posted activity for this account in the selected period.</td></tr>`}</tbody>
      </table></div>` : `<p>Select an account to view its posted transactions.</p>`}
    </section>`;
  }

  function renderTrialBalance() {
    const rows = accounts.filter(a=>a.is_active!==false).map(a=>{
      const t=totalsForAccount(a.id,"range");
      const net=t.debit-t.credit;
      return {a,debit:Math.max(net,0),credit:Math.max(-net,0)};
    }).filter(x=>x.debit || x.credit);
    const debit=rows.reduce((s,x)=>s+x.debit,0);
    const credit=rows.reduce((s,x)=>s+x.credit,0);
    return `<section class="panel"><h3>Trial Balance</h3>
      <p>Posted journals · ${esc(fromDate)} to ${esc(toDate)}</p>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Code</th><th>Account</th><th>Debit</th><th>Credit</th></tr></thead>
        <tbody>${rows.map(x=>`<tr><td>${esc(x.a.account_code)}</td><td>${esc(x.a.account_name)}</td><td>${money(x.debit)}</td><td>${money(x.credit)}</td></tr>`).join("")}
        <tr><th colspan="2">Totals</th><th>${money(debit)}</th><th>${money(credit)}</th></tr></tbody>
      </table></div>
      ${Math.abs(debit-credit)<0.005 ? `<p class="success-box">Trial balance is balanced.</p>` : `<p class="warning-box">Trial balance difference: ${money(debit-credit)}. Investigate unbalanced or missing journal lines.</p>`}
    </section>`;
  }

  function renderIncome() {
    const rows = accounts.filter(a=>["income","expense"].includes(String(a.account_type).toLowerCase())).map(a=>{
      const t=totalsForAccount(a.id,"range");
      return {a, amount:normalNet(a,t)};
    }).filter(x=>Math.abs(x.amount)>0.0001);
    const income=rows.filter(x=>x.a.account_type==="income");
    const expense=rows.filter(x=>x.a.account_type==="expense");
    const sum = xs => xs.reduce((s,x)=>s+x.amount,0);
    const totalIncome=sum(income), totalExpense=sum(expense);
    return `<section class="panel"><h3>Income Statement</h3><p>${esc(fromDate)} to ${esc(toDate)}</p>
      ${statementTable("Income",income)}
      ${statementTable("Expenses",expense)}
      <div class="profile-metrics">
        <div class="profile-metric"><span>Total income</span><b>${money(totalIncome)}</b></div>
        <div class="profile-metric"><span>Total expenses</span><b>${money(totalExpense)}</b></div>
        <div class="profile-metric"><span>Net surplus / (deficit)</span><b>${money(totalIncome-totalExpense)}</b></div>
      </div>
    </section>`;
  }

  function statementTable(title, rows) {
    return `<h4>${title}</h4><div class="table-wrap"><table class="data-table">
      <thead><tr><th>Code</th><th>Account</th><th>Amount</th></tr></thead>
      <tbody>${rows.map(x=>`<tr><td>${esc(x.a.account_code)}</td><td>${esc(x.a.account_name)}</td><td>${money(x.amount)}</td></tr>`).join("") || `<tr><td colspan="3">No posted activity.</td></tr>`}</tbody>
      </table></div>`;
  }

  function renderBalance() {
    const rows = accounts.filter(a=>["asset","liability","equity"].includes(String(a.account_type).toLowerCase())).map(a=>{
      const t=totalsForAccount(a.id,"through");
      return {a,amount:normalNet(a,t)};
    }).filter(x=>Math.abs(x.amount)>0.0001);
    const group = type => rows.filter(x=>x.a.account_type===type);
    const sum = xs=>xs.reduce((s,x)=>s+x.amount,0);
    const assets=sum(group("asset")), liabilities=sum(group("liability")), equity=sum(group("equity"));
    return `<section class="panel"><h3>Balance Sheet</h3>
      <p>As at ${esc(toDate)} · All posted journals up to this date</p>
      ${statementTable("Assets",group("asset"))}
      ${statementTable("Liabilities",group("liability"))}
      ${statementTable("Equity",group("equity"))}
      <div class="profile-metrics">
        <div class="profile-metric"><span>Total assets</span><b>${money(assets)}</b></div>
        <div class="profile-metric"><span>Total liabilities</span><b>${money(liabilities)}</b></div>
        <div class="profile-metric"><span>Total equity</span><b>${money(equity)}</b></div>
        <div class="profile-metric"><span>Liabilities + equity</span><b>${money(liabilities+equity)}</b></div>
        <div class="profile-metric"><span>Balance difference</span><b>${money(assets-liabilities-equity)}</b></div>
      </div>
      <p class="small-note">This report uses posted journal balances only. Net current-period income is not automatically transferred to retained earnings unless it has been journaled to an equity account.</p>
    </section>`;
  }

  function bindRows() {
    document.querySelectorAll(".acct-entry").forEach(b=>b.onclick=()=>{
      selectedEntry=b.dataset.id; activeTab="journals"; render();
    });
    const back=document.getElementById("acctBackJournals");
    if(back) back.onclick=()=>{selectedEntry=null;render();};
    const select=document.getElementById("acctLedgerAccount");
    if(select) select.onchange=e=>{selectedAccount=e.target.value;render();};
  }

  function render() {
    shell();
    const target=document.getElementById("acctContent");
    const views = {
      overview:renderOverview, chart:renderChart, journals:renderJournals,
      ledger:renderLedger, trial:renderTrialBalance, income:renderIncome,
      balance:renderBalance
    };
    target.innerHTML=(views[activeTab]||renderOverview)();
    bindRows();
  }

  async function renderModule(name, context) {
    ctx=context;
    document.getElementById("pageTitle").textContent="Accounting & Ledger";
    document.getElementById("pageContent").innerHTML='<div class="loading-panel">Loading accounting records…</div>';
    try { await load(context); }
    catch(error) {
      document.getElementById("pageContent").innerHTML=`
        <div class="warning-box"><b>Accounting records could not load.</b><br>${esc(error.message)}
        <p>Check the existing accounting table permissions and organization access.</p></div>`;
    }
  }

  window.GORAAccountingModule = { handles, render:renderModule };
})();
