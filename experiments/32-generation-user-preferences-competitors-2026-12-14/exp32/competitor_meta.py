"""Pure competitor metadata, arm constants, exceptions, and model-arm selection rules."""

from __future__ import annotations

from pathlib import Path
from typing import Any

OMMS_ARMS = ("R", "R0")
COMPETITOR_CROSS_ARMS = ("C1", "C2")
COMPETITOR_DEFAULT_ARMS = ("C1d", "C2d")
ALL_COMPETITOR_ARMS = (*COMPETITOR_CROSS_ARMS, *COMPETITOR_DEFAULT_ARMS)
STATEFUL_ARMS = (*OMMS_ARMS, *ALL_COMPETITOR_ARMS)
FALLBACK_COMPETITOR_ORDER = ("openviking", "agentmemory", "pi-memory")

# Pinned vendor metadata from `competitors/*.md` (2026-12-14 offline dry checks).
PINNED_COMPETITOR_METADATA: dict[str, dict[str, Any]] = {
    "hindsight": {
        "repo": "https://github.com/hindsightai/hindsight",
        "stars_2026_12_14": 73093,
        "tag": "v1.3.2",
        "commit": "a37f1f3bc7541195ffbb1492b34d957198475698",
        "npm_package": "@vectorize-io/hindsight-coding-agents@0.9.1",
        "npm_integrity": "sha512-sy0bT3SmDUp5QwZJkVVkV46cJfPJR2g0R6yS3XkJazxDDaR3dYiEPNGpRszTgIP/zjFc/uN0d+NsH5ZlqQKjIw==",
        "pypi_packages": ["hindsight-api==1.3.2", "hindsight-embed==1.3.2"],
        "pi_extension_relpath": "node_modules/@vectorize-io/hindsight-coding-agents/dist/pi.js",
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "local_models": ["BAAI/bge-small-en-v1.5", "hindsight-ai/hs-rerank-1"],
        "vendor_default_is_global": False,
        "unverified_paid_gate_3_4": [
            "live_openrouter_deepseek_retain_and_recall",
            "pg0_custom_port_uri_binding_live",
            "cross_repo_bankId_exp32_seq_injection_in_before_provider_request",
        ],
    },
    "claude-mem": {
        "repo": "https://github.com/thedotmack/claude-mem",
        "stars_2026_12_14": 122889,
        "tag": "v17.4.1",
        "commit": "b7bdad16b58dbafc71c90b993cfcb1de289ed808",
        "npm_package": "claude-mem@17.4.1",
        "npm_integrity": "sha512-2BoeDt4b/awyaZVZBzdhVEdzWxQTuzG57fBuDcHQjwOpRyh7HpuamhYM8mkpRqy0bRShZ7V7reHOaE74rI+Nnw==",
        "pi_extension_relpath": "node_modules/claude-mem/dist/pi-extension/index.js",
        "worker_relpath": "node_modules/claude-mem/plugin/scripts/worker-service.cjs",
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "local_models": ["all-MiniLM-L6-v2"],
        "vendor_default_is_global": False,
        "unverified_paid_gate_3_4": [
            "live_openrouter_deepseek_observer_and_health_provider_check",
            "cross_repo_CLAUDE_MEM_PROJECT_ENVIRONMENTS_and_smart_rules_inject",
            "uvx_chroma_mcp_under_env_i",
        ],
    },
    "openviking": {
        "repo": "https://github.com/volcengine/OpenViking",
        "stars_2026_12_14": 43650,
        "tag": "v0.5.9",
        "commit": "bcb3127477e645ac2d3198b7ece9f1f28a9520b2",
        "pypi_packages": ["openviking==0.5.9"],
        "pi_extension_relpath": "openviking-pi-ext/index.ts",
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "vendor_default_is_global": False,
        "unverified_paid_gate_3_4": [
            "live_openrouter_vlm_extraction_and_max_tokens_cap",
            "local_gguf_embedding_runtime_in_venv",
            "peerId_exp32_seq_workspacePeer_false_cross_repo_recall",
        ],
    },
    "agentmemory": {
        "repo": "https://github.com/rohitg00/agentmemory",
        "stars_2026_12_14": 30924,
        "tag": "v0.9.36",
        "commit": "d82d75da76a93c84a9be7044c8b8a4b18aa5168a",
        "npm_packages": ["@agentmemory/agentmemory@0.9.36", "@agentmemory/pi@0.1.1"],
        "npm_integrities": {
            "@agentmemory/pi@0.1.1": "sha512-WFcygqG0gBLqkCOvTxy3y/0L5jqCIP8s59zSphtzvapnT+lf9E2yVnNdLB3k6UQk4LluEDJWbuX0uiiUquCZMw==",
            "@agentmemory/agentmemory@0.9.36": "sha512-TZZDIG8tdf10DwhyIN0eq0kqWtsoHIq40xFq+DBMqZSUXkZBdskzvxWVjHnEgYh9MjSDzqPRGJMtAI1yXuVpVA==",
        },
        "pi_extension_relpath": "node_modules/@agentmemory/pi/dist/index.mjs",
        "cli_relpath": "node_modules/.bin/agentmemory",
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "local_models": ["Xenova/all-MiniLM-L6-v2"],
        "vendor_default_is_global": False,
        "unverified_paid_gate_3_4": [
            "live_openrouter_compression_env_var_name",
            "local_minilm_embedding_under_env_i",
            "AGENTMEMORY_PROJECT_NAME_exp32_seq_cross_repo_recall",
        ],
    },
    "pi-memory": {
        "repo": "https://github.com/jayzeng/pi-memory",
        "stars_2026_12_14": 237,
        "tag": "v0.4.2",
        "commit": "39e6b998a2279c8fad4a2c6c64e26828c1d6023e",
        "npm_package": "pi-memory@0.4.2",
        "npm_integrity": "sha512-voH+1MalADyVN23p79g4atdtPxzr1bDcfk1y0uCJL0xfodiSzNA5V5CcmODBTtHlrQzDT+AgasYPlgNWg8YPRQ==",
        "pi_extension_relpath": "node_modules/pi-memory/index.ts",
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "vendor_default_is_global": True,
        "unverified_paid_gate_3_4": [
            "PI_MEMORY_EXIT_SUMMARY_MODEL_openrouter_registry_resolution",
            "EXIT_SUMMARY_MIN_MESSAGES_4_threshold_on_single_turn",
            "daily_markdown_injection_on_task_2",
        ],
    },
}


