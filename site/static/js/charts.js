/*!
 * sportfitfile.com — dependency-free canvas charts
 * Line series with a hover read-out and optional drag-to-select range.
 */
(function (root) {
  'use strict';

  var Charts = {};

  var PALETTE = ['#0d7a6f', '#c2410c', '#4a6fa5', '#8a5a9b', '#7a7a2f', '#a03d4f'];

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return value && value.trim() ? value.trim() : fallback;
  }

  function niceStep(range, targetTicks) {
    if (range <= 0) return 1;
    var raw = range / targetTicks;
    var magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    var residual = raw / magnitude;
    var step;
    if (residual > 5) step = 10;
    else if (residual > 2) step = 5;
    else if (residual > 1) step = 2;
    else step = 1;
    return step * magnitude;
  }

  /**
   * options:
   *   series   [{ name, color?, data: [{x, y}] }]
   *   xFormat  fn(x) -> string
   *   yFormat  fn(y) -> string
   *   xLabel, yLabel
   *   onSelect fn(fromX, toX) when drag selection is enabled
   */
  Charts.create = function (canvas, options) {
    var opts = options || {};
    var state = {
      series: opts.series || [],
      selection: null,
      hoverX: null,
      dragStart: null
    };

    var ctx = canvas.getContext('2d');
    var tip = document.createElement('div');
    tip.className = 'chart-tip';
    var host = canvas.parentNode;
    if (host && getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.appendChild(tip);

    var pad = { left: 52, right: 14, top: 12, bottom: 26 };

    function bounds() {
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      state.series.forEach(function (series) {
        series.data.forEach(function (point) {
          if (point.x === null || point.x === undefined) return;
          if (point.x < minX) minX = point.x;
          if (point.x > maxX) maxX = point.x;
          if (point.y === null || point.y === undefined || isNaN(point.y)) return;
          if (point.y < minY) minY = point.y;
          if (point.y > maxY) maxY = point.y;
        });
      });
      if (!isFinite(minX)) { minX = 0; maxX = 1; }
      if (!isFinite(minY)) { minY = 0; maxY = 1; }
      if (maxX === minX) maxX = minX + 1;
      if (maxY === minY) { maxY = minY + 1; minY = minY - 1; }
      return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
    }

    function resize() {
      var ratio = window.devicePixelRatio || 1;
      var rect = canvas.getBoundingClientRect();
      var width = Math.max(200, rect.width || canvas.clientWidth || 600);
      var height = Math.max(120, rect.height || canvas.clientHeight || 200);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    }

    function xToPx(x, b, width) {
      return pad.left + ((x - b.minX) / (b.maxX - b.minX)) * (width - pad.left - pad.right);
    }

    function yToPx(y, b, height) {
      return height - pad.bottom - ((y - b.minY) / (b.maxY - b.minY)) * (height - pad.top - pad.bottom);
    }

    function draw() {
      var ratio = window.devicePixelRatio || 1;
      var width = canvas.width / ratio;
      var height = canvas.height / ratio;
      var b = bounds();

      ctx.clearRect(0, 0, width, height);

      var grid = cssVar('--border', '#e5e3dc');
      var textColor = cssVar('--text-subtle', '#8f8b81');

      /* Horizontal grid + y axis labels */
      var yStep = niceStep(b.maxY - b.minY, 4);
      var yStart = Math.ceil(b.minY / yStep) * yStep;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (var y = yStart; y <= b.maxY + yStep * 0.01; y += yStep) {
        var py = yToPx(y, b, height);
        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, Math.round(py) + 0.5);
        ctx.lineTo(width - pad.right, Math.round(py) + 0.5);
        ctx.stroke();
        ctx.fillStyle = textColor;
        ctx.fillText(formatY(y), pad.left - 8, py);
      }

      /* X axis labels */
      var xStep = niceStep(b.maxX - b.minX, 5);
      var xStart = Math.ceil(b.minX / xStep) * xStep;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (var x = xStart; x <= b.maxX + xStep * 0.01; x += xStep) {
        var px = xToPx(x, b, width);
        ctx.fillStyle = textColor;
        ctx.fillText(formatX(x), px, height - pad.bottom + 7);
      }

      /* Selection band */
      if (state.selection) {
        var sx1 = xToPx(state.selection.from, b, width);
        var sx2 = xToPx(state.selection.to, b, width);
        ctx.fillStyle = 'rgba(13, 122, 111, 0.12)';
        ctx.fillRect(Math.min(sx1, sx2), pad.top, Math.abs(sx2 - sx1), height - pad.top - pad.bottom);
        ctx.strokeStyle = 'rgba(13, 122, 111, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx1, pad.top); ctx.lineTo(sx1, height - pad.bottom);
        ctx.moveTo(sx2, pad.top); ctx.lineTo(sx2, height - pad.bottom);
        ctx.stroke();
      }

      /* Series */
      state.series.forEach(function (series, index) {
        var color = series.color || PALETTE[index % PALETTE.length];
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        var started = false;
        for (var i = 0; i < series.data.length; i++) {
          var point = series.data[i];
          if (point.y === null || point.y === undefined || isNaN(point.y)) {
            started = false;
            continue;
          }
          var px = xToPx(point.x, b, width);
          var py = yToPx(point.y, b, height);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
      });

      /* Hover marker */
      if (state.hoverX !== null) {
        var hx = xToPx(state.hoverX, b, width);
        ctx.strokeStyle = cssVar('--border-strong', '#d3d0c7');
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(hx) + 0.5, pad.top);
        ctx.lineTo(Math.round(hx) + 0.5, height - pad.bottom);
        ctx.stroke();

        state.series.forEach(function (series, index) {
          var point = nearest(series.data, state.hoverX);
          if (!point || point.y === null || point.y === undefined) return;
          ctx.fillStyle = series.color || PALETTE[index % PALETTE.length];
          ctx.beginPath();
          ctx.arc(xToPx(point.x, b, width), yToPx(point.y, b, height), 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    function nearest(data, x) {
      var best = null;
      var bestDistance = Infinity;
      for (var i = 0; i < data.length; i++) {
        var d = Math.abs(data[i].x - x);
        if (d < bestDistance) { bestDistance = d; best = data[i]; }
      }
      return best;
    }

    function formatX(value) {
      return opts.xFormat ? opts.xFormat(value) : String(Math.round(value));
    }

    function formatY(value) {
      return opts.yFormat ? opts.yFormat(value) : String(Math.round(value * 100) / 100);
    }

    function pointerX(event) {
      var rect = canvas.getBoundingClientRect();
      var clientX = event.touches ? event.touches[0].clientX : event.clientX;
      return clientX - rect.left;
    }

    function pxToX(px) {
      var ratio = window.devicePixelRatio || 1;
      var width = canvas.width / ratio;
      var b = bounds();
      var ratioX = (px - pad.left) / (width - pad.left - pad.right);
      return b.minX + ratioX * (b.maxX - b.minX);
    }

    function showTip(event) {
      var rect = canvas.getBoundingClientRect();
      var px = pointerX(event);
      var x = pxToX(px);
      state.hoverX = x;

      var lines = [];
      state.series.forEach(function (series) {
        var point = nearest(series.data, x);
        if (!point || point.y === null || point.y === undefined || isNaN(point.y)) return;
        lines.push({ name: series.name, value: formatY(point.y) });
      });

      if (lines.length) {
        tip.innerHTML = '';
        var head = document.createElement('div');
        head.className = 'muted';
        head.textContent = formatX(x);
        tip.appendChild(head);
        lines.forEach(function (line) {
          var row = document.createElement('div');
          row.textContent = line.name + ': ' + line.value;
          tip.appendChild(row);
        });
        tip.classList.add('is-visible');
        var left = Math.min(rect.width - tip.offsetWidth - 8, Math.max(8, px + 12));
        tip.style.left = left + 'px';
        tip.style.top = '10px';
      } else {
        tip.classList.remove('is-visible');
      }
      draw();
    }

    canvas.addEventListener('mousemove', function (event) {
      if (state.dragStart !== null) {
        var current = pxToX(pointerX(event));
        state.selection = { from: Math.min(state.dragStart, current), to: Math.max(state.dragStart, current) };
        draw();
        return;
      }
      showTip(event);
    });

    canvas.addEventListener('mouseleave', function () {
      state.hoverX = null;
      tip.classList.remove('is-visible');
      draw();
    });

    if (opts.onSelect) {
      canvas.addEventListener('mousedown', function (event) {
        state.dragStart = pxToX(pointerX(event));
        state.selection = { from: state.dragStart, to: state.dragStart };
      });
      window.addEventListener('mouseup', function () {
        if (state.dragStart === null) return;
        var selection = state.selection;
        state.dragStart = null;
        if (selection && Math.abs(selection.to - selection.from) > 0) {
          opts.onSelect(selection.from, selection.to);
        }
      });
    }

    var observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    resize();

    return {
      update: function (series) {
        state.series = series;
        state.selection = null;
        state.hoverX = null;
        draw();
      },
      setSelection: function (selection) {
        state.selection = selection;
        draw();
      },
      getSelection: function () { return state.selection; },
      redraw: draw,
      destroy: function () {
        if (observer) observer.disconnect();
        else window.removeEventListener('resize', resize);
        if (tip.parentNode) tip.parentNode.removeChild(tip);
      }
    };
  };

  /** Build a legend element for a chart. */
  Charts.legend = function (series) {
    var wrap = document.createElement('div');
    wrap.className = 'chart-legend';
    series.forEach(function (item, index) {
      var entry = document.createElement('span');
      var swatch = document.createElement('span');
      swatch.className = 'chart-swatch';
      swatch.style.background = item.color || PALETTE[index % PALETTE.length];
      entry.appendChild(swatch);
      entry.appendChild(document.createTextNode(item.name));
      wrap.appendChild(entry);
    });
    return wrap;
  };

  Charts.PALETTE = PALETTE;
  root.Charts = Charts;
})(typeof globalThis !== 'undefined' ? globalThis : this);
