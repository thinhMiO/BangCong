// ========================================================
// PERSONAL FINANCE MANAGEMENT APP (finance-app.js)
// 10 trang đầy đủ: Tổng quan, Thu nhập, Chi tiêu, Kế hoạch tháng,
// Quản lý quỹ, Tài khoản ngân hàng, Tiết kiệm & mua vàng,
// Lịch sử giao dịch, Báo cáo thống kê, Cài đặt
// Responsive Desktop Sidebar + Mobile Bottom Nav + Dark/Light Mode
// ========================================================

(function (global) {
  "use strict";

  const MENU = [
    { id: "overview", label: "Tổng quan", icon: "fa-gauge-high" },
    { id: "incomes", label: "Thu nhập", icon: "fa-arrow-trend-up" },
    { id: "plan", label: "Tách tiền", icon: "fa-percent" },
    { id: "expenses", label: "Chi tiêu", icon: "fa-cart-shopping" },
    { id: "history", label: "Lịch sử & Xuất", icon: "fa-clock-rotate-left" }
  ];

  const MOBILE_PRIMARY = ["overview", "incomes", "plan", "expenses"];

  let activePage = "overview";
  let state = null;
  let dashFilterYM = null;
  let histFilter = { search: "", type: "all", category: "", fromDate: "", toDate: "", sortBy: "date_desc" };
  let repPeriod = "month"; // day | month | year
  let editingIncomeId = null;
  let editingExpenseId = null;
  let pendingExpInvoice = null;

  const BUDGET_BUCKETS = [
    { key: "living", label: "Tiền ăn uống / Sinh hoạt", short: "Ăn uống / Sinh hoạt", icon: "fa-utensils text-orange-500", spendable: true },
    { key: "personal", label: "Tiền cá nhân (Xăng, Cà phê, Mua sắm)", short: "Cá nhân", icon: "fa-user text-purple-500", spendable: true },
    { key: "fixed", label: "Chi cố định (Nhà, Điện, Nước...)", short: "Chi cố định", icon: "fa-file-invoice-dollar text-blue-500", spendable: true },
    { key: "emergency", label: "Quỹ dự phòng / Y tế / Phát sinh", short: "Dự phòng", icon: "fa-shield-halved text-indigo-500", spendable: true },
    { key: "other", label: "Khoản khác", short: "Khoản khác", icon: "fa-ellipsis text-slate-500", spendable: true },
    { key: "familySupport", label: "Hỗ trợ gia đình", short: "Gia đình", icon: "fa-house-heart text-rose-500", spendable: false },
    { key: "saving", label: "Tiền tiết kiệm", short: "Tiết kiệm", icon: "fa-piggy-bank text-emerald-500", spendable: false },
    { key: "gold", label: "Tiền mua vàng", short: "Mua vàng", icon: "fa-coins text-amber-500", spendable: false }
  ];

  function getDefaultBudgetKey(category, group) {
    const c = (category || "").toLowerCase();
    const g = (group || "").toLowerCase();
    if (c.includes("ăn uống") || c.includes("sinh hoạt")) return "living";
    if (g.includes("gia đình") || c.includes("bố mẹ") || c.includes("gia đình")) return "familySupport";
    if (g.includes("cố định") || c.includes("thuê nhà") || c.includes("điện") || c.includes("internet") || c.includes("bảo hiểm")) return "fixed";
    if (g.includes("phát sinh") || c.includes("y tế") || c.includes("sửa chữa")) return "emergency";
    return "personal";
  }

  function getBudgetLabel(key) {
    return BUDGET_BUCKETS.find(b => b.key === key)?.short || "Khác";
  }

  function computeMonthlyBudgetProgress(ym) {
    const plan = state.monthlyPlans[ym] || {};
    const monthExps = state.expenses.filter(e => (e.date || "").startsWith(ym));

    // Thu thập các tháng trước (< ym) có kế hoạch tách tiền hoặc có chi tiêu để cộng dồn tiền dư sang tháng này
    const priorMonthsSet = new Set();
    Object.keys(state.monthlyPlans || {}).forEach(m => { if (m && m < ym) priorMonthsSet.add(m); });
    state.expenses.forEach(e => {
      const m = (e.date || "").slice(0, 7);
      if (m && m < ym) priorMonthsSet.add(m);
    });
    const priorMonths = Array.from(priorMonthsSet).sort();

    return BUDGET_BUCKETS.map(b => {
      let carryOver = 0;
      priorMonths.forEach(pm => {
        const allocPm = U().safeNum(state.monthlyPlans[pm]?.[b.key], 0);
        const spentPm = state.expenses
          .filter(e => (e.date || "").startsWith(pm) && (e.budgetKey || getDefaultBudgetKey(e.category, e.group)) === b.key)
          .reduce((s, x) => s + U().safeNum(x.amount), 0);
        carryOver = Math.max(0, carryOver + allocPm - spentPm);
      });

      const allocated = U().safeNum(plan[b.key], 0);
      const totalAvailable = allocated + carryOver;
      const spent = monthExps
        .filter(e => (e.budgetKey || getDefaultBudgetKey(e.category, e.group)) === b.key)
        .reduce((s, x) => s + U().safeNum(x.amount), 0);
      const remaining = totalAvailable - spent;
      const pct = totalAvailable > 0 ? Math.min(100, (spent / totalAvailable) * 100) : (spent > 0 ? 100 : 0);
      return { ...b, allocated, carryOver, totalAvailable, spent, remaining, pct };
    });
  }

  function U() { return global.FinanceUtils; }
  function S() { return global.FinanceStore; }
  function C() { return global.FinanceCharts; }

  function getContainer() { return document.getElementById("viewFinance"); }

  function refreshState() {
    state = S().loadState(S().getActiveEmpId());
    if (!dashFilterYM) dashFilterYM = U().currentYM();
  }

  function persist(action, detail) {
    if (action) S().addAuditLog(state, action, detail);
    S().saveState(state, S().getActiveEmpId());
    render();
  }

  // Đồng bộ thu nhập tự động từ Phiếu lương (calculateSalaryForMonth), vẫn tôn trọng các khoản đã sửa tay
  function syncIncomesFromPayslip(forceManual = false) {
    if (typeof global.calculateSalaryForMonth !== "function") return 0;
    const yr = parseInt((dashFilterYM || U().currentYM()).slice(0, 4), 10) || (global.currentYear || new Date().getFullYear());
    if (forceManual) {
      state.ignoredPayslipKeys = [];
    }
    const ignored = new Set(state.ignoredPayslipKeys || []);
    const defaultBank = state.accounts.find(a => a.type === "bank") || state.accounts[0];
    const defaultAccId = defaultBank ? defaultBank.id : "acc_vtb";
    let changedCount = 0;

    for (let m = 1; m <= 12; m++) {
      let calc = null;
      try {
        calc = global.calculateSalaryForMonth(m, yr);
      } catch (e) {
        continue;
      }
      if (!calc || !calc.hasData || !Number.isFinite(calc.netSalary) || calc.netSalary <= 0) continue;

      const mm = String(m).padStart(2, "0");
      const psKey = `${yr}-${mm}`;
      if (!forceManual && ignored.has(psKey)) continue;

      const netAmt = Math.round(calc.netSalary);
      const noteText = `Phiếu lương T${m}/${yr} • Tổng TN: ${U().formatVND(calc.grossIncome)} | OT: ${U().formatVND(calc.totalOTAmount)} | Phụ cấp: ${U().formatVND(calc.totalAllowance)} | Thưởng: ${U().formatVND(calc.totalBonus)} | Khấu trừ: ${U().formatVND(calc.totalDeductions)}`;
      const existing = state.incomes.find(i => i.payslipKey === psKey);

      if (!existing) {
        const lastDay = new Date(yr, m, 0).getDate();
        const today = U().todayISO();
        const recDate = today.startsWith(psKey) ? today : `${psKey}-${String(lastDay).padStart(2, "0")}`;
        state.incomes.push({
          id: U().genId("inc_ps"),
          payslipKey: psKey,
          isManualEdited: false,
          date: recDate,
          title: `Lương thực lĩnh Tháng ${m}/${yr}`,
          amount: netAmt,
          source: "Lương chính",
          accountId: defaultAccId,
          note: noteText
        });
        changedCount++;
      } else if (forceManual || !existing.isManualEdited) {
        if (existing.amount !== netAmt || existing.note !== noteText) {
          existing.amount = netAmt;
          existing.note = noteText;
          if (forceManual) existing.isManualEdited = false;
          changedCount++;
        }
      }
    }

    if (changedCount > 0) {
      S().addAuditLog(state, "Đồng bộ Phiếu lương → Thu nhập", `Đã cập nhật ${changedCount} tháng năm ${yr}`);
      S().saveState(state, S().getActiveEmpId());
    }
    return changedCount;
  }

  function getEmpLabel() {
    const emp = (global.employeesList || []).find(e => e.id === S().getActiveEmpId());
    return emp ? `${emp.name} (MST: ${emp.cardId || "---"})` : "Cá nhân";
  }

  function getAccName(id) {
    return state.accounts.find(a => a.id === id)?.name || "---";
  }

  function getFundName(id) {
    return state.funds.find(f => f.id === id)?.name || "---";
  }

  function render() {
    const root = getContainer();
    if (!root) return;
    if (!state) refreshState();

    const isDark = state.settings?.theme === "dark";
    const accData = S().computeAccountBalances(state);
    const fundData = S().computeFundBalances(state);
    const alertInfo = S().computeAlerts(state, dashFilterYM, fundData);

    const shellCls = isDark ? "bg-slate-900 text-slate-100 border-slate-700" : "bg-slate-50 text-slate-900 border-slate-200";
    const cardCls = isDark ? "bg-slate-800 border-slate-700 text-slate-100" : "bg-white border-slate-200 text-slate-900";
    const mutedCls = isDark ? "text-slate-400" : "text-slate-500";
    const inputCls = isDark ? "bg-slate-900 border-slate-600 text-slate-100" : "bg-white border-slate-300 text-slate-900";

    root.innerHTML = `
      <div class="rounded-xl border ${shellCls} overflow-hidden shadow-sm pb-16 lg:pb-0">
        <!-- HEADER -->
        <div class="px-4 py-3 border-b ${isDark ? "border-slate-700 bg-slate-800" : "border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50 to-white"} flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow">
              <i class="fa-solid fa-wallet"></i>
            </div>
            <div>
              <h2 class="font-bold text-sm sm:text-base flex items-center gap-2">
                Quản Lý Thu Chi Cá Nhân
                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${isDark ? "bg-emerald-900/60 text-emerald-300" : "bg-emerald-100 text-emerald-800"}">${U().escapeHtml(getEmpLabel())}</span>
              </h2>
              <p class="text-[11px] ${mutedCls}">Tháng <b>${dashFilterYM}</b> • Thu: <b class="text-emerald-600">${U().formatVND(alertInfo.totalIncome)}</b> • Chi: <b class="text-rose-600">${U().formatVND(alertInfo.totalExpense)}</b> • Còn lại: <b class="text-blue-600">${U().formatSignedVND(alertInfo.totalIncome - alertInfo.totalExpense)}</b></p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-fin-action="toggle-theme" class="px-2.5 py-1.5 rounded-lg border ${isDark ? "border-slate-600 bg-slate-700 text-amber-300" : "border-slate-300 bg-white text-slate-700"} text-xs font-semibold">
              <i class="fa-solid ${isDark ? "fa-sun" : "fa-moon"}"></i> ${isDark ? "Sáng" : "Tối"}
            </button>
            <button type="button" data-fin-nav="incomes" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">+ Ghi Thu</button>
            <button type="button" data-fin-nav="expenses" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">+ Ghi Chi</button>
          </div>
        </div>

        ${alertInfo.alerts.length ? `
          <div class="px-4 py-2 bg-amber-500/15 border-b border-amber-400/40 text-xs space-y-1">
            ${alertInfo.alerts.map(a => `<div class="font-semibold ${a.level === "danger" ? "text-rose-600" : "text-amber-700 dark:text-amber-300"}"><i class="fa-solid fa-triangle-exclamation mr-1"></i>${U().escapeHtml(a.text)}</div>`).join("")}
          </div>
        ` : ""}

        <div class="flex flex-col lg:flex-row min-h-[620px]">
          <!-- DESKTOP SIDEBAR -->
          <aside class="hidden lg:flex lg:w-56 shrink-0 flex-col border-r ${isDark ? "border-slate-700 bg-slate-800/50" : "border-slate-200 bg-white"} p-2.5 gap-1">
            ${MENU.map(m => {
              const active = activePage === m.id;
              return `
                <button type="button" data-fin-nav="${m.id}"
                  class="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition ${active
                    ? "bg-emerald-600 text-white shadow-xs"
                    : (isDark ? "text-slate-300 hover:bg-slate-700" : "text-slate-700 hover:bg-emerald-50")}">
                  <i class="fa-solid ${m.icon} w-4 text-center"></i>
                  <span>${m.label}</span>
                </button>
              `;
            }).join("")}
          </aside>

          <!-- MOBILE MENU STRIP -->
          <div class="lg:hidden flex overflow-x-auto gap-1.5 px-3 py-2 border-b ${isDark ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}">
            ${MENU.map(m => {
              const active = activePage === m.id;
              return `
                <button type="button" data-fin-nav="${m.id}"
                  class="shrink-0 px-2.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${active
                    ? "bg-emerald-600 text-white"
                    : (isDark ? "bg-slate-700 text-slate-300" : "bg-slate-100 text-slate-700")}">
                  <i class="fa-solid ${m.icon}"></i> ${m.label}
                </button>
              `;
            }).join("")}
          </div>

          <!-- MAIN CONTENT -->
          <section class="flex-1 p-3 sm:p-5 overflow-x-hidden">
            ${renderPage(accData, fundData, alertInfo, cardCls, mutedCls, inputCls)}
          </section>
        </div>

        <!-- MOBILE BOTTOM NAV -->
        <nav class="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t ${isDark ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"} flex justify-around py-1.5 shadow-lg no-print">
          ${MOBILE_PRIMARY.map(id => {
            const item = MENU.find(m => m.id === id);
            const active = activePage === id;
            return `
              <button type="button" data-fin-nav="${id}" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-semibold ${active ? "text-emerald-600" : mutedCls}">
                <i class="fa-solid ${item.icon} text-base"></i>
                <span>${item.label}</span>
              </button>
            `;
          }).join("")}
        </nav>
      </div>
    `;

    bindEvents();
    if (activePage === "overview" || activePage === "reports") {
      setTimeout(() => C().renderAllCharts(state, dashFilterYM, isDark), 25);
    }
  }

  function renderPage(accData, fundData, alertInfo, cardCls, mutedCls, inputCls) {
    switch (activePage) {
      case "overview": return renderOverview(accData, fundData, alertInfo, cardCls, mutedCls, inputCls);
      case "incomes": return renderIncomes(cardCls, mutedCls, inputCls);
      case "expenses": return renderExpenses(cardCls, mutedCls, inputCls);
      case "plan": return renderPlan(cardCls, mutedCls, inputCls);
      case "funds": return renderFunds(fundData, cardCls, mutedCls, inputCls);
      case "accounts": return renderAccounts(accData, cardCls, mutedCls, inputCls);
      case "saving_gold": return renderSavingGold(fundData, cardCls, mutedCls);
      case "history": return renderHistory(cardCls, mutedCls, inputCls);
      case "reports": return renderReports(accData, fundData, cardCls, mutedCls, inputCls);
      case "settings": return renderSettings(cardCls, mutedCls, inputCls);
      default: return renderOverview(accData, fundData, alertInfo, cardCls, mutedCls, inputCls);
    }
  }

  // 1. TỔNG QUAN (Gọn gàng: 3 số chính + Số dư từng khoản đã tách + 2 biểu đồ)
  function renderOverview(accData, fundData, alertInfo, cardCls, mutedCls, inputCls) {
    const remain = alertInfo.totalIncome - alertInfo.totalExpense;
    const activeBudgets = computeMonthlyBudgetProgress(dashFilterYM).filter(b => b.totalAvailable > 0 || b.spent > 0);

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="font-bold text-sm">Tổng quan tháng <span class="text-emerald-600">${dashFilterYM}</span></div>
          <label class="flex items-center gap-2">
            <span class="${mutedCls}">Tháng:</span>
            <input type="month" id="finDashMonth" value="${dashFilterYM}" class="px-2.5 py-1.5 rounded-lg border ${inputCls}">
          </label>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <div class="${mutedCls} font-semibold">Tổng thu tháng ${dashFilterYM}</div>
            <div class="text-xl font-extrabold text-emerald-600 mt-1">${U().formatVND(alertInfo.totalIncome)}</div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <div class="${mutedCls} font-semibold">Tổng chi tháng ${dashFilterYM}</div>
            <div class="text-xl font-extrabold text-rose-600 mt-1">${U().formatVND(alertInfo.totalExpense)}</div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <div class="${mutedCls} font-semibold">Còn lại (Thu - Chi)</div>
            <div class="text-xl font-extrabold ${remain >= 0 ? "text-blue-600" : "text-rose-600"} mt-1">${U().formatSignedVND(remain)}</div>
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-2.5 text-xs">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-sm">Tiến độ các khoản đã tách (${dashFilterYM})</h3>
            <button type="button" data-fin-nav="plan" class="text-emerald-600 font-bold hover:underline">Tách tiền →</button>
          </div>
          ${activeBudgets.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              ${activeBudgets.map(b => {
                const over = b.remaining < 0;
                return `
                  <div class="p-3 rounded-xl border ${over ? "border-rose-400 bg-rose-500/5" : "border-slate-200 dark:border-slate-700"} space-y-1.5">
                    <div class="flex justify-between font-bold">
                      <span><i class="fa-solid ${b.icon} mr-1"></i>${b.short}</span>
                      <span class="${over ? "text-rose-600" : "text-emerald-600"}">Còn ${U().formatVND(b.remaining)}</span>
                    </div>
                    <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div class="h-full ${over ? "bg-rose-600" : "bg-emerald-500"}" style="width:${b.pct}%"></div>
                    </div>
                    <div class="flex justify-between text-[11px] ${mutedCls}">
                      <span>Đã chi: ${U().formatVND(b.spent)}</span>
                      <span>Tách: <b>${U().formatVND(b.allocated)}</b>${b.carryOver > 0 ? ` <span class="text-emerald-600 font-semibold">(+Dư trước: ${U().formatVND(b.carryOver)})</span>` : ""}</span>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          ` : `<div class="${mutedCls}">Chưa tách tiền cho tháng ${dashFilterYM}. Bấm <b>Tách tiền</b> để chia theo % hoặc số tiền.</div>`}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-2 p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Thu nhập & Chi tiêu theo tháng</h3>
            <div class="h-56"><canvas id="finChartIncomeExpense"></canvas></div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Chi tiêu theo danh mục (${dashFilterYM})</h3>
            <div class="h-56"><canvas id="finChartExpenseCat"></canvas></div>
          </div>
        </div>
      </div>
    `;
  }

  // 2. THU NHẬP
  function renderIncomes(cardCls, mutedCls, inputCls) {
    const today = U().todayISO();
    const ym = dashFilterYM;
    const yr = ym.slice(0, 4);
    const stats = S().computeIncomeStats(state, today, ym, yr);
    const editObj = editingIncomeId ? state.incomes.find(i => i.id === editingIncomeId) : null;
    const sorted = [...state.incomes].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Thu hôm nay</span><b class="text-base text-emerald-600">${U().formatVND(stats.dayTotal)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Thu tháng ${ym}</span><b class="text-base text-emerald-600">${U().formatVND(stats.monthTotal)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Thu năm ${yr}</span><b class="text-base text-blue-600">${U().formatVND(stats.yearTotal)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Trung bình / tháng</span><b class="text-base text-amber-600">${U().formatVND(stats.avgPerMonth)}</b></div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls}">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 class="font-bold text-sm">${editObj ? "Cập nhật khoản thu" : "Thêm khoản thu nhập mới"}</h3>
            <button type="button" data-fin-action="sync-payslip" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5">
              <i class="fa-solid fa-arrows-rotate"></i> Đồng bộ từ Phiếu lương
            </button>
          </div>
          <form id="finFormIncome" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <input type="date" id="incDate" value="${editObj ? editObj.date : today}" required class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="incTitle" value="${U().escapeHtml(editObj?.title || "")}" required placeholder="Tên khoản thu (VD: Lương tháng 12) *" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="incAmount" value="${editObj ? editObj.amount : ""}" required min="1" placeholder="Số tiền (₫) *" class="px-3 py-2 rounded-lg border ${inputCls}">
            <select id="incSource" class="px-3 py-2 rounded-lg border ${inputCls}">
              ${U().INCOME_SOURCES.map(s => `<option value="${s}" ${editObj?.source === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
            <select id="incAccount" class="px-3 py-2 rounded-lg border ${inputCls}">
              ${state.accounts.map(a => `<option value="${a.id}" ${editObj?.accountId === a.id ? "selected" : ""}>${U().escapeHtml(a.name)}</option>`).join("")}
            </select>
            <input type="text" id="incNote" value="${U().escapeHtml(editObj?.note || "")}" placeholder="Ghi chú" class="px-3 py-2 rounded-lg border ${inputCls}">
            <div class="sm:col-span-2 lg:col-span-3 flex gap-2">
              <button type="submit" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">${editObj ? "Lưu thay đổi" : "+ Thêm khoản thu"}</button>
              ${editObj ? `<button type="button" id="btnCancelEditInc" class="px-3 py-2 rounded-lg border font-semibold">Hủy sửa</button>` : ""}
            </div>
          </form>
        </div>

        <div class="rounded-xl border ${cardCls} overflow-x-auto">
          <table class="w-full text-xs">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-700 ${mutedCls} text-left">
                <th class="p-2.5">Ngày</th><th class="p-2.5">Tên khoản thu</th><th class="p-2.5">Nguồn thu</th>
                <th class="p-2.5">Tài khoản nhận</th><th class="p-2.5 text-right">Số tiền</th><th class="p-2.5">Ghi chú</th><th class="p-2.5 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.length ? sorted.map(inc => `
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2.5 whitespace-nowrap">${U().formatDateVN(inc.date)}</td>
                  <td class="p-2.5 font-bold">
                    ${U().escapeHtml(inc.title)}
                    ${inc.payslipKey ? `<span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">${inc.isManualEdited ? "Phiếu lương · Đã sửa" : "Phiếu lương"}</span>` : ""}
                  </td>
                  <td class="p-2.5">${U().escapeHtml(inc.source)}</td>
                  <td class="p-2.5">${U().escapeHtml(getAccName(inc.accountId))}</td>
                  <td class="p-2.5 text-right font-bold text-emerald-600">+${U().formatVND(inc.amount)}</td>
                  <td class="p-2.5">${U().escapeHtml(inc.note || "---")}</td>
                  <td class="p-2.5 text-center whitespace-nowrap space-x-1">
                    <button type="button" data-inc-edit="${inc.id}" class="px-2 py-1 rounded bg-blue-100 text-blue-700 font-semibold">Sửa</button>
                    <button type="button" data-inc-del="${inc.id}" class="px-2 py-1 rounded bg-rose-100 text-rose-700 font-semibold">Xóa</button>
                  </td>
                </tr>
              `).join("") : `<tr><td colspan="7" class="p-6 text-center ${mutedCls}">Chưa có khoản thu nhập nào.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 3. CHI TIÊU (Thiết kế tối giản, ghi nhanh 1 chạm)
  function renderExpenses(cardCls, mutedCls, inputCls) {
    const today = U().todayISO();
    const ym = dashFilterYM;
    const editObj = editingExpenseId ? state.expenses.find(e => e.id === editingExpenseId) : null;
    const sorted = [...state.expenses].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const todayExp = state.expenses.filter(e => e.date === today).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const monthList = state.expenses.filter(e => (e.date || "").startsWith(ym));
    const monthExp = monthList.reduce((s, x) => s + U().safeNum(x.amount), 0);

    const quickPresets = [
      { label: "🍜 Ăn uống", cat: "Ăn uống", title: "Ăn uống", budgetKey: "living" },
      { label: "👤 Cá nhân", cat: "Chi phí cá nhân khác", title: "Chi tiêu cá nhân", budgetKey: "personal" },
      { label: "⛽ Xăng xe", cat: "Đi lại, xăng xe", title: "Đổ xăng / Đi lại", budgetKey: "personal" },
      { label: "☕ Cà phê", cat: "Cà phê, giải trí", title: "Cà phê / Giải trí", budgetKey: "personal" },
      { label: "🏠 Điện nước / Nhà", cat: "Tiền điện nước", title: "Tiền nhà / Điện nước", budgetKey: "fixed" },
      { label: "🛒 Mua sắm", cat: "Mua sắm", title: "Mua sắm", budgetKey: "personal" },
      { label: "🏥 Y tế / Phát sinh", cat: "Y tế", title: "Chi phí phát sinh", budgetKey: "emergency" },
      { label: "📦 Khoản khác", cat: "Các khoản không dự kiến", title: "Khoản khác", budgetKey: "other" }
    ];

    const selectedCat = editObj?.category || "Ăn uống";
    const selectedBudgetKey = editObj?.budgetKey || getDefaultBudgetKey(selectedCat, editObj?.group);
    const budgetProgress = computeMonthlyBudgetProgress(ym);
    const spendableBuckets = BUDGET_BUCKETS.filter(b => b.spendable);
    const activeBudgets = budgetProgress.filter(b => b.spendable && (b.totalAvailable > 0 || b.spent > 0));

    return `
      <div class="space-y-4 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="font-bold text-sm">Quản lý chi tiêu tháng <span class="text-rose-600">${ym}</span></div>
          <label class="flex items-center gap-2">
            <span class="${mutedCls}">Chọn tháng:</span>
            <input type="month" id="finExpMonth" value="${ym}" class="px-2.5 py-1.5 rounded-lg border font-semibold ${inputCls}">
          </label>
        </div>

        <!-- 3 THẺ TÓM TẮT NHANH -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="p-3.5 rounded-xl border ${cardCls} flex items-center justify-between shadow-2xs">
            <div>
              <div class="${mutedCls} text-[11px] font-medium">Chi hôm nay</div>
              <div class="text-base sm:text-lg font-extrabold text-rose-600 mt-0.5">${U().formatVND(todayExp)}</div>
            </div>
            <div class="w-9 h-9 rounded-lg bg-rose-500/10 text-rose-600 flex items-center justify-center"><i class="fa-solid fa-calendar-day"></i></div>
          </div>
          <div class="p-3.5 rounded-xl border ${cardCls} flex items-center justify-between shadow-2xs">
            <div>
              <div class="${mutedCls} text-[11px] font-medium">Chi tháng ${ym}</div>
              <div class="text-base sm:text-lg font-extrabold text-rose-600 mt-0.5">${U().formatVND(monthExp)}</div>
            </div>
            <div class="w-9 h-9 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center"><i class="fa-solid fa-chart-pie"></i></div>
          </div>
          <div class="p-3.5 rounded-xl border ${cardCls} flex items-center justify-between shadow-2xs">
            <div>
              <div class="${mutedCls} text-[11px] font-medium">Số lần chi tháng</div>
              <div class="text-base sm:text-lg font-extrabold text-blue-600 mt-0.5">${monthList.length} lần</div>
            </div>
            <div class="w-9 h-9 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center"><i class="fa-solid fa-receipt"></i></div>
          </div>
        </div>

        <!-- SỐ TIỀN CÒN LẠI CỦA TỪNG KHOẢN ĐÃ TÁCH THÁNG NÀY -->
        <div class="p-4 rounded-2xl border ${cardCls} shadow-2xs space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-bold text-sm flex items-center gap-1.5">
              <i class="fa-solid fa-wallet text-emerald-600"></i> Số dư các khoản đã tách (Tháng ${ym})
            </h3>
            <button type="button" data-fin-nav="plan" class="text-[11px] text-emerald-600 font-bold hover:underline">Chỉnh kế hoạch tách tiền →</button>
          </div>
          ${activeBudgets.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              ${activeBudgets.map(b => {
                const over = b.remaining < 0;
                return `
                  <div class="p-3 rounded-xl border ${over ? "border-rose-400 bg-rose-500/5" : "border-slate-200 dark:border-slate-700"} space-y-1.5">
                    <div class="flex items-center justify-between gap-1">
                      <span class="font-bold flex items-center gap-1.5"><i class="fa-solid ${b.icon}"></i>${b.short}</span>
                      <span class="font-extrabold ${over ? "text-rose-600" : "text-emerald-600"}">Còn: ${U().formatVND(b.remaining)}</span>
                    </div>
                    <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div class="h-full ${over ? "bg-rose-600" : "bg-emerald-500"} rounded-full" style="width:${b.pct}%"></div>
                    </div>
                    <div class="flex items-center justify-between text-[11px] ${mutedCls}">
                      <span>Đã chi: <b class="text-rose-600">${U().formatVND(b.spent)}</b></span>
                      <span>Tách: <b>${U().formatVND(b.allocated)}</b>${b.carryOver > 0 ? ` <span class="text-emerald-600 font-semibold">+${U().formatVND(b.carryOver)} dư</span>` : ""} <button type="button" data-quick-alloc="${b.key}" class="ml-1 text-blue-600 font-bold hover:underline">Sửa</button></span>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          ` : `
            <div class="text-xs ${mutedCls}">
              Chưa tách tiền cho tháng ${ym}. <button type="button" data-fin-nav="plan" class="text-emerald-600 font-bold underline">Vào Kế hoạch tháng để tách tiền theo % hoặc số tiền</button>.
            </div>
          `}
        </div>

        <!-- FORM GHI CHI NHANH -->
        <div class="p-4 sm:p-5 rounded-2xl border ${cardCls} shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-bold text-sm sm:text-base flex items-center gap-2">
              <span class="w-2 h-5 rounded-full bg-rose-600 inline-block"></span>
              ${editObj ? "Sửa khoản chi tiêu" : "Ghi chi tiêu nhanh"}
            </h3>
            <span class="text-[11px] ${mutedCls}">Bước 1: Chọn loại • Bước 2: Nhập tiền • Bước 3: Lưu (tự trừ vào khoản đã tách)</span>
          </div>

          <!-- CHIPS CHỌN NHANH 1 CHẠM -->
          <div class="flex flex-wrap gap-2" id="expPresetChips">
            ${quickPresets.map(p => `
              <button type="button" data-exp-preset-cat="${p.cat}" data-exp-preset-title="${p.title}" data-exp-preset-budget="${p.budgetKey}"
                class="exp-preset-chip px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer ${selectedCat === p.cat
                  ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                  : "border-slate-300 dark:border-slate-600 hover:border-rose-400 hover:bg-rose-500/10"}">
                ${p.label}
              </button>
            `).join("")}
          </div>

          <form id="finFormExpense" class="space-y-3.5">
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div class="sm:col-span-4">
                <label class="block font-bold mb-1 text-rose-600">Số tiền chi (₫) *</label>
                <input type="number" id="expAmount" value="${editObj ? editObj.amount : ""}" required min="1" step="any" placeholder="VD: 40000"
                  class="w-full px-3.5 py-2.5 rounded-xl border text-base font-extrabold text-rose-600 focus:ring-2 focus:ring-rose-400 outline-none ${inputCls}">
                <div class="flex flex-wrap gap-1.5 mt-2">
                  ${[20000, 40000, 50000, 100000, 200000, 500000].map(v => `
                    <button type="button" data-exp-quick-amt="${v}" class="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-600 hover:bg-rose-500/10 hover:border-rose-400 text-[11px] font-semibold">
                      +${v / 1000}k
                    </button>
                  `).join("")}
                </div>
              </div>
              <div class="sm:col-span-3">
                <label class="block font-semibold mb-1">Chi cho việc gì? *</label>
                <input type="text" id="expTitle" value="${U().escapeHtml(editObj?.title || "")}" required placeholder="VD: Ăn trưa, Đổ xăng..."
                  class="w-full px-3.5 py-2.5 rounded-xl border focus:ring-2 focus:ring-rose-400 outline-none ${inputCls}">
              </div>
              <div class="sm:col-span-3">
                <label class="block font-bold mb-1 text-emerald-700 dark:text-emerald-300">Trừ vào khoản đã tách *</label>
                <select id="expBudgetKey" class="w-full px-3 py-2.5 rounded-xl border font-semibold focus:ring-2 focus:ring-emerald-400 outline-none ${inputCls}">
                  ${spendableBuckets.map(b => `<option value="${b.key}" ${selectedBudgetKey === b.key ? "selected" : ""}>${b.label}</option>`).join("")}
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block font-semibold mb-1">Danh mục</label>
                <select id="expCategory" class="w-full px-2.5 py-2.5 rounded-xl border focus:ring-2 focus:ring-rose-400 outline-none ${inputCls}">
                  ${Object.entries(U().EXPENSE_GROUPS).map(([grp, cats]) => `
                    <optgroup label="${grp}">
                      ${cats.map(c => `<option value="${c}" ${selectedCat === c ? "selected" : ""}>${c}</option>`).join("")}
                    </optgroup>
                  `).join("")}
                </select>
              </div>
            </div>

            <!-- TÙY CHỌN THÊM (Mặc định gọn, bấm để mở khi cần) -->
            <details ${editObj ? "open" : ""} class="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5">
              <summary class="cursor-pointer font-semibold ${mutedCls} select-none">
                ⚙️ Tùy chọn thêm (Ngày chi, Tài khoản, Ghi chú, Ảnh hóa đơn)
              </summary>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-2.5">
                <label><span class="block text-[11px] ${mutedCls} mb-1">Ngày chi</span><input type="date" id="expDate" value="${editObj ? editObj.date : today}" required class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
                <label><span class="block text-[11px] ${mutedCls} mb-1">Tài khoản trừ tiền</span>
                  <select id="expAccount" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}">
                    ${state.accounts.map(a => `<option value="${a.id}" ${editObj?.accountId === a.id ? "selected" : ""}>${U().escapeHtml(a.name)}</option>`).join("")}
                  </select>
                </label>
                <label><span class="block text-[11px] ${mutedCls} mb-1">Phương thức</span>
                  <select id="expMethod" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}">
                    ${U().PAYMENT_METHODS.map(m => `<option value="${m}" ${editObj?.paymentMethod === m ? "selected" : ""}>${m}</option>`).join("")}
                  </select>
                </label>
                <label class="sm:col-span-2"><span class="block text-[11px] ${mutedCls} mb-1">Ghi chú</span><input type="text" id="expNote" value="${U().escapeHtml(editObj?.note || "")}" placeholder="Ghi chú thêm (không bắt buộc)" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
                <label><span class="block text-[11px] ${mutedCls} mb-1">Ảnh hóa đơn</span><input type="file" id="expInvoiceFile" accept="image/*" class="w-full text-[11px]"></label>
              </div>
            </details>

            <div class="flex flex-wrap gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm shadow-xs">
                <i class="fa-solid fa-check mr-1"></i> ${editObj ? "Lưu thay đổi" : "Lưu khoản chi"}
              </button>
              ${editObj ? `<button type="button" id="btnCancelEditExp" class="px-4 py-2.5 rounded-lg border font-semibold">Hủy sửa</button>` : ""}
            </div>
          </form>
        </div>

        <!-- DANH SÁCH CHI TIÊU (GỌN ĐẸP) -->
        <div class="space-y-2">
          <div class="font-bold text-sm">Lịch sử chi tiêu gần đây (${sorted.length})</div>
          ${sorted.length ? sorted.map(exp => `
            <div class="p-3 rounded-xl border ${cardCls} flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="font-bold text-sm truncate">${U().escapeHtml(exp.title)}</div>
                <div class="text-[11px] ${mutedCls}">
                  ${U().formatDateVN(exp.date)} • <span class="font-semibold text-emerald-700 dark:text-emerald-400">Trừ: ${U().escapeHtml(getBudgetLabel(exp.budgetKey || getDefaultBudgetKey(exp.category, exp.group)))}</span> • ${U().escapeHtml(exp.category)} • ${U().escapeHtml(getAccName(exp.accountId))}
                  ${exp.note ? `• ${U().escapeHtml(exp.note)}` : ""}
                  ${exp.invoiceDataUrl ? `• <a href="${exp.invoiceDataUrl}" target="_blank" class="text-blue-600 font-bold underline">Xem HĐ</a>` : ""}
                </div>
              </div>
              <div class="text-right shrink-0 space-y-1">
                <div class="font-extrabold text-sm text-rose-600">-${U().formatVND(exp.amount)}</div>
                <div class="flex justify-end gap-1.5">
                  <button type="button" data-exp-edit="${exp.id}" class="px-2 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold text-[11px]">Sửa</button>
                  <button type="button" data-exp-del="${exp.id}" class="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold text-[11px]">Xóa</button>
                </div>
              </div>
            </div>
          `).join("") : `<div class="p-6 rounded-xl border ${cardCls} text-center ${mutedCls}">Chưa có khoản chi tiêu nào. Chọn 1 nút nhanh ở trên để ghi ngay!</div>`}
        </div>
      </div>
    `;
  }

  // 4. KẾ HOẠCH THÁNG (Nhập % tự tính Số tiền hoặc nhập Số tiền tự tính %)
  function renderPlan(cardCls, mutedCls, inputCls) {
    const actualInc = state.incomes.filter(i => (i.date || "").startsWith(dashFilterYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const actualExp = state.expenses.filter(e => (e.date || "").startsWith(dashFilterYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const savedPlan = state.monthlyPlans[dashFilterYM] || {};
    const baseIncome = U().safeNum(savedPlan.expectedIncome, 0) > 0 ? U().safeNum(savedPlan.expectedIncome, 0) : actualInc;

    const items = [
      { key: "familySupport", id: "plFamily", label: "Hỗ trợ gia đình", icon: "fa-house-heart text-rose-500" },
      { key: "living", id: "plLiving", label: "Tiền sinh hoạt", icon: "fa-utensils text-orange-500" },
      { key: "fixed", id: "plFixed", label: "Các khoản chi cố định", icon: "fa-file-invoice-dollar text-blue-500" },
      { key: "personal", id: "plPersonal", label: "Tiền cá nhân", icon: "fa-user text-purple-500" },
      { key: "saving", id: "plSaving", label: "Tiền tiết kiệm", icon: "fa-piggy-bank text-emerald-500" },
      { key: "gold", id: "plGold", label: "Tiền mua vàng", icon: "fa-coins text-amber-500" },
      { key: "emergency", id: "plEmergency", label: "Tiền dự phòng khẩn cấp", icon: "fa-shield-halved text-indigo-500" },
      { key: "other", id: "plOther", label: "Khoản khác", icon: "fa-ellipsis text-slate-500" }
    ];

    const reserved = items.reduce((s, it) => s + U().safeNum(savedPlan[it.key], 0), 0);
    const totalPct = baseIncome > 0 ? (reserved / baseIncome) * 100 : 0;
    const allocatable = baseIncome - reserved;

    return `
      <div class="space-y-4 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-bold text-sm">Kế hoạch phân bổ thu chi tháng <span class="text-emerald-600">${dashFilterYM}</span></h3>
          <input type="month" id="finPlanMonth" value="${dashFilterYM}" class="px-2.5 py-1.5 rounded-lg border ${inputCls}">
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tổng thu thực tế</span><b class="text-base text-emerald-600">${U().formatVND(actualInc)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tổng chi thực tế</span><b class="text-base text-rose-600">${U().formatVND(actualExp)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tiền còn lại (Thu - Chi)</span><b class="text-base text-blue-600">${U().formatSignedVND(actualInc - actualExp)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Chưa phân bổ theo kế hoạch</span><b id="plSummaryRemain" class="text-base ${allocatable >= 0 ? "text-emerald-600" : "text-rose-600"}">${U().formatSignedVND(allocatable)}</b></div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} space-y-4">
          <form id="finFormPlan" class="space-y-4">
            <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-end justify-between gap-3">
              <label class="flex-1 min-w-[200px]">
                <span class="font-bold block mb-1 text-emerald-700 dark:text-emerald-300">Thu nhập cơ sở để chia % (₫)</span>
                <input type="number" id="plExpectedIncome" value="${Math.round(baseIncome)}" min="0" step="any" class="w-full px-3 py-2 rounded-lg border font-bold text-sm ${inputCls}">
              </label>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" id="btnPlanUseActualInc" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold">Lấy từ Thu nhập thực tế</button>
                <button type="button" id="btnPlanPreset503020" class="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold">Chia nhanh 50/30/20</button>
                <button type="button" id="btnPlanResetZero" class="px-3 py-2 rounded-lg border font-semibold">Đặt lại 0</button>
              </div>
            </div>

            <div class="sticky top-0 z-10 p-3 rounded-xl border border-blue-200 dark:border-slate-600 bg-blue-50/95 dark:bg-slate-800/95 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2 shadow-xs">
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
                <span>Đã chia: <b id="plSummaryPct" class="${totalPct > 100 ? "text-rose-600" : "text-emerald-600"}">${totalPct.toFixed(1)}%</b> (<b id="plSummaryAmt">${U().formatVND(reserved)}</b>)</span>
                <span>Còn lại chưa chia: <b id="plSummaryRemainBottom" class="${allocatable >= 0 ? "text-blue-600" : "text-rose-600"}">${U().formatSignedVND(allocatable)}</b> (<b id="plSummaryRemainPct">${(100 - totalPct).toFixed(1)}%</b>)</span>
              </div>
              <div id="plOverWarn" class="${totalPct > 100 ? "" : "hidden"} text-rose-600 font-bold text-xs">⚠️ Vượt quá 100%!</div>
            </div>

            <div class="text-[11px] ${mutedCls}">
              💡 Bạn chỉ cần nhập <b>Phần trăm (%)</b> hoặc <b>Số tiền (₫)</b> — ô còn lại sẽ tự động tính theo Thu nhập cơ sở.
            </div>

            <div class="space-y-2">
              ${items.map(it => {
                const amt = U().safeNum(savedPlan[it.key], 0);
                const pct = baseIncome > 0 ? Number(((amt / baseIncome) * 100).toFixed(1)) : 0;
                return `
                  <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div class="sm:col-span-5 font-bold flex items-center gap-2">
                      <i class="fa-solid ${it.icon} w-4 text-center"></i>
                      <span>${it.label}</span>
                    </div>
                    <div class="sm:col-span-3 flex items-center gap-1.5">
                      <input type="number" id="${it.id}Pct" data-plan-pct="${it.id}" value="${pct}" min="0" max="100" step="0.1" placeholder="%" class="w-full px-2.5 py-1.5 rounded-lg border text-right font-semibold ${inputCls}">
                      <span class="font-bold ${mutedCls}">%</span>
                    </div>
                    <div class="sm:col-span-4 flex items-center gap-1.5">
                      <input type="number" id="${it.id}" data-plan-amt="${it.id}" value="${Math.round(amt)}" min="0" step="any" placeholder="Số tiền (₫)" class="w-full px-2.5 py-1.5 rounded-lg border text-right font-bold ${inputCls}">
                      <span class="font-bold ${mutedCls}">₫</span>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>

            <div class="flex justify-end pt-1">
              <button type="submit" class="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs">Lưu kế hoạch tháng ${dashFilterYM}</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  // 5. QUẢN LÝ QUỸ
  function renderFunds(fundData, cardCls, mutedCls, inputCls) {
    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          ${fundData.list.map(f => `
            <div class="p-4 rounded-xl border ${cardCls} space-y-2">
              <div class="flex justify-between items-start">
                <div class="font-bold text-sm text-emerald-600">${U().escapeHtml(f.name)}</div>
                <span class="font-extrabold text-sm">${U().formatVND(f.currentBalance)}</span>
              </div>
              <div class="grid grid-cols-3 gap-1 text-[11px] ${mutedCls}">
                <div>Ban đầu: <b>${U().formatVND(f.initialBalance, false)}</b></div>
                <div>Nạp: <b class="text-emerald-600">+${U().formatVND(f.deposited, false)}</b></div>
                <div>Rút: <b class="text-rose-600">-${U().formatVND(f.withdrawn, false)}</b></div>
              </div>
              ${f.targetAmount > 0 ? `
                <div>
                  <div class="flex justify-between text-[11px] mb-1"><span>Mục tiêu: ${U().formatVND(f.targetAmount)}</span><b>${f.progressPct.toFixed(1)}%</b></div>
                  <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden"><div class="h-full bg-emerald-500" style="width:${f.progressPct}%"></div></div>
                </div>
              ` : ""}
              <div class="flex gap-1.5 pt-1">
                <button type="button" data-fund-edit-target="${f.id}" class="px-2 py-1 rounded border text-[11px] font-semibold">Đặt mục tiêu / Ban đầu</button>
              </div>
            </div>
          `).join("")}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Nạp / Rút tiền Quỹ (Không tính là chi tiêu tiêu dùng)</h3>
            <form id="finFormFundOp" class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="date" id="foDate" value="${U().todayISO()}" required class="px-3 py-2 rounded-lg border ${inputCls}">
              <select id="foFund" class="px-3 py-2 rounded-lg border ${inputCls}">
                ${state.funds.map(f => `<option value="${f.id}">${U().escapeHtml(f.name)}</option>`).join("")}
              </select>
              <select id="foType" class="px-3 py-2 rounded-lg border ${inputCls}">
                <option value="in">Nạp vào quỹ (+)</option>
                <option value="out">Rút khỏi quỹ (-)</option>
              </select>
              <input type="number" id="foAmount" required min="1" placeholder="Số tiền (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
              <input type="text" id="foNote" placeholder="Ghi chú" class="sm:col-span-2 px-3 py-2 rounded-lg border ${inputCls}">
              <button type="submit" class="sm:col-span-2 py-2 rounded-lg bg-emerald-600 text-white font-bold">Ghi nhận Nạp/Rút quỹ</button>
            </form>
          </div>

          <div class="p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Chuyển tiền giữa các quỹ (Không tính là thu/chi mới)</h3>
            <form id="finFormFundTransfer" class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="date" id="ftDate" value="${U().todayISO()}" required class="px-3 py-2 rounded-lg border ${inputCls}">
              <input type="number" id="ftAmount" required min="1" placeholder="Số tiền chuyển (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
              <select id="ftFrom" class="px-3 py-2 rounded-lg border ${inputCls}">
                ${state.funds.map(f => `<option value="${f.id}">Từ: ${U().escapeHtml(f.name)}</option>`).join("")}
              </select>
              <select id="ftTo" class="px-3 py-2 rounded-lg border ${inputCls}">
                ${state.funds.map((f, idx) => `<option value="${f.id}" ${idx === 1 ? "selected" : ""}>Đến: ${U().escapeHtml(f.name)}</option>`).join("")}
              </select>
              <input type="text" id="ftNote" placeholder="Ghi chú chuyển quỹ" class="sm:col-span-2 px-3 py-2 rounded-lg border ${inputCls}">
              <button type="submit" class="sm:col-span-2 py-2 rounded-lg bg-amber-600 text-white font-bold">Thực hiện chuyển quỹ</button>
            </form>
          </div>
        </div>
      </div>
    `;
  }

  // 6. TÀI KHOẢN NGÂN HÀNG & TIỀN MẶT
  function renderAccounts(accData, cardCls, mutedCls, inputCls) {
    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          ${accData.list.map(a => `
            <div class="p-4 rounded-xl border ${cardCls} space-y-1.5">
              <div class="flex justify-between items-center">
                <span class="font-bold text-sm">${U().escapeHtml(a.name)}</span>
                <span class="text-base font-extrabold text-emerald-600">${U().formatVND(a.currentBalance)}</span>
              </div>
              <div class="${mutedCls} text-[11px]">Ban đầu: ${U().formatVND(a.initialBalance)} • Thu: +${U().formatVND(a.totalIn, false)} • Chi: -${U().formatVND(a.totalOut, false)}</div>
              <div class="pt-1 flex gap-2">
                <button type="button" data-acc-init="${a.id}" class="text-blue-600 font-semibold hover:underline">Sửa số dư đầu</button>
              </div>
            </div>
          `).join("")}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Thêm tài khoản ngân hàng / ví mới</h3>
            <form id="finFormAddAcc" class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input type="text" id="newAccName" required placeholder="Tên TK (VD: Techcombank)" class="px-3 py-2 rounded-lg border ${inputCls}">
              <input type="number" id="newAccInit" value="0" placeholder="Số dư ban đầu (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
              <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white font-bold">+ Thêm TK</button>
            </form>
          </div>

          <div class="p-4 rounded-xl border ${cardCls}">
            <h3 class="font-bold text-sm mb-2">Chuyển tiền nội bộ giữa các tài khoản (Không tính Thu/Chi)</h3>
            <form id="finFormAccTransfer" class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="date" id="atDate" value="${U().todayISO()}" required class="px-3 py-2 rounded-lg border ${inputCls}">
              <input type="number" id="atAmount" required min="1" placeholder="Số tiền chuyển (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
              <select id="atFrom" class="px-3 py-2 rounded-lg border ${inputCls}">
                ${state.accounts.map(a => `<option value="${a.id}">Từ: ${U().escapeHtml(a.name)}</option>`).join("")}
              </select>
              <select id="atTo" class="px-3 py-2 rounded-lg border ${inputCls}">
                ${state.accounts.map((a, idx) => `<option value="${a.id}" ${idx === 1 ? "selected" : ""}>Đến: ${U().escapeHtml(a.name)}</option>`).join("")}
              </select>
              <input type="text" id="atNote" placeholder="Ghi chú chuyển khoản" class="sm:col-span-2 px-3 py-2 rounded-lg border ${inputCls}">
              <button type="submit" class="sm:col-span-2 py-2 rounded-lg bg-indigo-600 text-white font-bold">Chuyển khoản nội bộ</button>
            </form>
          </div>
        </div>
      </div>
    `;
  }

  // 7. TIẾT KIỆM & MUA VÀNG
  function renderSavingGold(fundData, cardCls, mutedCls) {
    const fSav = fundData.map["fund_saving"];
    const fGold = fundData.map["fund_gold"];
    const fEmer = fundData.map["fund_emergency"];
    const goldTabVisible = !document.getElementById("tabBtnGold")?.classList.contains("hidden");

    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${[fSav, fGold, fEmer].filter(Boolean).map(f => `
            <div class="p-4 rounded-xl border ${cardCls} space-y-2">
              <div class="font-bold text-sm">${U().escapeHtml(f.name)}</div>
              <div class="text-xl font-extrabold text-amber-600">${U().formatVND(f.currentBalance)}</div>
              <div class="${mutedCls}">Mục tiêu: ${f.targetAmount > 0 ? U().formatVND(f.targetAmount) : "Chưa đặt"} (${f.progressPct.toFixed(1)}%)</div>
            </div>
          `).join("")}
        </div>
        <div class="p-4 rounded-xl border ${cardCls} flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="font-bold text-sm">Liên kết Quản Lý Mua Vàng & Quỹ Tiết Kiệm</div>
            <p class="${mutedCls}">Bạn có thể nạp/rút quỹ tiết kiệm & quỹ mua vàng tại mục Quản lý quỹ, hoặc mở chi tiết tài sản vàng.</p>
          </div>
          <div class="flex gap-2">
            <button type="button" data-fin-nav="funds" class="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold">Nạp/Rút Quỹ</button>
            ${goldTabVisible ? `<button type="button" id="btnJumpToGoldTab" class="px-3 py-2 rounded-lg bg-amber-600 text-white font-bold">Mở Quản Lý Mua Vàng</button>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  // 8. LỊCH SỬ GIAO DỊCH TỔNG HỢP
  function getUnifiedHistoryRows() {
    const rows = [];
    state.incomes.forEach(i => rows.push({
      id: i.id, kind: "income", date: i.date, title: i.title, category: i.source,
      inAmt: U().safeNum(i.amount), outAmt: 0, method: "Thu nhập", account: getAccName(i.accountId), note: i.note || ""
    }));
    state.expenses.forEach(e => rows.push({
      id: e.id, kind: "expense", date: e.date, title: e.title, category: e.category,
      inAmt: 0, outAmt: U().safeNum(e.amount), method: e.paymentMethod || "", account: getAccName(e.accountId), note: e.note || ""
    }));
    state.accountTransfers.forEach(t => rows.push({
      id: t.id, kind: "acc_transfer", date: t.date,
      title: `Chuyển TK: ${getAccName(t.fromAccountId)} → ${getAccName(t.toAccountId)}`,
      category: "Chuyển khoản nội bộ", inAmt: 0, outAmt: 0, method: U().formatVND(t.amount),
      account: `${getAccName(t.fromAccountId)} → ${getAccName(t.toAccountId)}`, note: t.note || ""
    }));
    state.fundTransfers.forEach(t => rows.push({
      id: t.id, kind: "fund_transfer", date: t.date,
      title: `Chuyển Quỹ: ${getFundName(t.fromFundId)} → ${getFundName(t.toFundId)}`,
      category: "Chuyển quỹ nội bộ", inAmt: 0, outAmt: 0, method: U().formatVND(t.amount),
      account: "---", note: t.note || ""
    }));

    let res = rows;
    if (histFilter.search) {
      const q = histFilter.search.toLowerCase();
      res = res.filter(r => r.title.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || r.note.toLowerCase().includes(q));
    }
    if (histFilter.type !== "all") res = res.filter(r => r.kind === histFilter.type);
    if (histFilter.fromDate) res = res.filter(r => (r.date || "") >= histFilter.fromDate);
    if (histFilter.toDate) res = res.filter(r => (r.date || "") <= histFilter.toDate);

    res.sort((a, b) => {
      if (histFilter.sortBy === "date_asc") return (a.date || "").localeCompare(b.date || "");
      if (histFilter.sortBy === "amt_desc") return Math.max(b.inAmt, b.outAmt) - Math.max(a.inAmt, a.outAmt);
      return (b.date || "").localeCompare(a.date || "");
    });
    return res;
  }

  function renderHistory(cardCls, mutedCls, inputCls) {
    const rows = getUnifiedHistoryRows();
    return `
      <div class="space-y-4 text-xs">
        <div class="p-3 rounded-xl border ${cardCls} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <input type="text" id="hSearch" value="${U().escapeHtml(histFilter.search)}" placeholder="Tìm nội dung, danh mục..." class="px-2.5 py-2 rounded-lg border ${inputCls}">
          <select id="hType" class="px-2.5 py-2 rounded-lg border ${inputCls}">
            <option value="all" ${histFilter.type === "all" ? "selected" : ""}>Tất cả loại</option>
            <option value="income" ${histFilter.type === "income" ? "selected" : ""}>Chỉ Thu nhập</option>
            <option value="expense" ${histFilter.type === "expense" ? "selected" : ""}>Chỉ Chi tiêu</option>
            <option value="acc_transfer" ${histFilter.type === "acc_transfer" ? "selected" : ""}>Chuyển khoản TK</option>
            <option value="fund_transfer" ${histFilter.type === "fund_transfer" ? "selected" : ""}>Chuyển quỹ</option>
          </select>
          <input type="date" id="hFrom" value="${histFilter.fromDate}" class="px-2.5 py-2 rounded-lg border ${inputCls}">
          <input type="date" id="hTo" value="${histFilter.toDate}" class="px-2.5 py-2 rounded-lg border ${inputCls}">
          <select id="hSort" class="px-2.5 py-2 rounded-lg border ${inputCls}">
            <option value="date_desc" ${histFilter.sortBy === "date_desc" ? "selected" : ""}>Mới nhất trước</option>
            <option value="date_asc" ${histFilter.sortBy === "date_asc" ? "selected" : ""}>Cũ nhất trước</option>
            <option value="amt_desc" ${histFilter.sortBy === "amt_desc" ? "selected" : ""}>Số tiền lớn nhất</option>
          </select>
          <div class="flex gap-1.5">
            <button type="button" data-fin-action="export-excel" class="flex-1 py-2 rounded-lg bg-emerald-600 text-white font-bold">Excel</button>
            <button type="button" data-fin-action="print" class="flex-1 py-2 rounded-lg bg-rose-600 text-white font-bold">In/PDF</button>
          </div>
        </div>

        <div class="rounded-xl border ${cardCls} overflow-x-auto">
          <table class="w-full text-xs">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-700 ${mutedCls} text-left">
                <th class="p-2.5">Ngày</th><th class="p-2.5">Nội dung</th><th class="p-2.5">Danh mục</th>
                <th class="p-2.5 text-right">Thu</th><th class="p-2.5 text-right">Chi</th>
                <th class="p-2.5">PT / Nội bộ</th><th class="p-2.5">Tài khoản</th><th class="p-2.5">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map(r => `
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2.5 whitespace-nowrap">${U().formatDateVN(r.date)}</td>
                  <td class="p-2.5 font-semibold">${U().escapeHtml(r.title)}</td>
                  <td class="p-2.5">${U().escapeHtml(r.category)}</td>
                  <td class="p-2.5 text-right font-bold text-emerald-600">${r.inAmt > 0 ? `+${U().formatVND(r.inAmt)}` : ""}</td>
                  <td class="p-2.5 text-right font-bold text-rose-600">${r.outAmt > 0 ? `-${U().formatVND(r.outAmt)}` : ""}</td>
                  <td class="p-2.5">${U().escapeHtml(r.method)}</td>
                  <td class="p-2.5">${U().escapeHtml(r.account)}</td>
                  <td class="p-2.5">${U().escapeHtml(r.note || "---")}</td>
                </tr>
              `).join("") : `<tr><td colspan="8" class="p-6 text-center ${mutedCls}">Không có giao dịch nào.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 9. BÁO CÁO THỐNG KÊ (SO SÁNH THÁNG HIỆN TẠI VỚI THÁNG TRƯỚC)
  function renderReports(accData, fundData, cardCls, mutedCls, inputCls) {
    const pYM = U().prevYM(dashFilterYM);
    const curInc = state.incomes.filter(i => (i.date || "").startsWith(dashFilterYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const curExp = state.expenses.filter(e => (e.date || "").startsWith(dashFilterYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const prevInc = state.incomes.filter(i => (i.date || "").startsWith(pYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
    const prevExp = state.expenses.filter(e => (e.date || "").startsWith(pYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);

    const fixedExp = state.expenses.filter(e => (e.date || "").startsWith(dashFilterYM) && e.group === "Chi phí cố định").reduce((s, x) => s + U().safeNum(x.amount), 0);
    const unexpExp = state.expenses.filter(e => (e.date || "").startsWith(dashFilterYM) && e.group === "Chi phí phát sinh").reduce((s, x) => s + U().safeNum(x.amount), 0);

    return `
      <div class="space-y-4 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-bold text-sm">Báo cáo tài chính & So sánh tháng ${dashFilterYM} vs ${pYM}</h3>
          <div class="flex gap-2">
            <input type="month" id="finRepMonth" value="${dashFilterYM}" class="px-2.5 py-1.5 rounded-lg border ${inputCls}">
            <button type="button" data-fin-action="export-excel" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">Xuất Excel</button>
            <button type="button" data-fin-action="print" class="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">In / PDF</button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="p-3.5 rounded-xl border ${cardCls}">
            <div class="${mutedCls}">Thu nhập tháng ${dashFilterYM}</div>
            <div class="text-base font-extrabold text-emerald-600">${U().formatVND(curInc)}</div>
            <div class="text-[11px] ${mutedCls}">Tháng trước (${pYM}): ${U().formatVND(prevInc)}</div>
          </div>
          <div class="p-3.5 rounded-xl border ${cardCls}">
            <div class="${mutedCls}">Chi tiêu tháng ${dashFilterYM}</div>
            <div class="text-base font-extrabold text-rose-600">${U().formatVND(curExp)}</div>
            <div class="text-[11px] ${mutedCls}">Tháng trước (${pYM}): ${U().formatVND(prevExp)}</div>
          </div>
          <div class="p-3.5 rounded-xl border ${cardCls}">
            <div class="${mutedCls}">Chi cố định tháng ${dashFilterYM}</div>
            <div class="text-base font-extrabold text-blue-600">${U().formatVND(fixedExp)}</div>
          </div>
          <div class="p-3.5 rounded-xl border ${cardCls}">
            <div class="${mutedCls}">Chi phát sinh tháng ${dashFilterYM}</div>
            <div class="text-base font-extrabold text-amber-600">${U().formatVND(unexpExp)}</div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls}">
            <h4 class="font-bold text-sm mb-2">Thu nhập & Chi tiêu các tháng</h4>
            <div class="h-60"><canvas id="finChartIncomeExpense"></canvas></div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls}">
            <h4 class="font-bold text-sm mb-2">Chi tiêu theo danh mục (${dashFilterYM})</h4>
            <div class="h-60"><canvas id="finChartExpenseCat"></canvas></div>
          </div>
        </div>
      </div>
    `;
  }

  // 10. CÀI ĐẶT & SAO LƯU
  function renderSettings(cardCls, mutedCls) {
    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls} space-y-3">
            <h3 class="font-bold text-sm">Sao lưu dữ liệu Thu Chi (Backup)</h3>
            <p class="${mutedCls}">Xuất toàn bộ thu nhập, chi tiêu, tài khoản, quỹ và kế hoạch tháng thành file JSON hoặc Excel.</p>
            <div class="flex gap-2">
              <button type="button" data-fin-action="export-json" class="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">Xuất JSON</button>
              <button type="button" data-fin-action="export-excel" class="px-4 py-2 rounded-lg bg-blue-600 text-white font-bold">Xuất Excel</button>
            </div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls} space-y-3">
            <h3 class="font-bold text-sm text-rose-600">Khôi phục dữ liệu (Restore JSON)</h3>
            <p class="${mutedCls}">Cảnh báo: Khôi phục dữ liệu sẽ ghi đè dữ liệu thu chi hiện tại của tài khoản này.</p>
            <input type="file" id="finRestoreJson" accept=".json,application/json" class="block w-full">
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls}">
          <h3 class="font-bold text-sm mb-2">Nhật ký thao tác (Audit Logs)</h3>
          <div class="max-h-52 overflow-y-auto space-y-1">
            ${state.auditLogs.length ? state.auditLogs.slice(0, 30).map(l => `
              <div class="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span><b>${U().escapeHtml(l.action)}</b> — ${U().escapeHtml(l.detail)}</span>
                <span class="${mutedCls}">${U().escapeHtml(l.time)}</span>
              </div>
            `).join("") : `<div class="${mutedCls}">Chưa có nhật ký.</div>`}
          </div>
        </div>
      </div>
    `;
  }

  function exportExcel() {
    if (typeof global.XLSX === "undefined") {
      U().showFinanceToast("⚠️ Thiếu thư viện XLSX.", "error");
      return;
    }
    const rows = getUnifiedHistoryRows().map(r => ({
      Ngay: r.date, NoiDung: r.title, DanhMuc: r.category,
      Thu: r.inAmt, Chi: r.outAmt, PhuongThuc: r.method, TaiKhoan: r.account, GhiChu: r.note
    }));
    const ws = global.XLSX.utils.json_to_sheet(rows);
    const wb = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(wb, ws, "ThuChiCaNhan");
    global.XLSX.writeFile(wb, `bao_cao_thu_chi_${U().todayISO()}.xlsx`);
  }

  function bindEvents() {
    const root = getContainer();
    if (!root) return;

    root.querySelectorAll("[data-fin-nav]").forEach(btn => {
      btn.addEventListener("click", () => {
        activePage = btn.getAttribute("data-fin-nav");
        render();
      });
    });

    root.querySelectorAll("[data-fin-action]").forEach(btn => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-fin-action");
        if (act === "toggle-theme") {
          state.settings.theme = state.settings.theme === "dark" ? "light" : "dark";
          persist("Đổi giao diện", state.settings.theme);
        } else if (act === "export-excel") {
          exportExcel();
        } else if (act === "print") {
          window.print();
        } else if (act === "sync-payslip") {
          const n = syncIncomesFromPayslip(true);
          render();
          U().showFinanceToast(n > 0 ? `✅ Đã đồng bộ ${n} khoản lương từ Phiếu lương!` : "ℹ️ Dữ liệu thu nhập đã khớp với Phiếu lương hiện tại.", "info");
        } else if (act === "export-json") {
          const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `finance_backup_${U().todayISO()}.json`;
          a.click();
          U().showFinanceToast("✅ Đã xuất sao lưu JSON Thu Chi!");
        }
      });
    });

    ["finDashMonth", "finPlanMonth", "finRepMonth", "finExpMonth"].forEach(id => {
      document.getElementById(id)?.addEventListener("change", (e) => {
        if (e.target.value) { dashFilterYM = e.target.value; render(); }
      });
    });

    // Income form
    document.getElementById("finFormIncome")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const prev = editingIncomeId ? state.incomes.find(x => x.id === editingIncomeId) : null;
      const obj = {
        id: editingIncomeId || U().genId("inc"),
        payslipKey: prev?.payslipKey || undefined,
        isManualEdited: prev?.payslipKey ? true : Boolean(prev?.isManualEdited),
        date: document.getElementById("incDate").value,
        title: document.getElementById("incTitle").value.trim(),
        amount: U().safeNum(document.getElementById("incAmount").value, 0),
        source: document.getElementById("incSource").value,
        accountId: document.getElementById("incAccount").value,
        note: document.getElementById("incNote").value.trim()
      };
      if (obj.amount <= 0) return;
      if (editingIncomeId) {
        const idx = state.incomes.findIndex(x => x.id === editingIncomeId);
        if (idx >= 0) state.incomes[idx] = obj;
      } else {
        state.incomes.push(obj);
      }
      editingIncomeId = null;
      persist("Ghi nhận thu nhập", `${obj.title} (+${U().formatVND(obj.amount)})`);
      U().showFinanceToast("✅ Đã lưu khoản thu nhập!");
    });
    document.getElementById("btnCancelEditInc")?.addEventListener("click", () => { editingIncomeId = null; render(); });
    root.querySelectorAll("[data-inc-edit]").forEach(b => b.addEventListener("click", () => { editingIncomeId = b.getAttribute("data-inc-edit"); render(); }));
    root.querySelectorAll("[data-inc-del]").forEach(b => b.addEventListener("click", () => {
      if (!confirm("Xóa khoản thu nhập này?")) return;
      const id = b.getAttribute("data-inc-del");
      const target = state.incomes.find(x => x.id === id);
      if (target?.payslipKey) {
        if (!Array.isArray(state.ignoredPayslipKeys)) state.ignoredPayslipKeys = [];
        if (!state.ignoredPayslipKeys.includes(target.payslipKey)) state.ignoredPayslipKeys.push(target.payslipKey);
      }
      state.incomes = state.incomes.filter(x => x.id !== id);
      persist("Xóa thu nhập", id);
    }));

    // Quick edit allocation right from Chi tiêu cards
    root.querySelectorAll("[data-quick-alloc]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-quick-alloc");
        const b = BUDGET_BUCKETS.find(x => x.key === key);
        const curPlan = state.monthlyPlans[dashFilterYM] || {};
        const curVal = U().safeNum(curPlan[key], 0);
        const val = prompt(`Nhập số tiền bạn muốn TÁCH cho "${b ? b.label : key}" trong tháng ${dashFilterYM} (₫):`, String(curVal));
        if (val === null) return;
        if (!state.monthlyPlans[dashFilterYM]) state.monthlyPlans[dashFilterYM] = {};
        state.monthlyPlans[dashFilterYM][key] = Math.max(0, U().safeNum(val, 0));
        persist("Cập nhật số tiền tách", `${b ? b.short : key}: ${U().formatVND(state.monthlyPlans[dashFilterYM][key])}`);
        U().showFinanceToast(`✅ Đã cập nhật số tiền tách cho ${b ? b.short : key}!`);
      });
    });

    // Expense quick preset chips (đổi màu nút đang chọn + cập nhật danh mục & tên gợi ý)
    const presetButtons = Array.from(root.querySelectorAll("[data-exp-preset-cat]"));
    const presetTitles = new Set(presetButtons.map(b => b.getAttribute("data-exp-preset-title")));
    const setActiveChip = (activeCat) => {
      presetButtons.forEach(b => {
        const isAct = b.getAttribute("data-exp-preset-cat") === activeCat;
        b.className = `exp-preset-chip px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer ${isAct
          ? "bg-rose-600 text-white border-rose-600 shadow-xs"
          : "border-slate-300 dark:border-slate-600 hover:border-rose-400 hover:bg-rose-500/10"}`;
      });
    };
    presetButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const cat = btn.getAttribute("data-exp-preset-cat");
        const title = btn.getAttribute("data-exp-preset-title");
        const bKey = btn.getAttribute("data-exp-preset-budget");
        const catEl = document.getElementById("expCategory");
        const titleEl = document.getElementById("expTitle");
        const amtEl = document.getElementById("expAmount");
        const budEl = document.getElementById("expBudgetKey");
        setActiveChip(cat);
        if (catEl) catEl.value = cat;
        if (budEl && bKey) budEl.value = bKey;
        if (titleEl && (!titleEl.value.trim() || presetTitles.has(titleEl.value.trim()))) {
          titleEl.value = title;
        }
        if (amtEl) amtEl.focus();
      });
    });
    document.getElementById("expCategory")?.addEventListener("change", (e) => {
      setActiveChip(e.target.value);
      const budEl = document.getElementById("expBudgetKey");
      if (budEl) budEl.value = getDefaultBudgetKey(e.target.value, U().getGroupForCategory(e.target.value));
    });
    root.querySelectorAll("[data-exp-quick-amt]").forEach(btn => {
      btn.addEventListener("click", () => {
        const addVal = U().safeNum(btn.getAttribute("data-exp-quick-amt"), 0);
        const amtEl = document.getElementById("expAmount");
        if (amtEl) {
          amtEl.value = U().safeNum(amtEl.value, 0) + addVal;
          amtEl.focus();
        }
      });
    });

    // Expense form
    document.getElementById("expInvoiceFile")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (!f) { pendingExpInvoice = null; return; }
      const r = new FileReader();
      r.onload = () => { pendingExpInvoice = { name: f.name, dataUrl: r.result }; };
      r.readAsDataURL(f);
    });
    document.getElementById("finFormExpense")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const cat = document.getElementById("expCategory").value;
      const prev = editingExpenseId ? state.expenses.find(x => x.id === editingExpenseId) : null;
      const obj = {
        id: editingExpenseId || U().genId("exp"),
        date: document.getElementById("expDate").value,
        title: document.getElementById("expTitle").value.trim(),
        category: cat,
        group: U().getGroupForCategory(cat),
        budgetKey: document.getElementById("expBudgetKey")?.value || getDefaultBudgetKey(cat, U().getGroupForCategory(cat)),
        amount: U().safeNum(document.getElementById("expAmount").value, 0),
        paymentMethod: document.getElementById("expMethod").value,
        accountId: document.getElementById("expAccount").value,
        note: document.getElementById("expNote").value.trim(),
        invoiceDataUrl: pendingExpInvoice ? pendingExpInvoice.dataUrl : (prev?.invoiceDataUrl || ""),
        invoiceName: pendingExpInvoice ? pendingExpInvoice.name : (prev?.invoiceName || "")
      };
      if (obj.amount <= 0) return;
      if (editingExpenseId) {
        const idx = state.expenses.findIndex(x => x.id === editingExpenseId);
        if (idx >= 0) state.expenses[idx] = obj;
      } else {
        state.expenses.push(obj);
      }
      editingExpenseId = null;
      pendingExpInvoice = null;
      persist("Ghi nhận chi tiêu", `${obj.title} (-${U().formatVND(obj.amount)})`);
      U().showFinanceToast("✅ Đã lưu khoản chi tiêu!");
    });
    document.getElementById("btnCancelEditExp")?.addEventListener("click", () => { editingExpenseId = null; render(); });
    root.querySelectorAll("[data-exp-edit]").forEach(b => b.addEventListener("click", () => { editingExpenseId = b.getAttribute("data-exp-edit"); render(); }));
    root.querySelectorAll("[data-exp-del]").forEach(b => b.addEventListener("click", () => {
      if (!confirm("Xóa khoản chi tiêu này?")) return;
      const id = b.getAttribute("data-exp-del");
      state.expenses = state.expenses.filter(x => x.id !== id);
      persist("Xóa chi tiêu", id);
    }));

    // Plan (liên kết 2 chiều % <-> Số tiền)
    const planIds = ["plFamily", "plLiving", "plFixed", "plPersonal", "plSaving", "plGold", "plEmergency", "plOther"];
    const updatePlanSummaryUI = () => {
      const base = U().safeNum(document.getElementById("plExpectedIncome")?.value, 0);
      let sumAmt = 0;
      planIds.forEach(id => { sumAmt += U().safeNum(document.getElementById(id)?.value, 0); });
      const sumPct = base > 0 ? (sumAmt / base) * 100 : 0;
      const remain = base - sumAmt;
      const elPct = document.getElementById("plSummaryPct");
      const elAmt = document.getElementById("plSummaryAmt");
      const elRem = document.getElementById("plSummaryRemain");
      const elRemBot = document.getElementById("plSummaryRemainBottom");
      const elRemPct = document.getElementById("plSummaryRemainPct");
      const elWarn = document.getElementById("plOverWarn");
      if (elPct) {
        elPct.innerText = `${sumPct.toFixed(1)}%`;
        elPct.className = sumPct > 100 ? "text-rose-600" : "text-emerald-600";
      }
      if (elAmt) elAmt.innerText = U().formatVND(sumAmt);
      if (elRem) {
        elRem.innerText = U().formatSignedVND(remain);
        elRem.className = `text-base ${remain >= 0 ? "text-emerald-600" : "text-rose-600"}`;
      }
      if (elRemBot) {
        elRemBot.innerText = U().formatSignedVND(remain);
        elRemBot.className = remain >= 0 ? "text-blue-600" : "text-rose-600";
      }
      if (elRemPct) elRemPct.innerText = `${(100 - sumPct).toFixed(1)}%`;
      if (elWarn) elWarn.classList.toggle("hidden", sumPct <= 100);
    };

    const recalcAmountsFromPct = () => {
      const base = U().safeNum(document.getElementById("plExpectedIncome")?.value, 0);
      planIds.forEach(id => {
        const pct = U().safeNum(document.getElementById(id + "Pct")?.value, 0);
        const amtEl = document.getElementById(id);
        if (amtEl) amtEl.value = Math.round((base * pct) / 100);
      });
      updatePlanSummaryUI();
    };

    document.getElementById("plExpectedIncome")?.addEventListener("input", recalcAmountsFromPct);

    root.querySelectorAll("[data-plan-pct]").forEach(inp => {
      inp.addEventListener("input", () => {
        const id = inp.getAttribute("data-plan-pct");
        const base = U().safeNum(document.getElementById("plExpectedIncome")?.value, 0);
        const pct = U().safeNum(inp.value, 0);
        const amtEl = document.getElementById(id);
        if (amtEl) amtEl.value = Math.round((base * pct) / 100);
        updatePlanSummaryUI();
      });
    });

    root.querySelectorAll("[data-plan-amt]").forEach(inp => {
      inp.addEventListener("input", () => {
        const id = inp.getAttribute("data-plan-amt");
        const base = U().safeNum(document.getElementById("plExpectedIncome")?.value, 0);
        const amt = U().safeNum(inp.value, 0);
        const pctEl = document.getElementById(id + "Pct");
        if (pctEl) pctEl.value = base > 0 ? Number(((amt / base) * 100).toFixed(1)) : 0;
        updatePlanSummaryUI();
      });
    });

    document.getElementById("btnPlanUseActualInc")?.addEventListener("click", () => {
      const actualInc = state.incomes.filter(i => (i.date || "").startsWith(dashFilterYM)).reduce((s, x) => s + U().safeNum(x.amount), 0);
      const baseEl = document.getElementById("plExpectedIncome");
      if (baseEl) {
        baseEl.value = Math.round(actualInc);
        recalcAmountsFromPct();
      }
      U().showFinanceToast(`✅ Đã lấy Thu nhập thực tế: ${U().formatVND(actualInc)}`);
    });

    document.getElementById("btnPlanPreset503020")?.addEventListener("click", () => {
      const preset = { plFamily: 20, plLiving: 20, plFixed: 10, plPersonal: 20, plSaving: 10, plGold: 15, plEmergency: 5 };
      Object.entries(preset).forEach(([id, pct]) => {
        const pEl = document.getElementById(id + "Pct");
        if (pEl) pEl.value = pct;
      });
      recalcAmountsFromPct();
      U().showFinanceToast("✨ Đã áp dụng tỷ lệ gợi ý (tổng 100%) — bạn có thể chỉnh lại tự do!");
    });

    document.getElementById("btnPlanResetZero")?.addEventListener("click", () => {
      planIds.forEach(id => {
        const pEl = document.getElementById(id + "Pct");
        const aEl = document.getElementById(id);
        if (pEl) pEl.value = 0;
        if (aEl) aEl.value = 0;
      });
      updatePlanSummaryUI();
    });

    document.getElementById("finFormPlan")?.addEventListener("submit", (e) => {
      e.preventDefault();
      state.monthlyPlans[dashFilterYM] = {
        expectedIncome: U().safeNum(document.getElementById("plExpectedIncome").value, 0),
        familySupport: U().safeNum(document.getElementById("plFamily").value, 0),
        living: U().safeNum(document.getElementById("plLiving").value, 0),
        personal: U().safeNum(document.getElementById("plPersonal").value, 0),
        saving: U().safeNum(document.getElementById("plSaving").value, 0),
        gold: U().safeNum(document.getElementById("plGold").value, 0),
        emergency: U().safeNum(document.getElementById("plEmergency").value, 0),
        other: U().safeNum(document.getElementById("plOther").value, 0),
        fixed: U().safeNum(document.getElementById("plFixed").value, 0)
      };
      persist("Cập nhật kế hoạch tháng", dashFilterYM);
      U().showFinanceToast(`✅ Đã lưu kế hoạch tháng ${dashFilterYM}!`);
    });

    // Funds
    document.getElementById("finFormFundOp")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const op = {
        id: U().genId("fop"),
        date: document.getElementById("foDate").value,
        fundId: document.getElementById("foFund").value,
        type: document.getElementById("foType").value,
        amount: U().safeNum(document.getElementById("foAmount").value, 0),
        note: document.getElementById("foNote").value.trim()
      };
      if (op.amount <= 0) return;
      state.fundOps.push(op);
      persist(op.type === "in" ? "Nạp quỹ" : "Rút quỹ", `${getFundName(op.fundId)} ${U().formatVND(op.amount)}`);
      U().showFinanceToast("✅ Đã cập nhật quỹ!");
    });

    document.getElementById("finFormFundTransfer")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const fromId = document.getElementById("ftFrom").value;
      const toId = document.getElementById("ftTo").value;
      const amount = U().safeNum(document.getElementById("ftAmount").value, 0);
      if (fromId === toId || amount <= 0) {
        U().showFinanceToast("⚠️ Chọn 2 quỹ khác nhau và số tiền > 0.", "error");
        return;
      }
      state.fundTransfers.push({
        id: U().genId("ftr"),
        date: document.getElementById("ftDate").value,
        fromFundId: fromId,
        toFundId: toId,
        amount,
        note: document.getElementById("ftNote").value.trim()
      });
      persist("Chuyển quỹ nội bộ", `${getFundName(fromId)} → ${getFundName(toId)} (${U().formatVND(amount)})`);
      U().showFinanceToast("✅ Đã chuyển tiền giữa các quỹ!");
    });

    root.querySelectorAll("[data-fund-edit-target]").forEach(btn => {
      btn.addEventListener("click", () => {
        const f = state.funds.find(x => x.id === btn.getAttribute("data-fund-edit-target"));
        if (!f) return;
        const initVal = prompt(`Số dư ban đầu của "${f.name}" (₫):`, String(f.initialBalance || 0));
        if (initVal === null) return;
        const tgtVal = prompt(`Mục tiêu cần đạt của "${f.name}" (₫):`, String(f.targetAmount || 0));
        if (tgtVal === null) return;
        f.initialBalance = U().safeNum(initVal, 0);
        f.targetAmount = U().safeNum(tgtVal, 0);
        persist("Cập nhật mục tiêu quỹ", f.name);
      });
    });

    // Accounts
    document.getElementById("finFormAddAcc")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("newAccName").value.trim();
      if (!name) return;
      state.accounts.push({
        id: U().genId("acc"),
        name,
        type: "bank",
        initialBalance: U().safeNum(document.getElementById("newAccInit").value, 0)
      });
      persist("Thêm tài khoản", name);
      U().showFinanceToast("✅ Đã thêm tài khoản!");
    });
    document.getElementById("finFormAccTransfer")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const fromId = document.getElementById("atFrom").value;
      const toId = document.getElementById("atTo").value;
      const amount = U().safeNum(document.getElementById("atAmount").value, 0);
      if (fromId === toId || amount <= 0) {
        U().showFinanceToast("⚠️ Chọn 2 tài khoản khác nhau và số tiền > 0.", "error");
        return;
      }
      state.accountTransfers.push({
        id: U().genId("atr"),
        date: document.getElementById("atDate").value,
        fromAccountId: fromId,
        toAccountId: toId,
        amount,
        note: document.getElementById("atNote").value.trim()
      });
      persist("Chuyển khoản nội bộ", `${getAccName(fromId)} → ${getAccName(toId)} (${U().formatVND(amount)})`);
      U().showFinanceToast("✅ Đã chuyển tiền giữa các tài khoản!");
    });
    root.querySelectorAll("[data-acc-init]").forEach(btn => {
      btn.addEventListener("click", () => {
        const a = state.accounts.find(x => x.id === btn.getAttribute("data-acc-init"));
        if (!a) return;
        const v = prompt(`Số dư ban đầu cho "${a.name}" (₫):`, String(a.initialBalance || 0));
        if (v === null) return;
        a.initialBalance = U().safeNum(v, 0);
        persist("Sửa số dư ban đầu TK", a.name);
      });
    });

    // Jump to Gold tab
    document.getElementById("btnJumpToGoldTab")?.addEventListener("click", () => {
      document.getElementById("tabBtnGold")?.click();
    });

    // History filters
    ["hSearch", "hType", "hFrom", "hTo", "hSort"].forEach(id => {
      document.getElementById(id)?.addEventListener("change", (e) => {
        if (id === "hSearch") histFilter.search = e.target.value;
        if (id === "hType") histFilter.type = e.target.value;
        if (id === "hFrom") histFilter.fromDate = e.target.value;
        if (id === "hTo") histFilter.toDate = e.target.value;
        if (id === "hSort") histFilter.sortBy = e.target.value;
        render();
      });
    });

    // Restore JSON
    document.getElementById("finRestoreJson")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (!confirm("⚠️ CẢNH BÁO: Khôi phục dữ liệu sẽ ghi đè dữ liệu Thu Chi hiện tại. Tiếp tục?")) {
        e.target.value = "";
        return;
      }
      try {
        const parsed = JSON.parse(await f.text());
        if (!parsed || !Array.isArray(parsed.incomes) || !Array.isArray(parsed.expenses)) {
          throw new Error("File JSON không hợp lệ");
        }
        state = Object.assign(S().createEmptyState(), parsed);
        persist("Khôi phục JSON Thu Chi", `${state.incomes.length} thu / ${state.expenses.length} chi`);
        U().showFinanceToast("✅ Đã khôi phục dữ liệu Thu Chi thành công!");
      } catch (err) {
        U().showFinanceToast("❌ Lỗi đọc file: " + err.message, "error");
      }
    });
  }

  global.FinanceApp = {
    init() {
      refreshState();
      syncIncomesFromPayslip(false);
      render();
    },
    reloadForCurrentEmployee() {
      refreshState();
      syncIncomesFromPayslip(false);
      render();
    }
  };
})(window);