class ArtefactVerificationError(RuntimeError):
    """Raised when a pinned tarball, config template, or model file fails hash verification."""


class CompetitorVendorGapError(RuntimeError):
    """Raised when a competitor tool is not yet installed into `output/tools/<slug>` or lacks spec."""

    def __init__(self, slug: str, gaps: tuple[str, ...]):
        self.slug = slug
        self.gaps = gaps
        joined = ", ".join(gaps)
        super().__init__(
            f"Competitor '{slug}' is not ready for live execution ({joined}); "
            f"run competitor tool staging into output/tools/{slug} per competitors/{slug}.md."
        )


class CompetitorStartError(RuntimeError):
    """Raised when a competitor service fails to launch or reach HTTP health within timeout."""

    def __init__(
        self,
        slug: str,
        detail: str,
        *,
        log_path: Path | None = None,
        log_tail: str = "",
    ):
        self.slug = slug
        self.detail = detail
        self.log_path = log_path
        self.log_tail = log_tail
        parts = [f"competitor {slug} start failed: {detail}"]
        if log_path is not None:
            parts.append(f"log={log_path}")
        if log_tail.strip():
            parts.append(f"log_tail:\n{log_tail.strip()}")
        super().__init__("\n".join(parts))


def resolve_arm_competitor(arm: str, plan: dict) -> tuple[str, str]:
    comp_cfg = (plan.get("design") or {}).get("competitors") or {}
    c1_slug = comp_cfg.get("C1", {}).get("active_slug") or comp_cfg.get("C1", {}).get("slug", "hindsight")
    c2_slug = comp_cfg.get("C2", {}).get("active_slug", "claude-mem")
    mapping = {
        "C1": (c1_slug, "cross_repo"),
        "C1d": (c1_slug, "vendor_default"),
        "C2": (c2_slug, "cross_repo"),
        "C2d": (c2_slug, "vendor_default"),
    }
    if arm not in mapping:
        raise KeyError(f"Not a competitor arm: {arm!r}")
    return mapping[arm]


def active_arms_for_model(plan: dict, model: str) -> list[str]:
    """Ordered main-study arms active on `model` under `plan.json` and Owner Choice 11."""
    design = plan["design"]
    comp_cfg = design.get("competitors") or {}
    choices = plan.get("owner_choices") or {}
    excluded_arms = set(design.get("excluded_arms") or [])
    excluded_cells = {(c["model"], c["arm"]) for c in design.get("main_cells_exclude") or []}
    default_arm_models = set(design.get("vendor_default_arm_models") or ["claude-sonnet-5-5"])

    c1_qualified = comp_cfg.get("C1", {}).get("qualified", True) is not False
    c2_qualified = comp_cfg.get("C2", {}).get("qualified", True) is not False
    c2_slug = comp_cfg.get("C2", {}).get("active_slug", "claude-mem")
    skip_c2d = (
        c2_slug == "pi-memory"
        and choices.get("choice_11_pi_memory_c2d_mode", "skip_c2d") == "skip_c2d"
    )

    ordered: list[str] = []
    for arm in design["arms"]:
        if arm in excluded_arms or (model, arm) in excluded_cells:
            continue
        if arm in ("C1", "C1d") and not c1_qualified:
            continue
        if arm in ("C2", "C2d") and not c2_qualified:
            continue
        if arm in COMPETITOR_DEFAULT_ARMS and model not in default_arm_models:
            continue
        if arm == "C2d" and skip_c2d:
            continue
        ordered.append(arm)
    return ordered
