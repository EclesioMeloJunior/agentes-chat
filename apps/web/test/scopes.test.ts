import { describe, expect, test } from "bun:test";
import type { TFunction } from "i18next";
import { approvalAction } from "@/components/ApprovalItem";
import { createI18n } from "@/i18n";
import { budgetAlert } from "@/realtime/context";

const i18n = createI18n("pt-BR");
const t = i18n.t.bind(i18n) as TFunction;

describe("approvals and budget copy", () => {
  test("approve button verb from the tool/scope; budget alert copy", () => {
    expect(approvalAction({ tool: "merge_pull_request", scope: "github:pr.merge" })).toBe("merge");
    expect(approvalAction({ tool: "run_workflow", scope: "github:actions.run" })).toBe("deploy");
    expect(approvalAction({ tool: "onedrive_create_share_link", scope: "custom:c1:write" })).toBe("publish");
    expect(approvalAction({ tool: "x", scope: "y" })).toBe("other");
    expect(budgetAlert(t, "pt-BR", { type: "budget.warning", agentId: "a", percent: 80.4 }, "Ada")).toBe(
      "Ada usou 80% do orçamento do mês.",
    );
    // It pauses until the budget renews next month (the date depends on today) or an admin raises the limit.
    expect(budgetAlert(t, "pt-BR", { type: "budget.exhausted", agentId: "a", percent: 100 }, "Ada")).toMatch(
      /^Ada atingiu o orçamento do mês e pausou\. Continua .+ ou quando um admin aumentar o limite\.$/,
    );
  });
});
