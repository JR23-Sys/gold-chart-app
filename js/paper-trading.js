/**
 * GOLD_CHART_APP - Paper Trading Simulator, Bid/Ask & Backtest Journal (Tahap 5)
 * ==============================================================================
 * Completely independent from Long RR / Short RR drawing tools.
 *
 * Features:
 *  - Account simulation: Initial Equity ($), Balance, Live Equity (with floating P/L),
 *    Leverage (1:100/500/1000), Margin Used, Spread XAUUSD ($ / pts), Win Rate, Reset.
 *  - Realistic Bid / Ask lines (visible when Paper Trading ON & Bar Replay active):
 *      BUY opens at Ask, closes at Bid; SELL opens at Bid, closes at Ask.
 *  - Instant Orders (BUY / SELL Market) & Pending Orders (BUY/SELL LIMIT & STOP).
 *  - Interactive on-chart Entry / SL / TP lines: drag vertically directly on chart,
 *    click inline [×] to close/cancel/remove SL-TP, or [+SL]/[+TP] to add levels.
 *  - M1-accurate Replay Evaluator: checks every M1 bar (even on H1/H4/D1 timeframes)
 *    for pending triggers and SL/TP hits (conservative rule: SL wins if both hit in 1 M1 bar).
 *  - Backtest Journal with Total Trades, Win/Loss, Win Rate, Net P&L, Profit Factor,
 *    Max Drawdown (%), inline notes, CSV export, localStorage & JSON sync.
 */

