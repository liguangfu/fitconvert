/*!
 * sportfitfile.com — activity viewer
 * Shows the route, sensor channels, laps and message layout of a FIT file.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="viewer"]');
  if (!bench) return;

  var bodyNode = document.getElementById('viewer-body');
  var mapHost = document.getElementById('viewer-map');
  var chartsHost = document.getElementById('viewer-charts');
  var lapsBody = document.getElementById('viewer-laps-body');
  var messagesBody = document.getElementById('viewer-messages-body');
  var exportSelect = document.getElementById('viewer-export');

  var CHANNELS = [
    { key: 'ele', label: 'Altitude', unit: 'm', color: '#4a6fa5' },
    { key: 'hr', label: 'Heart rate', unit: 'bpm', color: '#c2410c' },
    { key: 'power', label: 'Power', unit: 'W', color: '#0d7a6f' },
    { key: 'speed', label: 'Speed', unit: 'km/h', color: '#8a5a9b', scale: 3.6 },
    { key: 'cad', label: 'Cadence', unit: 'rpm', color: '#7a7a2f' }
  ];

  var charts = [];
  var entry = null;

  function destroyCharts() {
    charts.forEach(function (chart) { chart.destroy(); });
    charts = [];
  }

  function renderCharts(activity) {
    destroyCharts();
    chartsHost.innerHTML = '';
    var start = activity.startTime;

    CHANNELS.forEach(function (channel) {
      var data = [];
      activity.points.forEach(function (point) {
        var value = point[channel.key];
        if (value === null || value === undefined || isNaN(value)) return;
        if (point.time === null || point.time === undefined) return;
        data.push({
          x: point.time - start,
          y: channel.scale ? value * channel.scale : value
        });
      });
      if (data.length < 2) return;

      var box = document.createElement('div');
      box.className = 'chart-box';

      var head = document.createElement('div');
      head.className = 'chart-head';
      var title = document.createElement('div');
      title.className = 'chart-title';
      title.textContent = channel.label + ' (' + channel.unit + ')';
      head.appendChild(title);
      box.appendChild(head);

      var canvas = document.createElement('canvas');
      canvas.className = 'chart-canvas';
      box.appendChild(canvas);
      chartsHost.appendChild(box);

      charts.push(window.Charts.create(canvas, {
        series: [{ name: channel.label, data: data, color: channel.color }],
        xFormat: function (value) { return UI.formatDuration(value); },
        yFormat: function (value) { return String(Math.round(value)); }
      }));
    });

    if (!charts.length) {
      var note = document.createElement('p');
      note.className = 'muted small';
      note.textContent = 'This file has no sensor channels to chart.';
      chartsHost.appendChild(note);
    }
  }

  function renderLaps(model, activity) {
    lapsBody.innerHTML = '';
    var laps = Fit.getRecords(model, Fit.MESG.lap);
    if (!laps.length) {
      var row = document.createElement('tr');
      var cell = document.createElement('td');
      cell.colSpan = 5;
      cell.className = 'muted';
      cell.textContent = 'No lap messages in this file.';
      row.appendChild(cell);
      lapsBody.appendChild(row);
      return;
    }

    laps.forEach(function (lap, index) {
      var startTs = Fit.getValue(lap, 2);
      var elapsed = Fit.getValue(lap, 7);
      var distance = Fit.getValue(lap, 9);
      var avgHr = Fit.getValue(lap, 15);
      var avgPower = Fit.getValue(lap, 19);

      var tr = document.createElement('tr');
      [
        String(index + 1),
        startTs !== null ? UI.formatDateTime(Fit.fitToDate(startTs)) : '—',
        elapsed !== null ? UI.formatDuration(elapsed / 1000) : '—',
        distance !== null ? UI.formatDistance(distance / 100) : '—',
        avgHr !== null ? String(avgHr) : '—',
        avgPower !== null ? String(avgPower) : '—'
      ].forEach(function (value, column) {
        var td = document.createElement('td');
        if (column >= 2) td.className = 'num';
        td.textContent = value;
        tr.appendChild(td);
      });
      lapsBody.appendChild(tr);
    });
  }

  function renderMessages(model, profile) {
    messagesBody.innerHTML = '';
    var counts = {};
    var fields = {};
    model.records.forEach(function (record) {
      counts[record.globalNum] = (counts[record.globalNum] || 0) + 1;
      fields[record.globalNum] = Math.max(fields[record.globalNum] || 0, record.fields.length);
    });

    Object.keys(counts)
      .map(Number)
      .sort(function (a, b) { return a - b; })
      .forEach(function (num) {
        var tr = document.createElement('tr');
        var nameCell = document.createElement('td');
        nameCell.textContent = ToolKit.messageName(profile, num);
        var numCell = document.createElement('td');
        numCell.className = 'num';
        numCell.textContent = String(num);
        var countCell = document.createElement('td');
        countCell.className = 'num';
        countCell.textContent = UI.formatNumber(counts[num]);
        var fieldCell = document.createElement('td');
        fieldCell.className = 'num';
        fieldCell.textContent = String(fields[num]);
        tr.appendChild(nameCell);
        tr.appendChild(numCell);
        tr.appendChild(countCell);
        tr.appendChild(fieldCell);
        messagesBody.appendChild(tr);
      });
  }

  var benchApi = ToolKit.setup({
    accept: 'fit,gpx,tcx',
    onLoad: function (entries) {
      entry = entries[0] && !entries[0].error ? entries[0] : null;
      UI.clear(benchApi.resultNode);
      destroyCharts();

      if (!entry) {
        UI.show(bodyNode, false);
        benchApi.enable(false);
        return;
      }

      ToolKit.renderSummary(benchApi.summaryNode, entry);
      UI.show(bodyNode, true);

      var activity = entry.activity;
      if (window.MapView && mapHost) {
        window.MapView.create(mapHost, { points: activity.points });
      }
      renderCharts(activity);

      if (entry.model) {
        ToolKit.loadProfile().then(function (profile) {
          renderLaps(entry.model, activity);
          renderMessages(entry.model, profile);
        }).catch(function () {
          renderLaps(entry.model, activity);
          renderMessages(entry.model, null);
        });
      } else {
        lapsBody.innerHTML = '';
        var row = document.createElement('tr');
        var cell = document.createElement('td');
        cell.colSpan = 6;
        cell.className = 'muted';
        cell.textContent = 'Lap messages are only available in FIT files.';
        row.appendChild(cell);
        lapsBody.appendChild(row);

        messagesBody.innerHTML = '';
        var row2 = document.createElement('tr');
        var cell2 = document.createElement('td');
        cell2.colSpan = 4;
        cell2.className = 'muted';
        cell2.textContent = 'This format does not store FIT messages.';
        row2.appendChild(cell2);
        messagesBody.appendChild(row2);
      }

      if (exportSelect) UI.show(exportSelect.closest('.field') || exportSelect, true);
    },
    onReset: function () {
      entry = null;
      destroyCharts();
      UI.show(bodyNode, false);
      if (mapHost) mapHost.innerHTML = '';
    }
  });

  if (exportSelect) {
    exportSelect.addEventListener('change', function () {
      if (!entry || !exportSelect.value) return;
      var format = exportSelect.value;
      var baseName = UI.baseName(entry.name);
      var result = window.Formats.writeActivity(entry.activity, format);
      var filename = baseName + '.' + result.ext;
      if (result.bytes) UI.download(result.bytes, filename, result.mime);
      else UI.download(result.text, filename, result.mime);
      exportSelect.value = '';
    });
  }
})();
