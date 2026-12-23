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
      fibTemplate: GoldDrawingManager.cloneFibTemplate(
        GoldDrawingManager.DEFAULT_FIB_TEMPLATE
      ),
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
  let drawingManager = null;
  let resizeObserver = null;
  let modalState = null;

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

    // Selected-Object Floating Toolbar
    dom.selectionBar = document.getElementById("selection-bar");
    dom.selTypeLabel = document.getElementById("sel-type-label");
    dom.selColorInput = document.getElementById("sel-color-input");
    dom.selFibControls = document.getElementById("sel-fib-controls");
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
      const pctText = (lv.value * 100).toFixed(1).replace(/\.0$/, "") + "%";

      tr.innerHTML =
        `<td style="text-align:center;"><input type="checkbox" class="fib-chk-line" ${lv.enabled ? "checked" : ""} title="Tampilkan garis level" /></td>` +
        `<td><div class="fib-ratio-wrap"><input type="number" step="0.001" class="fib-ratio-input" value="${lv.value}" /><span class="fib-pct-tag">${pctText}</span></div></td>` +
        `<td style="text-align:center;"><input type="checkbox" class="fib-chk-label" ${lv.showLabel ? "checked" : ""} title="Tampilkan label angka pada level ini" /></td>` +
        `<td><input type="color" class="fib-inp-color" value="${lv.color || "#2962ff"}" /></td>` +
        `<td style="text-align:center;"><button type="button" class="fib-del-row" title="Hapus level ini">&times;</button></td>`;

      const chkLine = tr.querySelector(".fib-chk-line");
      const inpRatio = tr.querySelector(".fib-ratio-input");
      const pctSpan = tr.querySelector(".fib-pct-tag");
      const chkLabel = tr.querySelector(".fib-chk-label");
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
          pctSpan.textContent = (num * 100).toFixed(1).replace(/\.0$/, "") + "%";
          persistFibChanges(sel);
        }
      });

      chkLabel.addEventListener("change", () => {
        lv.showLabel = chkLabel.checked;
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
    toggleSettingsPanel(false);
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
          color: isDark ? "rgba(178, 181, 190, 0.35)" : "rgba(74, 82, 100, 0.3)",
          width: 1,
          style: LightweightCharts.LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#2a2e39" : "#1e222d",
        },
        horzLine: {
          color: isDark ? "rgba(178, 181, 190, 0.35)" : "rgba(74, 82, 100, 0.3)",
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

    drawingManager = new GoldDrawingManager.DrawingManager({
      container: dom.chartContainer,
      theme: settings.theme,
      riskUsd: settings.riskUsd,
      contractSize: settings.contractSize,
      leverage: settings.leverage,
      equity: settings.equity,
      fibTemplate: settings.fibTemplate,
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

  /* ========================================================================
     Selected-Object Popup Toolbar
     ======================================================================== */
  function syncToolButtons(activeTool) {
    dom.sidebarTools.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === activeTool);
    });
    dom.chartContainer.style.cursor = activeTool !== "cursor" ? "crosshair" : "";
  }

  function renderSelectionToolbar(obj) {
    dom.btnDeleteSelected.disabled = !obj;

    if (!obj || replay.selectingCut) {
      dom.selectionBar.classList.add("hidden");
      return;
    }

    dom.selectionBar.classList.remove("hidden");
    dom.selTypeLabel.textContent = TOOL_LABELS[obj.type] || "Objek";
    dom.selColorInput.value = obj.color || "#2962ff";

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
     Save / Load Layout JSON
     ======================================================================== */
  function exportLayoutJson() {
    const payload = {
      app: "GOLD_CHART_APP",
      version: 4,
      exportedAt: new Date().toISOString(),
      settings: deepClone(settings),
      drawings: drawingManager ? drawingManager.getDrawings() : [],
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
          });
          drawingManager.setDrawings(loadedDrawings);
          saveDrawingsToStorage(loadedDrawings);
        }

        renderIndicatorSlotsUi();
        createMainSeries();
        applyThemeAndColors();
        renderActiveTimeframe(false, false);
        showToast(
          `Layout berhasil dimuat: ${loadedDrawings.length} gambar, indikator & pengaturan diterapkan.`,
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

  function renderActiveTimeframe(resetToLatest, keepExactVisibleRange) {
    if (!rawDataset || !chart || !mainSeries) return;

    const prevRange = keepExactVisibleRange
      ? chart.timeScale().getVisibleLogicalRange()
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
        chart.timeScale().setVisibleLogicalRange(prevRange);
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
      });
      renderSelectionToolbar(drawingManager.getSelected());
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
        drawingManager.setTool("cursor");
        drawingManager.selectById(null);
      }
    }
    replay.selectingCut = Boolean(enable);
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

    // Chart type toggle
    dom.btnCandle.addEventListener("click", () => {
      if (settings.chartType === "candlestick") return;
      settings.chartType = "candlestick";
      saveSettings();
      createMainSeries();
      renderActiveTimeframe(false, true);
    });
    dom.btnLine.addEventListener("click", () => {
      if (settings.chartType === "line") return;
      settings.chartType = "line";
      saveSettings();
      createMainSeries();
      renderActiveTimeframe(false, true);
    });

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

    // Left Sidebar Drawing Tools
    dom.sidebarTools.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tool = btn.dataset.tool;
        if (replay.selectingCut) setCutSelectionMode(false);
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
      if (drawingManager) drawingManager.updateSelected({ color: dom.selColorInput.value });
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
      sel.fibLevels.push({ value: 2.0, enabled: true, showLabel: true, color: "#6366f1" });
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
        if (modalState) {
          closeModal();
          return;
        }
        if (replay.selectingCut) setCutSelectionMode(false);
        if (drawingManager) {
          if (!drawingManager.cancelActiveDraft() && drawingManager.getTool() !== "cursor") {
            drawingManager.setTool("cursor");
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
    syncUiState();
    bindEvents();
    handleLoadLocalData(true);
  });
})();
