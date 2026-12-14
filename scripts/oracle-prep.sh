#!/usr/bin/env bash
# Mark7: prepare a fresh Oracle Cloud Always Free Ampere A1 (Arm64) Ubuntu 22.04/24.04 server.
# Run once as the ubuntu user:  sudo ./scripts/oracle-prep.sh
# Installs Docker, opens ports 80/443 in the host firewall (Oracle images block them by default),
# adds swap so the Mark7 Flows build does not run out of memory, and keeps the box above
# Oracle's idle-reclaim threshold is NOT attempted (real usage does that).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
ARCH=$(uname -m); echo "Architecture: $ARCH"

echo "== Updating packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y && apt-get upgrade -y
apt-get install -y ca-certificates curl git openssl iptables-persistent

echo "== Opening ports 80 and 443 in iptables (Oracle Ubuntu images REJECT them by default)"
for p in 443 80; do
  iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null || \
    iptables -I INPUT 6 -p tcp --dport $p -m state --state NEW -j ACCEPT
done
netfilter-persistent save

echo "== Adding 4 GB swap"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
sysctl -w vm.swappiness=10 >/dev/null; grep -q swappiness /etc/sysctl.conf || echo 'vm.swappiness=10' >> /etc/sysctl.conf

echo "== Installing Docker Engine + Compose plugin"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
usermod -aG docker "${SUDO_USER:-ubuntu}"
systemctl enable --now docker

echo "== Done. Log out and back in (for docker group), then:"
echo "   cp .env.example .env && nano .env      # set MARK7_DOMAIN=tradingwave.in, email, SMTP"
echo "   ./scripts/build-flows.sh                # 20-40 min on 2 Arm cores"
echo "   ./scripts/setup.sh"
