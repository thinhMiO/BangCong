// ========================================================
// PERSONAL GOLD MANAGEMENT APP (gold-app.js)
// 10 trang chức năng: Tổng quan, Danh mục vàng, Lịch sử mua,
// Giá vàng, Kế hoạch mua, Tiết kiệm, Báo cáo, Hóa đơn, Cài đặt, Sao lưu
// Responsive: Desktop Sidebar + Mobile Bottom Nav + Dark/Light Mode
// ========================================================

(function (global) {
  "use strict";

  const MENU_ITEMS = [
    { id: "overview", label: "Tổng quan", icon: "fa-gauge-high" },
    { id: "portfolio", label: "Danh mục vàng", icon: "fa-layer-group" },
    { id: "transactions", label: "Lịch sử mua", icon: "fa-receipt" },
    { id: "prices", label: "Giá vàng", icon: "fa-coins" },
    { id: "goals", label: "Kế hoạch mua", icon: "fa-bullseye" },
    { id: "savings", label: "Tiết kiệm", icon: "fa-piggy-bank" },
    { id: "reports", label: "Báo cáo", icon: "fa-chart-column" },
    { id: "invoices", label: "Hóa đơn", icon: "fa-file-invoice" },
    { id: "settings", label: "Cài đặt", icon: "fa-gear" },
    { id: "backup", label: "Sao lưu dữ liệu", icon: "fa-database" }
  ];

  const MOBILE_PRIMARY_IDS = ["overview", "transactions", "prices", "savings"];

  let activePage = "overview";
  let state = null;
  let txFilter = {
    search: "",
    fromDate: "",
    toDate: "",
    goldTypeId: "",
    brand: "",
    storeName: "",
    sortBy: "date_desc",
    page: 1,
    pageSize: 10
  };
  let reportFilter = {
    period: "all", // day | week | month | quarter | year | custom | all
    fromDate: "",
    toDate: ""
  };
  let invoiceFilter = {
    search: "",
    date: "",
    store: ""
  };
  let editingTxId = null;
  let pendingUploadedFiles = [];
  let liveFeedCache = null;
  let isFetchingLivePrices = false;

  function U() { return global.GoldUtils; }
  function S() { return global.GoldStore; }
  function C() { return global.GoldCharts; }

  function getContainer() {
    return document.getElementById("viewGold");
  }

  function refreshState() {
    state = S().loadState(S().getActiveEmpId());
  }

  function persistAndRender(auditAction, auditDetail) {
    if (auditAction) {
      S().addAuditLog(state, auditAction, auditDetail || "");
    }
    S().saveState(state, S().getActiveEmpId());
    render();
  }

  async function fetchLiveGoldPrices(silent = false, skipRender = false) {
    if (isFetchingLivePrices) return;
    isFetchingLivePrices = true;
    try {
      const resp = await fetch("https://www.vang.today/api/prices", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (!data || !data.success || !data.prices) {
        throw new Error("Dữ liệu API không hợp lệ");
      }

      liveFeedCache = data;
      const p = data.prices;
      const apiTime = `${data.time || ""} ${U().formatDateVN(data.date || U().todayISO())}`.trim();

      // Quy đổi từ giá/lượng (10 chỉ) sang giá/chỉ
      const sjcBar = p.SJL1L10 || p.VNGSJC;
      const sjcRing = p.SJ9999;
      const dojiHN = p.DOHNL || p.DOHCML;
      const dojiRing = p.DOJINHTV;
      const pnj24k = p.PQHN24NTT;
      const pnjBar = p.PQHNVM;

      const applyPrice = (gtId, gtName, srcObj, sourceLabel) => {
        if (!srcObj || !srcObj.buy || !srcObj.sell) return;
        const buyChi = Math.round(U().safeNum(srcObj.buy, 0) / 10);
        const sellChi = Math.round(U().safeNum(srcObj.sell, 0) / 10);
        const rec = {
          goldTypeId: gtId,
          goldTypeName: gtName,
          buyPricePerChi: buyChi,
          sellPricePerChi: sellChi,
          unit: "chi",
          updatedAt: apiTime,
          source: sourceLabel,
          note: `Tự động từ ${srcObj.name} (${U().formatVND(srcObj.buy)} / ${U().formatVND(srcObj.sell)} mỗi lượng)`,
          isDemo: false
        };
        state.prices[gtId] = rec;
        state.priceHistory.unshift(Object.assign({ id: U().genId("ph") }, rec));
      };

      if (sjcBar) applyPrice("gt_sjc", "Vàng miếng SJC", sjcBar, "SJC Trực tiếp (Hải Phòng/Toàn quốc)");
      else if (dojiHN) applyPrice("gt_sjc", "Vàng miếng SJC", dojiHN, "DOJI Miền Bắc / Hải Phòng");

      if (dojiRing) applyPrice("gt_nhan9999", "Nhẫn tròn trơn 9999", dojiRing, "DOJI Hưng Thịnh Vượng (Hải Phòng/Miền Bắc)");
      else if (sjcRing) applyPrice("gt_nhan9999", "Nhẫn tròn trơn 9999", sjcRing, "SJC Nhẫn 9999");

      if (sjcRing) applyPrice("gt_24k", "Vàng 24K (999.9)", sjcRing, "SJC 9999");
      if (pnj24k || pnjBar) applyPrice("gt_pnj_24k", "Vàng PNJ 24K / Nhẫn PNJ", pnj24k || pnjBar, "PNJ Trực tiếp");

      if (state.priceHistory.length > 100) {
        state.priceHistory = state.priceHistory.slice(0, 100);
      }

      if (skipRender) {
        S().addAuditLog(state, "Đồng bộ giá vàng trực tiếp", `SJC & DOJI (${apiTime})`);
        S().saveState(state, S().getActiveEmpId());
      } else {
        persistAndRender("Đồng bộ giá vàng trực tiếp", `SJC & DOJI (${apiTime})`);
      }
      if (!silent) {
        U().showGoldToast(`Đã cập nhật giá SJC & DOJI trực tiếp (${apiTime}).`);
      }
    } catch (err) {
      if (!silent) {
        U().showGoldToast("Không thể tải giá vàng trực tiếp: " + err.message, "error");
      }
    } finally {
      isFetchingLivePrices = false;
    }
  }

  function getCurrentEmployeeLabel() {
    const emp = (global.employeesList || []).find(e => e.id === S().getActiveEmpId());
    return emp ? `${emp.name} (MST: ${emp.cardId || "---"})` : "Cá nhân";
  }

  function getDueAlerts(st) {
    const alerts = [];
    const today = U().todayISO();
    (st.goals || []).forEach(g => {
      if (g.deadline) {
        const diff = U().daysBetween(today, g.deadline);
        if (diff !== null && diff >= 0 && diff <= 30) {
          alerts.push(`Mục tiêu "${g.title}" sắp đến hạn (${U().formatDateVN(g.deadline)}, còn ${diff} ngày).`);
        }
      }
    });
    (st.savings || []).forEach(sv => {
      if (sv.maturityDate && sv.status !== "Đã tất toán") {
        const diff = U().daysBetween(today, sv.maturityDate);
        if (diff !== null && diff >= 0 && diff <= 14) {
          alerts.push(`Khoản tiết kiệm ${U().formatVND(sv.amount)} tại ${sv.bank || "Ngân hàng"} sắp đáo hạn (${U().formatDateVN(sv.maturityDate)}, còn ${diff} ngày).`);
        }
      }
    });
    return alerts;
  }

  function render() {
    const root = getContainer();
    if (!root) return;
    if (!state) refreshState();

    const isDark = state.settings?.theme === "dark";
    const portfolio = S().computePortfolio(state);
    const alerts = getDueAlerts(state);
    const hasDemo = S().hasDemoData(state);

    const themeShell = isDark
      ? "bg-[#0B1120] text-slate-100 border-slate-800"
      : "bg-[#F8FAFC] text-[#0F172A] border-[#E2E8F0]";
    const cardCls = isDark
      ? "bg-[#111827] border-slate-800 text-slate-100"
      : "bg-white border-[#E2E8F0] text-[#0F172A]";
    const mutedCls = isDark ? "text-slate-400" : "text-[#64748B]";
    const inputCls = isDark
      ? "bg-[#0B1120] border-slate-700 text-slate-100 placeholder-slate-500 focus:border-amber-600 outline-none"
      : "bg-white border-[#CBD5E1] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#B45309] outline-none";

    root.innerHTML = `
      <div class="${isDark ? "dark" : ""} rounded-xl border ${themeShell} overflow-hidden pb-16 lg:pb-0 transition-colors">
        <!-- PRIVATE WEALTH HEADER -->
        <div class="px-5 py-4 border-b ${isDark ? "border-slate-800 bg-[#111827]" : "border-[#E2E8F0] bg-white"} flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-lg ${isDark ? "bg-amber-950/80 text-amber-400 border border-amber-800/60" : "bg-amber-50 text-[#B45309] border border-amber-200"} flex items-center justify-center">
              <i class="fa-solid fa-coins text-sm"></i>
            </div>
            <div>
              <h2 class="font-bold text-base tracking-tight flex flex-wrap items-center gap-2">
                <span>Danh mục tài sản vàng</span>
                <span class="text-[11px] font-medium px-2 py-0.5 rounded-md ${isDark ? "bg-slate-800 text-slate-300 border border-slate-700" : "bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0]"}">${U().escapeHtml(getCurrentEmployeeLabel())}</span>
              </h2>
              <p class="text-xs ${mutedCls} mt-0.5">Định giá theo: <span class="font-medium ${isDark ? "text-slate-200" : "text-[#334155]"}">${portfolio.plMode === "sell" ? "Giá bán ra hiện tại" : "Giá mua vào hiện tại"}</span></p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${hasDemo ? `
              <button type="button" data-gold-action="clear-demo" class="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-medium inline-flex items-center gap-1.5 transition">
                <i class="fa-regular fa-trash-can text-[11px]"></i> Xóa dữ liệu demo
              </button>
            ` : `
              <button type="button" data-gold-action="seed-demo" class="px-3 py-1.5 rounded-lg border ${isDark ? "border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300" : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#475569]"} text-xs font-medium inline-flex items-center gap-1.5 transition">
                <i class="fa-solid fa-flask text-[11px]"></i> Dữ liệu mẫu
              </button>
            `}
            <button type="button" data-gold-action="toggle-theme" class="px-2.5 py-1.5 rounded-lg border ${isDark ? "border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200" : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#475569]"} text-xs font-medium inline-flex items-center gap-1.5 transition">
              <i class="fa-regular ${isDark ? "fa-sun" : "fa-moon"}"></i> ${isDark ? "Sáng" : "Tối"}
            </button>
            <button type="button" data-gold-action="open-add-tx" class="px-3.5 py-1.5 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition">
              <i class="fa-solid fa-plus text-[10px]"></i> Thêm giao dịch
            </button>
          </div>
        </div>

        ${alerts.length ? `
          <div class="px-5 py-2.5 ${isDark ? "bg-amber-950/40 border-slate-800 text-amber-300" : "bg-[#FEFCE8] border-amber-200/80 text-[#854D0E]"} border-b text-xs space-y-1">
            ${alerts.map(a => `<div class="font-medium flex items-center gap-2"><i class="fa-regular fa-bell text-[#B45309]"></i><span>${U().escapeHtml(a)}</span></div>`).join("")}
          </div>
        ` : ""}

        <div class="flex flex-col lg:flex-row min-h-[640px]">
          <!-- DESKTOP SIDEBAR (220px clean rail) -->
          <aside class="hidden lg:flex lg:w-[220px] shrink-0 flex-col border-r ${isDark ? "border-slate-800 bg-[#0B1120]" : "border-[#E2E8F0] bg-transparent"} p-3 gap-0.5">
            ${MENU_ITEMS.map(m => {
              const active = activePage === m.id;
              return `
                <button type="button" data-gold-nav="${m.id}"
                  class="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2.5 transition ${active
                    ? (isDark ? "bg-amber-950/60 text-amber-400 font-semibold" : "bg-amber-50 text-[#B45309] font-semibold")
                    : (isDark ? "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 font-medium" : "text-[#475569] hover:bg-white hover:text-[#0F172A] font-medium")}">
                  <i class="fa-solid ${m.icon} w-4 text-center text-xs ${active ? "" : "opacity-70"}"></i>
                  <span>${m.label}</span>
                </button>
              `;
            }).join("")}
          </aside>

          <!-- MOBILE HORIZONTAL MENU STRIP -->
          <div class="lg:hidden flex overflow-x-auto gap-1.5 px-3 py-2.5 border-b ${isDark ? "border-slate-800 bg-[#111827]" : "border-[#E2E8F0] bg-white"} scrollbar-none">
            ${MENU_ITEMS.map(m => {
              const active = activePage === m.id;
              return `
                <button type="button" data-gold-nav="${m.id}"
                  class="shrink-0 px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition ${active
                    ? (isDark ? "bg-amber-950/70 text-amber-400 font-semibold border border-amber-800" : "bg-amber-50 text-[#B45309] font-semibold border border-amber-200")
                    : (isDark ? "text-slate-400 hover:text-slate-200 font-medium" : "text-[#64748B] hover:text-[#0F172A] font-medium")}">
                  <i class="fa-solid ${m.icon} text-[11px]"></i> ${m.label}
                </button>
              `;
            }).join("")}
          </div>

          <!-- MAIN CONTENT -->
          <section class="flex-1 p-4 sm:p-6 overflow-x-hidden">
            ${renderPageContent(portfolio, cardCls, mutedCls, inputCls, isDark)}
          </section>
        </div>

        <!-- MOBILE BOTTOM NAVIGATION -->
        <nav class="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t ${isDark ? "bg-[#0B1120] border-slate-800" : "bg-white border-[#E2E8F0]"} flex justify-around py-1.5 no-print">
          ${MOBILE_PRIMARY_IDS.map(id => {
            const item = MENU_ITEMS.find(m => m.id === id);
            const active = activePage === id;
            return `
              <button type="button" data-gold-nav="${id}" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${active ? "text-[#B45309] font-semibold" : mutedCls}">
                <i class="fa-solid ${item.icon} text-sm"></i>
                <span>${item.label}</span>
              </button>
            `;
          }).join("")}
          <button type="button" data-gold-action="open-add-tx" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-[#B45309]">
            <i class="fa-solid fa-circle-plus text-sm"></i>
            <span>Mua mới</span>
          </button>
        </nav>
      </div>

      ${renderModals(cardCls, mutedCls, inputCls, isDark)}
    `;

    bindEvents();
    if (activePage === "overview" || activePage === "reports") {
      setTimeout(() => C().renderAllCharts(state, portfolio, isDark), 20);
    }
  }

  function renderPageContent(portfolio, cardCls, mutedCls, inputCls, isDark) {
    switch (activePage) {
      case "overview": return renderOverviewPage(portfolio, cardCls, mutedCls, isDark);
      case "portfolio": return renderPortfolioPage(portfolio, cardCls, mutedCls, inputCls);
      case "transactions": return renderTransactionsPage(portfolio, cardCls, mutedCls, inputCls);
      case "prices": return renderPricesPage(cardCls, mutedCls, inputCls);
      case "goals": return renderGoalsPage(portfolio, cardCls, mutedCls, inputCls);
      case "savings": return renderSavingsPage(cardCls, mutedCls, inputCls);
      case "reports": return renderReportsPage(portfolio, cardCls, mutedCls, inputCls);
      case "invoices": return renderInvoicesPage(cardCls, mutedCls, inputCls);
      case "settings": return renderSettingsPage(cardCls, mutedCls, inputCls);
      case "backup": return renderBackupPage(cardCls, mutedCls);
      default: return renderOverviewPage(portfolio, cardCls, mutedCls, isDark);
    }
  }

  // 1. DASHBOARD TỔNG QUAN
  function renderOverviewPage(portfolio, cardCls, mutedCls) {
    const plPositive = portfolio.grandProfitLoss >= 0;
    const plColor = !portfolio.anyPriced ? mutedCls : (plPositive ? "text-[#059669]" : "text-[#DC2626]");

    const activeHoldings = portfolio.activeHoldings.filter(h => h.totalChi > 0);
    const holdingBreakdownHtml = activeHoldings.length
      ? activeHoldings.map(h => `<div class="flex justify-between text-xs"><span class="${mutedCls}">${U().escapeHtml(h.goldTypeName)}</span><b class="tabular-nums">${U().formatChi(h.totalChi)} chỉ</b></div>`).join("")
      : `<div class="text-xs ${mutedCls}">Chưa có dữ liệu nắm giữ</div>`;

    const pricesList = Object.values(state.prices || {});
    const recentTx = [...state.transactions].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 5);
    const totalSavings = (state.savings || []).reduce((s, x) => s + U().safeNum(x.amount, 0), 0);
    const mainGoal = (state.goals || [])[0] || null;

    let goalHtml = `<div class="text-xs ${mutedCls}">Chưa thiết lập mục tiêu. <button type="button" data-gold-nav="goals" class="text-[#B45309] font-semibold hover:underline">Tạo kế hoạch</button></div>`;
    if (mainGoal) {
      const targetAmt = U().safeNum(mainGoal.targetAmount, 0);
      const accumulated = portfolio.grandCurrentValue + totalSavings;
      const pct = targetAmt > 0 ? Math.min(100, (accumulated / targetAmt) * 100) : 0;
      const remaining = Math.max(0, targetAmt - accumulated);
      goalHtml = `
        <div class="space-y-2.5 text-xs">
          <div class="flex justify-between font-semibold">
            <span>${U().escapeHtml(mainGoal.title)}</span>
            <span class="text-[#B45309] tabular-nums">${pct.toFixed(1)}%</span>
          </div>
          <div class="w-full h-1.5 bg-slate-200/80 dark:bg-slate-800 rounded-full overflow-hidden">
            <div class="h-full bg-[#B45309] rounded-full" style="width:${pct}%"></div>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-1 tabular-nums">
            <div><span class="${mutedCls} block text-[11px]">Mục tiêu</span><b>${U().formatVND(targetAmt)}</b></div>
            <div><span class="${mutedCls} block text-[11px]">Tích lũy</span><b class="text-[#059669]">${U().formatVND(accumulated)}</b></div>
            <div><span class="${mutedCls} block text-[11px]">Còn thiếu</span><b>${U().formatVND(remaining)}</b></div>
          </div>
        </div>
      `;
    }

    return `
      <div class="space-y-5">
        <!-- QUICK ACTIONS (Subtle Private Wealth toolbar) -->
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" data-gold-action="open-add-tx" class="px-3.5 py-2 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition">
            <i class="fa-solid fa-plus text-[10px]"></i> Thêm lần mua
          </button>
          <button type="button" data-gold-action="fetch-live-prices" class="px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 ${cardCls} hover:border-[#B45309] text-xs font-semibold inline-flex items-center gap-1.5 transition">
            <i class="fa-solid fa-arrows-rotate text-[#B45309] text-[11px]"></i> Cập nhật giá SJC &amp; DOJI
          </button>
          <button type="button" data-gold-nav="prices" class="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-500/5 text-xs font-medium inline-flex items-center gap-1.5 transition">Bảng giá</button>
          <button type="button" data-gold-nav="savings" class="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-500/5 text-xs font-medium inline-flex items-center gap-1.5 transition">Quỹ tiết kiệm</button>
          <button type="button" data-gold-nav="reports" class="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-500/5 text-xs font-medium inline-flex items-center gap-1.5 transition">Báo cáo</button>
        </div>

        <!-- 4 SUMMARY KPI CARDS -->
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div class="p-5 rounded-xl border ${cardCls}">
            <div class="text-xs font-medium ${mutedCls} mb-2">Tổng vàng nắm giữ</div>
            <div class="text-2xl font-bold text-[#B45309] tabular-nums tracking-tight">${U().formatChi(portfolio.grandTotalChi)} <span class="text-sm font-semibold">chỉ</span></div>
            <div class="space-y-1.5 border-t border-slate-200/80 dark:border-slate-800 pt-3 mt-3">${holdingBreakdownHtml}</div>
          </div>

          <div class="p-5 rounded-xl border ${cardCls}">
            <div class="text-xs font-medium ${mutedCls} mb-2">Tổng vốn đầu tư</div>
            <div class="text-2xl font-bold tabular-nums tracking-tight">${U().formatVND(portfolio.grandTotalCapital)}</div>
            <div class="text-xs ${mutedCls} mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 tabular-nums">
              Giá vốn TB: <b class="text-current">${portfolio.grandTotalChi > 0 ? U().formatVND(portfolio.grandTotalCapital / portfolio.grandTotalChi) : "0 ₫"}/chỉ</b>
            </div>
          </div>

          <div class="p-5 rounded-xl border ${cardCls}">
            <div class="text-xs font-medium ${mutedCls} mb-2">Giá trị thị trường</div>
            <div class="text-2xl font-bold tabular-nums tracking-tight text-[#B45309]">
              ${portfolio.anyPriced ? U().formatVND(portfolio.grandCurrentValue) : "Chưa có giá"}
            </div>
            <div class="text-xs ${mutedCls} mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800">
              ${portfolio.anyPriced ? (portfolio.allPriced ? "Đã đồng bộ đủ bảng giá" : "Một số loại chưa cập nhật giá") : "Cập nhật giá để định giá tài sản"}
            </div>
          </div>

          <div class="p-5 rounded-xl border ${cardCls}">
            <div class="text-xs font-medium ${mutedCls} mb-2">Lãi / Lỗ tạm tính</div>
            <div class="text-2xl font-bold tabular-nums tracking-tight ${plColor}">
              ${portfolio.anyPriced ? U().formatSignedVND(portfolio.grandProfitLoss) : "—"}
            </div>
            <div class="text-xs font-semibold tabular-nums ${plColor} mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800">
              ${portfolio.anyPriced ? U().formatPercent(portfolio.grandProfitLossPct) : "Chờ cập nhật giá"}
            </div>
          </div>
        </div>

        <!-- GIÁ VÀNG HIỆN TẠI & BIỂU ĐỒ -->
        <div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div class="p-5 rounded-xl border ${cardCls}">
            <div class="flex items-center justify-between mb-3.5">
              <h3 class="font-semibold text-sm">Bảng giá niêm yết (₫/chỉ)</h3>
              <button type="button" data-gold-nav="prices" class="text-xs text-[#B45309] font-medium hover:underline">Chi tiết</button>
            </div>
            ${pricesList.length ? `
              <div class="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
                ${pricesList.map(p => `
                  <div class="py-2.5 first:pt-0 last:pb-0">
                    <div class="flex justify-between font-semibold mb-1">
                      <span>${U().escapeHtml(p.goldTypeName)} ${p.isDemo ? '<span class="text-[10px] px-1.5 py-0.5 bg-amber-100 text-[#B45309] rounded">DEMO</span>' : ''}</span>
                      <span class="text-[10px] font-normal ${mutedCls}">${U().escapeHtml(p.updatedAt || "")}</span>
                    </div>
                    <div class="flex justify-between tabular-nums">
                      <span class="${mutedCls}">Mua vào: <b class="text-[#059669]">${U().formatVND(p.buyPricePerChi)}</b></span>
                      <span class="${mutedCls}">Bán ra: <b class="text-[#B45309]">${U().formatVND(p.sellPricePerChi)}</b></span>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : `
              <div class="text-xs ${mutedCls} py-6 text-center space-y-2">
                <div>Chưa có dữ liệu giá vàng.</div>
                <button type="button" data-gold-nav="prices" class="px-3 py-1.5 rounded-lg bg-[#B45309] text-white font-semibold">Cập nhật giá</button>
              </div>
            `}
          </div>

          <div class="xl:col-span-2 p-5 rounded-xl border ${cardCls}">
            <h3 class="font-semibold text-sm mb-3.5">Tăng trưởng tài sản &amp; phân bổ danh mục</h3>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div class="md:col-span-2 h-56"><canvas id="goldChartAssetOverview"></canvas></div>
              <div class="h-56"><canvas id="goldChartAllocation"></canvas></div>
            </div>
          </div>
        </div>

        <!-- LỊCH SỬ GẦN ĐÂY + MỤC TIÊU + QUỸ TIỀN -->
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-2 p-5 rounded-xl border ${cardCls}">
            <div class="flex items-center justify-between mb-3.5">
              <h3 class="font-semibold text-sm">Giao dịch mua gần đây</h3>
              <button type="button" data-gold-nav="transactions" class="text-xs text-[#B45309] font-medium hover:underline">Xem tất cả (${state.transactions.length})</button>
            </div>
            ${recentTx.length ? `
              <div class="overflow-x-auto">
                <table class="w-full text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 dark:border-slate-800 ${mutedCls} text-left text-[11px]">
                      <th class="py-2 pr-2 font-medium">Ngày</th>
                      <th class="py-2 pr-2 font-medium">Loại vàng</th>
                      <th class="py-2 pr-2 text-right font-medium">Khối lượng</th>
                      <th class="py-2 pr-2 text-right font-medium">Tổng thanh toán</th>
                      <th class="py-2 font-medium">Cửa hàng</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-slate-800/80">
                    ${recentTx.map(tx => `
                      <tr class="hover:bg-slate-500/5">
                        <td class="py-2.5 pr-2 whitespace-nowrap tabular-nums">${U().formatDateVN(tx.date)}</td>
                        <td class="py-2.5 pr-2 font-semibold">${U().escapeHtml(tx.goldTypeName)} ${tx.isDemo ? '<span class="text-[10px] px-1.5 bg-amber-100 text-[#B45309] rounded">DEMO</span>' : ''}</td>
                        <td class="py-2.5 pr-2 text-right tabular-nums">${tx.weight} ${U().UNIT_LABELS[tx.unit] || tx.unit}</td>
                        <td class="py-2.5 pr-2 text-right font-semibold tabular-nums">${U().formatVND(tx.totalPaid)}</td>
                        <td class="py-2.5 ${mutedCls}">${U().escapeHtml(tx.storeName || "—")}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            ` : `<div class="text-xs ${mutedCls} py-6 text-center">Chưa có giao dịch mua vàng nào.</div>`}
          </div>

          <div class="space-y-4">
            <div class="p-5 rounded-xl border ${cardCls}">
              <h3 class="font-semibold text-sm mb-3">Mục tiêu mua vàng</h3>
              ${goalHtml}
            </div>
            <div class="p-5 rounded-xl border ${cardCls}">
              <div class="flex items-center justify-between mb-2">
                <h3 class="font-semibold text-sm">Quỹ tiền mua vàng</h3>
                <button type="button" data-gold-nav="savings" class="text-xs text-[#B45309] font-medium hover:underline">Chi tiết</button>
              </div>
              <div class="text-xl font-bold text-[#059669] tabular-nums">${U().formatVND(totalSavings)}</div>
              <div class="text-xs ${mutedCls} mt-1">${state.savings.length} khoản tiết kiệm đang theo dõi</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 2. DANH MỤC VÀNG
  function renderPortfolioPage(portfolio, cardCls, mutedCls, inputCls) {
    return `
      <div class="space-y-4">
        <div class="p-5 rounded-xl border ${cardCls}">
          <h3 class="font-semibold text-sm mb-3">Thêm loại vàng mới vào danh mục</h3>
          <form id="goldFormAddType" class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
            <input type="text" id="gtName" required placeholder="Tên loại vàng (VD: Nhẫn tròn 9999)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="gtBrand" placeholder="Thương hiệu mặc định (DOJI, PNJ...)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="gtPurity" value="99.99%" placeholder="Độ tinh khiết" class="px-3 py-2 rounded-lg border ${inputCls}">
            <button type="submit" class="px-4 py-2 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white font-semibold transition">+ Thêm loại vàng</button>
          </form>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          ${portfolio.holdings.map(h => {
            const plColor = !h.hasMarketPrice ? mutedCls : (h.profitLoss >= 0 ? "text-[#059669]" : "text-[#DC2626]");
            return `
              <div class="p-5 rounded-xl border ${cardCls} space-y-3 text-xs">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="font-semibold text-sm text-[#B45309]">${U().escapeHtml(h.goldTypeName)}</div>
                    <div class="${mutedCls} text-[11px] mt-0.5">Độ tinh khiết: <b class="text-current">${U().escapeHtml(h.purity)}</b></div>
                  </div>
                  <span class="px-2.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-[#B45309] dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/60 font-semibold tabular-nums">${U().formatChi(h.totalChi)} chỉ</span>
                </div>
                <div class="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 tabular-nums">
                  <div><span class="${mutedCls} block text-[11px]">Giá vốn TB/chỉ</span><b class="mt-0.5 block">${U().formatVND(h.avgCostPerChi)}</b></div>
                  <div><span class="${mutedCls} block text-[11px]">Giá thị trường/chỉ</span><b class="mt-0.5 block">${h.hasMarketPrice ? U().formatVND(h.marketPricePerChi) : "Chưa nhập"}</b></div>
                  <div><span class="${mutedCls} block text-[11px]">Tổng giá vốn</span><b class="mt-0.5 block">${U().formatVND(h.totalCapital)}</b></div>
                  <div><span class="${mutedCls} block text-[11px]">Giá trị hiện tại</span><b class="mt-0.5 block text-[#B45309]">${h.hasMarketPrice ? U().formatVND(h.currentValue) : "—"}</b></div>
                </div>
                <div class="flex items-center justify-between pt-3 border-t border-slate-200/80 dark:border-slate-800 tabular-nums">
                  <span class="${mutedCls}">Lãi / Lỗ</span>
                  <span class="font-semibold ${plColor}">${h.hasMarketPrice ? `${U().formatSignedVND(h.profitLoss)} (${U().formatPercent(h.profitLossPct)})` : "Chưa có giá"}</span>
                </div>
                <div class="text-[11px] ${mutedCls} flex justify-between">
                  <span>Nơi mua: ${U().escapeHtml(h.lastStore || "—")}</span>
                  <span class="tabular-nums">${U().formatDateVN(h.lastBuyDate)}</span>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  // 3. LỊCH SỬ MUA VÀNG
  function getFilteredTransactions() {
    let list = [...state.transactions];
    if (txFilter.search) {
      const q = txFilter.search.toLowerCase();
      list = list.filter(tx =>
        (tx.goldTypeName || "").toLowerCase().includes(q) ||
        (tx.brand || "").toLowerCase().includes(q) ||
        (tx.storeName || "").toLowerCase().includes(q) ||
        (tx.invoiceCode || "").toLowerCase().includes(q) ||
        (tx.note || "").toLowerCase().includes(q)
      );
    }
    if (txFilter.fromDate) list = list.filter(tx => (tx.date || "") >= txFilter.fromDate);
    if (txFilter.toDate) list = list.filter(tx => (tx.date || "") <= txFilter.toDate);
    if (txFilter.goldTypeId) list = list.filter(tx => tx.goldTypeId === txFilter.goldTypeId);
    if (txFilter.brand) list = list.filter(tx => (tx.brand || "") === txFilter.brand);
    if (txFilter.storeName) list = list.filter(tx => (tx.storeName || "") === txFilter.storeName);

    list.sort((a, b) => {
      switch (txFilter.sortBy) {
        case "date_asc": return (a.date || "").localeCompare(b.date || "");
        case "total_desc": return U().safeNum(b.totalPaid) - U().safeNum(a.totalPaid);
        case "total_asc": return U().safeNum(a.totalPaid) - U().safeNum(b.totalPaid);
        case "weight_desc": return U().toChi(b.weight, b.unit) - U().toChi(a.weight, a.unit);
        default: return (b.date || "").localeCompare(a.date || "");
      }
    });
    return list;
  }

  function computeTxProfitLoss(tx) {
    const plMode = state.settings?.plMode || "buy";
    const priceObj = state.prices[tx.goldTypeId];
    const mkt = priceObj ? (plMode === "sell" ? U().safeNum(priceObj.sellPricePerChi, 0) : U().safeNum(priceObj.buyPricePerChi, 0)) : 0;
    if (!mkt) return { hasPrice: false, pl: 0, pct: 0 };
    const chi = U().toChi(tx.weight, tx.unit);
    const val = chi * mkt;
    const paid = U().safeNum(tx.totalPaid, 0);
    const pl = val - paid;
    const pct = paid > 0 ? (pl / paid) * 100 : 0;
    return { hasPrice: true, pl, pct };
  }

  function renderTransactionsPage(portfolio, cardCls, mutedCls, inputCls) {
    const filtered = getFilteredTransactions();
    const totalPages = Math.max(1, Math.ceil(filtered.length / txFilter.pageSize));
    if (txFilter.page > totalPages) txFilter.page = totalPages;
    const start = (txFilter.page - 1) * txFilter.pageSize;
    const pageItems = filtered.slice(start, start + txFilter.pageSize);

    const brands = Array.from(new Set(state.transactions.map(t => t.brand).filter(Boolean)));
    const stores = Array.from(new Set(state.transactions.map(t => t.storeName).filter(Boolean)));

    return `
      <div class="space-y-4">
        <!-- FILTERS -->
        <div class="p-3 rounded-xl border ${cardCls} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
          <input type="text" id="txSearch" value="${U().escapeHtml(txFilter.search)}" placeholder="Tìm loại, cửa hàng, mã HĐ..." class="px-2.5 py-2 rounded-lg border ${inputCls}">
          <input type="date" id="txFromDate" value="${txFilter.fromDate}" class="px-2.5 py-2 rounded-lg border ${inputCls}" title="Từ ngày">
          <input type="date" id="txToDate" value="${txFilter.toDate}" class="px-2.5 py-2 rounded-lg border ${inputCls}" title="Đến ngày">
          <select id="txFilterType" class="px-2.5 py-2 rounded-lg border ${inputCls}">
            <option value="">Tất cả loại vàng</option>
            ${state.goldTypes.map(gt => `<option value="${gt.id}" ${txFilter.goldTypeId === gt.id ? "selected" : ""}>${U().escapeHtml(gt.name)}</option>`).join("")}
          </select>
          <select id="txFilterStore" class="px-2.5 py-2 rounded-lg border ${inputCls}">
            <option value="">Tất cả cửa hàng</option>
            ${stores.map(st => `<option value="${U().escapeHtml(st)}" ${txFilter.storeName === st ? "selected" : ""}>${U().escapeHtml(st)}</option>`).join("")}
          </select>
          <select id="txSortBy" class="px-2.5 py-2 rounded-lg border ${inputCls}">
            <option value="date_desc" ${txFilter.sortBy === "date_desc" ? "selected" : ""}>Mới nhất trước</option>
            <option value="date_asc" ${txFilter.sortBy === "date_asc" ? "selected" : ""}>Cũ nhất trước</option>
            <option value="total_desc" ${txFilter.sortBy === "total_desc" ? "selected" : ""}>Tổng tiền giảm dần</option>
            <option value="total_asc" ${txFilter.sortBy === "total_asc" ? "selected" : ""}>Tổng tiền tăng dần</option>
            <option value="weight_desc" ${txFilter.sortBy === "weight_desc" ? "selected" : ""}>Khối lượng lớn nhất</option>
          </select>
          ${brands.length ? `
            <select id="txFilterBrand" class="px-2.5 py-2 rounded-lg border ${inputCls}">
              <option value="">Tất cả thương hiệu</option>
              ${brands.map(b => `<option value="${U().escapeHtml(b)}" ${txFilter.brand === b ? "selected" : ""}>${U().escapeHtml(b)}</option>`).join("")}
            </select>
          ` : ""}
        </div>

        <!-- DESKTOP TABLE -->
        <div class="hidden md:block rounded-xl border ${cardCls} overflow-x-auto shadow-2xs">
          <table class="w-full text-xs">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-700 ${mutedCls} text-left">
                <th class="p-2.5">Ngày</th>
                <th class="p-2.5">Loại vàng</th>
                <th class="p-2.5 text-right">Khối lượng</th>
                <th class="p-2.5 text-right">Giá/chỉ</th>
                <th class="p-2.5 text-right">Tổng tiền</th>
                <th class="p-2.5">Cửa hàng</th>
                <th class="p-2.5 text-right">Lãi/Lỗ</th>
                <th class="p-2.5 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${pageItems.length ? pageItems.map(tx => {
                const pl = computeTxProfitLoss(tx);
                const plCls = !pl.hasPrice ? mutedCls : (pl.pl >= 0 ? "text-emerald-600" : "text-rose-600");
                const invCount = state.invoices.filter(inv => inv.transactionId === tx.id).length;
                return `
                  <tr class="border-b border-slate-100 dark:border-slate-800 hover:bg-amber-500/5">
                    <td class="p-2.5 whitespace-nowrap">${U().formatDateVN(tx.date)} <span class="${mutedCls}">${tx.time || ""}</span></td>
                    <td class="p-2.5">
                      <div class="font-bold">${U().escapeHtml(tx.goldTypeName)} ${tx.isDemo ? '<span class="text-[10px] px-1 bg-amber-100 text-amber-800 rounded">DEMO</span>' : ''}</div>
                      <div class="text-[11px] ${mutedCls}">${U().escapeHtml(tx.brand || "")} • ${U().escapeHtml(tx.purity || "99.99%")}</div>
                    </td>
                    <td class="p-2.5 text-right font-semibold">${tx.weight} ${U().UNIT_LABELS[tx.unit] || tx.unit} <div class="text-[10px] ${mutedCls}">(${U().formatChi(U().toChi(tx.weight, tx.unit))} chỉ)</div></td>
                    <td class="p-2.5 text-right">${U().formatVND(tx.pricePerChi)}</td>
                    <td class="p-2.5 text-right font-bold">${U().formatVND(tx.totalPaid)}</td>
                    <td class="p-2.5">${U().escapeHtml(tx.storeName || "---")}</td>
                    <td class="p-2.5 text-right font-bold ${plCls}">${pl.hasPrice ? `${U().formatSignedVND(pl.pl)}<div class="text-[10px]">${U().formatPercent(pl.pct)}</div>` : "Chưa có giá"}</td>
                    <td class="p-2.5 text-center whitespace-nowrap space-x-1">
                      <button type="button" data-tx-action="view" data-tx-id="${tx.id}" class="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#475569] dark:text-slate-300 transition" title="Xem"><i class="fa-regular fa-eye text-[11px]"></i></button>
                      <button type="button" data-tx-action="edit" data-tx-id="${tx.id}" class="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#475569] dark:text-slate-300 transition" title="Sửa"><i class="fa-regular fa-pen-to-square text-[11px]"></i></button>
                      <button type="button" data-tx-action="duplicate" data-tx-id="${tx.id}" class="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 hover:border-[#B45309] hover:text-[#B45309] text-[#475569] dark:text-slate-300 transition" title="Nhân bản"><i class="fa-regular fa-copy text-[11px]"></i></button>
                      <button type="button" data-tx-action="invoices" data-tx-id="${tx.id}" class="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 hover:border-[#059669] hover:text-[#059669] text-[#475569] dark:text-slate-300 transition" title="Xem hóa đơn (${invCount})"><i class="fa-regular fa-file-lines text-[11px]"></i>${invCount ? ` ${invCount}` : ""}</button>
                      <button type="button" data-tx-action="delete" data-tx-id="${tx.id}" class="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 hover:border-[#DC2626] hover:bg-red-50 hover:text-[#DC2626] text-[#64748B] dark:text-slate-400 transition" title="Xóa"><i class="fa-regular fa-trash-can text-[11px]"></i></button>
                    </td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="8" class="p-6 text-center ${mutedCls}">Không có giao dịch nào phù hợp.</td></tr>`}
            </tbody>
          </table>
        </div>

        <!-- MOBILE CARD LIST -->
        <div class="md:hidden space-y-2.5">
          ${pageItems.length ? pageItems.map(tx => {
            const pl = computeTxProfitLoss(tx);
            const plCls = !pl.hasPrice ? mutedCls : (pl.pl >= 0 ? "text-emerald-600" : "text-rose-600");
            return `
              <div class="p-3 rounded-xl border ${cardCls} text-xs space-y-2">
                <div class="flex justify-between items-start">
                  <div>
                    <div class="font-bold text-sm">${U().escapeHtml(tx.goldTypeName)}</div>
                    <div class="${mutedCls}">${U().formatDateVN(tx.date)} • ${U().escapeHtml(tx.storeName || "---")}</div>
                  </div>
                  <span class="font-bold text-amber-600">${tx.weight} ${U().UNIT_LABELS[tx.unit] || tx.unit}</span>
                </div>
                <div class="flex justify-between">
                  <span>Tổng trả: <b>${U().formatVND(tx.totalPaid)}</b></span>
                  <span class="font-bold ${plCls}">${pl.hasPrice ? U().formatSignedVND(pl.pl) : "Chưa có giá"}</span>
                </div>
                <div class="flex flex-wrap justify-end gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <button type="button" data-tx-action="view" data-tx-id="${tx.id}" class="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 font-medium">Xem</button>
                  <button type="button" data-tx-action="edit" data-tx-id="${tx.id}" class="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#1D4ED8] dark:text-blue-400 font-medium">Sửa</button>
                  <button type="button" data-tx-action="duplicate" data-tx-id="${tx.id}" class="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#B45309] dark:text-amber-400 font-medium">Nhân bản</button>
                  <button type="button" data-tx-action="invoices" data-tx-id="${tx.id}" class="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#059669] dark:text-emerald-400 font-medium">Hóa đơn</button>
                  <button type="button" data-tx-action="delete" data-tx-id="${tx.id}" class="min-h-[34px] px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-[#DC2626] dark:text-rose-400 font-medium">Xóa</button>
                </div>
              </div>
            `;
          }).join("") : `<div class="p-6 text-center text-xs ${mutedCls}">Không có giao dịch nào.</div>`}
        </div>

        <!-- PAGINATION -->
        <div class="flex items-center justify-between text-xs">
          <span class="${mutedCls}">Hiển thị ${pageItems.length} / ${filtered.length} giao dịch</span>
          <div class="flex items-center gap-1.5">
            <button type="button" data-tx-page="${txFilter.page - 1}" ${txFilter.page <= 1 ? "disabled" : ""} class="px-2.5 py-1 rounded border ${cardCls} disabled:opacity-40">Trước</button>
            <span>Trang ${txFilter.page}/${totalPages}</span>
            <button type="button" data-tx-page="${txFilter.page + 1}" ${txFilter.page >= totalPages ? "disabled" : ""} class="px-2.5 py-1 rounded border ${cardCls} disabled:opacity-40">Sau</button>
          </div>
        </div>
      </div>
    `;
  }

  // 4. GIÁ VÀNG HIỆN TẠI
  function renderPricesPage(cardCls, mutedCls, inputCls) {
    const pricesArr = Object.values(state.prices || {});
    const liveMap = liveFeedCache?.prices || null;
    const liveItems = liveMap ? [
      { key: "SJL1L10", label: "SJC 9999 (Hải Phòng / Toàn quốc)", data: liveMap.SJL1L10 || liveMap.VNGSJC },
      { key: "SJ9999", label: "SJC Nhẫn tròn 9999", data: liveMap.SJ9999 },
      { key: "DOHNL", label: "DOJI Miền Bắc / Hải Phòng (SJC)", data: liveMap.DOHNL },
      { key: "DOJINHTV", label: "DOJI Nhẫn tròn Hưng Thịnh Vượng 9999", data: liveMap.DOJINHTV },
      { key: "PQHN24NTT", label: "PNJ 24K / Nhẫn trơn PNJ", data: liveMap.PQHN24NTT },
      { key: "PQHNVM", label: "PNJ Vàng miếng / Hà Nội", data: liveMap.PQHNVM }
    ].filter(x => x.data) : [];

    return `
      <div class="space-y-4">
        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-bold text-sm flex items-center gap-2">
                <i class="fa-solid fa-satellite-dish text-emerald-600"></i> Giá vàng trực tiếp theo ngày — SJC & DOJI (Hải Phòng / Miền Bắc)
              </h3>
              <p class="text-xs ${mutedCls}">Quy đổi tự động từ giá/lượng (÷ 10) sang VNĐ/chỉ • Nguồn trực tiếp: vang.today ${liveFeedCache ? `(Cập nhật lúc ${liveFeedCache.time} ngày ${U().formatDateVN(liveFeedCache.date)})` : ""}</p>
            </div>
              <button type="button" data-gold-action="fetch-live-prices" class="px-3.5 py-2 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition">
                <i class="fa-solid fa-arrows-rotate text-[11px]"></i> Cập nhật giá SJC &amp; DOJI
              </button>
            </div>
            ${liveItems.length ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs tabular-nums">
                ${liveItems.map(item => `
                  <div class="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
                    <div class="font-semibold text-[#B45309] mb-2">${item.label}</div>
                    <div class="flex justify-between py-0.5">
                      <span class="${mutedCls}">Mua vào / chỉ</span>
                      <b class="text-[#059669]">${U().formatVND(item.data.buy / 10)}</b>
                    </div>
                    <div class="flex justify-between py-0.5">
                      <span class="${mutedCls}">Bán ra / chỉ</span>
                      <b class="text-[#B45309]">${U().formatVND(item.data.sell / 10)}</b>
                    </div>
                    <div class="text-[11px] ${mutedCls} mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      Theo lượng: ${U().formatVND(item.data.buy)} / ${U().formatVND(item.data.sell)}
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : `<div class="text-xs ${mutedCls}">Bấm nút <b>Cập nhật giá SJC &amp; DOJI</b> để tải bảng giá mới nhất hôm nay.</div>`}
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 class="font-bold text-sm">Nhập / Chỉnh sửa giá vàng thủ công tại quầy (VNĐ / 1 chỉ)</h3>
              <p class="text-xs ${mutedCls}">Dùng khi giá tại chi nhánh SJC/DOJI Hải Phòng có chênh lệch nhẹ hoặc khi mất mạng.</p>
            </div>
          </div>
          <form id="goldFormPrice" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <select id="priceGoldType" class="px-3 py-2 rounded-lg border ${inputCls}" required>
              ${state.goldTypes.map(gt => `<option value="${gt.id}">${U().escapeHtml(gt.name)}</option>`).join("")}
            </select>
            <input type="number" id="priceBuy" required min="0" step="any" placeholder="Giá mua vào (₫/chỉ)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="priceSell" required min="0" step="any" placeholder="Giá bán ra (₫/chỉ)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="priceSource" placeholder="Nguồn giá (VD: SJC, DOJI...)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="priceNote" placeholder="Ghi chú" class="px-3 py-2 rounded-lg border ${inputCls}">
            <button type="submit" class="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold transition">Cập nhật giá</button>
          </form>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <h3 class="font-bold text-sm mb-3">Bảng giá hiện tại</h3>
            ${pricesArr.length ? `
              <div class="space-y-2 text-xs">
                ${pricesArr.map(p => `
                  <div class="p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex justify-between items-center">
                    <div>
                      <div class="font-bold">${U().escapeHtml(p.goldTypeName)}</div>
                      <div class="text-[11px] ${mutedCls}">Nguồn: ${U().escapeHtml(p.source || "Nhập thủ công")} • ${U().escapeHtml(p.updatedAt || "")}</div>
                    </div>
                    <div class="text-right">
                      <div class="text-emerald-600 font-bold">Mua: ${U().formatVND(p.buyPricePerChi)}</div>
                      <div class="text-amber-600 font-bold">Bán: ${U().formatVND(p.sellPricePerChi)}</div>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : `<div class="text-xs ${mutedCls}">Chưa có giá nào được nhập.</div>`}
          </div>

          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <h3 class="font-bold text-sm mb-3">Lịch sử cập nhật giá</h3>
            <div class="max-h-72 overflow-y-auto space-y-2 text-xs">
              ${state.priceHistory.length ? state.priceHistory.slice(0, 30).map(h => `
                <div class="p-2 rounded border border-slate-200 dark:border-slate-700 flex justify-between">
                  <div>
                    <b>${U().escapeHtml(h.goldTypeName)}</b>
                    <div class="text-[10px] ${mutedCls}">${U().escapeHtml(h.updatedAt)} • ${U().escapeHtml(h.source || "Thủ công")}</div>
                  </div>
                  <div class="text-right">
                    <span class="text-emerald-600">${U().formatVND(h.buyPricePerChi)}</span> / <span class="text-amber-600">${U().formatVND(h.sellPricePerChi)}</span>
                  </div>
                </div>
              `).join("") : `<div class="${mutedCls}">Chưa có lịch sử cập nhật giá.</div>`}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 5. KẾ HOẠCH MUA VÀNG
  function renderGoalsPage(portfolio, cardCls, mutedCls, inputCls) {
    const today = U().todayISO();
    return `
      <div class="space-y-4">
        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
          <h3 class="font-bold text-sm mb-3">Lập kế hoạch & Mục tiêu mua vàng</h3>
          <form id="goldFormGoal" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <input type="text" id="goalTitle" required placeholder="Mục tiêu (VD: Mua 10 chỉ vàng)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="goalTargetChi" required min="0.1" step="0.1" placeholder="Số chỉ mục tiêu" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="goalTargetAmount" required min="0" step="any" placeholder="Số tiền mục tiêu (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="date" id="goalDeadline" required class="px-3 py-2 rounded-lg border ${inputCls}">
            <button type="submit" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold">+ Lưu kế hoạch</button>
          </form>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${state.goals.length ? state.goals.map(g => {
            const targetChi = U().safeNum(g.targetChi, 0);
            const remainChi = Math.max(0, targetChi - portfolio.grandTotalChi);
            const pct = targetChi > 0 ? Math.min(100, (portfolio.grandTotalChi / targetChi) * 100) : 0;
            const daysLeft = g.deadline ? Math.max(1, U().daysBetween(today, g.deadline) || 30) : 30;
            const monthsLeft = Math.max(1, Math.ceil(daysLeft / 30));
            const estChiPrice = portfolio.grandTotalChi > 0 && portfolio.grandCurrentValue > 0
              ? (portfolio.grandCurrentValue / portfolio.grandTotalChi)
              : (targetChi > 0 ? g.targetAmount / targetChi : 0);
            const needPerMonth = (remainChi * estChiPrice) / monthsLeft;

            return `
              <div class="p-4 rounded-xl border ${cardCls} shadow-2xs text-xs space-y-2">
                <div class="flex justify-between items-start">
                  <div>
                    <div class="font-bold text-sm text-amber-600">${U().escapeHtml(g.title)}</div>
                    <div class="${mutedCls}">Hạn: ${U().formatDateVN(g.deadline)} (còn ~${monthsLeft} tháng)</div>
                  </div>
                  <button type="button" data-goal-del="${g.id}" class="text-rose-600 hover:underline font-semibold">Xóa</button>
                </div>
                <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div class="h-full bg-[#B45309] rounded-full" style="width:${pct}%"></div>
                </div>
                <div class="grid grid-cols-3 gap-2 pt-1">
                  <div><span class="${mutedCls} block">Đã có</span><b>${U().formatChi(portfolio.grandTotalChi)} chỉ</b></div>
                  <div><span class="${mutedCls} block">Còn thiếu</span><b class="text-amber-600">${U().formatChi(remainChi)} chỉ</b></div>
                  <div><span class="${mutedCls} block">Cần tích lũy/tháng</span><b class="text-blue-600">${U().formatVND(needPerMonth)}</b></div>
                </div>
              </div>
            `;
          }).join("") : `<div class="p-6 text-center text-xs ${mutedCls}">Chưa có kế hoạch mua vàng nào.</div>`}
        </div>
      </div>
    `;
  }

  // 6. QUỸ TIẾT KIỆM MUA VÀNG
  function renderSavingsPage(cardCls, mutedCls, inputCls) {
    const totalSav = state.savings.reduce((s, x) => s + U().safeNum(x.amount, 0), 0);
    const totalInt = state.savings.reduce((s, x) => s + U().safeNum(x.interestAmount, 0), 0);

    return `
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <div class="text-xs ${mutedCls}">Tổng Quỹ tiền mua vàng</div>
            <div class="text-xl font-extrabold text-emerald-600 mt-1">${U().formatVND(totalSav)}</div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <div class="text-xs ${mutedCls}">Tổng tiền lãi dự kiến</div>
            <div class="text-xl font-extrabold text-amber-600 mt-1">${U().formatVND(totalInt)}</div>
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
          <h3 class="font-bold text-sm mb-3">Thêm khoản gửi Quỹ mua vàng</h3>
          <form id="goldFormSaving" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <input type="date" id="savDate" value="${U().todayISO()}" required class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="savAmount" required min="0" step="any" placeholder="Số tiền gửi (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="savSource" placeholder="Nguồn tiền (Lương, Thưởng...)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="savBank" placeholder="Ngân hàng / Ví" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="number" id="savTerm" min="0" value="1" placeholder="Kỳ hạn (tháng)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="date" id="savMaturity" class="px-3 py-2 rounded-lg border ${inputCls}" title="Ngày đáo hạn">
            <input type="number" id="savInterest" min="0" value="0" placeholder="Tiền lãi (₫)" class="px-3 py-2 rounded-lg border ${inputCls}">
            <button type="submit" class="px-4 py-2 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white font-semibold transition">+ Thêm khoản tiết kiệm</button>
          </form>
        </div>

        <div class="rounded-xl border ${cardCls} overflow-x-auto shadow-2xs">
          <table class="w-full text-xs">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-700 ${mutedCls} text-left">
                <th class="p-2.5">Ngày gửi</th>
                <th class="p-2.5 text-right">Số tiền</th>
                <th class="p-2.5">Nguồn / Ngân hàng</th>
                <th class="p-2.5">Kỳ hạn & Đáo hạn</th>
                <th class="p-2.5 text-right">Tiền lãi</th>
                <th class="p-2.5">Trạng thái</th>
                <th class="p-2.5 text-center">Xóa</th>
              </tr>
            </thead>
            <tbody>
              ${state.savings.length ? state.savings.map(sv => `
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2.5">${U().formatDateVN(sv.depositDate)}</td>
                  <td class="p-2.5 text-right font-bold text-emerald-600">+${U().formatVND(sv.amount)}</td>
                  <td class="p-2.5">${U().escapeHtml(sv.source || "---")} • <b>${U().escapeHtml(sv.bank || "---")}</b></td>
                  <td class="p-2.5">${sv.termMonths || 0} tháng (ĐH: ${U().formatDateVN(sv.maturityDate)})</td>
                  <td class="p-2.5 text-right">${U().formatVND(sv.interestAmount)}</td>
                  <td class="p-2.5"><span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">${U().escapeHtml(sv.status || "Đang gửi")}</span></td>
                  <td class="p-2.5 text-center"><button type="button" data-sav-del="${sv.id}" class="text-rose-600 hover:underline">Xóa</button></td>
                </tr>
              `).join("") : `<tr><td colspan="7" class="p-6 text-center ${mutedCls}">Chưa có khoản tiết kiệm nào.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 7. BÁO CÁO & BIỂU ĐỒ
  function getReportTransactions() {
    const now = new Date();
    const today = U().todayISO();
    let from = "";
    let to = today;

    if (reportFilter.period === "day") {
      from = today;
    } else if (reportFilter.period === "week") {
      const d = new Date(now);
      d.setDate(d.getDate() - 7);
      from = d.toISOString().slice(0, 10);
    } else if (reportFilter.period === "month") {
      from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    } else if (reportFilter.period === "quarter") {
      const qStartMonth = Math.floor(now.getMonth() / 3) * 3 + 1;
      from = `${now.getFullYear()}-${String(qStartMonth).padStart(2, "0")}-01`;
    } else if (reportFilter.period === "year") {
      from = `${now.getFullYear()}-01-01`;
    } else if (reportFilter.period === "custom") {
      from = reportFilter.fromDate;
      to = reportFilter.toDate;
    } else {
      from = "";
      to = "";
    }

    return state.transactions.filter(tx => {
      if (from && (tx.date || "") < from) return false;
      if (to && (tx.date || "") > to) return false;
      return true;
    });
  }

  function renderReportsPage(portfolio, cardCls, mutedCls, inputCls) {
    const list = getReportTransactions();
    const totalChi = list.reduce((s, t) => s + U().toChi(t.weight, t.unit), 0);
    const totalCap = list.reduce((s, t) => s + U().safeNum(t.totalPaid, 0), 0);
    const avgCost = totalChi > 0 ? totalCap / totalChi : 0;

    let maxTx = null;
    const monthTotals = {};
    let curVal = 0;
    const plMode = state.settings?.plMode || "buy";

    list.forEach(t => {
      if (!maxTx || U().safeNum(t.totalPaid) > U().safeNum(maxTx.totalPaid)) maxTx = t;
      const ym = (t.date || "").slice(0, 7) || "---";
      monthTotals[ym] = (monthTotals[ym] || 0) + U().toChi(t.weight, t.unit);
      const pObj = state.prices[t.goldTypeId];
      const mkt = pObj ? (plMode === "sell" ? U().safeNum(pObj.sellPricePerChi) : U().safeNum(pObj.buyPricePerChi)) : 0;
      curVal += mkt > 0 ? U().toChi(t.weight, t.unit) * mkt : 0;
    });
    const topMonth = Object.entries(monthTotals).sort((a, b) => b[1] - a[1])[0];

    return `
      <div class="space-y-4">
        <div class="p-3 rounded-xl border ${cardCls} flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <select id="repPeriod" class="px-3 py-1.5 rounded-lg border ${inputCls}">
              <option value="all" ${reportFilter.period === "all" ? "selected" : ""}>Tất cả thời gian</option>
              <option value="day" ${reportFilter.period === "day" ? "selected" : ""}>Hôm nay</option>
              <option value="week" ${reportFilter.period === "week" ? "selected" : ""}>7 ngày gần nhất</option>
              <option value="month" ${reportFilter.period === "month" ? "selected" : ""}>Tháng này</option>
              <option value="quarter" ${reportFilter.period === "quarter" ? "selected" : ""}>Quý này</option>
              <option value="year" ${reportFilter.period === "year" ? "selected" : ""}>Năm nay</option>
              <option value="custom" ${reportFilter.period === "custom" ? "selected" : ""}>Tùy chọn khoảng ngày</option>
            </select>
            ${reportFilter.period === "custom" ? `
              <input type="date" id="repFrom" value="${reportFilter.fromDate}" class="px-2 py-1.5 rounded border ${inputCls}">
              <input type="date" id="repTo" value="${reportFilter.toDate}" class="px-2 py-1.5 rounded border ${inputCls}">
            ` : ""}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button type="button" data-gold-action="export-excel" class="px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-500/5 text-xs font-medium inline-flex items-center gap-1.5 transition"><i class="fa-regular fa-file-excel text-[#059669]"></i>Xuất Excel</button>
            <button type="button" data-gold-action="export-csv" class="px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-500/5 text-xs font-medium inline-flex items-center gap-1.5 transition"><i class="fa-solid fa-file-csv text-[#1D4ED8]"></i>Xuất CSV</button>
            <button type="button" data-gold-action="export-pdf" class="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"><i class="fa-solid fa-print text-[11px]"></i>In / PDF</button>
          </div>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tổng số giao dịch</span><b class="text-lg">${list.length}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tổng vàng đã mua</span><b class="text-lg text-amber-600">${U().formatChi(totalChi)} chỉ</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tổng tiền đã đầu tư</span><b class="text-lg">${U().formatVND(totalCap)}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Giá vốn trung bình</span><b class="text-lg">${U().formatVND(avgCost)}/chỉ</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Giá trị hiện tại</span><b class="text-lg text-amber-600">${curVal > 0 ? U().formatVND(curVal) : "Chưa có giá"}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Lãi / Lỗ</span><b class="text-lg ${curVal - totalCap >= 0 ? "text-emerald-600" : "text-rose-600"}">${curVal > 0 ? U().formatSignedVND(curVal - totalCap) : "---"}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Giao dịch lớn nhất</span><b class="text-sm">${maxTx ? `${U().formatVND(maxTx.totalPaid)} (${U().formatDateVN(maxTx.date)})` : "---"}</b></div>
          <div class="p-3.5 rounded-xl border ${cardCls}"><span class="${mutedCls} block">Tháng mua nhiều nhất</span><b class="text-sm">${topMonth ? `${topMonth[0]} (${U().formatChi(topMonth[1])} chỉ)` : "---"}</b></div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <h3 class="font-bold text-sm mb-2">Biểu đồ số lượng vàng theo tháng</h3>
            <div class="h-64"><canvas id="goldChartMonthlyQty"></canvas></div>
          </div>
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
            <h3 class="font-bold text-sm mb-2">Biểu đồ Lãi / Lỗ theo tháng</h3>
            <div class="h-64"><canvas id="goldChartMonthlyPL"></canvas></div>
          </div>
        </div>
      </div>
    `;
  }

  // 8. THƯ VIỆN HÓA ĐƠN
  function renderInvoicesPage(cardCls, mutedCls, inputCls) {
    let list = [...state.invoices];
    if (invoiceFilter.search) {
      const q = invoiceFilter.search.toLowerCase();
      list = list.filter(i =>
        (i.invoiceCode || "").toLowerCase().includes(q) ||
        (i.storeName || "").toLowerCase().includes(q) ||
        (i.fileName || "").toLowerCase().includes(q)
      );
    }
    if (invoiceFilter.date) list = list.filter(i => i.date === invoiceFilter.date);

    return `
      <div class="space-y-4">
        <div class="p-3 rounded-xl border ${cardCls} grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <input type="text" id="invSearch" value="${U().escapeHtml(invoiceFilter.search)}" placeholder="Tìm mã hóa đơn, cửa hàng..." class="px-3 py-2 rounded-lg border ${inputCls}">
          <input type="date" id="invDate" value="${invoiceFilter.date}" class="px-3 py-2 rounded-lg border ${inputCls}">
          <div class="flex items-center justify-end">
            <button type="button" data-gold-action="open-add-tx" class="px-3 py-2 rounded-lg bg-amber-600 text-white font-bold">+ Thêm giao dịch kèm hóa đơn</button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          ${list.length ? list.map(inv => {
            const isPdf = (inv.fileType || "").includes("pdf") || (inv.fileName || "").toLowerCase().endsWith(".pdf");
            return `
              <div class="p-3 rounded-xl border ${cardCls} shadow-2xs text-xs space-y-2">
                <div class="h-40 rounded-lg bg-slate-100 dark:bg-slate-900 overflow-hidden flex items-center justify-center cursor-pointer" data-inv-preview="${inv.id}">
                  ${isPdf
                    ? `<div class="text-center"><i class="fa-solid fa-file-pdf text-4xl text-rose-500"></i><div class="mt-1 font-semibold">${U().escapeHtml(inv.fileName)}</div></div>`
                    : `<img src="${inv.dataUrl}" alt="${U().escapeHtml(inv.fileName)}" class="w-full h-full object-cover">`
                  }
                </div>
                <div class="flex justify-between font-bold">
                  <span>HĐ: ${U().escapeHtml(inv.invoiceCode || "---")}</span>
                  <span>${U().formatDateVN(inv.date)}</span>
                </div>
                <div class="${mutedCls}">Cửa hàng: ${U().escapeHtml(inv.storeName || "---")}</div>
                <div class="flex gap-1.5 pt-1">
                  <button type="button" data-inv-preview="${inv.id}" class="flex-1 py-1 rounded bg-blue-100 text-blue-700 font-semibold">Phóng to</button>
                  <a href="${inv.dataUrl}" download="${U().escapeHtml(inv.fileName || "hoa-don")}" class="flex-1 py-1 rounded bg-emerald-100 text-emerald-700 font-semibold text-center">Tải về</a>
                  <button type="button" data-inv-del="${inv.id}" class="px-2.5 py-1 rounded bg-rose-100 text-rose-700 font-semibold">Xóa</button>
                </div>
              </div>
            `;
          }).join("") : `<div class="col-span-full p-8 text-center text-xs ${mutedCls}">Chưa có hóa đơn nào. Hãy tải ảnh/PDF hóa đơn khi thêm giao dịch mua vàng.</div>`}
        </div>
      </div>
    `;
  }

  // 9. CÀI ĐẶT & CỬA HÀNG
  function renderSettingsPage(cardCls, mutedCls, inputCls) {
    return `
      <div class="space-y-4 text-xs">
        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-3">
          <h3 class="font-bold text-sm">Cài đặt tính Lãi / Lỗ & Giao diện</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="block">
              <span class="font-semibold block mb-1">Chế độ tính Lãi / Lỗ</span>
              <select id="goldSettingPLMode" class="w-full px-3 py-2 rounded-lg border ${inputCls}">
                <option value="buy" ${state.settings.plMode === "buy" ? "selected" : ""}>Chế độ 1: Tính theo GIÁ MUA VÀO hiện tại (Giá trị bán lại thực tế)</option>
                <option value="sell" ${state.settings.plMode === "sell" ? "selected" : ""}>Chế độ 2: Tính theo GIÁ BÁN RA hiện tại (Giá thị trường niêm yết)</option>
              </select>
            </label>
            <label class="block">
              <span class="font-semibold block mb-1">Giao diện hiển thị</span>
              <select id="goldSettingTheme" class="w-full px-3 py-2 rounded-lg border ${inputCls}">
                <option value="light" ${state.settings.theme === "light" ? "selected" : ""}>Light Mode (Sáng)</option>
                <option value="dark" ${state.settings.theme === "dark" ? "selected" : ""}>Dark Mode (Tối)</option>
              </select>
            </label>
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-3">
          <h3 class="font-bold text-sm">Danh sách Cửa hàng / Nơi mua (Chỉ lưu dữ liệu bạn nhập)</h3>
          <form id="goldFormStore" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <input type="text" id="storeName" required placeholder="Tên cửa hàng *" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="storePhone" placeholder="Số điện thoại" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="storeAddress" placeholder="Địa chỉ" class="px-3 py-2 rounded-lg border ${inputCls}">
            <input type="text" id="storeWebsite" placeholder="Website" class="px-3 py-2 rounded-lg border ${inputCls}">
            <button type="submit" class="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold">+ Thêm cửa hàng</button>
          </form>
          <div class="space-y-1.5">
            ${state.stores.length ? state.stores.map(st => `
              <div class="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 flex justify-between items-center">
                <div>
                  <b>${U().escapeHtml(st.name)}</b> • ${U().escapeHtml(st.phone || "---")}
                  <div class="${mutedCls}">${U().escapeHtml(st.address || "")} ${st.website ? `• ${U().escapeHtml(st.website)}` : ""}</div>
                </div>
                <button type="button" data-store-del="${st.id}" class="text-rose-600 font-semibold">Xóa</button>
              </div>
            `).join("") : `<div class="${mutedCls}">Chưa có cửa hàng nào được thêm.</div>`}
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
          <h3 class="font-bold text-sm mb-2">Nhật ký hoạt động (Audit Logs)</h3>
          <div class="max-h-48 overflow-y-auto space-y-1">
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

  // 10. SAO LƯU & KHÔI PHỤC
  function renderBackupPage(cardCls, mutedCls) {
    return `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-3">
            <h3 class="font-bold text-sm">Xuất dữ liệu (Backup)</h3>
            <p class="${mutedCls}">Sao lưu toàn bộ lịch sử mua vàng, giá vàng, mục tiêu, quỹ tiết kiệm và hóa đơn.</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" data-gold-action="export-json" class="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold">Xuất JSON (Đầy đủ)</button>
              <button type="button" data-gold-action="export-excel" class="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">Xuất Excel (.xlsx)</button>
              <button type="button" data-gold-action="export-csv" class="px-4 py-2 rounded-lg bg-blue-600 text-white font-bold">Xuất CSV</button>
            </div>
          </div>

          <div class="p-4 rounded-xl border ${cardCls} shadow-2xs space-y-3">
            <h3 class="font-bold text-sm text-rose-600">Khôi phục dữ liệu (Restore)</h3>
            <p class="${mutedCls}">Chọn file sao lưu <code>.json</code> đã xuất trước đó. Lưu ý: Khôi phục dữ liệu có thể ghi đè dữ liệu hiện tại.</p>
            <input type="file" id="goldRestoreInput" accept=".json,application/json" class="block w-full text-xs">
          </div>
        </div>

        <div class="p-4 rounded-xl border ${cardCls} shadow-2xs">
          <h3 class="font-bold text-sm mb-2">Lịch sử Sao lưu / Khôi phục</h3>
          <div class="space-y-1">
            ${state.backupLogs.length ? state.backupLogs.slice(0, 20).map(b => `
              <div class="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span><b>${U().escapeHtml(b.action)}</b> (${b.records} bản ghi)</span>
                <span class="${mutedCls}">${U().escapeHtml(b.time)}</span>
              </div>
            `).join("") : `<div class="${mutedCls}">Chưa có lịch sử sao lưu.</div>`}
          </div>
        </div>
      </div>
    `;
  }

  // MODALS (Thêm/Sửa Giao dịch + Lightbox Hóa đơn)
  function renderModals(cardCls, mutedCls, inputCls) {
    return `
      <div id="goldTxModal" class="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] hidden flex items-center justify-center p-3">
        <div class="w-full max-w-2xl rounded-xl border ${cardCls} shadow-lg max-h-[92vh] flex flex-col overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
            <h3 id="goldTxModalTitle" class="font-semibold text-sm">Thêm giao dịch mua vàng</h3>
            <button type="button" data-gold-action="close-tx-modal" class="w-7 h-7 rounded-md hover:bg-slate-500/10 flex items-center justify-center text-base">&times;</button>
          </div>
          <form id="goldTxForm" class="p-4 space-y-3 text-xs overflow-y-auto flex-1">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label><span class="font-semibold block mb-1">Ngày mua *</span><input type="date" id="txDate" required class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Giờ mua</span><input type="time" id="txTime" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Loại vàng *</span>
                <select id="txGoldType" required class="w-full px-2.5 py-2 rounded-lg border ${inputCls}">
                  ${state.goldTypes.map(gt => `<option value="${gt.id}">${U().escapeHtml(gt.name)}</option>`).join("")}
                </select>
              </label>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label><span class="font-semibold block mb-1">Thương hiệu</span><input type="text" id="txBrand" placeholder="SJC, DOJI, PNJ..." class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Độ tinh khiết</span><input type="text" id="txPurity" value="99.99%" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Mã hóa đơn</span><input type="text" id="txInvoiceCode" placeholder="HD-..." class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label><span class="font-semibold block mb-1">Trọng lượng *</span><input type="number" id="txWeight" required min="0.0001" step="any" placeholder="VD: 1, 0.5, 0.3..." class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Đơn vị *</span>
                <select id="txUnit" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}">
                  <option value="chi">Chỉ</option>
                  <option value="luong">Lượng (10 chỉ)</option>
                  <option value="cay">Cây (10 chỉ)</option>
                  <option value="phan">Phân (0.1 chỉ)</option>
                  <option value="gram">Gram (3.75g = 1 chỉ)</option>
                </select>
              </label>
              <label><span class="font-semibold block mb-1 flex items-center justify-between"><span>Giá mua mỗi chỉ (₫) *</span><button type="button" id="btnFillTxLivePrice" class="text-[10px] text-emerald-600 hover:underline font-bold">Lấy giá hôm nay</button></span><input type="number" id="txPricePerChi" required min="0" step="any" placeholder="VD: 15000000" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label><span class="font-semibold block mb-1">Tổng tiền vàng</span><input type="number" id="txGoldAmount" readonly class="w-full px-2.5 py-2 rounded-lg border font-bold ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Phí (₫)</span><input type="number" id="txFee" min="0" value="0" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Chi phí khác (₫)</span><input type="number" id="txOtherCost" min="0" value="0" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1 text-amber-600">Tổng thanh toán</span><input type="number" id="txTotalPaid" readonly class="w-full px-2.5 py-2 rounded-lg border font-extrabold text-amber-600 ${inputCls}"></label>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label><span class="font-semibold block mb-1">Cửa hàng</span><input type="text" id="txStoreName" list="goldStoresDatalist" placeholder="Tên cửa hàng" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Địa chỉ cửa hàng</span><input type="text" id="txStoreAddress" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
              <label><span class="font-semibold block mb-1">Thanh toán</span>
                <select id="txPaymentMethod" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}">
                  <option value="Chuyển khoản">Chuyển khoản</option>
                  <option value="Tiền mặt">Tiền mặt</option>
                  <option value="Thẻ">Thẻ</option>
                </select>
              </label>
            </div>
            <datalist id="goldStoresDatalist">
              ${state.stores.map(st => `<option value="${U().escapeHtml(st.name)}">`).join("")}
            </datalist>
            <label class="block"><span class="font-semibold block mb-1">Ghi chú</span><input type="text" id="txNote" class="w-full px-2.5 py-2 rounded-lg border ${inputCls}"></label>
            <label class="block">
              <span class="font-semibold block mb-1">Ảnh / PDF hóa đơn (JPG, PNG, WEBP, PDF - chọn được nhiều file)</span>
              <input type="file" id="txInvoiceFiles" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf" class="w-full">
              <div id="txPendingFilesLabel" class="text-[11px] ${mutedCls} mt-1"></div>
            </label>
            <div class="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button type="button" data-gold-action="close-tx-modal" class="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium">Hủy</button>
              <button type="submit" class="px-5 py-2 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white font-semibold transition">Lưu giao dịch</button>
            </div>
          </form>
        </div>
      </div>

      <div id="goldTxDetailModal" class="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] hidden flex items-center justify-center p-3">
        <div class="w-full max-w-2xl rounded-xl border ${cardCls} shadow-lg max-h-[92vh] flex flex-col overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
            <h3 class="font-semibold text-sm flex items-center gap-2"><i class="fa-solid fa-receipt text-[#B45309]"></i> Biên lai giao dịch mua vàng</h3>
            <button type="button" data-gold-action="close-tx-detail" class="w-7 h-7 rounded-md hover:bg-slate-500/10 flex items-center justify-center text-base leading-none">&times;</button>
          </div>
          <div id="goldTxDetailBody" class="p-5 overflow-y-auto flex-1 text-xs space-y-5"></div>
        </div>
      </div>

      <div id="goldInvoicePreviewModal" class="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] hidden flex items-center justify-center p-4">
        <div class="max-w-3xl w-full bg-white dark:bg-[#111827] rounded-xl overflow-hidden shadow-lg border border-slate-200 dark:border-slate-800">
          <div class="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs">
            <span id="goldInvPreviewTitle" class="font-semibold">Hóa đơn</span>
            <button type="button" data-gold-action="close-inv-preview" class="w-7 h-7 rounded-md hover:bg-slate-500/10 flex items-center justify-center text-base">&times;</button>
          </div>
          <div id="goldInvPreviewBody" class="p-4 max-h-[80vh] overflow-auto flex justify-center"></div>
        </div>
      </div>
    `;
  }

  function autoCalcTxForm() {
    const w = U().safeNum(document.getElementById("txWeight")?.value, 0);
    const unit = document.getElementById("txUnit")?.value || "chi";
    const pricePerChi = U().safeNum(document.getElementById("txPricePerChi")?.value, 0);
    const fee = U().safeNum(document.getElementById("txFee")?.value, 0);
    const other = U().safeNum(document.getElementById("txOtherCost")?.value, 0);

    const chi = U().toChi(w, unit);
    const goldAmt = chi * pricePerChi;
    const totalPaid = goldAmt + fee + other;

    const elGoldAmt = document.getElementById("txGoldAmount");
    const elTotal = document.getElementById("txTotalPaid");
    if (elGoldAmt) elGoldAmt.value = Math.round(goldAmt);
    if (elTotal) elTotal.value = Math.round(totalPaid);
  }

  function getSuggestedBuyPriceForType(gtId, brandStr = "") {
    const b = (brandStr || "").trim().toUpperCase();
    const live = liveFeedCache?.prices;
    if (live && b) {
      let src = null;
      if (b.includes("PNJ")) {
        src = (gtId === "gt_sjc") ? (live.PQHNVM || live.PQHN24NTT) : (live.PQHN24NTT || live.PQHNVM);
      } else if (b.includes("DOJI")) {
        src = (gtId === "gt_sjc") ? (live.DOHNL || live.DOJINHTV) : (live.DOJINHTV || live.DOHNL);
      } else if (b.includes("BẢO TÍN") || b.includes("BAO TIN") || b.includes("BTMC")) {
        src = (gtId === "gt_sjc") ? (live.BTSJC || live.BT9999NTT) : (live.BT9999NTT || live.BTSJC);
      } else if (b.includes("SJC")) {
        src = (gtId === "gt_sjc") ? (live.SJL1L10 || live.VNGSJC) : (live.SJ9999 || live.SJL1L10);
      }
      if (src && src.sell) {
        return Math.round(U().safeNum(src.sell, 0) / 10);
      }
    }
    const p = state.prices?.[gtId];
    if (!p) return "";
    // Khi đi mua vàng tại tiệm, giá mình trả là Giá bán ra niêm yết của tiệm (sellPricePerChi)
    const val = U().safeNum(p.sellPricePerChi, 0) || U().safeNum(p.buyPricePerChi, 0);
    return val > 0 ? val : "";
  }

  function openTxDetailModal(tx) {
    if (!tx) return;
    const modal = document.getElementById("goldTxDetailModal");
    const body = document.getElementById("goldTxDetailBody");
    if (!modal || !body) return;

    const pl = computeTxProfitLoss(tx);
    const plCls = !pl.hasPrice ? "text-[#64748B]" : (pl.pl >= 0 ? "text-[#059669]" : "text-[#DC2626]");
    const invs = (state.invoices || []).filter(i => i.transactionId === tx.id);
    const feeTotal = U().safeNum(tx.fee, 0) + U().safeNum(tx.otherCost, 0);
    const chiWeight = U().toChi(tx.weight, tx.unit);
    const goldSubtotal = U().safeNum(tx.goldAmount, chiWeight * U().safeNum(tx.pricePerChi, 0));

    body.innerHTML = `
      <!-- ELECTRONIC RECEIPT HEADER -->
      <div class="pb-4 border-b border-dashed border-slate-300 dark:border-slate-700 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div class="text-[11px] uppercase tracking-wider text-[#64748B] font-medium">Chứng từ mua tài sản vàng</div>
          <div class="text-lg font-bold text-[#B45309] mt-0.5">${U().escapeHtml(tx.goldTypeName)}</div>
          <div class="text-xs text-[#64748B] mt-0.5">${U().escapeHtml(tx.brand || "Chưa ghi thương hiệu")} · Độ tinh khiết <b class="text-current">${U().escapeHtml(tx.purity || "99.99%")}</b></div>
        </div>
        <div class="text-right tabular-nums">
          <div class="text-[11px] text-[#64748B]">Mã HĐ: <b class="text-current">${U().escapeHtml(tx.invoiceCode || "—")}</b></div>
          <div class="font-semibold mt-0.5">${U().formatDateVN(tx.date)} ${U().escapeHtml(tx.time || "")}</div>
          <div class="text-[11px] text-[#64748B] mt-0.5">${U().escapeHtml(tx.paymentMethod || "—")}</div>
        </div>
      </div>

      <!-- TABULAR STATEMENT BREAKDOWN -->
      <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div class="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs tabular-nums">
          <div class="px-4 py-2.5 flex justify-between">
            <span class="text-[#64748B]">Khối lượng</span>
            <span class="font-semibold">${tx.weight} ${U().UNIT_LABELS[tx.unit] || tx.unit} <span class="text-[#64748B] font-normal">(${U().formatChi(chiWeight)} chỉ)</span></span>
          </div>
          <div class="px-4 py-2.5 flex justify-between">
            <span class="text-[#64748B]">Đơn giá mua / chỉ</span>
            <span class="font-semibold">${U().formatVND(tx.pricePerChi)}</span>
          </div>
          <div class="px-4 py-2.5 flex justify-between">
            <span class="text-[#64748B]">Tiền vàng</span>
            <span class="font-medium">${U().formatVND(goldSubtotal)}</span>
          </div>
          <div class="px-4 py-2.5 flex justify-between">
            <span class="text-[#64748B]">Phí &amp; chi phí khác</span>
            <span class="font-medium">${U().formatVND(feeTotal)}</span>
          </div>
          <div class="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
            <span class="font-semibold">Tổng thanh toán</span>
            <div class="text-right">
              <div class="font-bold text-base text-[#B45309]">${U().formatVND(tx.totalPaid)}</div>
              <div class="text-[11px] font-semibold ${plCls}">${pl.hasPrice ? `Lãi/Lỗ hiện tại: ${U().formatSignedVND(pl.pl)} (${U().formatPercent(pl.pct)})` : "Chưa có giá hiện tại"}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- STORE & METADATA -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
        <div><span class="text-[#64748B]">Cửa hàng:</span> <b class="ml-1">${U().escapeHtml(tx.storeName || "—")}</b></div>
        <div><span class="text-[#64748B]">Địa chỉ:</span> <b class="ml-1">${U().escapeHtml(tx.storeAddress || "—")}</b></div>
        <div class="sm:col-span-2"><span class="text-[#64748B]">Ghi chú:</span> <b class="ml-1">${U().escapeHtml(tx.note || "—")}</b></div>
      </div>

      <!-- ATTACHED INVOICES -->
      <div>
        <div class="font-semibold mb-2.5 flex items-center justify-between text-xs">
          <span><i class="fa-regular fa-image text-[#64748B] mr-1.5"></i> Hóa đơn &amp; chứng từ đính kèm (${invs.length})</span>
        </div>
        ${invs.length ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${invs.map(inv => {
              const isPdf = (inv.fileType || "").includes("pdf") || (inv.fileName || "").toLowerCase().endsWith(".pdf");
              return `
                <div class="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-900">
                  <div class="h-44 flex items-center justify-center cursor-pointer overflow-hidden" data-detail-inv-id="${inv.id}">
                    ${isPdf
                      ? `<div class="text-center p-3"><i class="fa-regular fa-file-pdf text-3xl text-[#DC2626]"></i><div class="mt-1.5 font-medium">${U().escapeHtml(inv.fileName)}</div></div>`
                      : `<img src="${inv.dataUrl}" alt="${U().escapeHtml(inv.fileName)}" class="w-full h-full object-contain">`
                    }
                  </div>
                  <div class="px-3 py-2 flex items-center justify-between text-[11px] border-t border-slate-200 dark:border-slate-700">
                    <span class="truncate max-w-[140px]">${U().escapeHtml(inv.fileName)}</span>
                    <div class="flex gap-2.5 shrink-0">
                      <button type="button" data-detail-inv-id="${inv.id}" class="text-[#1D4ED8] font-semibold hover:underline">Phóng to</button>
                      <a href="${inv.dataUrl}" download="${U().escapeHtml(inv.fileName || "hoa-don")}" class="text-[#059669] font-semibold hover:underline">Tải về</a>
                    </div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div class="p-4 text-center rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[#64748B]">Chưa có ảnh hóa đơn đính kèm cho giao dịch này.</div>`}
      </div>

      <div class="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
        <button type="button" id="btnDetailEditTx" class="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold transition">Sửa giao dịch</button>
        <button type="button" data-gold-action="close-tx-detail" class="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-500/5 transition">Đóng</button>
      </div>
    `;

    body.querySelectorAll("[data-gold-action='close-tx-detail']").forEach(el => {
      el.addEventListener("click", () => modal.classList.add("hidden"));
    });
    body.querySelector("#btnDetailEditTx")?.addEventListener("click", () => {
      modal.classList.add("hidden");
      openTxModal(tx);
    });
    body.querySelectorAll("[data-detail-inv-id]").forEach(el => {
      el.addEventListener("click", () => {
        const inv = state.invoices.find(i => i.id === el.getAttribute("data-detail-inv-id"));
        if (!inv) return;
        const pModal = document.getElementById("goldInvoicePreviewModal");
        const pBody = document.getElementById("goldInvPreviewBody");
        document.getElementById("goldInvPreviewTitle").innerText = `${inv.fileName} (${inv.invoiceCode || "Hóa đơn"})`;
        const isPdf = (inv.fileType || "").includes("pdf") || (inv.fileName || "").toLowerCase().endsWith(".pdf");
        pBody.innerHTML = isPdf
          ? `<iframe src="${inv.dataUrl}" class="w-full h-[70vh] rounded"></iframe>`
          : `<img src="${inv.dataUrl}" class="max-w-full max-h-[75vh] rounded">`;
        pModal?.classList.remove("hidden");
      });
    });

    modal.classList.remove("hidden");
  }

  function openTxModal(tx = null) {
    editingTxId = tx ? tx.id : null;
    pendingUploadedFiles = [];
    const modal = document.getElementById("goldTxModal");
    if (!modal) return;
    const defaultGtId = tx ? tx.goldTypeId : (state.goldTypes[0]?.id || "");
    document.getElementById("goldTxModalTitle").innerText = tx ? "Cập nhật giao dịch mua vàng" : "Thêm giao dịch mua vàng";
    document.getElementById("txDate").value = tx ? tx.date : U().todayISO();
    document.getElementById("txTime").value = tx ? (tx.time || "") : U().nowTimeHM();
    document.getElementById("txGoldType").value = defaultGtId;
    document.getElementById("txBrand").value = tx ? (tx.brand || "") : (state.goldTypes.find(g => g.id === defaultGtId)?.defaultBrand || "");
    document.getElementById("txPurity").value = tx ? (tx.purity || "99.99%") : "99.99%";
    document.getElementById("txInvoiceCode").value = tx ? (tx.invoiceCode || "") : "";
    document.getElementById("txWeight").value = tx ? tx.weight : "";
    document.getElementById("txUnit").value = tx ? tx.unit : "chi";
    document.getElementById("txPricePerChi").value = tx ? tx.pricePerChi : getSuggestedBuyPriceForType(defaultGtId);
    document.getElementById("txFee").value = tx ? (tx.fee || 0) : 0;
    document.getElementById("txOtherCost").value = tx ? (tx.otherCost || 0) : 0;
    document.getElementById("txStoreName").value = tx ? (tx.storeName || "") : "";
    document.getElementById("txStoreAddress").value = tx ? (tx.storeAddress || "") : "";
    document.getElementById("txPaymentMethod").value = tx ? (tx.paymentMethod || "Chuyển khoản") : "Chuyển khoản";
    document.getElementById("txNote").value = tx ? (tx.note || "") : "";
    document.getElementById("txPendingFilesLabel").innerText = "";
    autoCalcTxForm();
    modal.classList.remove("hidden");
  }

  function exportToExcel(rows, filename) {
    if (typeof global.XLSX === "undefined") {
      U().showGoldToast("⚠️ Thiếu thư viện XLSX để xuất Excel.", "error");
      return;
    }
    const ws = global.XLSX.utils.json_to_sheet(rows);
    const wb = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(wb, ws, "GiaoDichVang");
    global.XLSX.writeFile(wb, filename);
  }

  function exportToCSV(rows, filename) {
    if (!rows.length) {
      U().showGoldToast("Không có dữ liệu để xuất CSV.", "info");
      return;
    }
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(","),
      ...rows.map(r => headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","))
    ].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  }

  function bindEvents() {
    const root = getContainer();
    if (!root) return;

    // Navigation
    root.querySelectorAll("[data-gold-nav]").forEach(btn => {
      btn.addEventListener("click", () => {
        activePage = btn.getAttribute("data-gold-nav");
        render();
      });
    });

    // Top & quick actions
    root.querySelectorAll("[data-gold-action]").forEach(btn => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-gold-action");
        if (act === "open-add-tx") openTxModal(null);
        else if (act === "fetch-live-prices") fetchLiveGoldPrices(false);
        else if (act === "close-tx-modal") document.getElementById("goldTxModal")?.classList.add("hidden");
        else if (act === "close-tx-detail") document.getElementById("goldTxDetailModal")?.classList.add("hidden");
        else if (act === "close-inv-preview") document.getElementById("goldInvoicePreviewModal")?.classList.add("hidden");
        else if (act === "toggle-theme") {
          state.settings.theme = state.settings.theme === "dark" ? "light" : "dark";
          persistAndRender("Đổi giao diện", state.settings.theme);
        } else if (act === "seed-demo") {
          S().seedDemoData(state);
          persistAndRender();
          U().showGoldToast("Đã nạp dữ liệu mẫu (đánh dấu DEMO).");
        } else if (act === "clear-demo") {
          if (confirm("Xóa toàn bộ dữ liệu DEMO? Dữ liệu thật của bạn sẽ được giữ nguyên.")) {
            S().clearDemoData(state);
            persistAndRender();
            U().showGoldToast("Đã xóa toàn bộ dữ liệu DEMO.");
          }
        } else if (act === "export-json") {
          const payload = JSON.stringify(state, null, 2);
          const blob = new Blob([payload], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `gold_backup_${U().todayISO()}.json`;
          a.click();
          state.backupLogs.unshift({ action: "EXPORT_JSON", records: state.transactions.length, time: U().nowDisplayDateTime() });
          persistAndRender("Sao lưu JSON", `${state.transactions.length} giao dịch`);
          U().showGoldToast("Đã xuất bản sao lưu JSON thành công.");
        } else if (act === "export-excel" || act === "export-csv") {
          const rows = state.transactions.map(t => ({
            Ngay: t.date,
            Gio: t.time || "",
            LoaiVang: t.goldTypeName,
            ThuongHieu: t.brand || "",
            KhoiLuong: t.weight,
            DonVi: U().UNIT_LABELS[t.unit] || t.unit,
            QuyDoiChi: Number(U().toChi(t.weight, t.unit).toFixed(4)),
            GiaMoiChi: t.pricePerChi,
            Phi: t.fee || 0,
            TongThanhToan: t.totalPaid,
            CuaHang: t.storeName || "",
            MaHoaDon: t.invoiceCode || "",
            GhiChu: t.note || ""
          }));
          if (act === "export-excel") exportToExcel(rows, `bao_cao_vang_${U().todayISO()}.xlsx`);
          else exportToCSV(rows, `bao_cao_vang_${U().todayISO()}.csv`);
          state.backupLogs.unshift({ action: act.toUpperCase(), records: rows.length, time: U().nowDisplayDateTime() });
          persistAndRender("Xuất báo cáo", act);
        } else if (act === "export-pdf") {
          window.print();
        }
      });
    });

    // Transaction form auto-calc & files
    ["txWeight", "txUnit", "txPricePerChi", "txFee", "txOtherCost"].forEach(id => {
      document.getElementById(id)?.addEventListener("input", autoCalcTxForm);
      document.getElementById(id)?.addEventListener("change", autoCalcTxForm);
    });

    document.getElementById("txGoldType")?.addEventListener("change", (e) => {
      if (editingTxId) return;
      const gtId = e.target.value;
      const gtObj = state.goldTypes.find(g => g.id === gtId);
      const brandEl = document.getElementById("txBrand");
      if (brandEl && gtObj?.defaultBrand) {
        brandEl.value = gtObj.defaultBrand;
      }
      const suggested = getSuggestedBuyPriceForType(gtId, brandEl?.value || "");
      const priceEl = document.getElementById("txPricePerChi");
      if (priceEl && suggested !== "") {
        priceEl.value = suggested;
        autoCalcTxForm();
      }
    });

    document.getElementById("txBrand")?.addEventListener("change", (e) => {
      if (editingTxId) return;
      const gtId = document.getElementById("txGoldType")?.value;
      const suggested = getSuggestedBuyPriceForType(gtId, e.target.value);
      const priceEl = document.getElementById("txPricePerChi");
      if (priceEl && suggested !== "") {
        priceEl.value = suggested;
        autoCalcTxForm();
      }
    });

    document.getElementById("btnFillTxLivePrice")?.addEventListener("click", async () => {
      const gtId = document.getElementById("txGoldType")?.value;
      const brandVal = document.getElementById("txBrand")?.value || "";
      if (!liveFeedCache) {
        await fetchLiveGoldPrices(true, true);
      }
      const suggested = getSuggestedBuyPriceForType(gtId, brandVal);
      const priceEl = document.getElementById("txPricePerChi");
      if (priceEl && suggested !== "") {
        priceEl.value = suggested;
        autoCalcTxForm();
        U().showGoldToast(`✅ Đã điền giá bán ra hôm nay: ${U().formatVND(suggested)}/chỉ`);
      } else {
        U().showGoldToast("⚠️ Chưa có giá cho loại vàng này, hãy nhập tay hoặc cập nhật ở mục Giá vàng.", "info");
      }
    });

    document.getElementById("txInvoiceFiles")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      pendingUploadedFiles = [];
      for (const f of files) {
        const dataUrl = await new Promise((res) => {
          const r = new FileReader();
          r.onload = () => res(r.result);
          r.readAsDataURL(f);
        });
        pendingUploadedFiles.push({ fileName: f.name, fileType: f.type, dataUrl });
      }
      const lbl = document.getElementById("txPendingFilesLabel");
      if (lbl) lbl.innerText = pendingUploadedFiles.length ? `Đã chọn ${pendingUploadedFiles.length} file hóa đơn.` : "";
    });

    document.getElementById("goldTxForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      autoCalcTxForm();
      const gtId = document.getElementById("txGoldType").value;
      const gtObj = state.goldTypes.find(g => g.id === gtId);
      const weight = U().safeNum(document.getElementById("txWeight").value, 0);
      const unit = document.getElementById("txUnit").value;
      const pricePerChi = U().safeNum(document.getElementById("txPricePerChi").value, 0);
      const fee = U().safeNum(document.getElementById("txFee").value, 0);
      const otherCost = U().safeNum(document.getElementById("txOtherCost").value, 0);
      const chi = U().toChi(weight, unit);
      const goldAmount = chi * pricePerChi;
      const totalPaid = goldAmount + fee + otherCost;

      const txObj = {
        id: editingTxId || U().genId("tx"),
        isDemo: false,
        date: document.getElementById("txDate").value,
        time: document.getElementById("txTime").value,
        goldTypeId: gtId,
        goldTypeName: gtObj ? gtObj.name : "Vàng",
        brand: document.getElementById("txBrand").value.trim(),
        purity: document.getElementById("txPurity").value.trim() || "99.99%",
        weight,
        unit,
        pricePerChi,
        goldAmount,
        fee,
        otherCost,
        totalPaid,
        storeName: document.getElementById("txStoreName").value.trim(),
        storeAddress: document.getElementById("txStoreAddress").value.trim(),
        paymentMethod: document.getElementById("txPaymentMethod").value,
        invoiceCode: document.getElementById("txInvoiceCode").value.trim(),
        note: document.getElementById("txNote").value.trim()
      };

      if (editingTxId) {
        const idx = state.transactions.findIndex(t => t.id === editingTxId);
        if (idx >= 0) state.transactions[idx] = txObj;
      } else {
        state.transactions.push(txObj);
      }

      pendingUploadedFiles.forEach(f => {
        state.invoices.push({
          id: U().genId("inv"),
          transactionId: txObj.id,
          invoiceCode: txObj.invoiceCode,
          date: txObj.date,
          storeName: txObj.storeName,
          fileName: f.fileName,
          fileType: f.fileType,
          dataUrl: f.dataUrl,
          createdAt: U().nowDisplayDateTime()
        });
      });

      document.getElementById("goldTxModal")?.classList.add("hidden");
      persistAndRender(editingTxId ? "Sửa giao dịch" : "Thêm giao dịch", `${txObj.goldTypeName} - ${txObj.weight} ${txObj.unit}`);
      U().showGoldToast("Đã lưu giao dịch mua vàng.");
      openTxDetailModal(txObj);
    });

    // Transaction row actions
    root.querySelectorAll("[data-tx-action]").forEach(btn => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-tx-action");
        const id = btn.getAttribute("data-tx-id");
        const tx = state.transactions.find(t => t.id === id);
        if (!tx) return;
        if (act === "edit") openTxModal(tx);
        else if (act === "view") {
          openTxDetailModal(tx);
        } else if (act === "duplicate") {
          const copy = Object.assign({}, tx, { id: U().genId("tx"), date: U().todayISO(), isDemo: false });
          state.transactions.push(copy);
          persistAndRender("Nhân bản giao dịch", tx.goldTypeName);
          U().showGoldToast("Đã nhân bản giao dịch.");
        } else if (act === "delete") {
          if (confirm(`Xóa giao dịch mua "${tx.goldTypeName}" ngày ${U().formatDateVN(tx.date)}?`)) {
            state.transactions = state.transactions.filter(t => t.id !== id);
            state.invoices = state.invoices.filter(i => i.transactionId !== id);
            persistAndRender("Xóa giao dịch", tx.goldTypeName);
            U().showGoldToast("Đã xóa giao dịch.");
          }
        } else if (act === "invoices") {
          invoiceFilter.search = tx.invoiceCode || "";
          activePage = "invoices";
          render();
        }
      });
    });

    // Transaction filters & pagination
    const bindTxFilter = (id, key, evt = "change") => {
      document.getElementById(id)?.addEventListener(evt, (e) => {
        txFilter[key] = e.target.value;
        txFilter.page = 1;
        render();
      });
    };
    bindTxFilter("txSearch", "search", "change");
    bindTxFilter("txFromDate", "fromDate");
    bindTxFilter("txToDate", "toDate");
    bindTxFilter("txFilterType", "goldTypeId");
    bindTxFilter("txFilterStore", "storeName");
    bindTxFilter("txFilterBrand", "brand");
    bindTxFilter("txSortBy", "sortBy");

    root.querySelectorAll("[data-tx-page]").forEach(btn => {
      btn.addEventListener("click", () => {
        txFilter.page = Math.max(1, parseInt(btn.getAttribute("data-tx-page"), 10) || 1);
        render();
      });
    });

    // Add gold type
    document.getElementById("goldFormAddType")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("gtName").value.trim();
      if (!name) return;
      state.goldTypes.push({
        id: U().genId("gt"),
        name,
        defaultBrand: document.getElementById("gtBrand").value.trim(),
        purity: document.getElementById("gtPurity").value.trim() || "99.99%"
      });
      persistAndRender("Thêm loại vàng", name);
      U().showGoldToast("✅ Đã thêm loại vàng mới.");
    });

    // Price update
    document.getElementById("goldFormPrice")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const gtId = document.getElementById("priceGoldType").value;
      const gtObj = state.goldTypes.find(g => g.id === gtId);
      const buy = U().safeNum(document.getElementById("priceBuy").value, 0);
      const sell = U().safeNum(document.getElementById("priceSell").value, 0);
      const source = document.getElementById("priceSource").value.trim() || "Nhập thủ công";
      const note = document.getElementById("priceNote").value.trim();
      const nowStr = U().nowDisplayDateTime();

      const rec = {
        goldTypeId: gtId,
        goldTypeName: gtObj ? gtObj.name : gtId,
        buyPricePerChi: buy,
        sellPricePerChi: sell,
        unit: "chi",
        updatedAt: nowStr,
        source,
        note,
        isDemo: false
      };
      state.prices[gtId] = rec;
      state.priceHistory.unshift(Object.assign({ id: U().genId("ph") }, rec));
      persistAndRender("Cập nhật giá vàng", `${rec.goldTypeName}: Mua ${U().formatVND(buy)}`);
      U().showGoldToast("✅ Đã cập nhật giá vàng!");
    });

    // Goals
    document.getElementById("goldFormGoal")?.addEventListener("submit", (e) => {
      e.preventDefault();
      state.goals.push({
        id: U().genId("goal"),
        title: document.getElementById("goalTitle").value.trim(),
        targetChi: U().safeNum(document.getElementById("goalTargetChi").value, 0),
        targetAmount: U().safeNum(document.getElementById("goalTargetAmount").value, 0),
        deadline: document.getElementById("goalDeadline").value,
        createdAt: U().todayISO()
      });
      persistAndRender("Thêm mục tiêu mua vàng");
      U().showGoldToast("🎯 Đã lưu kế hoạch mua vàng.");
    });
    root.querySelectorAll("[data-goal-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-goal-del");
        state.goals = state.goals.filter(g => g.id !== id);
        persistAndRender("Xóa mục tiêu");
      });
    });

    // Savings
    document.getElementById("goldFormSaving")?.addEventListener("submit", (e) => {
      e.preventDefault();
      state.savings.push({
        id: U().genId("sav"),
        depositDate: document.getElementById("savDate").value,
        amount: U().safeNum(document.getElementById("savAmount").value, 0),
        source: document.getElementById("savSource").value.trim(),
        bank: document.getElementById("savBank").value.trim(),
        termMonths: U().safeNum(document.getElementById("savTerm").value, 0),
        maturityDate: document.getElementById("savMaturity").value,
        interestAmount: U().safeNum(document.getElementById("savInterest").value, 0),
        status: "Đang gửi"
      });
      persistAndRender("Thêm quỹ tiết kiệm mua vàng");
      U().showGoldToast("🏦 Đã thêm khoản tiết kiệm.");
    });
    root.querySelectorAll("[data-sav-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-sav-del");
        state.savings = state.savings.filter(sv => sv.id !== id);
        persistAndRender("Xóa khoản tiết kiệm");
      });
    });

    // Reports filter
    document.getElementById("repPeriod")?.addEventListener("change", (e) => {
      reportFilter.period = e.target.value;
      render();
    });
    document.getElementById("repFrom")?.addEventListener("change", (e) => { reportFilter.fromDate = e.target.value; render(); });
    document.getElementById("repTo")?.addEventListener("change", (e) => { reportFilter.toDate = e.target.value; render(); });

    // Invoices filter & preview
    document.getElementById("invSearch")?.addEventListener("change", (e) => { invoiceFilter.search = e.target.value; render(); });
    document.getElementById("invDate")?.addEventListener("change", (e) => { invoiceFilter.date = e.target.value; render(); });
    root.querySelectorAll("[data-inv-preview]").forEach(el => {
      el.addEventListener("click", () => {
        const inv = state.invoices.find(i => i.id === el.getAttribute("data-inv-preview"));
        if (!inv) return;
        const modal = document.getElementById("goldInvoicePreviewModal");
        const body = document.getElementById("goldInvPreviewBody");
        document.getElementById("goldInvPreviewTitle").innerText = `${inv.fileName} (${inv.invoiceCode || "Hóa đơn"})`;
        const isPdf = (inv.fileType || "").includes("pdf") || (inv.fileName || "").toLowerCase().endsWith(".pdf");
        body.innerHTML = isPdf
          ? `<iframe src="${inv.dataUrl}" class="w-full h-[70vh] rounded"></iframe>`
          : `<img src="${inv.dataUrl}" class="max-w-full max-h-[75vh] rounded">`;
        modal?.classList.remove("hidden");
      });
    });
    root.querySelectorAll("[data-inv-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!confirm("Xóa hóa đơn này?")) return;
        const id = btn.getAttribute("data-inv-del");
        state.invoices = state.invoices.filter(i => i.id !== id);
        persistAndRender("Xóa hóa đơn");
      });
    });

    // Settings & Stores
    document.getElementById("goldSettingPLMode")?.addEventListener("change", (e) => {
      state.settings.plMode = e.target.value;
      persistAndRender("Đổi chế độ Lãi/Lỗ", e.target.value);
    });
    document.getElementById("goldSettingTheme")?.addEventListener("change", (e) => {
      state.settings.theme = e.target.value;
      persistAndRender("Đổi giao diện", e.target.value);
    });
    document.getElementById("goldFormStore")?.addEventListener("submit", (e) => {
      e.preventDefault();
      state.stores.push({
        id: U().genId("st"),
        name: document.getElementById("storeName").value.trim(),
        phone: document.getElementById("storePhone").value.trim(),
        address: document.getElementById("storeAddress").value.trim(),
        website: document.getElementById("storeWebsite").value.trim()
      });
      persistAndRender("Thêm cửa hàng");
    });
    root.querySelectorAll("[data-store-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-store-del");
        state.stores = state.stores.filter(s => s.id !== id);
        persistAndRender("Xóa cửa hàng");
      });
    });

    // Restore JSON
    document.getElementById("goldRestoreInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!confirm("⚠️ CẢNH BÁO: Khôi phục dữ liệu có thể ghi đè dữ liệu hiện tại. Bạn có chắc chắn muốn tiếp tục?")) {
        e.target.value = "";
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.transactions)) {
          throw new Error("File JSON không hợp lệ");
        }
        state = Object.assign(S().createEmptyState(), parsed);
        state.backupLogs.unshift({ action: "RESTORE_JSON", records: state.transactions.length, time: U().nowDisplayDateTime() });
        persistAndRender("Khôi phục dữ liệu", `${state.transactions.length} giao dịch`);
        U().showGoldToast("✅ Restore dữ liệu thành công!");
      } catch (err) {
        U().showGoldToast("❌ File sao lưu không hợp lệ: " + err.message, "error");
      }
    });
  }

  global.GoldApp = {
    init() {
      refreshState();
      render();
      if (!liveFeedCache) {
        fetchLiveGoldPrices(true);
      }
    },
    reloadForCurrentEmployee() {
      refreshState();
      render();
    },
    fetchLiveGoldPrices,
    openAddTransaction() {
      activePage = "transactions";
      render();
      openTxModal(null);
    }
  };
})(window);
