import { defineConfig, type Plugin } from "vite";
import { gitApiPlugin } from "./server/git-api-plugin";

/**
 * Build en un seul fichier HTML : le panneau diff de cmux n'autorise que les
 * scripts et styles intégrés à la page (CSP du schéma cmux-diff-viewer).
 */
function singleFile(): Plugin {
  return {
    name: "cdiff-single-file",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const html = Object.values(bundle).find((f) => f.fileName === "index.html");
      if (!html || html.type !== "asset") return;
      let source = String(html.source);
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === "chunk" && file.isEntry) {
          const code = file.code.replace(/<\/script/gi, "<\\/script");
          source = source.replace(new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`), () => `<script type="module">${code}</script>`);
          delete bundle[name];
        } else if (file.type === "asset" && name.endsWith(".css")) {
          source = source.replace(new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`), () => `<style>${file.source}</style>`);
          delete bundle[name];
        }
      }
      html.source = source;
    },
  };
}

export default defineConfig({
  plugins: [gitApiPlugin(process.env.CDIFF_REPO ?? process.cwd()), singleFile()],
  server: { host: "127.0.0.1", port: 5179 },
  build: { modulePreload: false, cssCodeSplit: false, assetsInlineLimit: 100_000_000 },
});
