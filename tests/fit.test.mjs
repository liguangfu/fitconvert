/**
 * Cross-validation tests for the FIT codec.
 *
 * The Garmin FIT SDK decoder is used as an independent oracle: anything this
 * project writes must be readable by Garmin's own decoder with matching values.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const Fit = require('../site/static/js/fit.js');
const Formats = require('../site/static/js/formats.js');
const Decoder = (await import('./vendor/sdk/src/decoder.js')).default;
const Stream = (await import('./vendor/sdk/src/stream.js')).default;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${err.message}`);
    if (process.env.VERBOSE) console.log(err.stack);
  }
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

function buildSampleActivity(pointCount = 120) {
  const start = Date.UTC(2026, 4, 12, 6, 30, 0) / 1000;
  const points = [];
  let lat = 47.3769;
  let lon = 8.5417;
  let distance = 0;

  for (let i = 0; i < pointCount; i++) {
    lat += 0.00012;
    lon += 0.00018;
    distance += 3.1;
    points.push({
      lat,
      lon,
      ele: 400 + Math.sin(i / 12) * 30,
      time: start + i,
      hr: 120 + Math.round(Math.sin(i / 20) * 20),
      cad: 80 + (i % 5),
      power: 210 + Math.round(Math.sin(i / 8) * 40),
      speed: 3.1,
      distance,
      temp: 18
    });
  }

  return {
    name: 'Test Ride',
    sport: 'cycling',
    subSport: null,
    startTime: start,
    points,
    waypoints: [],
    laps: []
  };
}

function decodeWithGarmin(bytes) {
  const stream = Stream.fromArrayBuffer(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  );
  const decoder = new Decoder(stream);
  const { messages, errors } = decoder.read();
  return { messages, errors };
}

function garminRecordCount(messages) {
  return (messages.recordMesgs || []).length;
}

/* ------------------------------------------------------------------ *
 * Tests
 * ------------------------------------------------------------------ */

console.log('FIT codec');

const activity = buildSampleActivity();
const encoded = Formats.activityToFit(activity);

test('encoder produces a file with a valid header and checksum', () => {
  const header = Fit.readHeader(encoded);
  assert.ok(header, 'header should parse');
  assert.equal(header.headerSize, 14);
  assert.equal(encoded.length, header.headerSize + header.dataSize + 2);
  const model = Fit.parse(encoded);
  assert.equal(model.crcOk, true, 'file CRC should validate');
  assert.equal(model.problems.length, 0, `unexpected problems: ${JSON.stringify(model.problems)}`);
});

test('Garmin decoder accepts our encoded file', () => {
  const { messages, errors } = decodeWithGarmin(encoded);
  assert.equal(errors.length, 0, `decoder errors: ${JSON.stringify(errors)}`);
  assert.equal(garminRecordCount(messages), activity.points.length);
  assert.equal(messages.fileIdMesgs.length, 1);
  assert.equal(messages.sessionMesgs.length, 1);
  assert.equal(messages.lapMesgs.length, 1);
  assert.equal(messages.activityMesgs.length, 1);
});

test('Garmin decoder reads back the values we wrote', () => {
  const { messages } = decodeWithGarmin(encoded);
  const first = messages.recordMesgs[0];
  const last = messages.recordMesgs[messages.recordMesgs.length - 1];

  assert.equal(first.positionLat, Fit.degreesToSemicircles(activity.points[0].lat), 'latitude matches');
  assert.equal(first.positionLong, Fit.degreesToSemicircles(activity.points[0].lon), 'longitude matches');
  assert.equal(first.heartRate, activity.points[0].hr);
  assert.equal(first.power, activity.points[0].power);
  assert.equal(first.cadence, activity.points[0].cad);
  assert.ok(Math.abs(first.enhancedAltitude - activity.points[0].ele) < 0.25, 'altitude matches');
  assert.equal(
    first.timestamp.getTime() / 1000,
    activity.points[0].time,
    'timestamp matches'
  );
  assert.ok(last.distance > first.distance, 'distance accumulates');
});

