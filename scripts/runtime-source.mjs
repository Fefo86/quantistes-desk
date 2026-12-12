import {correctDealer} from './correct-dealer.mjs';
import {correctVol} from './correct-vol.mjs';
import {correctProbability} from './correct-probability.mjs';
import {correctScore} from './correct-score.mjs';
import {correctReports} from './correct-reports.mjs';
import {localMarketSource} from './local-market.mjs';
import {themeChartSource} from './theme-chart-source.mjs';

// Each correction is tested against its exact legacy source. A source change
// must fail the build if a verified correction no longer matches.
export function auditedSource(path, original) {
  return [correctVol, correctProbability, correctDealer, correctReports, correctScore]
    .reduce((src,apply)=>apply(path,src),original);
}
export function deliveredSource(node,raw){
  return themeChartSource(node.id || node.path,localMarketSource(node.path,auditedSource(node.path,raw)));
}
