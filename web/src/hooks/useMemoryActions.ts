import type { FormEvent } from "react";
import { toast } from "sonner";
import { fetchAPI } from "$lib/api";
import { t } from "$lib/i18n";

export interface MemoryActionsInput {
  addContent: string;
  addTag: string;
  addType: string;
  addTags: string;
  editId: string;
  selectedIds: Set<string>;
  migrationConfirmed: boolean;
  setAddContent: (value: string) => void;
  setAddTags: (value: string) => void;
  setAddType: (value: string) => void;
  setEditOpen: (open: boolean) => void;
  setSelected: (next: Set<string>) => void;
  setMigrationNeeded: (needed: boolean) => void;
  setMigrationConfirmed: (confirmed: boolean) => void;
  loadMemories: () => Promise<void>;
  loadStats: () => Promise<void>;
}

/** Mutation helpers for `useMemoriesExplorer` (`add`, `edit`, `delete`, `pin`, cleanup, migration). */
export function createMemoryActions(deps: MemoryActionsInput) {
  async function addMemory(e: FormEvent) {
    e.preventDefault();
    const content = deps.addContent.trim();
    if (!content || !deps.addTag) {
      toast.error(t("toast-add-error"));
      return;
    }
    const tagsList = deps.addTags
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const result = await fetchAPI("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content,
        containerTag: deps.addTag,
        type: deps.addType || undefined,
        tags: tagsList,
      }),
    });
    if (result.success) {
      toast.success(t("toast-add-success"));
      deps.setAddContent("");
      deps.setAddTags("");
      deps.setAddType("");
      await deps.loadMemories();
      await deps.loadStats();
    } else {
      toast.error(result.error || t("toast-add-failed"));
    }
  }

  async function saveEdit(content: string) {
    const result = await fetchAPI(`/api/memories/${deps.editId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    if (result.success) {
      toast.success(t("toast-update-success"));
      deps.setEditOpen(false);
      await deps.loadMemories();
    } else {
      toast.error(result.error || t("toast-update-failed"));
    }
  }

  async function deleteMemory(id: string, isLinked: boolean) {
    if (!confirm(isLinked ? t("confirm-delete-pair") : t("confirm-delete"))) return;
    const result = await fetchAPI(`/api/memories/${id}?cascade=true`, { method: "DELETE" });
    if (result.success) {
      toast.success(t("toast-delete-success"));
      const next = new Set(deps.selectedIds);
      next.delete(id);
      deps.setSelected(next);
      await deps.loadMemories();
      await deps.loadStats();
    } else {
      toast.error(result.error || t("toast-delete-failed"));
    }
  }

  async function deletePrompt(id: string, isLinked: boolean) {
    if (!confirm(isLinked ? t("confirm-delete-prompt") : t("confirm-delete"))) return;
    const result = await fetchAPI(`/api/prompts/${id}?cascade=true`, { method: "DELETE" });
    if (result.success) {
      toast.success(t("toast-delete-success"));
      const next = new Set(deps.selectedIds);
      next.delete(id);
      deps.setSelected(next);
      await deps.loadMemories();
      await deps.loadStats();
    } else {
      toast.error(result.error || t("toast-delete-failed"));
    }
  }

  async function bulkDelete() {
    if (deps.selectedIds.size === 0) return;
    if (!confirm(t("confirm-bulk-delete", { count: deps.selectedIds.size }))) return;
    const ids = Array.from(deps.selectedIds);
    const promptIds = ids.filter((id) => id.startsWith("prompt_"));
    const memoryIds = ids.filter((id) => !id.startsWith("prompt_"));
    const remaining = new Set(deps.selectedIds);
    const errors: string[] = [];

    if (promptIds.length > 0) {
      const res = await fetchAPI("/api/prompts/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: promptIds, cascade: true }),
      });
      if (res.success) {
        for (const id of promptIds) remaining.delete(id);
      } else {
        errors.push(res.error || t("toast-delete-failed"));
      }
    }
    if (memoryIds.length > 0) {
      const res = await fetchAPI("/api/memories/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: memoryIds, cascade: true }),
      });
      if (res.success) {
        for (const id of memoryIds) remaining.delete(id);
      } else {
        errors.push(res.error || t("toast-delete-failed"));
      }
    }

    deps.setSelected(remaining);
    if (errors.length > 0) {
      toast.error(errors[0]!);
    } else {
      toast.success(t("toast-bulk-delete-success"));
    }
    await deps.loadMemories();
    await deps.loadStats();
  }

  async function pinMemory(id: string) {
    const result = await fetchAPI(`/api/memories/${id}/pin`, { method: "POST" });
    if (result.success) {
      toast.success(t("toast-update-success"));
      await deps.loadMemories();
    } else toast.error(result.error || t("toast-update-failed"));
  }

  async function unpinMemory(id: string) {
    const result = await fetchAPI(`/api/memories/${id}/unpin`, { method: "POST" });
    if (result.success) {
      toast.success(t("toast-update-success"));
      await deps.loadMemories();
    } else toast.error(result.error || t("toast-update-failed"));
  }

  async function runCleanup() {
    if (!confirm(t("confirm-cleanup"))) return;
    toast.info(t("status-cleanup"));
    const result = await fetchAPI("/api/cleanup", { method: "POST" });
    if (result.success) {
      toast.success(t("toast-cleanup-success"));
      await deps.loadMemories();
      await deps.loadStats();
    } else toast.error(result.error || t("toast-cleanup-failed"));
  }

  async function runDeduplication() {
    if (!confirm(t("confirm-dedup"))) return;
    toast.info(t("status-dedup"));
    const result = await fetchAPI("/api/deduplicate", { method: "POST" });
    if (result.success) {
      toast.success(t("toast-dedup-success"));
      await deps.loadMemories();
      await deps.loadStats();
    } else toast.error(result.error || t("toast-dedup-failed"));
  }

  async function runMigration(strategy: "fresh-start" | "re-embed") {
    if (!deps.migrationConfirmed) {
      toast.error(t("toast-migration-failed"));
      return;
    }
    const strategyName =
      strategy === "fresh-start" ? "Fresh Start (Delete All)" : "Re-embed (Preserve Data)";
    if (
      !confirm(`Run ${strategyName} migration?\n\nThis operation is IRREVERSIBLE.\n\nContinue?`)
    ) {
      return;
    }
    toast.info(t("status-migration-init"));
    const result = await fetchAPI("/api/migration/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ strategy }),
    });
    if (result.success) {
      toast.success(t("toast-migration-success"));
      deps.setMigrationNeeded(false);
      deps.setMigrationConfirmed(false);
      await deps.loadMemories();
      await deps.loadStats();
    } else toast.error(result.error || t("toast-migration-failed"));
  }

  return {
    addMemory,
    saveEdit,
    deleteMemory,
    deletePrompt,
    bulkDelete,
    pinMemory,
    unpinMemory,
    runCleanup,
    runDeduplication,
    runMigration,
  };
}
