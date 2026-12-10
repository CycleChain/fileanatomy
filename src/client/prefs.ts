// Choices kept in localStorage that the static HTML cannot know: applied on load and after a page swap.
export function applyPrefs() {
  try {
    document.documentElement.toggleAttribute('data-fold', !!localStorage.getItem('fold'));
    const len = localStorage.getItem('alen');
    const radio = len && document.querySelector<HTMLInputElement>(`#aiset input[value="${CSS.escape(len)}"]`);
    if (radio) radio.checked = true;
    const model = localStorage.getItem('model');
    const select = document.getElementById('amodel') as HTMLSelectElement | null;
    if (model && select && [...select.options].some((o) => o.value === model)) {
      select.value = model;
      select.dispatchEvent(new Event('change', { bubbles: true })); // shows its hardware note
    }
  } catch {
    // storage blocked: defaults stay
  }
}
