# Kubeadm Lab Simulator — Phase 1

A front-end shell for a browser-based, three-node Kubernetes kubeadm learning simulator.

## Configuration
- Kubernetes version: v1.30.14
- k8s-master: 192.168.125.133
- k8s-worker1: 192.168.125.134
- k8s-worker2: 192.168.125.135
- UI: Builder and Terminal tabs
- Planned terminal: realistic simulated Linux shell

## Run
Open `index.html` in a modern browser. No build step or package installation is required.

## Phase 1 scope
- Responsive application layout
- Builder learning-path navigation shell
- Terminal presentation shell
- Three-machine selector and topology cards
- Copy-command buttons and tab navigation

The terminal is intentionally a non-executing preview in Phase 1. It does not run commands on the host machine and does not yet simulate Linux or Kubernetes state. Command parsing, filesystem, package/service state, kubeadm workflow and realistic output are planned for later phases.

## Project structure
- `index.html` — application markup
- `css/style.css` — responsive styling
- `js/app.js` — tabs and UI interactions
- `js/lessons.js` — learning path metadata
- `js/terminal.js` — machine metadata and terminal placeholder
