// ========================================================
// PERSONAL FINANCE CHARTS (finance-charts.js)
// Minimalist Fintech charts from real transaction data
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
    const textColor = isDark ? "#94A3B8" : "#64748B";
    const gridColor = isDark ? "rgba(148,163,184,0.1)" : "#F1F5F9";
    const tooltipBg = isDark ? "#1E293B" : "#0F172A";
    const fontFamily = "'Be Vietnam Pro', -apple-system, sans-serif";

    const commonPlugins = {
      legend: {
        labels: {
          color: textColor,
          boxWidth: 9,
          boxHeight: 9,
          usePointStyle: true,
          pointStyle: "circle",
          font: { family: fontFamily, size: 11, weight: "500" }
        }
      },
      tooltip: {
        backgroundColor: tooltipBg,
        titleColor: "#F8FAFC",
        bodyColor: "#E2E8F0",
        padding: 10,
        cornerRadius: 8,
        titleFont: { family: fontFamily, size: 11, weight: "600" },
        bodyFont: { family: fontFamily, size: 11 },
        callbacks: {
          label: (ctx) => `${ctx.dataset.label || ctx.label}: ${Number(ctx.raw || 0).toLocaleString("vi-VN")} ₫`
        }
      }
    };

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

    // 1. Income vs Expense by month
    const c1 = document.getElementById("finChartIncomeExpense");
    if (c1) {
      destroy("finChartIncomeExpense");
      instances["finChartIncomeExpense"] = new global.Chart(c1, {
        type: "bar",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [
            { label: "Thu nhập", data: months.length ? incByM : [0], backgroundColor: "#0F766E", borderRadius: 5, maxBarThickness: 28 },
            { label: "Chi tiêu", data: months.length ? expByM : [0], backgroundColor: "#DC2626", borderRadius: 5, maxBarThickness: 28 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: commonPlugins,
          scales: {
            x: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { display: false }, border: { display: false } },
            y: {
              ticks: { color: textColor, font: { family: fontFamily, size: 11 }, callback: v => Number(v).toLocaleString("vi-VN") },
              grid: { color: gridColor },
              border: { display: false }
            }
          }
        }
      });
    }

    // 2. Expense by Category Group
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
            backgroundColor: keys.length ? ["#0F766E", "#1D4ED8", "#B45309", "#DC2626", "#475569"] : [isDark ? "#334155" : "#E2E8F0"],
            borderColor: isDark ? "#111827" : "#FFFFFF",
            borderWidth: 2
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "66%",
          plugins: {
            ...commonPlugins,
            legend: {
              position: "bottom",
              labels: {
                color: textColor,
                boxWidth: 9,
                boxHeight: 9,
                usePointStyle: true,
                pointStyle: "circle",
                font: { family: fontFamily, size: 11 }
              }
            }
          }
        }
      });
    }

    // 3. Balance trend
    const c3 = document.getElementById("finChartBalanceTrend");
    if (c3) {
      destroy("finChartBalanceTrend");
      instances["finChartBalanceTrend"] = new global.Chart(c3, {
        type: "line",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [{
            label: "Số dư tích lũy",
            data: months.length ? balTrend : [0],
            borderColor: "#0F766E",
            backgroundColor: isDark ? "rgba(15,118,110,0.18)" : "rgba(15,118,110,0.08)",
            borderWidth: 2,
            fill: true,
            tension: 0.25
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: commonPlugins,
          scales: {
            x: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { display: false }, border: { display: false } },
            y: {
              ticks: { color: textColor, font: { family: fontFamily, size: 11 }, callback: v => Number(v).toLocaleString("vi-VN") },
              grid: { color: gridColor },
              border: { display: false }
            }
          }
        }
      });
    }

    // 4. Monthly Saving
    const c4 = document.getElementById("finChartMonthlySaving");
    if (c4) {
      destroy("finChartMonthlySaving");
      instances["finChartMonthlySaving"] = new global.Chart(c4, {
        type: "bar",
        data: {
          labels: months.length ? months : ["Chưa có dữ liệu"],
          datasets: [{
            label: "Tiết kiệm & Quỹ vàng",
            data: months.length ? savByM : [0],
            backgroundColor: "#B45309",
            borderRadius: 5,
            maxBarThickness: 28
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: commonPlugins,
          scales: {
            x: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { display: false }, border: { display: false } },
            y: {
              ticks: { color: textColor, font: { family: fontFamily, size: 11 }, callback: v => Number(v).toLocaleString("vi-VN") },
              grid: { color: gridColor },
              border: { display: false }
            }
          }
        }
      });
    }

    // 5. Income Allocation
    const c5 = document.getElementById("finChartIncomeAlloc");
    if (c5) {
      destroy("finChartIncomeAlloc");
      const mInc = state.incomes.filter(i => !filterYM || (i.date || "").startsWith(filterYM)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mExp = state.expenses.filter(e => !filterYM || (e.date || "").startsWith(filterYM)).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const mSav = state.fundOps.filter(o => o.type === "in" && (!filterYM || (o.date || "").startsWith(filterYM))).reduce((s, x) => s + U.safeNum(x.amount), 0);
      const remain = Math.max(0, mInc - mExp - mSav);
      const hasAny = mInc > 0 || mExp > 0 || mSav > 0;

      instances["finChartIncomeAlloc"] = new global.Chart(c5, {
        type: "doughnut",
        data: {
          labels: hasAny ? ["Chi tiêu", "Nạp quỹ / Tiết kiệm", "Còn lại"] : ["Chưa có dữ liệu"],
          datasets: [{
            data: hasAny ? [Math.round(mExp), Math.round(mSav), Math.round(remain)] : [1],
            backgroundColor: hasAny ? ["#DC2626", "#B45309", "#0F766E"] : [isDark ? "#334155" : "#E2E8F0"],
            borderColor: isDark ? "#111827" : "#FFFFFF",
            borderWidth: 2
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "66%",
          plugins: {
            ...commonPlugins,
            legend: { position: "bottom", labels: { color: textColor, boxWidth: 9, usePointStyle: true, font: { family: fontFamily, size: 11 } } }
          }
        }
      });
    }
  }

  global.FinanceCharts = { renderAllCharts, destroy };
})(window);
