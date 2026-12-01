// Phase 2: safe, stateful Linux command simulator.
// It interprets a deliberately limited command set; it never invokes the host OS.
(() => {
  const STORAGE_KEY = "kubeadm-lab-phase2-state";
  const definitions = {
    master: { hostname: "k8s-master", ip: "192.168.125.133", role: "control-plane" },
    worker1: { hostname: "k8s-worker1", ip: "192.168.125.134", role: "worker" },
    worker2: { hostname: "k8s-worker2", ip: "192.168.125.135", role: "worker" }
  };

  const baseFiles = () => ({
    "/": { type: "dir", children: ["root", "etc", "var", "usr", "home", "tmp", "run", "boot", "proc", "sys", "opt"] },
    "/root": { type: "dir", children: [] },
    "/etc": { type: "dir", children: ["hostname", "hosts", "os-release", "fstab", "modules-load.d", "sysctl.d", "containerd"] },
    "/etc/hostname": { type: "file", content: "localhost.localdomain\n" },
    "/etc/hosts": { type: "file", content: "127.0.0.1   localhost localhost.localdomain\n::1         localhost localhost.localdomain\n" },
    "/etc/os-release": { type: "file", content: 'NAME="CentOS Stream"\nVERSION="10 (Coughlan)"\nID="centos"\nVERSION_ID="10"\n' },
    "/etc/fstab": { type: "file", content: "# /etc/fstab\nUUID=simulated-root / xfs defaults 0 0\n" },
    "/etc/modules-load.d": { type: "dir", children: [] },
    "/etc/sysctl.d": { type: "dir", children: [] },
    "/etc/containerd": { type: "dir", children: [] },
    "/var": { type: "dir", children: ["log", "lib", "cache"] },
    "/var/log": { type: "dir", children: [] },
    "/var/lib": { type: "dir", children: [] },
    "/var/cache": { type: "dir", children: [] },
    "/usr": { type: "dir", children: ["bin", "sbin", "lib", "share"] },
    "/usr/bin": { type: "dir", children: [] },
    "/usr/sbin": { type: "dir", children: [] },
    "/usr/lib": { type: "dir", children: [] },
    "/usr/share": { type: "dir", children: [] },
    "/home": { type: "dir", children: [] },
    "/tmp": { type: "dir", children: [] },
    "/run": { type: "dir", children: [] },
    "/boot": { type: "dir", children: [] },
    "/proc": { type: "dir", children: [] },
    "/sys": { type: "dir", children: [] },
    "/opt": { type: "dir", children: [] }
  });

  function newMachine(id) {
    const d = definitions[id];
    return {
      id, hostname: d.hostname, ip: d.ip, role: d.role, cwd: "/root",
      files: baseFiles(), installed: [], services: {}, swapEnabled: true,
      modules: [], sysctl: {}, history: [], commandHistory: []
    };
  }

  function freshState() {
    return { machines: { master: newMachine("master"), worker1: newMachine("worker1"), worker2: newMachine("worker2") } };
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && saved.machines && saved.machines.master) return saved;
    } catch (_) {}
    return freshState();
  }

  let state = loadState();
  let activeId = "master";
  const machineNames = Object.keys(definitions);

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function machine() { return state.machines[activeId]; }
  function pathOf(input, cwd = machine().cwd) {
    if (!input || input === "~") return "/root";
    let p = input.startsWith("/") ? input : `${cwd}/${input}`;
    const parts = [];
    p.split("/").forEach(part => {
      if (!part || part === ".") return;
      if (part === "..") parts.pop();
      else parts.push(part);
    });
    return "/" + parts.join("/");
  }
  function parentOf(path) { const i = path.lastIndexOf("/"); return i <= 0 ? "/" : path.slice(0, i); }
  function baseName(path) { return path === "/" ? "/" : path.slice(path.lastIndexOf("/") + 1); }
  function getFile(path) { return machine().files[path]; }
  function addChild(parent, name) {
    const p = getFile(parent);
    if (p && p.type === "dir" && !p.children.includes(name)) p.children.push(name);
  }
  function ensureDir(path) {
    if (getFile(path)?.type === "dir") return true;
    const parent = parentOf(path);
    if (!getFile(parent) || getFile(parent).type !== "dir") return false;
    machine().files[path] = { type: "dir", children: [] };
    addChild(parent, baseName(path));
    return true;
  }
  function writeFile(path, content, append = false) {
    const parent = parentOf(path);
    if (!getFile(parent) || getFile(parent).type !== "dir") return false;
    const old = getFile(path);
    if (old && old.type === "dir") return false;
    machine().files[path] = { type: "file", content: append && old ? old.content + content : content };
    addChild(parent, baseName(path));
    return true;
  }
  function tokenize(line) {
    const out = [];
    const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(line)) !== null) out.push(m[1] ?? m[2] ?? m[3]);
    return out;
  }
  function result(text = "", type = "normal") { return { text, type }; }
  function commandHelp() {
    return [
      "Supported commands (Phase 2):",
      "  help                         Show this help",
      "  hostname | hostnamectl       Show machine hostname",
      "  hostnamectl set-hostname NAME",
      "  ip addr | ip a | ip route    Inspect simulated networking",
      "  ls [-la] [PATH] | pwd | cd PATH",
      "  cat FILE | touch FILE | mkdir [-p] DIR",
      "  echo TEXT > FILE             Write a simulated file",
      "  free -h | swapon --show      Inspect swap",
      "  swapoff -a                   Disable swap",
      "  lsmod | modprobe MODULE      Inspect/load kernel modules",
      "  sysctl KEY [=VALUE]          Inspect/set a kernel parameter",
      "  dnf install -y PACKAGE...    Simulate package installation",
      "  rpm -q PACKAGE               Check installed package",
      "  systemctl status|start|stop|enable|restart SERVICE",
      "  clear                        Clear terminal output",
      "  whoami | uname -a | date",
      "",
      "Tip: switch machines using the selector above the terminal.",
      "Not yet implemented: kubeadm and kubectl workflows (coming in a later phase)."
    ].join("\n");
  }

  function execute(raw) {
    const line = raw.trim();
    if (!line) return result("");
    const m = machine();
    const args = tokenize(line);
    const cmd = args[0];
    const a = args.slice(1);

    if (cmd === "help") return result(commandHelp());
    if (cmd === "whoami") return result("root");
    if (cmd === "date") return result(new Date().toString());
    if (cmd === "uname") return result(a.includes("-a") ? "Linux " + m.hostname + " 6.12.0-126.el10.x86_64 #1 SMP PREEMPT_DYNAMIC x86_64 GNU/Linux" : "Linux");
    if (cmd === "hostname") return result(m.hostname);
    if (cmd === "hostnamectl") {
      if (a[0] === "set-hostname" && a[1]) {
        const old = m.hostname; m.hostname = a[1];
        writeFile("/etc/hostname", a[1] + "\n");
        save(); return result(`Static hostname changed from ${old} to ${m.hostname}.`);
      }
      return result(` Static hostname: ${m.hostname}\n       Icon name: computer-vm\n         Chassis: vm\n      Machine ID: 7d1a2b3c4d5e6f708192a3b4c5d6e7f8\n         Boot ID: 11112222333344445555666677778888\n  Virtualization: vmware\nOperating System: CentOS Stream 10 (Coughlan)\n          Kernel: Linux 6.12.0-126.el10.x86_64\n    Architecture: x86-64`);
    }
    if (cmd === "pwd") return result(m.cwd);
    if (cmd === "cd") {
      const target = pathOf(a[0] || "/root");
      if (getFile(target)?.type !== "dir") return result(`bash: cd: ${a[0] || ""}: No such file or directory`, "error");
      m.cwd = target; save(); return result("");
    }
    if (cmd === "ls") {
      const targetArg = a.filter(x => !x.startsWith("-")).pop();
      const target = pathOf(targetArg || m.cwd);
      const f = getFile(target);
      if (!f) return result(`ls: cannot access '${targetArg}': No such file or directory`, "error");
      if (f.type === "file") return result(baseName(target));
      const names = f.children || [];
      if (a.includes("-l") || a.includes("-la") || a.includes("-al")) {
        return result(`total ${names.length}\n${names.map(n => {
          const child = getFile(pathOf(n, target));
          return `${child?.type === "dir" ? "drwxr-xr-x" : "-rw-r--r--"} 1 root root ${child?.type === "file" ? child.content.length : 4096} Dec  1 11:00 ${n}`;
        }).join("\n")}`);
      }
      return result(names.join("  "));
    }
    if (cmd === "cat") {
      if (!a[0]) return result("cat: missing file operand", "error");
      const p = pathOf(a[0]), f = getFile(p);
      return f?.type === "file" ? result(f.content.replace(/\n$/, "")) : result(`cat: ${a[0]}: ${f ? "Is a directory" : "No such file or directory"}`, "error");
    }
    if (cmd === "mkdir") {
      const recursive = a.includes("-p");
      const targetArg = a.find(x => !x.startsWith("-"));
      if (!targetArg) return result("mkdir: missing operand", "error");
      const p = pathOf(targetArg);
      if (getFile(p)) return recursive ? result("") : result(`mkdir: cannot create directory '${targetArg}': File exists`, "error");
      if (recursive) {
        let current = "";
        for (const part of p.split("/").filter(Boolean)) { current += "/" + part; if (!ensureDir(current)) return result(`mkdir: cannot create directory '${targetArg}': No such file or directory`, "error"); }
      } else if (!ensureDir(p)) return result(`mkdir: cannot create directory '${targetArg}': No such file or directory`, "error");
      save(); return result("");
    }
    if (cmd === "touch") {
      if (!a[0]) return result("touch: missing file operand", "error");
      const p = pathOf(a[0]);
      if (!getFile(p) && !writeFile(p, "")) return result(`touch: cannot touch '${a[0]}': No such file or directory`, "error");
      save(); return result("");
    }
    if (cmd === "echo") {
      const redirectIndex = args.findIndex(x => x === ">" || x === ">>");
      if (redirectIndex >= 0 && args[redirectIndex + 1]) {
        const text = args.slice(1, redirectIndex).join(" ") + "\n";
        const p = pathOf(args[redirectIndex + 1]);
        if (!writeFile(p, text, args[redirectIndex] === ">>")) return result(`bash: ${args[redirectIndex + 1]}: No such file or directory`, "error");
        save(); return result("");
      }
      return result(a.join(" "));
    }
    if (cmd === "ip") {
      if (a[0] === "route") return result(`default via 192.168.125.1 dev ens160 proto static metric 100\n192.168.125.0/24 dev ens160 proto kernel scope link src ${m.ip} metric 100`);
      if (["addr", "a", "address"].includes(a[0])) return result(`1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536\n    inet 127.0.0.1/8 scope host lo\n2: ens160: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500\n    link/ether 00:0c:29:ab:cd:ef\n    inet ${m.ip}/24 brd 192.168.125.255 scope global ens160\n       valid_lft forever preferred_lft forever`);
      return result("Usage: ip [ addr | route ]", "error");
    }
    if (cmd === "free") return result("               total        used        free      shared  buff/cache   available\nMem:           3.8Gi       612Mi       2.4Gi        12Mi       812Mi       3.0Gi\nSwap:             0B          0B          0B");
    if (cmd === "swapon") return result(m.swapEnabled ? "NAME      TYPE      SIZE USED PRIO\n/dev/dm-1 partition 2G   0B   -2" : "");
    if (cmd === "swapoff") {
      if (!a.includes("-a")) return result("swapoff: usage: swapoff [-va] [specialfile ...]", "error");
      m.swapEnabled = false; save(); return result("");
    }
    if (cmd === "lsmod") return result(["Module                  Size  Used by", ...m.modules.map(x => `${x.padEnd(23)} 16384  0`), ...(m.modules.includes("overlay") ? [] : ["xfs                    155648  1"])].join("\n"));
    if (cmd === "modprobe") {
      if (!a[0]) return result("modprobe: missing module name", "error");
      if (!["overlay", "br_netfilter", "nf_conntrack", "ip_tables"].includes(a[0])) return result(`modprobe: FATAL: Module ${a[0]} not found in directory /lib/modules/6.12.0-126.el10.x86_64`, "error");
      if (!m.modules.includes(a[0])) m.modules.push(a[0]); save(); return result("");
    }
    if (cmd === "sysctl") {
      const assignment = a.find(x => x.includes("="));
      const key = assignment ? assignment.split("=")[0] : a.find(x => !x.startsWith("-"));
      if (!key) return result("sysctl: usage: sysctl [options] [variable[=value] ...]", "error");
      if (assignment) {
        const value = assignment.slice(assignment.indexOf("=") + 1);
        m.sysctl[key] = value; save(); return result(`${key} = ${value}`);
      }
      const value = m.sysctl[key] ?? (key === "net.ipv4.ip_forward" ? "0" : key === "net.bridge.bridge-nf-call-iptables" ? "1" : "0");
      return result(`${key} = ${value}`);
    }
    if (cmd === "dnf") {
      if (a[0] !== "install") return result("This lab currently supports: dnf install -y PACKAGE", "error");
      const pkgs = a.filter(x => x !== "install" && !x.startsWith("-"));
      if (!pkgs.length) return result("Error: Need to pass a package name to install.", "error");
      const known = ["containerd", "containerd.io", "curl", "wget", "vim", "nano", "iproute", "iptables", "socat", "conntrack-tools", "cri-tools", "kubelet", "kubeadm", "kubectl"];
      const bad = pkgs.filter(p => !known.includes(p));
      if (bad.length) return result(`No match for argument: ${bad.join(", ")}\nError: Unable to find a match: ${bad.join(", ")}`, "error");
      const logs = [`Last metadata expiration check: 0:04:12 ago on Tue 01 Dec 2026 11:20:00 AM IST.`, `Dependencies resolved.`, `================================================================================`, ` Package                 Architecture   Version                 Repository`, `================================================================================`];
      pkgs.forEach(p => {
        if (!m.installed.includes(p)) m.installed.push(p);
        logs.push(`Installing: ${p.padEnd(23)} x86_64         ${p.includes("kube") ? "1.30.14-150500.1.1" : "1.7.24-3.el10"}          simulated-repo`);
        const bin = p === "kubeadm" ? "kubeadm" : p === "kubectl" ? "kubectl" : p === "kubelet" ? "kubelet" : null;
        if (bin) writeFile(`/usr/bin/${bin}`, "simulated executable\n");
      });
      logs.push("Running transaction check", "Transaction check succeeded.", "Running transaction test", "Transaction test succeeded.", "Running transaction", ...pkgs.map(p => `  Installing       : ${p} [################################] 100%`), "Complete!");
      save(); return result(logs.join("\n"));
    }
    if (cmd === "rpm") {
      if (a[0] === "-q" && a[1]) return m.installed.includes(a[1]) ? result(`${a[1]}-1.0-1.el10.x86_64`) : result(`package ${a[1]} is not installed`, "error");
      return result("Usage: rpm -q PACKAGE", "error");
    }
    if (cmd === "systemctl") {
      const action = a[0], service = a[1];
      if (!action || !service) return result("Usage: systemctl status|start|stop|enable|restart SERVICE", "error");
      if (!["containerd", "kubelet", "firewalld", "sshd", "NetworkManager"].includes(service)) return result(`Unit ${service}.service could not be found.`, "error");
      if (["containerd", "kubelet"].includes(service) && !m.installed.includes(service)) return result(`Failed to ${action} ${service}.service: Unit ${service}.service not found.`, "error");
      const current = m.services[service] || { active: service === "sshd" || service === "NetworkManager", enabled: false };
      if (action === "status") return result(`● ${service}.service - ${service} service\n     Loaded: loaded (/usr/lib/systemd/system/${service}.service; ${current.enabled ? "enabled" : "disabled"})\n     Active: ${current.active ? "active (running)" : "inactive (dead)"}\n`);
      if (action === "start" || action === "restart") current.active = true;
      else if (action === "stop") current.active = false;
      else if (action === "enable") current.enabled = true;
      else return result(`Unknown operation ${action}.`, "error");
      m.services[service] = current; save();
      return result(action === "enable" ? `Created symlink for ${service}.service.` : ` [  OK  ] ${service}.service ${action === "stop" ? "stopped" : "started"}.`);
    }
    if (cmd === "kubeadm" || cmd === "kubectl" || cmd === "kubelet") {
      if (!m.installed.includes(cmd)) return result(`bash: ${cmd}: command not found`, "error");
      return result(`${cmd} is installed, but Kubernetes cluster operations are introduced in Phase 3.`);
    }
    if (cmd === "vi" || cmd === "vim" || cmd === "nano") {
      if (!a[0]) return result(`${cmd}: missing file operand`, "error");
      return result(`Simulated editor opened ${a[0]}.\nInteractive editing is not available yet. Use: echo "content" > ${a[0]}`, "info");
    }
    if (cmd === "clear") return result("__CLEAR__");
    return result(`bash: ${cmd}: command not found`, "error");
  }

  window.KubeadmTerminal = {
    machines: definitions,
    getMachine(id) { return definitions[id] || definitions.master; },
    getActiveId() { return activeId; },
    setActive(id) { if (machineNames.includes(id)) activeId = id; },
    execute,
    reset() { state = freshState(); activeId = "master"; save(); },
    getSnapshot() { return state; }
  };
})();
