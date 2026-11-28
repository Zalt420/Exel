// Normal balance rules: Asset & Expense increase on Debit (+1); Liability, Equity, Revenue increase on Credit (-1)
const DEBIT_NORMAL = ["Asset", "Expense"];

let state = JSON.parse(localStorage.getItem("accounting_state")) || {
  accounts: [],
  transactions: []
};

const fmt = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function saveState() {
  localStorage.setItem("accounting_state", JSON.stringify(state));
  renderAll();
}

// --- CORE ACCOUNTING CALCULATIONS ---
function computeLedger() {
  const ledger = {};
  state.accounts.forEach(acc => {
    const isDebitNormal = DEBIT_NORMAL.includes(acc.type);
    const start = Number(acc.startBalance) || 0;
    ledger[acc.name] = {
      ...acc,
      isDebitNormal,
      debits: start > 0 && isDebitNormal ? [{ ref: "Beg.", amount: start }] : (start < 0 && !isDebitNormal ? [{ ref: "Beg.", amount: Math.abs(start) }] : []),
      credits: start > 0 && !isDebitNormal ? [{ ref: "Beg.", amount: start }] : (start < 0 && isDebitNormal ? [{ ref: "Beg.", amount: Math.abs(start) }] : []),
      endingBalance: start
    };
  });

  state.transactions.forEach((tx, idx) => {
    const amt = Number(tx.amount);
    const ref = `#${idx + 1}`;
    if (ledger[tx.debit]) {
      ledger[tx.debit].debits.push({ ref, amount: amt });
      ledger[tx.debit].endingBalance += ledger[tx.debit].isDebitNormal ? amt : -amt;
    }
    if (ledger[tx.credit]) {
      ledger[tx.credit].credits.push({ ref, amount: amt });
      ledger[tx.credit].endingBalance += ledger[tx.credit].isDebitNormal ? -amt : amt;
    }
  });

  return ledger;
}

// --- RENDER FUNCTIONS ---
function renderInputs() {
  // Accounts list
  const accTbody = document.querySelector("#accounts-list-table tbody");
  accTbody.innerHTML = state.accounts.map((a, i) => `
    <tr>
      <td>${a.name}</td>
      <td>${a.type}</td>
      <td class="num">$${fmt(a.startBalance)}</td>
      <td><button class="small-del" onclick="deleteAccount(${i})">✕</button></td>
    </tr>
  `).join("");

  // Populate Dropdowns
  const options = state.accounts.map(a => `<option value="${a.name}">${a.name} (${a.type})</option>`).join("");
  document.getElementById("tx-debit").innerHTML = options;
  document.getElementById("tx-credit").innerHTML = options;

  // Transactions list
  const txTbody = document.querySelector("#tx-list-table tbody");
  txTbody.innerHTML = state.transactions.map((t, i) => `
    <tr>
      <td>${t.date}</td>
      <td>${t.desc}</td>
      <td>${t.debit}</td>
      <td>${t.credit}</td>
      <td class="num">$${fmt(t.amount)}</td>
      <td><button class="small-del" onclick="deleteTx(${i})">✕</button></td>
    </tr>
  `).join("");
}

