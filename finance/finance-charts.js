// ========================================================
// PERSONAL FINANCE CHARTS (finance-charts.js)
// Biểu đồ Chart.js tính hoàn toàn từ dữ liệu giao dịch thật
// ========================================================

(function (global) {
  "use strict";

  const instances = {};

  function destroy(id) {
    if (instances[id]) {
      instances[id].destroy();
      delete instances[id];
    }
  }

  function renderAllCharts(state, filterYM, isDark = false) {
    if (typeof global.Chart === "undefined") return;
    const U = global.FinanceUtils;
    const textColor = isDark ? "#e2e8f0" : "#334155";
    const gridColor = isDark ? "rgba(148,163,184,0.15)" : "rgba(15,23,42,0.08)";

    // Gom nhóm thu / chi / tiết kiệm theo tháng (YYYY-MM)
    const monthSet = new Set();
    state.incomes.forEach(i => { if (i.date) monthSet.add(i.date.slice(0, 7)); });
    state.expenses.forEach(e => { if (e.date) monthSet.add(e.date.slice(0, 7)); });
    state.fundOps.forEach(o => { if (o.date) monthSet.add(o.date.slice(0, 7)); });
    const months = Array.from(monthSet).sort();

    const incByM = [], expByM = [], balTrend = [], savByM = [];
    let runningNet = state.accounts.reduce((s, a) => s + U.safeNum(a.initialBalance), 0);

    months.forEach(ym => {
      const mInc = state.incomes.filter(i => (i.date || "").startsWith(ym)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mExp = state.expenses.filter(e => (e.date || "").startsWith(ym)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mSav = state.fundOps
        .filter(o => (o.fundId === "fund_saving" || o.fundId === "fund_gold") && (o.date || "").startsWith(ym))
        .reduce((s, x) => s + (x.type === "in" ? U.safeNum(x.amount) : -U.safeNum(x.amount)), 0);

      runningNet += (mInc - mExp);
      incByM.push(Math.round(mInc));
      expByM.push(Math.round(mExp));
      balTrend.push(Math.round(runningNet));
      savByM.push(Math.round(mSav));
    });

    // 1. Thu nhập & Chi tiêu theo tháng
    const c1 = document.getElementById("finChartIncomeExpense");
    if (c1) {
      destroy("finChartIncomeExpense");
      instances["finChartIncomeExpense"] = new global.Chart(c1, {
        type: "bar",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [
            { label: "Thu nhập (₫)", data: months.length ? incByM : [0], backgroundColor: "#10b981", borderRadius: 5 },
            { label: "Chi tiêu (₫)", data: months.length ? expByM : [0], backgroundColor: "#f43f5e", borderRadius: 5 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { ticks: { color: textColor, callback: v => Number(v).toLocaleString("vi-VN") }, grid: { color: gridColor } }
          }
        }
      });
    }

    // 2. Chi tiêu theo nhóm danh mục (tháng đang lọc)
    const c2 = document.getElementById("finChartExpenseCat");
    if (c2) {
      destroy("finChartExpenseCat");
      const groupMap = {};
      state.expenses
        .filter(e => !filterYM || (e.date || "").startsWith(filterYM))
        .forEach(e => {
          const g = e.group || U.getGroupForCategory(e.category);
          groupMap[g] = (groupMap[g] || 0) + U.safeNum(e.amount);
        });
      const keys = Object.keys(groupMap);
      const vals = keys.map(k => Math.round(groupMap[k]));
      instances["finChartExpenseCat"] = new global.Chart(c2, {
        type: "doughnut",
        data: {
          labels: keys.length ? keys : ["Chưa có chi tiêu"],
          datasets: [{
            data: keys.length ? vals : [1],
            backgroundColor: keys.length ? ["#3b82f6", "#f59e0b", "#8b5cf6", "#f43f5e", "#10b981"] : ["#cbd5e1"]
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { color: textColor } } }
        }
      });
    }

    // 3. Biến động số dư theo tháng
    const c3 = document.getElementById("finChartBalanceTrend");
    if (c3) {
      destroy("finChartBalanceTrend");
      instances["finChartBalanceTrend"] = new global.Chart(c3, {
        type: "line",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [{
            label: "Số dư tích lũy (₫)",
            data: months.length ? balTrend : [0],
            borderColor: "#2563eb",
            backgroundColor: "rgba(37,99,235,0.14)",
            fill: true,
            tension: 0.3
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { ticks: { color: textColor, callback: v => Number(v).toLocaleString("vi-VN") }, grid: { color: gridColor } }
          }
        }
      });
    }

    // 4. Tiết kiệm & Quỹ vàng theo tháng
    const c4 = document.getElementById("finChartMonthlySaving");
    if (c4) {
      destroy("finChartMonthlySaving");
      instances["finChartMonthlySaving"] = new global.Chart(c4, {
        type: "bar",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [{
            label: "Tiết kiệm & Quỹ vàng ròng/tháng (₫)",
            data: months.length ? savByM : [0],
            backgroundColor: "#f59e0b",
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { ticks: { color: textColor, callback: v => Number(v).toLocaleString("vi-VN") }, grid: { color: gridColor } }
          }
        }
      });
    }

    // 5. Tỷ lệ phân bổ thu nhập (tháng đang lọc)
    const c5 = document.getElementById("finChartIncomeAlloc");
    if (c5) {
      destroy("finChartIncomeAlloc");
      const mInc = state.incomes.filter(i => !filterYM || (i.date || "").startsWith(filterYM)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mExp = state.expenses.filter(e => !filterYM || (e.date || "").startsWith(filterYM)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mSav = state.fundOps.filter(o => o.type === "in" && (!filterYM || (o.date || "").startsWith(filterYM))).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const remain = Math.max(0, mInc - mExp - mSav);
      const hasAny = mInc > 0 || mExp > 0 || mSav > 0;

      instances["finChartIncomeAlloc"] = new global.Chart(c5, {
        type: "pie",
        data: {
          labels: hasAny ? ["Chi tiêu", "Nạp quỹ / Tiết kiệm", "Còn lại chưa phân bổ"] : ["Chưa có dữ liệu"],
          datasets: [{
            data: hasAny ? [Math.round(mExp), Math.round(mSav), Math.round(remain)] : [1],
            backgroundColor: hasAny ? ["#f43f5e", "#f59e0b", "#10b981"] : ["#cbd5e1"]
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { color: textColor } } }
        }
      });
    }
  }

  global.FinanceCharts = { renderAllCharts, destroy };
})(window);
