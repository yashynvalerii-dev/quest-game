// The scenario code editor (owner 2026-12-11, stage A): CodeMirror 6 (MIT, public/vendor/codemirror — bundled in CI
// from tools/codemirror) instead of a plain text box — highlighting, line numbers, brackets, undo, search (Ctrl+F),
// and hints: the game API with its block's description, the quest's ids inside strings (Ctrl+Space, or by typing),
// errors underlined in place. Loaded only when the «Код JS» tab opens; without it the plain text box stays.
import {t} from '../i18n.js';
import {apiOptions, idOptions, diagnosticsOf, callContext, paramKinds, isFreeParam as PARAM_FREE} from './code-assist.js';

const PHRASE_KEYS = ['Find', 'Replace', 'next', 'previous', 'all', 'match case', 'regexp', 'by word', 'replace', 'replace all', 'close',
  'Go to line', 'go', 'Folded lines', 'Unfolded lines', 'to', 'folded code', 'unfold', 'fold code', 'unfold code', 'Diagnostics', 'No diagnostics',
  'Completions', 'current match', 'on line', 'replaced match on line', 'replaced $ matches'];

// Light or dark (owner 2026-12-11: the colours were hard to read on the dark page): One Dark (MIT) by default, as the
// studio is dark; the choice is kept in this browser
const THEME_KEY = 'qg.codeTheme';
export const codeTheme = () => { try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } };
const keepTheme = v => { try { localStorage.setItem(THEME_KEY, v); } catch { /* private mode: this page only */ } };
function themeOf(cm, kind) {
  return kind === 'light'
    // explicit colours: the page's own light text must not leak into a white editor (faint brackets and names)
    ? [cm.EditorView.theme({'&': {color: '#1f2328', backgroundColor: '#ffffff'}, '.cm-gutters': {backgroundColor: '#f6f8fa', color: '#57606a', border: 'none'},
      '.cm-activeLine': {backgroundColor: '#eef4ff'}, '.cm-activeLineGutter': {backgroundColor: '#e2ebfa'}, '&.cm-focused .cm-cursor': {borderLeftColor: '#1f2328'}}, {dark: false}),
    cm.syntaxHighlighting(cm.defaultHighlightStyle)]
    : [cm.oneDark];
}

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
      // context-aware: only what this parameter takes (onEnter → zones); unknown call → everything
      const at = callContext(ctx.state.sliceDoc(0, node.from));
      const kinds = at ? paramKinds(at.name, at.index) : null;
      if (at && PARAM_FREE(at.name, at.index)) return null; // a free name (a timer, a text): nothing to offer
      return {from, options: idOptions(quest(), t, kinds), validFor: /^[\w#.>-]*$/};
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
  const theme = new cm.Compartment();
  let kind = codeTheme();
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
      theme.of(themeOf(cm, kind)),
      cm.EditorView.theme({'&': {height: '62vh', border: '1px solid #3d4a42', borderRadius: '8px', fontSize: '14px'},
        '.cm-scroller': {fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}),
      ...(readOnly ? [cm.EditorState.readOnly.of(true), cm.EditorView.editable.of(false)]
        : [cm.linter(lint, {delay: 400}), cm.lintGutter(), cm.EditorView.updateListener.of(u => { if (u.docChanged) onChange(u.state.doc.toString()); })]),
    ],
  });
  const setTheme = k => { kind = k; keepTheme(k); view.dispatch({effects: theme.reconfigure(themeOf(cm, k))}); };
  return {getCode: () => view.state.doc.toString(), focus: () => view.focus(), destroy: () => view.destroy(),
    theme: () => kind, setTheme, toggleTheme: () => setTheme(kind === 'dark' ? 'light' : 'dark')};
}
