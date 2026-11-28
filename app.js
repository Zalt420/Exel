const DEBIT_NORMAL = ["Asset", "Expense"];
const VALID_TYPES = ["Asset", "Liability", "Equity", "Revenue", "Expense"];

let state = JSON.parse(localStorage.getItem("accounting_state")) || {
  accounts: [],
  transactions: []
};

let parsedDrafts = [];

const fmt = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function saveState() {
  localStorage.setItem("accounting_state", JSON.stringify(state));
  renderAll();
}

// --- BULK STARTING BALANCES PARSER ---
function parseBulkAccounts(rawText) {
  // Supports entries separated by commas (e.g. "Cash: Asset: 1000, Supplies: Asset: 200")
  // Also supports semicolons or newlines separating entries
  const entries = rawText
    .split(/[\n;]+/)
    .flatMap(chunk => {
      // Split by comma only when followed by a new account name + colon/slash/pipe
      return chunk.split(/,(?=\s*[^,:]+?\s*[:|]\s*(?:Asset|Liability|Equity|Revenue|Expense)\b)/i);
    })
    .map(s => s.trim())
    .filter(Boolean);

  const added = [];
  const skipped = [];

  for (const entry of entries) {
    // Expected patterns: "Name: Type: 1000" or "Name | Type | 1000" or "Name, Type, 1000"
    const match = entry.match(/^([^:|,]+?)\s*[:|,]\s*(Asset|Liability|Equity|Revenue|Expense)\s*[:|,]\s*\$?\s*(-?\d+(?:,\d{3})*(?:\.\d{1,2})?)$/i);
    if (!match) {
      skipped.push(entry);
      continue;
    }

    const name = match[1].trim();
    const rawType = match[2].trim().toLowerCase();
    const type = VALID_TYPES.find(t => t.toLowerCase() === rawType);
    const startBalance = parseFloat(match[3].replace(/,/g, "")) || 0;

    if (!name || !type) {
      skipped.push(entry);
      continue;
    }

    const existingIdx = state.accounts.findIndex(a => a.name.toLowerCase() === name.toLowerCase());
    if (existingIdx >= 0) {
      state.accounts[existingIdx].type = type;
      state.accounts[existingIdx].startBalance = startBalance;
    } else {
      state.accounts.push({ name, type, startBalance });
    }
    added.push(`${name} (${type}: $${fmt(startBalance)})`);
  }

  return { added, skipped };
}

// --- TRANSACTION BLOCK / PHOTO PARSER ---
function inferAccountsForLine(line) {
  const lower = line.toLowerCase();
  const names = state.accounts.map(a => a.name);

  const findAccountByKeywords = (keywords) => {
    for (const kw of keywords) {
      const found = state.accounts.find(a => a.name.toLowerCase().includes(kw));
      if (found) return found.name;
    }
    return null;
  };

  // Direct mention check
  const mentioned = state.accounts.filter(a => lower.includes(a.name.toLowerCase()));

  const cashAcc = findAccountByKeywords(["cash", "bank"]) || names[0] || "";
  const apAcc = findAccountByKeywords(["payable", "credit"]) || names[0] || "";
  const arAcc = findAccountByKeywords(["receivable"]) || cashAcc;
  const revAcc = findAccountByKeywords(["revenue", "sales", "income"]) || names[0] || "";
  const expAcc = findAccountByKeywords(["expense", "rent", "supplies", "utilities", "wage", "salary"]) || names[0] || "";

  let debit = mentioned[0]?.name || names[0] || "";
  let credit = mentioned[1]?.name || names[1] || names[0] || "";

  if (/\b(received|sold|revenue|earned|collected|client|payment from)\b/.test(lower)) {
    debit = mentioned.find(a => a.type === "Asset")?.name || cashAcc;
    credit = mentioned.find(a => a.type === "Revenue")?.name || revAcc;
  } else if (/\b(paid|bought|purchased|rent|supplies|expense|bill|invoice)\b/.test(lower)) {
    const onCredit = /\b(on account|credit|payable|invoice|later)\b/.test(lower);
    debit = mentioned.find(a => a.type === "Expense" || a.type === "Asset")?.name || expAcc;
    credit = onCredit
      ? (mentioned.find(a => a.type === "Liability")?.name || apAcc)
      : (mentioned.find(a => a.name.toLowerCase().includes("cash"))?.name || cashAcc);
  } else if (/\b(invested|capital|owner)\b/.test(lower)) {
    debit = mentioned.find(a => a.type === "Asset")?.name || cashAcc;
    credit = mentioned.find(a => a.type === "Equity")?.name || findAccountByKeywords(["capital", "equity"]) || names[0] || "";
  }

  return { debit, credit, arAcc };
}

