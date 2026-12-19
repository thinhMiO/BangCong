// ========================================================
// GOLD CHARTS MODULE (gold-charts.js)
// Minimalist Private Wealth charts from real transaction data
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

    const textColor = isDark ? "#94A3B8" : "#64748B";
    const gridColor = isDark ? "rgba(148, 163, 184, 0.1)" : "#F1F5F9";
    const tooltipBg = isDark ? "#1E293B" : "#0F172A";
    const fontFamily = "'Be Vietnam Pro', -apple-system, sans-serif";
    const series = buildMonthlySeries(state);

    const commonPlugins = {
      legend: {
        labels: {
          color: textColor,
          boxWidth: 10,
          boxHeight: 10,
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
        displayColors: true,
        titleFont: { family: fontFamily, size: 11, weight: "600" },
        bodyFont: { family: fontFamily, size: 11 }
      }
    };

    // 1. Asset Value vs Cost Basis over time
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
              borderColor: "#64748B",
              backgroundColor: "rgba(100, 116, 139, 0.06)",
              borderWidth: 2,
              borderDash: [4, 4],
              pointRadius: 3,
              pointHoverRadius: 5,
              tension: 0.25,
              fill: false
            },
            {
              label: "Giá trị tài sản (₫)",
              data: series.labels.length ? series.cumValArr : [0],
              borderColor: "#B45309",
              backgroundColor: isDark ? "rgba(180, 83, 9, 0.18)" : "rgba(180, 83, 9, 0.08)",
              borderWidth: 2.2,
              pointRadius: 3,
              pointHoverRadius: 5,
              pointBackgroundColor: "#B45309",
              tension: 0.25,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            ...commonPlugins,
            tooltip: {
              ...commonPlugins.tooltip,
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw || 0).toLocaleString("vi-VN")} ₫`
              }
            }
          },
          scales: {
            x: {
              ticks: { color: textColor, font: { family: fontFamily, size: 11 } },
              grid: { display: false },
              border: { display: false }
            },
            y: {
              ticks: {
                color: textColor,
                font: { family: fontFamily, size: 11 },
                callback: v => Number(v).toLocaleString("vi-VN")
              },
              grid: { color: gridColor },
              border: { display: false }
            }
          }
        }
      });
    }

    // 2. Gold Allocation Doughnut
    const ctxAlloc = document.getElementById("goldChartAllocation");
    if (ctxAlloc) {
      destroyChart("goldChartAllocation");
      const active = portfolio.activeHoldings.filter(h => h.totalChi > 0);
      const labels = active.length ? active.map(h => h.goldTypeName) : ["Chưa có vàng"];
      const values = active.length ? active.map(h => Number(h.totalChi.toFixed(4))) : [1];
      const colors = active.length
        ? ["#B45309", "#D97706", "#334155", "#0F766E", "#64748B", "#92400E"]
        : [isDark ? "#334155" : "#E2E8F0"];

      chartInstances["goldChartAllocation"] = new global.Chart(ctxAlloc, {
        type: "doughnut",
        data: {
          labels,
          datasets: [{
            data: values,
            backgroundColor: colors,
            borderColor: isDark ? "#111827" : "#FFFFFF",
            borderWidth: 2
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "66%",
          plugins: {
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
            },
            tooltip: {
              ...commonPlugins.tooltip,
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

    // 3. Monthly Quantity (Reports page)
    const ctxQty = document.getElementById("goldChartMonthlyQty");
    if (ctxQty) {
      destroyChart("goldChartMonthlyQty");
      chartInstances["goldChartMonthlyQty"] = new global.Chart(ctxQty, {
        type: "bar",
        data: {
          labels: series.labels.length ? series.labels : ["Chưa có dữ liệu"],
          datasets: [
            {
              label: "Mua trong tháng (chỉ)",
              data: series.labels.length ? series.monthlyChi : [0],
              backgroundColor: "#D97706",
              borderRadius: 5,
              maxBarThickness: 32
            },
            {
              label: "Tích lũy (chỉ)",
              data: series.labels.length ? series.cumChiArr : [0],
              type: "line",
              borderColor: "#334155",
              borderWidth: 2,
              pointRadius: 3,
              tension: 0.25
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: commonPlugins,
          scales: {
            x: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { display: false }, border: { display: false } },
            y: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { color: gridColor }, border: { display: false } }
          }
        }
      });
    }

    // 4. Monthly Profit/Loss (Reports page)
    const ctxPL = document.getElementById("goldChartMonthlyPL");
    if (ctxPL) {
      destroyChart("goldChartMonthlyPL");
      chartInstances["goldChartMonthlyPL"] = new global.Chart(ctxPL, {
        type: "bar",
        data: {
          labels: series.labels.length ? series.labels : ["Chưa có dữ liệu"],
          datasets: [
            {
              label: "Lãi / Lỗ ước tính (₫)",
              data: series.labels.length ? series.monthlyPL : [0],
              backgroundColor: series.monthlyPL.map(v => (v >= 0 ? "#059669" : "#DC2626")),
              borderRadius: 5,
              maxBarThickness: 32
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            ...commonPlugins,
            tooltip: {
              ...commonPlugins.tooltip,
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw || 0).toLocaleString("vi-VN")} ₫`
              }
            }
          },
          scales: {
            x: { ticks: { color: textColor, font: { family: fontFamily, size: 11 } }, grid: { display: false }, border: { display: false } },
            y: {
              ticks: {
                color: textColor,
                font: { family: fontFamily, size: 11 },
                callback: v => Number(v).toLocaleString("vi-VN")
              },
              grid: { color: gridColor },
              border: { display: false }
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
