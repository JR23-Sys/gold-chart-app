/**
 * GOLD_CHART_APP - Market Session Highlight Primitive (Lightweight Charts v5)
 * ===========================================================================
 * Draws clean, semi-transparent vertical background blocks behind candles for:
 *   - Asia Session     : 00:00 - 09:00 UTC
 *   - London Session   : 07:00 - 16:00 UTC
 *   - New York Session : 13:00 - 22:00 UTC
 *
 * Automatically active on M1, M5, M15, H1 and hidden on H4 and D1.
 * Uses binary search over precomputed session index spans + logicalToCoordinate
 * for 60fps rendering even with 700,000+ M1 bars.
 */

(function (global) {
  "use strict";

  const SESSION_DEFS = [
    {
      id: "asia",
      label: "ASIA",
      startHour: 0,
      endHour: 9,
      lightRgb: [59, 130, 246],   // Soft Blue
      darkRgb: [96, 165, 250],
      labelLight: "rgba(37, 99, 235, 0.55)",
      labelDark: "rgba(147, 197, 253, 0.65)",
    },
    {
      id: "london",
      label: "LDN",
      startHour: 7,
      endHour: 16,
      lightRgb: [245, 158, 11],   // Soft Amber
      darkRgb: [251, 191, 36],
      labelLight: "rgba(180, 83, 9, 0.58)",
      labelDark: "rgba(252, 211, 77, 0.65)",
    },
    {
      id: "ny",
      label: "NY",
      startHour: 13,
      endHour: 22,
      lightRgb: [16, 185, 129],   // Soft Emerald
      darkRgb: [52, 211, 153],
      labelLight: "rgba(4, 120, 87, 0.58)",
      labelDark: "rgba(110, 231, 183, 0.65)",
    },
  ];

  /**
   * Precompute contiguous bar-index blocks per session for fast rendering.
   * @param {Float64Array|number[]} utcSecondsArray - UTC Unix seconds for each rendered bar
   * @returns {Object} Map of sessionId -> Array<{ startIdx, endIdx }>
   */
  function buildSessionBlocks(utcSecondsArray) {
    const result = { asia: [], london: [], ny: [] };
    const n = utcSecondsArray ? utcSecondsArray.length : 0;
    if (n === 0) return result;

    for (let s = 0; s < SESSION_DEFS.length; s++) {
      const def = SESSION_DEFS[s];
      const blocks = result[def.id];
      const startSec = def.startHour * 3600;
      const endSec = def.endHour * 3600;

      let activeStart = -1;
      let activeDay = -1;

      for (let i = 0; i < n; i++) {
        const ts = utcSecondsArray[i];
        const dayNum = Math.floor(ts / 86400);
        const secOfDay = ts - dayNum * 86400;
        const inSession = secOfDay >= startSec && secOfDay < endSec;

        if (inSession) {
          if (activeStart === -1) {
            activeStart = i;
            activeDay = dayNum;
          } else if (dayNum !== activeDay) {
            // New UTC day -> close previous block and start a fresh one
            blocks.push({ startIdx: activeStart, endIdx: i - 1 });
            activeStart = i;
            activeDay = dayNum;
          }
        } else if (activeStart !== -1) {
          blocks.push({ startIdx: activeStart, endIdx: i - 1 });
          activeStart = -1;
          activeDay = -1;
        }
      }

      if (activeStart !== -1) {
        blocks.push({ startIdx: activeStart, endIdx: n - 1 });
      }
    }

    return result;
  }

  /**
   * Binary search: find first block whose endIdx >= targetIdx
   */
  function findFirstBlock(blocks, targetIdx) {
    let lo = 0;
    let hi = blocks.length - 1;
    let ans = blocks.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (blocks[mid].endIdx >= targetIdx) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return ans;
  }

  class SessionHighlightRenderer {
    constructor(primitive) {
      this._primitive = primitive;
    }

    draw(target) {
      const p = this._primitive;
      if (!p._enabled || !p._timeframeAllowed || !p._chart || !p._blocks) {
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
        const bmpWidth = scope.bitmapSize.width;
        const bmpHeight = scope.bitmapSize.height;
        const cssWidth = scope.mediaSize.width;

        ctx.save();

        const isDark = p._theme === "dark";
        const alpha = isDark ? Math.min(0.3, p._opacity * 1.35) : p._opacity;
        const fontSize = Math.round(10 * vpr);
        ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.textBaseline = "top";

        // Compute exact current bar spacing in CSS pixels using two adjacent integer logical indices
        const refX0 = timeScale.logicalToCoordinate(0);
        const refX1 = timeScale.logicalToCoordinate(1);
        const barStep =
          refX0 !== null && refX1 !== null && Math.abs(refX1 - refX0) > 0.01
            ? Math.abs(refX1 - refX0)
            : timeScale.options().barSpacing || 6;
        const halfBar = barStep * 0.5;

        for (let s = 0; s < SESSION_DEFS.length; s++) {
          const def = SESSION_DEFS[s];
          if (!p._visibility[def.id]) continue;

          const blocks = p._blocks[def.id];
          if (!blocks || blocks.length === 0) continue;

          const rgb = isDark ? def.darkRgb : def.lightRgb;
          const fillColor = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
          const labelColor = isDark ? def.labelDark : def.labelLight;

          const startPos = findFirstBlock(blocks, visFrom);

          for (let i = startPos; i < blocks.length; i++) {
            const blk = blocks[i];
            if (blk.startIdx > visTo) break;

            // Lightweight Charts v5 logicalToCoordinate strictly requires integer indices
            const centerX1 = timeScale.logicalToCoordinate(blk.startIdx);
            const centerX2 = timeScale.logicalToCoordinate(blk.endIdx);
            if (centerX1 === null || centerX2 === null) continue;

            const rawX1 = centerX1 - halfBar;
            const rawX2 = centerX2 + halfBar;

            // Clamp to viewport edges
            const x1Css = Math.max(0, Math.min(cssWidth, rawX1));
            const x2Css = Math.max(0, Math.min(cssWidth, rawX2));
            const wCss = x2Css - x1Css;
            if (wCss <= 0.5) continue;

            const x1 = Math.round(x1Css * hpr);
            const x2 = Math.round(x2Css * hpr);
            const w = Math.max(1, x2 - x1);

            ctx.fillStyle = fillColor;
            ctx.fillRect(x1, 0, w, bmpHeight);

            // Subtle session label at bottom-left of block if wide enough
            if (wCss >= 42) {
              ctx.fillStyle = labelColor;
              const padX = Math.round(5 * hpr);
              const padY = bmpHeight - Math.round(16 * vpr);
              ctx.fillText(def.label, x1 + padX, padY);
            }
          }
        }

        ctx.restore();
      });
    }
  }

  class SessionHighlightPaneView {
    constructor(primitive) {
      this._primitive = primitive;
      this._renderer = new SessionHighlightRenderer(primitive);
    }

    renderer() {
      return this._renderer;
    }

    zOrder() {
      return "bottom";
    }
  }

  class SessionHighlightPrimitive {
    constructor(options) {
      const opts = options || {};
      this._enabled = opts.enabled !== false;
      this._timeframeAllowed = true;
      this._theme = opts.theme || "light";
      this._opacity = typeof opts.opacity === "number" ? opts.opacity : 0.085;
      this._visibility = Object.assign(
        { asia: true, london: true, ny: true },
        opts.visibility || {}
      );
      this._blocks = { asia: [], london: [], ny: [] };
      this._chart = null;
      this._series = null;
      this._requestUpdate = null;
      this._paneView = new SessionHighlightPaneView(this);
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

    updateAllViews() {
      // Renderer reads live state from this primitive
    }

    paneViews() {
      return [this._paneView];
    }

    setBarsUtc(utcSecondsArray, timeframe) {
      this._timeframeAllowed = timeframe !== "H4" && timeframe !== "D1";
      this._blocks = this._timeframeAllowed
        ? buildSessionBlocks(utcSecondsArray)
        : { asia: [], london: [], ny: [] };
      this._lastBarUtc =
        utcSecondsArray && utcSecondsArray.length > 0
          ? utcSecondsArray[utcSecondsArray.length - 1]
          : null;
      this.triggerRedraw();
    }

    /**
     * O(1) incremental update when a new candle opens during Bar Replay Play mode.
     */
    appendBarUtc(utcSec, barIndex) {
      if (!this._timeframeAllowed) return;
      const dayNum = Math.floor(utcSec / 86400);
      const secOfDay = utcSec - dayNum * 86400;
      const prevDayNum =
        this._lastBarUtc !== null ? Math.floor(this._lastBarUtc / 86400) : -1;

      for (let s = 0; s < SESSION_DEFS.length; s++) {
        const def = SESSION_DEFS[s];
        const inSession =
          secOfDay >= def.startHour * 3600 && secOfDay < def.endHour * 3600;
        if (!inSession) continue;

        const blocks = this._blocks[def.id];
        const lastBlk = blocks.length > 0 ? blocks[blocks.length - 1] : null;
        if (lastBlk && lastBlk.endIdx === barIndex - 1 && dayNum === prevDayNum) {
          lastBlk.endIdx = barIndex;
        } else {
          blocks.push({ startIdx: barIndex, endIdx: barIndex });
        }
      }
      this._lastBarUtc = utcSec;
      this.triggerRedraw();
    }

    setConfig(cfg) {
      if (typeof cfg.enabled === "boolean") this._enabled = cfg.enabled;
      if (typeof cfg.theme === "string") this._theme = cfg.theme;
      if (typeof cfg.opacity === "number") this._opacity = cfg.opacity;
      if (cfg.visibility) {
        this._visibility = Object.assign({}, this._visibility, cfg.visibility);
      }
      this.triggerRedraw();
    }

    isEffectivelyVisible() {
      return this._enabled && this._timeframeAllowed;
    }

    triggerRedraw() {
      if (this._requestUpdate) {
        this._requestUpdate();
      }
    }
  }

  /**
   * Helper: Determine active session label(s) for a given UTC Unix timestamp.
   */
  function getSessionsAtUtc(utcSec) {
    const dayNum = Math.floor(utcSec / 86400);
    const hour = (utcSec - dayNum * 86400) / 3600;
    const names = [];
    for (let i = 0; i < SESSION_DEFS.length; i++) {
      const def = SESSION_DEFS[i];
      if (hour >= def.startHour && hour < def.endHour) {
        names.push(def.label);
      }
    }
    return names;
  }

  global.GoldSessionHighlight = {
    SessionHighlightPrimitive,
    getSessionsAtUtc,
    SESSION_DEFS,
  };
})(window);