function parseTransactionBlock(rawText) {
  const lines = rawText
    .split(/\n+/)
    .map(l => l.trim())
    .filter(Boolean);

  const results = [];
  const defaultDate = document.getElementById("tx-date").value || new Date().toISOString().slice(0, 10);

  for (const line of lines) {
    // Match currency/number amounts like $1,250.00, 1250, $500
    const amtMatches = [...line.matchAll(/(?:\$\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g)];
    if (!amtMatches.length) continue;

    // Pick the largest or last clear dollar figure on the line
    const candidateNums = amtMatches
      .map(m => parseFloat(m[1].replace(/,/g, "")))
      .filter(n => !isNaN(n) && n > 0);

    if (!candidateNums.length) continue;
    const amount = candidateNums[candidateNums.length - 1];

    const { debit, credit } = inferAccountsForLine(line);
    results.push({
      date: defaultDate,
      desc: line.slice(0, 80),
      amount,
      debit,
      credit
    });
  }

  return results;
}

function renderParsedPreview() {
  const box = document.getElementById("parsed-tx-preview");
  const rowsContainer = document.getElementById("parsed-tx-rows");

  if (!parsedDrafts.length) {
    box.classList.add("hidden");
    rowsContainer.innerHTML = "";
    return;
  }

  box.classList.remove("hidden");
  const accOpts = (selected) => state.accounts
    .map(a => `<option value="${a.name}" ${a.name === selected ? "selected" : ""}>${a.name}</option>`)
    .join("");

  rowsContainer.innerHTML = parsedDrafts.map((item, idx) => `
    <div class="parsed-row" data-idx="${idx}">
      <input type="text" class="p-desc" value="${item.desc.replace(/"/g, "&quot;")}" placeholder="Description" />
      <input type="number" class="p-amt" step="0.01" min="0.01" value="${item.amount}" />
      <select class="p-debit">${accOpts(item.debit)}</select>
      <select class="p-credit">${accOpts(item.credit)}</select>
      <button type="button" class="small-del" onclick="removeDraft(${idx})">✕</button>
    </div>
  `).join("");
}

window.removeDraft = (idx) => {
  parsedDrafts.splice(idx, 1);
  renderParsedPreview();
};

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
  const accTbody = document.querySelector("#accounts-list-table tbody");
  accTbody.innerHTML = state.accounts.map((a, i) => `
    <tr>
      <td>${a.name}</td>
      <td>${a.type}</td>
      <td class="num">$${fmt(a.startBalance)}</td>
      <td><button class="small-del" onclick="deleteAccount(${i})">✕</button></td>
    </tr>
  `).join("");

  const options = state.accounts.map(a => `<option value="${a.name}">${a.name} (${a.type})</option>`).join("");
  document.getElementById("tx-debit").innerHTML = options;
  document.getElementById("tx-credit").innerHTML = options;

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

document.getElementById("add-bulk-accounts-btn").addEventListener("click", () => {
  const raw = document.getElementById("bulk-accounts-input").value.trim();
  if (!raw) return alert("Enter comma-separated accounts first.");
  const { added, skipped } = parseBulkAccounts(raw);
  if (added.length) {
    document.getElementById("bulk-accounts-input").value = "";
    saveState();
  }
  let msg = `Added/updated ${added.length} account(s).`;
  if (skipped.length) msg += `\nCould not parse: ${skipped.join(" | ")}\nFormat: Name: Type: Balance, ...`;
  alert(msg);
});

document.getElementById("tx-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const date = document.getElementById("tx-date").value;
  const desc = document.getElementById("tx-desc").value.trim();
  const amount = parseFloat(document.getElementById("tx-amount").value);
  const debit = document.getElementById("tx-debit").value;
  const credit = document.getElementById("tx-credit").value;
  if (!debit || !credit) return alert("Add accounts first.");
  if (debit === credit) return alert("Debit and Credit accounts must be different.");
  state.transactions.push({ date, desc, amount, debit, credit });
  document.getElementById("tx-desc").value = "";
  document.getElementById("tx-amount").value = "";
  saveState();
});

