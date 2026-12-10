# Agent Cockpit — Specification

> **This specification is the single source of truth for the Agent Cockpit project.** It contains every endpoint, data model, behavior, and implementation detail needed to rewrite the project from scratch. Each section is maintained in its own file for navigability and depth.

## Table of Contents

| Section | File | Description |
|---------|------|-------------|
| 1. Overview | [This file](#1-overview) | Core use case, key principles |
| 2. Data Models & File Structure | [spec-data-models.md](spec-data-models.md) | On-disk layout, JSON schemas, workspace identity and storage keys |
| 3. API Endpoints | [spec-api-endpoints.md](spec-api-endpoints.md) | REST + WebSocket API surface |
| 4. Backend Services | [spec-backend-services.md](spec-backend-services.md) | ChatService, adapter system, KB pipeline, update service |
| 4.2 Grok Build | [spec-grok-build.md](spec-grok-build.md) | ACP transport, profiles/auth, interactions, background work, usage/media, native goals, and compatibility checks |
| 4.2 Cortex Code chat and setup | [spec-cortex-code.md](spec-cortex-code.md) | CoCo profiles, shared authentication, durable chat/MCP, sequential processors, PNG OCR, native KB, Workspace Context and Routine workflows and processor selection, desktop profile/catalog controls and desktop/mobile decisions, queue/abort/reconnect ownership, honest usage, scoped native mobile media/history, responsive authentication acceptance and optional standalone installation/doctor discovery and version-gated native CLI updates; human remote-browser and platform gates remain pending |
| 4.2 Antigravity local chat/processors | [spec-antigravity.md](spec-antigravity.md) | Reviewed installed macOS ACP chat, explicit processors, actual KB text/Workspace Context/Routine workflows with stub outreach and real timeout; native lifecycle/browser/usage acceptance; restricted Memory/media/setup/update/platform gates remain independent |
| 5. Workspace Context Feature | [spec-workspace-context.md](spec-workspace-context.md) | Markdown-first workspace operating memory, CLI-maintained context files, scan and maintenance runs |
| 6. Workspace Routines | [spec-routines.md](spec-routines.md) | Workspace-owned markdown workflows, scheduled/manual harness runs, proposal installation, run folders, and Telegram outreach destination pairing |
| 7. Server Initialization & Security | [spec-server-security.md](spec-server-security.md) | Config, startup order, auth, CSRF, CSP |
| 8. Frontend Behavior | [spec-frontend.md](spec-frontend.md) | SPA architecture, streaming, KB browser, settings |
| 9. Mobile PWA Client | [spec-mobile-pwa.md](spec-mobile-pwa.md) | Installable mobile web client architecture, implemented slice, deferred work |
| 10. Export, Limitations & Deployment | [spec-deployment.md](spec-deployment.md) | Markdown export, known limitations, deployment |
| 11. Testing & CI/CD | [spec-testing.md](spec-testing.md) | Test suite, test files, CI workflows |
| 12. Documentation Coverage & Feature Flows | [spec-coverage.md](spec-coverage.md) | Documentation inventory, source-to-doc traceability matrix, and cross-feature diagrams |

### Design Documents

Design and planning documents that preserve product intent, implementation plans, or historical rationale alongside the implemented specification:

| Document | Status | Description |
|----------|--------|-------------|
| [design/antigravity-implementation-plan.md](design/antigravity-implementation-plan.md) | Reviewed local chat registered; native app/search and selected desktop/mobile text/decisions/queues/Stop/usage pass | Full phased implementation, scoped evidence and independent remaining-work tracker |
| [research/antigravity-capability-decisions.md](research/antigravity-capability-decisions.md) | Local tracked-process contract and independent capability deferrals | Public policy, strict processors, goals/agents/steering, billing/isolation/platform residual requirements |
| [design/cortex-code-implementation-plan.md](design/cortex-code-implementation-plan.md) | Implemented macOS 1.2.35 core/background scope; C54–C59 workflows/deferrals/docs/regression/review preparation complete. C35 strict Memory certified on the exact macOS arm64 build; C26 and native C52/C53 remain pending | CoCo implementation, evidence and residual gates |
| [research/cortex-code-restricted-processors.md](research/cortex-code-restricted-processors.md) | Native zero-tool headless boundary, strict Memory workflows and exact build/platform gates | CoCo G1/C35 evidence |
| [design/cortex-code-review.md](design/cortex-code-review.md) | Local review/PR preparation | ADR/mobile review, full implemented scope, validation and residual gates; no external PR/release action |
| [design/claude-code-interactive/implementation-plan.md](design/claude-code-interactive/implementation-plan.md) | Implemented | End-to-end implementation plan for a separate Claude Code Interactive backend using hidden PTY control, transcript-derived events, shared Claude profiles, and provider-specific CLI compatibility warnings |
| [design/claude-code-interactive/hardening-plan.md](design/claude-code-interactive/hardening-plan.md) | Implemented | Follow-up hardening plan for Claude Code Interactive terminal query responses, hook-driven lifecycle signals, transcript finalization, and real-CLI drift coverage |
| [design/knowledge-base/ingestion-hybrid.md](design/knowledge-base/ingestion-hybrid.md) | Implemented | Hybrid AI-assisted KB ingestion (PDF/DOCX/PPTX/image conversion at ingest time) — shipped across PRs #213–#228 |
| [design/knowledge-base/vnext-implementation-plan.md](design/knowledge-base/vnext-implementation-plan.md) | Implemented | Phased Knowledge Base vNext plan: document structure, chunked digestion, gleaning, glossary expansion, graph retrieval, synthesis history, and pipeline visualization |

### Archived Documents

Historical plans and superseded specifications live under `docs/archive/`.
They are retained for context and ADR/path compatibility, but current behavior
is defined by the canonical specs above.

| Document | Status | Description |
|----------|--------|-------------|
| [archive/cli-profiles-multi-account-plan.md](archive/cli-profiles-multi-account-plan.md) | Historical | Completed CLI Profiles multi-account implementation plan; current CLI profile behavior uses `harness` as the canonical runtime identity |
| [archive/context-map-spec.md](archive/context-map-spec.md) | Historical | Superseded Context Map specification retained for historical compatibility; Workspace Context is the current markdown-first feature |
| [archive/post-issue-290-improvement-plan.md](archive/post-issue-290-improvement-plan.md) | Historical | Completed post-issue-290 cleanup plan for frontend modules, public/v2 removal, audit remediation, and mobile self-update builds |
| [archive/windows-installer-implementation-plan.md](archive/windows-installer-implementation-plan.md) | Historical | Completed Windows installer implementation plan; current release and installer behavior is specified in deployment specs |

### Public Documentation

User-facing documentation explains how to install, configure, and operate Agent
Cockpit without reading the implementation specification:

| Document | Description |
|----------|-------------|
| [README.md](README.md) | Public docs entry point that routes to user, deploy, and reference guides. |
| [user/README.md](user/README.md) | User guide for quickstart, backends, Ollama/OpenCode local models, Memory, Knowledge Base, Workspace Context, Workspace Routines, and mobile PWA. |
| [user/antigravity.md](user/antigravity.md) | Reviewed installed local-chat setup using terminal login, compatibility checks and independent limitations. |
| [deploy/README.md](deploy/README.md) | Deploy guide for platform installers, remote access, security, Install Doctor, and updates. |
| [reference/README.md](reference/README.md) | Technical reference for environment variables, data layout, backend capabilities, development, and testing. |
| [product-positioning.md](product-positioning.md) | Public-copy message architecture for keeping positioning provider-neutral and user-owned-context focused. |

### Notes & Findings

Engineering notes that capture empirical findings — not proposals or specs, but durable knowledge worth preserving:

| Document | Description |
|----------|-------------|
| [research/antigravity-acp-evaluation.md](research/antigravity-acp-evaluation.md) | Official 1.5.9 help/anonymous ACP/missing-auth evidence, policy ambiguity and native acceptance gaps; no model/repository data sent. |
| [research/antigravity-restricted-processors.md](research/antigravity-restricted-processors.md) | A38 research-only headless/custom-agent/request-capture evidence and G11 deferral; restricted Memory stays disabled. |
| [research/claude-code-interactive.md](research/claude-code-interactive.md) | Research prompt and test matrix for evaluating Claude Code Interactive viability without Remote Control or a user-facing terminal. |
| [research/claude-code-interactive-report.md](research/claude-code-interactive-report.md) | Findings from the Claude Code Interactive spike: hidden PTY plus transcript watching is viable but private-shape/version-sensitive. |
| [research/kiro-bedrock-parity.md](research/kiro-bedrock-parity.md) | Differences observed between Kiro (AWS Bedrock-routed) and Claude Code (direct Anthropic API) for Opus 4.7 — image format/dimension caps, ACP stream termination, JSON-RPC error extraction, etc. |
| [research/grok-build-acp-evaluation.md](research/grok-build-acp-evaluation.md) | Grok Build ACP capability matrix, authenticated protocol findings, integration scope, and verification gates underlying the Grok Build implementation. |
| [research/cortex-code-acp-evaluation.md](research/cortex-code-acp-evaluation.md) | Authenticated CoCo ACP probes, successful remote OAuth setup mechanism, native MCP plugin transport, historical compatibility gaps, with current implementation and deferral references. |
| [research/cortex-code-capability-decisions.md](research/cortex-code-capability-decisions.md) | C56 native capability deferrals, existing guards, current official references and evidence required before enabling more features. |
| [research/cortex-code-linux-acceptance.md](research/cortex-code-linux-acceptance.md) | Pending C52 Ubuntu prerequisites, prepared systemd/private-PM2 runner, local guard/helper checks, credential-store and install/update gates. No native Ubuntu pass recorded. |
| [research/cortex-code-windows-acceptance.md](research/cortex-code-windows-acceptance.md) | C53 Windows x64 runtime implementation and simulated resolver/launch/auth/process tests; native PowerShell/ConPTY/auth/install/update acceptance remains pending. |
| [research/copilot-sdk-parity-evaluation.md](research/copilot-sdk-parity-evaluation.md) | Copilot 1.0.105 / SDK 1.0.28 runtime/auth/catalog/input/delegation/goal/usage/media evidence, native Memory/Context/KB/Routine qualification, and documented capability/evidence limits. |
| [research/frontend-surface-split-review-report.md](research/frontend-surface-split-review-report.md) | Review-cycle report for splitting large desktop and mobile frontend surfaces into focused modules without behavior or visual redesign. |
| [research/linux-release-implementation-review-report.md](research/linux-release-implementation-review-report.md) | Review-cycle report for Linux production release support, including phase findings, implemented items, verification commands, and residual test notes. |
| [research/usage-cost-estimation-review-report.md](research/usage-cost-estimation-review-report.md) | Review-cycle report for Usage Cost / Estimated Cost implementation, pricing-source verification, fixes, verification commands, and residual risks. |
| [parity-decisions.md](parity-decisions.md) | Intentional parity decisions between the desktop web UI and the mobile PWA, especially features that are deliberately web-only. |

### Operational Documents

Procedures and prompts for recurring project operations:

| Document | Description |
|----------|-------------|
| [release-workflow.md](release-workflow.md) | Agent-owned production release preparation procedure before the manual GitHub Actions release workflow runs. |
| [release-notes-prompt.md](release-notes-prompt.md) | Prompt contract for generating source-controlled per-release documents from commits, PRs, closed issues, and code changes between release versions. |
| [releases/README.md](releases/README.md) | Directory contract for per-release developer detail documents consumed by the release workflow. |

### Architecture Decision Records

ADRs capture *why* the system is shaped the way it is — the decision made, the alternatives considered, and the tradeoffs accepted. The SPEC documents above describe *what is true now*; ADRs describe *why we chose this and what we rejected*. SPEC sections should cross-link to the ADRs that shaped them, and vice versa, but should not duplicate the rationale.

See [docs/adr/README.md](adr/README.md) for the index and [ADR-0001](adr/0001-record-architecture-decisions.md) for the practice itself. Authoring guidance lives in [CLAUDE.md](../CLAUDE.md#architecture-decision-records-adrs).

---

## 1. Overview

**Agent Cockpit** is a web-based chat interface for interacting with local CLI-based AI agents such as Claude Code, Kiro, OpenAI Codex, OpenCode, Grok Build, and GitHub Copilot. It runs on the same machine as the CLI tools. The server spawns or connects to local CLI processes, streams responses back to the browser via WebSocket, and stores conversations in workspace-scoped files on disk.

### Core Use Case

Install on a machine with one or more supported CLI backends. Expose via a tunnel (for example Cloudflare Tunnel or ngrok). Access from any device and interact with your local CLI remotely through the browser.

### Key Principles

- CLI and web interface **must** run on the same machine — spawns local CLI processes, not remote API calls.
- First-party local owner auth protects access. Legacy OAuth is optional and disabled by default.
- Local requests (localhost/127.0.0.1/::1) bypass authentication for development convenience.
