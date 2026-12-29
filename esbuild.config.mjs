import esbuild from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

// The build goes to dist/ (for installing elsewhere) and straight into the test vault.
const targets = ["dist", "test-vault/.obsidian/plugins/kitchen"];
const watch = process.argv.includes("--watch");

const install = {
  name: "install",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length) return;
      for (const dir of targets) {
        mkdirSync(dir, { recursive: true });
        for (const f of ["manifest.json", "styles.css"]) copyFileSync(f, `${dir}/${f}`);
        if (dir !== "dist") copyFileSync("dist/main.js", `${dir}/main.js`);
      }
    });
  },
};

const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron"],
  format: "cjs",
  target: "es2022",
  outfile: "dist/main.js",
  sourcemap: watch ? "inline" : false,
  logLevel: "info",
  plugins: [install],
});
if (watch) await ctx.watch();
else {
  await ctx.rebuild();
  await ctx.dispose();
}
