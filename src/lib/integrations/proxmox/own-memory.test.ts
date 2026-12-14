import { describe, expect, it } from "vitest";
import { guestMemory, parseMeminfo } from "./own-memory";

const GiB = 1024 ** 3;

const meminfo = `MemTotal:        8131012 kB
MemFree:          214332 kB
MemAvailable:    5902316 kB
Buffers:          102400 kB
Cached:          5120000 kB
`;

describe("parseMeminfo", () => {
  it("reads MemTotal and MemAvailable in bytes", () => {
    expect(parseMeminfo(meminfo)).toEqual({ totalBytes: 8131012 * 1024, availableBytes: 5902316 * 1024 });
  });

  it("gives up on missing or impossible values", () => {
    expect(parseMeminfo("MemTotal: 8131012 kB\nMemFree: 214332 kB\n")).toBeUndefined();
    expect(parseMeminfo("MemTotal: 100 kB\nMemAvailable: 200 kB\n")).toBeUndefined();
    expect(parseMeminfo("")).toBeUndefined();
  });
});

describe("guestMemory", () => {
  // Proxmox's outside view: the VM touched almost all of its 8 GiB.
  const vm = { type: "qemu" as const, node: "pve", vmid: 101, mem: 7.8 * GiB, maxmem: 8 * GiB };
  // The guest's own kernel: 7.75 GiB total, 5.5 GiB of it can be freed.
  const kernel = { totalBytes: 7.75 * GiB, availableBytes: 5.5 * GiB };

  it("uses SafeHub's own kernel for the VM its Docker host runs in", () => {
    expect(guestMemory(vm, "pve/101", kernel)).toEqual({ usedBytes: 2.25 * GiB, totalBytes: 7.75 * GiB, fromGuest: true });
  });

  it("keeps Proxmox's figure for every other guest", () => {
    const proxmox = { usedBytes: vm.mem, totalBytes: vm.maxmem, fromGuest: false };
    expect(guestMemory(vm, "pve/102", kernel)).toEqual(proxmox);
    expect(guestMemory(vm, undefined, kernel)).toEqual(proxmox);
    expect(guestMemory(vm, "pve/101", undefined)).toEqual(proxmox);
  });

  it("keeps Proxmox's figure for LXC guests (Docker there sees the Proxmox host's memory)", () => {
    const lxc = { ...vm, type: "lxc" as const };
    expect(guestMemory(lxc, "pve/101", kernel).fromGuest).toBe(false);
  });

  it("keeps Proxmox's figure when the sizes do not match (another machine)", () => {
    expect(guestMemory(vm, "pve/101", { totalBytes: 64 * GiB, availableBytes: 40 * GiB }).fromGuest).toBe(false);
    expect(guestMemory(vm, "pve/101", { totalBytes: 4 * GiB, availableBytes: 2 * GiB }).fromGuest).toBe(false);
  });
});
