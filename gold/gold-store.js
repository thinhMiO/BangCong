// ========================================================
// GOLD DATA STORE & CALCULATIONS SERVICE (gold-store.js)
// Lưu trữ biệt lập theo từng nhân viên (gold_data_<empId>)
// Không tự bịa giá vàng, không làm tròn sớm khi tính giá vốn & lãi/lỗ
// ========================================================

(function (global) {
  "use strict";

  const STORAGE_PREFIX = "gold_data_";

  function createEmptyState() {
    return {
      goldTypes: [
        { id: "gt_sjc", name: "Vàng miếng SJC", purity: "99.99%", defaultBrand: "SJC", note: "" },
        { id: "gt_nhan9999", name: "Nhẫn tròn trơn 9999", purity: "99.99%", defaultBrand: "", note: "" },
        { id: "gt_24k", name: "Vàng 24K (999.9)", purity: "99.99%", defaultBrand: "", note: "" },
        { id: "gt_pnj_24k", name: "Vàng PNJ 24K / Nhẫn PNJ", purity: "99.99%", defaultBrand: "PNJ", note: "" }
      ],
      transactions: [],
      prices: {},       // { [goldTypeId]: { goldTypeId, goldTypeName, buyPricePerChi, sellPricePerChi, unit: "chi", updatedAt, source, note } }
      priceHistory: [], // [{ id, goldTypeId, goldTypeName, buyPricePerChi, sellPricePerChi, updatedAt, source, note }]
      stores: [],       // [{ id, name, address, phone, website, note }]
      invoices: [],     // [{ id, transactionId, invoiceCode, date, storeName, fileName, fileType, dataUrl, createdAt }]
      savings: [],      // [{ id, depositDate, amount, source, bank, termMonths, maturityDate, interestAmount, status, note }]
      goals: [],        // [{ id, title, targetAmount, targetChi, deadline, monthlySaving, note, createdAt }]
      settings: {
        plMode: "buy",  // "buy" = Giá mua vào hiện tại | "sell" = Giá bán ra hiện tại
        theme: "light"  // "light" | "dark"
      },
      backupLogs: [],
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
        const parsed = JSON.parse(raw);
        const base = createEmptyState();
        const goldTypes = Array.isArray(parsed.goldTypes) && parsed.goldTypes.length ? parsed.goldTypes : base.goldTypes;
        if (!goldTypes.some(g => g.id === "gt_pnj_24k")) {
          goldTypes.push({ id: "gt_pnj_24k", name: "Vàng PNJ 24K / Nhẫn PNJ", purity: "99.99%", defaultBrand: "PNJ", note: "" });
        }
        return {
          goldTypes,
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          prices: parsed.prices && typeof parsed.prices === "object" ? parsed.prices : {},
          priceHistory: Array.isArray(parsed.priceHistory) ? parsed.priceHistory : [],
          stores: Array.isArray(parsed.stores) ? parsed.stores : [],
          invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
          savings: Array.isArray(parsed.savings) ? parsed.savings : [],
          goals: Array.isArray(parsed.goals) ? parsed.goals : [],
          settings: Object.assign({}, base.settings, parsed.settings || {}),
          backupLogs: Array.isArray(parsed.backupLogs) ? parsed.backupLogs : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : []
        };
      }
    } catch (e) {
      console.warn("Lỗi đọc gold_data:", e);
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
      if (global.GoldUtils) {
        global.GoldUtils.showGoldToast("⚠️ Bộ nhớ trình duyệt gần đầy (có thể do ảnh hóa đơn quá lớn). Hãy sao lưu JSON và xóa bớt ảnh cũ!", "error");
      }
      return false;
    }
  }

  function addAuditLog(state, action, detail) {
    const U = global.GoldUtils;
    state.auditLogs.unshift({
      id: U.genId("log"),
      time: U.nowDisplayDateTime(),
      action,
      detail
    });
    if (state.auditLogs.length > 200) {
      state.auditLogs = state.auditLogs.slice(0, 200);
    }
  }

  // Tính toán tổng hợp danh mục theo từng loại vàng & toàn danh mục
  // Không làm tròn sớm trọng lượng hay tiền
  function computePortfolio(state) {
    const U = global.GoldUtils;
    const plMode = state.settings?.plMode || "buy";
    const byTypeMap = {};

    // Khởi tạo theo goldTypes
    state.goldTypes.forEach(gt => {
      byTypeMap[gt.id] = {
        goldTypeId: gt.id,
        goldTypeName: gt.name,
        purity: gt.purity || "99.99%",
        totalChi: 0,
        totalCapital: 0,
        avgCostPerChi: 0,
        marketPricePerChi: null,
        hasMarketPrice: false,
        currentValue: 0,
        profitLoss: 0,
        profitLossPct: 0,
        txCount: 0,
        lastBuyDate: "",
        lastStore: "",
        brands: new Set()
      };
    });

    // Cộng dồn giao dịch
    state.transactions.forEach(tx => {
      const gtId = tx.goldTypeId || "gt_other";
      if (!byTypeMap[gtId]) {
        byTypeMap[gtId] = {
          goldTypeId: gtId,
          goldTypeName: tx.goldTypeName || "Loại vàng khác",
          purity: tx.purity || "99.99%",
          totalChi: 0,
          totalCapital: 0,
          avgCostPerChi: 0,
          marketPricePerChi: null,
          hasMarketPrice: false,
          currentValue: 0,
          profitLoss: 0,
          profitLossPct: 0,
          txCount: 0,
          lastBuyDate: "",
          lastStore: "",
          brands: new Set()
        };
      }
      const bucket = byTypeMap[gtId];
      const chi = U.toChi(tx.weight, tx.unit);
      const totalPaid = U.safeNum(tx.totalPaid, 0);

      bucket.totalChi += chi;
      bucket.totalCapital += totalPaid;
      bucket.txCount += 1;
      if (tx.brand) bucket.brands.add(tx.brand);
      if (!bucket.lastBuyDate || (tx.date && tx.date >= bucket.lastBuyDate)) {
        bucket.lastBuyDate = tx.date || bucket.lastBuyDate;
        bucket.lastStore = tx.storeName || bucket.lastStore;
      }
    });

    let grandTotalChi = 0;
    let grandTotalCapital = 0;
    let grandCurrentValue = 0;
    let allPriced = true;
    let anyPriced = false;

    const holdings = Object.values(byTypeMap).map(h => {
      h.avgCostPerChi = h.totalChi > 0 ? (h.totalCapital / h.totalChi) : 0;
      const priceObj = state.prices[h.goldTypeId];
      const rawMarketPrice = priceObj
        ? (plMode === "sell" ? U.safeNum(priceObj.sellPricePerChi, 0) : U.safeNum(priceObj.buyPricePerChi, 0))
        : 0;

      if (priceObj && rawMarketPrice > 0) {
        h.marketPricePerChi = rawMarketPrice;
        h.hasMarketPrice = true;
        h.currentValue = h.totalChi * rawMarketPrice;
        h.profitLoss = h.currentValue - h.totalCapital;
        h.profitLossPct = h.totalCapital > 0 ? ((h.profitLoss / h.totalCapital) * 100) : 0;
        if (h.totalChi > 0) anyPriced = true;
      } else {
        h.marketPricePerChi = null;
        h.hasMarketPrice = false;
        h.currentValue = 0;
        h.profitLoss = 0;
        h.profitLossPct = 0;
        if (h.totalChi > 0) allPriced = false;
      }

      grandTotalChi += h.totalChi;
      grandTotalCapital += h.totalCapital;
      grandCurrentValue += h.hasMarketPrice ? h.currentValue : 0;

      return {
        ...h,
        brandsList: Array.from(h.brands)
      };
    });

    const grandProfitLoss = anyPriced ? (grandCurrentValue - grandTotalCapital) : 0;
    const grandProfitLossPct = (anyPriced && grandTotalCapital > 0)
      ? ((grandProfitLoss / grandTotalCapital) * 100)
      : 0;

    return {
      holdings,
      activeHoldings: holdings.filter(h => h.totalChi > 0 || h.txCount > 0),
      grandTotalChi,
      grandTotalCapital,
      grandCurrentValue,
      grandProfitLoss,
      grandProfitLossPct,
      allPriced,
      anyPriced,
      plMode
    };
  }

  // Tạo dữ liệu mẫu DEMO DATA (Đánh dấu isDemo: true để có thể xóa sạch bất cứ lúc nào)
  function seedDemoData(state) {
    const U = global.GoldUtils;
    const demoTxId1 = U.genId("tx_demo");
    const demoTxId2 = U.genId("tx_demo");
    const demoTxId3 = U.genId("tx_demo");

    state.transactions.push(
      {
        id: demoTxId1,
        isDemo: true,
        date: "2026-10-15",
        time: "09:30",
        goldTypeId: "gt_nhan9999",
        goldTypeName: "Nhẫn tròn trơn 9999",
        brand: "DOJI",
        weight: 1,
        unit: "chi",
        purity: "99.99%",
        pricePerChi: 14000000,
        goldAmount: 14000000,
        fee: 0,
        otherCost: 0,
        totalPaid: 14000000,
        storeName: "DOJI (DEMO)",
        storeAddress: "Hà Nội",
        paymentMethod: "Chuyển khoản",
        invoiceCode: "DEMO-HD001",
        note: "DEMO DATA - Lần mua 1"
      },
      {
        id: demoTxId2,
        isDemo: true,
        date: "2026-11-10",
        time: "14:15",
        goldTypeId: "gt_sjc",
        goldTypeName: "Vàng miếng SJC",
        brand: "SJC",
        weight: 2,
        unit: "chi",
        purity: "99.99%",
        pricePerChi: 15000000,
        goldAmount: 30000000,
        fee: 100000,
        otherCost: 0,
        totalPaid: 30100000,
        storeName: "SJC (DEMO)",
        storeAddress: "TP.HCM",
        paymentMethod: "Tiền mặt",
        invoiceCode: "DEMO-HD002",
        note: "DEMO DATA - Lần mua 2"
      },
      {
        id: demoTxId3,
        isDemo: true,
        date: "2026-12-01",
        time: "10:00",
        goldTypeId: "gt_nhan9999",
        goldTypeName: "Nhẫn tròn trơn 9999",
        brand: "Bảo Tín Minh Châu",
        weight: 1,
        unit: "chi",
        purity: "99.99%",
        pricePerChi: 15000000,
        goldAmount: 15000000,
        fee: 0,
        otherCost: 0,
        totalPaid: 15000000,
        storeName: "Bảo Tín Minh Châu (DEMO)",
        storeAddress: "Hà Nội",
        paymentMethod: "Chuyển khoản",
        invoiceCode: "DEMO-HD003",
        note: "DEMO DATA - Ví dụ ngày 01/12/2026"
      }
    );

    const nowStr = U.nowDisplayDateTime();
    state.prices["gt_nhan9999"] = {
      goldTypeId: "gt_nhan9999",
      goldTypeName: "Nhẫn tròn trơn 9999",
      buyPricePerChi: 15300000,
      sellPricePerChi: 15500000,
      unit: "chi",
      updatedAt: nowStr,
      source: "DEMO DATA (Giá minh họa)",
      note: "DEMO DATA",
      isDemo: true
    };
    state.prices["gt_sjc"] = {
      goldTypeId: "gt_sjc",
      goldTypeName: "Vàng miếng SJC",
      buyPricePerChi: 15400000,
      sellPricePerChi: 15700000,
      unit: "chi",
      updatedAt: nowStr,
      source: "DEMO DATA (Giá minh họa)",
      note: "DEMO DATA",
      isDemo: true
    };

    state.goals.push({
      id: U.genId("goal_demo"),
      isDemo: true,
      title: "Mục tiêu tích lũy 10 chỉ vàng (DEMO)",
      targetAmount: 155000000,
      targetChi: 10,
      deadline: "2027-12-31",
      monthlySaving: 10000000,
      note: "DEMO DATA",
      createdAt: U.todayISO()
    });

    state.savings.push({
      id: U.genId("sav_demo"),
      isDemo: true,
      depositDate: "2026-12-02",
      amount: 8000000,
      source: "Lương tháng 11",
      bank: "VietinBank",
      termMonths: 1,
      maturityDate: "2027-01-02",
      interestAmount: 35000,
      status: "Đang gửi",
      note: "DEMO DATA - Quỹ mua vàng"
    });

    addAuditLog(state, "Tạo DEMO DATA", "Đã nạp dữ liệu mẫu để kiểm thử giao diện & công thức.");
    return state;
  }

  function clearDemoData(state) {
    state.transactions = state.transactions.filter(x => !x.isDemo);
    state.goals = state.goals.filter(x => !x.isDemo);
    state.savings = state.savings.filter(x => !x.isDemo);
    state.stores = state.stores.filter(x => !x.isDemo);
    state.invoices = state.invoices.filter(x => !x.isDemo);
    state.priceHistory = state.priceHistory.filter(x => !x.isDemo);
    Object.keys(state.prices).forEach(k => {
      if (state.prices[k]?.isDemo) delete state.prices[k];
    });
    addAuditLog(state, "Xóa DEMO DATA", "Đã xóa toàn bộ dữ liệu mẫu.");
    return state;
  }

  function hasDemoData(state) {
    return (
      state.transactions.some(x => x.isDemo) ||
      state.goals.some(x => x.isDemo) ||
      state.savings.some(x => x.isDemo) ||
      Object.values(state.prices).some(p => p?.isDemo)
    );
  }

  global.GoldStore = {
    createEmptyState,
    getActiveEmpId,
    loadState,
    saveState,
    addAuditLog,
    computePortfolio,
    seedDemoData,
    clearDemoData,
    hasDemoData
  };
})(window);
