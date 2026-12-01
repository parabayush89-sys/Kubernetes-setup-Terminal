document.addEventListener("DOMContentLoaded", () => {
  const tabs = [...document.querySelectorAll(".tab-button")];
  const panels = { builder: document.getElementById("builder-panel"), terminal: document.getElementById("terminal-panel") };
  function activateTab(name) {
    tabs.forEach(tab => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    Object.entries(panels).forEach(([key, panel]) => {
      const active = key === name;
      panel.classList.toggle("active", active);
      panel.hidden = !active;
    });
    if (name === "terminal") document.getElementById("command-input").focus();
  }
  tabs.forEach(tab => tab.addEventListener("click", () => activateTab(tab.dataset.tab)));
  document.getElementById("open-terminal").addEventListener("click", () => activateTab("terminal"));

  const machineSelect = document.getElementById("machine-select");
  const prompt = document.getElementById("terminal-prompt");
  const hostTitle = document.getElementById("terminal-host-title");
  const output = document.getElementById("terminal-output");
  const input = document.getElementById("command-input");

  function appendLine(text, cls = "") {
    const p = document.createElement("p");
    if (cls) p.className = cls;
    p.textContent = text;
    output.appendChild(p);
    output.scrollTop = output.scrollHeight;
  }
  function updateMachine(showNotice = true) {
    KubeadmTerminal.setActive(machineSelect.value);
    const machine = KubeadmTerminal.getMachine(machineSelect.value);
    const promptText = `root@${machine.hostname}:~#`;
    prompt.textContent = promptText;
    hostTitle.textContent = `root@${machine.hostname}: ~`;
    if (showNotice) appendLine(`Switched terminal context to ${machine.hostname} (${machine.ip}).`, "terminal-muted");
  }
  machineSelect.addEventListener("change", () => updateMachine(true));

  function runCommand(raw) {
    const machine = KubeadmTerminal.getMachine(machineSelect.value);
    const promptText = `root@${machine.hostname}:${KubeadmTerminal.getSnapshot().machines[machineSelect.value].cwd === "/root" ? "~" : KubeadmTerminal.getSnapshot().machines[machineSelect.value].cwd}#`;
    appendLine(promptText + " " + raw, "terminal-command");
    const response = KubeadmTerminal.execute(raw);
    if (response.text === "__CLEAR__") { output.innerHTML = ""; return; }
    if (response.text) {
      const lines = response.text.split("\n");
      lines.forEach(line => appendLine(line, response.type === "error" ? "terminal-error" : response.type === "info" ? "terminal-muted" : ""));
    }
    updateMachine(false);
  }

  document.getElementById("terminal-form").addEventListener("submit", event => {
    event.preventDefault();
    const value = input.value;
    if (!value.trim()) return;
    runCommand(value);
    input.value = "";
    input.focus();
  });
  document.getElementById("clear-terminal").addEventListener("click", () => { output.innerHTML = ""; input.focus(); });

  document.querySelectorAll("[data-copy]").forEach(button => {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        button.textContent = "Copied";
        setTimeout(() => button.textContent = "Copy", 1200);
      } catch { button.textContent = "Select manually"; }
    });
  });
  updateMachine(false);
});
