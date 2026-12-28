<div align="center">

# Agent Infinite Creation

**Turn novels and scripts into AI-generated films — with a locally orchestrated production workflow.**

A source-available toolkit for story development, asset preparation, storyboarding, shot generation, review, audio, subtitles, and final video assembly.

<a href="https://github.com/yeesir99/infinite-creation-1/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/yeesir99/infinite-creation-1?style=for-the-badge&color=F5B700&label=stars"></a>
<a href="README.md"><img alt="简体中文" src="https://img.shields.io/badge/README-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-555?style=for-the-badge"></a>
<a href="LICENSE"><img alt="PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/license-PolyForm--NC--1.0.0-4B5563?style=for-the-badge"></a>
<a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=for-the-badge"></a>

</div>

<p align="center">
  <a href="#quick-start"><strong>Quick Start</strong></a>
  ·
  <a href="docs/technical_EN.md">Technical Documentation</a>
  ·
  <a href="#production-workflow">Production Workflow</a>
  ·
  <a href="#hardware-and-models">Hardware & Models</a>
  ·
  <a href="#community-and-contributing">Community</a>
</p>

<p align="center">
  <img src="images/banner.jpg" alt="Agent Infinite Creation" width="100%">
</p>

## What is Agent Infinite Creation?

Agent Infinite Creation is a locally deployable, agent-orchestrated toolkit for turning novels, scripts, and story ideas into videos. It brings the major stages of an AI video production workflow into one workspace:

**Story → script development → story bible and visual assets → storyboard → shot-level video → voice and music → subtitles → final edit.**

The goal is not simply to generate isolated clips. The project helps organize a repeatable production process: assets are managed centrally, shots can be reviewed individually, changes can be traced, and affected work can be identified before it is regenerated.

The system is designed around **ComfyUI workflows and local MiniMax H3 video generation**. Optional cloud compute and external Agent runtimes can be used when configured. Actual model requirements, generation speed, output quality, and service costs depend on the selected workflows, hardware, and providers.

## Highlights

- **Story-to-video workflow** — organize source material, chapters, characters, locations, props, storyboards, generated shots, audio, subtitles, and final exports.
- **Local-first video production** — use MiniMax H3 through ComfyUI as the primary local video-generation path.
- **Workflow-based generation** — connect ComfyUI workflows for image, video, voice, and music tasks; retain control over models, nodes, and generation parameters.
- **Shot-level review** — preview generated shots, review production status, and regenerate individual shots instead of restarting an entire chapter.
- **Production asset management** — keep character, costume, age, scene, prop, and voice references organized for reuse.
- **Continuity-aware production foundations** — track shot states and asset references, inspect the impact of asset changes, and apply validation before production steps.
- **Human review where it matters** — automate routine orchestration while keeping creative decisions and approval points visible.
- **Flexible execution** — use the built-in Agent runtime or supported local CLI Agent integrations through the MCP tool bridge.
- **Rank Shadow** — create code-driven films using the bundled lemo-opuscar workflow and its style templates, without requiring ComfyUI for that workspace.

> **A note on quality:** automated checks can validate structured production data and workflow requirements, but they do not guarantee that every generated frame is visually perfect. Review actual outputs before publishing.

## Production Workflow

```mermaid
flowchart TD
    A["Novel / Script / Story Idea"] --> B["Story Structure & Chapter Breakdown"]
    B --> C["Character Bible & Style Guide"]
    C --> D["Character / Costume / Scene / Prop / Voice Assets"]
    D --> E["Storyboard & Shot Planning"]
    E --> F["Shot Validation & Review"]
    F --> G["MiniMax H3 Video Generation via ComfyUI"]
    G --> H["Shot Review & Selective Regeneration"]
    H --> I["Voice / Music / Subtitles"]
    I --> J["FFmpeg Assembly & Final Export"]
    D --> K["Rank Shadow · Code-driven Film"]
    K --> J
```

The exact stages available depend on the selected project mode and configured workflows. Some stages can be run independently or revisited after review.

## Workspaces

