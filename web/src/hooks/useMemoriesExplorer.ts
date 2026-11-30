import { useCallback, useRef, useState } from "react";
import { fetchAPI } from "$lib/api";
import { shouldOpenTagMigration } from "$lib/tag-migration-prompt";
import { t } from "$lib/i18n";
import { createLatestGate } from "$lib/settings-api";
import { createMemoryActions } from "./useMemoryActions";
import type { MemoryItem, TagInfo } from "$lib/types";

type KeywordCount = { keyword: string; count: number };

export function useMemoriesExplorer() {
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [keywords, setKeywords] = useState<KeywordCount[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedTag, setSelectedTag] = useState("");
  const [selectedKeyword, setSelectedKeyword] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [statsTotal, setStatsTotal] = useState(0);
  const [loadingMemories, setLoadingMemories] = useState(true);
  const [memoriesError, setMemoriesError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showAuthWarning, setShowAuthWarning] = useState(false);
  const [migrationNeeded, setMigrationNeeded] = useState(false);
  const [migrationMessage, setMigrationMessage] = useState("");
  const [migrationConfirmed, setMigrationConfirmed] = useState(false);
  const [tagMigrationOpen, setTagMigrationOpen] = useState(false);
  const [tagMigrationCount, setTagMigrationCount] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState("");
  const [editContent, setEditContent] = useState("");
  const [addTag, setAddTag] = useState("");
  const [addType, setAddType] = useState("");
  const [addTags, setAddTags] = useState("");
  const [addContent, setAddContent] = useState("");

  const tagsGate = useRef(createLatestGate());
  const keywordsGate = useRef(createLatestGate());
  const statsGate = useRef(createLatestGate());
  const memoriesGate = useRef(createLatestGate());
  const migrationGate = useRef(createLatestGate());

  const stateRef = useRef({
    currentPage,
    isSearching,
    searchQuery,
    selectedTag,
    selectedKeyword,
  });
  stateRef.current = { currentPage, isSearching, searchQuery, selectedTag, selectedKeyword };

  const setSelected = useCallback((next: Set<string>) => {
    setSelectedIds(new Set(next));
  }, []);

  const loadTags = useCallback(async () => {
    const isLatest = tagsGate.current.begin();
    const result = await fetchAPI<{ project: TagInfo[] }>("/api/tags");
    if (isLatest() && result.success && result.data) {
      setTags(result.data.project || []);
    }
  }, []);

  // Labels with counts, scoped to the selected project.
  const loadKeywords = useCallback(async (tag: string) => {
    const isLatest = keywordsGate.current.begin();
    const endpoint = tag ? `/api/keywords?tag=${encodeURIComponent(tag)}` : "/api/keywords";
    const result = await fetchAPI<{ keywords: KeywordCount[] }>(endpoint);
    if (isLatest() && result.success && result.data) setKeywords(result.data.keywords || []);
  }, []);

  const loadStats = useCallback(async () => {
    const isLatest = statsGate.current.begin();
    const result = await fetchAPI<{ total: number }>("/api/stats");
    if (isLatest() && result.success && result.data) {
      setStatsTotal(result.data.total);
    }
  }, []);

  const loadMemories = useCallback(
    async (overrides?: {
      page?: number;
      isSearching?: boolean;
      searchQuery?: string;
      selectedTag?: string;
      selectedKeyword?: string;
    }) => {
      const isLatest = memoriesGate.current.begin();
      const {
        currentPage: page,
        isSearching: searching,
        searchQuery: query,
        selectedTag: tag,
        selectedKeyword: keyword,
      } = {
        ...stateRef.current,
        ...overrides,
        currentPage: overrides?.page ?? stateRef.current.currentPage,
      };

      setRefreshing(true);
      setMemoriesError(null);
      void loadKeywords(tag);
      let endpoint = `/api/memories?page=${page}&pageSize=20&includePrompts=true`;
      if (searching) {
        endpoint = `/api/search?q=${encodeURIComponent(query)}&page=${page}&pageSize=20`;
        if (tag) endpoint += `&tag=${encodeURIComponent(tag)}`;
      } else {
        if (tag) endpoint += `&tag=${encodeURIComponent(tag)}`;
        if (keyword) endpoint += `&keyword=${encodeURIComponent(keyword)}`;
      }

      const result = await fetchAPI<{
        items: MemoryItem[];
        totalPages: number;
        total: number;
        page: number;
      }>(endpoint);
      if (!isLatest()) return;
      setRefreshing(false);
      setLoadingMemories(false);

      if (result.success && result.data) {
        setMemories(result.data.items);
        setTotalPages(result.data.totalPages);
        setTotalItems(result.data.total);
        setCurrentPage(result.data.page);
      } else {
        setMemoriesError(result.error || t("toast-update-failed"));
      }
    },
    [loadKeywords]
  );

  const checkMigrationStatus = useCallback(async () => {
    const isLatest = migrationGate.current.begin();
    const result = await fetchAPI<{
      needsMigration: boolean;
      configDimensions: number;
      configModel: string;
      shardMismatches: unknown[];
    }>("/api/migration/detect");
    if (!isLatest()) return;
    if (result.success && result.data?.needsMigration) {
      const shardInfo =
        result.data.shardMismatches.length > 0
          ? t("migration-shards-mismatch", { count: result.data.shardMismatches.length })
          : t("migration-dimension-mismatch");
      setMigrationMessage(
        t("migration-mismatch-details", {
          configDimensions: result.data.configDimensions,
          configModel: result.data.configModel,
          shardInfo,
        })
      );
      setMigrationNeeded(true);
    } else if (result.success) {
      setMigrationNeeded(false);
      setMigrationMessage("");
    }

    const tagResult = await fetchAPI<{ count: number }>("/api/migration/tags/detect");
    const stats = await fetchAPI<{ total: number }>("/api/stats");
    if (!isLatest()) return;
    if (
      tagResult.success &&
      tagResult.data &&
      shouldOpenTagMigration(tagResult.data.count, stats.data?.total ?? 0)
    ) {
      setTagMigrationCount(tagResult.data.count);
      setTagMigrationOpen(true);
    }
  }, []);

  const checkAuthWarning = useCallback(async () => {
    try {
      const response = await fetch("/api/health", { credentials: "same-origin" });
      if (!response.ok) return;
      const data = await response.json();
      if (data?.authEnabled === true) {
        setShowAuthWarning(false);
        return;
      }
      const host = window.location.hostname.toLowerCase();
      const loopback =
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "[::1]" ||
        host === "::1" ||
        (host.startsWith("::ffff:") && host.endsWith("127.0.0.1"));
      setShowAuthWarning(!loopback);
    } catch {
      /* ignore */
    }
  }, []);

  function performSearch() {
    const query = searchInput.trim();
    if (!query) {
      clearSearch();
      return;
    }
    setSearchQuery(query);
    setIsSearching(true);
    setCurrentPage(1);
    setSelectedKeyword("");
    void loadMemories({ page: 1, isSearching: true, searchQuery: query, selectedKeyword: "" });
  }

  function clearSearch() {
    setSearchQuery("");
    setSearchInput("");
    setIsSearching(false);
    setCurrentPage(1);
    void loadMemories({ page: 1, isSearching: false, searchQuery: "" });
  }

  function onTagFilterChange(value: string) {
    setSelectedTag(value);
    setCurrentPage(1);
    setIsSearching(false);
    setSearchQuery("");
    setSearchInput("");
    void loadMemories({ page: 1, isSearching: false, searchQuery: "", selectedTag: value });
  }

  function onKeywordFilterChange(value: string) {
    setSelectedKeyword(value);
    setCurrentPage(1);
    setIsSearching(false);
    setSearchQuery("");
    setSearchInput("");
    void loadMemories({ page: 1, isSearching: false, searchQuery: "", selectedKeyword: value });
  }

  function resetForSpaceSwitch() {
    setSelectedTag("");
    setSelectedKeyword("");
    setSelectedIds(new Set());
    setIsSearching(false);
    setSearchQuery("");
    setSearchInput("");
    setCurrentPage(1);
    setMigrationNeeded(false);
    setMigrationMessage("");
    setMigrationConfirmed(false);
    void loadMemories({
      page: 1,
      isSearching: false,
      searchQuery: "",
      selectedTag: "",
      selectedKeyword: "",
    });
  }

  function onSelect(id: string, selected: boolean) {
    const next = new Set(selectedIds);
    if (selected) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  function selectAllCurrentPage() {
    const next = new Set(selectedIds);
    for (const m of memories) next.add(m.id);
    setSelected(next);
  }

  function deselectAll() {
    setSelected(new Set());
  }

  function openEdit(id: string) {
    const memory = memories.find((m) => m.id === id && m.type === "memory");
    if (!memory) return;
    setEditId(id);
    setEditContent(memory.content);
    setEditOpen(true);
  }

  const actions = createMemoryActions({
    addContent,
    addTag,
    addType,
    addTags,
    editId,
    selectedIds,
    migrationConfirmed,
    setAddContent,
    setAddTags,
    setAddType,
    setEditOpen,
    setSelected,
    setMigrationNeeded,
    setMigrationConfirmed,
    loadMemories,
    loadStats,
  });

  return {
    tags,
    memories,
    selectedIds,
    selectedTag,
    selectedKeyword,
    onKeywordFilterChange,
    searchInput,
    setSearchInput,
    isSearching,
    currentPage,
    setCurrentPage,
    totalPages,
    totalItems,
    statsTotal,
    loadingMemories,
    memoriesError,
    refreshing,
    showAuthWarning,
    migrationNeeded,
    migrationMessage,
    migrationConfirmed,
    setMigrationConfirmed,
    tagMigrationOpen,
    setTagMigrationOpen,
    tagMigrationCount,
    editOpen,
    setEditOpen,
    editContent,
    addTag,
    setAddTag,
    addType,
    setAddType,
    addTags,
    setAddTags,
    addContent,
    setAddContent,
    loadTags,
    keywords,
    loadStats,
    loadMemories,
    checkMigrationStatus,
    checkAuthWarning,
    performSearch,
    clearSearch,
    onTagFilterChange,
    resetForSpaceSwitch,
    onSelect,
    selectAllCurrentPage,
    deselectAll,
    openEdit,
    ...actions,
  };
}
