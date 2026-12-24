/*!
 * sportfitfile.com — activity merger
 * Joins several recordings into one continuous activity.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="merge"]');
  if (!bench) return;

  var ORDER_KEYS = [
    ['record', Fit.MESG.record],
    ['lap', Fit.MESG.lap],
    ['event', Fit.MESG.event]
  ];

  function timeRange(model) {
    var records = Fit.getRecords(model, Fit.MESG.record);
    var first = null;
    var last = null;
    records.forEach(function (record) {
      var ts = Fit.getValue(record, 253);
      if (typeof ts !== 'number') return;
      if (first === null || ts < first) first = ts;
      if (last === null || ts > last) last = ts;
    });
    return { first: first, last: last, count: records.length };
  }

  function shiftRecord(record, offset) {
    var copy = Fit.cloneRecord(record);
    copy.fields.forEach(function (field) {
      if (typeof field.value !== 'number') return;
      var isTime = field.num === 253;
      if (record.globalNum === Fit.MESG.lap && field.num === 2) isTime = true;
      if (record.globalNum === Fit.MESG.event && field.num === 15) isTime = true;
      if (!isTime) return;
      field.value += offset;
      field.dirty = true;
    });
    return copy;
  }

  function mergeModels(entries) {
    var sorted = entries.slice().sort(function (a, b) {
      var ta = timeRange(a.model).first;
      var tb = timeRange(b.model).first;
      if (ta === null || tb === null) return 0;
      return ta - tb;
    });

    var base = sorted[0].model;
    var out = {
      headerSize: 14,
      protocolVersion: base.protocolVersion,
      profileVersion: base.profileVersion,
      records: []
    };

    /* Keep the identity and configuration messages of the first file. */
    base.records.forEach(function (record) {
      var isActivityData = ORDER_KEYS.some(function (pair) { return pair[1] === record.globalNum; });
      if (isActivityData) return;
      if (record.globalNum === Fit.MESG.session) return;
      if (record.globalNum === Fit.MESG.activity) return;
      out.records.push(Fit.cloneRecord(record));
    });

    var session = Fit.firstRecord(base, Fit.MESG.session);
    var activity = Fit.firstRecord(base, Fit.MESG.activity);
    if (session) out.records.push(Fit.cloneRecord(session));
    if (activity) out.records.push(Fit.cloneRecord(activity));

    var cursor = null;
    var laps = [];
    var totalRecords = 0;

    sorted.forEach(function (entry) {
      var range = timeRange(entry.model);
      if (range.first === null) return;
      var offset = cursor === null ? 0 : cursor + 1 - range.first;
      cursor = range.last + offset;

      ORDER_KEYS.forEach(function (pair) {
        Fit.getRecords(entry.model, pair[1]).forEach(function (record) {
          var shifted = shiftRecord(record, offset);
          if (pair[0] === 'lap') laps.push(shifted);
          else out.records.push(shifted);
        });
      });

      totalRecords += range.count;
    });

    laps.sort(function (a, b) {
      var ta = Fit.getValue(a, 2);
      var tb = Fit.getValue(b, 2);
      if (ta === null || tb === null) return 0;
      return ta - tb;
    });
    out.records = out.records.concat(laps);

    ToolKit.recomputeSummaries(out);

    var outSession = Fit.firstRecord(out, Fit.MESG.session);
    if (outSession) Fit.setValue(outSession, 26, laps.length, 'uint16');

    var outActivity = Fit.firstRecord(out, Fit.MESG.activity);
    if (outActivity && outSession) {
      var elapsed = Fit.getValue(outSession, 8);
      if (elapsed !== null) Fit.setValue(outActivity, 0, elapsed, 'uint32');
      var end = Fit.getValue(outSession, 253);
      if (end !== null) {
        Fit.setValue(outActivity, 253, end, 'uint32');
        Fit.setValue(outActivity, 5, end, 'uint32');
      }
    }

    return { model: out, fileCount: sorted.length, recordCount: totalRecords, lapCount: laps.length };
  }

  var benchApi = ToolKit.setup({
    accept: 'fit',
    multiple: true,
    onLoad: function (entries) {
      var usable = entries.filter(function (entry) { return !entry.error; });
      UI.clear(benchApi.resultNode);

      if (!usable.length) {
        benchApi.enable(false);
        return;
      }

      ToolKit.renderSummary(benchApi.summaryNode, usable[0]);

      if (usable.length === 1) {
        benchApi.setStatus('Add at least one more file to merge.');
        benchApi.enable(false, true);
        return;
      }

      var withData = usable.filter(function (entry) {
        return timeRange(entry.model).count > 0;
      });
      if (withData.length !== usable.length) {
        benchApi.setStatus('Every file needs timestamped data records.');
        benchApi.enable(false, true);
        return;
      }

      benchApi.setStatus(usable.length + ' files ready to merge.');
      benchApi.enable(true);
    }
  });

  benchApi.runButton.addEventListener('click', function () {
    var entries = benchApi.entries().filter(function (entry) { return !entry.error; });
    if (entries.length < 2) {
      UI.toast('Add at least two files to merge.', 'error');
      return;
    }

    var result;
    try {
      result = mergeModels(entries);
    } catch (err) {
      UI.renderAlert(benchApi.resultNode, {
        type: 'danger',
        title: 'These files could not be merged',
        messages: [err.message || 'An unexpected error occurred.']
      });
      return;
    }

    var bytes = Fit.encode(result.model);
    var filename = UI.baseName(entries[0].name) + '-merged.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Files merged',
      messages: ['Saved as ' + filename + '.'],
      items: [
        result.fileCount + ' files were joined in chronological order.',
        UI.formatNumber(result.recordCount) + ' data records and ' + result.lapCount + ' laps are in the result.',
        'Later files were shifted so each one starts one second after the previous file ends.'
      ]
    });
  });
})();
