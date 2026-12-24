/*!
 * sportfitfile.com — activity format conversion
 * GPX / TCX / CSV / JSON readers and writers plus FIT import and export,
 * all built on one intermediate "activity" shape.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./fit.js'));
  } else {
    root.Formats = factory(root.Fit);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Fit) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Minimal XML reader (works in the browser and in Node)
   * ------------------------------------------------------------------ */

  function decodeEntities(str) {
    return String(str).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (match, entity) {
      switch (entity) {
        case 'amp': return '&';
        case 'lt': return '<';
        case 'gt': return '>';
        case 'quot': return '"';
        case 'apos': return "'";
        default:
          if (entity.charAt(0) === '#') {
            var code = entity.charAt(1) === 'x' || entity.charAt(1) === 'X'
              ? parseInt(entity.slice(2), 16)
              : parseInt(entity.slice(1), 10);
            if (!isNaN(code) && code >= 0 && code <= 0x10ffff) {
              try { return String.fromCodePoint(code); } catch (e) { return match; }
            }
          }
          return match;
      }
    });
  }

  function localName(name) {
    var idx = name.indexOf(':');
    return idx === -1 ? name : name.slice(idx + 1);
  }

  function parseAttributes(source) {
    var attrs = {};
    var re = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = re.exec(source)) !== null) {
      var value = m[3] !== undefined ? m[3] : m[4];
      attrs[localName(m[1])] = decodeEntities(value);
    }
    return attrs;
  }

  /**
   * Parses XML into { name, attrs, children, text } nodes.
   * Namespace prefixes are stripped from names.
   */
  function parseXml(text) {
    var rootNode = { name: '#document', attrs: {}, children: [], text: '' };
    var stack = [rootNode];
    var i = 0;
    var len = text.length;

    while (i < len) {
      var lt = text.indexOf('<', i);
      if (lt === -1) {
        appendText(stack[stack.length - 1], text.slice(i));
        break;
      }
      if (lt > i) appendText(stack[stack.length - 1], text.slice(i, lt));

      if (text.startsWith('<!--', lt)) {
        var endComment = text.indexOf('-->', lt);
        i = endComment === -1 ? len : endComment + 3;
        continue;
      }
      if (text.startsWith('<![CDATA[', lt)) {
        var endCdata = text.indexOf(']]>', lt);
        var cdata = text.slice(lt + 9, endCdata === -1 ? len : endCdata);
        appendRawText(stack[stack.length - 1], cdata);
        i = endCdata === -1 ? len : endCdata + 3;
        continue;
      }
      if (text.startsWith('<?', lt) || text.startsWith('<!', lt)) {
        var endDecl = text.indexOf('>', lt);
        i = endDecl === -1 ? len : endDecl + 1;
        continue;
      }

      var gt = findTagEnd(text, lt);
      if (gt === -1) break;
      var inner = text.slice(lt + 1, gt).trim();

      if (inner.charAt(0) === '/') {
        if (stack.length > 1) stack.pop();
        i = gt + 1;
        continue;
      }

      var selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1).trim();

      var spaceIdx = inner.search(/\s/);
      var rawName = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
      var attrSource = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
      var node = {
        name: localName(rawName),
        attrs: parseAttributes(attrSource),
        children: [],
        text: ''
      };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) stack.push(node);
      i = gt + 1;
    }

    return rootNode;
  }

  function findTagEnd(text, from) {
    var inQuote = null;
    for (var i = from + 1; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        return i;
      }
    }
    return -1;
  }

  function appendText(node, chunk) {
    var trimmed = chunk.replace(/\s+/g, ' ');
    if (trimmed.trim()) node.text += decodeEntities(trimmed);
  }

  function appendRawText(node, chunk) {
    node.text += chunk;
  }

  function childrenNamed(node, name) {
    var out = [];
    for (var i = 0; i < node.children.length; i++) {
      if (node.children[i].name === name) out.push(node.children[i]);
    }
    return out;
  }

  function child(node, name) {
    var all = childrenNamed(node, name);
    return all.length ? all[0] : null;
  }

  function childText(node, name) {
    var c = child(node, name);
    if (!c) return null;
    var value = c.text.trim();
    return value === '' ? null : value;
  }

  function childNumber(node, name) {
    var value = childText(node, name);
    if (value === null) return null;
    var num = Number(value);
    return isNaN(num) ? null : num;
  }

  /** Depth-first search for the first descendant with the given name. */
  function findDeep(node, name) {
    for (var i = 0; i < node.children.length; i++) {
      if (node.children[i].name === name) return node.children[i];
      var found = findDeep(node.children[i], name);
      if (found) return found;
    }
    return null;
  }

  function findAllDeep(node, name, out) {
    out = out || [];
    for (var i = 0; i < node.children.length; i++) {
      if (node.children[i].name === name) out.push(node.children[i]);
      findAllDeep(node.children[i], name, out);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Shared helpers
   * ------------------------------------------------------------------ */

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    var n = Number(value);
    return isNaN(n) ? null : n;
  }

  function isoTime(unixSeconds) {
    return new Date(unixSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function parseIso(text) {
    if (!text) return null;
    var ms = Date.parse(text);
    if (isNaN(ms)) return null;
    return Math.round(ms / 1000);
  }

  function escapeXml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function haversine(a, b) {
    var R = 6371008.8;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLon = (b.lon - a.lon) * toRad;
    var lat1 = a.lat * toRad;
    var lat2 = b.lat * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function round(value, digits) {
    if (value === null || value === undefined || isNaN(value)) return null;
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  function emptyActivity() {
    return {
      name: null,
      sport: null,
      subSport: null,
      startTime: null,
      points: [],
      waypoints: [],
      laps: [],
      sourceFormat: null
    };
  }

  function normalizeActivity(activity) {
    var points = activity.points || [];
    var distance = 0;
    var prev = null;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p.distance === null || p.distance === undefined) {
        if (prev && p.lat !== null && p.lon !== null && prev.lat !== null && prev.lon !== null) {
          distance += haversine(prev, p);
        }
        p.distance = distance;
      } else {
        distance = p.distance;
      }
      if (p.speed === null || p.speed === undefined) {
        if (prev && p.time !== null && prev.time !== null && p.time > prev.time) {
          var delta = p.distance - (prev.distance === null ? 0 : prev.distance);
          p.speed = delta >= 0 ? delta / (p.time - prev.time) : null;
        }
      }
      if (p.time !== null && p.time !== undefined) {
        if (activity.startTime === null || activity.startTime === undefined) activity.startTime = p.time;
      }
      prev = p;
    }
    return activity;
  }

  /* ------------------------------------------------------------------ *
   * GPX
   * ------------------------------------------------------------------ */

  function parseGpx(text) {
    var doc = parseXml(text);
    var gpx = findDeep(doc, 'gpx');
    if (!gpx) throw new Error('This file does not contain a <gpx> element.');

    var activity = emptyActivity();
    activity.sourceFormat = 'gpx';

    var metadata = child(gpx, 'metadata');
    if (metadata) {
      var metaName = childText(metadata, 'name');
      if (metaName) activity.name = metaName;
      var metaTime = parseIso(childText(metadata, 'time'));
      if (metaTime !== null) activity.startTime = metaTime;
    }

    var waypoints = childrenNamed(gpx, 'wpt');
    for (var w = 0; w < waypoints.length; w++) {
      activity.waypoints.push({
        lat: num(waypoints[w].attrs.lat),
        lon: num(waypoints[w].attrs.lon),
        ele: childNumber(waypoints[w], 'ele'),
        name: childText(waypoints[w], 'name'),
        time: parseIso(childText(waypoints[w], 'time'))
      });
    }

    var tracks = childrenNamed(gpx, 'trk');
    var routes = childrenNamed(gpx, 'rte');

    if (tracks.length) {
      for (var t = 0; t < tracks.length; t++) {
        var trk = tracks[t];
        var name = childText(trk, 'name');
        if (name && !activity.name) activity.name = name;
        var type = childText(trk, 'type');
        if (type && !activity.sport) activity.sport = type;
        var segs = childrenNamed(trk, 'trkseg');
        for (var s = 0; s < segs.length; s++) {
          var pts = childrenNamed(segs[s], 'trkpt');
          for (var i = 0; i < pts.length; i++) activity.points.push(gpxPoint(pts[i]));
        }
      }
    } else if (routes.length) {
      for (var r = 0; r < routes.length; r++) {
        var rte = routes[r];
        var rname = childText(rte, 'name');
        if (rname && !activity.name) activity.name = rname;
        var rpts = childrenNamed(rte, 'rtept');
        for (var j = 0; j < rpts.length; j++) activity.points.push(gpxPoint(rpts[j]));
      }
    } else if (waypoints.length) {
      for (var k = 0; k < waypoints.length; k++) {
        activity.points.push({
          lat: num(waypoints[k].attrs.lat),
          lon: num(waypoints[k].attrs.lon),
          ele: childNumber(waypoints[k], 'ele'),
          time: parseIso(childText(waypoints[k], 'time')),
          hr: null, cad: null, power: null, speed: null, distance: null, temp: null
        });
      }
    }

    return normalizeActivity(activity);
  }

  function gpxPoint(node) {
    var point = {
      lat: num(node.attrs.lat),
      lon: num(node.attrs.lon),
      ele: childNumber(node, 'ele'),
      time: parseIso(childText(node, 'time')),
      hr: null,
      cad: null,
      power: null,
      speed: null,
      distance: null,
      temp: null
    };

    var ext = child(node, 'extensions');
    if (ext) {
      var tpx = findDeep(ext, 'TrackPointExtension') || ext;
      point.hr = childNumber(tpx, 'hr');
      point.cad = childNumber(tpx, 'cad');
      point.speed = childNumber(tpx, 'speed');
      point.temp = childNumber(tpx, 'atemp');
      var watts = findDeep(ext, 'Watts');
      if (watts) point.power = num(watts.text.trim());
      if (point.hr === null) point.hr = childNumber(ext, 'hr');
      if (point.cad === null) point.cad = childNumber(ext, 'cad');
      if (point.power === null) point.power = childNumber(ext, 'power');
    }
    return point;
  }

  function writeGpx(activity, options) {
    var opts = options || {};
    var lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<gpx version="1.1" creator="sportfitfile.com" xmlns="http://www.topografix.com/GPX/1/1"' +
      ' xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"' +
      ' xmlns:power="http://www.garmin.com/xmlschemas/PowerExtension/v1">');
    lines.push('  <metadata>');
    if (activity.name) lines.push('    <name>' + escapeXml(activity.name) + '</name>');
    if (activity.startTime) lines.push('    <time>' + isoTime(activity.startTime) + '</time>');
    lines.push('  </metadata>');

    for (var w = 0; w < (activity.waypoints || []).length; w++) {
      var wp = activity.waypoints[w];
      lines.push('  <wpt lat="' + round(wp.lat, 7) + '" lon="' + round(wp.lon, 7) + '">');
      if (wp.ele !== null && wp.ele !== undefined) lines.push('    <ele>' + round(wp.ele, 2) + '</ele>');
      if (wp.name) lines.push('    <name>' + escapeXml(wp.name) + '</name>');
      lines.push('  </wpt>');
    }

    lines.push('  <trk>');
    if (activity.name) lines.push('    <name>' + escapeXml(activity.name) + '</name>');
    if (activity.sport) lines.push('    <type>' + escapeXml(activity.sport) + '</type>');
    lines.push('    <trkseg>');

    for (var i = 0; i < activity.points.length; i++) {
      var p = activity.points[i];
      if (p.lat === null || p.lon === null) continue;
      lines.push('      <trkpt lat="' + round(p.lat, 7) + '" lon="' + round(p.lon, 7) + '">');
      if (p.ele !== null && p.ele !== undefined) lines.push('        <ele>' + round(p.ele, 2) + '</ele>');
      if (p.time !== null && p.time !== undefined) lines.push('        <time>' + isoTime(p.time) + '</time>');
      var hasExt = p.hr !== null || p.cad !== null || p.speed !== null || p.power !== null || p.temp !== null;
      if (hasExt && !opts.minimal) {
        lines.push('        <extensions>');
        if (p.hr !== null || p.cad !== null || p.speed !== null || p.temp !== null) {
          lines.push('          <gpxtpx:TrackPointExtension>');
          if (p.temp !== null) lines.push('            <gpxtpx:atemp>' + round(p.temp, 1) + '</gpxtpx:atemp>');
          if (p.hr !== null) lines.push('            <gpxtpx:hr>' + Math.round(p.hr) + '</gpxtpx:hr>');
          if (p.cad !== null) lines.push('            <gpxtpx:cad>' + Math.round(p.cad) + '</gpxtpx:cad>');
          if (p.speed !== null) lines.push('            <gpxtpx:speed>' + round(p.speed, 3) + '</gpxtpx:speed>');
          lines.push('          </gpxtpx:TrackPointExtension>');
        }
        if (p.power !== null) lines.push('          <power:Watts>' + Math.round(p.power) + '</power:Watts>');
        lines.push('        </extensions>');
      }
      lines.push('      </trkpt>');
    }

    lines.push('    </trkseg>');
    lines.push('  </trk>');
    lines.push('</gpx>');
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ *
   * TCX
   * ------------------------------------------------------------------ */

  function parseTcx(text) {
    var doc = parseXml(text);
    var db = findDeep(doc, 'TrainingCenterDatabase');
    if (!db) throw new Error('This file does not contain a <TrainingCenterDatabase> element.');

    var activity = emptyActivity();
    activity.sourceFormat = 'tcx';

    var activities = findAllDeep(db, 'Activity');
    var courses = findAllDeep(db, 'Course');

    if (activities.length) {
      for (var a = 0; a < activities.length; a++) {
        var act = activities[a];
        if (act.attrs.Sport && !activity.sport) activity.sport = act.attrs.Sport.toLowerCase();
        var id = childText(act, 'Id');
        if (id && !activity.name) activity.name = id;
        var laps = childrenNamed(act, 'Lap');
        for (var l = 0; l < laps.length; l++) {
          var lap = laps[l];
          var lapStart = parseIso(lap.attrs.StartTime);
          var tracks = childrenNamed(lap, 'Track');
          for (var t = 0; t < tracks.length; t++) {
            var tps = childrenNamed(tracks[t], 'Trackpoint');
            for (var i = 0; i < tps.length; i++) {
              var point = tcxPoint(tps[i]);
              if (point.time === null && lapStart !== null && i === 0) point.time = lapStart;
              activity.points.push(point);
            }
          }
        }
      }
    } else if (courses.length) {
      for (var c = 0; c < courses.length; c++) {
        var course = courses[c];
        var cname = childText(course, 'Name');
        if (cname && !activity.name) activity.name = cname;
        var ctracks = findAllDeep(course, 'Track');
        for (var ct = 0; ct < ctracks.length; ct++) {
          var ctps = childrenNamed(ctracks[ct], 'Trackpoint');
          for (var j = 0; j < ctps.length; j++) activity.points.push(tcxPoint(ctps[j]));
        }
      }
    } else {
      throw new Error('No <Activity> or <Course> element was found in this TCX file.');
    }

    return normalizeActivity(activity);
  }

  function tcxPoint(node) {
    var point = {
      lat: null,
      lon: null,
      ele: childNumber(node, 'AltitudeMeters'),
      time: parseIso(childText(node, 'Time')),
      hr: null,
      cad: childNumber(node, 'Cadence'),
      power: null,
      speed: null,
      distance: childNumber(node, 'DistanceMeters'),
      temp: null
    };

    var position = child(node, 'Position');
    if (position) {
      point.lat = childNumber(position, 'LatitudeDegrees');
      point.lon = childNumber(position, 'LongitudeDegrees');
    }

    var hrNode = child(node, 'HeartRateBpm');
    if (hrNode) point.hr = childNumber(hrNode, 'Value');

    var ext = child(node, 'Extensions');
    if (ext) {
      var tpx = findDeep(ext, 'TPX') || ext;
      point.speed = childNumber(tpx, 'Speed');
      point.power = childNumber(tpx, 'Watts');
      if (point.cad === null) point.cad = childNumber(tpx, 'RunCadence');
    }
    return point;
  }

  function writeTcx(activity, options) {
    var opts = options || {};
    var sport = mapSportToTcx(activity.sport);
    var points = activity.points;
    var start = activity.startTime || (points.length && points[0].time) || Math.round(Date.now() / 1000);
    var end = points.length ? points[points.length - 1].time : start;
    var totalTime = end && start ? Math.max(0, end - start) : 0;
    var totalDistance = points.length ? (points[points.length - 1].distance || 0) : 0;
    var maxSpeed = 0;
    for (var i = 0; i < points.length; i++) {
      if (points[i].speed && points[i].speed > maxSpeed) maxSpeed = points[i].speed;
    }

    var lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"' +
      ' xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">');
    lines.push('  <Activities>');
    lines.push('    <Activity Sport="' + escapeXml(sport) + '">');
    lines.push('      <Id>' + isoTime(start) + '</Id>');
    lines.push('      <Lap StartTime="' + isoTime(start) + '">');
    lines.push('        <TotalTimeSeconds>' + round(totalTime, 3) + '</TotalTimeSeconds>');
    lines.push('        <DistanceMeters>' + round(totalDistance, 2) + '</DistanceMeters>');
    lines.push('        <MaximumSpeed>' + round(maxSpeed, 3) + '</MaximumSpeed>');
    lines.push('        <Calories>0</Calories>');
    lines.push('        <Track>');

    for (var p = 0; p < points.length; p++) {
      var pt = points[p];
      lines.push('          <Trackpoint>');
      if (pt.time !== null && pt.time !== undefined) {
        lines.push('            <Time>' + isoTime(pt.time) + '</Time>');
      }
      if (pt.lat !== null && pt.lon !== null) {
        lines.push('            <Position>');
        lines.push('              <LatitudeDegrees>' + round(pt.lat, 7) + '</LatitudeDegrees>');
        lines.push('              <LongitudeDegrees>' + round(pt.lon, 7) + '</LongitudeDegrees>');
        lines.push('            </Position>');
      }
      if (pt.ele !== null && pt.ele !== undefined) {
        lines.push('            <AltitudeMeters>' + round(pt.ele, 2) + '</AltitudeMeters>');
      }
      if (pt.distance !== null && pt.distance !== undefined) {
        lines.push('            <DistanceMeters>' + round(pt.distance, 2) + '</DistanceMeters>');
      }
      if (pt.hr !== null && pt.hr !== undefined) {
        lines.push('            <HeartRateBpm><Value>' + Math.round(pt.hr) + '</Value></HeartRateBpm>');
      }
      if (pt.cad !== null && pt.cad !== undefined) {
        lines.push('            <Cadence>' + Math.round(pt.cad) + '</Cadence>');
      }
      if (!opts.minimal && (pt.speed !== null || pt.power !== null)) {
        lines.push('            <Extensions>');
        lines.push('              <ns3:TPX>');
        if (pt.speed !== null && pt.speed !== undefined) {
          lines.push('                <ns3:Speed>' + round(pt.speed, 3) + '</ns3:Speed>');
        }
        if (pt.power !== null && pt.power !== undefined) {
          lines.push('                <ns3:Watts>' + Math.round(pt.power) + '</ns3:Watts>');
        }
        lines.push('              </ns3:TPX>');
        lines.push('            </Extensions>');
      }
      lines.push('          </Trackpoint>');
    }

    lines.push('        </Track>');
    lines.push('      </Lap>');
    lines.push('    </Activity>');
    lines.push('  </Activities>');
    lines.push('</TrainingCenterDatabase>');
    return lines.join('\n');
  }

  function mapSportToTcx(sport) {
    if (!sport) return 'Other';
    var s = String(sport).toLowerCase();
    if (s.indexOf('run') !== -1) return 'Running';
    if (s.indexOf('cycl') !== -1 || s.indexOf('bike') !== -1 || s.indexOf('ebik') !== -1) return 'Biking';
    if (s.indexOf('swim') !== -1) return 'Swimming';
    if (s.indexOf('walk') !== -1 || s.indexOf('hik') !== -1) return 'Walking';
    if (s.indexOf('row') !== -1) return 'Rowing';
    return 'Other';
  }

  /* ------------------------------------------------------------------ *
   * FIT import / export
   * ------------------------------------------------------------------ */

  function fitToActivity(model) {
    var activity = emptyActivity();
    activity.sourceFormat = 'fit';

    var session = Fit.firstRecord(model, Fit.MESG.session);
    if (session) {
      var sport = Fit.getValue(session, 5);
      var subSport = Fit.getValue(session, 6);
      if (sport !== null) activity.sport = sport;
      if (subSport !== null) activity.subSport = subSport;
    }

    var fileId = Fit.firstRecord(model, Fit.MESG.file_id);
    if (fileId) {
      var productName = Fit.getValue(fileId, 8);
      if (typeof productName === 'string' && productName) activity.name = productName;
    }

    var records = Fit.getRecords(model, Fit.MESG.record);
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var ts = Fit.getValue(rec, 253);
      var lat = Fit.getValue(rec, 0);
      var lon = Fit.getValue(rec, 1);

      var altitude = Fit.getValue(rec, 2);
      if (altitude !== null) {
        altitude = altitude / 5 - 500;
      } else {
        var enhancedAlt = Fit.getValue(rec, 78);
        altitude = enhancedAlt !== null ? enhancedAlt / 5 - 500 : null;
      }

      var speed = Fit.getValue(rec, 6);
      if (speed !== null) {
        speed = speed / 1000;
      } else {
        var enhancedSpeed = Fit.getValue(rec, 73);
        speed = enhancedSpeed !== null ? enhancedSpeed / 1000 : null;
      }

      var distance = Fit.getValue(rec, 5);
      if (distance !== null) distance = distance / 100;

      var point = {
        lat: lat !== null ? Fit.semicirclesToDegrees(lat) : null,
        lon: lon !== null ? Fit.semicirclesToDegrees(lon) : null,
        ele: altitude,
        time: ts !== null ? Fit.fitToUnix(ts) : null,
        hr: Fit.getValue(rec, 3),
        cad: Fit.getValue(rec, 4),
        power: Fit.getValue(rec, 7),
        speed: speed,
        distance: distance,
        temp: Fit.getValue(rec, 13)
      };
      activity.points.push(point);
    }

    var laps = Fit.getRecords(model, Fit.MESG.lap);
    for (var l = 0; l < laps.length; l++) {
      var lap = laps[l];
      var startTime = Fit.getValue(lap, 2);
      var totalTime = Fit.getValue(lap, 7);
      var totalDist = Fit.getValue(lap, 9);
      activity.laps.push({
        startTime: startTime !== null ? Fit.fitToUnix(startTime) : null,
        duration: totalTime !== null ? totalTime / 1000 : null,
        distance: totalDist !== null ? totalDist / 100 : null
      });
    }

    return normalizeActivity(activity);
  }

  function activityToFit(activity, options) {
    var opts = options || {};
    var points = activity.points || [];
    var records = [];

    var startUnix = activity.startTime ||
      (points.length && points[0].time !== null ? points[0].time : Math.round(Date.now() / 1000));
    var startFit = Fit.unixToFit(startUnix);

    var sportId = resolveSport(activity.sport);
    var subSportId = resolveSubSport(activity.subSport);

    /* file_id */
    records.push(Fit.makeRecord(Fit.MESG.file_id, [
      Fit.makeField(0, 'enum', 4),
      Fit.makeField(1, 'uint16', opts.manufacturer === undefined ? 255 : opts.manufacturer),
      Fit.makeField(2, 'uint16', opts.product === undefined ? 1 : opts.product),
      Fit.makeField(3, 'uint32z', 0),
      Fit.makeField(4, 'uint32', startFit),
      Fit.makeField(5, 'uint16', 1)
    ]));

    /* file_creator */
    records.push(Fit.makeRecord(Fit.MESG.file_creator, [
      Fit.makeField(0, 'uint16', 100),
      Fit.makeField(1, 'uint8', 1)
    ]));

    /* start event */
    records.push(Fit.makeRecord(Fit.MESG.event, [
      Fit.makeField(253, 'uint32', startFit),
      Fit.makeField(0, 'enum', 0),
      Fit.makeField(1, 'enum', 0),
      Fit.makeField(4, 'uint8', 0)
    ]));

    var totalAscent = 0;
    var totalDescent = 0;
    var maxSpeed = 0;
    var hrSum = 0, hrCount = 0, hrMax = 0;
    var cadSum = 0, cadCount = 0, cadMax = 0;
    var powerSum = 0, powerCount = 0, powerMax = 0;
    var prevEle = null;

    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var fields = [];
      var ts = p.time !== null && p.time !== undefined ? Fit.unixToFit(p.time) : null;
      if (ts === null) continue;
      fields.push(Fit.makeField(253, 'uint32', ts));

      if (p.lat !== null && p.lon !== null && !isNaN(p.lat) && !isNaN(p.lon)) {
        fields.push(Fit.makeField(0, 'sint32', Fit.degreesToSemicircles(p.lat)));
        fields.push(Fit.makeField(1, 'sint32', Fit.degreesToSemicircles(p.lon)));
      }
      if (p.ele !== null && p.ele !== undefined && !isNaN(p.ele)) {
        fields.push(Fit.makeField(78, 'uint32', Math.round((p.ele + 500) * 5)));
        if (prevEle !== null) {
          var diff = p.ele - prevEle;
          if (diff > 0) totalAscent += diff;
          else totalDescent -= diff;
        }
        prevEle = p.ele;
      }
      if (p.distance !== null && p.distance !== undefined) {
        fields.push(Fit.makeField(5, 'uint32', Math.round(p.distance * 100)));
      }
      if (p.speed !== null && p.speed !== undefined && !isNaN(p.speed)) {
        fields.push(Fit.makeField(73, 'uint32', Math.round(p.speed * 1000)));
        if (p.speed > maxSpeed) maxSpeed = p.speed;
      }
      if (p.hr !== null && p.hr !== undefined) {
        fields.push(Fit.makeField(3, 'uint8', Math.round(p.hr)));
        hrSum += p.hr; hrCount++;
        if (p.hr > hrMax) hrMax = p.hr;
      }
      if (p.cad !== null && p.cad !== undefined) {
        fields.push(Fit.makeField(4, 'uint8', Math.round(p.cad)));
        cadSum += p.cad; cadCount++;
        if (p.cad > cadMax) cadMax = p.cad;
      }
      if (p.power !== null && p.power !== undefined) {
        fields.push(Fit.makeField(7, 'uint16', Math.round(p.power)));
        powerSum += p.power; powerCount++;
        if (p.power > powerMax) powerMax = p.power;
      }
      if (p.temp !== null && p.temp !== undefined) {
        fields.push(Fit.makeField(13, 'sint8', Math.round(p.temp)));
      }
      records.push(Fit.makeRecord(Fit.MESG.record, fields));
    }

    var endUnix = points.length && points[points.length - 1].time !== null
      ? points[points.length - 1].time
      : startUnix;
    var endFit = Fit.unixToFit(endUnix);
    var elapsed = Math.max(0, endUnix - startUnix);
    var totalDistance = points.length ? (points[points.length - 1].distance || 0) : 0;

    /* stop event */
    records.push(Fit.makeRecord(Fit.MESG.event, [
      Fit.makeField(253, 'uint32', endFit),
      Fit.makeField(0, 'enum', 0),
      Fit.makeField(1, 'enum', 4),
      Fit.makeField(4, 'uint8', 0)
    ]));

    var lapFields = [
      Fit.makeField(253, 'uint32', endFit),
      Fit.makeField(0, 'enum', 9),
      Fit.makeField(1, 'enum', 1),
      Fit.makeField(2, 'uint32', startFit),
      Fit.makeField(7, 'uint32', Math.round(elapsed * 1000)),
      Fit.makeField(8, 'uint32', Math.round(elapsed * 1000)),
      Fit.makeField(9, 'uint32', Math.round(totalDistance * 100)),
      Fit.makeField(25, 'enum', sportId)
    ];
    if (hrCount) {
      lapFields.push(Fit.makeField(15, 'uint8', Math.round(hrSum / hrCount)));
      lapFields.push(Fit.makeField(16, 'uint8', Math.round(hrMax)));
    }
    if (cadCount) {
      lapFields.push(Fit.makeField(17, 'uint8', Math.round(cadSum / cadCount)));
      lapFields.push(Fit.makeField(18, 'uint8', Math.round(cadMax)));
    }
    if (powerCount) {
      lapFields.push(Fit.makeField(19, 'uint16', Math.round(powerSum / powerCount)));
      lapFields.push(Fit.makeField(20, 'uint16', Math.round(powerMax)));
    }
    records.push(Fit.makeRecord(Fit.MESG.lap, lapFields));

    var sessionFields = [
      Fit.makeField(253, 'uint32', endFit),
      Fit.makeField(0, 'enum', 8),
      Fit.makeField(1, 'enum', 1),
      Fit.makeField(2, 'uint32', startFit),
      Fit.makeField(5, 'enum', sportId),
      Fit.makeField(6, 'enum', subSportId),
      Fit.makeField(7, 'uint32', Math.round(elapsed * 1000)),
      Fit.makeField(8, 'uint32', Math.round(elapsed * 1000)),
      Fit.makeField(9, 'uint32', Math.round(totalDistance * 100)),
      Fit.makeField(22, 'uint16', Math.round(totalAscent)),
      Fit.makeField(23, 'uint16', Math.round(totalDescent)),
      Fit.makeField(25, 'uint16', 0),
      Fit.makeField(26, 'uint16', 1)
    ];
    if (maxSpeed > 0) {
      sessionFields.push(Fit.makeField(125, 'uint32', Math.round(maxSpeed * 1000)));
      sessionFields.push(Fit.makeField(124, 'uint32', Math.round((totalDistance / Math.max(elapsed, 1)) * 1000)));
    }
    if (hrCount) {
      sessionFields.push(Fit.makeField(16, 'uint8', Math.round(hrSum / hrCount)));
      sessionFields.push(Fit.makeField(17, 'uint8', Math.round(hrMax)));
    }
    if (cadCount) {
      sessionFields.push(Fit.makeField(18, 'uint8', Math.round(cadSum / cadCount)));
      sessionFields.push(Fit.makeField(19, 'uint8', Math.round(cadMax)));
    }
    if (powerCount) {
      sessionFields.push(Fit.makeField(20, 'uint16', Math.round(powerSum / powerCount)));
      sessionFields.push(Fit.makeField(21, 'uint16', Math.round(powerMax)));
    }
    records.push(Fit.makeRecord(Fit.MESG.session, sessionFields));

    records.push(Fit.makeRecord(Fit.MESG.activity, [
      Fit.makeField(253, 'uint32', endFit),
      Fit.makeField(0, 'uint32', Math.round(elapsed * 1000)),
      Fit.makeField(1, 'uint16', 1),
      Fit.makeField(2, 'enum', 0),
      Fit.makeField(3, 'enum', 26),
      Fit.makeField(4, 'enum', 1),
      Fit.makeField(5, 'uint32', endFit)
    ]));

    return Fit.encode({
      headerSize: 14,
      protocolVersion: 0x10,
      profileVersion: 2132,
      records: records
    });
  }

  /* Sport values from the FIT profile. Sub-sports (indoor, trail, road…) are a
     separate field, so they are not mapped here. */
  var SPORT_ALIASES = {
    generic: 0, other: 0,
    run: 1, running: 1, run_indoor: 1, treadmill_running: 1,
    bike: 2, cycling: 2, ride: 2, biking: 2, road_biking: 2, mountain_biking: 2, gravel_cycling: 2,
    transition: 3,
    fitness_equipment: 4,
    swim: 5, swimming: 5, lap_swimming: 5, open_water_swimming: 5,
    basketball: 6, soccer: 7, tennis: 8,
    training: 10, workout: 10, strength: 10,
    walk: 11, walking: 11,
    cross_country_skiing: 12, xc_ski: 12,
    ski: 13, skiing: 13, alpine_skiing: 13,
    snowboard: 14, snowboarding: 14,
    row: 15, rowing: 15,
    mountaineering: 16,
    hike: 17, hiking: 17,
    multisport: 18,
    paddle: 19, paddling: 19, kayak: 19,
    ebike: 21, e_biking: 21,
    golf: 25,
    inline_skating: 30,
    climb: 31, rock_climbing: 31,
    sailing: 32,
    surf: 38, surfing: 38
  };

  function resolveSport(sport) {
    if (sport === null || sport === undefined) return 0;
    if (typeof sport === 'number') return sport;
    var key = String(sport).toLowerCase().replace(/[\s-]+/g, '_');
    if (SPORT_ALIASES[key] !== undefined) return SPORT_ALIASES[key];
    if (/^\d+$/.test(key)) return Number(key);
    return 0;
  }

  function resolveSubSport(subSport) {
    if (subSport === null || subSport === undefined) return 0;
    if (typeof subSport === 'number') return subSport;
    var key = String(subSport).toLowerCase().replace(/[\s-]+/g, '_');
    if (/^\d+$/.test(key)) return Number(key);
    return 0;
  }

  /* ------------------------------------------------------------------ *
   * CSV / JSON
   * ------------------------------------------------------------------ */

  var CSV_COLUMNS = [
    ['time', 'Time'],
    ['lat', 'Latitude'],
    ['lon', 'Longitude'],
    ['ele', 'Altitude (m)'],
    ['distance', 'Distance (m)'],
    ['speed', 'Speed (m/s)'],
    ['hr', 'Heart Rate (bpm)'],
    ['cad', 'Cadence (rpm)'],
    ['power', 'Power (W)'],
    ['temp', 'Temperature (C)']
  ];

  function csvEscape(value) {
    if (value === null || value === undefined) return '';
    var str = String(value);
    if (/[",\n]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
    return str;
  }

  function writeCsv(activity) {
    var rows = [];
    rows.push(CSV_COLUMNS.map(function (c) { return csvEscape(c[1]); }).join(','));
    for (var i = 0; i < activity.points.length; i++) {
      var p = activity.points[i];
      var row = CSV_COLUMNS.map(function (col) {
        var value = p[col[0]];
        if (value === null || value === undefined) return '';
        if (col[0] === 'time') return isoTime(value);
        if (col[0] === 'lat' || col[0] === 'lon') return round(value, 7);
        if (col[0] === 'ele' || col[0] === 'distance') return round(value, 2);
        if (col[0] === 'speed') return round(value, 3);
        return round(value, 0);
      });
      rows.push(row.join(','));
    }
    return rows.join('\n');
  }

  function writeJson(activity) {
    var payload = {
      generator: 'sportfitfile.com',
      name: activity.name,
      sport: activity.sport,
      startTime: activity.startTime ? isoTime(activity.startTime) : null,
      pointCount: activity.points.length,
      points: activity.points.map(function (p) {
        return {
          time: p.time !== null && p.time !== undefined ? isoTime(p.time) : null,
          lat: round(p.lat, 7),
          lon: round(p.lon, 7),
          altitude: round(p.ele, 2),
          distance: round(p.distance, 2),
          speed: round(p.speed, 3),
          heartRate: p.hr === null || p.hr === undefined ? null : Math.round(p.hr),
          cadence: p.cad === null || p.cad === undefined ? null : Math.round(p.cad),
          power: p.power === null || p.power === undefined ? null : Math.round(p.power),
          temperature: p.temp === null || p.temp === undefined ? null : round(p.temp, 1)
        };
      })
    };
    return JSON.stringify(payload, null, 2);
  }

  /* ------------------------------------------------------------------ *
   * Format dispatch
   * ------------------------------------------------------------------ */

  var EXTENSIONS = {
    fit: 'fit', gpx: 'gpx', tcx: 'tcx', csv: 'csv', json: 'json'
  };

  function detectFormat(filename, text) {
    var ext = (filename || '').toLowerCase().split('.').pop();
    if (EXTENSIONS[ext]) return ext;
    if (typeof text === 'string') {
      if (text.indexOf('<TrainingCenterDatabase') !== -1) return 'tcx';
      if (text.indexOf('<gpx') !== -1) return 'gpx';
      if (text.trim().charAt(0) === '{') return 'json';
    }
    return null;
  }

  /**
   * Read any supported activity file into the intermediate activity shape.
   * `data` may be an ArrayBuffer/Uint8Array (FIT) or a string (XML).
   */
  function readActivity(data, filename) {
    var format = detectFormat(filename, typeof data === 'string' ? data : null);
    if (format === 'fit') {
      var model = Fit.parse(data);
      if (!model.headerOk) {
        throw new Error('This file is not a valid FIT file.');
      }
      var activity = fitToActivity(model);
      activity.model = model;
      return activity;
    }
    if (format === 'gpx') return parseGpx(typeof data === 'string' ? data : utf8(data));
    if (format === 'tcx') return parseTcx(typeof data === 'string' ? data : utf8(data));
    throw new Error('Unsupported file format. Expected FIT, GPX or TCX.');
  }

  function utf8(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  /** Convert an activity into the requested output format. */
  function writeActivity(activity, format, options) {
    switch (format) {
      case 'gpx': return { text: writeGpx(activity, options), mime: 'application/gpx+xml', ext: 'gpx' };
      case 'tcx': return { text: writeTcx(activity, options), mime: 'application/xml', ext: 'tcx' };
      case 'csv': return { text: writeCsv(activity), mime: 'text/csv', ext: 'csv' };
      case 'json': return { text: writeJson(activity), mime: 'application/json', ext: 'json' };
      case 'fit': return { bytes: activityToFit(activity, options), mime: 'application/octet-stream', ext: 'fit' };
      default: throw new Error('Unsupported output format: ' + format);
    }
  }

  return {
    parseXml: parseXml,
    parseGpx: parseGpx,
    parseTcx: parseTcx,
    writeGpx: writeGpx,
    writeTcx: writeTcx,
    writeCsv: writeCsv,
    writeJson: writeJson,
    fitToActivity: fitToActivity,
    activityToFit: activityToFit,
    readActivity: readActivity,
    writeActivity: writeActivity,
    detectFormat: detectFormat,
    resolveSport: resolveSport,
    resolveSubSport: resolveSubSport,
    normalizeActivity: normalizeActivity,
    haversine: haversine,
    isoTime: isoTime,
    parseIso: parseIso,
    mapSportToTcx: mapSportToTcx
  };
});
