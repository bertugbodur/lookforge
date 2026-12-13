import { readFileSync } from "node:fs";
import { Command } from "commander";
import { runCheck, type CheckCommandOptions } from "./commands/check.js";
import { runExtract, type ExtractOptions } from "./commands/extract.js";
import { runInit, TEMPLATES, type InitOptions } from "./commands/init.js";
import { consoleIo, type Io } from "./commands/io.js";
import { runModelsList, runModelsTest } from "./commands/models.js";
import { runPrompts, type PromptsOptions } from "./commands/prompts.js";
import { runShotlist, type ShotlistCommandOptions } from "./commands/shotlist.js";
import { runValidate, type ValidateOptions } from "./commands/validate.js";
import { IMAGE_MODEL_IDS } from "./adapters/index.js";
import { CHANNEL_IDS } from "./presets/channels.js";
import { loadEnv } from "./providers/dotenv.js";

interface PackageInfo {
  version: string;
  description: string;
}

/** Reads name metadata from package.json. Works from both src/ and dist/. */
function readPackageInfo(): PackageInfo {
  const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  const pkg = JSON.parse(raw) as Partial<PackageInfo>;
  return {
    version: pkg.version ?? "0.0.0",
    description: pkg.description ?? "",
  };
}

/**
 * Builds the lookforge command tree.
 * Subcommands (init, validate, prompts, shotlist, check, extract, models)
 * are added phase by phase; see LOOKFORGE-DEVIR.md section 9.
 */
export function buildProgram(io: Io = consoleIo): Command {
  const info = readPackageInfo();
  const program = new Command()
    .name("lookforge")
    .description(info.description)
    .version(info.version, "-v, --version", "print the lookforge version");

  program
    .command("init")
    .description("create a starter brand.yaml from an example brand")
    .option("-t, --template <name>", `example to start from: ${TEMPLATES.join(", ")}`, "dune-supply")
    .option("-o, --out <path>", "where to write the file", "brand.yaml")
    .option("-f, --force", "overwrite the file if it exists")
    .action((options: InitOptions) => {
      process.exitCode = runInit(options, io);
    });

  program
    .command("validate")
    .description("check a brand file against the schema and look for conflicting rules")
    .argument("<file>", "path to brand.yaml")
    .option("--strict", "fail on conflict warnings too")
    .option("--json", "print a JSON report")
    .action((file: string, options: ValidateOptions) => {
      process.exitCode = runValidate(file, options, io);
    });

  program
    .command("prompts")
    .description("write prompt packs for a brand, channel and product")
    .argument("<file>", "path to brand.yaml")
    .requiredOption("-c, --channel <names>", `channel or variant, comma separated: ${CHANNEL_IDS.join(", ")}, or instagram/story and similar`)
    .requiredOption("-p, --product <text>", 'the product, for example "wool coat"')
    .option("--for <models>", `image models to write for, comma separated: ${IMAGE_MODEL_IDS.join(", ")} (default: all)`)
    .option("-r, --request <text>", "free-text direction; used as the setting when no --model is given")
    .option("-n, --frames <number>", "frames per deliverable")
    .option("-m, --model <provider:model>", "let your own AI plan the frames, for example gemini:<model-id>")
    .option("--creativity <level>", "strict, balanced or loose (with --model)", "balanced")
    .option("-o, --out <dir>", "folder for the output files", "out")
    .option("--print", "also print the Markdown pack")
    .action(async (file: string, options: PromptsOptions) => {
      process.exitCode = await runPrompts(file, options, loadEnv(), io);
    });

  program
    .command("shotlist")
    .description("write a shot list (CSV and Markdown) per channel and product")
    .argument("<file>", "path to brand.yaml")
    .option("--collection <name>", 'collection name, for example "AW26"')
    .option("--channels <names>", `channels or variants, comma separated (default: ${CHANNEL_IDS.join(",")})`)
    .option("--products <names>", 'products, comma separated, for example "wool coat, parka"', "Product")
    .option("-n, --frames <number>", "frames per deliverable")
    .option("-o, --out <dir>", "folder for the output files", "out")
    .option("--print", "also print the Markdown list")
    .action((file: string, options: ShotlistCommandOptions) => {
      process.exitCode = runShotlist(file, options, io);
    });

  program
    .command("check")
    .description("check rendered images against a brand: palette, framing, exposure, and light with your own AI")
    .argument("<file>", "path to brand.yaml")
    .argument("<images>", "a folder of renders, or one image")
    .requiredOption("-c, --channel <names>", `channel or variant the renders are for: ${CHANNEL_IDS.join(", ")}, or ecom/packshot and similar`)
    .option("-m, --model <provider:model>", "also let your own vision model judge the light and the brand rules")
    .option("-o, --out <dir>", "folder for the reports", "out")
    .action(async (file: string, images: string, options: CheckCommandOptions) => {
      process.exitCode = await runCheck(file, images, options, loadEnv(), io);
    });

  program
    .command("extract")
    .description("draft a brand.yaml from a folder of reference images")
    .argument("<folder>", "folder with 5 to 10 reference images")
    .option("-o, --out <path>", "where to write the draft", "brand.yaml")
    .option("--name <name>", "brand name for the draft", "New Brand")
    .option("-m, --model <provider:model>", "let your own vision model suggest light, camera, mood and rules")
    .option("-f, --force", "overwrite the file if it exists")
    .action(async (folder: string, options: ExtractOptions) => {
      process.exitCode = await runExtract(folder, options, loadEnv(), io);
    });

  const models = program.command("models").description("connect and test your own AI models");
  models
    .command("list")
    .description("show providers and whether their settings are present")
    .action(() => {
      process.exitCode = runModelsList(loadEnv(), io);
    });
  models
    .command("test")
    .description("test a provider, for example: models test gemini or models test ollama:llava")
    .argument("<provider>", "provider or provider:model-id")
    .action(async (spec: string) => {
      process.exitCode = await runModelsTest(spec, loadEnv(), io);
    });

  return program;
}
