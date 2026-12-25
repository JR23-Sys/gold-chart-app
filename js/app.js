/**
 * GOLD_CHART_APP - Main Application Controller (Tahap 1 + 2 + 3 + 4)
 * ==================================================================
 * - 100% Offline (TradingView Lightweight Charts v5 local bundle)
 * - Auto 2Y Desktop / 3M iPad dataset + CSV Import + Sample fallback
 * - Multi-Timeframe M1-D1 + XM Auto GMT+2/+3 Broker Offset
 * - Session Highlight (M1-H1) & MT5-Style Period Separators
 * - Built-in Indicators: Bollinger Bands (BB) & Moving Average / EMA (3 slots)
 * - Bar Replay Engine (Cut Point, M1 candle-growth & Active-TF modes)
 * - Drawing Tools + Fib Checklist (0-4.236) + RR Simulation (Lot/Lev/Equity/Margin)
 * - Auto-save localStorage + Save/Load Layout JSON
 */

(function () {
  "use strict";

  const STORAGE_KEY = "gold_chart_app_settings_v4";
  const DRAWINGS_STORAGE_KEY = "gold_chart_app_drawings_v1";

  function getDefaultSettings() {
    return {
      theme: "light",
      chartType: "candlestick",
      timeframe: "H1",
      brokerOffset: "xm_auto",
      sessionEnabled: true,
      sessionOpacity: 0.085,
      sessionVisibility: { asia: true, london: true, ny: true },
      periodSeparatorEnabled: true,
      replayBarVisible: true,
      replaySpeed: 2,
      replayStepMode: "m1",
      riskUsd: 50,
      contractSize: 100,
      equity: 1000,
      leverage: 500,
      pointerMode: "crosshair",
      fibTemplate: GoldDrawingManager.cloneFibTemplate(
        GoldDrawingManager.DEFAULT_FIB_TEMPLATE
      ),
      drawingLineWidths: {
        trendline: 2,
        hline: 2,
        rect: 1,
        fib: 1,
        three_line_box: 2,
      },
      rectTemplates: [],
      tlbTemplates: [],
      tlbDefaults: { ...GoldDrawingManager.DEFAULT_THREE_LINE_DEFAULTS },
      indicators: GoldIndicators.normalizeConfig(null),
      colors: {
        upColor: "#089981",
        downColor: "#f23645",
        wickUpColor: "#089981",
        wickDownColor: "#f23645",
        lineColor: "#2962ff",
      },
    };
  }

  const COLOR_PRESETS = {
    tradingview: {
      upColor: "#089981",
      downColor: "#f23645",
      wickUpColor: "#089981",
      wickDownColor: "#f23645",
      lineColor: "#2962ff",
    },
    monochrome: {
      upColor: "#ffffff",
      downColor: "#1e222d",
      wickUpColor: "#1e222d",
      wickDownColor: "#1e222d",
      lineColor: "#1e222d",
    },
    classic_mt5: {
      upColor: "#26a69a",
      downColor: "#ef5350",
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
      lineColor: "#d99b1e",
    },
  };

  const TOOL_LABELS = {
    trendline: "Trendline",
    hline: "Horizontal Line",
    rect: "Kotak Zona",
    three_line_box: "3-Line Box",
    fib: "Fibonacci",
    text: "Catatan Teks",
    long_rr: "Long RR (Buy)",
    short_rr: "Short RR (Sell)",
  };

  let settings = null;
  let rawDataset = null;
  let resampledCache = new Map();
  let activeResampled = null;
  let isCrosshairHovering = false;

  const replay = {
    active: false,
    selectingCut: false,
    playing: false,
    m1Index: -1,
    timerId: null,
  };

  let chart = null;
  let mainSeries = null;
  let sessionPrimitive = null;
  let periodSeparatorPrimitive = null;
  let indicatorManager = null;
  let paperTrading = null;
  let drawingManager = null;
  let resizeObserver = null;
  let modalState = null;
  let selectedPendingType = "BUY_LIMIT";

  const dom = {};

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeSettings(parsed) {
    const def = getDefaultSettings();
    if (!parsed || typeof parsed !== "object") return def;
    return {
      ...def,
      ...parsed,
      sessionVisibility: {
        ...def.sessionVisibility,
        ...(parsed.sessionVisibility || {}),
      },
      colors: {
        ...def.colors,
        ...(parsed.colors || {}),
      },
      fibTemplate:
        Array.isArray(parsed.fibTemplate) && parsed.fibTemplate.length > 0
          ? GoldDrawingManager.cloneFibTemplate(parsed.fibTemplate)
          : def.fibTemplate,
      drawingLineWidths: {
        ...def.drawingLineWidths,
        ...(parsed.drawingLineWidths || {}),
      },
      rectTemplates: Array.isArray(parsed.rectTemplates)
        ? deepClone(parsed.rectTemplates)
        : [],
      tlbTemplates: Array.isArray(parsed.tlbTemplates)
        ? deepClone(parsed.tlbTemplates)
        : [],
      tlbDefaults: {
        ...def.tlbDefaults,
        ...(parsed.tlbDefaults || {}),
      },
      pointerMode: parsed.pointerMode === "cursor" ? "cursor" : "crosshair",
      indicators: GoldIndicators.normalizeConfig(parsed.indicators),
    };
  }

  function loadSettings() {
    try {
      const saved =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem("gold_chart_app_settings_v2") ||
        localStorage.getItem("gold_chart_app_settings_v1");
      if (!saved) return getDefaultSettings();
      return mergeSettings(JSON.parse(saved));
    } catch (_) {
      return getDefaultSettings();
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function loadSavedDrawings() {
    try {
      const raw = localStorage.getItem(DRAWINGS_STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveDrawingsToStorage(list) {
    try {
      localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(list || []));
    } catch (_) {}
  }

  function cacheDom() {
    dom.chartStage = document.getElementById("chart-stage");
    dom.chartContainer = document.getElementById("chart-container");
    dom.symbolName = document.getElementById("symbol-name");
    dom.sourceBadge = document.getElementById("source-badge");
    dom.tfButtons = Array.from(document.querySelectorAll(".tf-btn"));
    dom.btnCandle = document.getElementById("btn-type-candle");
    dom.btnLine = document.getElementById("btn-type-line");
    dom.btnSession = document.getElementById("btn-session-toggle");
    dom.btnPeriod = document.getElementById("btn-period-toggle");
    dom.btnIndicators = document.getElementById("btn-indicators");
    dom.indCountBadge = document.getElementById("ind-count-badge");
    dom.btnReplayToggle = document.getElementById("btn-replay-toggle");
    dom.btnPaperAccount = document.getElementById("btn-paper-account");
    dom.btnPaperLabel = document.getElementById("btn-paper-label");
    dom.acctLiveDot = document.getElementById("acct-live-dot");
    dom.btnJournalToggle = document.getElementById("btn-journal-toggle");
    dom.journalCountBadge = document.getElementById("journal-count-badge");

    // Paper Trading Panel, Order Tools & Backtest Journal
    dom.paperBackdrop = document.getElementById("paper-backdrop");
    dom.paperPanel = document.getElementById("paper-panel");
    dom.btnClosePaper = document.getElementById("btn-close-paper");
    dom.paperEnabled = document.getElementById("paper-enabled");
    dom.paperValBalance = document.getElementById("paper-val-balance");
    dom.paperValEquity = document.getElementById("paper-val-equity");
    dom.paperValFloating = document.getElementById("paper-val-floating");
    dom.paperValMargin = document.getElementById("paper-val-margin");
    dom.paperValFreeMargin = document.getElementById("paper-val-freemargin");
    dom.paperValPnl = document.getElementById("paper-val-pnl");
    dom.paperValWinRate = document.getElementById("paper-val-winrate");
    dom.paperInitialEquity = document.getElementById("paper-initial-equity");
    dom.paperLeverage = document.getElementById("paper-leverage");
    dom.paperSpreadLabel = document.getElementById("paper-spread-label");
    dom.paperSpread = document.getElementById("paper-spread");
    dom.paperPosHeader = document.getElementById("paper-pos-header");
    dom.paperPosList = document.getElementById("paper-pos-list");
    dom.btnPaperOpenJournal = document.getElementById("btn-paper-open-journal");
    dom.btnPaperReset = document.getElementById("btn-paper-reset");

    dom.btnOrderInstant = document.getElementById("btn-order-instant");
    dom.btnOrderPending = document.getElementById("btn-order-pending");
    dom.instantOrderPopover = document.getElementById("instant-order-popover");
    dom.btnCloseInstant = document.getElementById("btn-close-instant");
    dom.btnExecSell = document.getElementById("btn-exec-sell");
    dom.btnExecBuy = document.getElementById("btn-exec-buy");
    dom.instantBidPrice = document.getElementById("instant-bid-price");
    dom.instantAskPrice = document.getElementById("instant-ask-price");
    dom.instantSpreadInfo = document.getElementById("instant-spread-info");
    dom.instantMarginInfo = document.getElementById("instant-margin-info");
    dom.instantLot = document.getElementById("instant-lot");
    dom.instantSl = document.getElementById("instant-sl");
    dom.instantTp = document.getElementById("instant-tp");
    dom.instantNote = document.getElementById("instant-note");

    dom.pendingOrderPopover = document.getElementById("pending-order-popover");
    dom.btnClosePending = document.getElementById("btn-close-pending");
    dom.pendingTypeButtons = Array.from(document.querySelectorAll(".pend-type-btn"));
    dom.pendingLot = document.getElementById("pending-lot");
    dom.pendingSlDist = document.getElementById("pending-sl-dist");
    dom.pendingTpDist = document.getElementById("pending-tp-dist");
    dom.pendingNote = document.getElementById("pending-note");
    dom.btnPlacePendingMode = document.getElementById("btn-place-pending-mode");
    dom.pendingBanner = document.getElementById("pending-banner");
    dom.pendingBannerText = document.getElementById("pending-banner-text");
    dom.btnCancelPending = document.getElementById("btn-cancel-pending");

    dom.journalDrawer = document.getElementById("journal-drawer");
    dom.btnCloseJournal = document.getElementById("btn-close-journal");
    dom.btnExportJournalCsv = document.getElementById("btn-export-journal-csv");
    dom.btnResetJournal = document.getElementById("btn-reset-journal");
    dom.jStatTotal = document.getElementById("j-stat-total");
    dom.jStatWl = document.getElementById("j-stat-wl");
    dom.jStatWr = document.getElementById("j-stat-wr");
    dom.jStatPnl = document.getElementById("j-stat-pnl");
    dom.jStatPf = document.getElementById("j-stat-pf");
    dom.jStatDd = document.getElementById("j-stat-dd");
    dom.journalTableBody = document.getElementById("journal-table-body");
    dom.offsetSelect = document.getElementById("broker-offset-select");
    dom.settingsOffsetSelect = document.getElementById("settings-offset-select");
    dom.btnLoadLocal = document.getElementById("btn-load-local");
    dom.btnImportCsv = document.getElementById("btn-import-csv");
    dom.csvFileInput = document.getElementById("csv-file-input");
    dom.btnLoadSample = document.getElementById("btn-load-sample");
    dom.btnLayoutMenu = document.getElementById("btn-layout-menu");
    dom.layoutDropdown = document.getElementById("layout-dropdown");
    dom.menuSaveJson = document.getElementById("menu-save-json");
    dom.menuLoadJson = document.getElementById("menu-load-json");
    dom.jsonFileInput = document.getElementById("json-file-input");
    dom.btnSettings = document.getElementById("btn-settings");
    dom.btnCloseSettings = document.getElementById("btn-close-settings");
    dom.settingsPanel = document.getElementById("settings-panel");
    dom.settingsBackdrop = document.getElementById("settings-backdrop");
    dom.btnResetSettings = document.getElementById("btn-reset-settings");

    // Indicators Panel
    dom.indicatorsBackdrop = document.getElementById("indicators-backdrop");
    dom.indicatorsPanel = document.getElementById("indicators-panel");
    dom.btnCloseIndicators = document.getElementById("btn-close-indicators");
    dom.btnResetIndicators = document.getElementById("btn-reset-indicators");
    dom.indBbEnabled = document.getElementById("ind-bb-enabled");
    dom.indBbFill = document.getElementById("ind-bb-fill");
    dom.indBbPeriod = document.getElementById("ind-bb-period");
    dom.indBbStdDev = document.getElementById("ind-bb-stddev");
    dom.indBbSource = document.getElementById("ind-bb-source");
    dom.indBbWidth = document.getElementById("ind-bb-width");
    dom.indBbUpperColor = document.getElementById("ind-bb-upper-color");
    dom.indBbMidColor = document.getElementById("ind-bb-mid-color");
    dom.indBbLowerColor = document.getElementById("ind-bb-lower-color");
    dom.indMaSlots = document.getElementById("ind-ma-slots");
    dom.indicatorLegend = document.getElementById("indicator-legend");

    // Theme & Color inputs
    dom.themeCards = Array.from(document.querySelectorAll(".theme-card"));
    dom.inpUpColor = document.getElementById("color-up");
    dom.inpDownColor = document.getElementById("color-down");
    dom.inpWickUp = document.getElementById("color-wick-up");
    dom.inpWickDown = document.getElementById("color-wick-down");
    dom.inpLineColor = document.getElementById("color-line");
    dom.hexUp = document.getElementById("hex-up");
    dom.hexDown = document.getElementById("hex-down");
    dom.hexWickUp = document.getElementById("hex-wick-up");
    dom.hexWickDown = document.getElementById("hex-wick-down");
    dom.hexLine = document.getElementById("hex-line");
    dom.presetButtons = Array.from(document.querySelectorAll(".preset-btn"));

    // Risk, Equity, Leverage & JSON in Settings
    dom.settingsEquity = document.getElementById("settings-equity");
    dom.settingsLeverage = document.getElementById("settings-leverage");
    dom.settingsRiskUsd = document.getElementById("settings-risk-usd");
    dom.settingsContractSize = document.getElementById("settings-contract-size");
    dom.settingsSaveJson = document.getElementById("settings-save-json");
    dom.settingsLoadJson = document.getElementById("settings-load-json");

    // Period Separator & Session sub-controls
    dom.chkPeriodSeparator = document.getElementById("chk-period-separator");
    dom.chkAsia = document.getElementById("chk-sess-asia");
    dom.chkLondon = document.getElementById("chk-sess-london");
    dom.chkNy = document.getElementById("chk-sess-ny");
    dom.rngSessOpacity = document.getElementById("range-sess-opacity");
    dom.valSessOpacity = document.getElementById("val-sess-opacity");

    // Selected-Object Floating Toolbar & Pre-Draw Template Strip
    dom.toolTplBar = document.getElementById("tool-tpl-bar");
    dom.toolTplTitle = document.getElementById("tool-tpl-title");
    dom.toolTplSelect = document.getElementById("tool-tpl-select");

    dom.selectionBar = document.getElementById("selection-bar");
    dom.selTypeLabel = document.getElementById("sel-type-label");
    dom.selColorInput = document.getElementById("sel-color-input");
    dom.selFillControls = document.getElementById("sel-fill-controls");
    dom.selFillColor = document.getElementById("sel-fill-color");
    dom.selFillAlpha = document.getElementById("sel-fill-alpha");
    dom.selWidthControls = document.getElementById("sel-width-controls");
    dom.selLineWidth = document.getElementById("sel-line-width");
    dom.selTplControls = document.getElementById("sel-tpl-controls");
    dom.selTplSelect = document.getElementById("sel-tpl-select");
    dom.selTplSave = document.getElementById("sel-tpl-save");
    dom.selTplDelete = document.getElementById("sel-tpl-delete");
    dom.selTlbControls = document.getElementById("sel-tlb-controls");
    dom.selTlbLabels = document.getElementById("sel-tlb-labels");
    dom.selTlbEdit = document.getElementById("sel-tlb-edit");
    dom.selFibControls = document.getElementById("sel-fib-controls");

    // 3-Line Box Label Modal
    dom.tlbModalBackdrop = document.getElementById("tlb-modal-backdrop");
    dom.btnCloseTlbModal = document.getElementById("btn-close-tlb-modal");
    dom.tlbChkTop = document.getElementById("tlb-chk-top");
    dom.tlbInpTop = document.getElementById("tlb-inp-top");
    dom.tlbChkMid = document.getElementById("tlb-chk-mid");
    dom.tlbInpMid = document.getElementById("tlb-inp-mid");
    dom.tlbChkBot = document.getElementById("tlb-chk-bot");
    dom.tlbInpBot = document.getElementById("tlb-inp-bot");
    dom.tlbChkSaveDefault = document.getElementById("tlb-chk-save-default");
    dom.btnTlbReset = document.getElementById("btn-tlb-reset");
    dom.btnTlbDone = document.getElementById("btn-tlb-done");
    dom.selFibLabels = document.getElementById("sel-fib-labels");
    dom.selFibEditLevels = document.getElementById("sel-fib-edit-levels");
    dom.selTextControls = document.getElementById("sel-text-controls");
    dom.selTextEdit = document.getElementById("sel-text-edit");
    dom.selTextSize = document.getElementById("sel-text-size");
    dom.selRrControls = document.getElementById("sel-rr-controls");
    dom.selRrLotAuto = document.getElementById("sel-rr-lot-auto");
    dom.selRrLot = document.getElementById("sel-rr-lot");
    dom.selRrLeverage = document.getElementById("sel-rr-leverage");
    dom.selRrEquity = document.getElementById("sel-rr-equity");
    dom.selRrRisk = document.getElementById("sel-rr-risk");
    dom.selRrAlwaysLabels = document.getElementById("sel-rr-always-labels");
    dom.selBtnDelete = document.getElementById("sel-btn-delete");

    // Fibonacci Checklist Modal
    dom.fibModalBackdrop = document.getElementById("fib-modal-backdrop");
    dom.btnCloseFibModal = document.getElementById("btn-close-fib-modal");
    dom.fibChecklistBody = document.getElementById("fib-checklist-body");
    dom.btnFibAddLevel = document.getElementById("btn-fib-add-level");
    dom.btnFibResetLevels = document.getElementById("btn-fib-reset-levels");
    dom.chkFibSaveDefault = document.getElementById("chk-fib-save-default");
    dom.btnFibDone = document.getElementById("btn-fib-done");

    // Bar Replay controls
    dom.cutBanner = document.getElementById("cut-banner");
    dom.btnCancelCut = document.getElementById("btn-cancel-cut");
    dom.replayBar = document.getElementById("replay-bar");
    dom.replayBadgeText = document.getElementById("replay-badge-text");
    dom.btnReplayCut = document.getElementById("btn-replay-cut");
    dom.btnReplayBack = document.getElementById("btn-replay-back");
    dom.btnReplayPlay = document.getElementById("btn-replay-play");
    dom.iconReplayPlay = document.getElementById("icon-replay-play");
    dom.iconReplayPause = document.getElementById("icon-replay-pause");
    dom.btnReplayNext = document.getElementById("btn-replay-next");
    dom.replaySpeedSelect = document.getElementById("replay-speed-select");
    dom.replayModeSelect = document.getElementById("replay-mode-select");
    dom.replayTimeLabel = document.getElementById("replay-time-label");
    dom.btnReplayExit = document.getElementById("btn-replay-exit");

    // Custom Modal
    dom.modalBackdrop = document.getElementById("custom-modal-backdrop");
    dom.modalTitle = document.getElementById("modal-title");
    dom.modalDesc = document.getElementById("modal-desc");
    dom.modalInput = document.getElementById("modal-input");
    dom.modalBtnCancel = document.getElementById("modal-btn-cancel");
    dom.modalBtnOk = document.getElementById("modal-btn-ok");

    // Legend, Sidebar & Status
    dom.legendTitle = document.getElementById("legend-title");
    dom.legendOhlc = document.getElementById("legend-ohlc");
    dom.legendChange = document.getElementById("legend-change");
    dom.legendSessionTag = document.getElementById("legend-session-tag");
    dom.sessionLegend = document.getElementById("session-legend");
    dom.loadingOverlay = document.getElementById("loading-overlay");
    dom.loadingText = document.getElementById("loading-text");
    dom.statusRange = document.getElementById("status-range");
    dom.statusCounts = document.getElementById("status-counts");
    dom.statusOffset = document.getElementById("status-offset");
    dom.btnGoLatest = document.getElementById("btn-go-latest");
    dom.btnResetZoom = document.getElementById("btn-reset-zoom");
    dom.btnDeleteSelected = document.getElementById("btn-delete-selected");
    dom.btnClearDrawings = document.getElementById("btn-clear-drawings");
    dom.sidebarTools = Array.from(document.querySelectorAll(".side-btn[data-tool]"));
    dom.toastContainer = document.getElementById("toast-container");
  }

  /* ========================================================================
     Toast, Loading & Custom Modals
     ======================================================================== */
  function showToast(message, type) {
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function setLoading(isLoading, text) {
    if (text) dom.loadingText.textContent = text;
    dom.loadingOverlay.classList.toggle("hidden", !isLoading);
  }

  function openModal({ title, desc, inputValue, inputPlaceholder, okLabel, showInput, onConfirm }) {
    dom.modalTitle.textContent = title || "Konfirmasi";
    dom.modalDesc.textContent = desc || "";
    dom.modalDesc.style.display = desc ? "block" : "none";
    dom.modalInput.style.display = showInput ? "block" : "none";
    dom.modalInput.value = inputValue || "";
    dom.modalInput.placeholder = inputPlaceholder || "";
    dom.modalBtnOk.textContent = okLabel || "Simpan";
    modalState = { showInput, onConfirm };
    dom.modalBackdrop.classList.add("open");
    if (showInput) {
      setTimeout(() => {
        dom.modalInput.focus();
        dom.modalInput.select();
      }, 30);
    }
  }

  function closeModal() {
    dom.modalBackdrop.classList.remove("open");
    modalState = null;
  }

  /* ========================================================================
     Fibonacci Checklist Modal (0 sampai 4.236)
     ======================================================================== */
  function openFibChecklistModal() {
    const sel = drawingManager && drawingManager.getSelected();
    if (!sel || sel.type !== "fib") return;
    sel.fibLevels = GoldDrawingManager.normalizeFibLevels(sel, settings.fibTemplate);
    renderFibChecklistRows(sel);
    dom.fibModalBackdrop.classList.add("open");
  }

  function closeFibChecklistModal() {
    dom.fibModalBackdrop.classList.remove("open");
  }

  function persistFibChanges(sel) {
    if (dom.chkFibSaveDefault.checked) {
      settings.fibTemplate = GoldDrawingManager.cloneFibTemplate(sel.fibLevels);
      saveSettings();
      if (drawingManager) {
        drawingManager.setConfig({ fibTemplate: settings.fibTemplate });
      }
    }
    if (drawingManager) {
      drawingManager.updateSelected({ fibLevels: sel.fibLevels });
    }
  }

  function renderFibChecklistRows(sel) {
    const levels = sel.fibLevels;
    dom.fibChecklistBody.innerHTML = "";

    levels.forEach((lv, idx) => {
      const tr = document.createElement("tr");

      tr.innerHTML =
        `<td style="text-align:center;"><input type="checkbox" class="fib-chk-line" ${lv.enabled ? "checked" : ""} title="Tampilkan garis level" /></td>` +
        `<td><input type="number" step="0.001" class="fib-ratio-input" value="${lv.value}" /></td>` +
        `<td style="text-align:center;"><input type="checkbox" class="fib-chk-label" ${lv.showLabel ? "checked" : ""} title="Tampilkan label pada level ini" /></td>` +
        `<td style="text-align:center;"><input type="checkbox" class="fib-chk-price" ${lv.showPrice !== false ? "checked" : ""} title="Tampilkan angka harga di samping level" /></td>` +
        `<td><input type="color" class="fib-inp-color" value="${lv.color || "#2962ff"}" /></td>` +
        `<td style="text-align:center;"><button type="button" class="fib-del-row" title="Hapus level ini">&times;</button></td>`;

      const chkLine = tr.querySelector(".fib-chk-line");
      const inpRatio = tr.querySelector(".fib-ratio-input");
      const chkLabel = tr.querySelector(".fib-chk-label");
      const chkPrice = tr.querySelector(".fib-chk-price");
      const inpColor = tr.querySelector(".fib-inp-color");
      const btnDel = tr.querySelector(".fib-del-row");

      chkLine.addEventListener("change", () => {
        lv.enabled = chkLine.checked;
        persistFibChanges(sel);
      });

      inpRatio.addEventListener("input", () => {
        const num = parseFloat(inpRatio.value);
        if (Number.isFinite(num)) {
          lv.value = num;
          persistFibChanges(sel);
        }
      });

      chkLabel.addEventListener("change", () => {
        lv.showLabel = chkLabel.checked;
        persistFibChanges(sel);
      });

      chkPrice.addEventListener("change", () => {
        lv.showPrice = chkPrice.checked;
        persistFibChanges(sel);
      });

      inpColor.addEventListener("input", () => {
        lv.color = inpColor.value;
        persistFibChanges(sel);
      });

      btnDel.addEventListener("click", () => {
        if (levels.length <= 1) {
          showToast("Minimal harus menyisakan 1 level Fibonacci.", "warn");
          return;
        }
        levels.splice(idx, 1);
        persistFibChanges(sel);
        renderFibChecklistRows(sel);
      });

      dom.fibChecklistBody.appendChild(tr);
    });
  }

  /* ========================================================================
     Indicators Popover Panel (BB & 3 MA/EMA Slots)
     ======================================================================== */
  function toggleIndicatorsPanel(forceOpen) {
    dom.layoutDropdown.classList.remove("open");
    if (forceOpen !== false) {
      toggleSettingsPanel(false);
      dom.paperPanel.classList.remove("open");
      dom.paperBackdrop.classList.remove("open");
    }
    const shouldOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : !dom.indicatorsPanel.classList.contains("open");
    dom.indicatorsPanel.classList.toggle("open", shouldOpen);
    dom.indicatorsBackdrop.classList.toggle("open", shouldOpen);
    dom.btnIndicators.classList.toggle(
      "active",
      shouldOpen || (indicatorManager && indicatorManager.getActiveCount() > 0)
    );
  }

  function renderIndicatorSlotsUi() {
    const bb = settings.indicators.bb;
    dom.indBbEnabled.checked = Boolean(bb.enabled);
    dom.indBbFill.checked = bb.fillEnabled !== false;
    dom.indBbPeriod.value = String(bb.period);
    dom.indBbStdDev.value = String(bb.stdDev);
    dom.indBbSource.value = bb.source || "close";
    dom.indBbWidth.value = String(bb.lineWidth || 1.5);
    dom.indBbUpperColor.value = bb.upperColor || "#2962ff";
    dom.indBbMidColor.value = bb.middleColor || "#f59e0b";
    dom.indBbLowerColor.value = bb.lowerColor || "#2962ff";

    dom.indMaSlots.innerHTML = "";
    settings.indicators.mas.forEach((slot) => {
      const wrap = document.createElement("div");
      wrap.style.display = "flex";
      wrap.style.flexDirection = "column";
      wrap.style.gap = "5px";
      wrap.style.paddingTop = "5px";
      wrap.style.borderTop = "1px solid var(--border-color)";

      wrap.innerHTML =
        `<label class="ind-title-check" style="font-size:12px;">` +
        `<input type="checkbox" class="ma-enabled" ${slot.enabled ? "checked" : ""} />` +
        `<span>${slot.label} (${slot.type} ${slot.period})</span>` +
        `</label>` +
        `<div class="ind-ma-row">` +
        `<select class="ma-type" title="Tipe MA"><option value="EMA">EMA</option><option value="SMA">SMA</option><option value="WMA">WMA</option></select>` +
        `<input class="ma-period" type="number" min="1" max="1000" value="${slot.period}" title="Period" />` +
        `<select class="ma-source" title="Sumber harga"><option value="close">Close</option><option value="open">Open</option><option value="high">High</option><option value="low">Low</option></select>` +
        `<select class="ma-width" title="Ketebalan garis"><option value="1">1px</option><option value="1.5">1.5px</option><option value="2">2px</option><option value="3">3px</option></select>` +
        `<input class="ma-color" type="color" value="${slot.color}" title="Warna garis" />` +
        `</div>`;

      const titleSpan = wrap.querySelector("label span");
      const chkEnabled = wrap.querySelector(".ma-enabled");
      const selType = wrap.querySelector(".ma-type");
      const inpPeriod = wrap.querySelector(".ma-period");
      const selSource = wrap.querySelector(".ma-source");
      const selWidth = wrap.querySelector(".ma-width");
      const inpColor = wrap.querySelector(".ma-color");

      selType.value = slot.type || "EMA";
      selSource.value = slot.source || "close";
      selWidth.value = String(slot.lineWidth || 1.5);

      const applySlot = () => {
        slot.enabled = chkEnabled.checked;
        slot.type = selType.value;
        const p = parseInt(inpPeriod.value, 10);
        if (Number.isFinite(p) && p >= 1 && p <= 1000) slot.period = p;
        slot.source = selSource.value;
        slot.lineWidth = parseFloat(selWidth.value) || 1.5;
        slot.color = inpColor.value;
        titleSpan.textContent = `${slot.label} (${slot.type} ${slot.period})`;
        applyIndicatorUpdates();
      };

      chkEnabled.addEventListener("change", applySlot);
      selType.addEventListener("change", applySlot);
      inpPeriod.addEventListener("input", applySlot);
      selSource.addEventListener("change", applySlot);
      selWidth.addEventListener("change", applySlot);
      inpColor.addEventListener("input", applySlot);

      dom.indMaSlots.appendChild(wrap);
    });
  }

  function applyIndicatorUpdates() {
    saveSettings();
    if (indicatorManager) {
      indicatorManager.setConfig(settings.indicators);
      if (activeResampled && activeResampled.candles) {
        indicatorManager.recomputeAll(activeResampled.candles);
      }
    }
    updateIndicatorLegendAndBadge();
  }

  function updateIndicatorLegendAndBadge() {
    if (!indicatorManager) return;
    const count = indicatorManager.getActiveCount();
    dom.indCountBadge.textContent = String(count);
    dom.indCountBadge.classList.toggle("hidden", count === 0);
    dom.btnIndicators.classList.toggle(
      "active",
      count > 0 || dom.indicatorsPanel.classList.contains("open")
    );

    if (count === 0) {
      dom.indicatorLegend.classList.add("hidden");
      dom.indicatorLegend.innerHTML = "";
      return;
    }

    const vals = indicatorManager.getLastValues();
    const parts = [];
    const bb = settings.indicators.bb;
    if (bb.enabled) {
      const bVal = vals.bb
        ? `${vals.bb.upper.toFixed(2)} / ${vals.bb.middle.toFixed(2)} / ${vals.bb.lower.toFixed(2)}`
        : "--";
      parts.push(
        `<span class="ind-leg-item"><i class="ind-leg-dot" style="background:${bb.upperColor}"></i>BB(${bb.period}, ${bb.stdDev}): ${bVal}</span>`
      );
    }

    for (const m of settings.indicators.mas) {
      if (!m.enabled) continue;
      const v = vals.mas[m.id];
      const vStr = typeof v === "number" ? v.toFixed(2) : "--";
      parts.push(
        `<span class="ind-leg-item"><i class="ind-leg-dot" style="background:${m.color}"></i>${m.type} ${m.period}: ${vStr}</span>`
      );
    }

    dom.indicatorLegend.innerHTML = parts.join("");
    dom.indicatorLegend.classList.remove("hidden");
  }

  /* ========================================================================
     Chart Initialization & Theme Management
     ======================================================================== */
  function getChartThemeOptions() {
    const isDark = settings.theme === "dark";
    const curTool = drawingManager ? drawingManager.getTool() : settings.pointerMode;
    const showCrosshair = replay.selectingCut || curTool !== "cursor";
    return {
      layout: {
        background: {
          type: LightweightCharts.ColorType.Solid,
          color: isDark ? "#131722" : "#ffffff",
        },
        textColor: isDark ? "#b2b5be" : "#4a5264",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { visible: false },
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: {
          visible: showCrosshair,
          labelVisible: showCrosshair,
          color: isDark ? "rgba(178, 181, 190, 0.42)" : "rgba(74, 82, 100, 0.36)",
          width: 1,
          style: LightweightCharts.LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#2a2e39" : "#1e222d",
        },
        horzLine: {
          visible: showCrosshair,
          labelVisible: showCrosshair,
          color: isDark ? "rgba(178, 181, 190, 0.42)" : "rgba(74, 82, 100, 0.36)",
          width: 1,
          style: LightweightCharts.LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#2a2e39" : "#1e222d",
        },
      },
      rightPriceScale: {
        borderColor: isDark ? "#2a2e39" : "#e3e6ee",
        scaleMargins: { top: 0.08, bottom: 0.14 },
      },
      timeScale: {
        borderColor: isDark ? "#2a2e39" : "#e3e6ee",
        timeVisible: settings.timeframe !== "D1",
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 7,
        minBarSpacing: 0.8,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
    };
  }

  function getCandlestickOptions() {
    const c = settings.colors;
    const isLightMono = settings.theme === "light" && c.upColor.toLowerCase() === "#ffffff";
    return {
      upColor: c.upColor,
      downColor: c.downColor,
      borderVisible: true,
      borderUpColor: isLightMono ? c.wickUpColor : c.upColor,
      borderDownColor: c.downColor,
      wickUpColor: c.wickUpColor,
      wickDownColor: c.wickDownColor,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    };
  }

  function getLineOptions() {
    return {
      color: settings.colors.lineColor,
      lineWidth: 2,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 4,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    };
  }

  function initChart() {
    if (typeof LightweightCharts === "undefined") {
      showToast("Library Lightweight Charts lokal tidak ditemukan di folder lib/.", "error");
      return;
    }

    document.documentElement.setAttribute("data-theme", settings.theme);

    chart = LightweightCharts.createChart(dom.chartContainer, {
      width: dom.chartContainer.clientWidth,
      height: dom.chartContainer.clientHeight,
      ...getChartThemeOptions(),
    });

    sessionPrimitive = new GoldSessionHighlight.SessionHighlightPrimitive({
      enabled: settings.sessionEnabled,
      theme: settings.theme,
      opacity: settings.sessionOpacity,
      visibility: settings.sessionVisibility,
    });

    periodSeparatorPrimitive = new GoldPeriodSeparator.PeriodSeparatorPrimitive({
      enabled: settings.periodSeparatorEnabled,
      theme: settings.theme,
    });

    indicatorManager = new GoldIndicators.IndicatorManager(chart, settings.indicators);

    paperTrading = new GoldPaperTrading.PaperTradingManager({
      container: dom.chartContainer,
      theme: settings.theme,
      getContext: () => {
        const market = getCurrentMarketPrice();
        return {
          bidPrice: market.bidPrice,
          currentUtc: market.currentUtc,
          timeframe: settings.timeframe,
          isReplayActive: replay.active,
          isCutMode: replay.selectingCut,
          activeDrawingTool: drawingManager ? drawingManager.getTool() : "cursor",
        };
      },
      onStateChange: () => {
        updatePaperUi();
      },
      onNotify: (msg, type) => {
        showToast(msg, type);
      },
    });

    drawingManager = new GoldDrawingManager.DrawingManager({
      container: dom.chartContainer,
      theme: settings.theme,
      pointerMode: settings.pointerMode,
      riskUsd: settings.riskUsd,
      contractSize: settings.contractSize,
      leverage: settings.leverage,
      equity: settings.equity,
      fibTemplate: settings.fibTemplate,
      lineWidths: settings.drawingLineWidths,
      tlbDefaults: settings.tlbDefaults,
      getContext: () => ({
        activeResampled,
        timeframe: settings.timeframe,
        brokerOffset: settings.brokerOffset,
        isCutMode: replay.selectingCut,
      }),
      onChange: (drawingsList) => {
        saveDrawingsToStorage(drawingsList);
      },
      onSelect: (selectedObj) => {
        renderSelectionToolbar(selectedObj);
      },
      onToolChange: (activeTool) => {
        syncToolButtons(activeTool);
      },
      requestTextInput: (title, defaultVal, callback) => {
        openModal({
          title,
          desc: "Ketik catatan singkat yang akan ditempel langsung di grafik:",
          inputValue: defaultVal,
          inputPlaceholder: "Misal: OB H1 / Liquidity Sweep",
          okLabel: "Tempel",
          showInput: true,
          onConfirm: callback,
        });
      },
    });

    drawingManager.setDrawings(loadSavedDrawings());
    createMainSeries();

    chart.subscribeCrosshairMove(handleCrosshairMove);
    chart.subscribeClick(handleChartClick);
    initPriceScaleTouchHandler();
    initTouchCrosshairHandler();

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            chart.resize(Math.floor(width), Math.floor(height));
          }
        }
      });
      resizeObserver.observe(dom.chartContainer);
    } else {
      window.addEventListener("resize", () => {
        chart.resize(dom.chartContainer.clientWidth, dom.chartContainer.clientHeight);
      });
    }
  }

  function createMainSeries() {
    if (mainSeries) {
      try { mainSeries.detachPrimitive(sessionPrimitive); } catch (_) {}
      try { mainSeries.detachPrimitive(periodSeparatorPrimitive); } catch (_) {}
      try { mainSeries.detachPrimitive(indicatorManager.getBBFillPrimitive()); } catch (_) {}
      try { mainSeries.detachPrimitive(paperTrading); } catch (_) {}
      try { mainSeries.detachPrimitive(drawingManager); } catch (_) {}
      chart.removeSeries(mainSeries);
      mainSeries = null;
    }

    if (settings.chartType === "line") {
      mainSeries = chart.addSeries(LightweightCharts.LineSeries, getLineOptions());
    } else {
      mainSeries = chart.addSeries(
        LightweightCharts.CandlestickSeries,
        getCandlestickOptions()
      );
    }

    mainSeries.attachPrimitive(sessionPrimitive);
    mainSeries.attachPrimitive(periodSeparatorPrimitive);
    mainSeries.attachPrimitive(indicatorManager.getBBFillPrimitive());
    mainSeries.attachPrimitive(drawingManager);
    mainSeries.attachPrimitive(paperTrading);
  }

  /* ========================================================================
     iPad / Touch Right Price-Scale Vertical Drag & Double-Tap AutoScale
     ======================================================================== */
  function initPriceScaleTouchHandler() {
    const el = dom.chartContainer;
    if (!el || !chart) return;

    const touchState = {
      active: false,
      touchId: null,
      startX: 0,
      startY: 0,
      startCenter: 0,
      startHalfSpan: 0,
      hasMoved: false,
      lastTapTime: 0,
      lastTapX: 0,
      lastTapY: 0,
    };

    function getRightAxisHitWidth() {
      let w = 64;
      try {
        const psW = chart.priceScale("right").width();
        if (Number.isFinite(psW) && psW > 0) w = psW + 10;
      } catch (_) {}
      return Math.max(70, Math.min(90, w));
    }

    function isInRightPriceAxis(clientX, clientY) {
      const rect = el.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const hitW = getRightAxisHitWidth();
      // Rightmost ~70-75px strip, excluding bottom 26px time axis
      return (
        localX >= rect.width - hitW &&
        localX <= rect.width &&
        localY >= 0 &&
        localY <= rect.height - 26
      );
    }

    function readCurrentPriceRange() {
      const ps = chart.priceScale("right");
      if (ps && typeof ps.getVisibleRange === "function") {
        const r = ps.getVisibleRange();
        if (r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from) {
          return r;
        }
      }
      if (mainSeries) {
        const rect = el.getBoundingClientRect();
        const pTop = mainSeries.coordinateToPrice(8);
        const pBot = mainSeries.coordinateToPrice(Math.max(20, rect.height - 34));
        if (Number.isFinite(pTop) && Number.isFinite(pBot) && pTop > pBot) {
          return { from: pBot, to: pTop };
        }
      }
      return null;
    }

    function resetPriceAutoScale() {
      const ps = chart.priceScale("right");
      if (!ps) return;
      if (typeof ps.setAutoScale === "function") {
        ps.setAutoScale(true);
      }
      ps.applyOptions({ autoScale: true });
      if (drawingManager) drawingManager.redraw();
      showToast("Skala harga: Auto-Scale aktif.");
    }

    function findTouchById(touchList, id) {
      for (let i = 0; i < touchList.length; i++) {
        if (touchList[i].identifier === id) return touchList[i];
      }
      return null;
    }

    el.addEventListener(
      "touchstart",
      (e) => {
        // Yield immediately to native 2-finger pinch zoom or malformed events
        if (!e.touches || e.touches.length !== 1) {
          touchState.active = false;
          touchState.touchId = null;
          return;
        }

        const t = e.touches[0];
        if (!isInRightPriceAxis(t.clientX, t.clientY)) return;

        // Prevent Safari/Chrome iPad page bounce/scroll & horizontal chart pan
        e.preventDefault();
        e.stopPropagation();

        const now = Date.now();
        const isDoubleTap =
          now - touchState.lastTapTime <= 450 &&
          Math.hypot(t.clientX - touchState.lastTapX, t.clientY - touchState.lastTapY) <= 36;

        if (isDoubleTap) {
          touchState.lastTapTime = 0;
          touchState.active = false;
          touchState.touchId = null;
          resetPriceAutoScale();
          return;
        }

        const range = readCurrentPriceRange();
        if (!range) return;

        touchState.active = true;
        touchState.touchId = t.identifier;
        touchState.startX = t.clientX;
        touchState.startY = t.clientY;
        touchState.startCenter = (range.from + range.to) * 0.5;
        touchState.startHalfSpan = Math.max(0.05, (range.to - range.from) * 0.5);
        touchState.hasMoved = false;
      },
      { passive: false, capture: true }
    );

    el.addEventListener(
      "touchmove",
      (e) => {
        if (!touchState.active) return;
        if (!e.touches || e.touches.length !== 1) {
          touchState.active = false;
          touchState.touchId = null;
          return;
        }

        const t = findTouchById(e.touches, touchState.touchId);
        if (!t) return;

        e.preventDefault();
        e.stopPropagation();

        const dy = t.clientY - touchState.startY;
        if (Math.abs(dy) >= 4) {
          touchState.hasMoved = true;
        }

        // Drag UP (dy < 0) -> widen price range (zoom out vertically / flatter candles)
        // Drag DOWN (dy > 0) -> narrow price range (zoom in vertically / taller candles)
        const scaleFactor = Math.exp(-dy * 0.0065);
        const minHalf = Math.max(0.05, touchState.startHalfSpan * 0.05);
        const maxHalf = touchState.startHalfSpan * 20;
        const nextHalf = Math.max(minHalf, Math.min(maxHalf, touchState.startHalfSpan * scaleFactor));

        const ps = chart.priceScale("right");
        if (ps && typeof ps.setVisibleRange === "function") {
          ps.setVisibleRange({
            from: touchState.startCenter - nextHalf,
            to: touchState.startCenter + nextHalf,
          });
        }
        if (drawingManager) drawingManager.redraw();
      },
      { passive: false, capture: true }
    );

    const endTouch = (e) => {
      if (!touchState.active || !e.changedTouches) return;
      const ended = findTouchById(e.changedTouches, touchState.touchId);
      if (!ended) return;

      e.preventDefault();
      e.stopPropagation();

      if (!touchState.hasMoved) {
        touchState.lastTapTime = Date.now();
        touchState.lastTapX = ended.clientX;
        touchState.lastTapY = ended.clientY;
      } else {
        touchState.lastTapTime = 0;
      }

      touchState.active = false;
      touchState.touchId = null;
    };

    el.addEventListener("touchend", endTouch, { passive: false, capture: true });
    el.addEventListener("touchcancel", endTouch, { passive: false, capture: true });
  }

  /**
   * iPad / Touch Crosshair Sync:
   * In Crosshair mode, tapping or sliding a single finger on empty chart space
   * positions Lightweight Charts' crosshair + right price tag + bottom time tag
   * passively without blocking native horizontal pan or 2-finger pinch zoom.
   */
  function initTouchCrosshairHandler() {
    const el = dom.chartContainer;
    if (!el || !chart) return;

    function syncTouchCrosshair(e) {
      if (!e.touches || e.touches.length !== 1) return;
      if (!drawingManager || drawingManager.getTool() !== "crosshair") return;
      if (!mainSeries || !activeResampled || activeResampled.candles.length === 0) return;

      const t = e.touches[0];
      const rect = el.getBoundingClientRect();
      const lx = t.clientX - rect.left;
      const ly = t.clientY - rect.top;

      // Ignore right price scale strip & bottom time axis
      let psW = 72;
      try {
        const w = chart.priceScale("right").width();
        if (Number.isFinite(w) && w > 0) psW = Math.max(70, w + 10);
      } catch (_) {}
      if (lx < 0 || lx > rect.width - psW || ly < 0 || ly > rect.height - 26) return;

      const price = mainSeries.coordinateToPrice(ly);
      const logical = chart.timeScale().coordinateToLogical(lx);
      if (price === null || !Number.isFinite(price) || logical === null || !Number.isFinite(logical)) return;

      const candles = activeResampled.candles;
      const idx = Math.max(0, Math.min(candles.length - 1, Math.round(logical)));
      const barTime = candles[idx].time;
      if (typeof chart.setCrosshairPosition === "function") {
        chart.setCrosshairPosition(price, barTime, mainSeries);
      }
    }

    el.addEventListener("touchstart", syncTouchCrosshair, { passive: true });
    el.addEventListener("touchmove", syncTouchCrosshair, { passive: true });
  }

  function applyCrosshairOptions() {
    if (!chart) return;
    const isDark = settings.theme === "dark";
    const curTool = drawingManager ? drawingManager.getTool() : settings.pointerMode;
    const showCrosshair = replay.selectingCut || curTool !== "cursor";
    chart.applyOptions({
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: {
          visible: showCrosshair,
          labelVisible: showCrosshair,
          color: isDark ? "rgba(178, 181, 190, 0.42)" : "rgba(74, 82, 100, 0.36)",
          width: 1,
          style: LightweightCharts.LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#2a2e39" : "#1e222d",
        },
        horzLine: {
          visible: showCrosshair,
          labelVisible: showCrosshair,
          color: isDark ? "rgba(178, 181, 190, 0.42)" : "rgba(74, 82, 100, 0.36)",
          width: 1,
          style: LightweightCharts.LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#2a2e39" : "#1e222d",
        },
      },
    });
    if (!showCrosshair && typeof chart.clearCrosshairPosition === "function") {
      chart.clearCrosshairPosition();
    }
  }

  /* ========================================================================
     Named Templates (Rectangle & 3-Line Box) & 3-Line Box Label Modal
     ======================================================================== */
  function getTemplateListForType(toolType) {
    return toolType === "three_line_box" ? settings.tlbTemplates : settings.rectTemplates;
  }

  function populateTemplateSelect(selectEl, toolType, activeTemplateName, defaultLabel) {
    const list = getTemplateListForType(toolType);
    selectEl.innerHTML = "";
    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = defaultLabel || "Pilih Template...";
    selectEl.appendChild(defOpt);

    let matchedId = "";
    list.forEach((tpl) => {
      const opt = document.createElement("option");
      opt.value = tpl.id;
      opt.textContent = tpl.name;
      selectEl.appendChild(opt);
      if (activeTemplateName && tpl.name === activeTemplateName) {
        matchedId = tpl.id;
      }
    });
    selectEl.value = matchedId;
    return matchedId;
  }

  function refreshToolTemplateStrip(activeTool) {
    const isBoxTool = activeTool === "rect" || activeTool === "three_line_box";
    if (!isBoxTool || replay.selectingCut) {
      dom.toolTplBar.classList.add("hidden");
      return;
    }
    const list = getTemplateListForType(activeTool);
    if (list.length === 0) {
      dom.toolTplBar.classList.add("hidden");
      return;
    }
    dom.toolTplTitle.textContent =
      activeTool === "three_line_box" ? "Template 3-Line:" : "Template Kotak:";
    populateTemplateSelect(dom.toolTplSelect, activeTool, "", "Default");
    dom.toolTplBar.classList.remove("hidden");
  }

  function openTlbLabelModal() {
    const sel = drawingManager && drawingManager.getSelected();
    if (!sel || sel.type !== "three_line_box") return;
    dom.tlbChkTop.checked = sel.showTopLabel !== false;
    dom.tlbInpTop.value = sel.topLabel !== undefined ? sel.topLabel : "High";
    dom.tlbChkMid.checked = sel.showMidLabel !== false;
    dom.tlbInpMid.value = sel.midLabel !== undefined ? sel.midLabel : "Middle";
    dom.tlbChkBot.checked = sel.showBotLabel !== false;
    dom.tlbInpBot.value = sel.botLabel !== undefined ? sel.botLabel : "Low";
    dom.tlbModalBackdrop.classList.add("open");
  }

  function closeTlbLabelModal() {
    dom.tlbModalBackdrop.classList.remove("open");
  }

  function applyTlbModalLive() {
    const sel = drawingManager && drawingManager.getSelected();
    if (!sel || sel.type !== "three_line_box") return;
    const patch = {
      showTopLabel: dom.tlbChkTop.checked,
      topLabel: dom.tlbInpTop.value,
      showMidLabel: dom.tlbChkMid.checked,
      midLabel: dom.tlbInpMid.value,
      showBotLabel: dom.tlbChkBot.checked,
      botLabel: dom.tlbInpBot.value,
    };
    drawingManager.updateSelected(patch);
    if (dom.tlbChkSaveDefault.checked) {
      settings.tlbDefaults = { ...settings.tlbDefaults, ...patch };
      saveSettings();
      drawingManager.setConfig({ tlbDefaults: settings.tlbDefaults });
    }
  }

  /* ========================================================================
     Selected-Object Popup Toolbar
     ======================================================================== */
  function syncToolButtons(activeTool) {
    dom.sidebarTools.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === activeTool);
    });
    if (activeTool === "cursor" || activeTool === "crosshair") {
      settings.pointerMode = activeTool;
      saveSettings();
    }
    dom.chartContainer.style.cursor = activeTool !== "cursor" ? "crosshair" : "";
    applyCrosshairOptions();
    refreshToolTemplateStrip(activeTool);
  }

  function renderSelectionToolbar(obj) {
    dom.btnDeleteSelected.disabled = !obj;

    if (!obj || replay.selectingCut) {
      dom.selectionBar.classList.add("hidden");
      return;
    }

    dom.toolTplBar.classList.add("hidden");
    dom.selectionBar.classList.remove("hidden");
    dom.selTypeLabel.textContent = TOOL_LABELS[obj.type] || "Objek";
    dom.selColorInput.value = obj.color || "#2962ff";

    const isBoxObj = obj.type === "rect" || obj.type === "three_line_box";
    dom.selFillControls.classList.toggle("hidden", !isBoxObj);
    dom.selTplControls.classList.toggle("hidden", !isBoxObj);
    dom.selTlbControls.classList.toggle("hidden", obj.type !== "three_line_box");

    if (isBoxObj) {
      dom.selFillColor.value = obj.fillColor || obj.color || "#2962ff";
      const curAlpha = typeof obj.fillAlpha === "number" ? obj.fillAlpha : obj.type === "three_line_box" ? 0.08 : 0.14;
      // Match nearest option in select
      const opts = [0, 0.08, 0.14, 0.22, 0.35];
      let nearest = opts[0];
      for (const o of opts) {
        if (Math.abs(o - curAlpha) < Math.abs(nearest - curAlpha)) nearest = o;
      }
      dom.selFillAlpha.value = String(nearest);

      const matchedId = populateTemplateSelect(
        dom.selTplSelect,
        obj.type,
        obj.templateName || "",
        "Pilih Template..."
      );
      dom.selTplDelete.disabled = !matchedId;
    }

    if (obj.type === "three_line_box") {
      dom.selTlbLabels.checked = obj.showLabels !== false;
    }

    const supportsWidth =
      obj.type === "trendline" ||
      obj.type === "hline" ||
      obj.type === "rect" ||
      obj.type === "three_line_box" ||
      obj.type === "fib";
    dom.selWidthControls.classList.toggle("hidden", !supportsWidth);
    if (supportsWidth) {
      const defW = (settings.drawingLineWidths && settings.drawingLineWidths[obj.type]) || 2;
      const curW = Math.max(1, Math.min(4, Math.round(Number(obj.lineWidth) || defW)));
      dom.selLineWidth.value = String(curW);
    }

    dom.selFibControls.classList.toggle("hidden", obj.type !== "fib");
    dom.selTextControls.classList.toggle("hidden", obj.type !== "text");
    dom.selRrControls.classList.toggle(
      "hidden",
      obj.type !== "long_rr" && obj.type !== "short_rr"
    );

    if (obj.type === "fib") {
      dom.selFibLabels.checked = obj.showLabels !== false;
    } else if (obj.type === "text") {
      dom.selTextSize.value = String(obj.fontSize || 13);
    } else if (obj.type === "long_rr" || obj.type === "short_rr") {
      const stats = GoldDrawingManager.calcRRMetrics(
        obj,
        settings.riskUsd,
        settings.contractSize,
        settings.leverage,
        settings.equity
      );
      const isAuto = !stats.isManualLot;
      dom.selRrLotAuto.classList.toggle("active", isAuto);
      dom.selRrLotAuto.textContent = isAuto ? "Auto" : "Manual";
      // Don't overwrite active input while user is typing
      if (document.activeElement !== dom.selRrLot) {
        dom.selRrLot.value = stats.lot.toFixed(2);
      }
      dom.selRrLeverage.value = String(stats.leverage);
      if (document.activeElement !== dom.selRrEquity) {
        dom.selRrEquity.value = String(stats.equity);
      }
      if (document.activeElement !== dom.selRrRisk) {
        dom.selRrRisk.value = String(settings.riskUsd);
      }
      dom.selRrAlwaysLabels.checked = Boolean(obj.alwaysShowLabels);
    }
  }

  /* ========================================================================
     Paper Trading UI Sync, Order Popovers & Backtest Journal Rendering
     ======================================================================== */
  function getCurrentMarketPrice() {
    if (replay.active && rawDataset && replay.m1Index >= 0 && replay.m1Index < rawDataset.count) {
      return {
        bidPrice: rawDataset.close[replay.m1Index],
        currentUtc: rawDataset.utcSec[replay.m1Index],
      };
    }
    if (rawDataset && rawDataset.count > 0) {
      return {
        bidPrice: rawDataset.close[rawDataset.count - 1],
        currentUtc: rawDataset.utcSec[rawDataset.count - 1],
      };
    }
    return { bidPrice: null, currentUtc: null };
  }

  function togglePaperPanel(forceOpen) {
    dom.layoutDropdown.classList.remove("open");
    if (forceOpen !== false) {
      toggleSettingsPanel(false);
      toggleIndicatorsPanel(false);
    }
    const shouldOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : !dom.paperPanel.classList.contains("open");
    dom.paperPanel.classList.toggle("open", shouldOpen);
    dom.paperBackdrop.classList.toggle("open", shouldOpen);
    updatePaperUi();
  }

  function toggleJournalDrawer(forceOpen) {
    const shouldOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : dom.journalDrawer.classList.contains("hidden");
    dom.journalDrawer.classList.toggle("hidden", !shouldOpen);
    dom.btnJournalToggle.classList.toggle("active", shouldOpen);
    if (shouldOpen) renderJournalTable();
  }

  function closeOrderPopovers() {
    dom.instantOrderPopover.classList.remove("open");
    dom.pendingOrderPopover.classList.remove("open");
    dom.btnOrderInstant.classList.remove("active");
    if (!paperTrading || !paperTrading.getPendingPlacement()) {
      dom.btnOrderPending.classList.remove("active");
    }
  }

  function updateInstantTicketPrices() {
    if (!paperTrading) return;
    const st = paperTrading.getState();
    const mkt = getCurrentMarketPrice();
    const bid = mkt.bidPrice;
    const ask = Number.isFinite(bid) ? Math.round((bid + st.spread) * 100) / 100 : null;

    dom.instantBidPrice.textContent = Number.isFinite(bid) ? bid.toFixed(2) : "--";
    dom.instantAskPrice.textContent = Number.isFinite(ask) ? ask.toFixed(2) : "--";
    const pts = Math.round(st.spread * 100);
    dom.instantSpreadInfo.textContent = `Spread: $${st.spread.toFixed(2)} (${pts} pts)`;

    const lot = parseFloat(dom.instantLot.value) || st.defaultLot || 0.01;
    if (Number.isFinite(ask)) {
      const estMargin = (ask * lot * st.contractSize) / st.leverage;
      dom.instantMarginInfo.textContent = `Est. Margin: $${estMargin.toFixed(2)}`;
    } else {
      dom.instantMarginInfo.textContent = "Est. Margin: --";
    }
  }

  function updatePaperUi() {
    if (!paperTrading) return;
    const st = paperTrading.getState();
    const mkt = getCurrentMarketPrice();
    const sum = paperTrading.getAccountSummary(mkt.bidPrice);

    // Header Akun button & dot
    dom.acctLiveDot.classList.toggle("hidden", !st.enabled);
    dom.btnPaperAccount.classList.toggle(
      "active",
      st.enabled || dom.paperPanel.classList.contains("open")
    );
    dom.btnPaperLabel.textContent = st.enabled ? `$${sum.equity.toFixed(0)}` : "Akun";

    // Header Journal badge
    const jCount = st.journal.length;
    dom.journalCountBadge.textContent = String(jCount);
    dom.journalCountBadge.classList.toggle("hidden", jCount === 0);

    // Sidebar Instant & Pending Order Tools (locked/dimmed when Paper Trading is OFF)
    const isEnabled = st.enabled;
    dom.btnOrderInstant.disabled = !isEnabled;
    dom.btnOrderPending.disabled = !isEnabled;
    dom.btnOrderInstant.classList.toggle("order-locked", !isEnabled);
    dom.btnOrderPending.classList.toggle("order-locked", !isEnabled);
    dom.btnOrderInstant.setAttribute(
      "data-tooltip",
      isEnabled
        ? "Instant Order (Buy / Sell Market)"
        : "Instant Order (Aktifkan Simulasi Akun dulu)"
    );
    dom.btnOrderPending.setAttribute(
      "data-tooltip",
      isEnabled
        ? "Pending Order (Buy/Sell Limit & Stop)"
        : "Pending Order (Aktifkan Simulasi Akun dulu)"
    );
    if (!isEnabled) closeOrderPopovers();

    // Pending placement banner
    const pendMode = paperTrading.getPendingPlacement();
    dom.pendingBanner.classList.toggle("hidden", !pendMode);
    if (pendMode) {
      dom.pendingBannerText.textContent = `Klik di grafik untuk menaruh ${GoldPaperTrading.formatOrderTypeLabel(pendMode.orderType)} (${pendMode.lot.toFixed(2)} lot)`;
      dom.btnOrderPending.classList.add("active");
    } else if (!dom.pendingOrderPopover.classList.contains("open")) {
      dom.btnOrderPending.classList.remove("active");
    }

    // Account Panel values
    dom.paperEnabled.checked = st.enabled;
    if (document.activeElement !== dom.paperInitialEquity) {
      dom.paperInitialEquity.value = String(st.initialEquity);
    }
    dom.paperLeverage.value = String(st.leverage);
    if (document.activeElement !== dom.paperSpread) {
      dom.paperSpread.value = String(st.spread);
    }
    dom.paperSpreadLabel.textContent = `Spread ($ · ${Math.round(st.spread * 100)}p)`;

    dom.paperValBalance.textContent = `$${sum.balance.toFixed(2)}`;
    dom.paperValEquity.textContent = `$${sum.equity.toFixed(2)}`;
    dom.paperValEquity.className =
      "metric-val " + (sum.floatingPnl > 0 ? "up" : sum.floatingPnl < 0 ? "down" : "");
    const flSign = sum.floatingPnl >= 0 ? "+" : "-";
    dom.paperValFloating.textContent = `Float: ${flSign}$${Math.abs(sum.floatingPnl).toFixed(2)}`;

    dom.paperValMargin.textContent = `$${sum.usedMargin.toFixed(2)}`;
    dom.paperValFreeMargin.textContent = `Free: $${sum.freeMargin.toFixed(2)}`;

    const pnlSign = sum.totalPnl >= 0 ? "+" : "-";
    dom.paperValPnl.textContent = `${pnlSign}$${Math.abs(sum.totalPnl).toFixed(2)} (${pnlSign}${Math.abs(sum.totalPnlPct).toFixed(1)}%)`;
    dom.paperValPnl.className =
      "metric-val " + (sum.totalPnl > 0 ? "up" : sum.totalPnl < 0 ? "down" : "");
    dom.paperValWinRate.textContent = `WR: ${sum.winRate.toFixed(1)}% (${jCount} trade)`;

    // Active Positions & Pending list inside Account Panel
    dom.paperPosHeader.textContent = `Posisi Aktif & Pending (${st.positions.length})`;
    if (st.positions.length === 0) {
      dom.paperPosList.innerHTML = `<div class="hint-note">Belum ada posisi terbuka atau pending order.</div>`;
    } else {
      dom.paperPosList.innerHTML = "";
      st.positions.forEach((pos) => {
        const row = document.createElement("div");
        row.className = "pos-mini-row";
        const isOpen = pos.status === "OPEN";
        const fl = isOpen ? paperTrading.calcFloatingPnl(pos, sum.bid, sum.ask) : 0;
        const flStr = isOpen
          ? `<b style="color:${fl >= 0 ? "var(--bull-text)" : "var(--bear-text)"}">${fl >= 0 ? "+" : "-"}$${Math.abs(fl).toFixed(2)}</b>`
          : `<span style="color:#d97706; font-weight:700;">PENDING</span>`;

        row.innerHTML =
          `<span><b>#${pos.ticket} ${GoldPaperTrading.formatOrderTypeLabel(pos.orderType)}</b> ${pos.lot.toFixed(2)} @ ${pos.entryPrice.toFixed(2)}</span>` +
          `<span style="display:inline-flex; align-items:center; gap:6px;">${flStr}<button class="pos-mini-close">${isOpen ? "Close" : "Cancel"}</button></span>`;

        row.querySelector(".pos-mini-close").addEventListener("click", () => {
          paperTrading.closePositionManually(pos.id);
        });
        dom.paperPosList.appendChild(row);
      });
    }

    updateInstantTicketPrices();
    if (!dom.journalDrawer.classList.contains("hidden")) {
      renderJournalTable();
    }
  }

  function renderJournalTable() {
    if (!paperTrading) return;
    const st = paperTrading.getState();
    const stats = paperTrading.getJournalStats();

    dom.jStatTotal.textContent = String(stats.totalTrades);
    dom.jStatWl.textContent = `${stats.wins} / ${stats.losses}`;
    dom.jStatWr.textContent = `${stats.winRate.toFixed(1)}%`;

    const sign = stats.netPnl >= 0 ? "+" : "-";
    dom.jStatPnl.textContent = `${sign}$${Math.abs(stats.netPnl).toFixed(2)} (${sign}${Math.abs(stats.netPnlPct).toFixed(1)}%)`;
    dom.jStatPnl.className = stats.netPnl > 0 ? "up" : stats.netPnl < 0 ? "down" : "";
    dom.jStatPf.textContent = !Number.isFinite(stats.profitFactor)
      ? "∞"
      : stats.profitFactor.toFixed(2);
    dom.jStatDd.textContent = `${stats.maxDrawdownPct.toFixed(2)}%`;

    if (st.journal.length === 0) {
      dom.journalTableBody.innerHTML =
        `<tr><td colspan="13" class="journal-empty">Belum ada riwayat trade. Aktifkan Simulasi Akun, pasang order, dan jalankan Bar Replay.</td></tr>`;
      return;
    }

    dom.journalTableBody.innerHTML = "";
    for (let i = st.journal.length - 1; i >= 0; i--) {
      const r = st.journal[i];
      const tr = document.createElement("tr");
      const outCls =
        r.outcome === "WIN" ? "win" : r.outcome === "LOSS" ? "loss" : "manual";
      const pSign = r.pnl >= 0 ? "+" : "-";
      const pCol = r.pnl >= 0 ? "var(--bull-text)" : "var(--bear-text)";

      tr.innerHTML =
        `<td>${r.no}</td>` +
        `<td><b>${GoldPaperTrading.formatOrderTypeLabel(r.orderType)}</b></td>` +
        `<td>${r.timeframe}</td>` +
        `<td>${fmtDateTimeBroker(r.entryUtc)}</td>` +
        `<td>${fmtDateTimeBroker(r.exitUtc)}</td>` +
        `<td>${r.entryPrice.toFixed(2)}</td>` +
        `<td>${r.sl !== null ? r.sl.toFixed(2) : "-"}</td>` +
        `<td>${r.tp !== null ? r.tp.toFixed(2) : "-"}</td>` +
        `<td>${r.lot.toFixed(2)}</td>` +
        `<td><span class="j-badge ${outCls}">${r.outcome}</span></td>` +
        `<td style="font-weight:700; color:${pCol};">${pSign}$${Math.abs(r.pnl).toFixed(2)}</td>` +
        `<td>$${r.equityAfter.toFixed(2)}</td>` +
        `<td><input class="j-note-input" type="text" value="" placeholder="Tulis catatan..." /></td>`;

      const noteInp = tr.querySelector(".j-note-input");
      noteInp.value = r.note || "";
      noteInp.addEventListener("change", () => {
        paperTrading.updateJournalNote(i, noteInp.value);
      });
      dom.journalTableBody.appendChild(tr);
    }
  }

  /* ========================================================================
     Save / Load Layout JSON
     ======================================================================== */
  function exportLayoutJson() {
    const payload = {
      app: "GOLD_CHART_APP",
      version: 5,
      exportedAt: new Date().toISOString(),
      settings: deepClone(settings),
      drawings: drawingManager ? drawingManager.getDrawings() : [],
      paperTrading: paperTrading ? paperTrading.exportState() : null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const stamp =
      now.getFullYear() +
      "-" +
      String(now.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(now.getDate()).padStart(2, "0") +
      "_" +
      String(now.getHours()).padStart(2, "0") +
      String(now.getMinutes()).padStart(2, "0");

    const a = document.createElement("a");
    a.href = url;
    a.download = `GOLD_Layout_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    showToast(
      `Layout tersimpan (${payload.drawings.length} gambar + indikator + pengaturan).`,
      "success"
    );
  }

  function importLayoutJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (!parsed || typeof parsed !== "object") {
          throw new Error("Format file JSON tidak dikenali.");
        }
        if (parsed.settings && typeof parsed.settings === "object") {
          settings = mergeSettings(parsed.settings);
          saveSettings();
        }
        const loadedDrawings = Array.isArray(parsed.drawings) ? parsed.drawings : [];
        if (drawingManager) {
          drawingManager.setConfig({
            riskUsd: settings.riskUsd,
            contractSize: settings.contractSize,
            leverage: settings.leverage,
            equity: settings.equity,
            fibTemplate: settings.fibTemplate,
            lineWidths: settings.drawingLineWidths,
            tlbDefaults: settings.tlbDefaults,
            pointerMode: settings.pointerMode,
          });
          drawingManager.setTool(settings.pointerMode);
          drawingManager.setDrawings(loadedDrawings);
          saveDrawingsToStorage(loadedDrawings);
        }
        if (paperTrading && parsed.paperTrading) {
          paperTrading.importState(parsed.paperTrading);
        }

        renderIndicatorSlotsUi();
        createMainSeries();
        applyThemeAndColors();
        renderActiveTimeframe(false, false);
        updatePaperUi();
        showToast(
          `Layout berhasil dimuat: ${loadedDrawings.length} gambar, indikator, akun simulasi & jurnal diterapkan.`,
          "success"
        );
      } catch (err) {
        showToast("Gagal memuat JSON: " + err.message, "error");
      } finally {
        dom.jsonFileInput.value = "";
      }
    };
    reader.onerror = () => {
      showToast("Gagal membaca file JSON.", "error");
      dom.jsonFileInput.value = "";
    };
    reader.readAsText(file);
  }

  /* ========================================================================
     Rendering & Timeframe Resampling
     ======================================================================== */
  function setRawDataset(dataset) {
    exitReplay(true);
    rawDataset = dataset;
    resampledCache.clear();
    dom.symbolName.textContent = dataset.meta.symbol || "XAUUSD";
    dom.sourceBadge.textContent = dataset.meta.sourceLabel || "Lokal";
    renderActiveTimeframe(true, false);
  }

  function getOrBuildFullResampled(tf, offsetMode) {
    const key = tf + "|" + offsetMode;
    if (resampledCache.has(key)) return resampledCache.get(key);
    const res = GoldDataEngine.resampleDataset(rawDataset, tf, offsetMode);
    resampledCache.set(key, res);
    return res;
  }

  function renderActiveTimeframe(
    resetToLatest,
    keepExactVisibleRange,
    explicitLogicalRange = null,
    explicitTimeRange = null,
    explicitPriceRange = null
  ) {
    if (!rawDataset || !chart || !mainSeries) return;

    const prevRange = keepExactVisibleRange
      ? (explicitLogicalRange || chart.timeScale().getVisibleLogicalRange())
      : null;

    let anchorTime = null;
    let wasNearLatest = true;
    if (
      !resetToLatest &&
      !keepExactVisibleRange &&
      !replay.active &&
      activeResampled &&
      activeResampled.candles.length > 0
    ) {
      const vis = chart.timeScale().getVisibleLogicalRange();
      const prevLen = activeResampled.candles.length;
      if (vis) {
        wasNearLatest = vis.to >= prevLen - 15;
        if (!wasNearLatest) {
          const centerIdx = Math.max(
            0,
            Math.min(prevLen - 1, Math.round((vis.from + vis.to) * 0.5))
          );
          anchorTime = activeResampled.candles[centerIdx].time;
        }
      }
    }

    const fullRes = getOrBuildFullResampled(settings.timeframe, settings.brokerOffset);
    const displayRes = replay.active
      ? GoldDataEngine.buildReplaySlice(rawDataset, fullRes, replay.m1Index)
      : fullRes;

    activeResampled = displayRes;

    chart.applyOptions({
      timeScale: {
        timeVisible: settings.timeframe !== "D1",
        secondsVisible: false,
      },
    });

    if (settings.chartType === "line") {
      mainSeries.setData(displayRes.lineData);
    } else {
      mainSeries.setData(displayRes.candles);
    }

    sessionPrimitive.setBarsUtc(displayRes.utcSeconds, settings.timeframe);
    periodSeparatorPrimitive.setBars(displayRes.candles, settings.timeframe);
    if (indicatorManager) {
      indicatorManager.setConfig(settings.indicators);
      indicatorManager.recomputeAll(displayRes.candles);
    }

    const total = displayRes.candles.length;
    if (total > 0) {
      if (keepExactVisibleRange && prevRange) {
        chart.timeScale().setVisibleLogicalRange({
          from: prevRange.from,
          to: prevRange.to,
        });
        if (explicitPriceRange) {
          try {
            const ps = chart.priceScale("right");
            if (typeof ps.setVisibleRange === "function") {
              ps.setVisibleRange(explicitPriceRange);
            }
          } catch (_) {}
        }
      } else if (keepExactVisibleRange && explicitTimeRange) {
        try {
          chart.timeScale().setVisibleRange(explicitTimeRange);
        } catch (_) {}
      } else {
        const defaultBars =
          settings.timeframe === "D1"
            ? 135
            : settings.timeframe === "H4"
            ? 145
            : 160;

        if (anchorTime !== null && !wasNearLatest && !replay.active) {
          const targetIdx = GoldDataEngine.findBarIndexByTime(
            displayRes.candles,
            anchorTime
          );
          const half = Math.floor(defaultBars / 2);
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(-5, targetIdx - half),
            to: Math.min(total + 10, targetIdx + half),
          });
        } else {
          const rightPad = replay.active ? 18 : 10;
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(-5, total - defaultBars),
            to: total + rightPad,
          });
        }
      }
    }

    if (drawingManager) drawingManager.redraw();
    if (paperTrading) {
      paperTrading.redraw();
      updatePaperUi();
    }
    updateIndicatorLegendAndBadge();
    updateLegendForBar(total > 0 ? displayRes.candles[total - 1] : null, total - 1);
    updateStatusBar();
    syncUiState();
  }

  function applyThemeAndColors() {
    document.documentElement.setAttribute("data-theme", settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", settings.theme === "dark" ? "#131722" : "#ffffff");
    }
    if (chart) chart.applyOptions(getChartThemeOptions());
    if (mainSeries) {
      if (settings.chartType === "line") mainSeries.applyOptions(getLineOptions());
      else mainSeries.applyOptions(getCandlestickOptions());
    }
    if (sessionPrimitive) {
      sessionPrimitive.setConfig({
        enabled: settings.sessionEnabled,
        theme: settings.theme,
        opacity: settings.sessionOpacity,
        visibility: settings.sessionVisibility,
      });
    }
    if (periodSeparatorPrimitive) {
      periodSeparatorPrimitive.setConfig({
        enabled: settings.periodSeparatorEnabled,
        theme: settings.theme,
      });
    }
    if (drawingManager) {
      drawingManager.setConfig({
        theme: settings.theme,
        riskUsd: settings.riskUsd,
        contractSize: settings.contractSize,
        leverage: settings.leverage,
        equity: settings.equity,
        fibTemplate: settings.fibTemplate,
        lineWidths: settings.drawingLineWidths,
      });
      renderSelectionToolbar(drawingManager.getSelected());
    }
    if (paperTrading) {
      paperTrading.setTheme(settings.theme);
    }
    syncUiState();
  }

  /* ========================================================================
     Bar Replay Engine (with Live Real-Time Indicator Updates)
     ======================================================================== */
  function setCutSelectionMode(enable) {
    if (!rawDataset || !activeResampled || activeResampled.candles.length === 0) {
      showToast("Muat data grafik terlebih dahulu sebelum memulai Bar Replay.", "warn");
      return;
    }
    if (enable) {
      pauseReplay();
      if (drawingManager) {
        drawingManager.setTool(drawingManager.getPointerMode());
        drawingManager.selectById(null);
      }
    }
    replay.selectingCut = Boolean(enable);
    applyCrosshairOptions();
    syncUiState();
  }

  function handleChartClick(param) {
    if (!replay.selectingCut || !rawDataset || !activeResampled) return;
    if (!param) return;

    const candles = activeResampled.candles;
    if (candles.length === 0) return;

    let clickedIdx = -1;
    if (typeof param.logical === "number" && Number.isFinite(param.logical)) {
      clickedIdx = Math.max(0, Math.min(candles.length - 1, Math.round(param.logical)));
    } else if (param.time !== undefined && param.time !== null) {
      clickedIdx = GoldDataEngine.findBarIndexByTime(candles, param.time);
    }
    if (clickedIdx < 0) return;

    const fullRes = getOrBuildFullResampled(settings.timeframe, settings.brokerOffset);
    const rawCutM1 = fullRes.m1EndIndices[clickedIdx];
    const cutM1Idx = replay.active ? Math.min(rawCutM1, replay.m1Index) : rawCutM1;
    replay.selectingCut = false;
    replay.active = true;
    replay.m1Index = cutM1Idx;
    pauseReplay();

    renderActiveTimeframe(true, false);
    showToast(
      `Bar Replay dimulai dari ${fmtDateTimeBroker(rawDataset.utcSec[cutM1Idx])}.`,
      "success"
    );
  }

  function startReplayPlayback() {
    if (!replay.active || !rawDataset) return;
    if (replay.m1Index >= rawDataset.count - 1) {
      showToast("Bar Replay sudah mencapai candle terakhir.", "warn");
      return;
    }
    replay.playing = true;
    clearInterval(replay.timerId);
    const intervalMs = Math.max(50, Math.round(1000 / settings.replaySpeed));
    replay.timerId = setInterval(() => stepReplayForward(true), intervalMs);
    syncUiState();
  }

  function pauseReplay() {
    replay.playing = false;
    if (replay.timerId !== null) {
      clearInterval(replay.timerId);
      replay.timerId = null;
    }
    syncUiState();
  }

  function toggleReplayPlay() {
    if (!replay.active) return;
    if (replay.playing) pauseReplay();
    else startReplayPlayback();
  }

  function stepReplayForward(fromTimer) {
    if (!replay.active || !rawDataset || !activeResampled || !mainSeries) return;
    if (replay.m1Index >= rawDataset.count - 1) {
      pauseReplay();
      showToast("Sudah mencapai candle paling akhir.", "warn");
      return;
    }

    const fullRes = getOrBuildFullResampled(settings.timeframe, settings.brokerOffset);
    const prevM1 = replay.m1Index;
    let openedNewBar = false;

    if (settings.replayStepMode === "m1") {
      replay.m1Index += 1;
      const idx = replay.m1Index;
      const u = rawDataset.utcSec[idx];
      const o = rawDataset.open[idx];
      const h = rawDataset.high[idx];
      const l = rawDataset.low[idx];
      const c = rawDataset.close[idx];

      const bucketTime = GoldDataEngine.getBarBucketTime(
        u,
        settings.timeframe,
        settings.brokerOffset
      );

      const candles = activeResampled.candles;
      const lineData = activeResampled.lineData;
      const lastPos = candles.length - 1;
      const lastBar = lastPos >= 0 ? candles[lastPos] : null;

      if (lastBar && bucketTime <= lastBar.time) {
        if (h > lastBar.high) lastBar.high = h;
        if (l < lastBar.low) lastBar.low = l;
        lastBar.close = c;
        lineData[lastPos].value = c;
        mainSeries.update(settings.chartType === "line" ? lineData[lastPos] : lastBar);
      } else {
        openedNewBar = true;
        const newCandle = { time: bucketTime, open: o, high: h, low: l, close: c };
        const newLine = { time: bucketTime, value: c };
        candles.push(newCandle);
        lineData.push(newLine);
        activeResampled.utcSeconds.push(u);
        const newBarIdx = candles.length - 1;
        mainSeries.update(settings.chartType === "line" ? newLine : newCandle);
        sessionPrimitive.appendBarUtc(u, newBarIdx);
        periodSeparatorPrimitive.appendBar(bucketTime, newBarIdx);
      }

      if (indicatorManager) {
        indicatorManager.updateLastBar(candles, openedNewBar);
        updateIndicatorLegendAndBadge();
      }
      if (paperTrading) {
        paperTrading.evaluateM1Range(rawDataset, prevM1 + 1, replay.m1Index);
        updatePaperUi();
      }
      if (drawingManager) drawingManager.redraw();
      if (!isCrosshairHovering) {
        const curLast = candles.length - 1;
        updateLegendForBar(candles[curLast], curLast);
      }
      updateReplayTimeLabel();
      updateStatusBar();
    } else {
      const nextM1 = GoldDataEngine.computeReplayStep(
        rawDataset,
        fullRes,
        replay.m1Index,
        "tf",
        +1
      );
      if (nextM1 === replay.m1Index) {
        pauseReplay();
        showToast("Sudah mencapai candle paling akhir.", "warn");
        return;
      }
      replay.m1Index = nextM1;

      const targetBucket = GoldDataEngine.findBucketForM1Index(fullRes, nextM1);
      const candles = activeResampled.candles;
      const lineData = activeResampled.lineData;
      const curLen = candles.length;

      if (targetBucket === curLen - 1 && curLen > 0) {
        const completed = { ...fullRes.candles[targetBucket] };
        const completedLine = { time: completed.time, value: completed.close };
        candles[curLen - 1] = completed;
        lineData[curLen - 1] = completedLine;
        mainSeries.update(settings.chartType === "line" ? completedLine : completed);
        if (indicatorManager) {
          indicatorManager.updateLastBar(candles, false);
          updateIndicatorLegendAndBadge();
        }
      } else if (targetBucket === curLen) {
        openedNewBar = true;
        const nextBar = { ...fullRes.candles[targetBucket] };
        const nextLine = { time: nextBar.time, value: nextBar.close };
        const nextUtc = fullRes.utcSeconds[targetBucket];
        candles.push(nextBar);
        lineData.push(nextLine);
        activeResampled.utcSeconds.push(nextUtc);
        mainSeries.update(settings.chartType === "line" ? nextLine : nextBar);
        sessionPrimitive.appendBarUtc(nextUtc, targetBucket);
        periodSeparatorPrimitive.appendBar(nextBar.time, targetBucket);
        if (indicatorManager) {
          indicatorManager.updateLastBar(candles, true);
          updateIndicatorLegendAndBadge();
        }
      } else {
        renderActiveTimeframe(false, true);
      }

      if (paperTrading) {
        paperTrading.evaluateM1Range(rawDataset, prevM1 + 1, replay.m1Index);
        updatePaperUi();
      }
      if (drawingManager) drawingManager.redraw();
      if (!isCrosshairHovering) {
        const curLast = candles.length - 1;
        updateLegendForBar(candles[curLast], curLast);
      }
      updateReplayTimeLabel();
      updateStatusBar();
    }

    if (replay.m1Index >= rawDataset.count - 1 && fromTimer) {
      pauseReplay();
      showToast("Simulasi Bar Replay selesai (mencapai data terakhir).", "success");
    }
  }

  function stepReplayBackward() {
    if (!replay.active || !rawDataset) return;
    pauseReplay();
    const fullRes = getOrBuildFullResampled(settings.timeframe, settings.brokerOffset);
    const prevM1 = GoldDataEngine.computeReplayStep(
      rawDataset,
      fullRes,
      replay.m1Index,
      settings.replayStepMode,
      -1
    );
    if (prevM1 === replay.m1Index) {
      showToast("Sudah berada di candle paling awal.", "warn");
      return;
    }
    replay.m1Index = prevM1;
    renderActiveTimeframe(false, true);
  }

  function exitReplay(silent) {
    const wasActive = replay.active || replay.selectingCut;
    pauseReplay();
    replay.active = false;
    replay.selectingCut = false;
    replay.m1Index = -1;
    if (wasActive && !silent && rawDataset) {
      renderActiveTimeframe(true, false);
      showToast("Keluar dari Bar Replay — seluruh data historis ditampilkan kembali.", "success");
    } else {
      syncUiState();
    }
  }

  /* ========================================================================
     Formatting, Legend & Status Bar
     ======================================================================== */
  function fmtPrice(v) {
    return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "-";
  }

  function fmtDateShort(utcSec) {
    if (!utcSec) return "-";
    const d = new Date(utcSec * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }

  function fmtDateTimeBroker(utcSec) {
    if (!utcSec) return "--";
    const off = GoldDataEngine.getBrokerOffsetSeconds(utcSec, settings.brokerOffset);
    const d = new Date((utcSec + off) * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  }

  function updateReplayTimeLabel() {
    if (replay.active && rawDataset && replay.m1Index >= 0) {
      dom.replayTimeLabel.textContent = fmtDateTimeBroker(rawDataset.utcSec[replay.m1Index]);
    } else {
      dom.replayTimeLabel.textContent = "Pilih titik potong";
    }
  }

  function updateLegendForBar(candle, barIndex) {
    const sym = rawDataset ? rawDataset.meta.symbol : "XAUUSD";
    const broker = rawDataset ? rawDataset.meta.broker : "XM";
    const replaySuffix = replay.active ? " [REPLAY]" : "";
    dom.legendTitle.textContent = `${sym} · ${settings.timeframe} · ${broker}${replaySuffix}`;

    if (!candle) {
      dom.legendOhlc.innerHTML = "";
      dom.legendChange.textContent = "";
      dom.legendSessionTag.textContent = "";
      return;
    }

    const diff = candle.close - candle.open;
    const pct = candle.open !== 0 ? (diff / candle.open) * 100 : 0;
    const isUp = diff >= 0;
    const cls = isUp ? "val-up" : "val-down";

    dom.legendOhlc.innerHTML =
      `<span class="${cls}">O<b>${fmtPrice(candle.open)}</b></span>` +
      `<span class="${cls}">H<b>${fmtPrice(candle.high)}</b></span>` +
      `<span class="${cls}">L<b>${fmtPrice(candle.low)}</b></span>` +
      `<span class="${cls}">C<b>${fmtPrice(candle.close)}</b></span>`;

    const sign = isUp ? "+" : "";
    dom.legendChange.textContent = `${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)`;
    dom.legendChange.className = "legend-change " + (isUp ? "up" : "down");

    if (
      activeResampled &&
      barIndex >= 0 &&
      barIndex < activeResampled.utcSeconds.length &&
      settings.timeframe !== "H4" &&
      settings.timeframe !== "D1"
    ) {
      const sessNames = GoldSessionHighlight.getSessionsAtUtc(
        activeResampled.utcSeconds[barIndex]
      );
      dom.legendSessionTag.textContent =
        sessNames.length > 0 ? "· Sesi " + sessNames.join(" + ") : "";
    } else {
      dom.legendSessionTag.textContent = "";
    }
  }

  function handleCrosshairMove(param) {
    if (!activeResampled || activeResampled.candles.length === 0) return;

    if (!param || !param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
      isCrosshairHovering = false;
      const lastIdx = activeResampled.candles.length - 1;
      updateLegendForBar(activeResampled.candles[lastIdx], lastIdx);
      return;
    }

    isCrosshairHovering = true;
    const idx = GoldDataEngine.findBarIndexByTime(activeResampled.candles, param.time);
    updateLegendForBar(activeResampled.candles[idx], idx);
  }

  function updateStatusBar() {
    if (!rawDataset || !activeResampled) return;
    const startStr = fmtDateShort(rawDataset.meta.startTs);
    const activeEndTs =
      replay.active && replay.m1Index >= 0
        ? rawDataset.utcSec[replay.m1Index]
        : rawDataset.meta.endTs;
    const endStr = fmtDateShort(activeEndTs);
    const m1Visible = replay.active ? replay.m1Index + 1 : rawDataset.count;
    const m1Count = m1Visible.toLocaleString("id-ID");
    const tfCount = activeResampled.candles.length.toLocaleString("id-ID");
    const offInfo = GoldDataEngine.OFFSET_MODES[settings.brokerOffset];
    const periodRule =
      settings.timeframe === "D1" ? "Bulan" : settings.timeframe === "H4" ? "Minggu" : "Hari";

    dom.statusRange.textContent = replay.active
      ? `REPLAY: ${startStr} s/d ${fmtDateTimeBroker(activeEndTs)}`
      : `${startStr} s/d ${endStr}`;
    dom.statusCounts.textContent = `${m1Count} bar M1 -> ${tfCount} bar ${settings.timeframe}`;
    dom.statusOffset.textContent = `Server: ${offInfo ? offInfo.short : settings.brokerOffset}${
      settings.periodSeparatorEnabled ? " · Pemisah: " + periodRule : ""
    }`;
  }

  /* ========================================================================
     UI State Sync & Event Wiring
     ======================================================================== */
  function syncUiState() {
    dom.tfButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tf === settings.timeframe);
    });

    dom.btnCandle.classList.toggle("active", settings.chartType === "candlestick");
    dom.btnLine.classList.toggle("active", settings.chartType === "line");

    const tfAllowsSession = settings.timeframe !== "H4" && settings.timeframe !== "D1";
    dom.btnSession.classList.toggle("active", settings.sessionEnabled && tfAllowsSession);
    dom.btnSession.classList.toggle("muted-active", settings.sessionEnabled && !tfAllowsSession);
    dom.sessionLegend.classList.toggle("hidden", !(settings.sessionEnabled && tfAllowsSession));

    dom.btnPeriod.classList.toggle("active", settings.periodSeparatorEnabled);
    dom.chkPeriodSeparator.checked = settings.periodSeparatorEnabled;

    const showReplayBar = settings.replayBarVisible || replay.active || replay.selectingCut;
    dom.btnReplayToggle.classList.toggle("active", showReplayBar);
    dom.replayBar.classList.toggle("hidden", !showReplayBar);
    dom.replayBar.classList.toggle("replay-live", replay.active);
    dom.replayBar.classList.toggle("replay-playing", replay.playing);

    dom.chartStage.classList.toggle("cut-mode", replay.selectingCut);
    dom.cutBanner.classList.toggle("hidden", !replay.selectingCut);
    dom.btnReplayCut.classList.toggle("active", replay.selectingCut);

    dom.btnReplayBack.disabled = !replay.active;
    dom.btnReplayPlay.disabled = !replay.active;
    dom.btnReplayNext.disabled = !replay.active;
    dom.btnReplayExit.disabled = !replay.active;

    dom.iconReplayPlay.style.display = replay.playing ? "none" : "block";
    dom.iconReplayPause.style.display = replay.playing ? "block" : "none";
    dom.replayBadgeText.textContent = replay.playing
      ? "PLAYING"
      : replay.active
      ? "REPLAY"
      : "SIAP";

    dom.replaySpeedSelect.value = String(settings.replaySpeed);
    dom.replayModeSelect.value = settings.replayStepMode;
    updateReplayTimeLabel();

    dom.offsetSelect.value = settings.brokerOffset;
    dom.settingsOffsetSelect.value = settings.brokerOffset;

    dom.themeCards.forEach((card) => {
      card.classList.toggle("active", card.dataset.themeChoice === settings.theme);
    });

    const c = settings.colors;
    dom.inpUpColor.value = c.upColor;
    dom.inpDownColor.value = c.downColor;
    dom.inpWickUp.value = c.wickUpColor;
    dom.inpWickDown.value = c.wickDownColor;
    dom.inpLineColor.value = c.lineColor;
    dom.hexUp.textContent = c.upColor.toUpperCase();
    dom.hexDown.textContent = c.downColor.toUpperCase();
    dom.hexWickUp.textContent = c.wickUpColor.toUpperCase();
    dom.hexWickDown.textContent = c.wickDownColor.toUpperCase();
    dom.hexLine.textContent = c.lineColor.toUpperCase();

    dom.settingsEquity.value = String(settings.equity);
    dom.settingsLeverage.value = String(settings.leverage);
    dom.settingsRiskUsd.value = String(settings.riskUsd);
    dom.settingsContractSize.value = String(settings.contractSize);

    dom.chkAsia.checked = settings.sessionVisibility.asia;
    dom.chkLondon.checked = settings.sessionVisibility.london;
    dom.chkNy.checked = settings.sessionVisibility.ny;
    const pct = Math.round(settings.sessionOpacity * 100);
    dom.rngSessOpacity.value = String(pct);
    dom.valSessOpacity.textContent = pct + "%";
  }

  function toggleSettingsPanel(forceOpen) {
    dom.layoutDropdown.classList.remove("open");
    if (forceOpen !== false) {
      dom.indicatorsPanel.classList.remove("open");
      dom.indicatorsBackdrop.classList.remove("open");
      dom.paperPanel.classList.remove("open");
      dom.paperBackdrop.classList.remove("open");
    }
    const shouldOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : !dom.settingsPanel.classList.contains("open");
    dom.settingsPanel.classList.toggle("open", shouldOpen);
    dom.settingsBackdrop.classList.toggle("open", shouldOpen);
    dom.btnSettings.classList.toggle("active", shouldOpen);
  }

  function toggleLayoutDropdown(forceOpen) {
    const shouldOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : !dom.layoutDropdown.classList.contains("open");
    dom.layoutDropdown.classList.toggle("open", shouldOpen);
  }

  function handleLoadLocalData(silentFallbackToSample) {
    setLoading(true, "Memuat data M1 lokal...");
    setTimeout(() => {
      GoldDataEngine.loadLocal2YData(settings.brokerOffset)
        .then((dataset) => {
          setRawDataset(dataset);
          setLoading(false);
          const days = Math.round((dataset.meta.endTs - dataset.meta.startTs) / 86400);
          showToast(
            `Berhasil memuat ${dataset.meta.symbol} (${dataset.meta.sourceLabel}): ${dataset.count.toLocaleString("id-ID")} bar M1 (~${days} hari).`,
            "success"
          );
        })
        .catch((err) => {
          setLoading(false);
          if (silentFallbackToSample) {
            handleLoadSample(true);
            showToast("Data lokal belum tersedia. Memuat Data Sampel cadangan.", "warn");
          } else {
            showToast(err.message, "warn");
          }
        });
    }, 30);
  }

  function handleLoadSample(quiet) {
    setLoading(true, "Menyiapkan data sampel Gold Spot (M1)...");
    setTimeout(() => {
      try {
        const ds = GoldDataEngine.generateSampleM1Data();
        setRawDataset(ds);
        if (!quiet) {
          showToast(`Data sampel dimuat (${ds.count.toLocaleString("id-ID")} bar M1 simulasi).`, "success");
        }
      } catch (err) {
        showToast("Gagal membuat data sampel: " + err.message, "error");
      } finally {
        setLoading(false);
      }
    }, 25);
  }

  function handleCsvFileSelected(file) {
    if (!file) return;
    setLoading(true, `Membaca ${file.name}...`);
    const reader = new FileReader();
    reader.onload = () => {
      setTimeout(() => {
        try {
          const ds = GoldDataEngine.parseCsvText(
            String(reader.result || ""),
            file.name,
            settings.brokerOffset
          );
          setRawDataset(ds);
          showToast(`Import berhasil: ${file.name} (${ds.count.toLocaleString("id-ID")} bar).`, "success");
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          setLoading(false);
          dom.csvFileInput.value = "";
        }
      }, 25);
    };
    reader.onerror = () => {
      setLoading(false);
      showToast("Gagal membaca file CSV.", "error");
      dom.csvFileInput.value = "";
    };
    reader.readAsText(file);
  }

  function bindEvents() {
    // Timeframe buttons
    dom.tfButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tf = btn.dataset.tf;
        if (tf === settings.timeframe) return;
        settings.timeframe = tf;
        saveSettings();
        const visibleM1Count = replay.active ? replay.m1Index + 1 : rawDataset ? rawDataset.count : 0;
        if (tf === "M1" && visibleM1Count > 180000) {
          setLoading(true, "Menampilkan grafik M1...");
          setTimeout(() => {
            renderActiveTimeframe(false, false);
            setLoading(false);
          }, 20);
        } else {
          renderActiveTimeframe(false, false);
        }
      });
    });

    // Chart type toggle — simpan rentang horizontal (dan skala harga manual bila aktif)
    // SEBELUM createMainSeries() menghapus series lama agar posisi chart tidak loncat ke ujung kanan.
    const switchChartType = (nextType) => {
      if (settings.chartType === nextType) return;
      let savedLogicalRange = null;
      let savedTimeRange = null;
      let savedPriceRange = null;
      if (chart) {
        try {
          const lr = chart.timeScale().getVisibleLogicalRange();
          if (lr && Number.isFinite(lr.from) && Number.isFinite(lr.to)) {
            savedLogicalRange = { from: lr.from, to: lr.to };
          }
        } catch (_) {}
        try {
          const tr = chart.timeScale().getVisibleRange();
          if (tr && tr.from != null && tr.to != null) {
            savedTimeRange = { from: tr.from, to: tr.to };
          }
        } catch (_) {}
        try {
          const ps = chart.priceScale("right");
          const opts = typeof ps.options === "function" ? ps.options() : null;
          if (opts && opts.autoScale === false && typeof ps.getVisibleRange === "function") {
            const pr = ps.getVisibleRange();
            if (pr && Number.isFinite(pr.from) && Number.isFinite(pr.to)) {
              savedPriceRange = { from: pr.from, to: pr.to };
            }
          }
        } catch (_) {}
      }

      settings.chartType = nextType;
      saveSettings();
      createMainSeries();
      renderActiveTimeframe(false, true, savedLogicalRange, savedTimeRange, savedPriceRange);
    };

    dom.btnCandle.addEventListener("click", () => switchChartType("candlestick"));
    dom.btnLine.addEventListener("click", () => switchChartType("line"));

    // Session highlight toggle
    dom.btnSession.addEventListener("click", () => {
      settings.sessionEnabled = !settings.sessionEnabled;
      saveSettings();
      sessionPrimitive.setConfig({ enabled: settings.sessionEnabled });
      syncUiState();
      if (settings.sessionEnabled && (settings.timeframe === "H4" || settings.timeframe === "D1")) {
        showToast("Penanda sesi aktif, otomatis disembunyikan di H4 & D1.", "warn");
      }
    });

    // Period Separator toggle
    const setPeriodSeparator = (enabled) => {
      settings.periodSeparatorEnabled = Boolean(enabled);
      saveSettings();
      periodSeparatorPrimitive.setConfig({ enabled: settings.periodSeparatorEnabled });
      updateStatusBar();
      syncUiState();
    };
    dom.btnPeriod.addEventListener("click", () => setPeriodSeparator(!settings.periodSeparatorEnabled));
    dom.chkPeriodSeparator.addEventListener("change", (e) => setPeriodSeparator(e.target.checked));

    // Indicators Popover & BB Controls
    dom.btnIndicators.addEventListener("click", () => toggleIndicatorsPanel());
    dom.btnCloseIndicators.addEventListener("click", () => toggleIndicatorsPanel(false));
    dom.indicatorsBackdrop.addEventListener("click", () => toggleIndicatorsPanel(false));

    const bindBbChange = () => {
      const bb = settings.indicators.bb;
      bb.enabled = dom.indBbEnabled.checked;
      bb.fillEnabled = dom.indBbFill.checked;
      const p = parseInt(dom.indBbPeriod.value, 10);
      if (Number.isFinite(p) && p >= 2 && p <= 500) bb.period = p;
      const sd = parseFloat(dom.indBbStdDev.value);
      if (Number.isFinite(sd) && sd >= 0.1 && sd <= 10) bb.stdDev = sd;
      bb.source = dom.indBbSource.value;
      bb.lineWidth = parseFloat(dom.indBbWidth.value) || 1.5;
      bb.upperColor = dom.indBbUpperColor.value;
      bb.middleColor = dom.indBbMidColor.value;
      bb.lowerColor = dom.indBbLowerColor.value;
      applyIndicatorUpdates();
    };
    dom.indBbEnabled.addEventListener("change", bindBbChange);
    dom.indBbFill.addEventListener("change", bindBbChange);
    dom.indBbPeriod.addEventListener("input", bindBbChange);
    dom.indBbStdDev.addEventListener("input", bindBbChange);
    dom.indBbSource.addEventListener("change", bindBbChange);
    dom.indBbWidth.addEventListener("change", bindBbChange);
    dom.indBbUpperColor.addEventListener("input", bindBbChange);
    dom.indBbMidColor.addEventListener("input", bindBbChange);
    dom.indBbLowerColor.addEventListener("input", bindBbChange);

    dom.btnResetIndicators.addEventListener("click", () => {
      settings.indicators = GoldIndicators.normalizeConfig(null);
      renderIndicatorSlotsUi();
      applyIndicatorUpdates();
      showToast("Pengaturan indikator dikembalikan ke default.", "success");
    });

    // Bar Replay controls
    dom.btnReplayToggle.addEventListener("click", () => {
      if (replay.active) {
        showToast("Klik 'Exit Replay' pada bilah replay untuk keluar dari mode simulasi.");
        return;
      }
      settings.replayBarVisible = !settings.replayBarVisible;
      if (!settings.replayBarVisible) replay.selectingCut = false;
      saveSettings();
      syncUiState();
    });

    dom.btnReplayCut.addEventListener("click", () => setCutSelectionMode(!replay.selectingCut));
    dom.btnCancelCut.addEventListener("click", () => setCutSelectionMode(false));
    dom.btnReplayBack.addEventListener("click", () => stepReplayBackward());
    dom.btnReplayPlay.addEventListener("click", () => toggleReplayPlay());
    dom.btnReplayNext.addEventListener("click", () => {
      pauseReplay();
      stepReplayForward(false);
    });
    dom.btnReplayExit.addEventListener("click", () => exitReplay(false));

    dom.replaySpeedSelect.addEventListener("change", (e) => {
      settings.replaySpeed = Number(e.target.value) || 2;
      saveSettings();
      if (replay.playing) startReplayPlayback();
    });

    dom.replayModeSelect.addEventListener("change", (e) => {
      settings.replayStepMode = e.target.value === "tf" ? "tf" : "m1";
      saveSettings();
      showToast(
        settings.replayStepMode === "m1"
          ? "Mode Replay: Per Menit (M1) — candle tumbuh perlahan dengan sumbunya."
          : "Mode Replay: Per Candle Aktif — lompat 1 candle sesuai timeframe."
      );
    });

    // Paper Trading Account Panel & Backtest Journal Events
    dom.btnPaperAccount.addEventListener("click", () => togglePaperPanel());
    dom.btnClosePaper.addEventListener("click", () => togglePaperPanel(false));
    dom.paperBackdrop.addEventListener("click", () => togglePaperPanel(false));

    dom.paperEnabled.addEventListener("change", () => {
      paperTrading.updateSettings({ enabled: dom.paperEnabled.checked });
      showToast(
        dom.paperEnabled.checked
          ? "Simulasi Akun Paper Trading AKTIF. Tombol Order di sidebar kiri kini siap dipakai."
          : "Simulasi Akun dinonaktifkan.",
        dom.paperEnabled.checked ? "success" : ""
      );
    });

    dom.paperInitialEquity.addEventListener("input", () => {
      const v = parseFloat(dom.paperInitialEquity.value);
      if (Number.isFinite(v) && v >= 10) paperTrading.updateSettings({ initialEquity: v });
    });
    dom.paperLeverage.addEventListener("change", () => {
      const v = parseInt(dom.paperLeverage.value, 10);
      if (Number.isFinite(v) && v > 0) paperTrading.updateSettings({ leverage: v });
    });
    dom.paperSpread.addEventListener("input", () => {
      const v = parseFloat(dom.paperSpread.value);
      if (Number.isFinite(v) && v >= 0) paperTrading.updateSettings({ spread: v });
    });

    dom.btnPaperOpenJournal.addEventListener("click", () => {
      togglePaperPanel(false);
      toggleJournalDrawer(true);
    });

    dom.btnPaperReset.addEventListener("click", () => {
      openModal({
        title: "Reset Akun Simulasi?",
        desc: `Balance akan dikembalikan ke Modal Awal ($${paperTrading.getState().initialEquity.toFixed(2)}), semua posisi terbuka/pending dan jurnal backtest akan dikosongkan.`,
        okLabel: "Reset Akun",
        showInput: false,
        onConfirm: () => {
          paperTrading.resetAccount();
          showToast("Akun simulasi berhasil di-reset.", "success");
        },
      });
    });

    // Sidebar Instant Order Popover
    dom.btnOrderInstant.addEventListener("click", () => {
      if (!paperTrading.getState().enabled) return;
      if (drawingManager) drawingManager.setTool("cursor");
      paperTrading.cancelPendingPlacement();
      const willOpen = !dom.instantOrderPopover.classList.contains("open");
      closeOrderPopovers();
      if (willOpen) {
        dom.instantLot.value = String(paperTrading.getState().defaultLot || 0.01);
        updateInstantTicketPrices();
        dom.instantOrderPopover.classList.add("open");
        dom.btnOrderInstant.classList.add("active");
      }
    });
    dom.btnCloseInstant.addEventListener("click", () => closeOrderPopovers());
    dom.instantLot.addEventListener("input", () => {
      const v = parseFloat(dom.instantLot.value);
      if (Number.isFinite(v) && v >= 0.01) paperTrading.updateSettings({ defaultLot: v });
      updateInstantTicketPrices();
    });

    const execInstant = (dir) => {
      const lot = parseFloat(dom.instantLot.value) || 0.01;
      const sl = parseFloat(dom.instantSl.value);
      const tp = parseFloat(dom.instantTp.value);
      const note = dom.instantNote.value;
      const created = paperTrading.placeInstantOrder({
        direction: dir,
        lot,
        sl: Number.isFinite(sl) && sl > 0 ? sl : null,
        tp: Number.isFinite(tp) && tp > 0 ? tp : null,
        note,
      });
      if (created) {
        dom.instantSl.value = "";
        dom.instantTp.value = "";
        dom.instantNote.value = "";
        closeOrderPopovers();
      }
    };
    dom.btnExecBuy.addEventListener("click", () => execInstant("BUY"));
    dom.btnExecSell.addEventListener("click", () => execInstant("SELL"));

    // Sidebar Pending Order Popover & Placement Mode
    dom.btnOrderPending.addEventListener("click", () => {
      if (!paperTrading.getState().enabled) return;
      if (drawingManager) drawingManager.setTool("cursor");
      const willOpen = !dom.pendingOrderPopover.classList.contains("open");
      paperTrading.cancelPendingPlacement();
      closeOrderPopovers();
      if (willOpen) {
        dom.pendingLot.value = String(paperTrading.getState().defaultLot || 0.01);
        dom.pendingOrderPopover.classList.add("open");
        dom.btnOrderPending.classList.add("active");
      }
    });
    dom.btnClosePending.addEventListener("click", () => closeOrderPopovers());

    dom.pendingTypeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedPendingType = btn.dataset.ptype;
        dom.pendingTypeButtons.forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    dom.btnPlacePendingMode.addEventListener("click", () => {
      const lot = parseFloat(dom.pendingLot.value) || 0.01;
      const slDist = parseFloat(dom.pendingSlDist.value) || 0;
      const tpDist = parseFloat(dom.pendingTpDist.value) || 0;
      const note = dom.pendingNote.value;
      paperTrading.updateSettings({ defaultLot: lot });
      dom.pendingOrderPopover.classList.remove("open");
      if (drawingManager) {
        drawingManager.setTool("cursor");
        drawingManager.selectById(null);
      }
      paperTrading.startPendingPlacement({
        orderType: selectedPendingType,
        lot,
        slDist,
        tpDist,
        note,
      });
      dom.pendingNote.value = "";
    });
    dom.btnCancelPending.addEventListener("click", () => paperTrading.cancelPendingPlacement());

    // Backtest Journal Drawer Events
    dom.btnJournalToggle.addEventListener("click", () => toggleJournalDrawer());
    dom.btnCloseJournal.addEventListener("click", () => toggleJournalDrawer(false));
    dom.btnExportJournalCsv.addEventListener("click", () => {
      paperTrading.exportJournalCsv((u) => fmtDateTimeBroker(u));
    });
    dom.btnResetJournal.addEventListener("click", () => {
      if (paperTrading.getState().journal.length === 0) {
        showToast("Jurnal backtest masih kosong.");
        return;
      }
      openModal({
        title: "Reset Jurnal Backtest?",
        desc: "Seluruh riwayat trade di tabel jurnal akan dihapus (Balance & posisi aktif tidak berubah).",
        okLabel: "Hapus Jurnal",
        showInput: false,
        onConfirm: () => {
          paperTrading.resetJournalOnly();
          showToast("Jurnal backtest dikosongkan.", "success");
        },
      });
    });

    // Left Sidebar Drawing Tools
    dom.sidebarTools.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tool = btn.dataset.tool;
        if (replay.selectingCut) setCutSelectionMode(false);
        closeOrderPopovers();
        if (paperTrading) paperTrading.cancelPendingPlacement();
        if (drawingManager) drawingManager.setTool(tool);
      });
    });

    // Delete Selected & Clear All
    const doDeleteSelected = () => {
      if (drawingManager && drawingManager.deleteSelected()) {
        showToast("Objek gambar dihapus.");
      }
    };
    dom.btnDeleteSelected.addEventListener("click", doDeleteSelected);
    dom.selBtnDelete.addEventListener("click", doDeleteSelected);

    dom.btnClearDrawings.addEventListener("click", () => {
      const count = drawingManager ? drawingManager.getDrawings().length : 0;
      if (count === 0) {
        showToast("Belum ada objek gambar di grafik.");
        return;
      }
      openModal({
        title: "Hapus Semua Gambar?",
        desc: `Anda akan menghapus seluruh ${count} objek gambar (garis, kotak, Fib, RR & catatan) dari grafik.`,
        okLabel: "Hapus Semua",
        showInput: false,
        onConfirm: () => {
          drawingManager.clearAll();
          showToast("Seluruh objek gambar berhasil dihapus.", "success");
        },
      });
    });

    // Selected-Object Popup Controls
    dom.selColorInput.addEventListener("input", () => {
      if (!drawingManager) return;
      const sel = drawingManager.getSelected();
      if (!sel) return;
      drawingManager.updateSelected({ color: dom.selColorInput.value });
    });

    dom.selFillColor.addEventListener("input", () => {
      if (drawingManager) drawingManager.updateSelected({ fillColor: dom.selFillColor.value });
    });

    dom.selFillAlpha.addEventListener("change", () => {
      const a = parseFloat(dom.selFillAlpha.value);
      if (Number.isFinite(a) && drawingManager) {
        drawingManager.updateSelected({ fillAlpha: a });
      }
    });

    dom.selLineWidth.addEventListener("change", () => {
      const lw = parseInt(dom.selLineWidth.value, 10);
      if (!Number.isFinite(lw) || lw < 1 || lw > 4 || !drawingManager) return;
      const sel = drawingManager.getSelected();
      if (!sel) return;
      if (settings.drawingLineWidths && sel.type in settings.drawingLineWidths) {
        settings.drawingLineWidths[sel.type] = lw;
        saveSettings();
        drawingManager.setConfig({ lineWidths: settings.drawingLineWidths });
      }
      drawingManager.updateSelected({ lineWidth: lw });
    });

    // Named Templates for Rectangle & 3-Line Box
    dom.selTplSelect.addEventListener("change", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel) return;
      const tplId = dom.selTplSelect.value;
      dom.selTplDelete.disabled = !tplId;
      if (!tplId) return;
      const list = getTemplateListForType(sel.type);
      const tpl = list.find((t) => t.id === tplId);
      if (!tpl) return;

      const patch = {
        color: tpl.color,
        fillColor: tpl.fillColor || tpl.color,
        fillAlpha: typeof tpl.fillAlpha === "number" ? tpl.fillAlpha : 0.14,
        lineWidth: Number(tpl.lineWidth) || 1,
        templateName: tpl.name,
      };
      if (sel.type === "three_line_box") {
        patch.showLabels = tpl.showLabels !== false;
        patch.topLabel = tpl.topLabel !== undefined ? tpl.topLabel : "High";
        patch.midLabel = tpl.midLabel !== undefined ? tpl.midLabel : "Middle";
        patch.botLabel = tpl.botLabel !== undefined ? tpl.botLabel : "Low";
        patch.showTopLabel = tpl.showTopLabel !== false;
        patch.showMidLabel = tpl.showMidLabel !== false;
        patch.showBotLabel = tpl.showBotLabel !== false;
        drawingManager.setConfig({ tlbDefaults: patch });
      } else {
        drawingManager.setConfig({ rectDefaultStyle: patch });
      }
      drawingManager.updateSelected(patch);
      showToast(`Template "${tpl.name}" diterapkan.`, "success");
    });

    dom.selTplSave.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel || (sel.type !== "rect" && sel.type !== "three_line_box")) return;
      const isTlb = sel.type === "three_line_box";
      openModal({
        title: isTlb ? "Simpan Template 3-Line Box" : "Simpan Template Kotak",
        desc: "Beri nama template gaya ini (warna tepi, isi, transparansi & ketebalan garis):",
        inputValue: sel.templateName || "",
        inputPlaceholder: isTlb ? "Misal: Asian Range / Dealing Range" : "Misal: Supply H1 / Demand M15",
        okLabel: "Simpan Template",
        showInput: true,
        onConfirm: (rawName) => {
          const name = String(rawName || "").trim();
          if (!name) return;
          const list = getTemplateListForType(sel.type);
          const existing = list.find((t) => t.name.toLowerCase() === name.toLowerCase());
          const entry = {
            id: existing ? existing.id : "tpl_" + Date.now().toString(36),
            name,
            color: sel.color || "#2962ff",
            fillColor: sel.fillColor || sel.color || "#2962ff",
            fillAlpha: typeof sel.fillAlpha === "number" ? sel.fillAlpha : isTlb ? 0.08 : 0.14,
            lineWidth: Number(sel.lineWidth) || (isTlb ? 2 : 1),
          };
          if (isTlb) {
            entry.showLabels = sel.showLabels !== false;
            entry.topLabel = sel.topLabel !== undefined ? sel.topLabel : "High";
            entry.midLabel = sel.midLabel !== undefined ? sel.midLabel : "Middle";
            entry.botLabel = sel.botLabel !== undefined ? sel.botLabel : "Low";
            entry.showTopLabel = sel.showTopLabel !== false;
            entry.showMidLabel = sel.showMidLabel !== false;
            entry.showBotLabel = sel.showBotLabel !== false;
            drawingManager.setConfig({ tlbDefaults: { ...entry, templateName: name } });
          } else {
            drawingManager.setConfig({ rectDefaultStyle: { ...entry, templateName: name } });
          }

          if (existing) {
            Object.assign(existing, entry);
          } else {
            list.push(entry);
          }
          saveSettings();
          drawingManager.updateSelected({ templateName: name });
          showToast(`Template "${name}" berhasil disimpan.`, "success");
        },
      });
    });

    dom.selTplDelete.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel) return;
      const tplId = dom.selTplSelect.value;
      if (!tplId) return;
      const list = getTemplateListForType(sel.type);
      const idx = list.findIndex((t) => t.id === tplId);
      if (idx === -1) return;
      const removed = list.splice(idx, 1)[0];
      saveSettings();
      if (sel.templateName === removed.name) {
        drawingManager.updateSelected({ templateName: "" });
      } else {
        renderSelectionToolbar(sel);
      }
      showToast(`Template "${removed.name}" dihapus.`);
    });

    // Pre-draw template picker when Rectangle / 3-Line Box tool is selected
    dom.toolTplSelect.addEventListener("change", () => {
      if (!drawingManager) return;
      const tool = drawingManager.getTool();
      const tplId = dom.toolTplSelect.value;
      if (tool === "rect") {
        if (!tplId) {
          drawingManager.setConfig({
            rectDefaultStyle: {
              color: "#2962ff",
              fillColor: "#2962ff",
              fillAlpha: 0.14,
              lineWidth: settings.drawingLineWidths.rect || 1,
              templateName: "",
            },
          });
          return;
        }
        const tpl = settings.rectTemplates.find((t) => t.id === tplId);
        if (tpl) {
          drawingManager.setConfig({
            rectDefaultStyle: {
              color: tpl.color,
              fillColor: tpl.fillColor || tpl.color,
              fillAlpha: tpl.fillAlpha,
              lineWidth: tpl.lineWidth,
              templateName: tpl.name,
            },
          });
        }
      } else if (tool === "three_line_box") {
        if (!tplId) {
          drawingManager.setConfig({ tlbDefaults: { ...settings.tlbDefaults, templateName: "" } });
          return;
        }
        const tpl = settings.tlbTemplates.find((t) => t.id === tplId);
        if (tpl) {
          drawingManager.setConfig({ tlbDefaults: { ...tpl, templateName: tpl.name } });
        }
      }
    });

    // 3-Line Box Label Controls & Modal
    dom.selTlbLabels.addEventListener("change", () => {
      if (drawingManager) {
        drawingManager.updateSelected({ showLabels: dom.selTlbLabels.checked });
      }
    });
    dom.selTlbEdit.addEventListener("click", () => openTlbLabelModal());
    dom.btnCloseTlbModal.addEventListener("click", closeTlbLabelModal);
    dom.btnTlbDone.addEventListener("click", closeTlbLabelModal);
    dom.tlbModalBackdrop.addEventListener("click", (e) => {
      if (e.target === dom.tlbModalBackdrop) closeTlbLabelModal();
    });
    [dom.tlbChkTop, dom.tlbChkMid, dom.tlbChkBot].forEach((chk) => {
      chk.addEventListener("change", applyTlbModalLive);
    });
    [dom.tlbInpTop, dom.tlbInpMid, dom.tlbInpBot].forEach((inp) => {
      inp.addEventListener("input", applyTlbModalLive);
    });
    dom.btnTlbReset.addEventListener("click", () => {
      dom.tlbChkTop.checked = true;
      dom.tlbInpTop.value = "High";
      dom.tlbChkMid.checked = true;
      dom.tlbInpMid.value = "Middle";
      dom.tlbChkBot.checked = true;
      dom.tlbInpBot.value = "Low";
      applyTlbModalLive();
    });

    dom.selFibLabels.addEventListener("change", () => {
      if (drawingManager) drawingManager.updateSelected({ showLabels: dom.selFibLabels.checked });
    });

    dom.selFibEditLevels.addEventListener("click", () => openFibChecklistModal());

    // Fibonacci Checklist Modal Events
    dom.btnCloseFibModal.addEventListener("click", closeFibChecklistModal);
    dom.btnFibDone.addEventListener("click", closeFibChecklistModal);
    dom.fibModalBackdrop.addEventListener("click", (e) => {
      if (e.target === dom.fibModalBackdrop) closeFibChecklistModal();
    });

    dom.btnFibAddLevel.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel || sel.type !== "fib") return;
      sel.fibLevels.push({ value: 2.0, enabled: true, showLabel: true, showPrice: true, color: "#6366f1" });
      persistFibChanges(sel);
      renderFibChecklistRows(sel);
    });

    dom.btnFibResetLevels.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel || sel.type !== "fib") return;
      sel.fibLevels = GoldDrawingManager.cloneFibTemplate(GoldDrawingManager.DEFAULT_FIB_TEMPLATE);
      persistFibChanges(sel);
      renderFibChecklistRows(sel);
      showToast("Level Fibonacci dikembalikan ke default (0 – 4.236).", "success");
    });

    // Text Selected Controls
    dom.selTextEdit.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel || sel.type !== "text") return;
      openModal({
        title: "Edit Catatan Teks",
        desc: "Ubah teks catatan di grafik:",
        inputValue: sel.text || "",
        okLabel: "Simpan",
        showInput: true,
        onConfirm: (val) => {
          const clean = String(val || "").trim();
          if (clean) drawingManager.updateSelected({ text: clean });
        },
      });
    });

    dom.selTextSize.addEventListener("change", () => {
      if (drawingManager) {
        drawingManager.updateSelected({ fontSize: Number(dom.selTextSize.value) || 13 });
      }
    });

    // Selected RR Simulation Controls (Lot Auto/Manual, Leverage, Equity, Risk)
    const applyRiskConfig = (patch) => {
      if (patch.riskUsd > 0) settings.riskUsd = patch.riskUsd;
      if (patch.contractSize > 0) settings.contractSize = patch.contractSize;
      if (patch.equity > 0) settings.equity = patch.equity;
      if (patch.leverage > 0) settings.leverage = patch.leverage;
      saveSettings();
      if (drawingManager) {
        drawingManager.setConfig({
          riskUsd: settings.riskUsd,
          contractSize: settings.contractSize,
          equity: settings.equity,
          leverage: settings.leverage,
        });
      }
      dom.settingsRiskUsd.value = String(settings.riskUsd);
      dom.settingsContractSize.value = String(settings.contractSize);
      dom.settingsEquity.value = String(settings.equity);
      dom.settingsLeverage.value = String(settings.leverage);
    };

    dom.selRrLotAuto.addEventListener("click", () => {
      const sel = drawingManager && drawingManager.getSelected();
      if (!sel || (sel.type !== "long_rr" && sel.type !== "short_rr")) return;
      const nextMode = sel.lotMode === "manual" ? "auto" : "manual";
      const curLot = parseFloat(dom.selRrLot.value);
      drawingManager.updateSelected({
        lotMode: nextMode,
        manualLot: Number.isFinite(curLot) && curLot > 0 ? curLot : 0.1,
      });
    });

    dom.selRrLot.addEventListener("input", () => {
      const v = parseFloat(dom.selRrLot.value);
      if (Number.isFinite(v) && v > 0 && drawingManager) {
        drawingManager.updateSelected({ lotMode: "manual", manualLot: v });
      }
    });

    dom.selRrLeverage.addEventListener("change", () => {
      const lev = parseInt(dom.selRrLeverage.value, 10);
      if (Number.isFinite(lev) && lev > 0) {
        applyRiskConfig({ leverage: lev });
        if (drawingManager) drawingManager.updateSelected({ leverage: lev });
      }
    });

    dom.selRrEquity.addEventListener("input", () => {
      const eq = parseFloat(dom.selRrEquity.value);
      if (Number.isFinite(eq) && eq > 0) {
        applyRiskConfig({ equity: eq });
        if (drawingManager) drawingManager.updateSelected({ equity: eq });
      }
    });

    dom.selRrRisk.addEventListener("input", () => {
      const v = parseFloat(dom.selRrRisk.value);
      if (Number.isFinite(v) && v > 0) {
        applyRiskConfig({ riskUsd: v });
        if (drawingManager) {
          drawingManager.updateSelected({ lotMode: "auto" });
        }
      }
    });

    dom.selRrAlwaysLabels.addEventListener("change", () => {
      if (drawingManager) {
        drawingManager.updateSelected({ alwaysShowLabels: dom.selRrAlwaysLabels.checked });
      }
    });

    dom.settingsEquity.addEventListener("input", () => {
      const v = parseFloat(dom.settingsEquity.value);
      if (Number.isFinite(v) && v > 0) {
        applyRiskConfig({ equity: v });
        if (drawingManager) renderSelectionToolbar(drawingManager.getSelected());
      }
    });
    dom.settingsLeverage.addEventListener("change", () => {
      const v = parseInt(dom.settingsLeverage.value, 10);
      if (Number.isFinite(v) && v > 0) {
        applyRiskConfig({ leverage: v });
        if (drawingManager) renderSelectionToolbar(drawingManager.getSelected());
      }
    });
    dom.settingsRiskUsd.addEventListener("input", () => {
      const v = parseFloat(dom.settingsRiskUsd.value);
      if (Number.isFinite(v) && v > 0) {
        applyRiskConfig({ riskUsd: v });
        if (drawingManager) renderSelectionToolbar(drawingManager.getSelected());
      }
    });
    dom.settingsContractSize.addEventListener("input", () => {
      const v = parseFloat(dom.settingsContractSize.value);
      if (Number.isFinite(v) && v > 0) {
        applyRiskConfig({ contractSize: v });
        if (drawingManager) renderSelectionToolbar(drawingManager.getSelected());
      }
    });

    // Save / Load JSON Layout
    dom.btnLayoutMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleLayoutDropdown();
    });
    document.addEventListener("click", (e) => {
      if (!dom.layoutDropdown.contains(e.target) && !dom.btnLayoutMenu.contains(e.target)) {
        dom.layoutDropdown.classList.remove("open");
      }
    });

    const triggerSaveJson = () => {
      dom.layoutDropdown.classList.remove("open");
      exportLayoutJson();
    };
    const triggerLoadJson = () => {
      dom.layoutDropdown.classList.remove("open");
      dom.jsonFileInput.click();
    };
    dom.menuSaveJson.addEventListener("click", triggerSaveJson);
    dom.menuLoadJson.addEventListener("click", triggerLoadJson);
    dom.settingsSaveJson.addEventListener("click", triggerSaveJson);
    dom.settingsLoadJson.addEventListener("click", triggerLoadJson);
    dom.jsonFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) importLayoutJsonFile(e.target.files[0]);
    });

    // Custom Modal Events
    const confirmModal = () => {
      if (!modalState) return;
      const cb = modalState.onConfirm;
      const val = dom.modalInput.value;
      closeModal();
      if (cb) cb(val);
    };
    dom.modalBtnOk.addEventListener("click", confirmModal);
    dom.modalBtnCancel.addEventListener("click", () => {
      closeModal();
      if (drawingManager && drawingManager.getTool() === "text") drawingManager.setTool("cursor");
    });
    dom.modalBackdrop.addEventListener("click", (e) => {
      if (e.target === dom.modalBackdrop) {
        closeModal();
        if (drawingManager && drawingManager.getTool() === "text") drawingManager.setTool("cursor");
      }
    });
    dom.modalInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        confirmModal();
      }
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (dom.fibModalBackdrop.classList.contains("open")) {
          closeFibChecklistModal();
          return;
        }
        if (dom.tlbModalBackdrop.classList.contains("open")) {
          closeTlbLabelModal();
          return;
        }
        if (modalState) {
          closeModal();
          return;
        }
        if (replay.selectingCut) setCutSelectionMode(false);
        if (paperTrading && paperTrading.cancelPendingPlacement()) return;
        closeOrderPopovers();
        togglePaperPanel(false);
        if (drawingManager) {
          if (
            !drawingManager.cancelActiveDraft() &&
            !GoldDrawingManager.isSelectTool(drawingManager.getTool())
          ) {
            drawingManager.setTool(drawingManager.getPointerMode());
          } else {
            drawingManager.selectById(null);
          }
        }
        toggleSettingsPanel(false);
        toggleIndicatorsPanel(false);
        toggleLayoutDropdown(false);
        return;
      }

      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

      if ((e.key === "Delete" || e.key === "Backspace") && drawingManager && drawingManager.getSelected()) {
        e.preventDefault();
        doDeleteSelected();
        return;
      }

      if (replay.active) {
        if (e.code === "Space") {
          e.preventDefault();
          toggleReplayPlay();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          pauseReplay();
          stepReplayForward(false);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          stepReplayBackward();
        }
      }
    });

    // Broker offset
    const onOffsetChange = (val) => {
      settings.brokerOffset = val;
      saveSettings();
      renderActiveTimeframe(false, false);
      const info = GoldDataEngine.OFFSET_MODES[val];
      showToast(`Offset server diatur ke ${info ? info.label : val}.`);
    };
    dom.offsetSelect.addEventListener("change", (e) => onOffsetChange(e.target.value));
    dom.settingsOffsetSelect.addEventListener("change", (e) => onOffsetChange(e.target.value));

    // Data buttons
    dom.btnLoadLocal.addEventListener("click", () => handleLoadLocalData(false));
    dom.btnImportCsv.addEventListener("click", () => dom.csvFileInput.click());
    dom.csvFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) handleCsvFileSelected(e.target.files[0]);
    });
    dom.btnLoadSample.addEventListener("click", () => handleLoadSample(false));

    // Settings popover
    dom.btnSettings.addEventListener("click", () => toggleSettingsPanel());
    dom.btnCloseSettings.addEventListener("click", () => toggleSettingsPanel(false));
    dom.settingsBackdrop.addEventListener("click", () => toggleSettingsPanel(false));

    // Theme & colors
    dom.themeCards.forEach((card) => {
      card.addEventListener("click", () => {
        settings.theme = card.dataset.themeChoice;
        saveSettings();
        applyThemeAndColors();
      });
    });

    const bindColor = (inputEl, key) => {
      inputEl.addEventListener("input", () => {
        settings.colors[key] = inputEl.value;
        saveSettings();
        applyThemeAndColors();
      });
    };
    bindColor(dom.inpUpColor, "upColor");
    bindColor(dom.inpDownColor, "downColor");
    bindColor(dom.inpWickUp, "wickUpColor");
    bindColor(dom.inpWickDown, "wickDownColor");
    bindColor(dom.inpLineColor, "lineColor");

    dom.presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = COLOR_PRESETS[btn.dataset.preset];
        if (!preset) return;
        settings.colors = { ...preset };
        saveSettings();
        applyThemeAndColors();
      });
    });

    const bindSessChk = (el, key) => {
      el.addEventListener("change", () => {
        settings.sessionVisibility[key] = el.checked;
        saveSettings();
        applyThemeAndColors();
      });
    };
    bindSessChk(dom.chkAsia, "asia");
    bindSessChk(dom.chkLondon, "london");
    bindSessChk(dom.chkNy, "ny");

    dom.rngSessOpacity.addEventListener("input", () => {
      settings.sessionOpacity = Number(dom.rngSessOpacity.value) / 100;
      saveSettings();
      applyThemeAndColors();
    });

    dom.btnResetSettings.addEventListener("click", () => {
      const keepTf = settings.timeframe;
      settings = getDefaultSettings();
      settings.timeframe = keepTf;
      saveSettings();
      renderIndicatorSlotsUi();
      createMainSeries();
      applyThemeAndColors();
      renderActiveTimeframe(false, false);
      showToast("Pengaturan tampilan dikembalikan ke default.", "success");
    });

    // Zoom & Navigation
    dom.btnGoLatest.addEventListener("click", () => {
      if (!chart || !activeResampled) return;
      const total = activeResampled.candles.length;
      const rightPad = replay.active ? 18 : 10;
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(-5, total - 160),
        to: total + rightPad,
      });
    });

    dom.btnResetZoom.addEventListener("click", () => {
      if (!chart || !activeResampled) return;
      const total = activeResampled.candles.length;
      const rightPad = replay.active ? 18 : 10;
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(-5, total - 160),
        to: total + rightPad,
      });
      chart.priceScale("right").applyOptions({ autoScale: true });
    });
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    settings = loadSettings();
    cacheDom();
    initChart();
    renderIndicatorSlotsUi();
    syncToolButtons(settings.pointerMode);
    syncUiState();
    updatePaperUi();
    bindEvents();
    handleLoadLocalData(true);
  });
})();
