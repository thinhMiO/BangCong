// ========================================================
// GOLD CHARTS MODULE (gold-charts.js)
// Biểu đồ Chart.js từ dữ liệu thật (không dùng số liệu giả)
// ========================================================

(function (global) {
  "use strict";

  const chartInstances = {};

  function destroyChart(id) {
    if (chartInstances[id]) {
      chartInstances[id].destroy();
      delete chartInstances[id];
    }
  }

  function buildMonthlySeries(state) {
    const U = global.GoldUtils;
    const plMode = state.settings?.plMode || "buy";
    const sorted = [...state.transactions].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const monthBuckets = {};

    sorted.forEach(tx => {
      const ym = (tx.date || "").slice(0, 7) || "Khác";
      if (!monthBuckets[ym]) {
        monthBuckets[ym] = { chi: 0, capital: 0, valueAtCurrentPrice: 0 };
      }
      const chi = U.toChi(tx.weight, tx.unit);
      const paid = U.safeNum(tx.totalPaid, 0);
      monthBuckets[ym].chi += chi;
      monthBuckets[ym].capital += paid;

      const priceObj = state.prices[tx.goldTypeId];
      const mktPrice = priceObj
        ? (plMode === "sell" ? U.safeNum(priceObj.sellPricePerChi, 0) : U.safeNum(priceObj.buyPricePerChi, 0))
        : 0;
      monthBuckets[ym].valueAtCurrentPrice += mktPrice > 0 ? (chi * mktPrice) : paid;
    });

    const labels = Object.keys(monthBuckets).sort();
    let cumChi = 0;
    let cumCap = 0;
    let cumVal = 0;

    const monthlyChi = [];
    const cumChiArr = [];
    const cumCapArr = [];
    const cumValArr = [];
    const monthlyPL = [];

    labels.forEach(ym => {
      const b = monthBuckets[ym];
      cumChi += b.chi;
      cumCap += b.capital;
      cumVal += b.valueAtCurrentPrice;

      monthlyChi.push(Number(b.chi.toFixed(4)));
      cumChiArr.push(Number(cumChi.toFixed(4)));
      cumCapArr.push(Math.round(cumCap));
      cumValArr.push(Math.round(cumVal));
      monthlyPL.push(Math.round(b.valueAtCurrentPrice - b.capital));
    });

    return { labels, monthlyChi, cumChiArr, cumCapArr, cumValArr, monthlyPL };
  }

  function renderAllCharts(state, portfolio, isDark = false) {
    if (typeof global.Chart === "undefined") return;

    const textColor = isDark ? "#e2e8f0" : "#334155";
    const gridColor = isDark ? "rgba(148, 163, 184, 0.15)" : "rgba(15, 23, 42, 0.08)";
    const series = buildMonthlySeries(state);

    // 1. Biểu đồ Tài sản (Vốn vs Giá trị hiện tại theo thời gian - trên Dashboard)
    const ctxAsset = document.getElementById("goldChartAssetOverview");
    if (ctxAsset) {
      destroyChart("goldChartAssetOverview");
      chartInstances["goldChartAssetOverview"] = new global.Chart(ctxAsset, {
        type: "line",
        data: {
          labels: series.labels.length ? series.labels : ["Chưa có dữ liệu"],
          datasets: [
            {
              label: "Tổng vốn lũy kế (₫)",
              data: series.labels.length ? series.cumCapArr : [0],
              borderColor: "#64748b",
              backgroundColor: "rgba(100, 116, 139, 0.12)",
              tension: 0.3,
              fill: true
            },
            {
              label: "Giá trị tài sản (₫)",
              data: series.labels.length ? series.cumValArr : [0],
              borderColor: "#d97706",
              backgroundColor: "rgba(217, 119, 6, 0.18)",
              tension: 0.3,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: {
              ticks: {
                color: textColor,
                callback: v => Number(v).toLocaleString("vi-VN")
              },
              grid: { color: gridColor }
            }
          }
        }
      });
    }

    // 2. Biểu đồ Phân bổ vàng (Doughnut)
    const ctxAlloc = document.getElementById("goldChartAllocation");
    if (ctxAlloc) {
      destroyChart("goldChartAllocation");
      const active = portfolio.activeHoldings.filter(h => h.totalChi > 0);
      const labels = active.length ? active.map(h => h.goldTypeName) : ["Chưa có vàng"];
      const values = active.length ? active.map(h => Number(h.totalChi.toFixed(4))) : [1];
      const colors = active.length
        ? ["#f59e0b", "#d97706", "#b45309", "#fbbf24", "#78350f", "#0ea5e9"]
        : ["#cbd5e1"];

      chartInstances["goldChartAllocation"] = new global.Chart(ctxAlloc, {
        type: "doughnut",
        data: {
          labels,
          datasets: [{ data: values, backgroundColor: colors, borderWidth: 1 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { color: textColor } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  if (!active.length) return "Chưa có dữ liệu";
                  const total = active.reduce((s, x) => s + x.totalChi, 0);
                  const pct = total > 0 ? ((ctx.raw / total) * 100).toFixed(1) : "0";
                  return `${ctx.label}: ${ctx.raw} chỉ (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    // 3. Biểu đồ Số lượng vàng theo tháng (Reports page)
    const ctxQty = document.getElementById("goldChartMonthlyQty");
    if (ctxQty) {
      destroyChart("goldChartMonthlyQty");
      chartInstances["goldChartMonthlyQty"] = new global.Chart(ctxQty, {
        type: "bar",
        data: {
          labels: series.labels.length ? series.labels : ["Chưa có dữ liệu"],
          datasets: [
            {
              label: "Số lượng mua trong tháng (chỉ)",
              data: series.labels.length ? series.monthlyChi : [0],
              backgroundColor: "#f59e0b",
              borderRadius: 6
            },
            {
              label: "Tổng vàng tích lũy (chỉ)",
              data: series.labels.length ? series.cumChiArr : [0],
              type: "line",
              borderColor: "#b45309",
              tension: 0.3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { ticks: { color: textColor }, grid: { color: gridColor } }
          }
        }
      });
    }

    // 4. Biểu đồ Lãi / Lỗ theo tháng (Reports page)
    const ctxPL = document.getElementById("goldChartMonthlyPL");
    if (ctxPL) {
      destroyChart("goldChartMonthlyPL");
      chartInstances["goldChartMonthlyPL"] = new global.Chart(ctxPL, {
        type: "bar",
        data: {
          labels: series.labels.length ? series.labels : ["Chưa có dữ liệu"],
          datasets: [
            {
              label: "Lãi / Lỗ ước tính theo tháng (₫)",
              data: series.labels.length ? series.monthlyPL : [0],
              backgroundColor: series.monthlyPL.map(v => (v >= 0 ? "#10b981" : "#ef4444")),
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: textColor } } },
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: {
              ticks: {
                color: textColor,
                callback: v => Number(v).toLocaleString("vi-VN")
              },
              grid: { color: gridColor }
            }
          }
        }
      });
    }
  }

  global.GoldCharts = {
    renderAllCharts,
    destroyChart
  };
})(window);
