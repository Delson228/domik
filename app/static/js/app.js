// Small helpers for every app page. The site also works without JavaScript.
(function () {
  // "New chore" / "Cancel" buttons show and hide the add form
  document.querySelectorAll("[data-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.querySelector(button.dataset.toggle);
      if (!target) return;
      const open = target.classList.toggle("open");
      document.querySelectorAll(`[data-toggle="${button.dataset.toggle}"]`)
        .forEach((b) => b.setAttribute("aria-expanded", String(open)));
      if (open) {
        const first = target.querySelector("input:not([type=hidden]), select, textarea");
        if (first) first.focus();
      }
    });
  });

  // Ask before deleting anything
  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });

  // Status dropdowns and the month picker save as soon as they change
  document.querySelectorAll("[data-autosubmit]").forEach((input) => {
    input.addEventListener("change", () => input.form && input.form.submit());
  });

  // Close messages with ×, success messages also fade away on their own
  document.querySelectorAll(".flash").forEach((flash) => {
    const close = () => flash.remove();
    flash.querySelector(".flash-close")?.addEventListener("click", close);
    if (flash.classList.contains("flash-success")) setTimeout(close, 6000);
  });

  // Jump to the first field with an error
  const firstError = document.querySelector(".has-error input, .has-error select, .has-error textarea");
  if (firstError) firstError.focus();
})();
