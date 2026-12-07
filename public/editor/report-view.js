// The «Проблемы» panel: the build report of «▶ Играть» (public/editor/analyze.js) — shared by the quest studio
// (constructor) and the demo block editor. Every line that names a step leads to it.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';

/** opts: {onCopy(), onPlayAnyway(), onStep(id)} */
export function renderReport(container, report, {onCopy, onPlayAnyway, onStep = null} = {}) {
  container.textContent = '';
  const errors = report.findings.filter(f => f.level === 'error').length;
  container.append(h('p', {class: `ed-issues-head ${errors ? 'se-problems' : 'se-ok'}`},
    `${t('an.title')}: ${t('an.summary', {errors, warnings: report.findings.length - errors})}`));
  if (report.robot) {
    const total = report.robot.finishes.reached.length + report.robot.finishes.never.length;
    container.append(h('p', {class: 'ed-note'}, t('an.robot', {states: report.robot.states, reached: report.robot.finishes.reached.length, total})));
  }
  for (const kind of ['build', 'run', 'logic']) {
    const list = report.findings.filter(f => f.kind === kind);
    if (!list.length) continue;
    container.append(h('h4', {}, t(`an.kind.${kind}`)), h('ul', {class: 'se-findings'}, list.map(f => {
      const step = f.params?.step || f.params?.node;
      return h('li', {class: f.level === 'error' ? 'is-error' : 'is-warning'}, `${f.level === 'error' ? '❌' : '⚠️'} `,
        step && onStep ? h('button', {type: 'button', class: 'linklike', onclick: () => onStep(step)}, step) : null,
        `${step && onStep ? ' · ' : ''}${t(f.code, f.params)}`);
    })));
  }
  const actions = h('div', {class: 'se-report-actions'});
  if (report.findings.length && onCopy) actions.append(h('button', {type: 'button', class: 'button', onclick: onCopy}, t('an.copy')));
  // «Играть всё равно» also after «Стоп» (scenario department 2026-12-08): the report keeps the warning that the check
  // is not complete; an edit drops the report and with it this permission
  if ((report.robot || report.stopped) && !report.findings.some(f => f.level === 'error' && f.kind === 'build')) {
    if (report.findings.length && onPlayAnyway) actions.append(h('button', {type: 'button', class: 'button primary', onclick: onPlayAnyway}, t('an.play-anyway')));
  } else if (report.robot || report.stopped) actions.append(h('p', {class: 'se-problems'}, t('an.blocked')));
  container.append(actions);
}