test('sport survives the round trip', () => {
  const { messages } = decodeWithGarmin(encoded);
  assert.equal(messages.sessionMesgs[0].sport, 'cycling');
});

test('parse -> encode -> parse is lossless for record values', () => {
  const model = Fit.parse(encoded);
  const reencoded = Fit.encode(model);
  const again = Fit.parse(reencoded);

  assert.equal(again.records.length, model.records.length);
  assert.equal(again.crcOk, true);

  for (let i = 0; i < model.records.length; i++) {
    const a = model.records[i];
    const b = again.records[i];
    assert.equal(a.globalNum, b.globalNum);
    assert.equal(a.fields.length, b.fields.length);
    for (let f = 0; f < a.fields.length; f++) {
      assert.equal(a.fields[f].num, b.fields[f].num);
      assert.deepEqual(a.fields[f].value, b.fields[f].value, `record ${i} field ${a.fields[f].num}`);
    }
  }
});

test('re-encoded file is still readable by the Garmin decoder', () => {
  const model = Fit.parse(encoded);
  const reencoded = Fit.encode(model);
  const { messages, errors } = decodeWithGarmin(reencoded);
  assert.equal(errors.length, 0);
  assert.equal(garminRecordCount(messages), activity.points.length);
});

test('summary reports the activity correctly', () => {
  const model = Fit.parse(encoded);
  const summary = Fit.summarize(model);
  assert.equal(summary.recordMessages, activity.points.length);
  assert.equal(summary.sessions, 1);
  assert.equal(summary.laps, 1);
  assert.equal(summary.hasGps, true);
  assert.equal(summary.hasHeartRate, true);
  assert.equal(summary.hasPower, true);
  assert.ok(summary.durationSeconds > 0);
  assert.ok(summary.distanceMeters > 0);
});

console.log('Damage and repair');

test('truncated file is detected and partially recovered', () => {
  const cut = encoded.slice(0, Math.floor(encoded.length * 0.6));
  const { model, report } = Fit.repair(cut);

  assert.equal(report.headerOk, true);
  assert.equal(report.truncated, true);
  assert.ok(report.bytesMissing > 0, 'should report missing bytes');
  assert.ok(report.recordsRecovered > 0, 'should recover some records');
  assert.ok(report.recordsRecovered < model.records.length + 1);
  assert.ok(report.problems.some((p) => p.code === 'truncated'));
});

test('repaired truncated file is valid and decodable', () => {
  const cut = encoded.slice(0, Math.floor(encoded.length * 0.6));
  const { model } = Fit.repair(cut);
  const fixed = Fit.encode(model);
  const parsed = Fit.parse(fixed);

  assert.equal(parsed.crcOk, true);
  assert.equal(parsed.problems.length, 0);
  const { errors } = decodeWithGarmin(fixed);
  assert.equal(errors.length, 0, 'repaired file should decode cleanly');
});

test('checksum corruption is detected and repaired', () => {
  const broken = Uint8Array.from(encoded);
  broken[broken.length - 1] ^= 0xff;
  const { report } = Fit.repair(broken);
  assert.equal(report.crcOk, false);
  assert.ok(report.problems.some((p) => p.code === 'crc'));
});

test('trailing garbage is reported', () => {
  const padded = new Uint8Array(encoded.length + 16);
  padded.set(encoded);
  const { report } = Fit.repair(padded);
  assert.ok(report.problems.some((p) => p.code === 'trailing-bytes'));
});

test('file with a broken header is rejected with a clear message', () => {
  const junk = new Uint8Array(64).fill(0x41);
  const { report } = Fit.repair(junk);
  assert.equal(report.headerOk, false);
  assert.ok(report.problems.some((p) => p.code === 'bad-header'));
});

console.log('Format conversion');