### Agent Infinite Creation

The main production workspace for novel- and script-based video projects. It organizes story material, production assets, chapters, storyboards, generated shots, review, and final exports.

### Rank Shadow

A separate code-driven film workspace based on the bundled [lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) project. It uses code and style templates to create films and does not require the ComfyUI image/video generation pipeline.

## Quick Start

### Requirements

- Node.js **22 or later**
- pnpm **9 or later**
- [Bun](https://bun.sh/) — used to build the bundled Agent kernel during installation
- [FFmpeg](https://ffmpeg.org/download.html) — required for video and audio assembly
- ComfyUI with the workflows, custom nodes, and models required by the tasks you plan to run

### Install and run

```bash
git clone https://github.com/yeesir99/infinite-creation-1.git
cd infinite-creation-1

pnpm install
pnpm run install:skills   # Optional: refresh the MiniMax H3 skill collection
pnpm run dev              # Start the unified development service
```

Then open:

```text
http://127.0.0.1:4600
```

For the Studio production launcher, database options, environment variables, Windows startup scripts, and detailed setup instructions, see the [Technical Documentation](docs/technical_EN.md).

> **First installation:** complete dependency installation and configure the required services before starting a generation job. Installing the application alone does not install ComfyUI models, custom nodes, or third-party model services.

## Configure the Generation Environment

### ComfyUI

ComfyUI is the workflow execution layer for image, video, voice, and music generation. Install ComfyUI, then install the custom nodes and models required by the workflows you intend to use.

The repository includes workflow templates under `workflows/` and reference workflows under `comfyui_original_workflows/` (where present). Before connecting a workflow to an automated production run:

1. Open the workflow in ComfyUI.
2. Confirm that all required custom nodes and models are installed.
3. Run it manually with a representative input.
4. Confirm that its output and parameters match the workflow configuration selected in the application.

For detailed configuration and troubleshooting, see [Technical Documentation](docs/technical_EN.md).

### MiniMax H3

MiniMax H3 is the primary local video-generation path. The application invokes H3 through configured ComfyUI workflows; supported modes depend on the installed workflow definitions and models, such as text-to-video, image-to-video, or first/last-frame generation.

Start by getting the relevant H3 workflow running directly in ComfyUI. Then configure the ComfyUI endpoint and select the corresponding workflow in the application.

- Official model and workflow resources: [MiniMax H3](https://github.com/MiniMax-AI/MiniMax-H3)
- ComfyUI: [Comfy-Org/ComfyUI](https://github.com/Comfy-Org/ComfyUI)

### AMD GPUs

For supported AMD hardware, see the community-maintained [MiniMax H3 7900 XTX plan3 setup](https://github.com/happymy/MinimaxH3-7900xtx/tree/master/plan3). Follow that repository's instructions for its specific drivers, dependencies, models, custom nodes, and launch options.

Do not assume that AMD and NVIDIA workflows, model formats, or custom-node configurations are interchangeable. Validate the exact workflow on your hardware before using it in production.

### Optional Cloud Compute

If local hardware is insufficient, the project can also use supported cloud ComfyUI execution through RunningHub. Cloud generation requires a RunningHub account, API key, and compatible workflow configuration. Provider usage may incur charges; check the provider's current pricing and terms before submitting jobs.

- [RunningHub](https://www.runninghub.cn/)
- [RunningHub API documentation and key management](https://www.runninghub.cn/call-api/bill-task?tab=keys&type=consumer)

## Hardware and Models

Hardware requirements vary substantially with model size, precision, resolution, frame count, workflow design, and ComfyUI node configuration.

A GPU with **12 GB or more of VRAM is a practical starting point for local experimentation**, not a guarantee that every workflow will run. Some workflows require more memory; optimized quantized workflows may have different requirements. CPU, system RAM, storage, and disk bandwidth also affect the experience.

The project does not claim universal low-VRAM compatibility. Treat a hardware configuration as supported only after the relevant workflows have been tested on that hardware.

For local video generation, plan for:

- Sufficient GPU memory for the selected H3 workflow and its supporting models.
- Adequate system memory and free disk space for model files, intermediate assets, and rendered videos.
- A working FFmpeg installation.
- Time to download and validate model files and ComfyUI dependencies.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="images/j1.png" alt="Project home"></td>
    <td width="50%"><img src="images/j2.png" alt="Chapter management"></td>
  </tr>
  <tr>
    <td width="50%"><img src="images/j3.png" alt="Service configuration"></td>
    <td width="50%"><img src="images/j4.png" alt="Asset library"></td>
  </tr>
  <tr>
    <td width="50%"><img src="images/j5.png" alt="Shot review"></td>
    <td width="50%"><img src="images/j6.png" alt="Final video export"></td>
  </tr>
</table>

## Samples

See [Sample Outputs](docs/run_demo.md) for examples and instructions for using the built-in sample projects.

The repository also includes sample assets under `public/samples/` where available. You can use them to explore the project structure and understand how source material, assets, prompts, and rendered outputs are organized.

## Documentation

| Document | Description |
|---|---|
| [Technical Documentation](docs/technical_EN.md) | Tech stack, installation, configuration, usage, APIs, tests, and limitations |
| [Agent Architecture](docs/agent-architecture.md) | Built-in Agent runtime, external CLI runtimes, and the MCP tool bridge |
| [Writer API Design](docs/writer-api-plan.md) | Design notes for writing project content through AI coding tools |
| [Sample Outputs](docs/run_demo.md) | Example projects and generated results |
| [SKILL.md](SKILL.md) | Agent skill instructions and tool-use contract |
| [中文 README](README.md) | Simplified Chinese project overview |

## Roadmap

Development priorities include:

- Improving story-to-storyboard alignment and shot-level prompt validation.
- Strengthening character, prop, camera, and spatial continuity across cuts.
- Improving review, approval, and targeted regeneration workflows.
- Expanding workflow compatibility and documenting tested hardware configurations.
- Improving reliability, observability, and security for Agent tool execution.
- Evaluating additional video-generation backends and deployment options.

Roadmap items are plans, not claims that the corresponding capabilities are already complete. Follow the repository's Issues and Pull Requests for implementation status.

## Contributing

Contributions are welcome, including:

- Bug reports with reproducible steps and relevant logs.
- ComfyUI workflow examples and hardware test reports.
- Improvements to story, storyboard, prompt, and continuity validation.
- Code, documentation, tests, and translations.

Before opening a pull request, please run the relevant tests and describe what you tested. For model- or hardware-dependent changes, state the exact GPU, VRAM, model, workflow, and ComfyUI environment used.

- [Open an Issue](https://github.com/yeesir99/infinite-creation-1/issues)
- [View Pull Requests](https://github.com/yeesir99/infinite-creation-1/pulls)

## Community and Contact

For questions, suggestions, and collaboration, use GitHub Issues or Discussions where available. For commercial licensing inquiries, contact the project maintainer using the address listed in the repository's licensing information.

## Acknowledgements

This project builds on the work of the open-source community, including:

- [Next.js](https://nextjs.org/)
- [MiniMax H3](https://github.com/MiniMax-AI/MiniMax-H3)
- [ComfyUI](https://github.com/Comfy-Org/ComfyUI)
- [OpenClaude](https://github.com/Gitlawb/openclaude)
- [lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar)
- [Short Drama](https://github.com/0xsline/short-drama)
- [Manju Laoli Skill](https://github.com/lixiaoxiao9888-create/manju-laoli-skill)

Thanks to all contributors and maintainers whose work makes this project possible.

## License

This project is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). It is **source-available**, not an OSI-approved open-source license.

The license permits use under its stated noncommercial terms. Commercial use, including use in commercial products or services, may require a separate written license. Read the full [LICENSE](LICENSE) file before using, modifying, or redistributing the project.

Some bundled skills and third-party components may be distributed under their own licenses. Check the license notices in the relevant directories and repositories; those terms may differ from the main project license.

---

Copyright (c) 2026 SwotAtmk
