/**
 * Maps the script names used in `tools.json` to hashed URLs.
 *
 * `?url` imports have to be literal for Vite to resolve them at build time, so
 * the table below is written out rather than generated. Each entry emits the
 * file byte for byte under `/_astro/` with a content hash in its name, which is
 * what lets `_headers` serve them as `immutable`.
 *
 * These are classic scripts that publish themselves on the global namespace and
 * rely on being loaded in order with `defer`. Do not switch them to ES modules
 * or let a bundler reorder them.
 */
import fitUrl from '../scripts/fit.js?url';
import formatsUrl from '../scripts/formats.js?url';
import uiUrl from '../scripts/ui.js?url';
import chartsUrl from '../scripts/charts.js?url';
import mapUrl from '../scripts/map.js?url';
import configUrl from '../scripts/config.js?url';
import profileDataUrl from '../scripts/profile-data.js?url';

import commonUrl from '../scripts/tools/common.js?url';
import converterUrl from '../scripts/tools/converter.js?url';
import repairUrl from '../scripts/tools/repair.js?url';
import timeAdjusterUrl from '../scripts/tools/time-adjuster.js?url';
import sportChangerUrl from '../scripts/tools/sport-changer.js?url';
import fieldStripperUrl from '../scripts/tools/field-stripper.js?url';
import trimUrl from '../scripts/tools/trim.js?url';
import mergeUrl from '../scripts/tools/merge.js?url';
import viewerUrl from '../scripts/tools/viewer.js?url';
import paceCalculatorUrl from '../scripts/tools/pace-calculator.js?url';
import gradePaceUrl from '../scripts/tools/grade-pace.js?url';

import mainCssUrl from '../styles/main.css?url';

const SCRIPTS: Record<string, string> = {
  'fit.js': fitUrl,
  'formats.js': formatsUrl,
  'ui.js': uiUrl,
  'charts.js': chartsUrl,
  'map.js': mapUrl,
  'config.js': configUrl,
  'profile-data.js': profileDataUrl,
  'tools/common.js': commonUrl,
  'tools/converter.js': converterUrl,
  'tools/repair.js': repairUrl,
  'tools/time-adjuster.js': timeAdjusterUrl,
  'tools/sport-changer.js': sportChangerUrl,
  'tools/field-stripper.js': fieldStripperUrl,
  'tools/trim.js': trimUrl,
  'tools/merge.js': mergeUrl,
  'tools/viewer.js': viewerUrl,
  'tools/pace-calculator.js': paceCalculatorUrl,
  'tools/grade-pace.js': gradePaceUrl,
};

export const stylesheetUrl = mainCssUrl;

/**
 * Resolve script names in the order given, failing the build on an unknown
 * name. A typo in `tools.json` would otherwise ship a page whose tool silently
 * does nothing.
 */
export function scriptUrls(names: string[]): string[] {
  return names.map((name) => {
    const url = SCRIPTS[name];
    if (!url) {
      throw new Error(
        `tools.json lists script "${name}", which has no entry in src/lib/assets.ts`,
      );
    }
    return url;
  });
}
