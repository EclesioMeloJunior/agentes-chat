import { approvalTitle } from "@agenteschat/client/lib/approval-words";
import type { ApprovalWording } from "@agenteschat/engine";
import { serverTranslator } from "@agenteschat/i18n";

/**
 * An approval's title where the server says it to a person (a push, a line on an outside chat surface): the title
 * the apps' cards show, by the same code, in that person's language.
 */
export const approvalWording: ApprovalWording = (locale, approval) =>
  approvalTitle(serverTranslator(locale) as unknown as Parameters<typeof approvalTitle>[0], approval);