document.getElementById("parse-tx-btn").addEventListener("click", () => {
  if (!state.accounts.length) return alert("Add starting balance accounts first so accounts can be matched.");
  const raw = document.getElementById("bulk-tx-input").value.trim();
  if (!raw) return alert("Paste a block of transactions or upload a photo first.");
  parsedDrafts = parseTransactionBlock(raw);
  renderParsedPreview();
  if (!parsedDrafts.length) alert("No dollar amounts found in that text.");
});

document.getElementById("tx-photo-input").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const statusEl = document.getElementById("ocr-status");
  statusEl.textContent = "Reading text from photo...";
  try {
    const { data } = await Tesseract.recognize(file, "eng");
    const extracted = (data.text || "").trim();
    document.getElementById("bulk-tx-input").value = extracted;
    statusEl.textContent = "Photo text extracted! Click 'Extract Amounts & Accounts' to review.";
    if (state.accounts.length && extracted) {
      parsedDrafts = parseTransactionBlock(extracted);
      renderParsedPreview();
    }
  } catch (err) {
    statusEl.textContent = "Could not read photo. Try clearer lighting or paste text manually.";
  }
});

document.getElementById("post-parsed-tx-btn").addEventListener("click", () => {
  const rows = [...document.querySelectorAll(".parsed-row")];
  const date = document.getElementById("tx-date").value || new Date().toISOString().slice(0, 10);
  let posted = 0;

  for (const row of rows) {
    const desc = row.querySelector(".p-desc").value.trim();
    const amount = parseFloat(row.querySelector(".p-amt").value);
    const debit = row.querySelector(".p-debit").value;
    const credit = row.querySelector(".p-credit").value;
    if (!desc || isNaN(amount) || amount <= 0 || debit === credit) continue;
    state.transactions.push({ date, desc, amount, debit, credit });
    posted++;
  }

  parsedDrafts = [];
  renderParsedPreview();
  document.getElementById("bulk-tx-input").value = "";
  document.getElementById("ocr-status").textContent = "";
  if (posted) saveState();
  alert(`Posted ${posted} transaction(s).`);
});

window.deleteAccount = (i) => { state.accounts.splice(i, 1); saveState(); };
window.deleteTx = (i) => { state.transactions.splice(i, 1); saveState(); };

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn, .tab-content").forEach(el => el.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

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
    parsedDrafts = [];
    renderParsedPreview();
    saveState();
  }
});

// --- EXCEL EXPORT (4 SHEETS IN ONE .XLSX) ---
document.getElementById("export-excel-btn").addEventListener("click", () => {
  if (!state.accounts.length) return alert("Add data before exporting.");
  const wb = XLSX.utils.book_new();
  const ledger = computeLedger();

  const eqTable = document.querySelector("#equation table");
  if (eqTable) XLSX.utils.book_append_sheet(wb, XLSX.utils.table_to_sheet(eqTable), "Equation Analysis");

  const tRows = [["Account", "Type", "Side", "Ref", "Amount"]];
  Object.values(ledger).forEach(acc => {
    acc.debits.forEach(d => tRows.push([acc.name, acc.type, "Debit", d.ref, d.amount]));
    acc.credits.forEach(c => tRows.push([acc.name, acc.type, "Credit", c.ref, c.amount]));
    tRows.push([acc.name, acc.type, "ENDING BALANCE", "", acc.endingBalance]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tRows), "T-Account Ledger");

  const tbTable = document.querySelector("#trial-balance table");
  if (tbTable) XLSX.utils.book_append_sheet(wb, XLSX.utils.table_to_sheet(tbTable), "Trial Balance");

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

document.getElementById("tx-date").valueAsDate = new Date();
renderAll();