function renderEquationAnalysis() {
  const container = document.getElementById("equation");
  if (!state.accounts.length) {
    container.innerHTML = "<p>Add accounts to generate the Equation Analysis Sheet.</p>";
    return;
  }

  // Running balances per account
  const running = {};
  state.accounts.forEach(a => running[a.name] = Number(a.startBalance) || 0);

  const accHeaders = state.accounts.map(a => `<th class="num">${a.name}<br><small>(${a.type})</small></th>`).join("");
  
  let rowsHtml = `
    <tr class="total-row">
      <td>Starting Balances</td>
      ${state.accounts.map(a => `<td class="num">${fmt(running[a.name])}</td>`).join("")}
      <td class="num">${checkEqStatus(running)}</td>
    </tr>
  `;

  state.transactions.forEach((tx, idx) => {
    const amt = Number(tx.amount);
    const changes = {};
    state.accounts.forEach(a => changes[a.name] = 0);

    const debAcc = state.accounts.find(a => a.name === tx.debit);
    const credAcc = state.accounts.find(a => a.name === tx.credit);

    if (debAcc) {
      const delta = DEBIT_NORMAL.includes(debAcc.type) ? amt : -amt;
      changes[debAcc.name] += delta;
      running[debAcc.name] += delta;
    }
    if (credAcc) {
      const delta = DEBIT_NORMAL.includes(credAcc.type) ? -amt : amt;
      changes[credAcc.name] += delta;
      running[credAcc.name] += delta;
    }

    rowsHtml += `
      <tr>
        <td>#${idx + 1}: ${tx.desc}</td>
        ${state.accounts.map(a => {
          const c = changes[a.name];
          return `<td class="num">${c === 0 ? "-" : (c > 0 ? `+${fmt(c)}` : fmt(c))}</td>`;
        }).join("")}
        <td class="num">${checkEqStatus(running)}</td>
      </tr>
    `;
  });

  rowsHtml += `
    <tr class="total-row">
      <td>Ending Balances</td>
      ${state.accounts.map(a => `<td class="num">$${fmt(running[a.name])}</td>`).join("")}
      <td class="num">${checkEqStatus(running)}</td>
    </tr>
  `;

  container.innerHTML = `
    <h2>Accounting Equation Analysis (Assets = Liabilities + Equity + Rev - Exp)</h2>
    <table>
      <thead><tr><th>Transaction</th>${accHeaders}<th class="num">Equation Check</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function checkEqStatus(balances) {
  let assets = 0, liab = 0, eq = 0, rev = 0, exp = 0;
  state.accounts.forEach(a => {
    const val = balances[a.name] || 0;
    if (a.type === "Asset") assets += val;
    if (a.type === "Liability") liab += val;
    if (a.type === "Equity") eq += val;
    if (a.type === "Revenue") rev += val;
    if (a.type === "Expense") exp += val;
  });
  const rightSide = liab + eq + rev - exp;
  const diff = Math.abs(assets - rightSide);
  return diff < 0.01
    ? `<span class="balanced">✔ $${fmt(assets)} = $${fmt(rightSide)}</span>`
    : `<span class="unbalanced">✘ Off by $${fmt(diff)}</span>`;
}

function renderTAccounts(ledger) {
  const container = document.getElementById("t-accounts");
  const cards = Object.values(ledger).map(acc => {
    const debHtml = acc.debits.map(d => `<div class="t-entry"><span>${d.ref}</span><span>${fmt(d.amount)}</span></div>`).join("");
    const credHtml = acc.credits.map(c => `<div class="t-entry"><span>${c.ref}</span><span>${fmt(c.amount)}</span></div>`).join("");
    return `
      <div class="t-box">
        <div class="t-title">${acc.name} (${acc.type})</div>
        <div class="t-sides">
          <div class="t-left"><strong>Debit</strong>${debHtml}</div>
          <div class="t-right"><strong>Credit</strong>${credHtml}</div>
        </div>
        <div class="t-footer">Ending Bal: $${fmt(acc.endingBalance)} (${acc.isDebitNormal ? "Dr" : "Cr"})</div>
      </div>
    `;
  }).join("");

  container.innerHTML = `<h2>T-Account General Ledger</h2><div class="t-grid">${cards || "<p>No accounts yet.</p>"}</div>`;
}

function renderTrialBalance(ledger) {
  const container = document.getElementById("trial-balance");
  let totalDr = 0, totalCr = 0;

  const rows = Object.values(ledger).map(acc => {
    let dr = 0, cr = 0;
    if (acc.isDebitNormal) {
      acc.endingBalance >= 0 ? (dr = acc.endingBalance) : (cr = Math.abs(acc.endingBalance));
    } else {
      acc.endingBalance >= 0 ? (cr = acc.endingBalance) : (dr = Math.abs(acc.endingBalance));
    }
    totalDr += dr;
    totalCr += cr;
    return `
      <tr>
        <td>${acc.name}</td>
        <td>${acc.type}</td>
        <td class="num">${dr ? "$" + fmt(dr) : "-"}</td>
        <td class="num">${cr ? "$" + fmt(cr) : "-"}</td>
      </tr>
    `;
  }).join("");

  const balanced = Math.abs(totalDr - totalCr) < 0.01;
  container.innerHTML = `
    <h2>Trial Balance</h2>
    <table>
      <thead><tr><th>Account</th><th>Type</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total-row">
          <td colspan="2">Totals (${balanced ? '<span class="balanced">Balanced</span>' : '<span class="unbalanced">Unbalanced</span>'})</td>
          <td class="num">$${fmt(totalDr)}</td>
          <td class="num">$${fmt(totalCr)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

function renderBalanceSheet(ledger) {
  const container = document.getElementById("balance-sheet");
  const values = Object.values(ledger);

  const assets = values.filter(a => a.type === "Asset");
  const liabilities = values.filter(a => a.type === "Liability");
  const equities = values.filter(a => a.type === "Equity");
  const revenues = values.filter(a => a.type === "Revenue");
  const expenses = values.filter(a => a.type === "Expense");

  const totalAssets = assets.reduce((s, a) => s + a.endingBalance, 0);
  const totalLiab = liabilities.reduce((s, a) => s + a.endingBalance, 0);
  const totalRev = revenues.reduce((s, a) => s + a.endingBalance, 0);
  const totalExp = expenses.reduce((s, a) => s + a.endingBalance, 0);
  const netIncome = totalRev - totalExp;
  const totalEq = equities.reduce((s, a) => s + a.endingBalance, 0) + netIncome;
  const totalLiabEq = totalLiab + totalEq;

  container.innerHTML = `
    <h2>Balance Sheet</h2>
    <table>
      <thead><tr><th>Assets</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${assets.map(a => `<tr><td>${a.name}</td><td class="num">$${fmt(a.endingBalance)}</td></tr>`).join("")}
        <tr class="total-row"><td>Total Assets</td><td class="num">$${fmt(totalAssets)}</td></tr>
      </tbody>
    </table>

    <table>
      <thead><tr><th>Liabilities & Owner's Equity</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${liabilities.map(a => `<tr><td>${a.name} (Liability)</td><td class="num">$${fmt(a.endingBalance)}</td></tr>`).join("")}
        ${equities.map(a => `<tr><td>${a.name} (Equity)</td><td class="num">$${fmt(a.endingBalance)}</td></tr>`).join("")}
        <tr><td>Retained Earnings / Net Income (Rev - Exp)</td><td class="num">$${fmt(netIncome)}</td></tr>
        <tr class="total-row"><td>Total Liabilities & Equity</td><td class="num">$${fmt(totalLiabEq)}</td></tr>
      </tbody>
    </table>
    <p>${Math.abs(totalAssets - totalLiabEq) < 0.01 ? '<span class="balanced">✔ Balance Sheet is in balance.</span>' : '<span class="unbalanced">✘ Balance Sheet does not balance (check starting balances).</span>'}</p>
  `;
}

function renderAll() {
  const ledger = computeLedger();
  renderInputs();
  renderEquationAnalysis();
  renderTAccounts(ledger);
  renderTrialBalance(ledger);
  renderBalanceSheet(ledger);
}

// --- EVENT HANDLERS ---
document.getElementById("account-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("acc-name").value.trim();
  const type = document.getElementById("acc-type").value;
  const startBalance = parseFloat(document.getElementById("acc-balance").value) || 0;
  if (state.accounts.some(a => a.name.toLowerCase() === name.toLowerCase())) {
    return alert("Account already exists.");
  }
  state.accounts.push({ name, type, startBalance });
  e.target.reset();
  document.getElementById("acc-balance").value = 0;
  saveState();
});

document.getElementById("tx-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const date = document.getElementById("tx-date").value;
  const desc = document.getElementById("tx-desc").value.trim();
  const amount = parseFloat(document.getElementById("tx-amount").value);
  const debit = document.getElementById("tx-debit").value;
  const credit = document.getElementById("tx-credit").value;
  if (debit === credit) return alert("Debit and Credit accounts must be different.");
  state.transactions.push({ date, desc, amount, debit, credit });
  document.getElementById("tx-desc").value = "";
  document.getElementById("tx-amount").value = "";
  saveState();
});

