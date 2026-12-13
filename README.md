<p align="center">
  <img src="docs/cover.png" alt="lookforge: your brand's style guide in, on-brand AI visuals out" width="100%">
</p>

# lookforge

**A free, open-source AI visual production kit for fashion and luxury brands.** Describe your brand's look once in a single `brand.yaml`. lookforge turns it into consistent prompts for the image models you already use, a shot list per channel, and a check that tells you whether the renders you got back are actually on brand.

AI image tools are fast but they forget your brand between prompts. lookforge keeps the brand in one file and does the repetitive part for you.

> **Status: pre-release.** Everything below works and is tested; `v0.1.0` is the first release. No AI model is needed for prompts, shot lists, checks or palette extraction.

## What it does

1. **Prompt packs.** Brand file + a shot request in, prompts out, written in each model's own style: Midjourney, Flux, Gemini (Nano Banana) and GPT Image. Negative prompts are derived from your `dont` rules and forbidden colors.
2. **Shot lists.** A per-channel, per-product list (e-commerce, lookbook, campaign, Instagram, web banner) as CSV and Markdown.
3. **Image checks.** Renders are checked against the brand locally and for free: palette distance (Delta E), forbidden colors, aspect ratio, resolution and exposure. If you connect a vision-capable model, it also scores each image against your written rules.
4. **Brand extraction.** Drop 5 to 10 reference images and get a suggested brand file. The palette is always extracted locally.

## Quick start

