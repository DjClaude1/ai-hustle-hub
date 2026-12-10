import { describe, expect, it } from "vitest";
import { getToolById } from "@/data/tools";
import { getRequiredPlan } from "@/lib/plans";
import { TOOL_CATALOG } from "../../supabase/functions/_shared/toolCatalog";

describe("server-owned AI tool catalog", () => {
  it("contains every generic AI tool and excludes dedicated workflows", () => {
    expect(Object.keys(TOOL_CATALOG)).toHaveLength(31);
    expect(TOOL_CATALOG).not.toHaveProperty("ai-image-generator");
    expect(TOOL_CATALOG).not.toHaveProperty("faceless-video-studio");
  });

  it("matches the client tool names and canonical prompts", () => {
    for (const [id, serverTool] of Object.entries(TOOL_CATALOG)) {
      const clientTool = getToolById(id);
      expect(clientTool, `Missing client tool: ${id}`).toBeDefined();
      expect(serverTool.name).toBe(clientTool?.name);
      expect(serverTool.prompt).toBe(clientTool?.prompt);
      expect(serverTool.requiredPlan).toBe(getRequiredPlan(id));
    }
  });

  it("keeps every premium tool on the server-side Premium plan", () => {
    const premiumIds = Object.entries(TOOL_CATALOG)
      .filter(([, tool]) => tool.requiredPlan === "pro")
      .map(([id]) => id)
      .sort();

    expect(premiumIds).toEqual([
      "business-in-a-box",
      "course-generator",
      "ebook-generator",
      "pdf-guide-creator",
    ]);
    expect(getRequiredPlan("faceless-video-studio")).toBe("pro");
  });

  it("defaults only known free catalog entries to the free plan", () => {
    expect(TOOL_CATALOG["youtube-script"].requiredPlan).toBe("free");
    expect(TOOL_CATALOG["resume-builder"].requiredPlan).toBe("free");
  });
});
