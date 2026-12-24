/*!
 * sportfitfile.com — shared UI helpers
 * Drop zones, file reading, downloads, toasts and formatting.
 * Every tool page loads this file; nothing here touches the network.
 */
(function (root) {
  'use strict';

  var UI = {};

  /* ------------------------------------------------------------------ *
   * DOM helpers
   * ------------------------------------------------------------------ */

  UI.$ = function (selector, scope) {
    return (scope || document).querySelector(selector);
  };

  UI.$$ = function (selector, scope) {
    return Array.prototype.slice.call((scope || document).querySelectorAll(selector));
  };

  UI.el = function (tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else if (key.indexOf('on') === 0 && typeof value === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === 'dataset') {
          Object.keys(value).forEach(function (d) { node.dataset[d] = value[d]; });
        } else {
          node.setAttribute(key, value === true ? '' : value);
        }
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  };

  UI.clear = function (node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  };

  UI.escapeHtml = function (value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  UI.show = function (node, visible) {
    if (!node) return;
    if (visible) node.removeAttribute('hidden');
    else node.setAttribute('hidden', '');
  };

  /* ------------------------------------------------------------------ *
   * Formatting
   * ------------------------------------------------------------------ */

  UI.formatBytes = function (bytes) {
    if (bytes === null || bytes === undefined) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  };

  UI.formatDuration = function (seconds) {
    if (seconds === null || seconds === undefined || isNaN(seconds)) return '—';
    var total = Math.max(0, Math.round(seconds));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) return h + ':' + pad(m) + ':' + pad(s);
    return m + ':' + pad(s);
  };

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  UI.formatDistance = function (meters, unit) {
    if (meters === null || meters === undefined || isNaN(meters)) return '—';
    if (unit === 'mi') return (meters / 1609.344).toFixed(2) + ' mi';
    if (meters >= 1000) return (meters / 1000).toFixed(2) + ' km';
    return Math.round(meters) + ' m';
  };

  UI.formatSpeed = function (metersPerSecond, unit) {
    if (metersPerSecond === null || metersPerSecond === undefined || isNaN(metersPerSecond)) return '—';
    if (unit === 'mph') return (metersPerSecond * 2.23694).toFixed(1) + ' mph';
    return (metersPerSecond * 3.6).toFixed(1) + ' km/h';
  };

  UI.formatPace = function (metersPerSecond, unit) {
    if (!metersPerSecond || isNaN(metersPerSecond) || metersPerSecond <= 0) return '—';
    var secondsPerKm = 1000 / metersPerSecond;
    if (unit === 'mi') secondsPerKm = 1609.344 / metersPerSecond;
    var total = Math.round(secondsPerKm);
    return Math.floor(total / 60) + ':' + pad(total % 60) + (unit === 'mi' ? ' /mi' : ' /km');
  };

  UI.formatElevation = function (meters, unit) {
    if (meters === null || meters === undefined || isNaN(meters)) return '—';
    if (unit === 'ft') return Math.round(meters * 3.28084) + ' ft';
    return Math.round(meters) + ' m';
  };

  /**
   * The site is English regardless of the visitor's browser language, so every
   * number and date is formatted against a fixed locale.
   */
  var LOCALE = 'en-GB';

  /** "UTC+2", "UTC-5:30", "UTC" */
  UI.formatOffset = function (offsetSeconds) {
    if (typeof offsetSeconds !== 'number' || isNaN(offsetSeconds)) return 'UTC';
    if (offsetSeconds === 0) return 'UTC';
    var sign = offsetSeconds < 0 ? '-' : '+';
    var abs = Math.abs(offsetSeconds);
    var hours = Math.floor(abs / 3600);
    var minutes = Math.round((abs % 3600) / 60);
    return 'UTC' + sign + hours + (minutes ? ':' + pad(minutes) : '');
  };

  /**
   * Formats a timestamp in the timezone the activity was recorded in.
   *
   * FIT stores timestamps as UTC, so rendering them in the visitor's own
   * timezone would move an activity recorded abroad to a different clock time.
   * Pass the offset from `Fit.timeZoneOffset` to show the time as it was
   * recorded; without it the value is shown as UTC and labelled.
   */
  UI.formatDateTime = function (date, offsetSeconds) {
    if (!date) return '—';
    try {
      var offset = typeof offsetSeconds === 'number' && !isNaN(offsetSeconds) ? offsetSeconds : null;
      var shifted = offset === null ? date : new Date(date.getTime() + offset * 1000);
      var text = shifted.toLocaleString(LOCALE, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
        hour12: false,
        timeZone: 'UTC'
      });
      return text + ' ' + UI.formatOffset(offset);
    } catch (e) {
      return date.toISOString();
    }
  };

  /** Value for an `<input type="datetime-local">`, in the recorded timezone. */
  UI.toDateTimeLocalValue = function (date, offsetSeconds) {
    if (!date) return '';
    var offset = typeof offsetSeconds === 'number' && !isNaN(offsetSeconds) ? offsetSeconds : 0;
    var shifted = new Date(date.getTime() + offset * 1000);
    return shifted.getUTCFullYear() + '-' + pad(shifted.getUTCMonth() + 1) + '-' + pad(shifted.getUTCDate()) +
      'T' + pad(shifted.getUTCHours()) + ':' + pad(shifted.getUTCMinutes());
  };

  /**
   * Reads a `datetime-local` value as wall-clock time in the recorded timezone
   * and returns the equivalent UTC epoch milliseconds.
   */
  UI.fromDateTimeLocalValue = function (value, offsetSeconds) {
    if (!value) return null;
    var match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
    if (!match) return null;
    var offset = typeof offsetSeconds === 'number' && !isNaN(offsetSeconds) ? offsetSeconds : 0;
    var asUtc = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
    return asUtc - offset * 1000;
  };

  UI.formatNumber = function (value, digits) {
    if (value === null || value === undefined || isNaN(value)) return '—';
    return Number(value).toLocaleString(LOCALE, {
      maximumFractionDigits: digits === undefined ? 0 : digits
    });
  };

  /* ------------------------------------------------------------------ *
   * File reading and writing
   * ------------------------------------------------------------------ */

  UI.readFile = function (file, asText) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read ' + file.name)); };
      reader.onload = function () { resolve(reader.result); };
      if (asText) reader.readAsText(file);
      else reader.readAsArrayBuffer(file);
    });
  };

  UI.download = function (content, filename, mime) {
    var blob;
    if (content instanceof Blob) {
      blob = content;
    } else if (typeof content === 'string') {
      blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    } else {
      blob = new Blob([content], { type: mime || 'application/octet-stream' });
    }
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  };

  UI.baseName = function (filename) {
    return String(filename || 'activity').replace(/\.[^.]+$/, '');
  };

  UI.extension = function (filename) {
    var parts = String(filename || '').toLowerCase().split('.');
    return parts.length > 1 ? parts.pop() : '';
  };

  /* ------------------------------------------------------------------ *
   * Drop zone
   * ------------------------------------------------------------------ */

  /**
   * Wires a drop zone + hidden file input.
   * options: { accept: 'fit,gpx,tcx', multiple: false, onFiles: fn(files) }
   */
  UI.createDropzone = function (zone, input, options) {
    var opts = options || {};
    var accept = (opts.accept || '').split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);

    function pick(files) {
      var list = Array.prototype.slice.call(files || []);
      if (accept.length) {
        var rejected = [];
        list = list.filter(function (file) {
          var ext = UI.extension(file.name);
          var ok = accept.indexOf(ext) !== -1;
          if (!ok) rejected.push(file.name);
          return ok;
        });
        if (rejected.length) {
          UI.toast('Unsupported file type: ' + rejected.join(', '), 'error');
        }
      }
      if (!list.length) return;
      if (!opts.multiple) list = [list[0]];
      opts.onFiles(list);
    }

    zone.addEventListener('click', function () {
      if (zone.classList.contains('is-disabled')) return;
      input.click();
    });
    zone.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', function () {
      pick(input.files);
      input.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.remove('is-dragover');
      });
    });
    zone.addEventListener('drop', function (event) {
      if (zone.classList.contains('is-disabled')) return;
      pick(event.dataTransfer.files);
    });

    return { pick: pick };
  };

  /* ------------------------------------------------------------------ *
   * File list rendering
   * ------------------------------------------------------------------ */

  UI.renderFileList = function (list, files, options) {
    var opts = options || {};
    UI.clear(list);
    files.forEach(function (file, index) {
      var item = UI.el('li', {
        class: 'file-item' + (file.error ? ' is-error' : '') + (file.done ? ' is-done' : '')
      });
      item.appendChild(UI.el('span', { class: 'file-name', text: file.name }));
      var meta = file.error ? file.error : (file.meta || UI.formatBytes(file.size));
      item.appendChild(UI.el('span', { class: 'file-meta', text: meta }));
      if (opts.onRemove) {
        item.appendChild(UI.el('button', {
          class: 'file-remove',
          type: 'button',
          'aria-label': 'Remove ' + file.name,
          text: '×',
          onClick: function () { opts.onRemove(index); }
        }));
      }
      list.appendChild(item);
    });
  };

  /* ------------------------------------------------------------------ *
   * Toast
   * ------------------------------------------------------------------ */

  function toastStack() {
    var stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = UI.el('div', { class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(stack);
    }
    return stack;
  }

  UI.toast = function (message, type) {
    var stack = toastStack();
    var node = UI.el('div', {
      class: 'toast' + (type ? ' is-' + type : ''),
      text: message
    });
    stack.appendChild(node);
    setTimeout(function () {
      node.style.opacity = '0';
      node.style.transition = 'opacity 0.2s ease';
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 220);
    }, 4200);
  };

  /* ------------------------------------------------------------------ *
   * Lazy script loading
   * ------------------------------------------------------------------ */

  var loaded = {};

  UI.loadScript = function (src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(script);
    });
    return loaded[src];
  };

  /* ------------------------------------------------------------------ *
   * Navigation and tabs
   * ------------------------------------------------------------------ */

  UI.initNav = function () {
    var toggle = document.querySelector('.nav-toggle');
    var nav = document.querySelector('.site-nav');
    if (!toggle || !nav) return;
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  };

  UI.initTabs = function (root) {
    var scope = root || document;
    UI.$$('[role="tablist"]', scope).forEach(function (list) {
      var tabs = UI.$$('[role="tab"]', list);
      tabs.forEach(function (tab) {
        tab.addEventListener('click', function () {
          tabs.forEach(function (other) {
            var selected = other === tab;
            other.setAttribute('aria-selected', selected ? 'true' : 'false');
            var panelId = other.getAttribute('aria-controls');
            var panel = panelId ? document.getElementById(panelId) : null;
            if (panel) UI.show(panel, selected);
          });
        });
      });
    });
  };

  /* ------------------------------------------------------------------ *
   * Result panels
   * ------------------------------------------------------------------ */

  UI.renderAlert = function (node, options) {
    var opts = options || {};
    UI.clear(node);
    var alert = UI.el('div', { class: 'alert' + (opts.type ? ' alert-' + opts.type : '') });
    if (opts.title) alert.appendChild(UI.el('h3', { text: opts.title }));
    (opts.messages || []).forEach(function (message) {
      alert.appendChild(UI.el('p', { text: message }));
    });
    if (opts.items && opts.items.length) {
      var ul = UI.el('ul');
      opts.items.forEach(function (item) { ul.appendChild(UI.el('li', { text: item })); });
      alert.appendChild(ul);
    }
    node.appendChild(alert);
    return alert;
  };

  UI.renderStats = function (node, stats) {
    UI.clear(node);
    var grid = UI.el('div', { class: 'stat-grid' });
    stats.forEach(function (stat) {
      var box = UI.el('div', { class: 'stat' });
      box.appendChild(UI.el('div', { class: 'stat-label', text: stat.label }));
      var value = UI.el('div', { class: 'stat-value' });
      value.appendChild(document.createTextNode(stat.value));
      if (stat.unit) value.appendChild(UI.el('span', { class: 'stat-unit', text: ' ' + stat.unit }));
      box.appendChild(value);
      grid.appendChild(box);
    });
    node.appendChild(grid);
    return grid;
  };

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  UI.init = function () {
    UI.initNav();
    UI.initTabs();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', UI.init);
  } else {
    UI.init();
  }

  root.UI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
