import { defineConfig, transformWithEsbuild, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

/**
 * Strips Tailwind v4's `@supports (color: color-mix(in lab, ...))` blocks
 * and downlevels `oklch(...)` / `color-mix(in srgb, ...)` to standard hex/rgba
 * in both `vite dev` (Tauri WebView2 HMR) and `vite build`, preventing opaque
 * color-mix rendering bugs on older Windows WebView2 runtimes.
 */
function webview2TailwindCompat(): Plugin {
  const supportsRe = /@supports\s*\(\s*color:\s*color-mix\(\s*in\s+lab[^)]*\)\s*\)/;

  const stripOklabSupports = (input: string): string => {
    let out = "";
    let rest = input;
    while (true) {
      const m = supportsRe.exec(rest);
      if (!m) {
        out += rest;
        break;
      }
      out += rest.slice(0, m.index);
      const afterMatch = m.index + m[0].length;
      const braceStart = rest.indexOf("{", afterMatch);
      if (braceStart === -1) break;
      let depth = 1;
      let i = braceStart + 1;
      while (i < rest.length && depth > 0) {
        if (rest[i] === "{") depth++;
        else if (rest[i] === "}") depth--;
        i++;
      }
      rest = rest.slice(i);
    }
    return out;
  };

  const downlevelCss = async (rawCss: string): Promise<string> => {
    const stripped = stripOklabSupports(rawCss);
    const res = await transformWithEsbuild(stripped, "styles.css", {
      loader: "css",
      target: "chrome105",
      minify: false,
    });
    return stripOklabSupports(res.code);
  };

  return {
    name: "webview2-tailwind-compat",
    enforce: "post",
    async transform(code, id) {
      if (!id.includes(".css")) return null;
      if (code.includes("__vite__css")) {
        const startToken = "const __vite__css = ";
        const sIdx = code.indexOf(startToken);
        if (sIdx === -1) return null;
        const jsonStart = sIdx + startToken.length;
        const lineEnd = code.indexOf("\n", jsonStart);
        if (lineEnd === -1) return null;
        const jsonLiteral = code.slice(jsonStart, lineEnd).trim();
        if (!jsonLiteral.startsWith('"')) return null;
        const rawCss = JSON.parse(jsonLiteral) as string;
        const fixed = await downlevelCss(rawCss);
        return (
          code.slice(0, jsonStart) +
          JSON.stringify(fixed) +
          code.slice(lineEnd)
        );
      }
      if (code.includes("oklch(") || code.includes("color-mix(")) {
        const fixed = await downlevelCss(code);
        return { code: fixed, map: null };
      }
      return null;
    },
    async generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (
          item.type === "asset" &&
          item.fileName.endsWith(".css") &&
          typeof item.source === "string"
        ) {
          if (item.source.includes("oklch(") || item.source.includes("color-mix(")) {
            const stripped = stripOklabSupports(item.source);
            const res = await transformWithEsbuild(stripped, item.fileName, {
              loader: "css",
              target: "chrome105",
              minify: true,
            });
            item.source = res.code;
          }
        }
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), webview2TailwindCompat()],
  clearScreen: false,
  build: {
    cssTarget: "chrome105",
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  optimizeDeps: {
    include: ["pdfjs-dist"],
  },
});
