
/* GORA 2.0 — Savings & Shares module
 * File: savings-module.js
 * Uses existing savings_accounts and savings_transactions tables.
 * Secure RPC SQL must be installed before posting transactions.
 */
(() => {
  const $ = id => document.getElementById(id);

  const money = n => new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 2
  }).format(Number(n || 0));

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  const date = v => v
    ? new Date(v).toLocaleDateString('en-KE', {
        timeZone: 'Africa/Nairobi'
      })
    : '—';

  let accounts = [];
  let members = [];
  let transactions = [];
  let accountBalances = [];
let withdrawalRequests = [];
let search = '';

  async function load(ctx) {
    const { data: a, error: ae } = await ctx.db
      .from('savings_accounts')
      .select(
        'id,organization_id,member_id,account_number,status,opened_at,branch_id'
      )
      .eq('organization_id', ctx.organization.id)
      .order('opened_at', { ascending: false });

    if (ae) throw ae;

    accounts = a || [];
const { data: balancesData, error: balancesError } =
  await ctx.db.rpc('get_savings_account_balances', {
    _organization_id: ctx.organization.id
  });

if (balancesError) throw balancesError;

accountBalances = balancesData || [];
  
const memberIds = [
  ...new Set(accounts.map(a => a.member_id))
];

// Load every active member, including members
// who have not opened a savings account yet.
const { data: activeMembers, error: activeMembersError } =
  await ctx.db
    .from('members')
    .select('id,member_number,full_name,phone,status,branch_id')
    .eq('organization_id', ctx.organization.id)
    .eq('status', 'ACTIVE');

if (activeMembersError) throw activeMembersError;

// Also load members attached to existing accounts,
// including accounts belonging to inactive members.
const { data: accountMembers, error: accountMembersError } =
  memberIds.length
    ? await ctx.db
        .from('members')
     .select('id,member_number,full_name,phone,status,branch_id')
        .eq('organization_id', ctx.organization.id)
        .in('id', memberIds)
    : { data: [], error: null };

if (accountMembersError) throw accountMembersError;

// Combine both lists without duplicate members.
const memberMap = new Map();

[...(activeMembers || []), ...(accountMembers || [])]
  .forEach(member => memberMap.set(member.id, member));

members = [...memberMap.values()];


    const accountIds = accounts.map(a => a.id);

    const { data: t, error: te } = accountIds.length
      ? await ctx.db
          .from('savings_transactions')
          .select(
            'id,savings_account_id,transaction_number,transaction_type,amount,payment_method,reference_number,status,description,transaction_date,posted_at'
          )
          .eq('organization_id', ctx.organization.id)
          .in('savings_account_id', accountIds)
          .order('transaction_date', { ascending: false })
          .limit(500)
      : { data: [], error: null };

    if (te) throw te;

        transactions = t || [];

    const { data: requests, error: requestsError } = await ctx.db
      .from('savings_withdrawal_requests')
      .select(`
        id,organization_id,savings_account_id,member_id,
        amount,reason,payment_method,status,requested_at,
        reviewed_at,rejection_reason,payout_reference
      `)
      .eq('organization_id', ctx.organization.id)
      .order('requested_at', { ascending: false })
      .limit(100);

    if (requestsError) throw requestsError;

    withdrawalRequests = requests || [];
  }

  const member = id =>
    members.find(m => m.id === id) || {};
  const balance = accountId =>
    Number(
      accountBalances.find(
        b => b.savings_account_id === accountId
      )?.posted_balance || 0
    );

  const canPost = ctx =>
    ['SUPER_ADMIN', 'MANAGER', 'ACCOUNTANT', 'CASHIER']
      .includes(ctx.profile?.roleCode);
  const canReviewWithdrawals = ctx =>
    ['SUPER_ADMIN', 'MANAGER']
      .includes(ctx.profile?.roleCode);
  function renderPage(ctx) {
    const total = accounts.reduce((s, a) =>
      s + (a.status === 'CLOSED' ? 0 : balance(a.id)), 0);

    const today = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Africa/Nairobi'
    });

    const netToday = transactions
      .filter(t =>
        t.status === 'POSTED' &&
        String(t.transaction_date).slice(0, 10) === today
      )
      .reduce((s, t) =>
        s + (
          t.transaction_type === 'DEPOSIT'
            ? Number(t.amount)
            : t.transaction_type === 'WITHDRAWAL'
              ? -Number(t.amount)
              : 0
        ), 0);

    const active = accounts.filter(
      a => a.status === 'ACTIVE'
    ).length;

    $('pageContent').innerHTML = `
      <div class="page-heading">
        <div>
          <h2>Savings &amp; Shares</h2>
          <p>Member savings accounts, deposits, withdrawals and balances.</p>
        </div>

        <div class="heading-actions">
          <button class="btn btn-soft" id="savRefresh">
            Refresh
          </button>

          ${canPost(ctx)
            ? '<button class="btn btn-primary" id="savNew">＋ Record transaction</button>'
            : ''}
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card stat-blue">
          <div class="stat-top">Savings liabilities</div>
          <strong>${money(total)}</strong>
          <small>Posted member savings</small>
        </div>

        <div class="stat-card stat-teal">
          <div class="stat-top">Open accounts</div>
          <strong>${active}</strong>
          <small>Active savings accounts</small>
        </div>

        <div class="stat-card stat-purple">
          <div class="stat-top">Today's net movement</div>
          <strong>${money(netToday)}</strong>
          <small>Deposits less withdrawals</small>
        </div>

        <div class="stat-card stat-orange">
          <div class="stat-top">Transactions loaded</div>
          <strong>${transactions.length}</strong>
          <small>Latest 500 records</small>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Savings accounts</h3>
            <p>Balances are calculated from posted deposits and withdrawals.</p>
          </div>
        </div>

        <div class="toolbar">
          <input
            id="savSearch"
            type="search"
            placeholder="Search member or account number…"
            value="${esc(search)}"
          >
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Member no.</th>
                <th>Account no.</th>
                <th>Balance</th>
                <th>Status</th>
                <th>Opened</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="savRows"></tbody>
          </table>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Withdrawal requests</h3>
            <p>Review member requests before money is paid out.</p>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Member</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${withdrawalRequests.map(r => `
                <tr>
                  <td>${date(r.requested_at)}</td>
                  <td>${esc(member(r.member_id).full_name || '—')}</td>
                  <td>${money(r.amount)}</td>
                  <td>${esc(r.payment_method)}</td>
                  <td>${esc(r.reason)}</td>
                  <td>${esc(r.status)}</td>
                  <td>
                    ${r.status === 'PENDING' && canReviewWithdrawals(ctx)
                      ? `
                        <button class="btn btn-primary savApprove" data-id="${r.id}">
                          Approve
                        </button>
                        <button class="btn btn-soft savReject" data-id="${r.id}">
                          Reject
                        </button>
                      `
                      : '—'}
                  </td>
                </tr>
              `).join('') ||
                '<tr><td colspan="7">No withdrawal requests found.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Recent transactions</h3>
            <p>Posted and pending entries.</p>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Transaction no.</th>
                <th>Member</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${transactions.slice(0, 40).map(t => `
                <tr>
                  <td>${date(t.transaction_date)}</td>
                  <td>${esc(t.transaction_number)}</td>
                  <td>${esc(
                    member(
                      accounts.find(
                        a => a.id === t.savings_account_id
                      )?.member_id
                    ).full_name || '—'
                  )}</td>
                  <td>${esc(t.transaction_type)}</td>
                  <td>${money(t.amount)}</td>
                  <td>${esc(t.payment_method)}</td>
                  <td>${esc(t.status)}</td>
                </tr>
              `).join('') ||
                '<tr><td colspan="7">No savings transactions yet.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    drawAccounts(ctx);

        $('savRefresh').onclick = () =>
      render('Savings', ctx);

    if ($('savNew')) {
      $('savNew').onclick = () =>
        transactionModal(ctx);
    }

    document.querySelectorAll('.savApprove').forEach(button => {
      button.onclick = () =>
        approveWithdrawalModal(ctx, button.dataset.id);
    });

    document.querySelectorAll('.savReject').forEach(button => {
      button.onclick = () =>
        rejectWithdrawalModal(ctx, button.dataset.id);
    });

    $('savSearch').oninput = e => {
      search = e.target.value;
      drawAccounts(ctx);
    };
  }

  function drawAccounts(ctx) {
    const term = search.toLowerCase();

    const list = accounts.filter(a => {
      const m = member(a.member_id);

      return [
        m.full_name,
        m.member_number,
        a.account_number
      ].join(' ').toLowerCase().includes(term);
    });

    $('savRows').innerHTML = list.map(a => {
      const m = member(a.member_id);

      return `
        <tr>
          <td>
            <b>${esc(m.full_name || 'Member')}</b>
            <small>${esc(m.phone || '')}</small>
          </td>
          <td>${esc(m.member_number || '—')}</td>
          <td>${esc(a.account_number)}</td>
          <td><b>${money(balance(a.id))}</b></td>
          <td>${esc(a.status)}</td>
          <td>${date(a.opened_at)}</td>
          <td>
            ${canPost(ctx) && a.status === 'ACTIVE'
              ? `
                <button class="btn btn-soft savDep" data-id="${a.id}">
                  Deposit
                </button>
                                <button class="btn btn-soft savWit" data-id="${a.id}">
                  Request withdrawal
                </button>
              `
              : '—'}
          </td>
        </tr>
      `;
    }).join('') ||
      '<tr><td colspan="7">No savings accounts found.</td></tr>';

    document.querySelectorAll('.savDep').forEach(b => {
      b.onclick = () =>
        transactionModal(ctx, b.dataset.id, 'DEPOSIT');
    });

        document.querySelectorAll('.savWit').forEach(b => {
      b.onclick = () =>
        withdrawalRequestModal(ctx, b.dataset.id);
    });  }
  function withdrawalRequestModal(ctx, accountId) {
    const account = accounts.find(a => a.id === accountId);

    if (!account || account.status !== 'ACTIVE') {
      ctx.toast('Active savings account not found.', 'error');
      return;
    }

    const m = member(account.member_id);

    openModal(
      'Request savings withdrawal',
      'This request must be approved before payment.',
      `
        <form id="savWithdrawalRequestForm" class="form-grid">
          <div class="form-field full-span">
            <label>Member</label>
            <input value="${esc(m.full_name || '')}" disabled>
          </div>

          <div class="form-field full-span">
            <label>Available balance</label>
            <input value="${money(balance(accountId))}" disabled>
          </div>

          <div class="form-field">
            <label>Amount (KSh)
              <input name="amount" type="number"
                min="0.01" max="${balance(accountId)}"
                step="0.01" required>
            </label>
          </div>

          <div class="form-field">
            <label>Payment method
              <select name="method" required>
                <option value="CASH">Cash</option>
                <option value="MPESA">M-Pesa</option>
                <option value="BANK">Bank</option>
              </select>
            </label>
          </div>

          <div class="form-field full-span">
            <label>Reason for withdrawal
              <textarea name="reason" maxlength="500" required></textarea>
            </label>
          </div>
        </form>
      `,
      `
        <button class="btn btn-neutral" id="savWithdrawalCancel">Cancel</button>
        <button class="btn btn-primary" id="savWithdrawalSubmit">Submit request</button>
      `,
      true
    );

    $('savWithdrawalCancel').onclick = closeModal;

    $('savWithdrawalSubmit').onclick = async () => {
      const form = $('savWithdrawalRequestForm');
      if (!form.reportValidity()) return;

      const values = new FormData(form);
      const amount = Number(values.get('amount'));
      const reason = String(values.get('reason') || '').trim();
      const method = values.get('method');

      if (!Number.isFinite(amount) || amount <= 0 ||
          amount > balance(accountId)) {
        ctx.toast('Enter an amount within the available balance.', 'error');
        return;
      }

      const button = $('savWithdrawalSubmit');
      button.disabled = true;
      button.textContent = 'Submitting…';

      try {
        const { error } = await ctx.db.rpc(
          'gora2_savings_request_withdrawal',
          {
            p_organization_id: ctx.organization.id,
            p_account_id: accountId,
            p_amount: amount,
            p_reason: reason,
            p_payment_method: method
          }
        );

        if (error) throw error;

        closeModal();
        ctx.toast('Withdrawal request submitted for approval.');
        await render('Savings', ctx);

      } catch (e) {
        button.disabled = false;
        button.textContent = 'Submit request';
        ctx.toast(e.message || 'Unable to submit withdrawal request.', 'error');
      }
    };
  }
      function approveWithdrawalModal(ctx, requestId) {
    if (!canReviewWithdrawals(ctx)) {
      ctx.toast('You are not authorised to approve withdrawals.', 'error');
      return;
    }

    const request = withdrawalRequests.find(r => r.id === requestId);
    if (!request || request.status !== 'PENDING') {
      ctx.toast('Pending withdrawal request not found.', 'error');
      return;
    }

    openModal(
      'Approve withdrawal',
      `Confirm payment of ${money(request.amount)}.`,
      `
        <div class="form-grid">
          <div class="form-field full-span">
            <label>Payout reference
              <input id="savPayoutReference" maxlength="100"
                placeholder="${request.payment_method === 'CASH'
                  ? 'Optional for cash'
                  : 'Required for M-Pesa or Bank'}">
            </label>
          </div>
          <div class="note-box">
            Only approve after confirming the payment details.
          </div>
        </div>
      `,
      `
        <button class="btn btn-neutral" id="savApproveCancel">Cancel</button>
        <button class="btn btn-primary" id="savApproveConfirm">Approve withdrawal</button>
      `,
      true
    );

    $('savApproveCancel').onclick = closeModal;

    $('savApproveConfirm').onclick = async () => {
      const reference = String(
        $('savPayoutReference').value || ''
      ).trim();

      if (['MPESA', 'BANK'].includes(request.payment_method) && !reference) {
        ctx.toast('Enter the M-Pesa or bank payout reference.', 'error');
        return;
      }

      const button = $('savApproveConfirm');
      button.disabled = true;
      button.textContent = 'Approving…';

      try {
        const { error } = await ctx.db.rpc(
          'gora2_savings_approve_withdrawal',
          {
            p_request_id: requestId,
            p_payout_reference: reference || null
          }
        );

        if (error) throw error;

        closeModal();
        ctx.toast('Withdrawal approved and transaction posted.');
        await render('Savings', ctx);

      } catch (e) {
        button.disabled = false;
        button.textContent = 'Approve withdrawal';
        ctx.toast(e.message || 'Unable to approve withdrawal.', 'error');
      }
    };
  }
      function rejectWithdrawalModal(ctx, requestId) {
    if (!canReviewWithdrawals(ctx)) {
      ctx.toast('You are not authorised to reject withdrawals.', 'error');
      return;
    }

    openModal(
      'Reject withdrawal request',
      'A reason is required when rejecting a request.',
      `
        <div class="form-field">
          <label>Rejection reason
            <textarea id="savRejectionReason"
              maxlength="500" required></textarea>
          </label>
        </div>
      `,
      `
        <button class="btn btn-neutral" id="savRejectCancel">Cancel</button>
        <button class="btn btn-primary" id="savRejectConfirm">Reject request</button>
      `,
      true
    );

    $('savRejectCancel').onclick = closeModal;

    $('savRejectConfirm').onclick = async () => {
      const reason = String(
        $('savRejectionReason').value || ''
      ).trim();

      if (!reason) {
        ctx.toast('Enter a rejection reason.', 'error');
        return;
      }

      const button = $('savRejectConfirm');
      button.disabled = true;
      button.textContent = 'Rejecting…';

      try {
        const { error } = await ctx.db.rpc(
          'gora2_savings_reject_withdrawal',
          {
            p_request_id: requestId,
            p_rejection_reason: reason
          }
        );

        if (error) throw error;

        closeModal();
        ctx.toast('Withdrawal request rejected.');
        await render('Savings', ctx);

      } catch (e) {
        button.disabled = false;
        button.textContent = 'Reject request';
        ctx.toast(e.message || 'Unable to reject withdrawal request.', 'error');
      }
    };
  }
function openAccountModal(ctx, memberId) {
  const selected = members.find(m => m.id === memberId);

  if (!selected) {
    ctx.toast('Selected member was not found.', 'error');
    return;
  }

  openModal(
    'Open savings account',
    'Confirm the member. No deposit will be posted.',
    `
      <div class="detail-grid">
        <div class="detail-item">
          <span>Member</span>
          <b>${esc(selected.full_name)}</b>
        </div>
        <div class="detail-item">
          <span>Member number</span>
          <b>${esc(selected.member_number || '—')}</b>
        </div>
        <div class="detail-item">
          <span>Phone</span>
          <b>${esc(selected.phone || '—')}</b>
        </div>
      </div>
      <div class="note-box">
        This opens the savings account only.
        No money will be received or posted.
      </div>
    `,
    `
      <button class="btn btn-neutral" id="savOpenCancel">Cancel</button>
      <button class="btn btn-primary" id="savOpenConfirm">Open account</button>
    `,
    false
  );

  $('savOpenCancel').onclick = closeModal;

  $('savOpenConfirm').onclick = async () => {
    const button = $('savOpenConfirm');
    button.disabled = true;
    button.textContent = 'Opening account…';

    try {
      const { error } = await ctx.db.rpc(
        'gora2_savings_open_account',
        {
          p_organization_id: ctx.organization.id,
          p_member_id: selected.id,
          p_branch_id: selected.branch_id || null
        }
      );

      if (error) throw error;

      closeModal();
      ctx.toast('Savings account opened successfully.');

      // Reloading with this member selected opens the deposit form
      // after the newly created account is loaded.
      await render('Savings', {
        ...ctx,
        selectedMemberId: selected.id
      });

    } catch (e) {
      button.disabled = false;
      button.textContent = 'Open account';

      ctx.toast(
        e.message || 'Unable to open savings account.',
        'error'
      );
    }
  };
}
  
  function transactionModal(ctx, accountId = '', type = 'DEPOSIT') {
    const activeMembers = members.filter(
      m => m.status === 'ACTIVE'
    );

    const accountOptions = accounts
      .filter(a => a.status === 'ACTIVE')
      .map(a => `
        <option value="${a.id}" ${a.id === accountId ? 'selected' : ''}>
          ${esc(member(a.member_id).full_name)} — ${esc(a.account_number)}
        </option>
      `).join('');

    const newMemberOptions = activeMembers
      .filter(m =>
        !accounts.some(a => a.member_id === m.id)
      )
      .map(m => `
        <option value="${m.id}">
          ${esc(m.full_name)} (${esc(m.member_number || 'No member number')})
        </option>
      `).join('');

    const body = `
      <form id="savForm" class="form-grid">
        <div class="form-field full-span">
          <label>
            Existing account
            <select name="account_id">
              <option value="">Choose account</option>
              ${accountOptions}
            </select>
          </label>
        </div>

        <div class="form-field full-span">
          <label>
            Or open an account for an active member
            <select name="new_member_id">
              <option value="">Do not open new account</option>
              ${newMemberOptions}
            </select>
          </label>
        </div>
        <div class="form-field full-span">
          <label>Transaction type</label>
          <input value="Deposit" disabled>
        </div>

        <div class="form-field">
          <label>
            Amount (KSh)
            <input name="amount" type="number" min="0.01" step="0.01" required>
          </label>
        </div>

        <div class="form-field">
          <label>
            Payment method
            <select name="method" required>
              <option value="CASH">Cash</option>
              <option value="MPESA">M-Pesa</option>
              <option value="BANK">Bank</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
        </div>

        <div class="form-field">
          <label>
            Reference number
            <input name="reference" maxlength="100">
          </label>
        </div>

        <div class="form-field full-span">
          <label>
            Description
            <input name="description" maxlength="250">
          </label>
        </div>

        <div class="form-field full-span">
          <div class="note-box">
            Confirm the member and amount. The database validates permissions
            and available savings before posting.
          </div>
        </div>
      </form>
    `;

    openModal(
      'Savings transaction',
      'Record a member deposit or withdrawal.',
      body,
      '<button class="btn btn-neutral" id="savCancel">Cancel</button><button class="btn btn-primary" id="savSave">Post transaction</button>',
      true
    );

    $('savCancel').onclick = closeModal;

    $('savSave').onclick = async () => {
      const f = $('savForm');
      const v = new FormData(f);
      const amount = Number(v.get('amount'));

      if (!Number.isFinite(amount) || amount <= 0) {
        ctx.toast('Enter a valid amount.', 'error');
        return;
      }

      try {
        let chosenAccount = v.get('account_id');
        const newMember = v.get('new_member_id');

        if (newMember) {
          const { data, error } = await ctx.db.rpc(
            'gora2_savings_open_account',
            {
              p_organization_id: ctx.organization.id,
              p_member_id: newMember,
              p_branch_id: null
            }
          );

          if (error) throw error;

          chosenAccount = Array.isArray(data)
            ? data[0]?.account_id
            : typeof data === 'string'
              ? data
              : data?.account_id;
        }

        if (!chosenAccount) {
          ctx.toast(
            'Choose an account or an active member.',
            'error'
          );
          return;
        }

                const method = v.get('method');
        const reference = String(v.get('reference') || '').trim();

        if (['MPESA', 'BANK'].includes(method) && !reference) {
          ctx.toast('Enter the M-Pesa or bank transaction reference.', 'error');
          return;
        }

        const { error } = await ctx.db.rpc(
          'gora2_savings_post_transaction',
          {
            p_organization_id: ctx.organization.id,
            p_account_id: chosenAccount,
            p_transaction_type: 'DEPOSIT',
            p_amount: amount,
            p_payment_method: method,
            p_reference_number: reference || null,
            p_description:
              String(v.get('description') || '').trim() || null,
            p_branch_id: null
          }
        );

        if (error) throw error;

        closeModal();
                ctx.toast('Savings transaction posted.');

        if (
          ctx.selectedMemberId &&
          typeof window.openMemberProfile === 'function'
        ) {
          await window.openMemberProfile(
            ctx.selectedMemberId,
            'Savings'
          );
        } else {
          await render('Savings', ctx);
        }

      } catch (e) {
        ctx.toast(
          e.message || 'Unable to post savings transaction.',
          'error'
        );
      }
    };
  }

  
  async function render(name, ctx) {
    $('pageTitle').textContent = 'Savings & Shares';
    $('pageContent').innerHTML =
      '<div class="loading-panel">Loading savings…</div>';

    try {
      await load(ctx);
      renderPage(ctx);

      if (ctx.selectedMemberId) {
        const selected = members.find(
          m => m.id === ctx.selectedMemberId
        );

        if (!selected) {
          ctx.toast('Selected member was not found.', 'error');
        } else if (selected.status !== 'ACTIVE') {
          ctx.toast(
            'Only active members can use savings accounts.',
            'error'
          );
        } else if (!canPost(ctx)) {
          ctx.toast(
            'You do not have permission to post savings.',
            'error'
          );
        } else {
          const existing = accounts.find(
            a =>
              a.member_id === selected.id &&
              a.status === 'ACTIVE'
          );

          if (existing) {
            transactionModal(ctx, existing.id, 'DEPOSIT');
          } else {
            openAccountModal(ctx, selected.id);
          }
        }
      }
    } catch (e) {
      console.error('Savings module load error:', e);

      $('pageContent').innerHTML = `
        <div class="warning-box">
          <b>Savings module could not load.</b><br>
          ${esc(e.message || 'Database request failed')}
        </div>
        <button class="btn btn-soft" id="savRetry">
          Try again
        </button>
      `;

      $('savRetry').onclick = () =>
        render(name, ctx);
    }
  }


  window.GORASavingsModule = {
    handles: name => name === 'Savings',
    render
  };
})();