window.deleteAccount = (i) => { state.accounts.splice(i, 1); saveState(); };
window.deleteTx = (i) => { state.transactions.splice(i, 1); saveState(); };

// Tabs
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn, .tab-content").forEach(el => el.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

// Sample Data & Reset
document.getElementById("load-sample-btn").addEventListener("click", () => {
  state = {
    accounts: [
      { name: "Cash", type: "Asset", startBalance: 10000 },
      { name: "Equipment", type: "Asset", startBalance: 5000 },
      { name: "Accounts Payable", type: "Liability", startBalance: 3000 },
      { name: "Owner's Capital", type: "Equity", startBalance: 12000 },
      { name: "Service Revenue", type: "Revenue", startBalance: 0 },
      { name: "Rent Expense", type: "Expense", startBalance: 0 }
    ],
    transactions: [
      { date: "2026-11-01", desc: "Client consulting payment", amount: 2500, debit: "Cash", credit: "Service Revenue" },
      { date: "2026-11-05", desc: "Paid office rent", amount: 1200, debit: "Rent Expense", credit: "Cash" },
      { date: "2026-11-10", desc: "Paid off supplier invoice", amount: 1000, debit: "Accounts Payable", credit: "Cash" }
    ]
  };
  saveState();
});

document.getElementById("clear-all-btn").addEventListener("click", () => {
  if (confirm("Clear all accounts and transactions?")) {
    state = { accounts: [], transactions: [] };
    saveState();
  }
});

