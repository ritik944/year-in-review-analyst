// The three charts under the lineage paths. All numbers come from the server (state.charts); this only draws.
import { $ } from '../dom.js';
import { state } from '../state.js';
import { buildYear } from '../yearModel.js';
import { heatChart } from './chartHeat.js';
import { loadChart, spendChart } from './chartBars.js';
import { hideTip } from './chartTip.js';

export function renderCharts() {
  hideTip();
  const charts = state.charts;
  if (!charts) return $('charts').replaceChildren();
  const { months } = buildYear(state.energy, state.coverage ?? [], []);
  $('charts').replaceChildren(heatChart(charts.days, charts.activity), loadChart(charts.load, months), spendChart(charts.spend));
}