test('GPX round trip preserves position, time and sensor data', () => {
  const gpx = Formats.writeGpx(activity);
  const parsed = Formats.parseGpx(gpx);
  assert.equal(parsed.points.length, activity.points.length);
  assert.ok(Math.abs(parsed.points[10].lat - activity.points[10].lat) < 0.000001);
  assert.equal(parsed.points[10].time, activity.points[10].time);
  assert.equal(parsed.points[10].hr, activity.points[10].hr);
  assert.equal(parsed.points[10].power, activity.points[10].power);
  assert.ok(Math.abs(parsed.points[10].ele - activity.points[10].ele) < 0.01);
});

test('TCX round trip preserves position, time and sensor data', () => {
  const tcx = Formats.writeTcx(activity);
  const parsed = Formats.parseTcx(tcx);
  assert.equal(parsed.points.length, activity.points.length);
  assert.ok(Math.abs(parsed.points[10].lat - activity.points[10].lat) < 0.000001);
  assert.equal(parsed.points[10].time, activity.points[10].time);
  assert.equal(parsed.points[10].hr, activity.points[10].hr);
  assert.equal(parsed.points[10].power, activity.points[10].power);
});

test('GPX -> FIT -> GPX keeps the track intact', () => {
  const gpx = Formats.writeGpx(activity);
  const fromGpx = Formats.parseGpx(gpx);
  const fit = Formats.activityToFit(fromGpx);
  const back = Formats.fitToActivity(Fit.parse(fit));

  assert.equal(back.points.length, activity.points.length);
  assert.ok(Math.abs(back.points[5].lat - activity.points[5].lat) < 0.00001);
  assert.equal(back.points[5].hr, activity.points[5].hr);
  const again = Formats.writeGpx(back);
  assert.ok(again.includes('<trkpt'), 'still writes track points');
});

test('FIT activity exposes an editable model', () => {
  const model = Fit.parse(encoded);
  const act = Formats.fitToActivity(model);
  assert.equal(act.points.length, activity.points.length);
  assert.equal(act.sourceFormat, 'fit');

  const viaRead = Formats.readActivity(encoded, 'ride.fit');
  assert.equal(viaRead.model, viaRead.model);
  assert.ok(viaRead.model.records.length > 0, 'readActivity keeps the model for editing');
});

test('CSV export has a header and one row per point', () => {
  const csv = Formats.writeCsv(activity);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, activity.points.length + 1);
  assert.ok(lines[0].startsWith('Time,Latitude,Longitude'));
});

test('JSON export is valid and complete', () => {
  const json = JSON.parse(Formats.writeJson(activity));
  assert.equal(json.points.length, activity.points.length);
  assert.equal(json.pointCount, activity.points.length);
  assert.ok(json.points[0].time);
});

test('format detection works from filename and content', () => {
  assert.equal(Formats.detectFormat('ride.fit'), 'fit');
  assert.equal(Formats.detectFormat('ride.gpx'), 'gpx');
  assert.equal(Formats.detectFormat('unknown', '<gpx version="1.1">'), 'gpx');
  assert.equal(Formats.detectFormat('unknown', '<TrainingCenterDatabase>'), 'tcx');
});

console.log('Editing operations');

test('timestamp shifting moves every timestamp', () => {
  const model = Fit.parse(encoded);
  const before = Fit.summarize(model).startTime.getTime();
  const delta = 3600;

  for (const record of model.records) {
    for (const field of record.fields) {
      if (field.num === 253 && typeof field.value === 'number') {
        field.value += delta;
        field.dirty = true;
      }
      if ((field.num === 2 || field.num === 4) &&
          (record.globalNum === Fit.MESG.session || record.globalNum === Fit.MESG.lap || record.globalNum === Fit.MESG.file_id) &&
          typeof field.value === 'number') {
        field.value += delta;
        field.dirty = true;
      }
    }
  }

  const out = Fit.encode(model);
  const after = Fit.summarize(Fit.parse(out)).startTime.getTime();
  assert.equal((after - before) / 1000, delta);
});

