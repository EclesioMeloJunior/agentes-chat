import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { CodeSession } from "@agenteschat/client";
import { cleanup } from "@testing-library/react";
import { CodePlanCard } from "@/components/code/CodePlan";
import { ADA_ID, createFakeApi, seedState } from "./fake-api";
import { renderPage, screen } from "./render";

/** A code session pins its CLI's plan on top, as a mission does (ADR 0215 §14): whose, how far, the boxes. */

afterEach(cleanup);

const session = (plan: CodeSession["plan"]): CodeSession => ({
  id: "0193f1a2-7b3c-7d4e-8f90-1a2b3c4d5e6f",
  channelId: "ch-code-1",
  rootId: "m-code-root-1",
  title: "Revisar login e cadastro",
  repo: "acme/recipes",
  branch: "agentes/ada/login-cadastro-1a2b",
  baseBranch: "main",
  baseFrom: null,
  agentId: ADA_ID,
  machineId: null,
  worktree: { state: "ready", error: null, errorCode: null },
  local: false,
  pr: null,
  stat: { files: 0, added: 0, removed: 0, at: null },
  plan,
  work: "working",
  createdBy: null,
  createdAt: "2026-11-20T09:00:00Z",
  lastAt: "2026-11-20T10:00:00Z",
});

test("the plan's line says whose and how far; its boxes tick what is done; no plan, no card", async () => {
  const api = createFakeApi(seedState());
  const plan = {
    items: [
      { title: "Ler as duas telas", status: "done" as const },
      { title: "Corrigir o foco do campo de e-mail", status: "done" as const },
      { title: "Mensagem de erro da senha", status: "doing" as const },
      { title: "Abrir o PR", status: "todo" as const },
    ],
    at: "2026-11-20T10:00:00Z",
  };
  await renderPage(<CodePlanCard session={session(plan)} />, { api, org: true });
  const card = document.querySelector("details.code-plan") as HTMLDetailsElement;
  expect(card.open).toBe(true);
  expect(card.querySelector("summary")?.textContent).toContain("Plano da Ada");
  expect(card.querySelector("summary")?.textContent).toContain("2 de 4 itens");
  expect(screen().getByRole("img", { name: "2 de 4 itens prontos" })).toBeTruthy();
  const rows = [...card.querySelectorAll(".mi-plan__list li")];
  expect(rows.map((r) => [r.textContent, Boolean(r.querySelector(".mi-box--on"))])).toEqual([
    ["Ler as duas telas", true],
    ["Corrigir o foco do campo de e-mail", true],
    ["Mensagem de erro da senha", false],
    ["Abrir o PR", false],
  ]);
  cleanup();
  await renderPage(<CodePlanCard session={session(null)} />, { api, org: true });
  expect(document.querySelector(".code-plan")).toBeNull();
});
