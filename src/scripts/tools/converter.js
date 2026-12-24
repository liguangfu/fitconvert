/*!
 * sportfitfile.com — file converter
 * Reads FIT, GPX or TCX and writes the format chosen in the page.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Formats = window.Formats;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="convert"]');
  if (!bench) return;

  var presetTo = bench.dataset.to || null;
  var select = document.getElementById('target-format');
  var minimal = document.getElementById('minimal');

  var TARGETS = {
    fit: ['gpx', 'tcx', 'csv', 'json'],
    gpx: ['fit', 'tcx', 'csv', 'json'],
    tcx: ['fit', 'gpx', 'csv', 'json']
  };

  var LABELS = { fit: 'FIT', gpx: 'GPX', tcx: 'TCX', csv: 'CSV', json: 'JSON' };

  function sourceFormat(entry) {
    if (entry.model) return 'fit';
    if (entry.activity && entry.activity.sourceFormat) return entry.activity.sourceFormat;
    return null;
  }

  function rebuildTargets(source, preferred) {
    var allowed = TARGETS[source] || [];
    var current = preferred || select.value;
    select.innerHTML = '';
    allowed.forEach(function (format) {
      var option = document.createElement('option');
      option.value = format;
      option.textContent = LABELS[format];
      select.appendChild(option);
    });
    if (allowed.indexOf(current) !== -1) select.value = current;
    else if (allowed.length) select.value = allowed[0];
  }

  var benchApi = ToolKit.setup({
    accept: 'fit,gpx,tcx',
    multiple: true,
    onLoad: function (entries, failed) {
      var usable = entries.filter(function (entry) { return !entry.error; });
      if (!usable.length) {
        benchApi.enable(false);
        return;
      }
      rebuildTargets(sourceFormat(usable[0]), presetTo);
      ToolKit.renderSummary(benchApi.summaryNode, usable[0]);
      benchApi.showOptions(true);
      benchApi.enable(true);
      if (failed.length) {
        benchApi.setStatus(failed.length + ' file(s) could not be read.');
      }
    },
    onReset: function () {
      if (presetTo) rebuildTargets(bench.dataset.from || 'fit', presetTo);
    }
  });

  benchApi.runButton.addEventListener('click', function () {
    var entries = benchApi.entries().filter(function (entry) { return !entry.error; });
    if (!entries.length) return;

    var format = select.value;
    var produced = [];

    entries.forEach(function (entry) {
      var source = sourceFormat(entry);
      if (source === format) {
        produced.push({ name: entry.name, skipped: true });
        return;
      }
      var activity = entry.activity;
      var baseName = UI.baseName(entry.name);
      var result = Formats.writeActivity(activity, format, { minimal: minimal && minimal.checked });
      var filename = baseName + '.' + result.ext;
      if (result.bytes) UI.download(result.bytes, filename, result.mime);
      else UI.download(result.text, filename, result.mime);
      produced.push({ name: filename, points: activity.points.length, skipped: false });
    });

    var converted = produced.filter(function (item) { return !item.skipped; });
    var skipped = produced.filter(function (item) { return item.skipped; });

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: converted.length === 1
        ? 'Converted to ' + LABELS[format]
        : 'Converted ' + converted.length + ' files to ' + LABELS[format],
      messages: converted.length
        ? ['Your download should start automatically. Nothing was uploaded.']
        : ['Nothing to convert: the files are already in ' + LABELS[format] + '.'],
      items: converted.map(function (item) {
        return item.name + ' — ' + UI.formatNumber(item.points) + ' data points';
      }).concat(skipped.map(function (item) {
        return item.name + ' — skipped, already ' + LABELS[format];
      }))
    });

    benchApi.setStatus('');
  });
})();