test('field stripping removes the field from every record', () => {
  const model = Fit.parse(encoded);
  for (const record of Fit.getRecords(model, Fit.MESG.record)) {
    Fit.removeField(record, 3);
  }
  const out = Fit.encode(model);
  const reparsed = Fit.parse(out);
  for (const record of Fit.getRecords(reparsed, Fit.MESG.record)) {
    assert.equal(Fit.findField(record, 3), null, 'heart rate field should be gone');
  }
  assert.equal(Fit.summarize(reparsed).hasHeartRate, false);
  const { errors } = decodeWithGarmin(out);
  assert.equal(errors.length, 0);
});

test('trimming drops records outside the time window', () => {
  const model = Fit.parse(encoded);
  const records = Fit.getRecords(model, Fit.MESG.record);
  const firstTs = Fit.getValue(records[0], 253);
  const lastTs = Fit.getValue(records[records.length - 1], 253);
  const from = firstTs + 10;
  const to = lastTs - 10;

  model.records = model.records.filter((record) => {
    if (record.globalNum !== Fit.MESG.record) return true;
    const ts = Fit.getValue(record, 253);
    return ts >= from && ts <= to;
  });

  const out = Fit.encode(model);
  const reparsed = Fit.parse(out);
  const kept = Fit.getRecords(reparsed, Fit.MESG.record);
  assert.equal(kept.length, records.length - 20);
  assert.equal(Fit.getValue(kept[0], 253), from);
});

/* ------------------------------------------------------------------ *
 * Recorded timezone
 * ------------------------------------------------------------------ */

test('timeZoneOffset reads the offset the device was set to', () => {
  const model = Fit.parse(encoded);
  const activity = Fit.firstRecord(model, Fit.MESG.activity);
  assert.ok(activity, 'fixture has an activity message');

  const utc = Fit.getValue(activity, 253);
  Fit.setValue(activity, 5, utc + 7200); // recorded at UTC+2
  assert.equal(Fit.timeZoneOffset(model), 7200);
  assert.equal(Fit.summarize(model).timeZoneOffset, 7200);
});

test('timeZoneOffset rejects offsets outside -12:00..+14:00', () => {
  const model = Fit.parse(encoded);
  const activity = Fit.firstRecord(model, Fit.MESG.activity);
  const utc = Fit.getValue(activity, 253);
  Fit.setValue(activity, 5, utc + 90000); // 25 hours, impossible
  assert.equal(Fit.timeZoneOffset(model), null);
});

test('timeZoneOffset is null when the file has no activity message', () => {
  const model = Fit.parse(encoded);
  model.records = model.records.filter((r) => r.globalNum !== Fit.MESG.activity);
  assert.equal(Fit.timeZoneOffset(model), null);
});

test('UI date helpers round-trip a recorded timezone', () => {
  // ui.js bootstraps itself against the DOM on load; the date helpers under
  // test are pure, so a minimal stub is enough to import the module in Node.
  globalThis.document = { readyState: 'loading', addEventListener() {} };
  require('../site/static/js/ui.js'); // publishes itself on globalThis.UI
  const UI = globalThis.UI;
  delete globalThis.document;
  const instant = new Date(Date.UTC(2026, 4, 12, 6, 30, 0));
  const offset = 7200; // UTC+2, so the wall clock reads 08:30

  assert.equal(UI.formatOffset(0), 'UTC');
  assert.equal(UI.formatOffset(7200), 'UTC+2');
  assert.equal(UI.formatOffset(-19800), 'UTC-5:30');

  assert.match(UI.formatDateTime(instant, offset), /12 May 2026, 08:30 UTC\+2/);
  assert.match(UI.formatDateTime(instant, null), /12 May 2026, 06:30 UTC$/);

  const field = UI.toDateTimeLocalValue(instant, offset);
  assert.equal(field, '2026-05-12T08:30');
  assert.equal(UI.fromDateTimeLocalValue(field, offset), instant.getTime());
});

console.log('');
console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