// --- EXCEL EXPORT (4 SHEETS IN ONE .XLSX) ---
document.getElementById("export-excel-btn").addEventListener("click", () => {
  if (!state.accounts.length) return alert("Add data before exporting.");
  const wb = XLSX.utils.book_new();
  const ledger = computeLedger();

  // Sheet 1: Equation Analysis
  const eqTable = document.querySelector("#equation table");
  if (eqTable) XLSX.utils.book_append_sheet(wb, XLSX.utils.table_to_sheet(eqTable), "Equation Analysis");

  // Sheet 2: T-Account Ledger (Flattened structured table)
  const tRows = [["Account", "Type", "Side", "Ref", "Amount"]];
  Object.values(ledger).forEach(acc => {
    acc.debits.forEach(d => tRows.push([acc.name, acc.type, "Debit", d.ref, d.amount]));
    acc.credits.forEach(c => tRows.push([acc.name, acc.type, "Credit", c.ref, c.amount]));
    tRows.push([acc.name, acc.type, "ENDING BALANCE", "", acc.endingBalance]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tRows), "T-Account Ledger");

  // Sheet 3: Trial Balance
  const tbTable = document.querySelector("#trial-balance table");
  if (tbTable) XLSX.utils.book_append_sheet(wb, XLSX.utils.table_to_sheet(tbTable), "Trial Balance");

  // Sheet 4: Balance Sheet
  const bsRows = [["Category", "Account", "Amount"]];
  const vals = Object.values(ledger);
  vals.filter(a => a.type === "Asset").forEach(a => bsRows.push(["Asset", a.name, a.endingBalance]));
  bsRows.push(["Total Assets", "", vals.filter(a => a.type === "Asset").reduce((s, a) => s + a.endingBalance, 0)]);
  vals.filter(a => a.type === "Liability").forEach(a => bsRows.push(["Liability", a.name, a.endingBalance]));
  vals.filter(a => a.type === "Equity").forEach(a => bsRows.push(["Equity", a.name, a.endingBalance]));
  const netInc = vals.filter(a => a.type === "Revenue").reduce((s, a) => s + a.endingBalance, 0) - vals.filter(a => a.type === "Expense").reduce((s, a) => s + a.endingBalance, 0);
  bsRows.push(["Equity", "Net Income (Rev - Exp)", netInc]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bsRows), "Balance Sheet");

  XLSX.writeFile(wb, "Financial_Statements.xlsx");
});

// Initialize default date & render
document.getElementById("tx-date").valueAsDate = new Date();
renderAll();
