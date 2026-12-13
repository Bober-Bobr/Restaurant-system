import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Has index.html start downloading the right root immediately.
 *
 * main.tsx picks one of four roots and imports it, which on its own would mean:
 * fetch the entry, run it, and only then discover the second file. On a phone
 * that is another round trip before anything is drawn — on every page of every
 * product, the NFC tag's included. The choice is already known while the HTML
 * is being read (the hostname, and `window.__PUBLISHED__`, which the script
 * above this one sets for a plaque or an invitation), so it is made there as
 * well and the files are fetched side by side.
 *
 * A published invitation goes one step further: once its data arrives — and
 * index.html asked for it early — the DESIGN it names is known, so that one
 * design's file is preloaded too, instead of waiting for the app to start and
 * ask for it.
 *
 * Only hints: if they ever disagreed, main.tsx still loads the right root.
 */
function preloadRoot(): Plugin {
  const ROOTS = {
    invite: '/src/vinvite/InviteRoot.tsx',
    menu: '/src/app/App.tsx',
    plaque: '/src/vconnect/PlaqueRoot.tsx',
    published: '/src/vinvite/PublishedInviteRoot.tsx',
  };
  return {
    name: 'preload-root',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        if (!bundle) return [];
        const chunks = Object.values(bundle).filter((f) => f.type === 'chunk');
        const byName = new Map(chunks.map((c) => [c.fileName, c]));
        const closure = (start: string, seen = new Set<string>()): Set<string> => {
          if (seen.has(start)) return seen;
          seen.add(start);
          for (const next of byName.get(start)?.imports ?? []) closure(next, seen);
          return seen;
        };
        const entry = chunks.find((c) => c.isEntry);
        const already = entry ? closure(entry.fileName) : new Set<string>();

        const chunkOf = (moduleSuffix: string) => chunks.find((c) => Object.keys(c.modules).some((id) => id.endsWith(moduleSuffix)));
        const filesOf = (root: string, skip = already) => {
          const chunk = chunkOf(root);
          // Renaming a root would otherwise drop its preload without a word.
          if (!chunk) throw new Error(`preload-root: ${root} is not in the bundle`);
          const js = [...closure(chunk.fileName)].filter((f) => !skip.has(f));
          const css = js.flatMap((f) => [...(byName.get(f)?.viteMetadata?.importedCss ?? [])]);
          return [...js, ...css].map((f) => `/${f}`);
        };

        // Each design's own files, past what the published page already has.
        const pubChunk = chunkOf(ROOTS.published);
        const pubHas = new Set([...already, ...(pubChunk ? closure(pubChunk.fileName) : [])]);
        const designs: Record<string, string[]> = {};
        for (const c of chunks) {
          for (const id of Object.keys(c.modules)) {
            const m = /\/vinvite\/templates\/([^/]+)\/definition\.ts$/.exec(id);
            if (m) designs[m[1]] = [...closure(c.fileName)].filter((f) => !pubHas.has(f)).map((f) => `/${f}`);
          }
        }
        if (Object.keys(designs).length < 10) throw new Error('preload-root: the designs were not found in the bundle');

        return [{
          tag: 'script',
          injectTo: 'head',
          children: `(function(){var P=window.__PUBLISHED__;`
            + `function add(f){f.forEach(function(u){var l=document.createElement('link');`
            + `if(/\\.css$/.test(u)){l.rel='preload';l.as='style'}else{l.rel='modulepreload'}`
            // Matches how the browser will ask for a module, or it is fetched twice.
            + `l.crossOrigin='';l.href=u;document.head.appendChild(l)})}`
            + `add(P?(P.kind==='plaque'?${JSON.stringify(filesOf(ROOTS.plaque))}:${JSON.stringify(filesOf(ROOTS.published))})`
            + `:/(^|\\.)v-invite\\./.test(location.hostname)?${JSON.stringify(filesOf(ROOTS.invite))}:${JSON.stringify(filesOf(ROOTS.menu))});`
            + `if(P&&P.kind==='invite'&&P.data){var D=${JSON.stringify(designs)};`
            + `P.data.then(function(d){var t=d&&d.theme&&D[d.theme.templateId];if(t)add(t)},function(){})}})()`,
        }];
      },
    },
  };
}

/**
 * Takes the comments and the indentation out of the scripts an invitation is
 * sent with.
 *
 * Those scripts are STRINGS — they run inside a sandboxed frame — so the
 * minifier leaves them exactly as written, and every guest was downloading our
 * explanations of them along with the code.
 */
function trimFrameScripts(): Plugin {
  return {
    name: 'trim-frame-scripts',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/vinvite\/templates\/(adminRuntime|editRuntime|uzDates)\.ts$/.test(id)) return null;
      return { code: code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s+/g, '\n'), map: null };
    },
  };
}

export default defineConfig({
  plugins: [trimFrameScripts(), react(), preloadRoot()],
  server: {
    host: '0.0.0.0',       // listen on all interfaces so *.v-menu.local resolves
    port: 5173,
    allowedHosts: ['.v-menu.local', '.v-menu.uz', 'localhost'],
  },
});
