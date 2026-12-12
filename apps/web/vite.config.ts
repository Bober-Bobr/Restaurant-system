import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Has index.html start downloading the right product's root immediately.
 *
 * main.tsx picks one of two roots from the hostname and imports it, which on its
 * own would mean: fetch the entry, run it, and only then discover the second
 * file. On a phone that is another round trip before anything is drawn — on
 * every page of every product, the NFC tag's included. The hostname is already
 * known while the HTML is being read, so the choice is made there as well and
 * both files are fetched side by side.
 *
 * Only a hint: if the two ever disagreed, main.tsx still loads the right root.
 */
function preloadRoot(): Plugin {
  const ROOTS = { invite: '/src/vinvite/InviteRoot.tsx', menu: '/src/app/App.tsx' };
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

        const filesOf = (root: string) => {
          const chunk = chunks.find((c) => Object.keys(c.modules).some((id) => id.endsWith(root)));
          // Renaming a root would otherwise drop its preload without a word.
          if (!chunk) throw new Error(`preload-root: ${root} is not in the bundle`);
          const js = [...closure(chunk.fileName)].filter((f) => !already.has(f));
          const css = js.flatMap((f) => [...(byName.get(f)?.viteMetadata?.importedCss ?? [])]);
          return [...js, ...css].map((f) => `/${f}`);
        };

        return [{
          tag: 'script',
          injectTo: 'head',
          children: `(function(){var f=/(^|\\.)v-invite\\./.test(location.hostname)`
            + `?${JSON.stringify(filesOf(ROOTS.invite))}:${JSON.stringify(filesOf(ROOTS.menu))};`
            + `f.forEach(function(u){var l=document.createElement('link');`
            + `if(/\\.css$/.test(u)){l.rel='preload';l.as='style'}else{l.rel='modulepreload'}`
            // Matches how the browser will ask for a module, or it is fetched twice.
            + `l.crossOrigin='';l.href=u;document.head.appendChild(l)})})()`,
        }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadRoot()],
  server: {
    host: '0.0.0.0',       // listen on all interfaces so *.v-menu.local resolves
    port: 5173,
    allowedHosts: ['.v-menu.local', '.v-menu.uz', 'localhost'],
  },
});
