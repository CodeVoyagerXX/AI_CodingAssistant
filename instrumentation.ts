export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const dns = await import("node:dns");
    const net = await import("node:net");
    // Avoid dual-stack IPv6 SYN stalls causing external AI/Slack timeouts on IPv4 networks.
    dns.setDefaultResultOrder("ipv4first");
    net.setDefaultAutoSelectFamily(false);
  }
}