**Web, no install.** Open [lookforge.estdesigner.com](https://lookforge.estdesigner.com), pick an example brand (or import your own `brand.yaml`), type a shot such as `Lookbook for the oversized hoodie, 6 frames, desert at dusk`, and copy the prompts. Drop renders on the Check screen to score them. Everything runs in your browser tab.

**CLI.** Needs Node 20 or newer.

```bash
git clone https://github.com/bertugbodur/lookforge.git
cd lookforge
npm install
npm run dev -- prompts examples/dune-supply/brand.yaml --channel lookbook --product "oversized hoodie"
npm run dev -- --help
```

To run the web app from the source: `npm run web:dev` (development) or `npm run build:web` (static files in `dist-web/`).

## Screenshots

All screenshots use the fictional example brand `examples/dune-supply`. The Check screen is shown with plain color and gradient placeholders standing in for renders, not real photos.

| Brand | Generate |
| --- | --- |
| ![Brand screen with the Dune Supply palette cards and light settings](docs/screens/brand.png) | ![Generate screen with prompts for four image models](docs/screens/generate.png) |

| Check | Models |
| --- | --- |
| ![Check screen scoring four placeholder images](docs/screens/check.png) | ![Models screen listing the providers you can connect](docs/screens/models.png) |

## Example output

`lookforge prompts examples/dune-supply/brand.yaml --channel lookbook --product "oversized hoodie" --for flux` writes a Markdown pack. One frame of it:

````markdown
### 01 Wide, in motion

**Flux**

```text
Editorial fashion photograph, wide shot: a model wearing the oversized hoodie, walking through the scene, small in the frame. Setting: desert dunes at dusk. Lighting: hard low side light, 3200K, long, defined shadows, golden hour only. Camera: 35mm lens, f/2.8, low angle, shallow depth of field, film look with visible grain. Color palette: Rust #B5541C (about 40%), Charcoal #1C1B19 (about 35%), Sand #D8B48A (about 15%), ... Keep these out of the image: neon green, magenta, electric blue, neon colors, clean studio sweep, smiling to camera, retouched-smooth skin.
```
Parameters: model: flux-3.1-image · aspect_ratio: 4:5
> Flux has no negative prompt, so the avoid-list is written into the prompt. It can be less reliable than a real negative.
````

`lookforge check examples/dune-supply/brand.yaml ./renders --channel lookbook` prints a summary and writes one report per image. The summary table (three generated placeholder images, local checks only):

| Image | Score | Status | Main issue |
| --- | --- | --- | --- |
| placeholder-01.png | 93 | on brand | Colors drift from the palette (ΔE 16.8 on average). |
| placeholder-02.png | 92 | on brand | Flatter than hard light: contrast spread is 35%, expected 50% to 92%. |
| placeholder-03.png | 56 | fix | Forbidden color "neon green" (#39FF14) covers 23% of the picture, seen as #04CA1E. |

## Bring your own model

lookforge is not tied to any AI provider, and everything except the optional AI features works with no model connected. If you want a model to write prompts, judge images or read references, plug in your own:

- Google Gemini
- OpenAI
- Anthropic
- Ollama (local, free, offline)
- Custom: any OpenAI-compatible endpoint (OpenRouter, Groq, LM Studio, ...)

Copy `.env.example` to `.env` and fill in only the providers you use. `.env` is gitignored.

### Privacy

Your keys and images go only to the provider you choose, straight from your machine or browser. There is no lookforge server in between, and keys are never logged.

In the web app a key lives only in the memory of the open tab and is gone when you close it. The "Remember on this device" switch saves it in this browser's `localStorage` instead (unencrypted, readable by anything running on this page and by anyone using this browser profile), so leave it off on shared computers. Your brand, history and settings are also kept only in your browser. Images are decoded in the tab; they are sent to a vision model only if you connect one and keep "Send reference images" on. The site sets no cookies and loads no analytics or third-party scripts.

Pick which model does which job with `--model provider:model-id`. lookforge never chooses a model for you: run `lookforge models test <provider>` to list the models your key can use.

```bash
lookforge models list                    # which providers have settings (never prints a key)
lookforge models test gemini             # connect, list your models
lookforge models test gemini:<model-id>  # also time a text request and try an image
```

**Browser use (web app).** Anthropic documents browser calls (with a header the app adds for you). Ollama allows `127.0.0.1` by default; a hosted page needs `OLLAMA_ORIGINS` set to its address, then restart Ollama. For Gemini, OpenAI and custom endpoints the official docs do not say either way, so the web app marks them "not confirmed" and tells you if a call is blocked. There is no hidden proxy.

### Adding a provider

A provider is one file in `src/providers/` that returns an object with the shared interface from `src/providers/types.ts`:

```ts
interface Provider {
  id: ProviderId;
  label: string;
  generateText(request: TextRequest): Promise<string>;
  analyzeImage?(request: VisionRequest): Promise<string>; // if the model can read images
  generateImage?(request: TextRequest): Promise<ImageInput>; // reserved, off in v0.1.0
  listModels(): Promise<ModelInfo[]>;
}
```

1. Copy a small provider such as `src/providers/ollama.ts` and change the endpoint and JSON shapes.
2. Use `requestJson` from `src/providers/http.ts` for every call. It adds a timeout and turns failures into safe messages that never contain the key.
3. Export an info object (env variable names, browser status) and register both in `src/providers/index.ts`.
4. Add a test in `test/providers.test.ts` with a fake `fetch`. Include the case where an error body echoes the key.

## Shot list

```bash
lookforge shotlist examples/dune-supply/brand.yaml \
  --collection "AW26" --channels ecom,lookbook,instagram --products "wool coat, parka"
```

Writes `out/shotlist-<brand>-<collection>.csv` and `.md`: one section per channel and product, with the frames, the location for each, ratio, minimum size, light and lens. The CSV opens in Excel and Sheets (UTF-8 with a byte order mark) and has a `status` column that starts as `todo`. No AI model is needed. Without `--channels` all five channels are included; without `--products` a single placeholder product named "Product" is used.

## Prompts

```bash
lookforge prompts examples/dune-supply/brand.yaml \
  --channel lookbook --product "oversized hoodie" --for midjourney,flux,gemini,gpt-image
```

This writes `out/prompts-<brand>-<channel>.md` and `.json`. Channels: `ecom`, `lookbook`, `campaign`, `instagram`, `banner`, or one variant such as `instagram/story`. Without `--model` the frames come from built-in templates and `--request` is used as the setting. With `--model gemini:<model-id>` your own model plans the frames from your free-text request; if it fails, the templates take over and a warning says so.

Each image model gets its own writing style: Midjourney keyword phrases with `--ar`, `--v`, `--raw` and `--no`; Flux, Gemini and GPT Image natural-language sentences. Flux, Gemini and GPT Image have no negative prompt, so your avoid-rules go into the text and the output says so. Gemini also gets an edit instruction for fixing an existing render. Version-dependent values (model ids, parameter syntax) live in `src/adapters/constants.ts` with the date they were checked.

## Check

```
lookforge check brand.yaml ./renders --channel ecom [--model gemini:<model-id>]
```

Checks rendered images against the brand and writes a report per image plus a summary table to `out/check-<brand>-<channel>/` (`.md` and `.json`). `--channel` takes the same names as `prompts` (`ecom`, `ecom/on-model-half`, `lookbook`, ...). Give it a folder (png, jpg, webp, avif, tiff) or one file.

**Local checks** run on your machine with no AI and no network:

| Criterion | What it measures |
| --- | --- |
| Palette match | The main colors of the picture against the brand palette, as CIEDE2000 delta E. The score is 100 minus the average delta E, minus 15 for each forbidden color found. |
| Forbidden colors | Any part of the picture within delta E 20 of a forbidden color's hex, and no closer to one of your palette colors, counts as that color (change the 20 with `scoring.forbiddenDeltaE`). If it covers more than 2% of the picture, the image is held at "fix" and its score is capped at 60, whatever the other criteria say. |
| Framing | Image shape against the channel's ratio. When a channel has several deliverables (ecom has three), the closest ratio is used. |
| Resolution | The long edge against the channel's minimum size. A bigger picture than needed is not punished. |
| Exposure | Average brightness, crushed shadows, blown highlights and contrast spread, judged against the brand's `lighting.hardness` (hard light is allowed deeper shadows and more contrast than soft light). |

**With `--model`** the image is resized and sent to the vision model you connected, with your brand rules, and nowhere else. It scores **Light** (direction, hardness, temperature, mood) and gives a pass/fail/unclear for each `do`, `dont`, composition rule, forbidden color and avoided pose. A rule marked "fail" keeps the image from counting as "on brand". If the model does not answer, the report says so and the local result stands.

**Score** is the weighted average of the criteria that were scored, 0 to 100. Without a model, Light is left out and the others share its weight. 85 and above is "on brand", 60 to 84 is "fix", below is "off". Change weights and thresholds in `brand.yaml`:

```yaml
scoring:
  weights: { palette: 2, light: 1, framing: 1, resolution: 1, exposure: 1 }
  thresholds: { onBrand: 90, fix: 65 }
  forbiddenDeltaE: 20   # how close counts as a forbidden color, 1 to 50
```

The thresholds inside each check (for example how much near-black counts as crushed) are lookforge's own heuristics. They catch obviously wrong images; treat the middle of the range as a hint, not a verdict.

## Extract

```
lookforge extract ./references --out brand.yaml [--name "My Brand"] [--model ollama:<model-id>]
```

Drafts a `brand.yaml` from 5 to 10 reference images. The **palette is always measured from the pixels** on your machine (dominant colors across the references, named from a plain color list, roles and usage filled in). Light hardness is estimated from the contrast of the references. With `--model`, your own vision model also suggests tagline, segment, light, camera, composition, materials, backgrounds, mood and rules (it is told not to describe people). A suggestion that does not fit the brand file format is left out. Anything still unknown is written as `TODO`, and `lookforge validate` warns about each one. Nothing is overwritten unless you pass `--force`.

## Project layout

```
src/        CLI and core library (schema, providers, adapters, presets, generate, check, extract)
web/        in-browser app (Vite + React)
examples/   three fictional example brands
design/     the approved interface design the web app follows
docs/       cover and logo
test/       tests
```

## License

[MIT](LICENSE). Copyright (c) 2026 Bertuğ Bodur (est).

## Türkçe özet

lookforge, moda ve lüks markalar için ücretsiz, açık kaynak bir AI görsel üretim kitidir. Markanın görsel dilini tek bir `brand.yaml` dosyasına yazarsın; araç Midjourney, Flux, Gemini ve GPT Image için tutarlı promptlar, kanal bazlı çekim listeleri ve üretilen görsellerin marka diline uygunluk kontrolünü çıkarır. Hiçbir sunucu ya da ücretli servis gerekmez; AI özellikleri istersen kendi modelinle (Gemini, OpenAI, Anthropic, Ollama veya OpenAI uyumlu herhangi bir uç nokta) çalışır. Anahtarların ve görsellerin yalnızca seçtiğin sağlayıcıya gider. Kurulum gerekmeden tarayıcıda (lookforge.estdesigner.com) ya da Node 20+ ile komut satırından kullanılır; web uygulamasında anahtar yalnızca açık sekmenin belleğinde durur. Sürüm v0.1.0 öncesi aşamadadır.
