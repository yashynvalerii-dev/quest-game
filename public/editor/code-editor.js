// The scenario code editor (owner 2026-12-11, stage A): CodeMirror 6 (MIT, public/vendor/codemirror — bundled in CI
// from tools/codemirror) instead of a plain text box — highlighting, line numbers, brackets, undo, search (Ctrl+F),
// and hints: the game API with its block's description, the quest's ids inside strings (Ctrl+Space, or by typing),
// errors underlined in place. Loaded only when the «Код JS» tab opens; without it the plain text box stays.
import {t} from '../i18n.js';
import {apiOptions, idOptions, diagnosticsOf} from './code-assist.js';

const PHRASE_KEYS = ['Find', 'Replace', 'next', 'previous', 'all', 'match case', 'regexp', 'by word', 'replace', 'replace all', 'close',
  'Go to line', 'go', 'Folded lines', 'Unfolded lines', 'to', 'folded code', 'unfold', 'fold code', 'unfold code', 'Diagnostics', 'No diagnostics',
  'Completions', 'current match', 'on line', 'replaced match on line', 'replaced $ matches'];

let lib = null;
export const loadCodeMirror = () => (lib ??= import('../vendor/codemirror/codemirror.js').catch(e => { lib = null; throw e; }));

/**
 * mountCodeEditor(host, {code, readOnly, quest: () => quest, check: code => {syntax, findings}, onChange: code => …})
 * → {getCode(), focus(), destroy()}
 */
export async function mountCodeEditor(host, {code = '', readOnly = false, quest = () => ({}), check = () => ({}), onChange = () => {}} = {}) {
  const cm = await loadCodeMirror();
  const api = apiOptions(undefined, t).map(o => cm.snippetCompletion(o.template, {label: o.label, type: o.type, detail: o.detail, info: o.info, boost: o.boost}));
  const complete = ctx => {
    const node = cm.syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
    if (node.name === 'String') { // inside "…": the quest's ids
      const from = node.from + 1;
      if (ctx.pos < from) return null;
      return {from, options: idOptions(quest(), t), validFor: /^[\w#.>-]*$/};
    }
    const word = ctx.matchBefore(/[A-Za-z_]\w*/);
    if (!word && !ctx.explicit) return null;
    return {from: word ? word.from : ctx.pos, options: api, validFor: /^\w*$/};
  };
  const lint = view => {
    const text = view.state.doc.toString();
    const r = check(text) || {};
    return diagnosticsOf(text, r, n => (n >= 1 && n <= view.state.doc.lines ? view.state.doc.line(n) : null));
  };
  const phrases = Object.fromEntries(PHRASE_KEYS.map(k => [k, t(`cm.${k}`)]));
  const view = new cm.EditorView({
    parent: host,
    doc: code,
    extensions: [
      cm.basicSetup,
      cm.keymap.of([cm.indentWithTab]),
      cm.javascript(),
      cm.javascriptLanguage.data.of({autocomplete: complete}),
      cm.EditorState.phrases.of(phrases),
      cm.EditorState.tabSize.of(2),
      cm.EditorView.theme({'&': {height: '62vh', border: '1px solid #c9d1c8', borderRadius: '8px', fontSize: '14px'},
        '.cm-scroller': {fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}),
      ...(readOnly ? [cm.EditorState.readOnly.of(true), cm.EditorView.editable.of(false)]
        : [cm.linter(lint, {delay: 400}), cm.lintGutter(), cm.EditorView.updateListener.of(u => { if (u.docChanged) onChange(u.state.doc.toString()); })]),
    ],
  });
  return {getCode: () => view.state.doc.toString(), focus: () => view.focus(), destroy: () => view.destroy()};
}
