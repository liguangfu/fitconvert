/*!
 * sportfitfile.com — field stripper
 * Removes chosen data channels from a FIT file before it is shared.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="field-stripper"]');
  if (!bench) return;

  /* Field numbers are per message type, so each channel is mapped explicitly. */
  var GROUPS = {
    gps: {
      label: 'GPS position',
      record: [0, 1],
      session: [3, 4, 29, 30, 31, 32, 38, 39],
      lap: [3, 4, 5, 6]
    },
    hr: {
      label: 'heart rate',
      record: [3],
      session: [16, 17, 64],
      lap: [15, 16, 63]
    },
    power: {
      label: 'power',
      record: [7],
      session: [20, 21, 34],
      lap: [19, 20, 33]
    },
    cadence: {
      label: 'cadence',
      record: [4],
      session: [18, 19],
      lap: [17, 18]
    },
    altitude: {
      label: 'altitude',
      record: [2, 78],
      session: [49, 50, 71, 126, 127, 128],
      lap: [42, 43, 62]
    },
    speed: {
      label: 'speed',
      record: [6, 73],
      session: [14, 15, 124, 125],
      lap: [13, 14, 110, 111]
    },
    distance: {
      label: 'distance',
      record: [5],
      session: [9],
      lap: [9]
    },
    temperature: {
      label: 'temperature',
      record: [13],
      session: [57, 58, 150],
      lap: [50, 124]
    }
  };

  var MESG_KEYS = [
    ['record', Fit.MESG.record],
    ['session', Fit.MESG.session],
    ['lap', Fit.MESG.lap]
  ];

  var entry = null;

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

      /* Tick only the channels the file actually contains. */
      var summary = entry.summary;
      UI.$$('[data-strip]').forEach(function (box) {
        var group = GROUPS[box.dataset.strip];
        if (!group) return;
        var present = false;
        MESG_KEYS.forEach(function (pair) {
          var numbers = group[pair[0]];
          if (!numbers) return;
          Fit.getRecords(entry.model, pair[1]).forEach(function (record) {
            numbers.forEach(function (num) {
              if (Fit.findField(record, num)) present = true;
            });
          });
        });
        box.disabled = !present;
        if (!present) box.checked = false;
        var wrapper = box.closest('.checkbox');
        if (wrapper) wrapper.style.opacity = present ? '1' : '0.5';
      });
    },
    onReset: function () { entry = null; }
  });

  benchApi.runButton.addEventListener('click', function () {
    if (!entry) return;

    var selected = UI.$$('[data-strip]:checked').map(function (box) { return box.dataset.strip; });
    if (!selected.length) {
      UI.toast('Choose at least one data channel to remove.', 'error');
      return;
    }

    var model = Fit.parse(entry.bytes);
    var removed = 0;

    selected.forEach(function (key) {
      var group = GROUPS[key];
      if (!group) return;
      MESG_KEYS.forEach(function (pair) {
        var numbers = group[pair[0]];
        if (!numbers) return;
        Fit.getRecords(model, pair[1]).forEach(function (record) {
          numbers.forEach(function (num) {
            if (Fit.removeField(record, num)) removed++;
          });
        });
      });
    });

    var bytes = Fit.encode(model);
    var filename = UI.baseName(entry.name) + '-stripped.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Fields removed',
      messages: ['Saved as ' + filename + '.'],
      items: [
        UI.formatNumber(removed) + ' field values were deleted.',
        'Removed: ' + selected.map(function (key) { return GROUPS[key].label; }).join(', ') + '.',
        'The file structure and checksum were rebuilt, so it still opens everywhere.'
      ]
    });
  });
})();
