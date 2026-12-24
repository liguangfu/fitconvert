/*!
 * sportfitfile.com — activity trimmer
 * Crops the start and end of a recording and rebuilds the session totals.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var Formats = window.Formats;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="trim"]');
  if (!bench) return;

  var startInput = document.getElementById('trim-start');
  var endInput = document.getElementById('trim-end');
  var chartHost = document.getElementById('trim-chart');
  var previewNode = document.getElementById('trim-preview');
  var mapHost = document.getElementById('trim-map');

  var entry = null;
  var chart = null;
  var range = { from: 0, to: 0 };

  function buildSeries(activity, start) {
    var elevation = [];
    var speed = [];
    activity.points.forEach(function (point) {
      if (point.time === null || point.time === undefined) return;
      var x = point.time - start;
      if (point.ele !== null && point.ele !== undefined) elevation.push({ x: x, y: point.ele });
      if (point.speed !== null && point.speed !== undefined) speed.push({ x: x, y: point.speed * 3.6 });
    });
    return [
      { name: 'Altitude (m)', data: elevation },
      { name: 'Speed (km/h)', data: speed }
    ];
  }

  function updatePreview() {
    if (!entry || !previewNode) return;
    var kept = entry.activity.points.filter(function (point) {
      if (point.time === null || point.time === undefined) return false;
      var x = point.time - entry.activity.startTime;
      return x >= range.from && x <= range.to;
    });
    var duration = Math.max(0, range.to - range.from);
    var distance = kept.length ? kept[kept.length - 1].distance - kept[0].distance : 0;

    UI.renderStats(previewNode, [
      { label: 'Kept points', value: UI.formatNumber(kept.length) },
      { label: 'New duration', value: UI.formatDuration(duration) },
      { label: 'New distance', value: UI.formatDistance(Math.max(0, distance)) }
    ]);
  }

  function syncInputs() {
    startInput.value = Math.round(range.from);
    endInput.value = Math.round(range.to);
    if (chart) chart.setSelection({ from: range.from, to: range.to });
    updatePreview();
  }

  var benchApi = ToolKit.setup({
    accept: 'fit',
    onLoad: function (entries) {
      entry = entries[0] && !entries[0].error ? entries[0] : null;
      UI.clear(benchApi.resultNode);
      if (!entry) {
        benchApi.enable(false);
        return;
      }

      ToolKit.renderSummary(benchApi.summaryNode, entry);
      benchApi.showOptions(true);
      benchApi.enable(true);

      var activity = entry.activity;
      var start = activity.startTime;
      var points = activity.points.filter(function (p) { return p.time !== null; });
      if (!points.length) {
        UI.toast('This file has no timestamped records to trim.', 'error');
        benchApi.enable(false);
        return;
      }

      range.from = 0;
      range.to = points[points.length - 1].time - start;
      startInput.max = String(Math.round(range.to));
      endInput.max = String(Math.round(range.to));
      syncInputs();

      if (chartHost) {
        chartHost.innerHTML = '';
        var box = document.createElement('div');
        box.className = 'chart-box';
        var head = document.createElement('div');
        head.className = 'chart-head';
        var title = document.createElement('div');
        title.className = 'chart-title';
        title.textContent = 'Drag across the chart to choose the part to keep';
        head.appendChild(title);
        var series = buildSeries(activity, start);
        head.appendChild(window.Charts.legend(series));
        box.appendChild(head);
        var canvas = document.createElement('canvas');
        canvas.className = 'chart-canvas';
        box.appendChild(canvas);
        chartHost.appendChild(box);

        chart = window.Charts.create(canvas, {
          series: series,
          xFormat: function (value) { return UI.formatDuration(value); },
          yFormat: function (value) { return String(Math.round(value)); },
          onSelect: function (from, to) {
            range.from = Math.max(0, from);
            range.to = Math.min(points[points.length - 1].time - start, to);
            syncInputs();
          }
        });
        chart.setSelection({ from: range.from, to: range.to });
      }

      if (mapHost && window.MapView) {
        window.MapView.create(mapHost, { points: activity.points });
      }
    },
    onReset: function () {
      entry = null;
      if (chart) { chart.destroy(); chart = null; }
      if (chartHost) chartHost.innerHTML = '';
      if (mapHost) mapHost.innerHTML = '';
      if (previewNode) UI.clear(previewNode);
    }
  });

  function readInputs() {
    var from = Number(startInput.value);
    var to = Number(endInput.value);
    if (isNaN(from) || isNaN(to)) return false;
    range.from = Math.max(0, from);
    range.to = to;
    return range.to > range.from;
  }

  [startInput, endInput].forEach(function (input) {
    input.addEventListener('input', function () {
      if (readInputs()) {
        if (chart) chart.setSelection({ from: range.from, to: range.to });
        updatePreview();
      }
    });
  });

  benchApi.runButton.addEventListener('click', function () {
    if (!entry) return;
    if (!readInputs()) {
      UI.toast('The end time must be after the start time.', 'error');
      return;
    }

    var model = Fit.parse(entry.bytes);
    var start = entry.activity.startTime;
    var fromTs = Fit.unixToFit(start + range.from);
    var toTs = Fit.unixToFit(start + range.to);

    var before = model.records.length;
    model.records = model.records.filter(function (record) {
      if (record.globalNum !== Fit.MESG.record && record.globalNum !== Fit.MESG.event) return true;
      var ts = Fit.getValue(record, 253);
      if (ts === null) return true;
      return ts >= fromTs && ts <= toTs;
    });

    /* Drop laps that fall entirely outside the kept window. */
    model.records = model.records.filter(function (record) {
      if (record.globalNum !== Fit.MESG.lap) return true;
      var lapStart = Fit.getValue(record, 2);
      var lapEnd = Fit.getValue(record, 253);
      if (lapStart === null || lapEnd === null) return true;
      return lapEnd >= fromTs && lapStart <= toTs;
    });

    var keptRecords = Fit.getRecords(model, Fit.MESG.record);
    if (!keptRecords.length) {
      UI.toast('That range contains no data records.', 'error');
      return;
    }

    ToolKit.recomputeSummaries(model);

    var session = Fit.firstRecord(model, Fit.MESG.session);
    if (session) {
      Fit.setValue(session, 26, Fit.getRecords(model, Fit.MESG.lap).length, 'uint16');
    }

    var bytes = Fit.encode(model);
    var filename = UI.baseName(entry.name) + '-trimmed.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Activity trimmed',
      messages: ['Saved as ' + filename + '.'],
      items: [
        'Kept ' + UI.formatNumber(keptRecords.length) + ' data records between ' +
          UI.formatDuration(range.from) + ' and ' + UI.formatDuration(range.to) + '.',
        UI.formatNumber(before - model.records.length) + ' messages were dropped.',
        'Session and lap totals were recalculated from the data that remains.'
      ]
    });
  });
})();
