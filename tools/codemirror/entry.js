// What the scenario code editor takes from CodeMirror 6 (MIT, https://codemirror.net) — one ES module, no build step
// in the site (public/vendor/codemirror/codemirror.js, made by tools/codemirror/build.sh in CI).
export {EditorView, keymap, placeholder} from '@codemirror/view';
export {EditorState, Compartment} from '@codemirror/state';
export {basicSetup} from 'codemirror';
export {javascript, javascriptLanguage} from '@codemirror/lang-javascript';
export {autocompletion, snippetCompletion, completeFromList} from '@codemirror/autocomplete';
export {linter, lintGutter} from '@codemirror/lint';
export {syntaxTree} from '@codemirror/language';
export {indentWithTab} from '@codemirror/commands';
export {oneDark} from '@codemirror/theme-one-dark';
export {syntaxHighlighting, defaultHighlightStyle} from '@codemirror/language';
