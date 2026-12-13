import type { TemplateField } from '../templates/types';

// ── Which form field is behind this piece of text ────────────────────────────
//
// The editor lets somebody click a line on the invitation and change it, so it
// has to know that the line marked `coupleFull` is made of two names and the one
// marked `dateLong` is the event date. Half of the 484 marked lines share their
// name with a field; the rest are put together in the template's own script.
//
// Every template does that the same way — a `bindTexts()` that builds one table
// from `cfg('path', …)` calls — so the answer is READ OUT OF THE TEMPLATE
// instead of being kept in a table beside it. A template added tomorrow is
// clickable without anybody remembering to describe it, and slots.test.ts fails
// if it assembles its text in some way this cannot follow.

/** The text between a `{` and its matching `}`, strings and comments skipped. */
function balanced(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i]!;
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; if (i <= 0) break; continue; }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === "'" || c === '"' || c === '`') {
      for (i += 1; i < src.length && src[i] !== c; i += 1) if (src[i] === '\\') i += 1;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') depth += 1;
    else if (c === '}' || c === ')' || c === ']') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  return '';
}

/** Split at top-level occurrences of a separator. */
function splitTop(src: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i]!;
    if (c === "'" || c === '"' || c === '`') {
      for (i += 1; i < src.length && src[i] !== c; i += 1) if (src[i] === '\\') i += 1;
      continue;
    }
    if ('({['.includes(c)) depth += 1;
    else if (')}]'.includes(c)) depth -= 1;
    else if (c === sep && depth === 0) { out.push(src.slice(from, i)); from = i + 1; }
  }
  out.push(src.slice(from));
  return out;
}

/** Every template's own helpers for reading the config; they name no field. */
const PLUMBING = new Set(['cfg', 'loc', 't', 'asset']);

const pathsIn = (expr: string): string[] =>
  [...expr.matchAll(/\bcfg\(\s*['"]([\w.]+)['"]/g)].map((m) => m[1]!);
const namesIn = (expr: string): string[] =>
  [...expr.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '').matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)].map((m) => m[1]!);

/** Config paths behind every `data-bind` slot of a template. */
export function slotPaths(html: string): Record<string, string[]> {
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    // Only after a space or a line start: the other `//` is inside a URL.
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');

  // Helpers such as fmtDateLong(): what they read is what a line using them reads.
  const defs = new Map<string, string>();
  for (const m of script.matchAll(/function\s+([\w$]+)\s*\([^)]*\)\s*\{/g)) {
    const body = balanced(script, m.index! + m[0].length - 1);
    // A renderer reads half the config; only small helpers describe one line.
    if (body.length < 1600 && !PLUMBING.has(m[1]!)) defs.set(m[1]!, body);
  }
  const at = script.search(/function\s+bindTexts\s*\(/);
  const bindBody = at < 0 ? script : balanced(script, script.indexOf('{', at));
  const scopeDefs = (src: string) => {
    for (const m of src.matchAll(/\bvar\s+/g)) {
      const rest = src.slice(m.index! + m[0].length);
      const statement = splitTop(rest.slice(0, 2400), ';')[0]!;
      for (const decl of splitTop(statement, ',')) {
        const eq = /^\s*([\w$]+)\s*=(?!=)([\s\S]*)$/.exec(decl);
        // The table being built is not a definition of any one line in it.
        if (eq && !/^\s*\{/.test(eq[2]!)) defs.set(eq[1]!, eq[2]!);
      }
    }
  };
  scopeDefs(bindBody);

  const resolve = (expr: string, seen: Set<string>): string[] => {
    const out = pathsIn(expr);
    for (const name of namesIn(expr)) {
      if (seen.has(name) || !defs.has(name)) continue;
      seen.add(name);
      out.push(...resolve(defs.get(name)!, seen));
    }
    return out;
  };

  const binds = new Set([...html.matchAll(/data-bind="([\w-]+)"/g)].map((m) => m[1]!));
  const result: Record<string, string[]> = {};
  const put = (bind: string, expr: string) => {
    if (!binds.has(bind)) return;
    const found = [...new Set(resolve(expr, new Set()))];
    if (found.length) result[bind] = [...new Set([...(result[bind] ?? []), ...found])];
  };
  // The table itself, wherever its brace is, and the odd `map.x = …` after it.
  for (const m of bindBody.matchAll(/=\s*\{|\(\s*\{/g)) {
    const body = balanced(bindBody, m.index! + m[0].length - 1);
    for (const entry of splitTop(body, ',')) {
      const kv = /^\s*['"]?([\w-]+)['"]?\s*:([\s\S]*)$/.exec(entry);
      if (kv) put(kv[1]!, kv[2]!);
    }
  }
  for (const m of bindBody.matchAll(/\b[\w$]+(?:\.(\w+)|\[['"]([\w-]+)['"]\])\s*=(?!=)\s*([^;]+);/g)) put((m[1] ?? m[2])!, m[3]!);
  // Hero names set letter by letter say which name they are outright.
  for (const m of html.matchAll(/data-name="(\w+)"/g)) result[`name:${m[1]}`] = [`couple.${m[1]}`];
  return result;
}

/** The fields to open for a slot, in the order the form lists them. */
export function fieldsForSlot(paths: Record<string, string[]>, fields: TemplateField[], bind: string): TemplateField[] {
  const wanted = paths[bind] ?? [];
  const hit = fields.filter((f) => wanted.includes(f.path));
  return hit.length ? hit : fields.filter((f) => f.key === bind);
}
