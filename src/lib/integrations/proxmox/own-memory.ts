import "server-only";
import { readFileSync } from "node:fs";
import { guestKey } from "../placement";
import type { ProxmoxGuest } from "./schemas";

// Without the guest's own numbers (balloon device and driver; on Proxmox VE 8
// even with them) Proxmox counts memory a VM's page cache holds as used. A
// Docker VM fills its free memory with cache, so it sits near 100 % and its
// memory alert never closes, while the guest could free most of it at once.
//
// SafeHub runs on that Docker host, so it can ask its own kernel instead:
// /proc/meminfo inside a container is the Docker host's. Used = MemTotal -
// MemAvailable, the "used" of `free`: cache and other memory the kernel can
// free do not count. LXC guests keep Proxmox's figure: Proxmox already leaves
// their cache out, and Docker inside an LXC sees the Proxmox host's
// /proc/meminfo, not the guest's.

export type KernelMemory = { totalBytes: number; availableBytes: number };

export function parseMeminfo(text: string): KernelMemory | undefined {
  const bytes = (name: string) => {
    const match = new RegExp(`^${name}:\\s+(\\d+) kB$`, "m").exec(text);
    return match ? Number(match[1]) * 1024 : undefined;
  };
  const totalBytes = bytes("MemTotal");
  const availableBytes = bytes("MemAvailable");
  if (!totalBytes || availableBytes === undefined || availableBytes > totalBytes) return undefined;
  return { totalBytes, availableBytes };
}

export function readKernelMemory(): KernelMemory | undefined {
  try {
    return parseMeminfo(readFileSync("/proc/meminfo", "utf8"));
  } catch {
    return undefined; // not Linux (development on Windows or macOS)
  }
}

// The guest kernel keeps a little memory for itself, so MemTotal is slightly
// below the VM's size. A bigger difference means another machine: then the
// placement was wrong, and Proxmox's figure stays.
const SAME_MACHINE_TOLERANCE = 0.1;

export type GuestMemory = { usedBytes: number; totalBytes: number; fromGuest: boolean };

// dockerGuest: the guest SafeHub's Docker host runs in (placeDockerHost).
export function guestMemory(
  guest: Pick<ProxmoxGuest, "type" | "node" | "vmid" | "mem" | "maxmem">,
  dockerGuest: string | undefined,
  kernel: KernelMemory | undefined,
): GuestMemory {
  const fromProxmox = { usedBytes: guest.mem, totalBytes: guest.maxmem, fromGuest: false };
  if (guest.type !== "qemu" || !kernel || dockerGuest !== guestKey(guest) || guest.maxmem <= 0) return fromProxmox;
  if (Math.abs(kernel.totalBytes - guest.maxmem) > guest.maxmem * SAME_MACHINE_TOLERANCE) return fromProxmox;
  return { usedBytes: kernel.totalBytes - kernel.availableBytes, totalBytes: kernel.totalBytes, fromGuest: true };
}
