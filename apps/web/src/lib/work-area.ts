/**
 * The work area beside the sidebar (`.shell__work`): what floats over a page's foot hangs from it, since the page
 * itself is a containing block (layout.css `.shell__main`) where neither `sticky` nor `fixed` reaches the bottom of a
 * short list.
 */
export const workArea = () => document.querySelector(".shell__work");
