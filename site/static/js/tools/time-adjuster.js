/*!
 * sportfitfile.com — activity date and time adjuster
 * Moves every timestamp in a FIT file by a fixed offset.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="time-adjuster"]');
  if (!bench) return;

  var modeInputs = UI.$$('input[name="shift-mode"]');
  var newStart = document.getElementById('new-start');
  var offsetHours = document.getElementById('offset-hours');
  var offsetMinutes = document.getElementById('offset-minutes');
  var modePanels = {
    absolute: document.getElementById('mode-absolute'),
    relative: document.getElementById('mode-relative')
  };

  var entry = null;
  var profile = null;

  function currentMode() {
    var checked = modeInputs.filter(function (input) { return input.checked; });
    return checked.length ? checked[0].value : 'relative';
  }

  function syncMode() {
    var mode = currentMode();
    Object.keys(modePanels).forEach(function (key) {
      if (modePanels[key]) UI.show(modePanels[key], key === mode);
    });
  }

  modeInputs.forEach(function (input) { input.addEventListener('change', syncMode); });

  function recordedOffset() {
    return entry && entry.timeZoneOffset !== undefined ? entry.timeZoneOffset : null;
  }

  function deltaSeconds() {
    if (currentMode() === 'absolute') {
      if (!newStart.value) return null;
      /* The picker shows wall-clock time in the timezone the activity was
         recorded in, so both sides are compared in that same frame. */
      var target = UI.fromDateTimeLocalValue(newStart.value, recordedOffset() || 0);
      if (target === null) return null;
      var summary = Fit.summarize(entry.model);
      if (!summary.startTime) return null;
      return Math.round((target - summary.startTime.getTime()) / 1000);
    }
    var hours = Number(offsetHours.value || 0);
    var minutes = Number(offsetMinutes.value || 0);
    if (isNaN(hours) || isNaN(minutes)) return null;
    return Math.round(hours * 3600 + minutes * 60);
  }

  var benchApi = ToolKit.setup({
    accept: 'fit',
    onLoad: function (entries, failed) {
      entry = entries[0] && !entries[0].error ? entries[0] : null;
      UI.clear(benchApi.resultNode);
      if (!entry) {
        benchApi.enable(false);
        return;
      }
      ToolKit.renderSummary(benchApi.summaryNode, entry);
      var summary = entry.summary;
      if (summary.startTime && newStart) newStart.value = UI.toDateTimeLocalValue(summary.startTime, recordedOffset() || 0);
      benchApi.showOptions(true);
      benchApi.enable(true);
      syncMode();

      ToolKit.loadProfile().then(function (data) { profile = data; }).catch(function () { profile = null; });
    },
    onReset: function () {
      entry = null;
      profile = null;
    }
  });

  benchApi.runButton.addEventListener('click', function () {
    if (!entry) return;
    var delta = deltaSeconds();
    if (delta === null) {
      UI.toast('Enter a valid date and time first.', 'error');
      return;
    }
    if (delta === 0) {
      UI.toast('That would not change anything.', 'error');
      return;
    }

    var model = Fit.parse(entry.bytes);
    var changed = ToolKit.shiftTimestamps(model, delta, profile);
    var bytes = Fit.encode(model);
    var filename = UI.baseName(entry.name) + '-adjusted.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    var direction = delta > 0 ? 'forward' : 'back';
    var magnitude = UI.formatDuration(Math.abs(delta));

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Time adjusted',
      messages: ['Moved ' + UI.formatNumber(changed) + ' timestamps ' + direction + ' by ' + magnitude + '.'],
      items: ['Saved as ' + filename + '.']
    });
  });
})();
