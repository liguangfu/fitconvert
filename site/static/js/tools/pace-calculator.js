/*!
 * sportfitfile.com — pace calculator
 * Solves pace, finish time or distance, then projects race times.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var bench = document.querySelector('.workbench[data-tool="pace-calculator"]');
  if (!bench) return;

  var METRES_PER_MILE = 1609.344;

  var distanceInput = document.getElementById('distance');
  var hoursInput = document.getElementById('hours');
  var minutesInput = document.getElementById('minutes');
  var secondsInput = document.getElementById('seconds');
  var paceInput = document.getElementById('pace');
  var unitButtons = UI.$$('[data-unit]');
  var presetButtons = UI.$$('[data-distance-preset]');
  var solveInputs = UI.$$('input[name="solve"]');
  var runButton = document.getElementById('run');
  var resetButton = document.getElementById('reset');
  var statusNode = document.getElementById('status');
  var summaryNode = document.getElementById('summary');
  var resultNode = document.getElementById('result');
  var projectionsBody = document.getElementById('projections-body');

  var unit = 'km';

  var PRESETS = {
    '5k': 5000,
    '10k': 10000,
    '15k': 15000,
    half: 21097.5,
    '30k': 30000,
    marathon: 42195,
    '50k': 50000,
    '100k': 100000
  };

  var PROJECTIONS = [
    ['5 km', 5000],
    ['10 km', 10000],
    ['15 km', 15000],
    ['Half marathon', 21097.5],
    ['30 km', 30000],
    ['Marathon', 42195],
    ['50 km', 50000]
  ];

  function unitLength() {
    return unit === 'mi' ? METRES_PER_MILE : 1000;
  }

  function formatClock(seconds) {
    if (seconds === null || isNaN(seconds)) return '—';
    var total = Math.round(seconds);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function formatPace(secondsPerUnit) {
    if (!secondsPerUnit || isNaN(secondsPerUnit)) return '—';
    var total = Math.round(secondsPerUnit);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function parsePace(text) {
    if (!text) return null;
    var value = String(text).trim().replace(',', '.');
    if (value.indexOf(':') !== -1) {
      var parts = value.split(':');
      var minutes = Number(parts[0]);
      var seconds = Number(parts[1] || 0);
      if (isNaN(minutes) || isNaN(seconds)) return null;
      return minutes * 60 + seconds;
    }
    var decimal = Number(value);
    return isNaN(decimal) ? null : decimal * 60;
  }

  function readTime() {
    var h = Number(hoursInput.value || 0);
    var m = Number(minutesInput.value || 0);
    var s = Number(secondsInput.value || 0);
    if (isNaN(h) || isNaN(m) || isNaN(s)) return null;
    var total = h * 3600 + m * 60 + s;
    return total > 0 ? total : null;
  }

  function solveMode() {
    var checked = solveInputs.filter(function (input) { return input.checked; });
    return checked.length ? checked[0].value : 'pace';
  }

  function setUnit(next) {
    if (next === unit) return;
    var distance = Number(distanceInput.value);
    if (!isNaN(distance) && distance > 0) {
      var metres = distance * unitLength();
      distanceInput.value = (metres / (next === 'mi' ? METRES_PER_MILE : 1000)).toFixed(3);
    }
    var pace = parsePace(paceInput.value);
    if (pace) {
      var secondsPerMetre = pace / unitLength();
      paceInput.value = formatPace(secondsPerMetre * (next === 'mi' ? METRES_PER_MILE : 1000));
    }
    unit = next;
    unitButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.unit === unit ? 'true' : 'false');
    });
    var label = unit === 'mi' ? 'miles' : 'kilometres';
    var distanceHint = document.getElementById('distance-unit');
    if (distanceHint) distanceHint.textContent = label;
    var paceHint = document.getElementById('pace-unit');
    if (paceHint) paceHint.textContent = 'minutes per ' + (unit === 'mi' ? 'mile' : 'kilometre');
    calculate();
  }

  unitButtons.forEach(function (button) {
    button.addEventListener('click', function () { setUnit(button.dataset.unit); });
  });

  presetButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      var metres = PRESETS[button.dataset.distancePreset];
      if (!metres) return;
      distanceInput.value = (metres / unitLength()).toFixed(3);
      calculate();
    });
  });

  function calculate() {
    var mode = solveMode();
    var distance = Number(distanceInput.value);
    var time = readTime();
    var pace = parsePace(paceInput.value);

    var distanceMetres = !isNaN(distance) && distance > 0 ? distance * unitLength() : null;
    var secondsPerMetre = pace ? pace / unitLength() : null;

    var solved = { distanceMetres: distanceMetres, time: time, secondsPerMetre: secondsPerMetre };

    if (mode === 'pace') {
      if (distanceMetres === null || time === null) {
        statusNode.textContent = 'Enter a distance and a time.';
        return null;
      }
      solved.secondsPerMetre = time / distanceMetres;
      paceInput.value = formatPace(solved.secondsPerMetre * unitLength());
    } else if (mode === 'time') {
      if (distanceMetres === null || secondsPerMetre === null) {
        statusNode.textContent = 'Enter a distance and a pace.';
        return null;
      }
      solved.time = distanceMetres * secondsPerMetre;
      var total = Math.round(solved.time);
      hoursInput.value = Math.floor(total / 3600);
      minutesInput.value = Math.floor((total % 3600) / 60);
      secondsInput.value = total % 60;
    } else {
      if (time === null || secondsPerMetre === null) {
        statusNode.textContent = 'Enter a time and a pace.';
        return null;
      }
      solved.distanceMetres = time / secondsPerMetre;
      distanceInput.value = (solved.distanceMetres / unitLength()).toFixed(3);
    }

    statusNode.textContent = '';

    var speed = solved.secondsPerMetre ? 1 / solved.secondsPerMetre : null;
    UI.renderStats(summaryNode, [
      { label: 'Pace', value: formatPace(solved.secondsPerMetre * unitLength()), unit: '/' + (unit === 'mi' ? 'mi' : 'km') },
      { label: 'Speed', value: speed ? (speed * 3.6).toFixed(2) : '—', unit: 'km/h' },
      { label: 'Finish time', value: formatClock(solved.time) },
      { label: 'Distance', value: (solved.distanceMetres / unitLength()).toFixed(2), unit: unit === 'mi' ? 'mi' : 'km' }
    ]);

    renderProjections(solved);
    return solved;
  }

  function renderProjections(solved) {
    if (!projectionsBody) return;
    projectionsBody.innerHTML = '';
    if (!solved || !solved.distanceMetres || !solved.time) return;

    var exponent = 1.06;
    PROJECTIONS.forEach(function (entry) {
      var label = entry[0];
      var metres = entry[1];
      var projected = solved.time * Math.pow(metres / solved.distanceMetres, exponent);
      var pacePerUnit = projected / (metres / unitLength());

      var tr = document.createElement('tr');
      [label, formatClock(projected), formatPace(pacePerUnit)].forEach(function (value, index) {
        var td = document.createElement('td');
        if (index > 0) td.className = 'num';
        td.textContent = value;
        tr.appendChild(td);
      });
      projectionsBody.appendChild(tr);
    });
  }

  runButton.addEventListener('click', function () {
    var solved = calculate();
    if (!solved) {
      UI.toast(statusNode.textContent || 'Fill in the missing values first.', 'error');
      return;
    }
    UI.renderAlert(resultNode, {
      type: 'accent',
      title: 'Result',
      messages: [
        formatClock(solved.time) + ' over ' + (solved.distanceMetres / unitLength()).toFixed(2) + ' ' +
          (unit === 'mi' ? 'miles' : 'km') + ' is ' + formatPace(solved.secondsPerMetre * unitLength()) +
          ' per ' + (unit === 'mi' ? 'mile' : 'km') + '.'
      ]
    });
  });

  resetButton.addEventListener('click', function () {
    distanceInput.value = '';
    hoursInput.value = '';
    minutesInput.value = '';
    secondsInput.value = '';
    paceInput.value = '';
    UI.clear(summaryNode);
    UI.clear(resultNode);
    if (projectionsBody) projectionsBody.innerHTML = '';
    statusNode.textContent = '';
  });

  /* Prefill from the page's data attributes (used by the pace landing pages). */
  var presetDistance = Number(bench.dataset.distance);
  var presetTime = Number(bench.dataset.time);
  if (!isNaN(presetDistance) && presetDistance > 0) {
    distanceInput.value = (presetDistance / unitLength()).toFixed(3);
  }
  if (!isNaN(presetTime) && presetTime > 0) {
    var t = Math.round(presetTime);
    hoursInput.value = Math.floor(t / 3600);
    minutesInput.value = Math.floor((t % 3600) / 60);
    secondsInput.value = t % 60;
  }
  if (presetDistance > 0 && presetTime > 0) calculate();
})();
