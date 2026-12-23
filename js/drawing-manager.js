/**
 * GOLD_CHART_APP - Drawing Tools & Risk-to-Reward Engine (Phase 3)
 * ================================================================
 * Anchors all drawings strictly in (UTC timestamp, price) space so objects
 * stay pinned accurately across M1-D1 timeframe switches, broker offsets,
 * and Bar Replay. Mouse & Touch friendly (Pointer Events, zero pan conflict).
 *
 * Tools supported:
 *  - cursor    : Select, move (drag), resize (drag handles), delete
 *  - trendline : Two-point trendline
 *  - hline     : Horizontal S/R line with crisp right-axis price label
 *  - rect      : Supply/Demand / Base zone rectangle
 *  - fib       : Fibonacci Retracement (0, 0.236, 0.382, 0.5, 0.618, 0.786, 1)
 *  - text      : On-chart text annotation
 *  - long_rr   : Long Position (Buy RR) box with live R:R, pts & Lot calculator
 *  - short_rr  : Short Position (Sell RR) box with live R:R, pts & Lot calculator
 */

(function (global) {
  "use strict";

  const DEFAULT_FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const FIB_COLORS = {
    0: "#787b86",
    0.236: "#f23645",
    0.382: "#f59e0b",
    0.5: "#089981",
    0.618: "#2962ff",
    0.786: "#8b5cf6",
    1: "#787b86",
  };

  function genId() {
    return "drw_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== "string") return `rgba(41, 98, 255, ${alpha})`;
    let c = hex.replace("#", "").trim();
    if (c.length === 3) {
      c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    }
    if (c.length !== 6) return `rgba(41, 98, 255, ${alpha})`;
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function calcRRMetrics(obj, riskUsd, contractSize) {
    const slDist = Math.abs(obj.entry - obj.sl);
    const tpDist = Math.abs(obj.tp - obj.entry);
    const rr = slDist > 0.001 ? tpDist / slDist : 0;
    const slPts = Math.round(slDist * 100);
    const tpPts = Math.round(tpDist * 100);
    const contract = contractSize > 0 ? contractSize : 100;
    const risk = riskUsd > 0 ? riskUsd : 50;
    const lot = slDist > 0.001 ? risk / (slDist * contract) : 0;
    return { slDist, tpDist, rr, slPts, tpPts, lot, risk, contract };
  }

  /* ========================================================================
     Price Axis View for Horizontal Line & Selected RR Levels
     ======================================================================== */
  class DrawingPriceAxisView {
    constructor(series, price, backColor, textColor) {
      this._series = series;
      this._price = price;
      this._backColor = backColor || "#2962ff";
      this._textColor = textColor || "#ffffff";
    }
    coordinate() {
      if (!this._series) return -1000;
      const y = this._series.priceToCoordinate(this._price);
      return y === null ? -1000 : y;
    }
    text() {
      return Number.isFinite(this._price) ? this._price.toFixed(2) : "";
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
     Canvas Renderer (Lightweight Charts v5 ISeriesPrimitivePaneRenderer)
     ======================================================================== */
  class DrawingPaneRenderer {
    constructor(manager) {
      this._m = manager;
    }

    draw(target) {
      const m = this._m;
      if (!m._chart || !m._series) return;
      const items = m._previewObj
        ? [...m._drawings, m._previewObj]
        : m._drawings;
      if (items.length === 0) return;

      const metrics = m._getTimeMetrics();
      if (!metrics) return;

      target.useBitmapCoordinateSpace((scope) => {
        const ctx = scope.context;
        const hpr = scope.horizontalPixelRatio;
        const vpr = scope.verticalPixelRatio;
        const cssW = scope.mediaSize.width;
        const cssH = scope.mediaSize.height;
        const bmpW = scope.bitmapSize.width;
        const isDark = m._theme === "dark";

        ctx.save();
        for (let i = 0; i < items.length; i++) {
          const obj = items[i];
          const isSel = obj.id === m._selectedId;
          const isPrev = m._previewObj && obj.id === m._previewObj.id;
          this._drawObject(ctx, obj, isSel, isPrev, metrics, hpr, vpr, cssW, cssH, bmpW, isDark);
        }
        ctx.restore();
      });
    }

    _drawHandle(ctx, xCss, yCss, hpr, vpr, accent) {
      const x = xCss * hpr;
      const y = yCss * vpr;
      const r = 4.5 * Math.min(hpr, vpr);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 1.8 * hpr);
      ctx.strokeStyle = accent || "#2962ff";
      ctx.stroke();
      ctx.restore();
    }

    _drawPill(ctx, text, xCss, yCss, bgColor, textColor, hpr, vpr, alignRight) {
      const fontSize = Math.round(10.5 * vpr);
      ctx.save();
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      const padX = Math.round(6 * hpr);
      const boxH = Math.round(17 * vpr);
      const textW = ctx.measureText(text).width;
      const boxW = textW + padX * 2;
      let rx = Math.round(xCss * hpr);
      if (alignRight) rx -= boxW;
      const ry = Math.round(yCss * vpr - boxH / 2);

      ctx.fillStyle = bgColor;
      ctx.beginPath();
      const rad = Math.round(3 * hpr);
      ctx.roundRect
        ? ctx.roundRect(rx, ry, boxW, boxH, rad)
        : ctx.rect(rx, ry, boxW, boxH);
      ctx.fill();

      ctx.fillStyle = textColor;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(text, rx + padX, ry + boxH / 2 + 0.5);
      ctx.restore();
    }

    _drawObject(ctx, obj, isSel, isPrev, metrics, hpr, vpr, cssW, cssH, bmpW, isDark) {
      const m = this._m;

      if (obj.type === "hline") {
        const yCss = m.priceToY(obj.price);
        if (yCss === null) return;
        const y = Math.round(yCss * vpr) + 0.5;
        ctx.save();
        ctx.strokeStyle = obj.color || "#f59e0b";
        ctx.lineWidth = Math.max(1, (obj.lineWidth || 1.5) * hpr);
        if (isPrev) ctx.setLineDash([5 * hpr, 4 * hpr]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(bmpW, y);
        ctx.stroke();
        ctx.restore();

        if (isSel) {
          this._drawHandle(ctx, cssW * 0.5, yCss, hpr, vpr, obj.color);
        }
        return;
      }

      if (obj.type === "trendline") {
        const x1 = m._utcToX(obj.p1.utcSec, metrics);
        const y1 = m.priceToY(obj.p1.price);
        const x2 = m._utcToX(obj.p2.utcSec, metrics);
        const y2 = m.priceToY(obj.p2.price);
        if (x1 === null || y1 === null || x2 === null || y2 === null) return;

        ctx.save();
        ctx.strokeStyle = obj.color || "#2962ff";
        ctx.lineWidth = Math.max(1.5, (obj.lineWidth || 2) * hpr);
        ctx.lineCap = "round";
        if (isPrev) ctx.setLineDash([5 * hpr, 4 * hpr]);
        ctx.beginPath();
        ctx.moveTo(x1 * hpr, y1 * vpr);
        ctx.lineTo(x2 * hpr, y2 * vpr);
        ctx.stroke();
        ctx.restore();

        if (isSel || isPrev) {
          this._drawHandle(ctx, x1, y1, hpr, vpr, obj.color);
          this._drawHandle(ctx, x2, y2, hpr, vpr, obj.color);
        }
        return;
      }

      if (obj.type === "rect") {
        const x1 = m._utcToX(obj.p1.utcSec, metrics);
        const y1 = m.priceToY(obj.p1.price);
        const x2 = m._utcToX(obj.p2.utcSec, metrics);
        const y2 = m.priceToY(obj.p2.price);
        if (x1 === null || y1 === null || x2 === null || y2 === null) return;

        const lx = Math.min(x1, x2);
        const rx = Math.max(x1, x2);
        const ty = Math.min(y1, y2);
        const by = Math.max(y1, y2);

        const col = obj.color || "#2962ff";
        ctx.save();
        ctx.fillStyle = hexToRgba(col, obj.fillAlpha || 0.14);
        ctx.fillRect(lx * hpr, ty * vpr, Math.max(1, (rx - lx) * hpr), Math.max(1, (by - ty) * vpr));
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1, (isSel ? 1.8 : 1.3) * hpr);
        if (isPrev) ctx.setLineDash([4 * hpr, 3 * hpr]);
        ctx.strokeRect(lx * hpr, ty * vpr, Math.max(1, (rx - lx) * hpr), Math.max(1, (by - ty) * vpr));
        ctx.restore();

        if (isSel || isPrev) {
          this._drawHandle(ctx, x1, y1, hpr, vpr, col);
          this._drawHandle(ctx, x2, y2, hpr, vpr, col);
          this._drawHandle(ctx, x1, y2, hpr, vpr, col);
          this._drawHandle(ctx, x2, y1, hpr, vpr, col);
        }
        return;
      }

      if (obj.type === "fib") {
        const x1 = m._utcToX(obj.p1.utcSec, metrics);
        const y1 = m.priceToY(obj.p1.price);
        const x2 = m._utcToX(obj.p2.utcSec, metrics);
        const y2 = m.priceToY(obj.p2.price);
        if (x1 === null || y1 === null || x2 === null || y2 === null) return;

        const lx = Math.min(x1, x2);
        const rx = Math.max(x1, x2);
        const levels =
          Array.isArray(obj.levels) && obj.levels.length > 0
            ? obj.levels
            : DEFAULT_FIB_LEVELS;
        const showLabels = obj.showLabels !== false;
        const pStart = obj.p1.price;
        const pDiff = obj.p2.price - obj.p1.price;

        ctx.save();
        // Diagonal dashed anchor line
        ctx.strokeStyle = isDark ? "rgba(200,206,220,0.45)" : "rgba(90,98,118,0.45)";
        ctx.lineWidth = Math.max(1, 1 * hpr);
        ctx.setLineDash([4 * hpr, 4 * hpr]);
        ctx.beginPath();
        ctx.moveTo(x1 * hpr, y1 * vpr);
        ctx.lineTo(x2 * hpr, y2 * vpr);
        ctx.stroke();
        ctx.setLineDash([]);

        // Soft golden pocket fill between 0.5 and 0.618 if both exist
        if (levels.includes(0.5) && levels.includes(0.618)) {
          const y50 = m.priceToY(pStart + pDiff * 0.5);
          const y618 = m.priceToY(pStart + pDiff * 0.618);
          if (y50 !== null && y618 !== null) {
            ctx.fillStyle = hexToRgba(obj.color || "#2962ff", isDark ? 0.14 : 0.08);
            ctx.fillRect(
              lx * hpr,
              Math.min(y50, y618) * vpr,
              Math.max(1, (rx - lx) * hpr),
              Math.abs(y618 - y50) * vpr
            );
          }
        }

        const fontSize = Math.round(10.5 * vpr);
        ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.textBaseline = "bottom";

        for (let i = 0; i < levels.length; i++) {
          const lv = levels[i];
          const lvPrice = pStart + pDiff * lv;
          const ly = m.priceToY(lvPrice);
          if (ly === null) continue;

          const lvCol = FIB_COLORS[lv] || obj.color || "#2962ff";
          const yBmp = Math.round(ly * vpr) + 0.5;

          ctx.strokeStyle = lvCol;
          ctx.lineWidth = Math.max(1, (lv === 0.5 || lv === 0.618 ? 1.5 : 1.1) * hpr);
          ctx.beginPath();
          ctx.moveTo(lx * hpr, yBmp);
          ctx.lineTo(rx * hpr, yBmp);
          ctx.stroke();

          if (showLabels) {
            ctx.fillStyle = lvCol;
            ctx.textAlign = "left";
            const txt = `${lv} (${lvPrice.toFixed(2)})`;
            ctx.fillText(txt, (lx + 4) * hpr, yBmp - 2 * vpr);
          }
        }
        ctx.restore();

        if (isSel || isPrev) {
          this._drawHandle(ctx, x1, y1, hpr, vpr, obj.color);
          this._drawHandle(ctx, x2, y2, hpr, vpr, obj.color);
        }
        return;
      }

      if (obj.type === "text") {
        const x = m._utcToX(obj.p1.utcSec, metrics);
        const y = m.priceToY(obj.p1.price);
        if (x === null || y === null) return;

        const txt = obj.text || "Catatan";
        const fSize = (obj.fontSize || 13) * vpr;
        ctx.save();
        ctx.font = `600 ${Math.round(fSize)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        const padX = 7 * hpr;
        const padY = 4 * vpr;
        const tw = ctx.measureText(txt).width;
        const th = fSize * 1.25;
        const bx = x * hpr - padX;
        const by = y * vpr - th / 2 - padY;
        const bw = tw + padX * 2;
        const bh = th + padY * 2;

        // Subtle card backdrop so text is always legible over candles
        ctx.fillStyle = isDark ? "rgba(24, 28, 39, 0.86)" : "rgba(255, 255, 255, 0.9)";
        ctx.strokeStyle = isSel
          ? "#2962ff"
          : hexToRgba(obj.color || (isDark ? "#e0e3eb" : "#131722"), 0.35);
        ctx.lineWidth = Math.max(1, (isSel ? 1.8 : 1) * hpr);
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 5 * hpr) : ctx.rect(bx, by, bw, bh);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = obj.color || (isDark ? "#e0e3eb" : "#131722");
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(txt, x * hpr, y * vpr + 0.5);
        ctx.restore();

        // Store last measured CSS bounding box for crisp hit-testing
        obj._bbox = {
          x: bx / hpr,
          y: by / vpr,
          w: bw / hpr,
          h: bh / vpr,
        };
        return;
      }

      if (obj.type === "long_rr" || obj.type === "short_rr") {
        const x1 = m._utcToX(obj.t1, metrics);
        const x2 = m._utcToX(obj.t2, metrics);
        const yEntry = m.priceToY(obj.entry);
        const ySl = m.priceToY(obj.sl);
        const yTp = m.priceToY(obj.tp);
        if (x1 === null || x2 === null || yEntry === null || ySl === null || yTp === null) return;

        const lx = Math.min(x1, x2);
        const rx = Math.max(x1, x2);
        const wCss = Math.max(24, rx - lx);
        const tpCol = obj.color || "#089981";
        const slCol = obj.slColor || "#f23645";

        const tpTop = Math.min(yEntry, yTp);
        const tpH = Math.abs(yTp - yEntry);
        const slTop = Math.min(yEntry, ySl);
        const slH = Math.abs(ySl - yEntry);

        ctx.save();
        // Take Profit area (Soft Green)
        ctx.fillStyle = hexToRgba(tpCol, isDark ? 0.22 : 0.16);
        ctx.fillRect(lx * hpr, tpTop * vpr, wCss * hpr, Math.max(1, tpH * vpr));
        // Stop Loss area (Soft Red)
        ctx.fillStyle = hexToRgba(slCol, isDark ? 0.22 : 0.16);
        ctx.fillRect(lx * hpr, slTop * vpr, wCss * hpr, Math.max(1, slH * vpr));

        // TP Border Line
        ctx.strokeStyle = tpCol;
        ctx.lineWidth = Math.max(1.2, 1.5 * hpr);
        ctx.beginPath();
        ctx.moveTo(lx * hpr, Math.round(yTp * vpr) + 0.5);
        ctx.lineTo((lx + wCss) * hpr, Math.round(yTp * vpr) + 0.5);
        ctx.stroke();

        // SL Border Line
        ctx.strokeStyle = slCol;
        ctx.beginPath();
        ctx.moveTo(lx * hpr, Math.round(ySl * vpr) + 0.5);
        ctx.lineTo((lx + wCss) * hpr, Math.round(ySl * vpr) + 0.5);
        ctx.stroke();

        // Entry Middle Line
        ctx.strokeStyle = isSel ? "#2962ff" : isDark ? "#b2b5be" : "#4a5264";
        ctx.lineWidth = Math.max(1.2, (isSel ? 1.8 : 1.3) * hpr);
        ctx.beginPath();
        ctx.moveTo(lx * hpr, Math.round(yEntry * vpr) + 0.5);
        ctx.lineTo((lx + wCss) * hpr, Math.round(yEntry * vpr) + 0.5);
        ctx.stroke();

        // Compute live R:R, pts, and Lot size
        const stats = calcRRMetrics(obj, m._riskUsd, m._contractSize);
        const dirLabel = obj.type === "long_rr" ? "BUY" : "SELL";
        const labelX = Math.max(6, Math.min(cssW - 190, lx + 4));

        // TP Label
        const tpSign = obj.type === "long_rr" ? "+" : "-";
        this._drawPill(
          ctx,
          `TP ${obj.tp.toFixed(2)} (${tpSign}${stats.tpDist.toFixed(2)} / ${stats.tpPts} pts)`,
          labelX,
          yTp + (yTp < yEntry ? -11 : 11),
          hexToRgba(tpCol, 0.92),
          "#ffffff",
          hpr,
          vpr,
          false
        );

        // SL Label
        const slSign = obj.type === "long_rr" ? "-" : "+";
        this._drawPill(
          ctx,
          `SL ${obj.sl.toFixed(2)} (${slSign}${stats.slDist.toFixed(2)} / ${stats.slPts} pts)`,
          labelX,
          ySl + (ySl > yEntry ? 11 : -11),
          hexToRgba(slCol, 0.92),
          "#ffffff",
          hpr,
          vpr,
          false
        );

        // Entry Summary Banner (R:R + Lot)
        const centerText = `${dirLabel}  R:R 1:${stats.rr.toFixed(2)}  |  Lot: ${stats.lot.toFixed(2)} ($${stats.risk})`;
        this._drawPill(
          ctx,
          centerText,
          labelX,
          yEntry,
          isDark ? "rgba(30, 34, 45, 0.95)" : "rgba(19, 23, 34, 0.9)",
          "#ffffff",
          hpr,
          vpr,
          false
        );

        ctx.restore();

        if (isSel) {
          const midX = lx + wCss * 0.5;
          this._drawHandle(ctx, midX, yTp, hpr, vpr, tpCol);
          this._drawHandle(ctx, midX, yEntry, hpr, vpr, "#2962ff");
          this._drawHandle(ctx, midX, ySl, hpr, vpr, slCol);
          this._drawHandle(ctx, lx, yEntry, hpr, vpr, "#2962ff");
          this._drawHandle(ctx, lx + wCss, yEntry, hpr, vpr, "#2962ff");
        }
      }
    }
  }

  class DrawingPaneView {
    constructor(manager) {
      this._renderer = new DrawingPaneRenderer(manager);
    }
    renderer() {
      return this._renderer;
    }
    zOrder() {
      return "top";
    }
  }

  /* ========================================================================
     Main DrawingManager (Primitive + Pointer Interaction Controller)
     ======================================================================== */
  class DrawingManager {
    constructor(options) {
      const opts = options || {};
      this._container = opts.container;
      this._getContext = opts.getContext; // () => { activeResampled, timeframe, brokerOffset, isCutMode }
      this._onChange = opts.onChange || (() => {});
      this._onSelect = opts.onSelect || (() => {});
      this._onToolChange = opts.onToolChange || (() => {});
      this._requestTextInput = opts.requestTextInput || null;

      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._paneView = new DrawingPaneView(this);

      this._drawings = [];
      this._selectedId = null;
      this._activeTool = "cursor";
      this._theme = opts.theme || "light";
      this._riskUsd = typeof opts.riskUsd === "number" ? opts.riskUsd : 50;
      this._contractSize = typeof opts.contractSize === "number" ? opts.contractSize : 100;

      // Live interaction state
      this._previewObj = null;
      this._draftOriginPx = null;
      this._waitingSecondClick = false;
      this._dragState = null; // { objId, handle, startPx, startPy, snapshot }
      this._activePointerId = null;
      this._activePointers = new Set();

      this._bindPointerEvents();
    }

    /* ---------- Lightweight Charts v5 ISeriesPrimitive Hooks ---------- */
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
      if (!this._series || this._drawings.length === 0) return [];
      const views = [];
      for (let i = 0; i < this._drawings.length; i++) {
        const d = this._drawings[i];
        if (d.type === "hline") {
          views.push(new DrawingPriceAxisView(this._series, d.price, d.color || "#f59e0b", "#ffffff"));
        } else if ((d.type === "long_rr" || d.type === "short_rr") && d.id === this._selectedId) {
          views.push(new DrawingPriceAxisView(this._series, d.tp, d.color || "#089981", "#ffffff"));
          views.push(new DrawingPriceAxisView(this._series, d.entry, "#2962ff", "#ffffff"));
          views.push(new DrawingPriceAxisView(this._series, d.sl, d.slColor || "#f23645", "#ffffff"));
        }
      }
      return views;
    }

    redraw() {
      if (this._requestUpdate) {
        this._requestUpdate();
      }
    }

    /* ---------- Public API ---------- */
    setConfig(cfg) {
      if (typeof cfg.theme === "string") this._theme = cfg.theme;
      if (typeof cfg.riskUsd === "number" && cfg.riskUsd > 0) this._riskUsd = cfg.riskUsd;
      if (typeof cfg.contractSize === "number" && cfg.contractSize > 0) {
        this._contractSize = cfg.contractSize;
      }
      this.redraw();
    }

    setTool(tool) {
      this._activeTool = tool || "cursor";
      this._cancelDraft();
      if (this._activeTool !== "cursor") {
        this.selectById(null);
      }
      this._onToolChange(this._activeTool);
      this.redraw();
    }

    getTool() {
      return this._activeTool;
    }

    getDrawings() {
      return this._drawings.map((d) => {
        const clone = JSON.parse(JSON.stringify(d));
        delete clone._bbox;
        return clone;
      });
    }

    setDrawings(list) {
      this._drawings = Array.isArray(list) ? JSON.parse(JSON.stringify(list)) : [];
      this._selectedId = null;
      this._cancelDraft();
      this._onSelect(null);
      this.redraw();
    }

    getSelected() {
      return this._drawings.find((d) => d.id === this._selectedId) || null;
    }

    selectById(id) {
      this._selectedId = id || null;
      this._onSelect(this.getSelected());
      this.redraw();
    }

    updateSelected(patch) {
      const obj = this.getSelected();
      if (!obj) return;
      Object.assign(obj, patch);
      this._onChange(this.getDrawings());
      this._onSelect(obj);
      this.redraw();
    }

    deleteSelected() {
      if (!this._selectedId) return false;
      const before = this._drawings.length;
      this._drawings = this._drawings.filter((d) => d.id !== this._selectedId);
      if (this._drawings.length !== before) {
        this._selectedId = null;
        this._onSelect(null);
        this._onChange(this.getDrawings());
        this.redraw();
        return true;
      }
      return false;
    }

    clearAll() {
      this._drawings = [];
      this._selectedId = null;
      this._cancelDraft();
      this._onSelect(null);
      this._onChange([]);
      this.redraw();
    }

    cancelActiveDraft() {
      if (this._previewObj || this._waitingSecondClick) {
        this._cancelDraft();
        this.redraw();
        return true;
      }
      return false;
    }

    /* ---------- Coordinate Conversions (Integer-Safe for v5.4.0) ---------- */
    _getTimeMetrics() {
      if (!this._chart) return null;
      const ctx = this._getContext();
      if (!ctx || !ctx.activeResampled || !ctx.activeResampled.utcSeconds) return null;
      const utcArr = ctx.activeResampled.utcSeconds;
      const n = utcArr.length;
      if (n === 0) return null;

      const timeScale = this._chart.timeScale();
      const vis = timeScale.getVisibleLogicalRange();
      if (!vis) return null;

      const tfSec =
        (global.GoldDataEngine && global.GoldDataEngine.TIMEFRAME_SECONDS[ctx.timeframe]) || 3600;

      // Pick a valid integer reference index inside the dataset
      const refIdx = Math.max(0, Math.min(n - 1, Math.round(vis.from)));
      const refX = timeScale.logicalToCoordinate(refIdx);
      if (refX === null) return null;

      let barStep = timeScale.options().barSpacing || 6;
      if (n >= 2) {
        const nextIdx = refIdx + 1 < n ? refIdx + 1 : refIdx - 1;
        const nextX = timeScale.logicalToCoordinate(nextIdx);
        if (nextX !== null && Math.abs(nextX - refX) > 0.01) {
          barStep = Math.abs(nextX - refX);
        }
      }

      return { utcArr, n, tfSec, refIdx, refX, barStep };
    }

    _utcToX(utcSec, metrics) {
      if (!metrics || !Number.isFinite(utcSec)) return null;
      const { utcArr, n, tfSec, refIdx, refX, barStep } = metrics;
      let fIdx;

      if (utcSec <= utcArr[0]) {
        fIdx = -(utcArr[0] - utcSec) / tfSec;
      } else if (utcSec >= utcArr[n - 1]) {
        fIdx = n - 1 + (utcSec - utcArr[n - 1]) / tfSec;
      } else {
        // Binary search for largest index i where utcArr[i] <= utcSec
        let lo = 0;
        let hi = n - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (utcArr[mid] <= utcSec) lo = mid + 1;
          else hi = mid - 1;
        }
        const i = Math.max(0, Math.min(n - 2, hi));
        const span = Math.max(1, utcArr[i + 1] - utcArr[i]);
        fIdx = i + (utcSec - utcArr[i]) / span;
      }

      return refX + (fIdx - refIdx) * barStep;
    }

    _xToUtc(px, metrics) {
      if (!metrics) return null;
      const { utcArr, n, tfSec, refIdx, refX, barStep } = metrics;
      const fIdx = refIdx + (px - refX) / barStep;

      if (fIdx <= 0) {
        return Math.round(utcArr[0] + fIdx * tfSec);
      }
      if (fIdx >= n - 1) {
        return Math.round(utcArr[n - 1] + (fIdx - (n - 1)) * tfSec);
      }
      const i = Math.floor(fIdx);
      const frac = fIdx - i;
      return Math.round(utcArr[i] + frac * (utcArr[i + 1] - utcArr[i]));
    }

    priceToY(price) {
      if (!this._series || !Number.isFinite(price)) return null;
      return this._series.priceToCoordinate(price);
    }

    yToPrice(py) {
      if (!this._series) return null;
      const p = this._series.coordinateToPrice(py);
      return p !== null && Number.isFinite(p) ? Math.round(p * 100) / 100 : null;
    }

    /* ---------- Hit Testing (Mouse & Touch Radius) ---------- */
    _hitTest(px, py, isTouch) {
      const metrics = this._getTimeMetrics();
      if (!metrics) return null;
      const hr = isTouch ? 18 : 10; // handle radius
      const lr = isTouch ? 14 : 8;  // line hit tolerance

      // 1. Check handles of currently selected object FIRST
      const sel = this.getSelected();
      if (sel) {
        const hHit = this._hitTestHandles(sel, px, py, metrics, hr);
        if (hHit) return { obj: sel, handle: hHit };
      }

      // 2. Check all objects top-to-bottom (reverse creation order)
      for (let i = this._drawings.length - 1; i >= 0; i--) {
        const obj = this._drawings[i];
        const hHit = this._hitTestHandles(obj, px, py, metrics, hr);
        if (hHit) return { obj, handle: hHit };
        const bodyHit = this._hitTestBody(obj, px, py, metrics, lr);
        if (bodyHit) return { obj, handle: bodyHit };
      }

      return null;
    }

    _hitTestHandles(obj, px, py, metrics, hr) {
      if (obj.type === "trendline" || obj.type === "fib") {
        const x1 = this._utcToX(obj.p1.utcSec, metrics);
        const y1 = this.priceToY(obj.p1.price);
        const x2 = this._utcToX(obj.p2.utcSec, metrics);
        const y2 = this.priceToY(obj.p2.price);
        if (x1 !== null && y1 !== null && Math.hypot(px - x1, py - y1) <= hr) return "p1";
        if (x2 !== null && y2 !== null && Math.hypot(px - x2, py - y2) <= hr) return "p2";
      } else if (obj.type === "rect") {
        const x1 = this._utcToX(obj.p1.utcSec, metrics);
        const y1 = this.priceToY(obj.p1.price);
        const x2 = this._utcToX(obj.p2.utcSec, metrics);
        const y2 = this.priceToY(obj.p2.price);
        if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
        if (Math.hypot(px - x1, py - y1) <= hr) return "p1";
        if (Math.hypot(px - x2, py - y2) <= hr) return "p2";
        if (Math.hypot(px - x1, py - y2) <= hr) return "p1x_p2y";
        if (Math.hypot(px - x2, py - y1) <= hr) return "p2x_p1y";
      } else if (obj.type === "long_rr" || obj.type === "short_rr") {
        const x1 = this._utcToX(obj.t1, metrics);
        const x2 = this._utcToX(obj.t2, metrics);
        const yEntry = this.priceToY(obj.entry);
        const ySl = this.priceToY(obj.sl);
        const yTp = this.priceToY(obj.tp);
        if (x1 === null || x2 === null || yEntry === null || ySl === null || yTp === null) return null;
        const lx = Math.min(x1, x2);
        const rx = Math.max(x1, x2);
        const midX = (lx + rx) * 0.5;
        if (Math.hypot(px - midX, py - yTp) <= hr) return "tp";
        if (Math.hypot(px - midX, py - ySl) <= hr) return "sl";
        if (Math.hypot(px - midX, py - yEntry) <= hr) return "entry";
        if (Math.hypot(px - lx, py - yEntry) <= hr) return "left";
        if (Math.hypot(px - rx, py - yEntry) <= hr) return "right";
        // Direct line drag along TP, SL, or Entry horizontally within the box
        if (px >= lx - 6 && px <= rx + 6) {
          if (Math.abs(py - yTp) <= hr * 0.75) return "tp";
          if (Math.abs(py - ySl) <= hr * 0.75) return "sl";
          if (Math.abs(py - yEntry) <= hr * 0.75) return "entry";
        }
      }
      return null;
    }

    _hitTestBody(obj, px, py, metrics, lr) {
      if (obj.type === "hline") {
        const y = this.priceToY(obj.price);
        if (y !== null && Math.abs(py - y) <= lr) return "move";
      } else if (obj.type === "trendline") {
        const x1 = this._utcToX(obj.p1.utcSec, metrics);
        const y1 = this.priceToY(obj.p1.price);
        const x2 = this._utcToX(obj.p2.utcSec, metrics);
        const y2 = this.priceToY(obj.p2.price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          if (distToSegment(px, py, x1, y1, x2, y2) <= lr) return "move";
        }
      } else if (obj.type === "rect") {
        const x1 = this._utcToX(obj.p1.utcSec, metrics);
        const y1 = this.priceToY(obj.p1.price);
        const x2 = this._utcToX(obj.p2.utcSec, metrics);
        const y2 = this.priceToY(obj.p2.price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          const lx = Math.min(x1, x2);
          const rx = Math.max(x1, x2);
          const ty = Math.min(y1, y2);
          const by = Math.max(y1, y2);
          if (px >= lx - lr && px <= rx + lr && py >= ty - lr && py <= by + lr) {
            return "move";
          }
        }
      } else if (obj.type === "fib") {
        const x1 = this._utcToX(obj.p1.utcSec, metrics);
        const y1 = this.priceToY(obj.p1.price);
        const x2 = this._utcToX(obj.p2.utcSec, metrics);
        const y2 = this.priceToY(obj.p2.price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          if (distToSegment(px, py, x1, y1, x2, y2) <= lr) return "move";
          const lx = Math.min(x1, x2);
          const rx = Math.max(x1, x2);
          if (px >= lx && px <= rx) {
            const levels = obj.levels || DEFAULT_FIB_LEVELS;
            const pDiff = obj.p2.price - obj.p1.price;
            for (let i = 0; i < levels.length; i++) {
              const ly = this.priceToY(obj.p1.price + pDiff * levels[i]);
              if (ly !== null && Math.abs(py - ly) <= lr) return "move";
            }
          }
        }
      } else if (obj.type === "text") {
        if (obj._bbox) {
          const b = obj._bbox;
          if (px >= b.x - 6 && px <= b.x + b.w + 6 && py >= b.y - 6 && py <= b.y + b.h + 6) {
            return "move";
          }
        } else {
          const x = this._utcToX(obj.p1.utcSec, metrics);
          const y = this.priceToY(obj.p1.price);
          if (x !== null && y !== null && Math.hypot(px - x, py - y) <= 24) return "move";
        }
      } else if (obj.type === "long_rr" || obj.type === "short_rr") {
        const x1 = this._utcToX(obj.t1, metrics);
        const x2 = this._utcToX(obj.t2, metrics);
        const ySl = this.priceToY(obj.sl);
        const yTp = this.priceToY(obj.tp);
        if (x1 !== null && x2 !== null && ySl !== null && yTp !== null) {
          const lx = Math.min(x1, x2);
          const rx = Math.max(x1, x2);
          const ty = Math.min(ySl, yTp);
          const by = Math.max(ySl, yTp);
          if (px >= lx && px <= rx && py >= ty && py <= by) return "move";
        }
      }
      return null;
    }

    /* ---------- Pointer Events (Mouse + Touch Pinch-Safe) ---------- */
    _setChartNavEnabled(enabled) {
      if (!this._chart) return;
      this._chart.applyOptions({
        handleScroll: enabled
          ? { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }
          : false,
        handleScale: enabled
          ? { axisPressedMouseMove: true, mouseWheel: true, pinch: true }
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

    _cancelDraft() {
      this._previewObj = null;
      this._draftOriginPx = null;
      this._waitingSecondClick = false;
      if (this._dragState) {
        this._dragState = null;
        this._setChartNavEnabled(true);
      }
      this._activePointerId = null;
    }

    _bindPointerEvents() {
      const el = this._container;
      if (!el) return;

      const onPointerDown = (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        this._activePointers.add(e.pointerId);

        // Multi-touch (2 fingers on iPad) -> immediately yield to native pinch-zoom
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
        // Ignore clicks on right price axis (~62px) or bottom time axis (~26px)
        if (pt.x > pt.width - 62 || pt.y > pt.height - 26) return;

        const metrics = this._getTimeMetrics();
        if (!metrics) return;
        const utcSec = this._xToUtc(pt.x, metrics);
        const price = this.yToPrice(pt.y);
        if (utcSec === null || price === null) return;

        // ---- MODE 1: CURSOR / SELECT / DRAG ----
        if (this._activeTool === "cursor") {
          const hit = this._hitTest(pt.x, pt.y, e.pointerType === "touch");
          if (hit) {
            e.stopPropagation();
            e.preventDefault();
            this._activePointerId = e.pointerId;
            this.selectById(hit.obj.id);
            this._dragState = {
              objId: hit.obj.id,
              handle: hit.handle,
              startPx: pt.x,
              startPy: pt.y,
              startUtc: utcSec,
              startPrice: price,
              snapshot: JSON.parse(JSON.stringify(hit.obj)),
            };
            this._setChartNavEnabled(false);
            try {
              el.setPointerCapture(e.pointerId);
            } catch (_) {}
          } else {
            // Clicked empty chart area -> deselect but DO NOT block native chart pan/zoom!
            if (this._selectedId) {
              this.selectById(null);
            }
          }
          return;
        }

        // ---- MODE 2: DRAWING PLACEMENT ----
        e.stopPropagation();
        e.preventDefault();
        this._activePointerId = e.pointerId;

        if (this._activeTool === "hline") {
          const obj = {
            id: genId(),
            type: "hline",
            price,
            color: "#f59e0b",
            lineWidth: 1.5,
          };
          this._commitNewDrawing(obj);
          return;
        }

        if (this._activeTool === "long_rr" || this._activeTool === "short_rr") {
          // Estimate proportional default SL/TP distance from current visible chart price height
          const pTop = this.yToPrice(pt.height * 0.15);
          const pBot = this.yToPrice(pt.height * 0.85);
          const visibleSpan =
            pTop !== null && pBot !== null ? Math.abs(pTop - pBot) : 12;
          const slDist = Math.max(0.5, Math.round(visibleSpan * 0.12 * 100) / 100);
          const tpDist = Math.round(slDist * 2.0 * 100) / 100; // Default 1:2.0 RR
          const isLong = this._activeTool === "long_rr";

          const obj = {
            id: genId(),
            type: this._activeTool,
            t1: utcSec,
            t2: utcSec + Math.round(metrics.tfSec * 18),
            entry: price,
            sl: Math.round((isLong ? price - slDist : price + slDist) * 100) / 100,
            tp: Math.round((isLong ? price + tpDist : price - tpDist) * 100) / 100,
            color: "#089981",
            slColor: "#f23645",
          };
          this._commitNewDrawing(obj);
          return;
        }

        if (this._activeTool === "text") {
          const placeText = (val) => {
            const clean = (val || "").trim();
            if (!clean) {
              this.setTool("cursor");
              return;
            }
            const obj = {
              id: genId(),
              type: "text",
              p1: { utcSec, price },
              text: clean,
              color: this._theme === "dark" ? "#e0e3eb" : "#131722",
              fontSize: 13,
            };
            this._commitNewDrawing(obj);
          };
          if (this._requestTextInput) {
            this._requestTextInput("Tambah Catatan di Grafik", "", placeText);
          } else {
            const typed = global.prompt("Masukkan teks catatan:", "");
            placeText(typed);
          }
          return;
        }

        // Two-point tools: trendline, rect, fib
        if (this._waitingSecondClick && this._previewObj) {
          this._previewObj.p2 = { utcSec, price };
          const finished = this._previewObj;
          this._previewObj = null;
          this._waitingSecondClick = false;
          this._draftOriginPx = null;
          this._setChartNavEnabled(true);
          this._commitNewDrawing(finished);
          return;
        }

        // First point placed
        this._draftOriginPx = { x: pt.x, y: pt.y };
        this._waitingSecondClick = false;
        this._setChartNavEnabled(false);

        const base = {
          id: genId(),
          type: this._activeTool,
          p1: { utcSec, price },
          p2: { utcSec: utcSec + metrics.tfSec * 4, price },
          color: this._activeTool === "rect" ? "#2962ff" : "#2962ff",
        };
        if (this._activeTool === "trendline") base.lineWidth = 2;
        if (this._activeTool === "rect") base.fillAlpha = 0.14;
        if (this._activeTool === "fib") {
          base.levels = [...DEFAULT_FIB_LEVELS];
          base.showLabels = true;
        }

        this._previewObj = base;
        this.redraw();
        try {
          el.setPointerCapture(e.pointerId);
        } catch (_) {}
      };

      const onPointerMove = (e) => {
        const pt = this._getLocalCoords(e);

        // Update hover cursor in cursor mode
        if (this._activeTool === "cursor" && !this._dragState && e.pointerType === "mouse") {
          const ctx = this._getContext();
          if (ctx && !ctx.isCutMode) {
            const hit = this._hitTest(pt.x, pt.y, false);
            if (hit) {
              el.style.cursor =
                hit.handle === "tp" || hit.handle === "sl" || hit.handle === "entry" || hit.obj.type === "hline"
                  ? "ns-resize"
                  : hit.handle === "left" || hit.handle === "right"
                  ? "ew-resize"
                  : hit.handle === "move"
                  ? "move"
                  : "grab";
            } else {
              el.style.cursor = "";
            }
          }
        }

        // Active drag of existing object/handle
        if (this._dragState && e.pointerId === this._activePointerId) {
          e.stopPropagation();
          e.preventDefault();
          const metrics = this._getTimeMetrics();
          if (!metrics) return;
          const utcSec = this._xToUtc(pt.x, metrics);
          const price = this.yToPrice(pt.y);
          if (utcSec === null || price === null) return;
          this._applyDrag(utcSec, price);
          return;
        }

        // Active 2-point draft preview
        if (this._previewObj) {
          const metrics = this._getTimeMetrics();
          if (!metrics) return;
          const utcSec = this._xToUtc(pt.x, metrics);
          const price = this.yToPrice(pt.y);
          if (utcSec !== null && price !== null) {
            this._previewObj.p2 = { utcSec, price };
            this.redraw();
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
          try {
            el.releasePointerCapture(e.pointerId);
          } catch (_) {}
          this._onChange(this.getDrawings());
          this._onSelect(this.getSelected());
          this.redraw();
          return;
        }

        // Finish drag-to-draw OR switch to wait-for-second-click
        if (this._previewObj && e.pointerId === this._activePointerId) {
          const pt = this._getLocalCoords(e);
          const moved = this._draftOriginPx
            ? Math.hypot(pt.x - this._draftOriginPx.x, pt.y - this._draftOriginPx.y)
            : 0;
          try {
            el.releasePointerCapture(e.pointerId);
          } catch (_) {}

          if (moved >= 12) {
            // User dragged across chart -> commit right away (great on iPad touch!)
            const metrics = this._getTimeMetrics();
            if (metrics) {
              const utcSec = this._xToUtc(pt.x, metrics);
              const price = this.yToPrice(pt.y);
              if (utcSec !== null && price !== null) {
                this._previewObj.p2 = { utcSec, price };
              }
            }
            const finished = this._previewObj;
            this._previewObj = null;
            this._draftOriginPx = null;
            this._waitingSecondClick = false;
            this._activePointerId = null;
            this._setChartNavEnabled(true);
            this._commitNewDrawing(finished);
          } else {
            // User clicked point 1 -> wait for click 2
            this._waitingSecondClick = true;
            this._activePointerId = null;
            this._setChartNavEnabled(true);
          }
        }
      };

      const onPointerCancel = (e) => {
        this._activePointers.delete(e.pointerId);
        if (this._dragState) {
          this._dragState = null;
          this._setChartNavEnabled(true);
        }
        this._activePointerId = null;
      };

      // Double click on Text Note -> edit text
      const onDblClick = (e) => {
        if (this._activeTool !== "cursor") return;
        const pt = this._getLocalCoords(e);
        const hit = this._hitTest(pt.x, pt.y, false);
        if (hit && hit.obj.type === "text" && this._requestTextInput) {
          e.stopPropagation();
          this.selectById(hit.obj.id);
          this._requestTextInput("Edit Catatan Teks", hit.obj.text, (newText) => {
            const clean = (newText || "").trim();
            if (clean) {
              this.updateSelected({ text: clean });
            }
          });
        }
      };

      el.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("pointermove", onPointerMove, true);
      window.addEventListener("pointerup", onPointerUp, true);
      window.addEventListener("pointercancel", onPointerCancel, true);
      el.addEventListener("dblclick", onDblClick, true);
    }

    _commitNewDrawing(obj) {
      this._drawings.push(obj);
      this._selectedId = obj.id;
      this._activeTool = "cursor";
      this._onToolChange("cursor");
      this._onChange(this.getDrawings());
      this._onSelect(obj);
      this.redraw();
    }

    _applyDrag(utcSec, price) {
      const ds = this._dragState;
      const obj = this._drawings.find((d) => d.id === ds.objId);
      if (!obj) return;
      const snap = ds.snapshot;
      const dUtc = utcSec - ds.startUtc;
      const dPrice = Math.round((price - ds.startPrice) * 100) / 100;

      if (obj.type === "hline") {
        obj.price = price;
      } else if (obj.type === "text") {
        obj.p1 = {
          utcSec: snap.p1.utcSec + dUtc,
          price: Math.round((snap.p1.price + dPrice) * 100) / 100,
        };
      } else if (obj.type === "trendline" || obj.type === "fib") {
        if (ds.handle === "p1") {
          obj.p1 = { utcSec, price };
        } else if (ds.handle === "p2") {
          obj.p2 = { utcSec, price };
        } else {
          obj.p1 = {
            utcSec: snap.p1.utcSec + dUtc,
            price: Math.round((snap.p1.price + dPrice) * 100) / 100,
          };
          obj.p2 = {
            utcSec: snap.p2.utcSec + dUtc,
            price: Math.round((snap.p2.price + dPrice) * 100) / 100,
          };
        }
      } else if (obj.type === "rect") {
        if (ds.handle === "p1") {
          obj.p1 = { utcSec, price };
        } else if (ds.handle === "p2") {
          obj.p2 = { utcSec, price };
        } else if (ds.handle === "p1x_p2y") {
          obj.p1.utcSec = utcSec;
          obj.p2.price = price;
        } else if (ds.handle === "p2x_p1y") {
          obj.p2.utcSec = utcSec;
          obj.p1.price = price;
        } else {
          obj.p1 = {
            utcSec: snap.p1.utcSec + dUtc,
            price: Math.round((snap.p1.price + dPrice) * 100) / 100,
          };
          obj.p2 = {
            utcSec: snap.p2.utcSec + dUtc,
            price: Math.round((snap.p2.price + dPrice) * 100) / 100,
          };
        }
      } else if (obj.type === "long_rr" || obj.type === "short_rr") {
        const isLong = obj.type === "long_rr";
        const minGap = 0.05;
        if (ds.handle === "tp") {
          obj.tp = isLong
            ? Math.max(obj.entry + minGap, price)
            : Math.min(obj.entry - minGap, price);
        } else if (ds.handle === "sl") {
          obj.sl = isLong
            ? Math.min(obj.entry - minGap, price)
            : Math.max(obj.entry + minGap, price);
        } else if (ds.handle === "entry") {
          obj.entry = isLong
            ? Math.max(obj.sl + minGap, Math.min(obj.tp - minGap, price))
            : Math.max(obj.tp + minGap, Math.min(obj.sl - minGap, price));
        } else if (ds.handle === "left") {
          obj.t1 = Math.min(obj.t2 - 60, utcSec);
        } else if (ds.handle === "right") {
          obj.t2 = Math.max(obj.t1 + 60, utcSec);
        } else {
          // Move whole RR box
          obj.t1 = snap.t1 + dUtc;
          obj.t2 = snap.t2 + dUtc;
          obj.entry = Math.round((snap.entry + dPrice) * 100) / 100;
          obj.sl = Math.round((snap.sl + dPrice) * 100) / 100;
          obj.tp = Math.round((snap.tp + dPrice) * 100) / 100;
        }
        obj.tp = Math.round(obj.tp * 100) / 100;
        obj.sl = Math.round(obj.sl * 100) / 100;
        obj.entry = Math.round(obj.entry * 100) / 100;
        this._onSelect(obj); // Live-update popup R:R & Lot numbers!
      }

      this.redraw();
    }
  }

  global.GoldDrawingManager = {
    DrawingManager,
    calcRRMetrics,
    DEFAULT_FIB_LEVELS,
  };
})(window);
