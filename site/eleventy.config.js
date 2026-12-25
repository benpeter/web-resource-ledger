// tva
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import { IdAttributePlugin } from "@11ty/eleventy";
import markdownIt from "markdown-it";
import { copyFileSync, mkdirSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { zipExtension } from "../packages/extension/scripts/build.js";
import { scrollTables } from "./tables.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default function (eleventyConfig) {
  // Syntax highlighting (Prism, build-time)
  eleventyConfig.addPlugin(syntaxHighlight);

  // Give headings an id so links like /limits/#why-captures-fail land on them.
  // checkDuplicates off: api-reference.njk already repeats some operation ids.
  eleventyConfig.addPlugin(IdAttributePlugin, { checkDuplicates: false });

  // Descriptions in openapi.yaml are Markdown
  const markdown = markdownIt();
  eleventyConfig.addFilter("markdown", (text) => markdown.render(text));
  eleventyConfig.addFilter("markdownInline", (text) => markdown.renderInline(text));

  eleventyConfig.addTransform("scroll-tables", function (content) {
    return this.page.outputPath?.endsWith(".html") ? scrollTables(content) : content;
  });

  // Copy site CSS, JS, and assets
  eleventyConfig.addPassthroughCopy("css");
  eleventyConfig.addPassthroughCopy("js");
  eleventyConfig.addPassthroughCopy("assets");

  // Copy design-system.css from src/ into _output/css/
  eleventyConfig.on("eleventy.before", async () => {
    const outDir = path.join(__dirname, "_output", "css");
    mkdirSync(outDir, { recursive: true });
    copyFileSync(
      path.join(__dirname, "..", "src", "design-system.css"),
      path.join(outDir, "design-system.css")
    );
    // The API description, linked from the API reference and llms.txt
    copyFileSync(path.join(__dirname, "..", "openapi.yaml"), path.join(__dirname, "_output", "openapi.yaml"));
    // The Chrome extension, linked from chrome-extension.md
    writeFileSync(path.join(__dirname, "_output", "wrl-chrome-extension.zip"), zipExtension());
  });

  return {
    dir: {
      input: "content",
      output: "_output",
      includes: "../_includes",
      data: "../_data",
    },
    templateFormats: ["njk", "md", "html"],
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
}
