/**
 * GOLD_CHART_APP - Period Separator Primitive (MetaTrader 5 Style)
 * ================================================================
 * Draws subtle vertical dashed lines at period boundaries matching MT5:
 *   - M1, M5, M15, H1 : Every new DAY (based on broker server time)
 *   - H4              : Every new WEEK (based on broker server time)
 *   - D1              : Every new MONTH (based on broker server time)
 *
 * Fully compatible with Bar Replay (automatically truncated to replay cursor
 * and supports O(1) incremental bar updates during live replay playback).
 */

(function (global) {
  "use strict";

  function getPeriodKey(brokerTimeSec, timeframe) {
    if (timeframe === "D1") {
      const d = new Date(brokerTimeSec * 1000);
      return d.getUTCFullYear() * 12 + d.getUTCMonth();
    }
    const dayNum = Math.floor(brokerTimeSec / 86400);
    if (timeframe === "H4") {
      // Sunday-anchored week index so Monday 00:00 broker time (and Sunday 22:00 UTC) cleanly starts a new week
      return Math.floor((dayNum + 4) / 7);
    }
    // M1, M5, M15, H1 -> new broker day
    return dayNum;
  }

  function buildSeparatorIndices(candles, timeframe) {
    const indices = [];
    const n = candles ? candles.length : 0;
    if (n === 0) return { indices, lastKey: null };

    let prevKey = getPeriodKey(candles[0].time, timeframe);
    for (let i = 1; i < n; i++) {
      const key = getPeriodKey(candles[i].time, timeframe);
      if (key !== prevKey) {
        indices.push(i);
        prevKey = key;
      }
    }
    return { indices, lastKey: prevKey };
  }

  function findFirstGte(arr, target) {
    let lo = 0;
    let hi = arr.length - 1;
    let ans = arr.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] >= target) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return ans;
  }

  class PeriodSeparatorRenderer {
    constructor(primitive) {
      this._primitive = primitive;
    }

    draw(target) {
      const p = this._primitive;
      if (!p._enabled || !p._chart || !p._indices || p._indices.length === 0) {
        return;
      }

      const timeScale = p._chart.timeScale();
      const visibleRange = timeScale.getVisibleLogicalRange();
      if (!visibleRange) return;

      const visFrom = Math.floor(visibleRange.from) - 2;
      const visTo = Math.ceil(visibleRange.to) + 2;

      target.useBitmapCoordinateSpace((scope) => {
        const ctx = scope.context;
        const hpr = scope.horizontalPixelRatio;
        const vpr = scope.verticalPixelRatio;
        const bmpHeight = scope.bitmapSize.height;
        const cssWidth = scope.mediaSize.width;

        const refX0 = timeScale.logicalToCoordinate(0);
        const refX1 = timeScale.logicalToCoordinate(1);
        const barStep =
          refX0 !== null && refX1 !== null && Math.abs(refX1 - refX0) > 0.01
            ? Math.abs(refX1 - refX0)
            : timeScale.options().barSpacing || 6;
        const halfBar = barStep * 0.5;

        const startPos = findFirstGte(p._indices, visFrom);
        if (startPos >= p._indices.length) return;

        ctx.save();
        ctx.strokeStyle =
          p._theme === "dark"
            ? "rgba(160, 170, 190, 0.26)"
            : "rgba(115, 125, 145, 0.36)";
        ctx.lineWidth = Math.max(1, Math.round(1 * hpr));
        ctx.setLineDash([Math.round(4 * vpr), Math.round(4 * vpr)]);

        ctx.beginPath();
        for (let i = startPos; i < p._indices.length; i++) {
          const barIdx = p._indices[i];
          if (barIdx > visTo) break;

          // Integer index strictly required by Lightweight Charts v5 logicalToCoordinate
          const centerX = timeScale.logicalToCoordinate(barIdx);
          if (centerX === null) continue;

          const edgeCss = centerX - halfBar;
          if (edgeCss < -2 || edgeCss > cssWidth + 2) continue;

          const x = Math.round(edgeCss * hpr) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, bmpHeight);
        }
        ctx.stroke();
        ctx.restore();
      });
    }
  }

  class PeriodSeparatorPaneView {
    constructor(primitive) {
      this._primitive = primitive;
      this._renderer = new PeriodSeparatorRenderer(primitive);
    }

    renderer() {
      return this._renderer;
    }

    zOrder() {
      return "bottom";
    }
  }

  class PeriodSeparatorPrimitive {
    constructor(options) {
      const opts = options || {};
      this._enabled = Boolean(opts.enabled);
      this._theme = opts.theme || "light";
      this._timeframe = "H1";
      this._indices = [];
      this._lastPeriodKey = null;
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._paneView = new PeriodSeparatorPaneView(this);
    }

    attached(param) {
      this._chart = param.chart;
      this._series = param.series;
      this._requestUpdate = param.requestUpdate || null;
      this.triggerRedraw();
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

    setBars(candles, timeframe) {
      this._timeframe = timeframe || "H1";
      const built = buildSeparatorIndices(candles, this._timeframe);
      this._indices = built.indices;
      this._lastPeriodKey = built.lastKey;
      this.triggerRedraw();
    }

    /**
     * O(1) incremental update when a new candle opens during Bar Replay Play mode.
     */
    appendBar(barTimeSec, barIndex) {
      const key = getPeriodKey(barTimeSec, this._timeframe);
      if (this._lastPeriodKey !== null && key !== this._lastPeriodKey) {
        this._indices.push(barIndex);
        this._lastPeriodKey = key;
        this.triggerRedraw();
      } else if (this._lastPeriodKey === null) {
        this._lastPeriodKey = key;
      }
    }

    setConfig(cfg) {
      if (typeof cfg.enabled === "boolean") this._enabled = cfg.enabled;
      if (typeof cfg.theme === "string") this._theme = cfg.theme;
      this.triggerRedraw();
    }

    triggerRedraw() {
      if (this._requestUpdate) {
        this._requestUpdate();
      }
    }
  }

  global.GoldPeriodSeparator = {
    PeriodSeparatorPrimitive,
    getPeriodKey,
  };
})(window);
