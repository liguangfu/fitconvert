/*!
 * sportfitfile.com — route map
 *
 * Uses Tencent Maps GL JS when a key is configured, and falls back to a
 * self-drawn canvas plot of the track when it is not. The fallback needs no
 * network access at all, so every tool keeps working offline.
 *
 * Coordinate handling: activity files store WGS-84. Tencent Maps expects
 * GCJ-02 inside mainland China, so tracks are converted before display.
 */
(function (root) {
  'use strict';

  var MapView = {};

  var KEY_PLACEHOLDER = 'Please apply for your own key at the Tencent Location Service open platform and replace this placeholder';

  MapView.placeholder = KEY_PLACEHOLDER;

  function configuredKey() {
    var key = root.SPORTFITFILE_MAP_KEY;
    if (!key || key === KEY_PLACEHOLDER) return null;
    return key;
  }

  MapView.hasBasemap = function () {
    return Boolean(configuredKey());
  };

  /* ------------------------------------------------------------------ *
   * WGS-84 -> GCJ-02 (only meaningful inside mainland China)
   * ------------------------------------------------------------------ */

  var KRASOVSKY_A = 6378245.0;
  var KRASOVSKY_EE = 0.00669342162296594323;

  function outOfChina(lat, lon) {
    return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }

  function transformLat(x, y) {
    var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
    ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
    return ret;
  }

  function transformLon(x, y) {
    var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
    ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
    return ret;
  }

  MapView.wgs84ToGcj02 = function (lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var dLat = transformLat(lon - 105.0, lat - 35.0);
    var dLon = transformLon(lon - 105.0, lat - 35.0);
    var radLat = (lat / 180.0) * Math.PI;
    var magic = Math.sin(radLat);
    magic = 1 - KRASOVSKY_EE * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / (((KRASOVSKY_A * (1 - KRASOVSKY_EE)) / (magic * sqrtMagic)) * Math.PI);
    dLon = (dLon * 180.0) / (KRASOVSKY_A / sqrtMagic * Math.cos(radLat) * Math.PI);
    return { lat: lat + dLat, lon: lon + dLon };
  };

  /* ------------------------------------------------------------------ *
   * Geometry helpers
   * ------------------------------------------------------------------ */

  function boundsOf(points) {
    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    points.forEach(function (p) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    });
    return { minLat: minLat, maxLat: maxLat, minLon: minLon, maxLon: maxLon };
  }

  function usable(points) {
    return (points || []).filter(function (p) {
      return p && typeof p.lat === 'number' && typeof p.lon === 'number' && !isNaN(p.lat) && !isNaN(p.lon);
    });
  }

  function markerIcon(color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">' +
      '<circle cx="9" cy="9" r="6" fill="' + color + '" stroke="#ffffff" stroke-width="2.5"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  /* ------------------------------------------------------------------ *
   * Canvas fallback
   * ------------------------------------------------------------------ */

  function drawCanvas(container, points, options) {
    var opts = options || {};
    var canvas = document.createElement('canvas');
    canvas.className = 'map-canvas';
    container.innerHTML = '';
    container.appendChild(canvas);

    var note = document.createElement('div');
    note.className = 'map-note';
    note.textContent = opts.note ||
      'Route outline, drawn from the positions in your file.';
    container.appendChild(note);

    function render() {
      var ratio = window.devicePixelRatio || 1;
      var rect = canvas.getBoundingClientRect();
      var width = Math.max(240, rect.width || 600);
      var height = Math.max(200, rect.height || 380);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      var ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);

      var b = boundsOf(points);
      var pad = 28;
      var latSpan = Math.max(b.maxLat - b.minLat, 1e-6);
      var lonSpan = Math.max(b.maxLon - b.minLon, 1e-6);
      var scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
      var offsetX = (width - lonSpan * scale) / 2;
      var offsetY = (height - latSpan * scale) / 2;

      function px(p) {
        return {
          x: offsetX + (p.lon - b.minLon) * scale,
          y: height - (offsetY + (p.lat - b.minLat) * scale)
        };
      }

      /* Grid */
      ctx.strokeStyle = '#e5e3dc';
      ctx.lineWidth = 1;
      var steps = 4;
      for (var g = 1; g < steps; g++) {
        var gx = (width / steps) * g;
        var gy = (height / steps) * g;
        ctx.beginPath();
        ctx.moveTo(Math.round(gx) + 0.5, 0);
        ctx.lineTo(Math.round(gx) + 0.5, height);
        ctx.moveTo(0, Math.round(gy) + 0.5);
        ctx.lineTo(width, Math.round(gy) + 0.5);
        ctx.stroke();
      }

      /* Track */
      ctx.strokeStyle = '#0d7a6f';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (var i = 0; i < points.length; i++) {
        var position = px(points[i]);
        if (i === 0) ctx.moveTo(position.x, position.y);
        else ctx.lineTo(position.x, position.y);
      }
      ctx.stroke();

      /* Start and finish */
      var first = px(points[0]);
      var last = px(points[points.length - 1]);
      [[first, '#0d7a6f'], [last, '#c2410c']].forEach(function (entry) {
        ctx.fillStyle = entry[1];
        ctx.beginPath();
        ctx.arc(entry[0].x, entry[0].y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }

    render();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(render).observe(canvas);
    } else {
      window.addEventListener('resize', render);
    }

    return { type: 'canvas', redraw: render };
  }

  /* ------------------------------------------------------------------ *
   * Tencent Maps
   * ------------------------------------------------------------------ */

  var sdkPromise = null;

  function loadSdk(key) {
    if (root.TMap) return Promise.resolve();
    if (sdkPromise) return sdkPromise;
    sdkPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://map.qq.com/api/gljs?v=1.exp&key=' + encodeURIComponent(key);
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error('Could not load the Tencent Maps SDK')); };
      document.head.appendChild(script);
    });
    return sdkPromise;
  }

  function drawTencent(container, points, options) {
    var opts = options || {};
    var TMap = root.TMap;
    container.innerHTML = '';
    var canvas = document.createElement('div');
    canvas.className = 'map-canvas';
    container.appendChild(canvas);

    var converted = points.map(function (p) { return MapView.wgs84ToGcj02(p.lat, p.lon); });
    var b = boundsOf(converted);
    var center = new TMap.LatLng((b.minLat + b.maxLat) / 2, (b.minLon + b.maxLon) / 2);

    var map = new TMap.Map(canvas, { center: center, zoom: 13 });

    var paths = converted.map(function (p) { return new TMap.LatLng(p.lat, p.lon); });

    new TMap.MultiPolyline({
      map: map,
      styles: {
        track: new TMap.PolylineStyle({
          color: '#0d7a6f',
          width: 4,
          lineCap: 'round',
          lineJoin: 'round'
        })
      },
      geometries: [{ id: 'track', styleId: 'track', paths: [paths] }]
    });

    var startPoint = converted[0];
    var endPoint = converted[converted.length - 1];
    new TMap.MultiMarker({
      map: map,
      styles: {
        start: new TMap.MarkerStyle({ width: 18, height: 18, anchor: { x: 9, y: 9 }, src: markerIcon('#0d7a6f') }),
        end: new TMap.MarkerStyle({ width: 18, height: 18, anchor: { x: 9, y: 9 }, src: markerIcon('#c2410c') })
      },
      geometries: [
        { id: 'start', styleId: 'start', position: new TMap.LatLng(startPoint.lat, startPoint.lon) },
        { id: 'end', styleId: 'end', position: new TMap.LatLng(endPoint.lat, endPoint.lon) }
      ]
    });

    if (converted.length > 1) {
      var bounds = new TMap.LatLngBounds(
        new TMap.LatLng(b.minLat, b.minLon),
        new TMap.LatLng(b.maxLat, b.maxLon)
      );
      map.fitBounds(bounds, { padding: 40 });
    }

    if (opts.note !== false) {
      var note = document.createElement('div');
      note.className = 'map-note';
      note.textContent = opts.note || 'Map data © Tencent Maps. Your track never leaves this browser.';
      container.appendChild(note);
    }

    return { type: 'tencent', map: map };
  }

  /* ------------------------------------------------------------------ *
   * Public entry point
   * ------------------------------------------------------------------ */

  /**
   * Renders a route into `container`.
   * Resolves with { type: 'tencent' | 'canvas' }.
   */
  MapView.create = function (container, options) {
    var opts = options || {};
    var points = usable(opts.points);
    if (!points.length) {
      container.innerHTML = '';
      var empty = document.createElement('div');
      empty.className = 'map-note';
      empty.textContent = 'This file has no GPS positions to draw.';
      container.appendChild(empty);
      return Promise.resolve({ type: 'empty' });
    }

    var key = configuredKey();
    if (!key || opts.forceCanvas) {
      return Promise.resolve(drawCanvas(container, points, opts));
    }

    return loadSdk(key)
      .then(function () { return drawTencent(container, points, opts); })
      .catch(function () { return drawCanvas(container, points, opts); });
  };

  root.MapView = MapView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
