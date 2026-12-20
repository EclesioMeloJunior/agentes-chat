import { expect, test } from "bun:test";
import { controlRisk } from "../src/risk";

const target = { ref: "ready", tab: "tasks" };
const click = { action: "click", ...target } as const;
const press = { action: "press", key: "Enter", ...target } as const;

test("ordinary controls and the task's text never create a confirmation loop", () => {
  for (const label of [
    "Adicionar",
    "Save",
    "Enviar",
    "Pesquisar",
    "Mais",
    "Próxima página",
    "Add to cart",
    "Relatório de pagamentos",
    "Transferir arquivo",
    "Mover para a lixeira",
    "Download invoice",
    "Create task",
    "Cancelar",
    "Voltar",
    "Remover filtro",
    "Escolher conta",
  ])
    expect(controlRisk(click, label, "", "Weekly tasks")).toBeUndefined();
  expect(
    controlRisk({ ...click, action: "fill", text: "Pagar contas" }, "Nova tarefa", "payment", "Pix"),
  ).toBeUndefined();
  expect(controlRisk({ ...click, action: "select", text: "Equipe" }, "Área", "", "")).toBeUndefined();
  expect(controlRisk({ ...click, action: "select", text: "Todos" }, "Status", "filter", "tasks")).toBeUndefined();
  expect(controlRisk(press, "Adicionar", "newTask", "tasks")).toBeUndefined();
  expect(controlRisk({ ...press, key: "Tab" }, "Confirm payment", "", "checkout")).toBeUndefined();
  expect(controlRisk(click, "Cancelar", "", "Excluir conta")).toBeUndefined();
});

test("the same critical effect is reviewed on a click, a keyboard submission or a generic confirmation", () => {
  for (const command of [click, press]) {
    for (const [label, expected] of [
      ["Confirmar pagamento", "payment"],
      ["Place order", "payment"],
      ["Buy", "payment"],
      ["Pagar R$ 120,00", "payment"],
      ["Transferir R$ 30", "payment"],
      ["Pay now", "payment"],
      ["Comprar agora", "payment"],
      ["Confirmar transferência", "payment"],
      ["Conceder acesso", "access"],
      ["Desativar verificação em duas etapas", "access"],
      ["Autorizar", "access"],
      ["Grant permissions", "access"],
      ["Make public", "disclosure"],
      ["Exportar todos os dados", "disclosure"],
      ["Excluir conta", "destruction"],
      ["Apagar definitivamente", "destruction"],
      ["Delete repository", "destruction"],
    ] as const)
      expect(controlRisk(command, label, "", "")).toBe(expected);
    expect(controlRisk(command, "OK", "", "Excluir conta")).toBe("destruction");
    expect(controlRisk(command, "Sim", "", "checkout")).toBe("payment");
    expect(controlRisk(command, "Continuar", "transferOwnership", "")).toBe("access");
    expect(controlRisk(command, "Continuar", "pay_now", "")).toBe("payment");
    expect(controlRisk(command, "YES", "grant-access", "")).toBe("access");
    expect(controlRisk(command, "Submit", "", "oauth")).toBe("access");
  }
  expect(controlRisk({ ...press, key: "Space" }, "Pay now", "", "")).toBe("payment");
  expect(controlRisk({ ...click, action: "select", text: "Administrador" }, "Perfil", "", "")).toBe("access");
  expect(controlRisk({ ...click, action: "select", text: "Todos" }, "Quem pode ver", "", "")).toBe("disclosure");
  expect(controlRisk({ ...click, action: "select", text: "Anyone with the link" }, "Visibilidade", "", "")).toBe(
    "disclosure",
  );
});
