import { atom, read, update } from "claude-code";

import { callTitle, queryLine, sectionsIn } from "./omms-recall-parse.js";

// A fold-out row at the top of each reply for each OMMS recall made for it,
// drawn like a tool call: `▸ ● memory [mode=search, query="...", limit=4]`.
// Press it to read the query and the memories with their ids.
// The memories are read from the context the OMMS hooks inject (`session.append`,
// door `hook-context`), so this module runs no second retrieval.

const open = atom({ plugin: "omms", key: "recall-open" }, {});

/** The text of every text block in one appended row. */
function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      block && typeof block === "object" && "text" in block ? String(block.text) : ""
    )
    .join("\n");
}

/** `67% mem_abc Headline`: the parts of one result line that the section has. */
function resultLine(item) {
  const parts = [];
  if (item.relevance !== null) parts.push(`${item.relevance}%`);
  if (item.id) parts.push(item.id);
  parts.push(item.text);
  return parts.join(" ");
}

const MAX_CLAIMED_REPLIES = 200;

export const registerRecall = (on) => {
  // Recalled since the last reply started. The next reply to draw claims them.
  let pending = [];
  const claimed = new Map();
  // The prompt OMMS searched with; only a search section takes it.
  let lastPrompt = null;

  on("prompt.submit", async ($, e, next) => {
    lastPrompt = e.text;
    return next(e);
  });

  on("session.append", { door: "hook-context" }, async ($, e, next) => {
    const sections = e.agentId ? [] : sectionsIn(textOf(e.message.content));
    for (const { kind, query, items } of sections) {
      const own = kind === "search" ? lastPrompt : query;
      pending = [...pending, { mode: kind, query: own, items }];
      if (kind === "search") lastPrompt = null;
    }
    return next(e);
  }).catch(($, e, next) => next(e));

  on("ui.render", { component: "AssistantMessage" }, async ($, e, next) => {
    const inner = await next(e);
    if (!e.props.isFirstOfReply) return inner;

    if (!claimed.has(e.requestId)) {
      if (claimed.size >= MAX_CLAIMED_REPLIES) {
        const oldest = claimed.keys().next().value;
        if (oldest !== undefined) claimed.delete(oldest);
      }
      claimed.set(e.requestId, pending);
      $.ui.log(`omms: reply ${e.requestId} claimed ${pending.length} recalls`, { to: "debug" });
      pending = [];
      // A prompt that found no memories must not name a later recall, such as
      // one after compaction. Its recall, if any, was taken above.
      lastPrompt = null;
    }
    const calls = claimed.get(e.requestId) ?? [];
    if (calls.length === 0) return inner;

    const openRows = await read($, open);
    const { Box, Button, Text } = $.ui.resolve(e);
    return (
      <Box flexDirection="column">
        {calls.map((call, index) => {
          const id = `${e.requestId}-${index}`;
          const isOpen = Boolean(openRows[id]);
          return (
            <Box key={id} flexDirection="column">
              <Button
                key={`omms-recall-${id}`}
                onPress={() => update($, open, (now) => ({ ...now, [id]: !now[id] }))}
              >
                <Text dimColor>{isOpen ? "▾ " : "▸ "}</Text>
                <Text color="success">● </Text>
                <Text bold>memory</Text>
                <Text dimColor> {callTitle(call).slice("memory ".length)}</Text>
              </Button>
              {isOpen && (
                <Box flexDirection="column">
                  <Text dimColor>
                    {"    "}mode: {call.mode}
                  </Text>
                  {call.query && (
                    <Text dimColor>
                      {"    "}query: {queryLine(call.query, 300)}
                    </Text>
                  )}
                  <Text dimColor>
                    {"    "}limit: {call.items.length}
                  </Text>
                  <Text dimColor>{"    "}results:</Text>
                  {call.items.map((item, n) => (
                    <Text key={`${id}-item-${n}`} dimColor>
                      {"      "}
                      {n + 1}. {resultLine(item)}
                    </Text>
                  ))}
                </Box>
              )}
            </Box>
          );
        })}
        {inner}
      </Box>
    );
  });
};
