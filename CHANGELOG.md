# Changelog

## TEAM 1.1.0-beta.3 — 2026-12-09

- Replace legacy assistant ownership with project-based conversation navigation, simplified sidebar creation, and template cards for research teams and writing styles.
- Keep desktop sign-ins and research model choices consistent across accounts, support pre-creation role defaults with stage overrides, opt-in research budgets, mid-project role edits, per-project context limits with native compaction, and in-app verified Pi runtime update checks.
- Strengthen manuscript review and teaching deliverables: keep adopted materials across revisions, bind discussion drafts to their active version and turn, verify archived HTML against original deliveries, preserve classroom figures through export/archive, export classroom handouts to printable Word with editable blank rows, and open reviewed research documents in the system viewer.
- Ship Apple Silicon macOS preview DMG and ZIP with bundled Electron, Pi SDK, production dependencies and pinned rg/fd tools (ad-hoc preview, not Apple Developer ID signed or notarized).

## TEAM 1.1.0-beta.2 — 2026-11-17

- Ship Apple Silicon macOS preview DMG and ZIP with Electron, Pi SDK, production dependencies and pinned rg/fd tools.
- Add explicit ad-hoc preview packaging while keeping persistent-signature requirements for normal updates. No Developer ID or notarization claim.
- Keep macOS 13 as the minimum binary deployment target and verify packaged runtime imports with an isolated account and bundled Node runtime.
- Preserve the original research/profile directories; accounts and models remain user-configured. See [installation](docs/team-macos-install.md).

## TEAM 1.1.0-beta.1 — 2026-11-16

- Define TEAM as a Pi-powered research assistance tool, with a new original T icon and updated product copy.
- Retain the mentor, researchers A/B and librarian; support user-led guided discussion, manuscript versions, editable Word delivery, portable archives and recovery/usage controls.
- Keep the existing Lancer data directory and Pi configuration compatibility. No automatic migration or deletion of user research.
- Publish a filtered source snapshot and checksums. No signed installer, real-model acceptance or cross-platform functional claim in this beta.
- See [TEAM release notes](docs/team-release.md) and [installation / Pi compatibility](docs/team-install.md).

## Unreleased — November 1 Alpha preparation

- Upgrade the Electron runtime and patch production dependencies.
- Upgrade pnpm, Vite and electron-builder, backport vulnerable transitive build dependencies, and audit development tools in CI as well as runtime dependencies.
- Remove the old electron-builder patch after verifying its signing and Windows path fixes are included upstream.
- Preserve the current conversation layout, GitTree, light paths and running borders.
- Bound recursive parallel task creation and add a provider-reported token admission limit.
- Repair ordering when partial Doubao snapshots reveal earlier instructions.
- Read collapsed Doubao user bubbles and exclude native date labels; retain older mirrors in expandable records during migration.
- Confirm native sends against the current Doubao composer, preserving single submission and conversation/focus checks.
- Honor configured downloader and FFmpeg paths when acquiring and merging video.
- Align source setup, local signing and website release links with Lancer.
- Add environment diagnostics and a filtered source export with file hashes.
- Keep release helpers in clean source exports and derive package metadata from the fork's own repository.
- Support native OAuth video analysis when model configuration only supplies model overlays.
- Update live and native regression checks for the current conversation layout and explicit test language.
- Export a standalone Light UI package with a runnable demo and reuse prompt.

Release status and validation limits are recorded in [release readiness](docs/release-readiness.md). This entry does not announce a published release.
