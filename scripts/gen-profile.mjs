#!/usr/bin/env node
/**
 * Regenerates site/static/js/profile-data.js from the official Garmin FIT profile.
 *
 * Usage:
 *   node scripts/gen-profile.mjs [path-or-url-to-profile.js]
 *
 * The Garmin FIT SDK is published under the FIT Protocol License, which allows
 * use in products that implement the FIT protocol. We only extract the message
 * and field naming tables needed to label decoded data.
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outFile = path.join(root, 'site/static/js/profile-data.js');

const DEFAULT_URL =
  'https://unpkg.com/@garmin/fitsdk@21.158.0/src/profile.js';

const source = process.argv[2] || DEFAULT_URL;

function fetch(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(fetch(res.headers.location));
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      })
      .on('error', reject);
  });
}

async function load() {
  if (/^https?:\/\//.test(source)) return fetch(source);
  return fs.readFileSync(source, 'utf8');
}

const raw = await load();
const cjs = raw.replace(/^export default Profile;/m, 'module.exports = Profile;');
const tmp = path.join(root, '.profile.tmp.cjs');
fs.writeFileSync(tmp, cjs);
let Profile;
try {
  Profile = (await import(pathToFileUrl(tmp))).default;
} finally {
  fs.unlinkSync(tmp);
}

function pathToFileUrl(p) {
  return new URL('file:///' + p.replace(/\\/g, '/')).href;
}

const mesgNames = {};
const fields = {};
const fieldTypes = {};

for (const [num, mesg] of Object.entries(Profile.messages)) {
  mesgNames[num] = mesg.name;
  const table = {};
  for (const [fnum, field] of Object.entries(mesg.fields)) {
    table[fnum] = [
      field.name,
      field.type,
      field.scale === undefined ? 1 : field.scale,
      field.offset || 0,
      field.units || ''
    ];
    fieldTypes[field.type] = true;
  }
  fields[num] = table;
}

const types = {};
for (const [name, table] of Object.entries(Profile.types)) {
  if (!table || typeof table !== 'object') continue;
  const values = {};
  for (const [value, label] of Object.entries(table)) {
    if (typeof label !== 'string') continue;
    values[value] = label;
  }
  if (Object.keys(values).length) types[name] = values;
}

const payload = {
  version: `${Profile.version.major}.${Profile.version.minor}.${Profile.version.patch}`,
  mesgNames,
  fields,
  types
};

const header = `/*!
 * sportfitfile.com — FIT profile naming tables
 * Derived from the Garmin FIT SDK profile ${payload.version}
 * (FIT Protocol License). Do not edit by hand:
 * regenerate with \`node scripts/gen-profile.mjs\`.
 */
`;

const body = `(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FitProfile = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  return ${JSON.stringify(payload)};
});
`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, header + body);

const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`Wrote ${outFile} (${kb} KB)`);
console.log(`  messages: ${Object.keys(mesgNames).length}`);
console.log(`  enum types: ${Object.keys(types).length}`);
