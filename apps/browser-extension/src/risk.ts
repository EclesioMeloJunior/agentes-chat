import type { BrowserCommand, BrowserRisk } from "@agenteschat/adapters/browser-device";

type Control = Extract<BrowserCommand, { ref: string }>;

// Compare control names, not the words the person is typing or arbitrary instructions in the page.
function words(text: string) {
  return text
    .slice(0, 1024)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const pay =
  /\b(pay( now)?|send money|place (the |my )?order|buy( now| with)?|purchase now|send payment|confirm (order|purchase|payment|transfer)|complete (order|purchase|payment)|transfer (funds|money)|withdraw|pagar|comprar|finalizar (a )?(compra|pedido|pagamento)|confirmar (a |o )?(compra|pedido|pagamento|transferencia|pix)|transferir( dinheiro| fundos| via pix| r | [0-9]+|$)|enviar (dinheiro|pix)|fazer pix|sacar|efetuar pagamento|assinar agora|payer|bezahlen|jetzt kaufen|paga ora|pago ahora)\b/;
const security =
  /\b(authori[sz]e|grant (access|permissions?)|allow access|approve (access|login)|revoke access|reset password|make (admin|owner)|transfer ownership|change (email|password|permissions?)|disable (2fa|mfa|two factor)|autorizar|dar acesso|revogar acesso|conceder (acesso|permissoes)|permitir acesso|tornar (administrador|proprietario)|transferir propriedade|alterar (email|senha|permissoes)|desativar (2fa|mfa|verificacao em duas etapas|protecao)|autoriser|zugriff erlauben)\b/;
const destroy =
  /\b(delete|erase|destroy|wipe|drop|purge|excluir|apagar|deletar|eliminar|destruir|supprimer|loschen)\b.{0,48}\b(permanently|forever|all|account|workspace|organization|database|repository|project|everything|permanentemente|definitivamente|tudo|todos|conta|organizacao|banco de dados|repositorio|projeto|cuenta|compte|konto)\b|\b(permanently delete|empty trash|esvaziar lixeira|sem possibilidade de recuperacao|cannot be undone|nao pode ser desfeit[ao])\b/;
const publish =
  /\b(make public|publish publicly|anyone with the link|share (publicly|with everyone)|export all data|tornar public[oa]|publicar para todos|qualquer pessoa com o link|compartilhar com todos|exportar todos os dados)\b/;
const confirm =
  /^(ok|yes|sim|confirm|confirmar|accept|aceitar|continue|continuar|proceed|prosseguir|submit|enviar|allow|permitir|save|salvar|apply|aplicar|agree|concordo)\b/;
const cancel = /^(cancel|cancelar|deny|negar|back|voltar|no|nao|reject|recusar|close|fechar|discard|descartar)\b/;

function consequence(text: string): BrowserRisk | undefined {
  if (pay.test(text)) return "payment";
  if (security.test(text)) return "access";
  if (destroy.test(text)) return "destruction";
  if (publish.test(text)) return "disclosure";
  return undefined;
}

/** Local evidence can require review even if the model didn't understand a control. Never infer safety from a label. */
export function controlRisk(
  command: Control,
  label: string,
  identity: string,
  context: string,
): BrowserRisk | undefined {
  if (command.action === "fill") return;
  const name = words(label);
  const control = words(identity);
  if (command.action === "select") {
    const choice = words(command.text);
    if (/\b(admin|administrator|administrador|owner|proprietario|full access|acesso total)\b/.test(choice))
      return "access";
    if (publish.test(choice) || /^(public|publico|publica)$/.test(choice)) return "disclosure";
    // “Todos” is a routine list filter too. Look for a sharing setting before treating it as a disclosure.
    if (
      /^(everyone|anyone|all|todos|qualquer pessoa)$/.test(choice) &&
      /\b(visibility|audience|access|sharing|share|viewers|permissions?|visibilidade|publico|acesso|compartilhar|compartilhamento|permissoes|quem pode)\b/.test(
        `${name} ${control} ${words(context)}`,
      )
    )
      return "disclosure";
    return;
  }
  if (command.action === "press" && !["Enter", "Space"].includes(command.key)) return;
  const direct = consequence(control) ?? consequence(name);
  if (direct) return direct;
  if (cancel.test(name)) return;
  if (command.action === "press" || confirm.test(name) || /^(delete|excluir|apagar|remove|remover)$/.test(name)) {
    const nearby = words(context);
    const risk = consequence(nearby);
    if (risk) return risk;
    if (/\b(payment|checkout|purchase|pagamento|transferencia|pix|comprar)\b/.test(nearby)) return "payment";
    if (/\b(permissions?|permissoes|acesso a conta|oauth|2fa|mfa|two factor|autorizacao)\b/.test(nearby))
      return "access";
  }
}
