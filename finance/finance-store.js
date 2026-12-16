// ========================================================
// PERSONAL FINANCE STORE & CALCULATION ENGINE (finance-store.js)
// Cô lập dữ liệu theo từng user: finance_data_<empId>
// Không tạo giao dịch giả, không tính chuyển khoản nội bộ là thu/chi
// Phân biệt rõ Số dư Tài khoản & Quỹ tiền (không cộng trùng)
// ========================================================

(function (global) {
  "use strict";

  const STORAGE_PREFIX = "finance_data_";

  function createEmptyState() {
    return {
      accounts: [
        { id: "acc_cash", name: "Tiền mặt", type: "cash", initialBalance: 0, note: "" },
        { id: "acc_vtb", name: "VietinBank", type: "bank", initialBalance: 0, note: "" },
        { id: "acc_vcb", name: "Vietcombank", type: "bank", initialBalance: 0, note: "" }
      ],
      funds: [
        { id: "fund_personal", name: "Quỹ chi tiêu cá nhân", initialBalance: 0, targetAmount: 0, lowThreshold: 500000, note: "" },
        { id: "fund_family", name: "Quỹ hỗ trợ gia đình", initialBalance: 0, targetAmount: 0, lowThreshold: 500000, note: "" },
        { id: "fund_saving", name: "Quỹ tiết kiệm", initialBalance: 0, targetAmount: 0, lowThreshold: 0, note: "" },
        { id: "fund_emergency", name: "Quỹ dự phòng khẩn cấp", initialBalance: 0, targetAmount: 0, lowThreshold: 1000000, note: "" },
        { id: "fund_gold", name: "Quỹ tích lũy mua vàng", initialBalance: 0, targetAmount: 0, lowThreshold: 0, note: "" },
        { id: "fund_shopping", name: "Quỹ mua sắm", initialBalance: 0, targetAmount: 0, lowThreshold: 0, note: "" },
        { id: "fund_other", name: "Quỹ khác", initialBalance: 0, targetAmount: 0, lowThreshold: 0, note: "" }
      ],
      incomes: [],          // [{ id, date, title, amount, source, accountId, note }]
      expenses: [],         // [{ id, date, title, group, category, amount, paymentMethod, accountId, note, invoiceDataUrl, invoiceName }]
      accountTransfers: [], // [{ id, date, fromAccountId, toAccountId, amount, note }]
      fundOps: [],          // [{ id, date, fundId, type: 'in'|'out', amount, note }] (Nạp/Rút quỹ, không tính chi tiêu)
      fundTransfers: [],    // [{ id, date, fromFundId, toFundId, amount, note }] (Chuyển quỹ, không tính thu/chi)
      monthlyPlans: {},     // { 'YYYY-MM': { expectedIncome, familySupport, living, personal, saving, gold, emergency, fixed, dueReminders: [{ title, dueDate, amount, paid }] } }
      ignoredPayslipKeys: [], // Các tháng người dùng chủ động xóa không muốn tự đồng bộ lại
      settings: {
        theme: "light"
      },
      auditLogs: []
    };
  }

  function getActiveEmpId() {
    return global.currentEmpId || "emp_default";
  }

  function loadState(empId = getActiveEmpId()) {
    const key = STORAGE_PREFIX + empId;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const p = JSON.parse(raw);
        const base = createEmptyState();
        return {
          accounts: Array.isArray(p.accounts) && p.accounts.length ? p.accounts : base.accounts,
          funds: Array.isArray(p.funds) && p.funds.length ? p.funds : base.funds,
          incomes: Array.isArray(p.incomes) ? p.incomes : [],
          expenses: Array.isArray(p.expenses) ? p.expenses : [],
          accountTransfers: Array.isArray(p.accountTransfers) ? p.accountTransfers : [],
          fundOps: Array.isArray(p.fundOps) ? p.fundOps : [],
          fundTransfers: Array.isArray(p.fundTransfers) ? p.fundTransfers : [],
          monthlyPlans: p.monthlyPlans && typeof p.monthlyPlans === "object" ? p.monthlyPlans : {},
          ignoredPayslipKeys: Array.isArray(p.ignoredPayslipKeys) ? p.ignoredPayslipKeys : [],
          settings: Object.assign({}, base.settings, p.settings || {}),
          auditLogs: Array.isArray(p.auditLogs) ? p.auditLogs : []
        };
      }
    } catch (e) {
      console.warn("Lỗi đọc finance_data:", e);
    }
    return createEmptyState();
  }

  function saveState(state, empId = getActiveEmpId()) {
    const key = STORAGE_PREFIX + empId;
    try {
      localStorage.setItem(key, JSON.stringify(state));
      if (typeof global.triggerFirebaseAutoSync === "function") {
        global.triggerFirebaseAutoSync();
      }
      return true;
    } catch (e) {
      global.FinanceUtils?.showFinanceToast("⚠️ Bộ nhớ trình duyệt đầy (hãy sao lưu JSON và giảm ảnh hóa đơn lớn).", "error");
      return false;
    }
  }

  function addAuditLog(state, action, detail) {
    const U = global.FinanceUtils;
    state.auditLogs.unshift({
      id: U.genId("log"),
      time: U.nowDisplayDateTime(),
      action,
      detail: detail || ""
    });
    if (state.auditLogs.length > 200) state.auditLogs = state.auditLogs.slice(0, 200);
  }

  // Tính số dư hiện tại của từng tài khoản từ dữ liệu giao dịch thật
  function computeAccountBalances(state) {
    const U = global.FinanceUtils;
    const map = {};
    state.accounts.forEach(a => {
      map[a.id] = {
        ...a,
        totalIn: 0,
        totalOut: 0,
        transferIn: 0,
        transferOut: 0,
        currentBalance: U.safeNum(a.initialBalance, 0)
      };
    });

    state.incomes.forEach(inc => {
      if (map[inc.accountId]) {
        const amt = U.safeNum(inc.amount, 0);
        map[inc.accountId].totalIn += amt;
        map[inc.accountId].currentBalance += amt;
      }
    });

    state.expenses.forEach(exp => {
      if (map[exp.accountId]) {
        const amt = U.safeNum(exp.amount, 0);
        map[exp.accountId].totalOut += amt;
        map[exp.accountId].currentBalance -= amt;
      }
    });

    // Chuyển khoản nội bộ giữa các tài khoản: cập nhật số dư nhưng KHÔNG tính là thu/chi
    state.accountTransfers.forEach(tr => {
      const amt = U.safeNum(tr.amount, 0);
      if (map[tr.fromAccountId]) {
        map[tr.fromAccountId].transferOut += amt;
        map[tr.fromAccountId].currentBalance -= amt;
      }
      if (map[tr.toAccountId]) {
        map[tr.toAccountId].transferIn += amt;
        map[tr.toAccountId].currentBalance += amt;
      }
    });

    const list = Object.values(map);
    const totalAccountsBalance = list.reduce((s, a) => s + a.currentBalance, 0);
    return { list, map, totalAccountsBalance };
  }

  // Tính số dư từng quỹ độc lập từ số dư ban đầu + nạp/rút + chuyển quỹ
  function computeFundBalances(state) {
    const U = global.FinanceUtils;
    const map = {};
    state.funds.forEach(f => {
      map[f.id] = {
        ...f,
        deposited: 0,
        withdrawn: 0,
        currentBalance: U.safeNum(f.initialBalance, 0),
        progressPct: 0
      };
    });

    state.fundOps.forEach(op => {
      const f = map[op.fundId];
      if (!f) return;
      const amt = U.safeNum(op.amount, 0);
      if (op.type === "in") {
        f.deposited += amt;
        f.currentBalance += amt;
      } else if (op.type === "out") {
        f.withdrawn += amt;
        f.currentBalance -= amt;
      }
    });

    state.fundTransfers.forEach(tr => {
      const amt = U.safeNum(tr.amount, 0);
      if (map[tr.fromFundId]) {
        map[tr.fromFundId].withdrawn += amt;
        map[tr.fromFundId].currentBalance -= amt;
      }
      if (map[tr.toFundId]) {
        map[tr.toFundId].deposited += amt;
        map[tr.toFundId].currentBalance += amt;
      }
    });

    const list = Object.values(map).map(f => {
      const target = U.safeNum(f.targetAmount, 0);
      f.progressPct = target > 0 ? Math.min(100, Math.max(0, (f.currentBalance / target) * 100)) : 0;
      return f;
    });

    const totalFundsBalance = list.reduce((s, f) => s + f.currentBalance, 0);
    return { list, map, totalFundsBalance };
  }

  // Thống kê thu nhập theo ngày / tháng / năm / TB tháng
  function computeIncomeStats(state, targetDate, targetYM, targetYear) {
    const U = global.FinanceUtils;
    let dayTotal = 0, monthTotal = 0, yearTotal = 0;
    const monthsInYear = new Set();

    state.incomes.forEach(inc => {
      const amt = U.safeNum(inc.amount, 0);
      const d = inc.date || "";
      if (d === targetDate) dayTotal += amt;
      if (d.startsWith(targetYM)) monthTotal += amt;
      if (d.startsWith(String(targetYear))) {
        yearTotal += amt;
        monthsInYear.add(d.slice(0, 7));
      }
    });

    const avgPerMonth = monthsInYear.size > 0 ? (yearTotal / monthsInYear.size) : 0;
    return { dayTotal, monthTotal, yearTotal, avgPerMonth, activeMonths: monthsInYear.size };
  }

  // Cảnh báo kế hoạch tháng & bất thường chi tiêu
  function computeAlerts(state, ym, fundData) {
    const U = global.FinanceUtils;
    const alerts = [];
    const plan = state.monthlyPlans?.[ym] || null;
    const monthIncomes = state.incomes.filter(i => (i.date || "").startsWith(ym));
    const monthExpenses = state.expenses.filter(e => (e.date || "").startsWith(ym));
    const totalIncome = monthIncomes.reduce((s, x) => s + U.safeNum(x.amount), 0);
    const totalExpense = monthExpenses.reduce((s, x) => s + U.safeNum(x.amount), 0);

    // So sánh chi tiêu tháng này với tháng trước
    const pYM = U.prevYM(ym);
    const prevExpense = state.expenses
      .filter(e => (e.date || "").startsWith(pYM))
      .reduce((s, x) => s + U.safeNum(x.amount), 0);
    if (prevExpense > 0 && totalExpense > prevExpense * 1.3) {
      alerts.push({
        level: "warn",
        text: `Chi tiêu tháng ${ym} (${U.formatVND(totalExpense)}) tăng trên 30% so với tháng trước (${U.formatVND(prevExpense)}).`
      });
    }

    if (plan) {
      const plannedSpend =
        U.safeNum(plan.familySupport) +
        U.safeNum(plan.living) +
        U.safeNum(plan.personal) +
        U.safeNum(plan.fixed);
      if (plannedSpend > 0 && totalExpense > plannedSpend) {
        alerts.push({
          level: "danger",
          text: `Chi tiêu thực tế (${U.formatVND(totalExpense)}) đã VƯỢT kế hoạch tháng (${U.formatVND(plannedSpend)})!`
        });
      }

      const plannedSaving = U.safeNum(plan.saving);
      const actualSavingIn = state.fundOps
        .filter(op => op.fundId === "fund_saving" && op.type === "in" && (op.date || "").startsWith(ym))
        .reduce((s, x) => s + U.safeNum(x.amount), 0);
      if (plannedSaving > 0 && actualSavingIn < plannedSaving) {
        alerts.push({
          level: "info",
          text: `Chưa đạt mục tiêu tiết kiệm tháng ${ym}: đã nạp ${U.formatVND(actualSavingIn)} / ${U.formatVND(plannedSaving)}.`
        });
      }
    }

    // Cảnh báo quỹ sắp hết tiền
    fundData.list.forEach(f => {
      const thresh = U.safeNum(f.lowThreshold, 0);
      if (thresh > 0 && f.currentBalance > 0 && f.currentBalance < thresh) {
        alerts.push({
          level: "warn",
          text: `${f.name} sắp hết tiền (còn ${U.formatVND(f.currentBalance)} < ngưỡng ${U.formatVND(thresh)}).`
        });
      }
    });

    return { alerts, totalIncome, totalExpense };
  }

  global.FinanceStore = {
    createEmptyState,
    getActiveEmpId,
    loadState,
    saveState,
    addAuditLog,
    computeAccountBalances,
    computeFundBalances,
    computeIncomeStats,
    computeAlerts
  };
})(window);
