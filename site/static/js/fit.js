/*!
 * sportfitfile.com — FIT binary codec
 * Lossless parse -> edit -> re-encode for Garmin FIT activity files.
 * Runs in the browser and in Node. No dependencies.
 *
 * The model keeps every record self-describing (each data record carries its own
 * field list, base types and raw bytes), so edits never lose data that this
 * library does not understand.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Fit = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Constants
   * ------------------------------------------------------------------ */

  /** Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z). */
  var FIT_EPOCH = 631065600;
  var SEMICIRCLE_TO_DEG = 180 / 2147483648;

  var MESG = {
    file_id: 0,
    capabilities: 1,
    device_settings: 2,
    user_profile: 3,
    hrm_profile: 4,
    zones_target: 7,
    hr_zone: 8,
    power_zone: 9,
    met_zone: 10,
    sport: 12,
    goal: 15,
    session: 18,
    lap: 19,
    record: 20,
    event: 21,
    device_info: 23,
    workout: 26,
    workout_step: 27,
    schedule: 28,
    location: 29,
    weight_scale: 30,
    activity: 34,
    file_creator: 49,
    timestamp_correlation: 162,
    field_description: 206,
    developer_data_id: 207
  };

  /* Base type id -> definition. Ids are the low 5 bits of the base type byte
     found in a definition message (the high bit is a legacy marker). */
  var BASE_TYPES = {
    0: { name: 'enum', size: 1, invalid: 0xff, byte: 0x00 },
    1: { name: 'sint8', size: 1, invalid: 0x7f, byte: 0x01 },
    2: { name: 'uint8', size: 1, invalid: 0xff, byte: 0x02 },
    3: { name: 'sint16', size: 2, invalid: 0x7fff, byte: 0x83 },
    4: { name: 'uint16', size: 2, invalid: 0xffff, byte: 0x84 },
    5: { name: 'sint32', size: 4, invalid: 0x7fffffff, byte: 0x85 },
    6: { name: 'uint32', size: 4, invalid: 0xffffffff, byte: 0x86 },
    7: { name: 'string', size: 1, invalid: 0x00, byte: 0x07 },
    8: { name: 'float32', size: 4, invalid: 0xffffffff, byte: 0x88 },
    9: { name: 'float64', size: 8, invalid: null, byte: 0x89 },
    10: { name: 'uint8z', size: 1, invalid: 0x00, byte: 0x0a },
    11: { name: 'uint16z', size: 2, invalid: 0x0000, byte: 0x8b },
    12: { name: 'uint32z', size: 4, invalid: 0x00000000, byte: 0x8c },
    13: { name: 'byte', size: 1, invalid: 0xff, byte: 0x0d },
    14: { name: 'sint64', size: 8, invalid: null, byte: 0x8e },
    15: { name: 'uint64', size: 8, invalid: null, byte: 0x8f },
    16: { name: 'uint64z', size: 8, invalid: null, byte: 0x90 }
  };

  var BASE_TYPE_BY_NAME = {};
  Object.keys(BASE_TYPES).forEach(function (id) {
    BASE_TYPE_BY_NAME[BASE_TYPES[id].name] = Number(id);
  });

  /* ------------------------------------------------------------------ *
   * CRC (FIT's nibble-table CRC-16)
   * ------------------------------------------------------------------ */

  var CRC_TABLE = [
    0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
    0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400
  ];

  function crc16(bytes, start, end) {
    var crc = 0;
    for (var i = start; i < end; i++) {
      var value = bytes[i] & 0xff;
      var tmp = CRC_TABLE[crc & 0xf];
      crc = (crc >> 4) & 0x0fff;
      crc = crc ^ tmp ^ CRC_TABLE[value & 0xf];
      tmp = CRC_TABLE[crc & 0xf];
      crc = (crc >> 4) & 0x0fff;
      crc = crc ^ tmp ^ CRC_TABLE[(value >> 4) & 0xf];
    }
    return crc & 0xffff;
  }

  /* ------------------------------------------------------------------ *
   * Primitive readers / writers
   * ------------------------------------------------------------------ */

  function isInvalid(baseTypeId, value) {
    var def = BASE_TYPES[baseTypeId];
    if (!def || def.invalid === null) return false;
    if (typeof value !== 'number') return false;
    return value === def.invalid;
  }

  function readOne(dv, offset, baseTypeId, little) {
    switch (baseTypeId) {
      case 0: return dv.getUint8(offset);
      case 1: return dv.getInt8(offset);
      case 2: return dv.getUint8(offset);
      case 3: return dv.getInt16(offset, little);
      case 4: return dv.getUint16(offset, little);
      case 5: return dv.getInt32(offset, little);
      case 6: return dv.getUint32(offset, little);
      case 7: return dv.getUint8(offset);
      case 8: return dv.getFloat32(offset, little);
      case 9: return dv.getFloat64(offset, little);
      case 10: return dv.getUint8(offset);
      case 11: return dv.getUint16(offset, little);
      case 12: return dv.getUint32(offset, little);
      case 13: return dv.getUint8(offset);
      case 14: return bigToNumber(dv.getBigInt64(offset, little));
      case 15: return bigToNumber(dv.getBigUint64(offset, little));
      case 16: return bigToNumber(dv.getBigUint64(offset, little));
      default: return null;
    }
  }

  function bigToNumber(big) {
    if (typeof big !== 'bigint') return Number(big);
    if (big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number(big);
    }
    return big.toString();
  }

  function writeOne(dv, offset, baseTypeId, value, little) {
    var def = BASE_TYPES[baseTypeId];
    var v = value;
    if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) {
      v = def.invalid === null ? 0 : def.invalid;
    }
    if (typeof v === 'string') v = Number(v);
    switch (baseTypeId) {
      case 0: dv.setUint8(offset, clamp(v, 0, 255)); break;
      case 1: dv.setInt8(offset, clamp(v, -128, 127)); break;
      case 2: dv.setUint8(offset, clamp(v, 0, 255)); break;
      case 3: dv.setInt16(offset, clamp(v, -32768, 32767), little); break;
      case 4: dv.setUint16(offset, clamp(v, 0, 65535), little); break;
      case 5: dv.setInt32(offset, clamp(v, -2147483648, 2147483647), little); break;
      case 6: dv.setUint32(offset, clamp(v, 0, 4294967295), little); break;
      case 7: dv.setUint8(offset, clamp(v, 0, 255)); break;
      case 8: dv.setFloat32(offset, v, little); break;
      case 9: dv.setFloat64(offset, v, little); break;
      case 10: dv.setUint8(offset, clamp(v, 0, 255)); break;
      case 11: dv.setUint16(offset, clamp(v, 0, 65535), little); break;
      case 12: dv.setUint32(offset, clamp(v, 0, 4294967295), little); break;
      case 13: dv.setUint8(offset, clamp(v, 0, 255)); break;
      case 14: dv.setBigInt64(offset, BigInt(Math.trunc(v)), little); break;
      case 15: dv.setBigUint64(offset, BigInt(Math.trunc(v)), little); break;
      case 16: dv.setBigUint64(offset, BigInt(Math.trunc(v)), little); break;
      default: break;
    }
  }

  function clamp(v, min, max) {
    if (typeof v !== 'number' || isNaN(v)) return min;
    if (v < min) return min;
    if (v > max) return max;
    return Math.round(v);
  }

  var utf8Decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
  var utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  function decodeUtf8(bytes) {
    if (utf8Decoder) return utf8Decoder.decode(bytes);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function encodeUtf8(str) {
    if (utf8Encoder) return utf8Encoder.encode(str);
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Field helpers
   * ------------------------------------------------------------------ */

  function makeField(num, baseTypeName, value, options) {
    var id = BASE_TYPE_BY_NAME[baseTypeName];
    if (id === undefined) throw new Error('Unknown FIT base type: ' + baseTypeName);
    var def = BASE_TYPES[id];
    var opts = options || {};
    var field = {
      num: num,
      baseType: id,
      baseTypeByte: def.byte,
      size: opts.size || def.size,
      little: opts.little !== false,
      value: value,
      raw: null,
      dirty: true,
      name: opts.name || null
    };
    if (typeof value === 'string' && baseTypeName === 'string') {
      field.size = opts.size || Math.max(1, encodeUtf8(value).length + 1);
    }
    if (baseTypeName === 'byte' && value instanceof Uint8Array) {
      field.size = opts.size || value.length;
    }
    return field;
  }

  function fieldCount(field) {
    var def = BASE_TYPES[field.baseType];
    if (!def) return 0;
    if (field.baseType === 7 || field.baseType === 13) return 1;
    return Math.max(1, Math.floor(field.size / def.size));
  }

  function fieldIsArray(field) {
    return fieldCount(field) > 1;
  }

  function fieldValues(field) {
    if (field.value === null || field.value === undefined) return [];
    if (Array.isArray(field.value)) return field.value;
    if (field.value instanceof Uint8Array) return Array.prototype.slice.call(field.value);
    return [field.value];
  }

  function fieldToString(field) {
    var v = field.value;
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (v instanceof Uint8Array) return Array.prototype.map.call(v, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join(' ');
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  function encodeFieldBytes(field) {
    var size = field.size;
    var out = new Uint8Array(size);
    var def = BASE_TYPES[field.baseType];

    if (!field.dirty && field.raw) {
      out.set(field.raw.subarray(0, Math.min(field.raw.length, size)));
      return out;
    }

    if (field.baseType === 7) {
      var bytes = encodeUtf8(field.value === null || field.value === undefined ? '' : String(field.value));
      var n = Math.min(bytes.length, Math.max(0, size - 1));
      out.set(bytes.subarray(0, n));
      return out;
    }

    if (field.baseType === 13) {
      if (field.value instanceof Uint8Array) {
        out.set(field.value.subarray(0, Math.min(field.value.length, size)));
      }
      return out;
    }

    var dv = new DataView(out.buffer);
    var values = fieldValues(field);
    var count = fieldCount(field);
    for (var i = 0; i < count; i++) {
      var v = i < values.length ? values[i] : (def.invalid === null ? 0 : def.invalid);
      writeOne(dv, i * def.size, field.baseType, v, field.little);
    }
    return out;
  }

  function decodeFieldValue(dv, offset, baseTypeId, size, little) {
    var def = BASE_TYPES[baseTypeId];
    if (!def) return null;
    var raw = new Uint8Array(dv.buffer, dv.byteOffset + offset, size).slice();

    if (baseTypeId === 7) {
      var end = raw.indexOf(0);
      if (end < 0) end = raw.length;
      return { value: decodeUtf8(raw.subarray(0, end)), raw: raw };
    }
    if (baseTypeId === 13) {
      return { value: raw, raw: raw };
    }

    var count = Math.max(1, Math.floor(size / def.size));
    if (size % def.size !== 0) count = Math.max(1, count);
    var values = [];
    for (var i = 0; i < count; i++) {
      var readOffset = offset + i * def.size;
      if (readOffset + def.size > dv.byteOffset + dv.byteLength) break;
      values.push(readOne(dv, readOffset, baseTypeId, little));
    }
    return { value: count === 1 ? values[0] : values, raw: raw };
  }

  /* ------------------------------------------------------------------ *
   * Parsing
   * ------------------------------------------------------------------ */

  function readHeader(bytes) {
    if (bytes.length < 12) return null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var size = dv.getUint8(0);
    if (size < 12 || size > 64) return null;
    var magic = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (magic !== '.FIT') return null;
    return {
      headerSize: size,
      protocolVersion: dv.getUint8(1),
      profileVersion: dv.getUint16(2, true),
      dataSize: dv.getUint32(4, true),
      headerCrc: size >= 14 ? dv.getUint16(12, true) : null
    };
  }

  /**
   * Parse a FIT file into an editable model.
   * Never throws on malformed input: it recovers as much as it can and reports
   * what went wrong in `problems`.
   */
  function parse(input) {
    var bytes = toUint8(input);
    var model = {
      headerSize: 14,
      protocolVersion: 0x10,
      profileVersion: 2132,
      headerCrcPresent: true,
      records: [],
      truncated: false,
      problems: [],
      sourceLength: bytes.length,
      headerOk: false,
      crcOk: null,
      dataSize: 0
    };

    var header = readHeader(bytes);
    if (!header) {
      model.problems.push({
        code: 'bad-header',
        message: 'No valid FIT file header was found. The file does not start with a 12- or 14-byte ".FIT" header.'
      });
      return model;
    }

    model.headerOk = true;
    model.headerSize = header.headerSize;
    model.protocolVersion = header.protocolVersion;
    model.profileVersion = header.profileVersion;
    model.dataSize = header.dataSize;
    model.headerCrcPresent = header.headerSize >= 14 && header.headerCrc !== 0;

    if (model.headerCrcPresent) {
      var expectedHeaderCrc = crc16(bytes, 0, 12);
      if (expectedHeaderCrc !== header.headerCrc) {
        model.problems.push({
          code: 'header-crc',
          message: 'The header checksum does not match. Some devices write a stale value here; it is safe to repair.'
        });
      }
    }

    var dataStart = header.headerSize;
    var declaredEnd = dataStart + header.dataSize;
    var availableEnd = Math.min(bytes.length, declaredEnd);
    if (bytes.length < declaredEnd) {
      model.truncated = true;
      model.problems.push({
        code: 'truncated',
        message: 'The file declares ' + header.dataSize + ' bytes of data but only ' +
          Math.max(0, bytes.length - dataStart) + ' bytes are present. The file was cut short.'
      });
    }

    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var defs = {};
    var pos = dataStart;
    var lastTimestamp = 0;
    var timestampOffset = 0;
    var recordCount = 0;

    while (pos < availableEnd) {
      var recordStart = pos;
      var headerByte = bytes[pos];

      if (headerByte & 0x80) {
        /* Compressed timestamp header: 2-bit local type, 5-bit time offset. */
        var cLocal = (headerByte >> 5) & 0x03;
        var offset = headerByte & 0x1f;
        var cDef = defs[cLocal];
        if (!cDef) {
          model.problems.push({
            code: 'missing-definition',
            message: 'A compressed record at byte ' + recordStart + ' refers to local message type ' + cLocal + ', which was never defined.',
            offset: recordStart
          });
          break;
        }
        var computed = lastTimestamp + ((offset - timestampOffset) & 0x1f);
        lastTimestamp = computed;
        timestampOffset = offset;
        var cResult = readDataRecord(dv, bytes, pos + 1, availableEnd, cDef, computed, true);
        if (!cResult) {
          model.problems.push({
            code: 'truncated-record',
            message: 'A record starting at byte ' + recordStart + ' runs past the end of the file and was dropped.',
            offset: recordStart
          });
          model.truncated = true;
          break;
        }
        pos = cResult.next;
        model.records.push(cResult.record);
        recordCount++;
        continue;
      }

      if (headerByte & 0x40) {
        var defResult = readDefinition(bytes, pos, availableEnd);
        if (!defResult) {
          model.problems.push({
            code: 'truncated-definition',
            message: 'A message definition starting at byte ' + recordStart + ' is incomplete and was dropped.',
            offset: recordStart
          });
          model.truncated = true;
          break;
        }
        defs[defResult.def.localType] = defResult.def;
        pos = defResult.next;
        continue;
      }

      var localType = headerByte & 0x0f;
      var def = defs[localType];
      if (!def) {
        model.problems.push({
          code: 'missing-definition',
          message: 'A data record at byte ' + recordStart + ' refers to local message type ' + localType + ', which was never defined.',
          offset: recordStart
        });
        break;
      }
      var result = readDataRecord(dv, bytes, pos + 1, availableEnd, def, null, false);
      if (!result) {
        model.problems.push({
          code: 'truncated-record',
          message: 'A record starting at byte ' + recordStart + ' runs past the end of the file and was dropped.',
          offset: recordStart
        });
        model.truncated = true;
        break;
      }
      pos = result.next;
      model.records.push(result.record);
      recordCount++;

      var tsField = findField(result.record, 253);
      if (tsField && typeof tsField.value === 'number') {
        lastTimestamp = tsField.value;
        timestampOffset = tsField.value & 0x1f;
      }
    }

    /* Trailing CRC check. */
    var crcEnd = dataStart + header.dataSize;
    if (bytes.length >= crcEnd + 2) {
      var stored = dv.getUint16(crcEnd, true);
      var calculated = crc16(bytes, 0, crcEnd);
      model.crcOk = stored === calculated;
      if (!model.crcOk) {
        model.problems.push({
          code: 'crc',
          message: 'The file checksum does not match the contents. Upload platforms reject files like this until the checksum is recalculated.'
        });
      }
      if (bytes.length > crcEnd + 2) {
        model.problems.push({
          code: 'trailing-bytes',
          message: (bytes.length - crcEnd - 2) + ' unexpected bytes were found after the end of the file and will be dropped.'
        });
      }
    } else {
      model.crcOk = false;
      model.problems.push({
        code: 'missing-crc',
        message: 'The file has no closing checksum, which is why most platforms refuse to open it.'
      });
    }

    model.recordCount = recordCount;
    if (!model.records.length) {
      model.problems.push({
        code: 'no-records',
        message: 'No readable data records were found in this file.'
      });
    }
    return model;
  }

  function readDefinition(bytes, pos, limit) {
    if (pos + 6 > limit) return null;
    var headerByte = bytes[pos];
    var localType = headerByte & 0x0f;
    var hasDev = (headerByte & 0x20) !== 0;
    var architecture = bytes[pos + 2];
    var little = architecture === 0;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var globalNum = dv.getUint16(pos + 3, little);
    var numFields = bytes[pos + 5];
    var cursor = pos + 6;
    var fields = [];
    for (var i = 0; i < numFields; i++) {
      if (cursor + 3 > limit) return null;
      fields.push({
        num: bytes[cursor],
        size: bytes[cursor + 1],
        baseTypeByte: bytes[cursor + 2]
      });
      cursor += 3;
    }
    var devFields = [];
    if (hasDev) {
      if (cursor + 1 > limit) return null;
      var numDev = bytes[cursor];
      cursor += 1;
      for (var d = 0; d < numDev; d++) {
        if (cursor + 3 > limit) return null;
        devFields.push({
          num: bytes[cursor],
          size: bytes[cursor + 1],
          devDataIndex: bytes[cursor + 2]
        });
        cursor += 3;
      }
    }
    return {
      next: cursor,
      def: {
        localType: localType,
        globalNum: globalNum,
        little: little,
        fields: fields,
        devFields: devFields
      }
    };
  }

  function readDataRecord(dv, bytes, pos, limit, def, compressedTimestamp, isCompressed) {
    var cursor = pos;
    var fields = [];
    var i;

    for (i = 0; i < def.fields.length; i++) {
      var fd = def.fields[i];
      if (cursor + fd.size > limit) return null;
      var baseTypeId = fd.baseTypeByte & 0x1f;
      var decoded = decodeFieldValue(dv, cursor, baseTypeId, fd.size, def.little);
      fields.push({
        num: fd.num,
        baseType: baseTypeId,
        baseTypeByte: fd.baseTypeByte,
        size: fd.size,
        little: def.little,
        value: decoded ? decoded.value : null,
        raw: decoded ? decoded.raw : null,
        dirty: false,
        name: null
      });
      cursor += fd.size;
    }

    var devFields = [];
    for (i = 0; i < def.devFields.length; i++) {
      var dd = def.devFields[i];
      if (cursor + dd.size > limit) return null;
      var devBytes = new Uint8Array(dv.buffer, dv.byteOffset + cursor, dd.size).slice();
      devFields.push({
        num: dd.num,
        baseType: 13,
        baseTypeByte: 0x0d,
        size: dd.size,
        little: def.little,
        value: devBytes,
        raw: devBytes,
        dirty: false,
        name: null,
        devDataIndex: dd.devDataIndex
      });
      cursor += dd.size;
    }

    var record = {
      kind: 'data',
      globalNum: def.globalNum,
      localType: def.localType,
      little: def.little,
      fields: fields,
      devFields: devFields,
      compressed: !!isCompressed,
      syntheticTimestamp: false
    };

    if (isCompressed && compressedTimestamp !== null) {
      var existing = findField(record, 253);
      if (!existing) {
        record.fields.push(makeField(253, 'uint32', compressedTimestamp));
        record.syntheticTimestamp = true;
      } else if (typeof existing.value !== 'number') {
        existing.value = compressedTimestamp;
        existing.dirty = true;
      }
    }

    return { next: cursor, record: record };
  }

  function toUint8(input) {
    if (input instanceof Uint8Array) return input;
    if (typeof ArrayBuffer !== 'undefined' && input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (Array.isArray(input)) return new Uint8Array(input);
    throw new Error('Expected an ArrayBuffer or Uint8Array');
  }

  /* ------------------------------------------------------------------ *
   * Encoding
   * ------------------------------------------------------------------ */

  function signatureOf(record) {
    var parts = [record.globalNum, record.little ? 0 : 1];
    var i;
    for (i = 0; i < record.fields.length; i++) {
      var f = record.fields[i];
      parts.push(f.num + ':' + f.size + ':' + f.baseTypeByte);
    }
    parts.push('|');
    for (i = 0; i < (record.devFields || []).length; i++) {
      var d = record.devFields[i];
      parts.push(d.num + ':' + d.size + ':' + d.devDataIndex);
    }
    return parts.join(',');
  }

  /**
   * Re-encode a model into a valid FIT file.
   * Definition messages are emitted on demand, so records may carry any mix of
   * fields and more than 16 distinct layouts are supported.
   */
  function encode(model, options) {
    var opts = options || {};
    var headerSize = opts.headerSize === 12 ? 12 : 14;
    var chunks = [];
    var total = 0;
    var slots = new Array(16).fill(null);
    var lru = new Array(16).fill(0);
    var tick = 0;

    function push(bytes) {
      chunks.push(bytes);
      total += bytes.length;
    }

    for (var r = 0; r < model.records.length; r++) {
      var record = model.records[r];
      if (!record || record.kind === 'definition') continue;
      var sig = signatureOf(record);
      var localType = slots.indexOf(sig);
      if (localType === -1) {
        localType = slots.indexOf(null);
        if (localType === -1) {
          var min = Infinity;
          localType = 0;
          for (var s = 0; s < 16; s++) {
            if (lru[s] < min) { min = lru[s]; localType = s; }
          }
        }
        slots[localType] = sig;
        push(buildDefinition(record, localType));
      }
      lru[localType] = ++tick;
      push(buildData(record, localType));
    }

    var dataSize = total;
    var out = new Uint8Array(headerSize + dataSize + 2);
    var dv = new DataView(out.buffer);

    dv.setUint8(0, headerSize);
    dv.setUint8(1, model.protocolVersion || 0x10);
    dv.setUint16(2, model.profileVersion || 2132, true);
    dv.setUint32(4, dataSize, true);
    out[8] = 0x2e; out[9] = 0x46; out[10] = 0x49; out[11] = 0x54; /* ".FIT" */
    if (headerSize >= 14) dv.setUint16(12, crc16(out, 0, 12), true);

    var offset = headerSize;
    for (var c = 0; c < chunks.length; c++) {
      out.set(chunks[c], offset);
      offset += chunks[c].length;
    }
    dv.setUint16(headerSize + dataSize, crc16(out, 0, headerSize + dataSize), true);

    return out;
  }

  function buildDefinition(record, localType) {
    var devFields = record.devFields || [];
    var headerByte = 0x40 | (devFields.length ? 0x20 : 0) | (localType & 0x0f);
    var size = 6 + record.fields.length * 3 + (devFields.length ? 1 + devFields.length * 3 : 0);
    var out = new Uint8Array(size);
    var dv = new DataView(out.buffer);
    out[0] = headerByte;
    out[1] = 0;
    out[2] = record.little === false ? 1 : 0;
    dv.setUint16(3, record.globalNum, record.little !== false);
    out[5] = record.fields.length;
    var cursor = 6;
    for (var i = 0; i < record.fields.length; i++) {
      var f = record.fields[i];
      out[cursor] = f.num;
      out[cursor + 1] = f.size;
      out[cursor + 2] = f.baseTypeByte;
      cursor += 3;
    }
    if (devFields.length) {
      out[cursor] = devFields.length;
      cursor += 1;
      for (var d = 0; d < devFields.length; d++) {
        out[cursor] = devFields[d].num;
        out[cursor + 1] = devFields[d].size;
        out[cursor + 2] = devFields[d].devDataIndex;
        cursor += 3;
      }
    }
    return out;
  }

  function buildData(record, localType) {
    var fields = record.fields;
    var devFields = record.devFields || [];
    var size = 1;
    var i;
    for (i = 0; i < fields.length; i++) size += fields[i].size;
    for (i = 0; i < devFields.length; i++) size += devFields[i].size;

    var out = new Uint8Array(size);
    out[0] = localType & 0x0f;
    var cursor = 1;
    for (i = 0; i < fields.length; i++) {
      var bytes = encodeFieldBytes(fields[i]);
      out.set(bytes.subarray(0, Math.min(bytes.length, fields[i].size)), cursor);
      cursor += fields[i].size;
    }
    for (i = 0; i < devFields.length; i++) {
      var devBytes = encodeFieldBytes(devFields[i]);
      out.set(devBytes.subarray(0, Math.min(devBytes.length, devFields[i].size)), cursor);
      cursor += devFields[i].size;
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Model helpers
   * ------------------------------------------------------------------ */

  function findField(record, num) {
    for (var i = 0; i < record.fields.length; i++) {
      if (record.fields[i].num === num) return record.fields[i];
    }
    return null;
  }

  function getField(record, num) {
    return findField(record, num);
  }

  function getValue(record, num) {
    var f = findField(record, num);
    if (!f) return null;
    if (f.value === null || f.value === undefined) return null;
    if (typeof f.value === 'number' && isInvalid(f.baseType, f.value)) return null;
    return f.value;
  }

  /**
   * Sets a field value, creating the field when it is missing.
   * Pass `baseTypeName` (for example 'uint16') when the field may not exist
   * yet, so the created field gets the right width.
   */
  function setValue(record, num, value, baseTypeName) {
    var f = findField(record, num);
    if (!f) {
      var name = baseTypeName;
      if (!name) {
        if (num === 253) name = 'uint32';
        else if (num === 0 || num === 1) name = 'sint32';
        else name = 'uint16';
      }
      f = makeField(num, name, value);
      record.fields.push(f);
      return f;
    }
    f.value = value;
    f.dirty = true;
    return f;
  }

  function removeField(record, num) {
    var before = record.fields.length;
    record.fields = record.fields.filter(function (f) { return f.num !== num; });
    return record.fields.length !== before;
  }

  function getRecords(model, globalNum) {
    var out = [];
    for (var i = 0; i < model.records.length; i++) {
      if (model.records[i].globalNum === globalNum) out.push(model.records[i]);
    }
    return out;
  }

  function firstRecord(model, globalNum) {
    var all = getRecords(model, globalNum);
    return all.length ? all[0] : null;
  }

  function makeRecord(globalNum, fields, options) {
    var opts = options || {};
    return {
      kind: 'data',
      globalNum: globalNum,
      localType: 0,
      little: opts.little !== false,
      fields: fields || [],
      devFields: [],
      compressed: false,
      syntheticTimestamp: false
    };
  }

  function cloneRecord(record) {
    var copy = {
      kind: 'data',
      globalNum: record.globalNum,
      localType: record.localType,
      little: record.little,
      fields: [],
      devFields: [],
      compressed: false,
      syntheticTimestamp: false
    };
    for (var i = 0; i < record.fields.length; i++) {
      var f = record.fields[i];
      copy.fields.push({
        num: f.num,
        baseType: f.baseType,
        baseTypeByte: f.baseTypeByte,
        size: f.size,
        little: f.little,
        value: Array.isArray(f.value) ? f.value.slice() : (f.value instanceof Uint8Array ? f.value.slice() : f.value),
        raw: f.raw ? f.raw.slice() : null,
        dirty: f.dirty,
        name: f.name
      });
    }
    for (var d = 0; d < (record.devFields || []).length; d++) {
      var df = record.devFields[d];
      copy.devFields.push({
        num: df.num,
        baseType: df.baseType,
        baseTypeByte: df.baseTypeByte,
        size: df.size,
        little: df.little,
        value: df.value instanceof Uint8Array ? df.value.slice() : df.value,
        raw: df.raw ? df.raw.slice() : null,
        dirty: df.dirty,
        name: df.name,
        devDataIndex: df.devDataIndex
      });
    }
    return copy;
  }

  /* ------------------------------------------------------------------ *
   * Time and unit helpers
   * ------------------------------------------------------------------ */

  function fitToUnix(fitSeconds) {
    if (typeof fitSeconds !== 'number' || isNaN(fitSeconds)) return null;
    return fitSeconds + FIT_EPOCH;
  }

  function unixToFit(unixSeconds) {
    return Math.round(unixSeconds - FIT_EPOCH);
  }

  function fitToDate(fitSeconds) {
    var unix = fitToUnix(fitSeconds);
    return unix === null ? null : new Date(unix * 1000);
  }

  function dateToFit(date) {
    return unixToFit(date.getTime() / 1000);
  }

  function semicirclesToDegrees(value) {
    if (typeof value !== 'number' || isNaN(value)) return null;
    return value * SEMICIRCLE_TO_DEG;
  }

  function degreesToSemicircles(deg) {
    return Math.round(deg / SEMICIRCLE_TO_DEG);
  }

  /* ------------------------------------------------------------------ *
   * Repair
   * ------------------------------------------------------------------ */

  /**
   * Attempt to recover a damaged FIT file.
   * Returns the recovered model plus a report describing what was wrong and
   * what was salvaged.
   */
  function repair(input) {
    var bytes = toUint8(input);
    var report = {
      inputBytes: bytes.length,
      headerOk: false,
      truncated: false,
      crcOk: null,
      bytesMissing: 0,
      recordsRecovered: 0,
      recordsByType: {},
      problems: [],
      recovered: false
    };

    var working = bytes;
    var header = readHeader(bytes);

    if (!header) {
      /* Some tools prepend junk or strip the header. Look for the ".FIT"
         signature near the start of the file. */
      var magicAt = -1;
      for (var i = 0; i < Math.min(bytes.length - 4, 128); i++) {
        if (bytes[i] === 0x2e && bytes[i + 1] === 0x46 && bytes[i + 2] === 0x49 && bytes[i + 3] === 0x54) {
          magicAt = i;
          break;
        }
      }
      if (magicAt >= 12) {
        working = bytes.subarray(magicAt - 8);
        report.problems.push({
          code: 'offset-header',
          message: 'The file did not start with a FIT header. ' + (magicAt - 8) + ' leading bytes were discarded.'
        });
        header = readHeader(working);
      }
    }

    var model = parse(working);
    report.headerOk = model.headerOk;
    report.truncated = model.truncated;
    report.crcOk = model.crcOk;
    report.problems = report.problems.concat(model.problems);

    if (model.headerOk && model.truncated) {
      var declared = model.headerSize + model.dataSize;
      report.bytesMissing = Math.max(0, declared - working.length);
    }

    for (var r = 0; r < model.records.length; r++) {
      var num = model.records[r].globalNum;
      report.recordsByType[num] = (report.recordsByType[num] || 0) + 1;
    }
    report.recordsRecovered = model.records.length;
    report.recovered = model.records.length > 0;

    /* A file with no file_id message is rejected by most platforms, so add a
       minimal one when the original is missing. */
    if (report.recovered && !firstRecord(model, MESG.file_id)) {
      var now = Math.round(Date.now() / 1000);
      model.records.unshift(makeRecord(MESG.file_id, [
        makeField(0, 'enum', 4),
        makeField(1, 'uint16', 255),
        makeField(2, 'uint16', 1),
        makeField(3, 'uint32z', 0),
        makeField(4, 'uint32', unixToFit(now)),
        makeField(5, 'uint16', 1)
      ]));
      report.problems.push({
        code: 'missing-file-id',
        message: 'The file had no file identification message, so a replacement was added.'
      });
    }

    return { model: model, report: report };
  }

  /* ------------------------------------------------------------------ *
   * Summary
   * ------------------------------------------------------------------ */

  function summarize(model) {
    var summary = {
      records: model.records.length,
      recordMessages: 0,
      laps: 0,
      sessions: 0,
      events: 0,
      startTime: null,
      endTime: null,
      durationSeconds: null,
      distanceMeters: null,
      sport: null,
      subSport: null,
      manufacturer: null,
      product: null,
      deviceName: null,
      hasGps: false,
      hasHeartRate: false,
      hasPower: false,
      hasCadence: false,
      hasAltitude: false,
      totalAscent: null,
      totalDescent: null,
      avgHeartRate: null,
      maxHeartRate: null,
      avgPower: null,
      maxPower: null,
      firstTimestamp: null,
      lastTimestamp: null,
      timeZoneOffset: null
    };

    var records = getRecords(model, MESG.record);
    summary.recordMessages = records.length;
    summary.laps = getRecords(model, MESG.lap).length;
    summary.sessions = getRecords(model, MESG.session).length;
    summary.events = getRecords(model, MESG.event).length;

    var first = null;
    var last = null;
    for (var i = 0; i < records.length; i++) {
      var ts = getValue(records[i], 253);
      if (typeof ts === 'number') {
        if (first === null || ts < first) first = ts;
        if (last === null || ts > last) last = ts;
      }
      if (getValue(records[i], 0) !== null && getValue(records[i], 1) !== null) summary.hasGps = true;
      if (getValue(records[i], 3) !== null) summary.hasHeartRate = true;
      if (getValue(records[i], 7) !== null) summary.hasPower = true;
      if (getValue(records[i], 4) !== null) summary.hasCadence = true;
      if (getValue(records[i], 2) !== null || getValue(records[i], 78) !== null) summary.hasAltitude = true;
    }
    summary.firstTimestamp = first;
    summary.lastTimestamp = last;
    if (first !== null && last !== null) {
      summary.startTime = fitToDate(first);
      summary.endTime = fitToDate(last);
      summary.durationSeconds = last - first;
    }

    var session = firstRecord(model, MESG.session);
    if (session) {
      var sport = getValue(session, 5);
      var subSport = getValue(session, 6);
      if (sport !== null) summary.sport = sport;
      if (subSport !== null) summary.subSport = subSport;
      var elapsed = getValue(session, 7);
      if (typeof elapsed === 'number') summary.durationSeconds = elapsed / 1000;
      var dist = getValue(session, 9);
      if (typeof dist === 'number') summary.distanceMeters = dist / 100;
      var ascent = getValue(session, 22);
      if (typeof ascent === 'number') summary.totalAscent = ascent;
      var descent = getValue(session, 23);
      if (typeof descent === 'number') summary.totalDescent = descent;
      var avgHr = getValue(session, 16);
      if (typeof avgHr === 'number') summary.avgHeartRate = avgHr;
      var maxHr = getValue(session, 17);
      if (typeof maxHr === 'number') summary.maxHeartRate = maxHr;
      var avgPower = getValue(session, 20);
      if (typeof avgPower === 'number') summary.avgPower = avgPower;
      var maxPower = getValue(session, 21);
      if (typeof maxPower === 'number') summary.maxPower = maxPower;
    }

    var fileId = firstRecord(model, MESG.file_id);
    if (fileId) {
      var manufacturer = getValue(fileId, 1);
      if (manufacturer !== null) summary.manufacturer = manufacturer;
      var product = getValue(fileId, 2);
      if (product !== null) summary.product = product;
      var productName = getValue(fileId, 8);
      if (typeof productName === 'string' && productName) summary.deviceName = productName;
      var created = getValue(fileId, 4);
      if (typeof created === 'number' && summary.startTime === null) {
        summary.startTime = fitToDate(created);
      }
    }

    if (summary.distanceMeters === null && records.length) {
      var lastDistance = getValue(records[records.length - 1], 5);
      if (typeof lastDistance === 'number') summary.distanceMeters = lastDistance / 100;
    }

    summary.timeZoneOffset = timeZoneOffset(model);

    return summary;
  }

  /**
   * The UTC offset, in seconds, of the timezone the activity was recorded in.
   *
   * FIT timestamps are UTC. The `activity` message carries `local_timestamp`
   * (field 5) alongside `timestamp` (field 253), and the difference between
   * them is the offset the device was set to. Returns null when the file does
   * not say, in which case callers should fall back to UTC and say so.
   */
  function timeZoneOffset(model) {
    var activity = firstRecord(model, MESG.activity);
    if (!activity) return null;
    var utc = getValue(activity, 253);
    var local = getValue(activity, 5);
    if (typeof utc !== 'number' || typeof local !== 'number') return null;
    var offset = local - utc;
    /* Real offsets sit inside -12:00..+14:00; anything else is bad data. */
    if (offset < -43200 || offset > 50400) return null;
    return offset;
  }

  /* ------------------------------------------------------------------ *
   * Public API
   * ------------------------------------------------------------------ */

  return {
    FIT_EPOCH: FIT_EPOCH,
    MESG: MESG,
    BASE_TYPES: BASE_TYPES,
    BASE_TYPE_BY_NAME: BASE_TYPE_BY_NAME,

    parse: parse,
    encode: encode,
    repair: repair,
    summarize: summarize,
    timeZoneOffset: timeZoneOffset,

    crc16: crc16,
    readHeader: readHeader,

    makeField: makeField,
    makeRecord: makeRecord,
    cloneRecord: cloneRecord,

    findField: findField,
    getField: getField,
    getValue: getValue,
    setValue: setValue,
    removeField: removeField,
    getRecords: getRecords,
    firstRecord: firstRecord,

    fieldValues: fieldValues,
    fieldIsArray: fieldIsArray,
    fieldToString: fieldToString,
    isInvalid: isInvalid,

    fitToUnix: fitToUnix,
    unixToFit: unixToFit,
    fitToDate: fitToDate,
    dateToFit: dateToFit,
    semicirclesToDegrees: semicirclesToDegrees,
    degreesToSemicircles: degreesToSemicircles
  };
});
