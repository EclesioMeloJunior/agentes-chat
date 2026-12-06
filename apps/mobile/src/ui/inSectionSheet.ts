import { createContext } from "react";

/**
 * True on the screens inside a section sheet (ADR 0035: the iPhone's toolbar opens Drive, Agents, Inbox and Connectors
 * in a sheet over Chats), pushed ones included, set by the sheet's stack (`SectionSheetStack`). What follows a link
 * itself, never through the app's router (expo-router's `Link`), reads it: there a link without a group lands inside
 * the sheet. The app's refresh control reads it too (`RefreshControl`): a drag down from the top of a list there moves
 * the sheet.
 */
export const InSectionSheet = createContext(false);
