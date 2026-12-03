import { describe, expect, it } from "bun:test";

describe("homeRelative", () => {
  it("turns the home folder and paths under it into ~ and ~/..., leaving siblings and outside paths unchanged", async () => {
    const { homeRelative } = await import("../src/services/skill-learning/home-path.js");
    expect(homeRelative("/Users/sam", "/Users/sam")).toBe("~");
    expect(homeRelative("/Users/sam/", "/Users/sam")).toBe("~");
    expect(homeRelative("/Users/sam", "/Users/sam/")).toBe("~");
    expect(homeRelative("/Users/sam/.agents/skills", "/Users/sam")).toBe("~/.agents/skills");
    expect(homeRelative("/Users/sam/.agents/skills/", "/Users/sam")).toBe("~/.agents/skills/");
    expect(homeRelative("/Users/sam2/.agents/skills", "/Users/sam")).toBe(
      "/Users/sam2/.agents/skills"
    );
    expect(homeRelative("/opt/skills", "/Users/sam")).toBe("/opt/skills");
    expect(homeRelative("/Users/sam", "")).toBe("/Users/sam");
    expect(homeRelative("C:\\Users\\sam\\.agents\\skills", "C:\\Users\\sam")).toBe(
      "~/.agents/skills"
    );
    expect(homeRelative("C:\\Users\\sam2\\.agents\\skills", "C:\\Users\\sam")).toBe(
      "C:\\Users\\sam2\\.agents\\skills"
    );
  });
});
