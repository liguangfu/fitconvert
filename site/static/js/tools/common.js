/*!
 * sportfitfile.com — shared tool plumbing
 * Every tool page wires the same workbench markup:
 *   #dropzone #file-input #file-list #summary #options #result #run #reset #status
 */
(function (root) {
  'use strict';

  var UI = root.UI;
  var Fit = root.Fit;
  var Formats = root.Formats;

  var ToolKit = {};

  /* ------------------------------------------------------------------ *
   * Loading
   * ------------------------------------------------------------------ */

  /**
   * Reads and parses one file.
   * Returns { name, size, bytes, model, summary, activity, error }.
   */
  ToolKit.loadFile = function (file, options) {
    var opts = options || {};
    var ext = UI.extension(file.name);
    var isText = ext === 'gpx' || ext === 'tcx';

    return UI.readFile(file, isText).then(function (data) {
      var entry = { name: file.name, size: file.size, bytes: null, model: null, summary: null, activity: null };

      if (ext === 'fit') {
        var bytes = new Uint8Array(data);
        entry.bytes = bytes;
        var model = Fit.parse(bytes);
        if (!model.headerOk) {
          entry.error = 'This is not a readable FIT file.';
          return entry;
        }
        entry.model = model;
        entry.summary = Fit.summarize(model);
        entry.timeZoneOffset = entry.summary.timeZoneOffset;
        entry.activity = Formats.fitToActivity(model);
        if (opts.rejectProblems && model.problems.length) {
          entry.error = model.problems[0].message;
        }
        return entry;
      }

      if (ext === 'gpx' || ext === 'tcx') {
        var text = typeof data === 'string' ? data : new TextDecoder('utf-8').decode(data);
        entry.text = text;
        entry.activity = ext === 'gpx' ? Formats.parseGpx(text) : Formats.parseTcx(text);
        return entry;
      }

      entry.error = 'Unsupported file type.';
      return entry;
    }).catch(function (err) {
      return { name: file.name, size: file.size, error: err.message || 'Could not read this file.' };
    });
  };

  /* ------------------------------------------------------------------ *
   * Workbench wiring
   * ------------------------------------------------------------------ */

  /**
   * options:
   *   accept      'fit' | 'fit,gpx,tcx'
   *   multiple    boolean
   *   onLoad      fn(entries) called after files are parsed
   *   onReset     fn()
   */
  ToolKit.setup = function (options) {
    var opts = options || {};
    var zone = UI.$('#dropzone');
    var input = UI.$('#file-input');
    var list = UI.$('#file-list');
    var summaryNode = UI.$('#summary');
    var optionsNode = UI.$('#options');
    var resultNode = UI.$('#result');
    var runButton = UI.$('#run');
    var resetButton = UI.$('#reset');
    var statusNode = UI.$('#status');

    var state = { entries: [] };

    function setStatus(text) {
      if (statusNode) statusNode.textContent = text || '';
    }

    function render() {
      if (!list) return;
      UI.renderFileList(list, state.entries.map(function (entry) {
        return {
          name: entry.name,
          size: entry.size,
          error: entry.error,
          meta: entry.summary
            ? UI.formatBytes(entry.size) + ' · ' + entry.summary.recordMessages + ' records'
            : UI.formatBytes(entry.size)
        };
      }), {
        onRemove: opts.multiple ? function (index) {
          state.entries.splice(index, 1);
          render();
          if (opts.onLoad) opts.onLoad(state.entries);
        } : null
      });
    }

    function clearOutputs() {
      if (summaryNode) { UI.clear(summaryNode); UI.show(summaryNode, false); }
      if (resultNode) UI.clear(resultNode);
      if (optionsNode && !opts.keepOptions) UI.show(optionsNode, false);
    }

    function load(files) {
      setStatus('Reading…');
      if (runButton) runButton.disabled = true;
      Promise.all(files.map(function (file) { return ToolKit.loadFile(file, opts); }))
        .then(function (entries) {
          state.entries = opts.multiple ? state.entries.concat(entries) : entries;
          clearOutputs();
          render();
          var failed = state.entries.filter(function (e) { return e.error; });
          if (failed.length) {
            setStatus(failed.length === 1 ? failed[0].error : failed.length + ' files could not be read.');
          } else {
            setStatus('');
          }
          if (opts.onLoad) opts.onLoad(state.entries, failed);
        });
    }

    UI.createDropzone(zone, input, {
      accept: opts.accept || 'fit',
      multiple: Boolean(opts.multiple),
      onFiles: load
    });

    if (resetButton) {
      resetButton.addEventListener('click', function () {
        state.entries = [];
        clearOutputs();
        render();
        setStatus('');
        if (runButton) runButton.disabled = true;
        if (resetButton) resetButton.disabled = true;
        if (opts.onReset) opts.onReset();
      });
    }

    return {
      state: state,
      entries: function () { return state.entries; },
      first: function () { return state.entries[0] || null; },
      setStatus: setStatus,
      enable: function (run, reset) {
        if (runButton) runButton.disabled = !run;
        if (resetButton) resetButton.disabled = reset === false;
      },
      showOptions: function (visible) { UI.show(optionsNode, visible); },
      summaryNode: summaryNode,
      optionsNode: optionsNode,
      resultNode: resultNode,
      runButton: runButton,
      resetButton: resetButton,
      reload: load
    };
  };

  /* ------------------------------------------------------------------ *
   * Rendering helpers
   * ------------------------------------------------------------------ */

  ToolKit.renderSummary = function (node, entry, options) {
    var opts = options || {};
    if (!node || !entry) return;
    UI.show(node, true);
    UI.clear(node);

    var summary = entry.summary;
    if (!summary) {
      if (entry.activity) {
        UI.renderStats(node, [
          { label: 'Points', value: UI.formatNumber(entry.activity.points.length) },
          { label: 'Format', value: (entry.activity.sourceFormat || '').toUpperCase() }
        ]);
      }
      return;
    }

    var offset = entry.timeZoneOffset !== undefined ? entry.timeZoneOffset : summary.timeZoneOffset;
    var stats = [];
    if (summary.startTime) stats.push({ label: 'Start', value: UI.formatDateTime(summary.startTime, offset) });
    if (summary.durationSeconds) stats.push({ label: 'Duration', value: UI.formatDuration(summary.durationSeconds) });
    if (summary.distanceMeters) stats.push({ label: 'Distance', value: UI.formatDistance(summary.distanceMeters, opts.unit) });
    stats.push({ label: 'Data records', value: UI.formatNumber(summary.recordMessages) });
    if (summary.laps) stats.push({ label: 'Laps', value: UI.formatNumber(summary.laps) });
    if (summary.avgHeartRate) stats.push({ label: 'Avg HR', value: String(summary.avgHeartRate), unit: 'bpm' });
    if (summary.avgPower) stats.push({ label: 'Avg power', value: String(summary.avgPower), unit: 'W' });
    if (summary.totalAscent !== null && summary.totalAscent !== undefined) {
      stats.push({ label: 'Ascent', value: UI.formatElevation(summary.totalAscent, opts.unit) });
    }
    UI.renderStats(node, stats);

    var sensors = [];
    if (summary.hasGps) sensors.push('GPS');
    if (summary.hasHeartRate) sensors.push('heart rate');
    if (summary.hasPower) sensors.push('power');
    if (summary.hasCadence) sensors.push('cadence');
    if (summary.hasAltitude) sensors.push('altitude');

    var line = document.createElement('p');
    line.className = 'muted small mb-0';
    line.textContent = sensors.length
      ? 'This file contains ' + sensors.join(', ') + ' data.'
      : 'This file contains no GPS or sensor data.';
    node.appendChild(line);

    if (entry.model && entry.model.problems.length && opts.showProblems !== false) {
      ToolKit.renderProblems(node, entry.model.problems);
    }
  };

  ToolKit.renderProblems = function (node, problems) {
    if (!node || !problems || !problems.length) return;
    UI.renderAlert(node, {
      type: 'warning',
      title: problems.length === 1 ? 'This file has a problem' : 'This file has ' + problems.length + ' problems',
      items: problems.map(function (p) { return p.message; })
    });
  };

  /* ------------------------------------------------------------------ *
   * Output helpers
   * ------------------------------------------------------------------ */

  ToolKit.downloadFit = function (model, baseName, suffix) {
    var bytes = Fit.encode(model);
    UI.download(bytes, baseName + (suffix || '') + '.fit', 'application/octet-stream');
    return bytes;
  };

  ToolKit.downloadActivity = function (activity, format, baseName, suffix) {
    var result = Formats.writeActivity(activity, format);
    var name = baseName + (suffix || '') + '.' + result.ext;
    if (result.bytes) UI.download(result.bytes, name, result.mime);
    else UI.download(result.text, name, result.mime);
    return result;
  };

  ToolKit.renderDone = function (node, options) {
    var opts = options || {};
    UI.renderAlert(node, {
      type: 'success',
      title: opts.title || 'Done',
      messages: opts.messages || [],
      items: opts.items || []
    });
  };

  /* ------------------------------------------------------------------ *
   * Field names (lazy profile)
   * ------------------------------------------------------------------ */

  var profilePromise = null;

  ToolKit.loadProfile = function () {
    if (root.FitProfile) return Promise.resolve(root.FitProfile);
    if (!profilePromise) {
      profilePromise = UI.loadScript('/js/profile-data.js').then(function () {
        return root.FitProfile;
      });
    }
    return profilePromise;
  };

  ToolKit.messageName = function (profile, globalNum) {
    if (!profile) return 'message ' + globalNum;
    return profile.mesgNames[globalNum] || 'message ' + globalNum;
  };

  ToolKit.fieldName = function (profile, globalNum, fieldNum) {
    if (!profile || !profile.fields[globalNum]) return 'field ' + fieldNum;
    var entry = profile.fields[globalNum][fieldNum];
    return entry ? entry[0] : 'field ' + fieldNum;
  };

  ToolKit.enumLabel = function (profile, typeName, value) {
    if (!profile || !profile.types[typeName]) return String(value);
    return profile.types[typeName][value] || String(value);
  };

  /* ------------------------------------------------------------------ *
   * Timestamp shifting
   * ------------------------------------------------------------------ */

  var KNOWN_TIME_FIELDS = {
    253: true
  };
  var KNOWN_TIME_FIELDS_BY_MESG = {
    0: { 4: true },    /* file_id time_created */
    18: { 2: true },   /* session start_time */
    19: { 2: true },   /* lap start_time */
    21: { 15: true },  /* event start_timestamp */
    34: { 5: true },   /* activity local_timestamp */
    162: { 1: true, 3: true }
  };

  /**
   * Shifts every timestamp in the model by `deltaSeconds`.
   * Uses the FIT profile when available so that any dateTime field is caught,
   * and falls back to the well-known field numbers otherwise.
   */
  ToolKit.shiftTimestamps = function (model, deltaSeconds, profile) {
    if (!deltaSeconds) return 0;
    var changed = 0;

    model.records.forEach(function (record) {
      var known = KNOWN_TIME_FIELDS_BY_MESG[record.globalNum] || {};
      record.fields.forEach(function (field) {
        if (typeof field.value !== 'number') return;
        var isTime = KNOWN_TIME_FIELDS[field.num] === true || known[field.num] === true;
        if (!isTime && profile && profile.fields[record.globalNum]) {
          var entry = profile.fields[record.globalNum][field.num];
          if (entry && (entry[1] === 'dateTime' || entry[1] === 'localDateTime')) isTime = true;
        }
        if (!isTime) return;
        field.value = field.value + deltaSeconds;
        field.dirty = true;
        changed++;
      });
    });

    return changed;
  };

  /* ------------------------------------------------------------------ *
   * Summary recalculation
   * ------------------------------------------------------------------ */

  function readPoint(record) {
    var altitude = Fit.getValue(record, 2);
    var enhancedAltitude = Fit.getValue(record, 78);
    var speed = Fit.getValue(record, 6);
    var enhancedSpeed = Fit.getValue(record, 73);

    return {
      ts: Fit.getValue(record, 253),
      distance: Fit.getValue(record, 5),
      speed: enhancedSpeed !== null ? enhancedSpeed / 1000 : (speed !== null ? speed / 1000 : null),
      altitude: enhancedAltitude !== null ? enhancedAltitude / 5 - 500 : (altitude !== null ? altitude / 5 - 500 : null),
      hr: Fit.getValue(record, 3),
      cad: Fit.getValue(record, 4),
      power: Fit.getValue(record, 7)
    };
  }

  function statsFor(points) {
    var out = {
      start: null, end: null, elapsed: null, distance: null,
      avgSpeed: null, maxSpeed: null,
      avgHr: null, maxHr: null,
      avgCad: null, maxCad: null,
      avgPower: null, maxPower: null,
      ascent: null, descent: null
    };
    if (!points.length) return out;

    var first = points[0];
    var last = points[points.length - 1];
    out.start = first.ts;
    out.end = last.ts;
    if (first.ts !== null && last.ts !== null) out.elapsed = Math.max(0, last.ts - first.ts);
    if (last.distance !== null) out.distance = last.distance;

    var speedSum = 0, speedCount = 0, maxSpeed = 0;
    var hrSum = 0, hrCount = 0, maxHr = 0;
    var cadSum = 0, cadCount = 0, maxCad = 0;
    var powerSum = 0, powerCount = 0, maxPower = 0;
    var ascent = 0, descent = 0, prevAltitude = null;

    points.forEach(function (p) {
      if (p.speed !== null) {
        speedSum += p.speed; speedCount++;
        if (p.speed > maxSpeed) maxSpeed = p.speed;
      }
      if (p.hr !== null) {
        hrSum += p.hr; hrCount++;
        if (p.hr > maxHr) maxHr = p.hr;
      }
      if (p.cad !== null) {
        cadSum += p.cad; cadCount++;
        if (p.cad > maxCad) maxCad = p.cad;
      }
      if (p.power !== null) {
        powerSum += p.power; powerCount++;
        if (p.power > maxPower) maxPower = p.power;
      }
      if (p.altitude !== null) {
        if (prevAltitude !== null) {
          var delta = p.altitude - prevAltitude;
          if (delta > 0.5) ascent += delta;
          else if (delta < -0.5) descent -= delta;
        }
        prevAltitude = p.altitude;
      }
    });

    if (speedCount) { out.avgSpeed = speedSum / speedCount; out.maxSpeed = maxSpeed; }
    if (hrCount) { out.avgHr = hrSum / hrCount; out.maxHr = maxHr; }
    if (cadCount) { out.avgCad = cadSum / cadCount; out.maxCad = maxCad; }
    if (powerCount) { out.avgPower = powerSum / powerCount; out.maxPower = maxPower; }
    if (prevAltitude !== null) { out.ascent = ascent; out.descent = descent; }
    return out;
  }

  function applyIfPresent(record, num, value) {
    if (value === null || value === undefined) return;
    var field = Fit.findField(record, num);
    if (!field) return;
    field.value = value;
    field.dirty = true;
  }

  /**
   * Recomputes session and lap summary fields from the record messages that
   * remain in the model. Only fields that already exist are updated, so the
   * output keeps the shape of the original file.
   */
  ToolKit.recomputeSummaries = function (model) {
    var records = Fit.getRecords(model, Fit.MESG.record);
    if (!records.length) return;
    var points = records.map(readPoint);

    var session = Fit.firstRecord(model, Fit.MESG.session);
    if (session) {
      var s = statsFor(points);
      applyIfPresent(session, 2, s.start);
      applyIfPresent(session, 253, s.end);
      if (s.elapsed !== null) {
        applyIfPresent(session, 7, Math.round(s.elapsed * 1000));
        applyIfPresent(session, 8, Math.round(s.elapsed * 1000));
      }
      if (s.distance !== null) applyIfPresent(session, 9, Math.round(s.distance * 100));
      if (s.avgSpeed !== null) {
        applyIfPresent(session, 14, Math.round(s.avgSpeed * 1000));
        applyIfPresent(session, 124, Math.round(s.avgSpeed * 1000));
      }
      if (s.maxSpeed !== null) {
        applyIfPresent(session, 15, Math.round(s.maxSpeed * 1000));
        applyIfPresent(session, 125, Math.round(s.maxSpeed * 1000));
      }
      if (s.avgHr !== null) applyIfPresent(session, 16, Math.round(s.avgHr));
      if (s.maxHr !== null) applyIfPresent(session, 17, Math.round(s.maxHr));
      if (s.avgCad !== null) applyIfPresent(session, 18, Math.round(s.avgCad));
      if (s.maxCad !== null) applyIfPresent(session, 19, Math.round(s.maxCad));
      if (s.avgPower !== null) applyIfPresent(session, 20, Math.round(s.avgPower));
      if (s.maxPower !== null) applyIfPresent(session, 21, Math.round(s.maxPower));
      if (s.ascent !== null) applyIfPresent(session, 22, Math.round(s.ascent));
      if (s.descent !== null) applyIfPresent(session, 23, Math.round(s.descent));
    }

    var laps = Fit.getRecords(model, Fit.MESG.lap);
    for (var i = 0; i < laps.length; i++) {
      var lap = laps[i];
      var lapStart = Fit.getValue(lap, 2);
      var nextStart = i + 1 < laps.length ? Fit.getValue(laps[i + 1], 2) : null;
      var window = points.filter(function (p) {
        if (p.ts === null) return false;
        if (lapStart !== null && p.ts < lapStart) return false;
        if (nextStart !== null && p.ts >= nextStart) return false;
        return true;
      });
      if (!window.length) continue;

      var ls = statsFor(window);
      applyIfPresent(lap, 253, ls.end);
      if (ls.elapsed !== null) {
        applyIfPresent(lap, 7, Math.round(ls.elapsed * 1000));
        applyIfPresent(lap, 8, Math.round(ls.elapsed * 1000));
      }
      if (ls.distance !== null) applyIfPresent(lap, 9, Math.round(ls.distance * 100));
      if (ls.avgSpeed !== null) {
        applyIfPresent(lap, 13, Math.round(ls.avgSpeed * 1000));
        applyIfPresent(lap, 110, Math.round(ls.avgSpeed * 1000));
      }
      if (ls.maxSpeed !== null) {
        applyIfPresent(lap, 14, Math.round(ls.maxSpeed * 1000));
        applyIfPresent(lap, 111, Math.round(ls.maxSpeed * 1000));
      }
      if (ls.avgHr !== null) applyIfPresent(lap, 15, Math.round(ls.avgHr));
      if (ls.maxHr !== null) applyIfPresent(lap, 16, Math.round(ls.maxHr));
      if (ls.avgCad !== null) applyIfPresent(lap, 17, Math.round(ls.avgCad));
      if (ls.maxCad !== null) applyIfPresent(lap, 18, Math.round(ls.maxCad));
      if (ls.avgPower !== null) applyIfPresent(lap, 19, Math.round(ls.avgPower));
      if (ls.maxPower !== null) applyIfPresent(lap, 20, Math.round(ls.maxPower));
      if (ls.ascent !== null) applyIfPresent(lap, 21, Math.round(ls.ascent));
      if (ls.descent !== null) applyIfPresent(lap, 22, Math.round(ls.descent));
    }
  };

  /* ------------------------------------------------------------------ *
   * Series builders for charts
   * ------------------------------------------------------------------ */

  ToolKit.seriesFromActivity = function (activity, key) {
    var data = [];
    var start = activity.startTime || (activity.points[0] && activity.points[0].time) || 0;
    activity.points.forEach(function (point) {
      var value = point[key];
      if (value === null || value === undefined || isNaN(value)) return;
      var x = point.time !== null && point.time !== undefined ? point.time - start : point.distance;
      if (x === null || x === undefined) return;
      data.push({ x: x, y: value });
    });
    return data;
  };

  root.ToolKit = ToolKit;
})(typeof globalThis !== 'undefined' ? globalThis : this);
