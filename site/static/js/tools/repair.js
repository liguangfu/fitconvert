/*!
 * sportfitfile.com — corrupted FIT file repair
 * Recovers every record that is still readable and rebuilds a valid file.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="repair"]');
  if (!bench) return;

  var current = null;

  function describeReport(report) {
    var items = [];
    report.problems.forEach(function (problem) {
      items.push(problem.message);
    });
    if (report.recordsRecovered) {
      items.push(UI.formatNumber(report.recordsRecovered) + ' messages were recovered.');
    }
    if (report.bytesMissing > 0) {
      items.push(UI.formatBytes(report.bytesMissing) + ' of data is missing and cannot be recovered.');
    }
    return items;
  }

  var benchApi = ToolKit.setup({
    accept: 'fit',
    onLoad: function (entries, failed) {
      var entry = entries[0];
      UI.clear(benchApi.resultNode);

      if (!entry || entry.error) {
        current = null;
        benchApi.enable(false);
        return;
      }

      var outcome = Fit.repair(entry.bytes);
      current = { entry: entry, model: outcome.model, report: outcome.report };

      if (!outcome.report.recovered) {
        UI.renderAlert(benchApi.resultNode, {
          type: 'danger',
          title: 'This file could not be repaired',
          messages: ['No readable FIT records were found, so there is nothing to rebuild.'],
          items: describeReport(outcome.report)
        });
        benchApi.enable(false);
        return;
      }

      var clean = outcome.report.problems.length === 0;
      UI.renderAlert(benchApi.resultNode, {
        type: clean ? 'success' : 'warning',
        title: clean ? 'This file looks healthy' : 'Repair is possible',
        messages: clean
          ? ['The header, records and checksum are all valid, so the file should already upload anywhere.']
          : ['The problems below were found. Rebuilding the file fixes the structure and the checksum.'],
        items: clean ? [] : describeReport(outcome.report)
      });

      ToolKit.renderSummary(benchApi.summaryNode, {
        name: entry.name,
        size: entry.size,
        summary: Fit.summarize(outcome.model),
        model: { problems: [] }
      });

      benchApi.enable(true);
    }
  });

  benchApi.runButton.addEventListener('click', function () {
    if (!current) return;
    var bytes = Fit.encode(current.model);
    var filename = UI.baseName(current.entry.name) + '-repaired.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Repaired file downloaded',
      messages: ['Saved as ' + filename + ' (' + UI.formatBytes(bytes.length) + ').'],
      items: ['Try uploading it to Garmin Connect, Strava or TrainingPeaks. If a platform still refuses it, the original file was damaged beyond what is stored in it.']
    });
  });
})();
