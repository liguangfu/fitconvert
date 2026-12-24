/*!
 * sportfitfile.com — sport and device changer
 * Relabels the recorded sport, sub-sport and originating device.
 */
(function () {
  'use strict';

  var UI = window.UI;
  var Fit = window.Fit;
  var ToolKit = window.ToolKit;

  var bench = document.querySelector('.workbench[data-tool="sport-changer"]');
  if (!bench) return;

  var SPORTS = [
    [0, 'Generic'], [1, 'Running'], [2, 'Cycling'], [5, 'Swimming'], [11, 'Walking'],
    [17, 'Hiking'], [15, 'Rowing'], [10, 'Training'], [4, 'Fitness equipment'],
    [18, 'Multisport'], [19, 'Paddling'], [21, 'E-biking'], [16, 'Mountaineering'],
    [12, 'Cross-country skiing'], [13, 'Alpine skiing'], [14, 'Snowboarding'],
    [31, 'Rock climbing'], [30, 'Inline skating'], [32, 'Sailing'], [38, 'Surfing'],
    [25, 'Golf'], [8, 'Tennis'], [7, 'Soccer'], [6, 'Basketball'], [3, 'Transition']
  ];

  var SUB_SPORTS = [
    [0, 'Generic'], [1, 'Treadmill'], [45, 'Indoor running'], [3, 'Trail'], [4, 'Track'],
    [7, 'Road'], [8, 'Mountain'], [6, 'Indoor cycling'], [49, 'Mixed surface'],
    [17, 'Lap swimming'], [18, 'Open water'], [14, 'Indoor rowing'], [15, 'Elliptical'],
    [20, 'Strength training'], [26, 'Cardio training']
  ];

  var MANUFACTURERS = [
    [1, 'Garmin'], [260, 'Zwift'], [265, 'Strava'], [23, 'Suunto'], [294, 'Coros'],
    [289, 'Hammerhead'], [258, 'Lezyne'], [268, 'SRAM'], [41, 'Shimano'], [7, 'Quarq'],
    [9, 'Saris'], [73, 'Wattbike'], [89, 'Tacx'], [107, 'Magene'], [115, 'iGPSPORT'],
    [267, 'Bryton'], [255, 'Other / unknown']
  ];

  var sportSelect = document.getElementById('sport');
  var subSportSelect = document.getElementById('subsport');
  var manufacturerSelect = document.getElementById('manufacturer');
  var productName = document.getElementById('product-name');
  var keepDevice = document.getElementById('keep-device');
  var deviceFields = document.getElementById('device-fields');

  function fill(select, options, selectedValue) {
    select.innerHTML = '';
    options.forEach(function (option) {
      var node = document.createElement('option');
      node.value = String(option[0]);
      node.textContent = option[1];
      select.appendChild(node);
    });
    if (selectedValue !== null && selectedValue !== undefined) {
      var exists = options.some(function (option) { return String(option[0]) === String(selectedValue); });
      if (!exists) {
        var extra = document.createElement('option');
        extra.value = String(selectedValue);
        extra.textContent = 'Value ' + selectedValue;
        select.appendChild(extra);
      }
      select.value = String(selectedValue);
    }
  }

  fill(sportSelect, SPORTS, 0);
  fill(subSportSelect, SUB_SPORTS, 0);
  fill(manufacturerSelect, MANUFACTURERS, 1);

  if (keepDevice && deviceFields) {
    keepDevice.addEventListener('change', function () {
      UI.show(deviceFields, !keepDevice.checked);
    });
  }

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

      var session = Fit.firstRecord(entry.model, Fit.MESG.session);
      if (session) {
        var sport = Fit.getValue(session, 5);
        var subSport = Fit.getValue(session, 6);
        if (sport !== null) fill(sportSelect, SPORTS, sport);
        if (subSport !== null) fill(subSportSelect, SUB_SPORTS, subSport);
      }
      var fileId = Fit.firstRecord(entry.model, Fit.MESG.file_id);
      if (fileId) {
        var manufacturer = Fit.getValue(fileId, 1);
        if (manufacturer !== null) fill(manufacturerSelect, MANUFACTURERS, manufacturer);
        var name = Fit.getValue(fileId, 8);
        if (typeof name === 'string') productName.value = name;
      }

      benchApi.showOptions(true);
      benchApi.enable(true);
    },
    onReset: function () { entry = null; }
  });

  benchApi.runButton.addEventListener('click', function () {
    if (!entry) return;

    var model = Fit.parse(entry.bytes);
    var sport = Number(sportSelect.value);
    var subSport = Number(subSportSelect.value);
    var changes = [];

    Fit.getRecords(model, Fit.MESG.session).forEach(function (session) {
      Fit.setValue(session, 5, sport, 'enum');
      Fit.setValue(session, 6, subSport, 'enum');
    });
    Fit.getRecords(model, Fit.MESG.lap).forEach(function (lap) {
      Fit.setValue(lap, 25, sport, 'enum');
      Fit.setValue(lap, 39, subSport, 'enum');
    });
    changes.push('sport set to ' + sportSelect.options[sportSelect.selectedIndex].textContent);

    if (!keepDevice || !keepDevice.checked) {
      var manufacturer = Number(manufacturerSelect.value);
      var name = (productName.value || '').trim();

      var fileId = Fit.firstRecord(model, Fit.MESG.file_id);
      if (fileId) {
        Fit.setValue(fileId, 1, manufacturer, 'uint16');
        if (name) Fit.setValue(fileId, 8, name, 'string');
      }
      Fit.getRecords(model, Fit.MESG.device_info).forEach(function (device) {
        Fit.setValue(device, 2, manufacturer, 'uint16');
        if (name) Fit.setValue(device, 27, name, 'string');
      });
      changes.push('device set to ' + manufacturerSelect.options[manufacturerSelect.selectedIndex].textContent +
        (name ? ' (' + name + ')' : ''));
    }

    var bytes = Fit.encode(model);
    var filename = UI.baseName(entry.name) + '-relabelled.fit';
    UI.download(bytes, filename, 'application/octet-stream');

    UI.renderAlert(benchApi.resultNode, {
      type: 'success',
      title: 'Activity relabelled',
      messages: ['Saved as ' + filename + '.'],
      items: changes
    });
  });
})();
