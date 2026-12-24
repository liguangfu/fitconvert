/*!
 * sportfitfile.com — grade adjusted pace
 * Turns a flat pace into per-leg paces using the Minetti cost of running.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var bench = document.querySelector('.workbench[data-tool="grade-pace"]');
  if (!bench) return;

  var flatPaceInput = document.getElementById('flat-pace');
  var legsBody = document.getElementById('legs-body');
  var addLegButton = document.getElementById('add-leg');
  var runButton = document.getElementById('run');
  var resetButton = document.getElementById('reset');
  var statusNode = document.getElementById('status');
  var summaryNode = document.getElementById('summary');
  var resultNode = document.getElementById('result');
  var courseDistance = document.getElementById('course-distance');
  var courseClimb = document.getElementById('course-climb');
  var fillButton = document.getElementById('fill-from-totals');

  /* Minetti et al. metabolic cost of running, J/kg/m, i = gradient as a fraction. */
  function cost(i) {
    return 155.4 * Math.pow(i, 5) - 30.4 * Math.pow(i, 4) - 43.3 * Math.pow(i, 3) +
      46.3 * Math.pow(i, 2) + 19.5 * i + 3.6;
  }

  var FLAT_COST = cost(0);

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

  function formatPace(seconds) {
    if (!seconds || isNaN(seconds)) return '—';
    var total = Math.round(seconds);
    return Math.floor(total / 60) + ':' + (total % 60 < 10 ? '0' : '') + (total % 60);
  }

  function formatClock(seconds) {
    var total = Math.round(seconds);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function addLeg(distance, gradient) {
    var row = document.createElement('tr');

    var distanceCell = document.createElement('td');
    var distanceField = document.createElement('input');
    distanceField.type = 'number';
    distanceField.step = '0.01';
    distanceField.min = '0';
    distanceField.value = distance === undefined ? '' : String(distance);
    distanceField.setAttribute('aria-label', 'Leg distance in kilometres');
    distanceCell.appendChild(distanceField);

    var gradientCell = document.createElement('td');
    var gradientField = document.createElement('input');
    gradientField.type = 'number';
    gradientField.step = '0.1';
    gradientField.value = gradient === undefined ? '' : String(gradient);
    gradientField.setAttribute('aria-label', 'Leg gradient in percent');
    gradientCell.appendChild(gradientField);

    var paceCell = document.createElement('td');
    paceCell.className = 'num';
    paceCell.textContent = '—';

    var timeCell = document.createElement('td');
    timeCell.className = 'num';
    timeCell.textContent = '—';

    var removeCell = document.createElement('td');
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'file-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove this leg');
    remove.addEventListener('click', function () {
      if (legsBody.children.length > 1) row.remove();
      else UI.toast('At least one leg is required.', 'error');
    });
    removeCell.appendChild(remove);

    row.appendChild(distanceCell);
    row.appendChild(gradientCell);
    row.appendChild(paceCell);
    row.appendChild(timeCell);
    row.appendChild(removeCell);
    legsBody.appendChild(row);

    row.dataset.role = 'leg';
    return { row: row, distance: distanceField, gradient: gradientField, pace: paceCell, time: timeCell };
  }

  function legs() {
    return UI.$$('tr[data-role="leg"]', legsBody).map(function (row) {
      return {
        row: row,
        distance: Number(row.children[0].firstChild.value),
        gradient: Number(row.children[1].firstChild.value),
        paceCell: row.children[2],
        timeCell: row.children[3]
      };
    });
  }

  function calculate() {
    var flat = parsePace(flatPaceInput.value);
    if (!flat) {
      statusNode.textContent = 'Enter your flat pace, for example 5:00.';
      return null;
    }

    var totalDistance = 0;
    var totalTime = 0;
    var valid = true;

    legs().forEach(function (leg) {
      if (isNaN(leg.distance) || leg.distance <= 0 || isNaN(leg.gradient)) {
        leg.paceCell.textContent = '—';
        leg.timeCell.textContent = '—';
        valid = false;
        return;
      }
      var fraction = leg.gradient / 100;
      var factor = cost(fraction) / FLAT_COST;
      var pace = flat * factor;
      var time = leg.distance * pace;

      leg.paceCell.textContent = formatPace(pace);
      leg.timeCell.textContent = formatClock(time);

      totalDistance += leg.distance;
      totalTime += time;
    });

    if (!valid || totalDistance <= 0) {
      statusNode.textContent = 'Give every leg a distance and a gradient.';
      return null;
    }

    statusNode.textContent = '';

    var averagePace = totalTime / totalDistance;
    var flatTime = totalDistance * flat;
    var equivalentFlat = totalTime / flat;

    UI.renderStats(summaryNode, [
      { label: 'Course time', value: formatClock(totalTime) },
      { label: 'Average pace', value: formatPace(averagePace), unit: '/km' },
      { label: 'Flat pace', value: formatPace(flat), unit: '/km' },
      { label: 'Flat equivalent', value: equivalentFlat.toFixed(2), unit: 'km' },
      { label: 'Time lost to hills', value: formatClock(totalTime - flatTime) }
    ]);

    return {
      totalDistance: totalDistance,
      totalTime: totalTime,
      averagePace: averagePace,
      flatTime: flatTime,
      equivalentFlat: equivalentFlat
    };
  }

  addLegButton.addEventListener('click', function () { addLeg(); });

  if (fillButton) {
    fillButton.addEventListener('click', function () {
      var distance = Number(courseDistance.value);
      var climb = Number(courseClimb.value);
      if (isNaN(distance) || distance <= 0 || isNaN(climb)) {
        UI.toast('Enter the course distance and total climb first.', 'error');
        return;
      }
      legsBody.innerHTML = '';
      addLeg(distance, (climb / (distance * 1000)) * 100);
      calculate();
    });
  }

  runButton.addEventListener('click', function () {
    var result = calculate();
    if (!result) {
      UI.toast(statusNode.textContent || 'Fill in the legs first.', 'error');
      return;
    }
    UI.renderAlert(resultNode, {
      type: 'accent',
      title: 'Grade adjusted result',
      messages: [
        result.totalDistance.toFixed(2) + ' km at a flat pace of ' + formatPace(parsePace(flatPaceInput.value)) +
          ' takes ' + formatClock(result.flatTime) + ' on the flat, but ' + formatClock(result.totalTime) +
          ' on this course.'
      ],
      items: [
        'The hills make the course feel like ' + result.equivalentFlat.toFixed(2) + ' km of flat running.',
        'This uses the Minetti cost model for running. It does not apply to cycling.'
      ]
    });
  });

  resetButton.addEventListener('click', function () {
    legsBody.innerHTML = '';
    addLeg(5, 0);
    UI.clear(summaryNode);
    UI.clear(resultNode);
    statusNode.textContent = '';
  });

  addLeg(5, 0);
  if (bench.dataset.pace) flatPaceInput.value = bench.dataset.pace;
  if (bench.dataset.distance && bench.dataset.climb) {
    courseDistance.value = bench.dataset.distance;
    courseClimb.value = bench.dataset.climb;
  }
})();
