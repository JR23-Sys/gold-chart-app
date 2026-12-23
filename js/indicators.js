/**
 * GOLD_CHART_APP - Built-in Technical Indicators Engine (Tahap 4)
 * ===============================================================
 * - Bollinger Bands (BB): Period, StdDev Multiplier, Source (O/H/L/C),
 *   Upper/Middle/Lower colors & width, optional subtle translucent fill.
 * - Moving Average (3 independent slots): SMA, EMA, WMA, custom Period,
 *   Source (O/H/L/C), color & line width.
 *
 * Optimized O(N) full calculations + O(period) incremental single-bar updates
 * so indicators animate live during Bar Replay (including Per Menit M1 mode).
 */

(function (global) {
  "use strict";

  const DEFAULT_INDICATORS = {
    bb: {
      enabled: false,
      period: 20,
      stdDev: 2.0,
      source: "close",
      upperColor: "#2962ff",
      middleColor: "#f59e0b",
      lowerColor: "#2962ff",
      lineWidth: 1.5,
      fillEnabled: true,
      fillOpacity: 0.07,
    },
    mas: [
      {
        id: "ma1",
        label: "MA 1",
        enabled: false,
        type: "EMA",
        period: 20,
        source: "close",
        color: "#2962ff",
        lineWidth: 1.5,
      },
      {
        id: "ma2",
        label: "MA 2",
        enabled: false,
        type: "EMA",
        period: 50,
        source: "close",
        color: "#f59e0b",
        lineWidth: 1.5,
      },
      {
        id: "ma3",
        label: "MA 3",
        enabled: false,
        type: "SMA",
        period: 200,
        source: "close",
        color: "#ef4444",
        lineWidth: 2,
      },
    ],
  };

  function getSourceVal(bar, source) {
    if (source === "open") return bar.open;
    if (source === "high") return bar.high;
    if (source === "low") return bar.low;
    return bar.close;
  }

  function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== "string") return `rgba(41, 98, 255, ${alpha})`;
    let c = hex.replace("#", "").trim();
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    if (c.length !== 6) return `rgba(41, 98, 255, ${alpha})`;
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /**
   * Compute Bollinger Bands in O(N) using rolling sum + sum of squares.
   */
  function computeBollingerBands(candles, cfg) {
    const n = candles ? candles.length : 0;
    const p = Math.max(2, Math.min(500, Math.round(cfg.period || 20)));
    const mult = Math.max(0.1, Math.min(10, Number(cfg.stdDev) || 2.0));
    const src = cfg.source || "close";

    const upper = [];
    const middle = [];
    const lower = [];
    // Parallel arrays indexed by bar index for fast BBFillPrimitive lookup
    const upperByIdx = new Float64Array(n);
    const lowerByIdx = new Float64Array(n);
    upperByIdx.fill(NaN);
    lowerByIdx.fill(NaN);

    if (n < p) return { upper, middle, lower, upperByIdx, lowerByIdx };

    let sum = 0;
    let sumSq = 0;

    for (let i = 0; i < n; i++) {
      const v = getSourceVal(candles[i], src);
      sum += v;
      sumSq += v * v;

      if (i >= p) {
        const old = getSourceVal(candles[i - p], src);
        sum -= old;
        sumSq -= old * old;
      }

      if (i >= p - 1) {
        const mean = sum / p;
        const variance = Math.max(0, sumSq / p - mean * mean);
        const sd = Math.sqrt(variance);
        const uVal = mean + mult * sd;
        const lVal = mean - mult * sd;
        const t = candles[i].time;

        upper.push({ time: t, value: uVal });
        middle.push({ time: t, value: mean });
        lower.push({ time: t, value: lVal });
        upperByIdx[i] = uVal;
        lowerByIdx[i] = lVal;
      }
    }

    return { upper, middle, lower, upperByIdx, lowerByIdx };
  }

  /**
   * Compute Moving Average (SMA / EMA / WMA) in O(N).
   */
  function computeMovingAverage(candles, cfg) {
    const n = candles ? candles.length : 0;
    const p = Math.max(1, Math.min(1000, Math.round(cfg.period || 20)));
    const type = (cfg.type || "EMA").toUpperCase();
    const src = cfg.source || "close";

    const data = [];
    let lastPrevEma = null;
    if (n < p) return { data, lastPrevEma };

    if (type === "SMA") {
      let sum = 0;
      for (let i = 0; i < n; i++) {
        sum += getSourceVal(candles[i], src);
        if (i >= p) sum -= getSourceVal(candles[i - p], src);
        if (i >= p - 1) {
          data.push({ time: candles[i].time, value: sum / p });
        }
      }
      return { data, lastPrevEma: null };
    }

    if (type === "WMA") {
      const denom = (p * (p + 1)) / 2;
      let simpleSum = 0;
      let weightedSum = 0;

      for (let i = 0; i < p; i++) {
        const v = getSourceVal(candles[i], src);
        simpleSum += v;
        weightedSum += (i + 1) * v;
      }
      data.push({ time: candles[p - 1].time, value: weightedSum / denom });

      for (let i = p; i < n; i++) {
        const v = getSourceVal(candles[i], src);
        const old = getSourceVal(candles[i - p], src);
        weightedSum = weightedSum - simpleSum + p * v;
        simpleSum = simpleSum - old + v;
        data.push({ time: candles[i].time, value: weightedSum / denom });
      }
      return { data, lastPrevEma: null };
    }

    // Default: EMA
    const k = 2 / (p + 1);
    let seedSum = 0;
    for (let i = 0; i < p; i++) {
      seedSum += getSourceVal(candles[i], src);
    }
    let ema = seedSum / p;
    data.push({ time: candles[p - 1].time, value: ema });

    for (let i = p; i < n; i++) {
      lastPrevEma = ema;
      ema = getSourceVal(candles[i], src) * k + ema * (1 - k);
      data.push({ time: candles[i].time, value: ema });
    }
    return { data, lastPrevEma };
  }

  /* ========================================================================
     Translucent Fill Primitive for Bollinger Bands (zOrder: 'bottom')
     ======================================================================== */
  class BBFillRenderer {
    constructor(primitive) {
      this._p = primitive;
    }

    draw(target) {
      const p = this._p;
      if (!p._enabled || !p._chart || !p._series || !p._upperArr || !p._lowerArr) {
        return;
      }
      const n = p._upperArr.length;
      if (n < 2) return;

      const timeScale = p._chart.timeScale();
      const vis = timeScale.getVisibleLogicalRange();
      if (!vis) return;

      const fromIdx = Math.max(0, Math.floor(vis.from) - 2);
      const toIdx = Math.min(n - 1, Math.ceil(vis.to) + 2);
      if (fromIdx >= toIdx) return;

      target.useBitmapCoordinateSpace((scope) => {
        const ctx = scope.context;
        const hpr = scope.horizontalPixelRatio;
        const vpr = scope.verticalPixelRatio;

        const ptsUpper = [];
        const ptsLower = [];

        for (let i = fromIdx; i <= toIdx; i++) {
          const u = p._upperArr[i];
          const l = p._lowerArr[i];
          if (!Number.isFinite(u) || !Number.isFinite(l)) continue;

          // Integer logical index strictly required by Lightweight Charts v5
          const x = timeScale.logicalToCoordinate(i);
          const yu = p._series.priceToCoordinate(u);
          const yl = p._series.priceToCoordinate(l);
          if (x === null || yu === null || yl === null) continue;

          ptsUpper.push(x * hpr, yu * vpr);
          ptsLower.push(x * hpr, yl * vpr);
        }

        if (ptsUpper.length < 4) return;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ptsUpper[0], ptsUpper[1]);
        for (let k = 2; k < ptsUpper.length; k += 2) {
          ctx.lineTo(ptsUpper[k], ptsUpper[k + 1]);
        }
        for (let k = ptsLower.length - 2; k >= 0; k -= 2) {
          ctx.lineTo(ptsLower[k], ptsLower[k + 1]);
        }
        ctx.closePath();
        ctx.fillStyle = hexToRgba(p._color, p._opacity);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  class BBFillPaneView {
    constructor(primitive) {
      this._renderer = new BBFillRenderer(primitive);
    }
    renderer() {
      return this._renderer;
    }
    zOrder() {
      return "bottom";
    }
  }

  class BBFillPrimitive {
    constructor() {
      this._enabled = false;
      this._color = "#2962ff";
      this._opacity = 0.07;
      this._upperArr = [];
      this._lowerArr = [];
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._paneView = new BBFillPaneView(this);
    }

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

    setData(enabled, color, opacity, upperArr, lowerArr) {
      this._enabled = Boolean(enabled);
      this._color = color || "#2962ff";
      this._opacity = typeof opacity === "number" ? opacity : 0.07;
      this._upperArr = Array.from(upperArr || []);
      this._lowerArr = Array.from(lowerArr || []);
      this.redraw();
    }

    updateLastPoint(barIdx, uVal, lVal) {
      if (!this._enabled) return;
      this._upperArr[barIdx] = uVal;
      this._lowerArr[barIdx] = lVal;
      this.redraw();
    }

    redraw() {
      if (this._requestUpdate) this._requestUpdate();
    }
  }

  /* ========================================================================
     IndicatorManager — Manages Series Lifecycle & Live Replay Updates
     ======================================================================== */
  class IndicatorManager {
    constructor(chart, config) {
      this._chart = chart;
      this._config = normalizeConfig(config);
      this._bbSeries = { upper: null, middle: null, lower: null };
      this._bbFillPrimitive = new BBFillPrimitive();
      this._maSeries = new Map(); // id -> LineSeries
      this._emaPrevMap = new Map(); // id -> previous EMA value before last bar
      this._lastValues = { bb: null, mas: {} };
    }

    getBBFillPrimitive() {
      return this._bbFillPrimitive;
    }

    setConfig(config) {
      this._config = normalizeConfig(config);
    }

    getConfig() {
      return this._config;
    }

    getActiveCount() {
      let c = this._config.bb.enabled ? 1 : 0;
      for (const m of this._config.mas) {
        if (m.enabled) c++;
      }
      return c;
    }

    getLastValues() {
      return this._lastValues;
    }

    _ensureSeries() {
      const bb = this._config.bb;
      if (bb.enabled) {
        const baseOpts = {
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          lineWidth: Math.max(1, Math.round(bb.lineWidth || 1.5)),
        };
        if (!this._bbSeries.upper) {
          this._bbSeries.upper = this._chart.addSeries(LightweightCharts.LineSeries, {
            ...baseOpts,
            color: bb.upperColor,
          });
          this._bbSeries.middle = this._chart.addSeries(LightweightCharts.LineSeries, {
            ...baseOpts,
            color: bb.middleColor,
            lineStyle: LightweightCharts.LineStyle.Dashed,
          });
          this._bbSeries.lower = this._chart.addSeries(LightweightCharts.LineSeries, {
            ...baseOpts,
            color: bb.lowerColor,
          });
        } else {
          this._bbSeries.upper.applyOptions({ ...baseOpts, color: bb.upperColor });
          this._bbSeries.middle.applyOptions({
            ...baseOpts,
            color: bb.middleColor,
            lineStyle: LightweightCharts.LineStyle.Dashed,
          });
          this._bbSeries.lower.applyOptions({ ...baseOpts, color: bb.lowerColor });
        }
      } else if (this._bbSeries.upper) {
        this._chart.removeSeries(this._bbSeries.upper);
        this._chart.removeSeries(this._bbSeries.middle);
        this._chart.removeSeries(this._bbSeries.lower);
        this._bbSeries = { upper: null, middle: null, lower: null };
      }

      // MA Slots
      const activeIds = new Set();
      for (const m of this._config.mas) {
        if (m.enabled) {
          activeIds.add(m.id);
          const opts = {
            color: m.color || "#2962ff",
            lineWidth: Math.max(1, Math.round(m.lineWidth || 1.5)),
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          };
          if (!this._maSeries.has(m.id)) {
            const s = this._chart.addSeries(LightweightCharts.LineSeries, opts);
            this._maSeries.set(m.id, s);
          } else {
            this._maSeries.get(m.id).applyOptions(opts);
          }
        }
      }
      for (const [id, s] of Array.from(this._maSeries.entries())) {
        if (!activeIds.has(id)) {
          this._chart.removeSeries(s);
          this._maSeries.delete(id);
          this._emaPrevMap.delete(id);
        }
      }
    }

    /**
     * Full recomputation when timeframe/offset/settings change or Replay slices.
     */
    recomputeAll(candles) {
      this._ensureSeries();
      this._lastValues = { bb: null, mas: {} };

      const bb = this._config.bb;
      if (bb.enabled && this._bbSeries.upper) {
        const res = computeBollingerBands(candles, bb);
        this._bbSeries.upper.setData(res.upper);
        this._bbSeries.middle.setData(res.middle);
        this._bbSeries.lower.setData(res.lower);
        this._bbFillPrimitive.setData(
          bb.fillEnabled !== false,
          bb.upperColor,
          bb.fillOpacity || 0.07,
          res.upperByIdx,
          res.lowerByIdx
        );
        if (res.upper.length > 0) {
          const last = res.upper.length - 1;
          this._lastValues.bb = {
            upper: res.upper[last].value,
            middle: res.middle[last].value,
            lower: res.lower[last].value,
          };
        }
      } else {
        this._bbFillPrimitive.setData(false, "#2962ff", 0.07, [], []);
      }

      for (const m of this._config.mas) {
        if (!m.enabled) continue;
        const s = this._maSeries.get(m.id);
        if (!s) continue;
        const res = computeMovingAverage(candles, m);
        s.setData(res.data);
        this._emaPrevMap.set(m.id, {
          prevEma: res.lastPrevEma,
          lastEma: res.data.length > 0 ? res.data[res.data.length - 1].value : null,
          lastTime: res.data.length > 0 ? res.data[res.data.length - 1].time : null,
        });
        if (res.data.length > 0) {
          this._lastValues.mas[m.id] = res.data[res.data.length - 1].value;
        }
      }
    }

    /**
     * Fast incremental update for live Bar Replay ticks (both forming bar & new bar open).
     */
    updateLastBar(candles, isNewBar) {
      const n = candles ? candles.length : 0;
      if (n === 0) return;
      const lastBar = candles[n - 1];
      const lastIdx = n - 1;

      const bb = this._config.bb;
      if (bb.enabled && this._bbSeries.upper) {
        const p = Math.max(2, Math.min(500, Math.round(bb.period || 20)));
        if (n >= p) {
          const mult = Math.max(0.1, Math.min(10, Number(bb.stdDev) || 2.0));
          const src = bb.source || "close";
          let sum = 0;
          let sumSq = 0;
          for (let i = n - p; i < n; i++) {
            const v = getSourceVal(candles[i], src);
            sum += v;
            sumSq += v * v;
          }
          const mean = sum / p;
          const sd = Math.sqrt(Math.max(0, sumSq / p - mean * mean));
          const uVal = mean + mult * sd;
          const lVal = mean - mult * sd;

          this._bbSeries.upper.update({ time: lastBar.time, value: uVal });
          this._bbSeries.middle.update({ time: lastBar.time, value: mean });
          this._bbSeries.lower.update({ time: lastBar.time, value: lVal });
          this._bbFillPrimitive.updateLastPoint(lastIdx, uVal, lVal);
          this._lastValues.bb = { upper: uVal, middle: mean, lower: lVal };
        }
      }

      for (const m of this._config.mas) {
        if (!m.enabled) continue;
        const s = this._maSeries.get(m.id);
        if (!s) continue;
        const p = Math.max(1, Math.min(1000, Math.round(m.period || 20)));
        if (n < p) continue;

        const type = (m.type || "EMA").toUpperCase();
        const src = m.source || "close";
        let val = null;

        if (type === "SMA") {
          let sum = 0;
          for (let i = n - p; i < n; i++) sum += getSourceVal(candles[i], src);
          val = sum / p;
        } else if (type === "WMA") {
          let wSum = 0;
          const denom = (p * (p + 1)) / 2;
          for (let j = 0; j < p; j++) {
            wSum += (j + 1) * getSourceVal(candles[n - p + j], src);
          }
          val = wSum / denom;
        } else {
          // EMA incremental
          const state = this._emaPrevMap.get(m.id);
          const k = 2 / (p + 1);
          const curSrc = getSourceVal(lastBar, src);
          if (state && state.lastEma !== null) {
            if (isNewBar || state.lastTime !== lastBar.time) {
              // Previous bar is now finalized -> its lastEma becomes prevEma for the new bar
              const prevEma = state.lastEma;
              val = curSrc * k + prevEma * (1 - k);
              this._emaPrevMap.set(m.id, { prevEma, lastEma: val, lastTime: lastBar.time });
            } else {
              const base = state.prevEma !== null ? state.prevEma : state.lastEma;
              val = curSrc * k + base * (1 - k);
              state.lastEma = val;
            }
          } else {
            // Seed from scratch if just reached period length
            const res = computeMovingAverage(candles, m);
            if (res.data.length > 0) {
              val = res.data[res.data.length - 1].value;
              this._emaPrevMap.set(m.id, {
                prevEma: res.lastPrevEma,
                lastEma: val,
                lastTime: lastBar.time,
              });
            }
          }
        }

        if (val !== null && Number.isFinite(val)) {
          s.update({ time: lastBar.time, value: val });
          this._lastValues.mas[m.id] = val;
        }
      }
    }
  }

  function normalizeConfig(raw) {
    const def = JSON.parse(JSON.stringify(DEFAULT_INDICATORS));
    if (!raw || typeof raw !== "object") return def;
    const bb = { ...def.bb, ...(raw.bb || {}) };
    const mas = def.mas.map((dSlot, idx) => {
      const incoming = Array.isArray(raw.mas)
        ? raw.mas.find((x) => x && x.id === dSlot.id) || raw.mas[idx]
        : null;
      return incoming ? { ...dSlot, ...incoming, id: dSlot.id } : dSlot;
    });
    return { bb, mas };
  }

  global.GoldIndicators = {
    DEFAULT_INDICATORS,
    normalizeConfig,
    IndicatorManager,
  };
})(window);
