// Copy buttons on the bank details. Without clipboard access the buttons stay hidden.
if (navigator.clipboard) {
  const status = document.getElementById("copy-status");
  for (const button of document.querySelectorAll("button[data-copy]")) {
    const label = button.textContent;
    button.hidden = false;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        button.textContent = button.dataset.done;
      } catch {
        button.textContent = button.dataset.fail;
      }
      if (status) status.textContent = button.textContent;
      setTimeout(() => (button.textContent = label), 2000);
    });
  }
}