(function (global) {
  "use strict";

  const PAPER_STORAGE_KEY = "gold_chart_app_paper_v1";

  function getDefaultPaperState() {
    return {
      enabled: false,
      initialEquity: 1000,
      balance: 1000,
      leverage: 500,
      spread: 0.25, // $0.25 = 25 pts XAUUSD
      contractSize: 100,
      defaultLot: 0.01,
      nextTicketId: 1,
      positions: [],
      journal: [],
    };
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function normalizePaperState(raw) {
    const def = getDefaultPaperState();
    if (!raw || typeof raw !== "object") return def;
    return {
      ...def,
      ...raw,
      enabled: Boolean(raw.enabled),
      initialEquity: Number(raw.initialEquity) > 0 ? Number(raw.initialEquity) : 1000,
      balance: Number.isFinite(Number(raw.balance)) ? Number(raw.balance) : 1000,
      leverage: [100, 500, 1000].includes(Number(raw.leverage)) ? Number(raw.leverage) : 500,
      spread: Number.isFinite(Number(raw.spread)) && Number(raw.spread) >= 0 ? Number(raw.spread) : 0.25,
      contractSize: Number(raw.contractSize) > 0 ? Number(raw.contractSize) : 100,
      defaultLot: Number(raw.defaultLot) > 0 ? Number(raw.defaultLot) : 0.01,
      nextTicketId: Number(raw.nextTicketId) >= 1 ? Math.floor(Number(raw.nextTicketId)) : 1,
      positions: Array.isArray(raw.positions) ? JSON.parse(JSON.stringify(raw.positions)) : [],
      journal: Array.isArray(raw.journal) ? JSON.parse(JSON.stringify(raw.journal)) : [],
    };
  }

  function loadPaperState() {
    try {
      const s = localStorage.getItem(PAPER_STORAGE_KEY);
      if (!s) return getDefaultPaperState();
      return normalizePaperState(JSON.parse(s));
    } catch (_) {
      return getDefaultPaperState();
    }
  }

  function savePaperState(state) {
    try {
      localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function formatOrderTypeLabel(orderType) {
    return String(orderType || "").replace("_", " ");
  }

  /* ========================================================================
     Price Axis View for Bid, Ask & Order Levels
     ======================================================================== */
  class PaperPriceAxisView {
    constructor(series, price, label, backColor, textColor) {
      this._series = series;
      this._price = price;
      this._label = label;
      this._backColor = backColor;
      this._textColor = textColor || "#ffffff";
    }
    coordinate() {
      if (!this._series || !Number.isFinite(this._price)) return -1000;
      const y = this._series.priceToCoordinate(this._price);
      return y === null ? -1000 : y;
    }
    text() {
      if (!Number.isFinite(this._price)) return "";
      return this._label ? `${this._label} ${this._price.toFixed(2)}` : this._price.toFixed(2);
    }
    textColor() {
      return this._textColor;
    }
    backColor() {
      return this._backColor;
    }
    visible() {
      return Number.isFinite(this._price);
    }
    tickVisible() {
      return true;
    }
  }

  /* ========================================================================
     Canvas Renderer for Bid/Ask & Interactive Open/Pending Order Lines
     ======================================================================== */
  class PaperOrderRenderer {
    constructor(manager) {
      this._m = manager;
    }

    draw(target) {
      const m = this._m;
      if (!m._chart || !m._series || !m._state.enabled) return;

      const ctxInfo = m._getContext();
      if (!ctxInfo) return;

      target.useBitmapCoordinateSpace((scope) => {
        const ctx = scope.context;
        const hpr = scope.horizontalPixelRatio;
        const vpr = scope.verticalPixelRatio;
        const cssW = scope.mediaSize.width;
        const bmpW = scope.bitmapSize.width;
        const isDark = m._theme === "dark";

        m._hitBoxes = []; // Reset interactive pill/button hit-boxes each frame

        ctx.save();

        // 1. Draw Bid & Ask lines ONLY when Paper Trading ON & Bar Replay active
        if (ctxInfo.isReplayActive && Number.isFinite(ctxInfo.bidPrice)) {
          const bid = ctxInfo.bidPrice;
          const ask = round2(bid + m._state.spread);
          const yBid = m.priceToY(bid);
          const yAsk = m.priceToY(ask);

          if (yAsk !== null) {
            const ya = Math.round(yAsk * vpr) + 0.5;
            ctx.strokeStyle = "rgba(242, 54, 69, 0.72)";
            ctx.lineWidth = Math.max(1, 1 * hpr);
            ctx.setLineDash([4 * hpr, 3 * hpr]);
            ctx.beginPath();
            ctx.moveTo(0, ya);
            ctx.lineTo(bmpW, ya);
            ctx.stroke();
          }

          if (yBid !== null) {
            const yb = Math.round(yBid * vpr) + 0.5;
            ctx.strokeStyle = "rgba(41, 98, 255, 0.72)";
            ctx.lineWidth = Math.max(1, 1 * hpr);
            ctx.setLineDash([4 * hpr, 3 * hpr]);
            ctx.beginPath();
            ctx.moveTo(0, yb);
            ctx.lineTo(bmpW, yb);
            ctx.stroke();
          }
          ctx.setLineDash([]);
        }

        // 2. Draw all OPEN & PENDING order lines (Entry, SL, TP)
        const bid = ctxInfo.bidPrice;
        const ask = Number.isFinite(bid) ? round2(bid + m._state.spread) : null;
        const positions = m._state.positions;

        for (let i = 0; i < positions.length; i++) {
          const pos = positions[i];
          const isOpen = pos.status === "OPEN";
          const isBuy = pos.direction === "BUY";
          const entryCol = isOpen
            ? isBuy
              ? "#089981"
              : "#f23645"
            : "#d97706";

          // Entry line
          const yEntry = m.priceToY(pos.entryPrice);
          if (yEntry !== null) {
            const ye = Math.round(yEntry * vpr) + 0.5;
            ctx.strokeStyle = entryCol;
            ctx.lineWidth = Math.max(1.2, (isOpen ? 1.5 : 1.3) * hpr);
            ctx.setLineDash(isOpen ? [] : [6 * hpr, 4 * hpr]);
            ctx.beginPath();
            ctx.moveTo(0, ye);
            ctx.lineTo(bmpW, ye);
            ctx.stroke();
            ctx.setLineDash([]);

            let mainText;
            if (isOpen) {
              const flPnl = m.calcFloatingPnl(pos, bid, ask);
              const sign = flPnl >= 0 ? "+" : "-";
              mainText = `#${pos.ticket} ${pos.direction} ${pos.lot.toFixed(2)} | ${sign}$${Math.abs(flPnl).toFixed(2)}`;
            } else {
              mainText = `#${pos.ticket} ${formatOrderTypeLabel(pos.orderType)} ${pos.lot.toFixed(2)} @ ${pos.entryPrice.toFixed(2)}`;
            }

            const actions = [];
            if (pos.sl === null) actions.push({ key: "add_sl", label: "+SL", bg: "#f23645" });
            if (pos.tp === null) actions.push({ key: "add_tp", label: "+TP", bg: "#089981" });
            actions.push({
              key: isOpen ? "close_pos" : "cancel_pos",
              label: "×",
              bg: isDark ? "#363c4e" : "#334155",
            });

            this._drawOrderTagRow(
              ctx,
              pos,
              "entry",
              mainText,
              entryCol,
              actions,
              cssW - 10,
              yEntry,
              hpr,
              vpr
            );
          }

          // SL line (draggable vertically)
          if (pos.sl !== null) {
            const ySl = m.priceToY(pos.sl);
            if (ySl !== null) {
              const ys = Math.round(ySl * vpr) + 0.5;
              ctx.strokeStyle = "#f23645";
              ctx.lineWidth = Math.max(1, 1.25 * hpr);
              ctx.setLineDash([4 * hpr, 3 * hpr]);
              ctx.beginPath();
              ctx.moveTo(0, ys);
              ctx.lineTo(bmpW, ys);
              ctx.stroke();
              ctx.setLineDash([]);

              const slPnl = m.calcPricePnl(pos, pos.sl);
              const slSign = slPnl >= 0 ? "+" : "-";
              const slText = `#${pos.ticket} SL ${pos.sl.toFixed(2)} (${slSign}$${Math.abs(slPnl).toFixed(2)})`;
              this._drawOrderTagRow(
                ctx,
                pos,
                "sl",
                slText,
                "#dc2626",
                [{ key: "remove_sl", label: "×", bg: "#991b1b" }],
                cssW - 10,
                ySl,
                hpr,
                vpr
              );
            }
          }

          // TP line (draggable vertically)
          if (pos.tp !== null) {
            const yTp = m.priceToY(pos.tp);
            if (yTp !== null) {
              const yt = Math.round(yTp * vpr) + 0.5;
              ctx.strokeStyle = "#089981";
              ctx.lineWidth = Math.max(1, 1.25 * hpr);
              ctx.setLineDash([4 * hpr, 3 * hpr]);
              ctx.beginPath();
              ctx.moveTo(0, yt);
              ctx.lineTo(bmpW, yt);
              ctx.stroke();
              ctx.setLineDash([]);

              const tpPnl = m.calcPricePnl(pos, pos.tp);
              const tpSign = tpPnl >= 0 ? "+" : "-";
              const tpText = `#${pos.ticket} TP ${pos.tp.toFixed(2)} (${tpSign}$${Math.abs(tpPnl).toFixed(2)})`;
              this._drawOrderTagRow(
                ctx,
                pos,
                "tp",
                tpText,
                "#059669",
                [{ key: "remove_tp", label: "×", bg: "#065f46" }],
                cssW - 10,
                yTp,
                hpr,
                vpr
              );
            }
          }
        }

        ctx.restore();
      });
    }

    _drawOrderTagRow(ctx, pos, lineRole, text, bgColor, actions, rightXCss, yCss, hpr, vpr) {
      const m = this._m;
      const fontSize = Math.round(10.5 * vpr);
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      const hCss = 19;
      const topCss = yCss - hCss / 2;

      // Measure action buttons right-to-left
      let cursorRight = rightXCss;
      for (let a = actions.length - 1; a >= 0; a--) {
        const act = actions[a];
        const btnW = act.label === "×" ? 20 : Math.ceil(ctx.measureText(act.label).width / hpr) + 10;
        const bx = cursorRight - btnW;

        ctx.fillStyle = act.bg;
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(bx * hpr, topCss * vpr, btnW * hpr, hCss * vpr, 3 * hpr)
          : ctx.rect(bx * hpr, topCss * vpr, btnW * hpr, hCss * vpr);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(act.label, (bx + btnW / 2) * hpr, yCss * vpr + 0.5);

        m._hitBoxes.push({
          type: "action",
          action: act.key,
          posId: pos.id,
          x: bx,
          y: topCss,
          w: btnW,
          h: hCss,
        });

        cursorRight = bx - 2;
      }

      // Main label pill
      const textW = ctx.measureText(text).width / hpr;
      const pillW = Math.ceil(textW) + 12;
      const px = Math.max(6, cursorRight - pillW);

      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect
        ? ctx.roundRect(px * hpr, topCss * vpr, pillW * hpr, hCss * vpr, 3 * hpr)
        : ctx.rect(px * hpr, topCss * vpr, pillW * hpr, hCss * vpr);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, (px + 6) * hpr, yCss * vpr + 0.5);

      // Register draggable pill hitbox for SL, TP, or PENDING Entry
      const canDrag =
        lineRole === "sl" ||
        lineRole === "tp" ||
        (lineRole === "entry" && pos.status === "PENDING");
      if (canDrag) {
        m._hitBoxes.push({
          type: "drag_pill",
          role: lineRole,
          posId: pos.id,
          x: px,
          y: topCss,
          w: pillW,
          h: hCss,
        });
      }
    }
  }

  class PaperOrderPaneView {
    constructor(manager) {
      this._renderer = new PaperOrderRenderer(manager);
    }
    renderer() {
      return this._renderer;
    }
    zOrder() {
      return "top";
    }
  }

  /* ========================================================================
     PaperTradingManager
     ======================================================================== */
  class PaperTradingManager {
    constructor(options) {
      const opts = options || {};
      this._container = opts.container;
      this._getContext = opts.getContext; // () => { bidPrice, currentUtc, timeframe, isReplayActive, isCutMode, activeDrawingTool }
      this._onStateChange = opts.onStateChange || (() => {});
      this._onNotify = opts.onNotify || (() => {});

      this._state = loadPaperState();
      this._theme = opts.theme || "light";
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._paneView = new PaperOrderPaneView(this);

      this._hitBoxes = [];
      this._dragState = null; // { posId, role }
      this._activePointerId = null;
      this._activePointers = new Set();
      this._mirrors = new Set();

      // Pending placement mode (clicking chart places pending order)
      this._pendingPlacement = null; // { orderType, lot, slDist, tpDist, note }

      this._bindPointerEvents();
    }

    addMirror(mirror) {
      if (mirror) this._mirrors.add(mirror);
    }

    removeMirror(mirror) {
      if (mirror) this._mirrors.delete(mirror);
    }

    /* ---------- Lightweight Charts v5 Primitive Hooks ---------- */
    attached(param) {
      this._chart = param.chart;
      this._series = param.series;
      this._requestUpdate = param.requestUpdate || null;
      this.redraw();
    }

    detached() {
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
    }

    updateAllViews() {}

    paneViews() {
      return [this._paneView];
    }

    priceAxisViews() {
      if (!this._series || !this._state.enabled) return [];
      const views = [];
      const ctx = this._getContext();

      // Show Bid & Ask labels on right Y-axis when Paper Trading ON & Bar Replay active
      if (ctx && ctx.isReplayActive && Number.isFinite(ctx.bidPrice)) {
        const bid = ctx.bidPrice;
        const ask = round2(bid + this._state.spread);
        views.push(new PaperPriceAxisView(this._series, ask, "Ask", "#f23645", "#ffffff"));
        views.push(new PaperPriceAxisView(this._series, bid, "Bid", "#2962ff", "#ffffff"));
      }

      for (const pos of this._state.positions) {
        const entryCol =
          pos.status === "OPEN"
            ? pos.direction === "BUY"
              ? "#089981"
              : "#f23645"
            : "#d97706";
        views.push(new PaperPriceAxisView(this._series, pos.entryPrice, "", entryCol, "#ffffff"));
        if (pos.sl !== null) {
          views.push(new PaperPriceAxisView(this._series, pos.sl, "SL", "#dc2626", "#ffffff"));
        }
        if (pos.tp !== null) {
          views.push(new PaperPriceAxisView(this._series, pos.tp, "TP", "#059669", "#ffffff"));
        }
      }
      return views;
    }

    redraw() {
      if (this._requestUpdate) this._requestUpdate();
      if (this._mirrors && this._mirrors.size > 0) {
        this._mirrors.forEach((m) => m.redrawLocal());
      }
    }

    priceToY(price) {
      if (!this._series || !Number.isFinite(price)) return null;
      return this._series.priceToCoordinate(price);
    }

    yToPrice(py) {
      if (!this._series) return null;
      const p = this._series.coordinateToPrice(py);
      return p !== null && Number.isFinite(p) ? round2(p) : null;
    }

    /* ---------- State Accessors & Persistence ---------- */
    getState() {
      return this._state;
    }

    exportState() {
      return JSON.parse(JSON.stringify(this._state));
    }

    importState(raw) {
      this._state = normalizePaperState(raw);
      this._pendingPlacement = null;
      this._dragState = null;
      this._persistAndEmit();
    }

    setTheme(theme) {
      this._theme = theme || "light";
      this.redraw();
    }

    updateSettings(patch) {
      if (typeof patch.enabled === "boolean") {
        this._state.enabled = patch.enabled;
        if (!patch.enabled) this._pendingPlacement = null;
      }
      if (Number.isFinite(patch.initialEquity) && patch.initialEquity > 0) {
        const hadNoActivity =
          this._state.positions.length === 0 && this._state.journal.length === 0;
        this._state.initialEquity = round2(patch.initialEquity);
        if (hadNoActivity) this._state.balance = this._state.initialEquity;
      }
      if ([100, 500, 1000].includes(Number(patch.leverage))) {
        this._state.leverage = Number(patch.leverage);
      }
      if (Number.isFinite(patch.spread) && patch.spread >= 0) {
        this._state.spread = round2(patch.spread);
      }
      if (Number.isFinite(patch.defaultLot) && patch.defaultLot > 0) {
        this._state.defaultLot = round2(patch.defaultLot);
      }
      if (Number.isFinite(patch.contractSize) && patch.contractSize > 0) {
        this._state.contractSize = Number(patch.contractSize);
      }
      this._persistAndEmit();
    }

    resetAccount() {
      this._state.balance = this._state.initialEquity;
      this._state.positions = [];
      this._state.journal = [];
      this._state.nextTicketId = 1;
      this._pendingPlacement = null;
      this._persistAndEmit();
    }

    resetJournalOnly() {
      this._state.journal = [];
      this._persistAndEmit();
    }

    updateJournalNote(index, noteText) {
      if (index >= 0 && index < this._state.journal.length) {
        this._state.journal[index].note = String(noteText || "").trim();
        this._persistAndEmit();
      }
    }

    /* ---------- Pending Placement Mode ---------- */
    startPendingPlacement(cfg) {
      if (!this._state.enabled) return;
      this._pendingPlacement = {
        orderType: cfg.orderType || "BUY_LIMIT",
        lot: Number(cfg.lot) > 0 ? round2(Number(cfg.lot)) : this._state.defaultLot,
        slDist: Number.isFinite(Number(cfg.slDist)) && Number(cfg.slDist) > 0 ? round2(Number(cfg.slDist)) : 0,
        tpDist: Number.isFinite(Number(cfg.tpDist)) && Number(cfg.tpDist) > 0 ? round2(Number(cfg.tpDist)) : 0,
        note: String(cfg.note || "").trim(),
      };
      this._onStateChange(this._state);
    }

    cancelPendingPlacement() {
      if (this._pendingPlacement) {
        this._pendingPlacement = null;
        this._onStateChange(this._state);
        return true;
      }
      return false;
    }

    getPendingPlacement() {
      return this._pendingPlacement;
    }

    /* ---------- Calculations & Metrics ---------- */
    calcPricePnl(pos, targetPrice) {
      const diff =
        pos.direction === "BUY"
          ? targetPrice - pos.entryPrice
          : pos.entryPrice - targetPrice;
      return round2(diff * pos.lot * this._state.contractSize);
    }

    calcFloatingPnl(pos, bid, ask) {
      if (pos.status !== "OPEN" || !Number.isFinite(bid)) return 0;
      const closePrice = pos.direction === "BUY" ? bid : Number.isFinite(ask) ? ask : bid + this._state.spread;
      return this.calcPricePnl(pos, closePrice);
    }

    getAccountSummary(bidPrice) {
      const st = this._state;
      const bid = Number.isFinite(bidPrice) ? bidPrice : null;
      const ask = bid !== null ? round2(bid + st.spread) : null;

      let floatingPnl = 0;
      let usedMargin = 0;
      let openCount = 0;
      let pendingCount = 0;

      for (const pos of st.positions) {
        if (pos.status === "OPEN") {
          openCount++;
          floatingPnl += this.calcFloatingPnl(pos, bid, ask);
          usedMargin += (pos.entryPrice * pos.lot * st.contractSize) / st.leverage;
        } else {
          pendingCount++;
        }
      }

      floatingPnl = round2(floatingPnl);
      usedMargin = round2(usedMargin);
      const equity = round2(st.balance + floatingPnl);
      const freeMargin = round2(equity - usedMargin);
      const totalPnl = round2(equity - st.initialEquity);
      const totalPnlPct = st.initialEquity > 0 ? (totalPnl / st.initialEquity) * 100 : 0;

      const jStats = this.getJournalStats();

      return {
        bid,
        ask,
        balance: st.balance,
        equity,
        floatingPnl,
        usedMargin,
        freeMargin,
        totalPnl,
        totalPnlPct,
        openCount,
        pendingCount,
        winRate: jStats.winRate,
        journalStats: jStats,
      };
    }

    getJournalStats() {
      const j = this._state.journal;
      const totalTrades = j.length;
      let wins = 0;
      let losses = 0;
      let grossProfit = 0;
      let grossLoss = 0;
      let netPnl = 0;

      let peak = this._state.initialEquity;
      let maxDrawdownPct = 0;

      for (let i = 0; i < j.length; i++) {
        const row = j[i];
        const pnl = Number(row.pnl) || 0;
        netPnl += pnl;
        if (pnl > 0) {
          wins++;
          grossProfit += pnl;
        } else if (pnl < 0) {
          losses++;
          grossLoss += Math.abs(pnl);
        }
        const eq = Number.isFinite(row.equityAfter)
          ? row.equityAfter
          : this._state.initialEquity + netPnl;
        if (eq > peak) peak = eq;
        if (peak > 0) {
          const dd = ((peak - eq) / peak) * 100;
          if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        }
      }

      const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
      const netPnlPct =
        this._state.initialEquity > 0 ? (netPnl / this._state.initialEquity) * 100 : 0;
      const profitFactor =
        grossLoss > 0.0001
          ? grossProfit / grossLoss
          : grossProfit > 0
          ? Infinity
          : 0;

      return {
        totalTrades,
        wins,
        losses,
        winRate,
        netPnl: round2(netPnl),
        netPnlPct,
        grossProfit: round2(grossProfit),
        grossLoss: round2(grossLoss),
        profitFactor,
        maxDrawdownPct,
      };
    }

    /* ---------- Order Placement & Manual Close/Cancel ---------- */
    placeInstantOrder({ direction, lot, sl, tp, note }) {
      if (!this._state.enabled) {
        this._onNotify("Aktifkan Simulasi Akun terlebih dahulu.", "warn");
        return null;
      }
      const ctx = this._getContext();
      if (!ctx || !Number.isFinite(ctx.bidPrice)) {
        this._onNotify("Data harga grafik belum siap.", "error");
        return null;
      }

      const dir = direction === "SELL" ? "SELL" : "BUY";
      const bid = ctx.bidPrice;
      const ask = round2(bid + this._state.spread);
      const entryPrice = dir === "BUY" ? ask : bid;
      const cleanLot = Math.max(0.01, round2(Number(lot) || this._state.defaultLot));

      let cleanSl = Number.isFinite(sl) && sl > 0 ? round2(sl) : null;
      let cleanTp = Number.isFinite(tp) && tp > 0 ? round2(tp) : null;

      // Validate SL/TP sides relative to entry
      if (cleanSl !== null) {
        if (dir === "BUY" && cleanSl >= entryPrice) {
          this._onNotify("SL untuk BUY harus berada di bawah harga Entry.", "warn");
          return null;
        }
        if (dir === "SELL" && cleanSl <= entryPrice) {
          this._onNotify("SL untuk SELL harus berada di atas harga Entry.", "warn");
          return null;
        }
      }
      if (cleanTp !== null) {
        if (dir === "BUY" && cleanTp <= entryPrice) {
          this._onNotify("TP untuk BUY harus berada di atas harga Entry.", "warn");
          return null;
        }
        if (dir === "SELL" && cleanTp >= entryPrice) {
          this._onNotify("TP untuk SELL harus berada di bawah harga Entry.", "warn");
          return null;
        }
      }

      const pos = {
        id: "pos_" + Date.now().toString(36) + "_" + this._state.nextTicketId,
        ticket: this._state.nextTicketId++,
        status: "OPEN",
        orderType: dir,
        direction: dir,
        lot: cleanLot,
        entryPrice,
        sl: cleanSl,
        tp: cleanTp,
        timeframe: ctx.timeframe || "H1",
        createdUtc: ctx.currentUtc || Math.floor(Date.now() / 1000),
        openedUtc: ctx.currentUtc || Math.floor(Date.now() / 1000),
        note: String(note || "").trim(),
      };

      this._state.positions.push(pos);
      this._persistAndEmit();
      this._onNotify(
        `Order #${pos.ticket} ${dir} ${cleanLot.toFixed(2)} lot dibuka @ ${entryPrice.toFixed(2)}.`,
        "success"
      );
      return pos;
    }

    placePendingOrder({ orderType, entryPrice, lot, slDist, tpDist, note }) {
      if (!this._state.enabled) return null;
      const ctx = this._getContext();
      if (!ctx || !Number.isFinite(ctx.bidPrice)) return null;

      const bid = ctx.bidPrice;
      const ask = round2(bid + this._state.spread);
      const price = round2(entryPrice);
      const cleanLot = Math.max(0.01, round2(Number(lot) || this._state.defaultLot));

      // Auto-resolve Limit vs Stop cleanly if user clicked on the opposite side of current price
      let resolvedType = orderType;
      const isBuy = orderType === "BUY_LIMIT" || orderType === "BUY_STOP";
      const direction = isBuy ? "BUY" : "SELL";
      if (isBuy) {
        resolvedType = price <= ask ? "BUY_LIMIT" : "BUY_STOP";
      } else {
        resolvedType = price >= bid ? "SELL_LIMIT" : "SELL_STOP";
      }

      const sl =
        slDist > 0
          ? round2(isBuy ? price - slDist : price + slDist)
          : null;
      const tp =
        tpDist > 0
          ? round2(isBuy ? price + tpDist : price - tpDist)
          : null;

      const pos = {
        id: "pos_" + Date.now().toString(36) + "_" + this._state.nextTicketId,
        ticket: this._state.nextTicketId++,
        status: "PENDING",
        orderType: resolvedType,
        direction,
        lot: cleanLot,
        entryPrice: price,
        sl,
        tp,
        timeframe: ctx.timeframe || "H1",
        createdUtc: ctx.currentUtc || Math.floor(Date.now() / 1000),
        openedUtc: null,
        note: String(note || "").trim(),
      };

      this._state.positions.push(pos);
      this._pendingPlacement = null;
      this._persistAndEmit();
      this._onNotify(
        `Pending #${pos.ticket} ${formatOrderTypeLabel(resolvedType)} ${cleanLot.toFixed(2)} lot @ ${price.toFixed(2)}.`,
        "success"
      );
      return pos;
    }

    closePositionManually(posId) {
      const idx = this._state.positions.findIndex((p) => p.id === posId);
      if (idx === -1) return;
      const pos = this._state.positions[idx];
      if (pos.status === "PENDING") {
        this._state.positions.splice(idx, 1);
        this._persistAndEmit();
        this._onNotify(`Pending #${pos.ticket} dibatalkan.`);
        return;
      }

      const ctx = this._getContext();
      const bid = ctx && Number.isFinite(ctx.bidPrice) ? ctx.bidPrice : pos.entryPrice;
      const ask = round2(bid + this._state.spread);
      const exitPrice = pos.direction === "BUY" ? bid : ask;
      const exitUtc = (ctx && ctx.currentUtc) || Math.floor(Date.now() / 1000);
      this._finalizeClosedPosition(idx, exitPrice, "MANUAL", exitUtc);
    }

    _finalizeClosedPosition(posArrayIdx, exitPrice, reason, exitUtc) {
      const pos = this._state.positions[posArrayIdx];
      if (!pos) return;

      const pnl = this.calcPricePnl(pos, exitPrice);
      this._state.balance = round2(this._state.balance + pnl);

      const outcome =
        reason === "TP" ? "WIN" : reason === "SL" ? "LOSS" : "MANUAL";

      const entry = {
        no: this._state.journal.length + 1,
        ticket: pos.ticket,
        orderType: pos.orderType,
        direction: pos.direction,
        timeframe: pos.timeframe,
        entryUtc: pos.openedUtc || pos.createdUtc,
        exitUtc: exitUtc,
        entryPrice: pos.entryPrice,
        exitPrice: round2(exitPrice),
        sl: pos.sl,
        tp: pos.tp,
        lot: pos.lot,
        outcome,
        reason,
        pnl,
        equityAfter: this._state.balance,
        note: pos.note || "",
      };

      this._state.journal.push(entry);
      this._state.positions.splice(posArrayIdx, 1);
      this._persistAndEmit();

      const sign = pnl >= 0 ? "+" : "-";
      const reasonTag =
        reason === "TP" ? "TP Terkena" : reason === "SL" ? "SL Terkena" : "Ditutup Manual";
      this._onNotify(
        `${reasonTag} #${pos.ticket} ${pos.direction}: ${sign}$${Math.abs(pnl).toFixed(2)} (Balance: $${this._state.balance.toFixed(2)})`,
        pnl >= 0 ? "success" : "warn"
      );
    }

    /* ---------- M1-Accurate Bar Replay Evaluator ---------- */
    evaluateM1Range(dataset, fromM1Idx, toM1Idx) {
      if (!this._state.enabled || !dataset || this._state.positions.length === 0) return;
      if (toM1Idx < fromM1Idx) return;

      const spread = this._state.spread;
      const start = Math.max(0, fromM1Idx);
      const end = Math.min(dataset.count - 1, toM1Idx);
      let stateMutated = false;

      for (let i = start; i <= end; i++) {
        if (this._state.positions.length === 0) break;

        const utc = dataset.utcSec[i];
        const bidHigh = dataset.high[i];
        const bidLow = dataset.low[i];
        const askHigh = round2(bidHigh + spread);
        const askLow = round2(bidLow + spread);

        // 1. Check PENDING triggers
        for (let p = 0; p < this._state.positions.length; p++) {
          const pos = this._state.positions[p];
          if (pos.status !== "PENDING") continue;

          let triggered = false;
          if (pos.orderType === "BUY_LIMIT" && askLow <= pos.entryPrice) triggered = true;
          else if (pos.orderType === "BUY_STOP" && askHigh >= pos.entryPrice) triggered = true;
          else if (pos.orderType === "SELL_LIMIT" && bidHigh >= pos.entryPrice) triggered = true;
          else if (pos.orderType === "SELL_STOP" && bidLow <= pos.entryPrice) triggered = true;

          if (triggered) {
            pos.status = "OPEN";
            pos.openedUtc = utc;
            stateMutated = true;
            this._onNotify(
              `Pending #${pos.ticket} ${formatOrderTypeLabel(pos.orderType)} AKTIF @ ${pos.entryPrice.toFixed(2)}`,
              "success"
            );
          }
        }

        // 2. Check OPEN positions for SL & TP hits (conservative: SL wins if both hit in same M1 bar)
        for (let p = this._state.positions.length - 1; p >= 0; p--) {
          const pos = this._state.positions[p];
          if (pos.status !== "OPEN") continue;

          let hitSL = false;
          let hitTP = false;
          if (pos.direction === "BUY") {
            if (pos.sl !== null && bidLow <= pos.sl) hitSL = true;
            if (pos.tp !== null && bidHigh >= pos.tp) hitTP = true;
          } else {
            if (pos.sl !== null && askHigh >= pos.sl) hitSL = true;
            if (pos.tp !== null && askLow <= pos.tp) hitTP = true;
          }

          if (hitSL) {
            this._finalizeClosedPosition(p, pos.sl, "SL", utc);
            stateMutated = true;
          } else if (hitTP) {
            this._finalizeClosedPosition(p, pos.tp, "TP", utc);
            stateMutated = true;
          }
        }
      }

      if (stateMutated) {
        this._persistAndEmit();
      } else {
        this.redraw();
      }
    }

    /* ---------- CSV Export for Backtest Journal ---------- */
    exportJournalCsv(formatUtcFn) {
      const headers = [
        "No",
        "Ticket",
        "Tipe",
        "Timeframe",
        "Waktu Entry",
        "Waktu Exit",
        "Harga Entry",
        "Harga Exit",
        "SL",
        "TP",
        "Lot",
        "Hasil",
        "P&L (USD)",
        "Equity Akhir (USD)",
        "Catatan",
      ];
      const rows = [headers.join(",")];
      const fmt = formatUtcFn || ((u) => new Date(u * 1000).toISOString());

      for (const r of this._state.journal) {
        const cleanNote = '"' + String(r.note || "").replace(/"/g, '""') + '"';
        rows.push(
          [
            r.no,
            r.ticket,
            formatOrderTypeLabel(r.orderType),
            r.timeframe,
            fmt(r.entryUtc),
            fmt(r.exitUtc),
            r.entryPrice.toFixed(2),
            r.exitPrice.toFixed(2),
            r.sl !== null ? r.sl.toFixed(2) : "",
            r.tp !== null ? r.tp.toFixed(2) : "",
            r.lot.toFixed(2),
            r.outcome,
            r.pnl.toFixed(2),
            r.equityAfter.toFixed(2),
            cleanNote,
          ].join(",")
        );
      }

      const blob = new Blob([rows.join("\n") + "\n"], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const a = document.createElement("a");
      a.href = url;
      a.download = `GOLD_Jurnal_Backtest_${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this._onNotify(`Jurnal diekspor (${this._state.journal.length} trade).`, "success");
    }

    /* ---------- On-Chart Pointer Interactions (Drag SL/TP/Pending & Click [×]) ---------- */
    _setChartNavEnabled(enabled) {
      if (!this._chart) return;
      this._chart.applyOptions({
        handleScroll: enabled
          ? { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }
          : false,
        handleScale: enabled
          ? {
              axisPressedMouseMove: { time: true, price: true },
              axisDoubleClickReset: { time: true, price: true },
              mouseWheel: true,
              pinch: true,
            }
          : false,
      });
    }

    _getLocalCoords(e) {
      const rect = this._container.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      };
    }

    _hitTestOrderControl(px, py, isTouch) {
      const pad = isTouch ? 6 : 2;
      // 1. Check inline action buttons ([×], [+SL], [+TP]) first
      for (let i = this._hitBoxes.length - 1; i >= 0; i--) {
        const hb = this._hitBoxes[i];
        if (hb.type !== "action") continue;
        if (px >= hb.x - pad && px <= hb.x + hb.w + pad && py >= hb.y - pad && py <= hb.y + hb.h + pad) {
          return hb;
        }
      }
      // 2. Check draggable pills
      for (let i = this._hitBoxes.length - 1; i >= 0; i--) {
        const hb = this._hitBoxes[i];
        if (hb.type !== "drag_pill") continue;
        if (px >= hb.x - pad && px <= hb.x + hb.w + pad && py >= hb.y - pad && py <= hb.y + hb.h + pad) {
          return hb;
        }
      }
      // 3. Check draggable horizontal lines across chart width (SL, TP, PENDING Entry)
      const tol = isTouch ? 12 : 6;
      for (let i = this._state.positions.length - 1; i >= 0; i--) {
        const pos = this._state.positions[i];
        if (pos.sl !== null) {
          const ySl = this.priceToY(pos.sl);
          if (ySl !== null && Math.abs(py - ySl) <= tol) {
            return { type: "drag_line", role: "sl", posId: pos.id };
          }
        }
        if (pos.tp !== null) {
          const yTp = this.priceToY(pos.tp);
          if (yTp !== null && Math.abs(py - yTp) <= tol) {
            return { type: "drag_line", role: "tp", posId: pos.id };
          }
        }
        if (pos.status === "PENDING") {
          const yEn = this.priceToY(pos.entryPrice);
          if (yEn !== null && Math.abs(py - yEn) <= tol) {
            return { type: "drag_line", role: "entry", posId: pos.id };
          }
        }
      }
      return null;
    }

    _handleInlineAction(hit) {
      const pos = this._state.positions.find((p) => p.id === hit.posId);
      if (!pos) return;
      const isBuy = pos.direction === "BUY";

      if (hit.action === "close_pos" || hit.action === "cancel_pos") {
        this.closePositionManually(pos.id);
      } else if (hit.action === "remove_sl") {
        pos.sl = null;
        this._persistAndEmit();
      } else if (hit.action === "remove_tp") {
        pos.tp = null;
        this._persistAndEmit();
      } else if (hit.action === "add_sl") {
        pos.sl = round2(isBuy ? pos.entryPrice - 5 : pos.entryPrice + 5);
        this._persistAndEmit();
        this._onNotify(`SL ditambahkan @ ${pos.sl.toFixed(2)} — geser garis SL untuk menyesuaikan.`);
      } else if (hit.action === "add_tp") {
        pos.tp = round2(isBuy ? pos.entryPrice + 10 : pos.entryPrice - 10);
        this._persistAndEmit();
        this._onNotify(`TP ditambahkan @ ${pos.tp.toFixed(2)} — geser garis TP untuk menyesuaikan.`);
      }
    }

    _bindPointerEvents() {
      const el = this._container;
      if (!el) return;

      const onPointerDown = (e) => {
        if (!this._state.enabled) return;
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        this._activePointers.add(e.pointerId);

        if (this._activePointers.size > 1) {
          if (this._dragState) {
            this._dragState = null;
            this._setChartNavEnabled(true);
          }
          return;
        }

        const ctx = this._getContext();
        if (!ctx || ctx.isCutMode) return;

        const pt = this._getLocalCoords(e);
        const priceAxisW =
          this._chart && this._chart.priceScale
            ? Math.max(72, (this._chart.priceScale("right").width() || 60) + 8)
            : 72;
        if (pt.x > pt.width - priceAxisW || pt.y > pt.height - 26) return;

        // 1. If in Pending Order placement mode -> click places Pending Order at price!
        if (this._pendingPlacement) {
          const price = this.yToPrice(pt.y);
          if (price !== null) {
            e.stopPropagation();
            e.preventDefault();
            this.placePendingOrder({
              ...this._pendingPlacement,
              entryPrice: price,
            });
          }
          return;
        }

        // Only intercept order controls/drags when Drawing tool is in cursor or crosshair select mode
        if (
          ctx.activeDrawingTool &&
          ctx.activeDrawingTool !== "cursor" &&
          ctx.activeDrawingTool !== "crosshair"
        ) {
          return;
        }

        const hit = this._hitTestOrderControl(pt.x, pt.y, e.pointerType === "touch");
        if (!hit) return;

        e.stopPropagation();
        e.preventDefault();

        if (hit.type === "action") {
          this._handleInlineAction(hit);
          return;
        }

        // Start vertical drag on SL / TP / PENDING Entry
        this._activePointerId = e.pointerId;
        this._dragState = { posId: hit.posId, role: hit.role };
        this._setChartNavEnabled(false);
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
      };

      const onPointerMove = (e) => {
        if (!this._state.enabled) return;
        const pt = this._getLocalCoords(e);

        if (this._dragState && e.pointerId === this._activePointerId) {
          e.stopPropagation();
          e.preventDefault();
          const newPrice = this.yToPrice(pt.y);
          if (newPrice === null) return;

          const pos = this._state.positions.find((p) => p.id === this._dragState.posId);
          if (!pos) return;
          const isBuy = pos.direction === "BUY";
          const minGap = 0.05;

          if (this._dragState.role === "sl") {
            pos.sl = round2(isBuy ? Math.min(pos.entryPrice - minGap, newPrice) : Math.max(pos.entryPrice + minGap, newPrice));
          } else if (this._dragState.role === "tp") {
            pos.tp = round2(isBuy ? Math.max(pos.entryPrice + minGap, newPrice) : Math.min(pos.entryPrice - minGap, newPrice));
          } else if (this._dragState.role === "entry" && pos.status === "PENDING") {
            const delta = round2(newPrice - pos.entryPrice);
            pos.entryPrice = newPrice;
            if (pos.sl !== null) pos.sl = round2(pos.sl + delta);
            if (pos.tp !== null) pos.tp = round2(pos.tp + delta);
            // Auto-update Limit vs Stop label if crossed current price
            const ctx = this._getContext();
            if (ctx && Number.isFinite(ctx.bidPrice)) {
              const ask = round2(ctx.bidPrice + this._state.spread);
              pos.orderType = isBuy
                ? pos.entryPrice <= ask ? "BUY_LIMIT" : "BUY_STOP"
                : pos.entryPrice >= ctx.bidPrice ? "SELL_LIMIT" : "SELL_STOP";
            }
          }
          this.redraw();
          return;
        }

        // Hover cursor hint for desktop mouse
        if (e.pointerType === "mouse" && !this._pendingPlacement) {
          const ctx = this._getContext();
          const isSelectMode =
            !ctx.activeDrawingTool ||
            ctx.activeDrawingTool === "cursor" ||
            ctx.activeDrawingTool === "crosshair";
          if (ctx && !ctx.isCutMode && isSelectMode) {
            const hit = this._hitTestOrderControl(pt.x, pt.y, false);
            if (hit) {
              el.style.cursor = hit.type === "action" ? "pointer" : "ns-resize";
            }
          }
        }
      };

      const onPointerUp = (e) => {
        this._activePointers.delete(e.pointerId);
        if (this._dragState && e.pointerId === this._activePointerId) {
          e.stopPropagation();
          this._dragState = null;
          this._activePointerId = null;
          this._setChartNavEnabled(true);
          try { el.releasePointerCapture(e.pointerId); } catch (_) {}
          this._persistAndEmit();
        }
      };

      const onPointerCancel = (e) => {
        this._activePointers.delete(e.pointerId);
        if (this._dragState) {
          this._dragState = null;
          this._activePointerId = null;
          this._setChartNavEnabled(true);
        }
      };

      el.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("pointermove", onPointerMove, true);
      window.addEventListener("pointerup", onPointerUp, true);
      window.addEventListener("pointercancel", onPointerCancel, true);
    }

    _persistAndEmit() {
      savePaperState(this._state);
      this.redraw();
      this._onStateChange(this._state);
    }
  }

  /* ========================================================================
     Secondary Pane Mirror Primitive (Split View Sync for Bid/Ask & Orders)
     ======================================================================== */
  class PaperTradingMirror {
    constructor(master, options) {
      const opts = options || {};
      this._master = master;
      this._container = opts.container;
      this._getContext = opts.getContext;
      this._onActivate = opts.onActivate || (() => {});

      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._hitBoxes = [];
      this._dragState = null;
      this._activePointerId = null;
      this._activePointers = new Set();
      this._paneView = new PaperOrderPaneView(this);

      if (master && typeof master.addMirror === "function") {
        master.addMirror(this);
      }
      this._bindPointerEvents();
    }

    get _state() {
      return this._master._state;
    }

    get _theme() {
      return this._master._theme;
    }

    calcFloatingPnl(pos, bid, ask) {
      return this._master.calcFloatingPnl(pos, bid, ask);
    }

    attached(param) {
      this._chart = param.chart;
      this._series = param.series;
      this._requestUpdate = param.requestUpdate || null;
      this.redrawLocal();
    }

    detached() {
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
    }

    updateAllViews() {}

    paneViews() {
      return [this._paneView];
    }

    priceAxisViews() {
      if (!this._series || !this._state.enabled) return [];
      const views = [];
      const ctx = this._getContext();
      if (ctx && ctx.isReplayActive && Number.isFinite(ctx.bidPrice)) {
        const bid = ctx.bidPrice;
        const ask = round2(bid + this._state.spread);
        views.push(new PaperPriceAxisView(this._series, ask, "Ask", "#f23645", "#ffffff"));
        views.push(new PaperPriceAxisView(this._series, bid, "Bid", "#2962ff", "#ffffff"));
      }
      for (const pos of this._state.positions) {
        const entryCol =
          pos.status === "OPEN"
            ? pos.direction === "BUY"
              ? "#089981"
              : "#f23645"
            : "#d97706";
        views.push(new PaperPriceAxisView(this._series, pos.entryPrice, "", entryCol, "#ffffff"));
        if (pos.sl !== null) {
          views.push(new PaperPriceAxisView(this._series, pos.sl, "SL", "#dc2626", "#ffffff"));
        }
        if (pos.tp !== null) {
          views.push(new PaperPriceAxisView(this._series, pos.tp, "TP", "#059669", "#ffffff"));
        }
      }
      return views;
    }

    redrawLocal() {
      if (this._requestUpdate) this._requestUpdate();
      if (!this._rafPending && typeof requestAnimationFrame === "function") {
        this._rafPending = true;
        requestAnimationFrame(() => {
          this._rafPending = false;
          if (this._requestUpdate) this._requestUpdate();
        });
      }
    }

    priceToY(price) {
      if (!this._series || !Number.isFinite(price)) return null;
      return this._series.priceToCoordinate(price);
    }

    yToPrice(py) {
      if (!this._series) return null;
      const p = this._series.coordinateToPrice(py);
      return p !== null && Number.isFinite(p) ? round2(p) : null;
    }

    _getLocalCoords(e) {
      const rect = this._container.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      };
    }

    _setChartNavEnabled(enabled) {
      if (!this._chart) return;
      this._chart.applyOptions({
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: enabled,
          horzTouchDrag: enabled,
          vertTouchDrag: false,
        },
      });
    }

    _hitTestOrderControl(px, py, isTouch) {
      const pad = isTouch ? 6 : 2;
      for (let i = this._hitBoxes.length - 1; i >= 0; i--) {
        const hb = this._hitBoxes[i];
        if (hb.type !== "action") continue;
        if (px >= hb.x - pad && px <= hb.x + hb.w + pad && py >= hb.y - pad && py <= hb.y + hb.h + pad) {
          return hb;
        }
      }
      for (let i = this._hitBoxes.length - 1; i >= 0; i--) {
        const hb = this._hitBoxes[i];
        if (hb.type !== "drag_pill") continue;
        if (px >= hb.x - pad && px <= hb.x + hb.w + pad && py >= hb.y - pad && py <= hb.y + hb.h + pad) {
          return hb;
        }
      }
      const tol = isTouch ? 12 : 6;
      for (let i = this._state.positions.length - 1; i >= 0; i--) {
        const pos = this._state.positions[i];
        if (pos.sl !== null) {
          const ySl = this.priceToY(pos.sl);
          if (ySl !== null && Math.abs(py - ySl) <= tol) return { type: "drag_line", role: "sl", posId: pos.id };
        }
        if (pos.tp !== null) {
          const yTp = this.priceToY(pos.tp);
          if (yTp !== null && Math.abs(py - yTp) <= tol) return { type: "drag_line", role: "tp", posId: pos.id };
        }
        if (pos.status === "PENDING") {
          const yEn = this.priceToY(pos.entryPrice);
          if (yEn !== null && Math.abs(py - yEn) <= tol) return { type: "drag_line", role: "entry", posId: pos.id };
        }
      }
      return null;
    }

    _bindPointerEvents() {
      const el = this._container;
      if (!el) return;

      const onPointerDown = (e) => {
        if (!this._state.enabled) return;
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        this._activePointers.add(e.pointerId);
        if (this._activePointers.size > 1) {
          if (this._dragState) {
            this._dragState = null;
            this._setChartNavEnabled(true);
          }
          return;
        }

        const ctx = this._getContext();
        this._onActivate();
        if (!ctx || ctx.isCutMode) return;

        const pt = this._getLocalCoords(e);
        const priceAxisW =
          this._chart && this._chart.priceScale
            ? Math.max(72, (this._chart.priceScale("right").width() || 60) + 8)
            : 72;
        if (pt.x > pt.width - priceAxisW || pt.y > pt.height - 26) return;

        if (this._master._pendingPlacement) {
          const price = this.yToPrice(pt.y);
          if (price !== null) {
            e.stopPropagation();
            e.preventDefault();
            this._master.placePendingOrder({
              ...this._master._pendingPlacement,
              entryPrice: price,
            });
          }
          return;
        }

        if (
          ctx.activeDrawingTool &&
          ctx.activeDrawingTool !== "cursor" &&
          ctx.activeDrawingTool !== "crosshair"
        ) {
          return;
        }

        const hit = this._hitTestOrderControl(pt.x, pt.y, e.pointerType === "touch");
        if (!hit) return;

        e.stopPropagation();
        e.preventDefault();

        if (hit.type === "action") {
          this._master._handleInlineAction(hit);
          return;
        }

        this._activePointerId = e.pointerId;
        this._dragState = { posId: hit.posId, role: hit.role };
        this._setChartNavEnabled(false);
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
      };

      const onPointerMove = (e) => {
        if (!this._state.enabled) return;
        const pt = this._getLocalCoords(e);

        if (this._dragState && e.pointerId === this._activePointerId) {
          e.stopPropagation();
          e.preventDefault();
          const newPrice = this.yToPrice(pt.y);
          if (newPrice === null) return;
          const pos = this._state.positions.find((p) => p.id === this._dragState.posId);
          if (!pos) return;
          const isBuy = pos.direction === "BUY";
          const minGap = 0.05;

          if (this._dragState.role === "sl") {
            pos.sl = round2(isBuy ? Math.min(pos.entryPrice - minGap, newPrice) : Math.max(pos.entryPrice + minGap, newPrice));
          } else if (this._dragState.role === "tp") {
            pos.tp = round2(isBuy ? Math.max(pos.entryPrice + minGap, newPrice) : Math.min(pos.entryPrice - minGap, newPrice));
          } else if (this._dragState.role === "entry" && pos.status === "PENDING") {
            const delta = round2(newPrice - pos.entryPrice);
            pos.entryPrice = newPrice;
            if (pos.sl !== null) pos.sl = round2(pos.sl + delta);
            if (pos.tp !== null) pos.tp = round2(pos.tp + delta);
            const ctx = this._getContext();
            if (ctx && Number.isFinite(ctx.bidPrice)) {
              const ask = round2(ctx.bidPrice + this._state.spread);
              pos.orderType = isBuy
                ? pos.entryPrice <= ask ? "BUY_LIMIT" : "BUY_STOP"
                : pos.entryPrice >= ctx.bidPrice ? "SELL_LIMIT" : "SELL_STOP";
            }
          }
          this._master.redraw();
          return;
        }

        if (
          e.pointerType === "mouse" &&
          !this._master._pendingPlacement &&
          pt.x >= 0 &&
          pt.x <= pt.width &&
          pt.y >= 0 &&
          pt.y <= pt.height
        ) {
          const ctx = this._getContext();
          const isSelectMode =
            !ctx.activeDrawingTool ||
            ctx.activeDrawingTool === "cursor" ||
            ctx.activeDrawingTool === "crosshair";
          if (ctx && !ctx.isCutMode && isSelectMode) {
            const hit = this._hitTestOrderControl(pt.x, pt.y, false);
            if (hit) {
              el.style.cursor = hit.type === "action" ? "pointer" : "ns-resize";
            }
          }
        }
      };

      const onPointerUp = (e) => {
        this._activePointers.delete(e.pointerId);
        if (this._dragState && e.pointerId === this._activePointerId) {
          e.stopPropagation();
          this._dragState = null;
          this._activePointerId = null;
          this._setChartNavEnabled(true);
          try { el.releasePointerCapture(e.pointerId); } catch (_) {}
          this._master._persistAndEmit();
        }
      };

      const onPointerCancel = (e) => {
        this._activePointers.delete(e.pointerId);
        if (this._dragState) {
          this._dragState = null;
          this._activePointerId = null;
          this._setChartNavEnabled(true);
        }
      };

      el.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("pointermove", onPointerMove, true);
      window.addEventListener("pointerup", onPointerUp, true);
      window.addEventListener("pointercancel", onPointerCancel, true);
    }
  }

  global.GoldPaperTrading = {
    PaperTradingManager,
    PaperTradingMirror,
    getDefaultPaperState,
    normalizePaperState,
    formatOrderTypeLabel,
  };
})(window);
