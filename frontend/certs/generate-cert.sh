#!/usr/bin/env bash
# Tạo lại chứng chỉ tự ký cho cổng LAN (HTTPS) của FocusGuard.
# Dùng khi IP LAN của máy chủ thay đổi.
#
# Cách dùng:
#   bash frontend/certs/generate-cert.sh                # tự dò IP LAN
#   bash frontend/certs/generate-cert.sh 192.168.1.10   # chỉ định IP
#
# Sau khi tạo xong: docker compose restart frontend

set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

LAN_IP="${1:-}"
if [ -z "$LAN_IP" ]; then
  LAN_IP="$(ipconfig 2>/dev/null | grep -i "IPv4" | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | grep -vE '^127\.' | head -n 1 || true)"
fi
if [ -z "$LAN_IP" ]; then
  echo "Không tự dò được IP LAN, hãy chạy lại kèm IP: bash frontend/certs/generate-cert.sh 192.168.1.10"
  exit 1
fi

# Cho phép truyền nhiều IP cùng lúc, ví dụ: generate-cert.sh 172.22.16.1 192.168.1.3
SAN_IPS=""
for ip in "$@"; do
  SAN_IPS="$SAN_IPS,IP:$ip"
done
if [ -z "$SAN_IPS" ]; then
  SAN_IPS=",IP:$LAN_IP"
fi

echo "→ Dùng/tạo Root CA nội bộ (FocusGuard Local CA)"
CA_DIR="$DIR/ca"
mkdir -p "$CA_DIR"
if [ ! -f "$CA_DIR/rootCA.crt" ] || [ ! -f "$CA_DIR/rootCA.key" ]; then
  openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -nodes \
    -keyout "$CA_DIR/rootCA.key" -out "$CA_DIR/rootCA.crt" \
    -subj "/CN=FocusGuard Local CA/O=FocusGuard" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "subjectKeyIdentifier=hash"
fi

echo "Tạo cert server ký bởi CA cho IP LAN: $LAN_IP"
cat > "$DIR/server.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
subjectAltName=DNS:focusguard.lan,DNS:localhost,IP:127.0.0.1$SAN_IPS
EOF

openssl req -new -newkey rsa:2048 -nodes -sha256 \
  -keyout "$DIR/key.pem" -out "$DIR/server.csr" \
  -subj "/CN=focusguard.lan/O=FocusGuard LAN"

# 397 ngày: dưới giới hạn 398 ngày của Chrome/Android
openssl x509 -req -in "$DIR/server.csr" -sha256 -days 397 \
  -CA "$CA_DIR/rootCA.crt" -CAkey "$CA_DIR/rootCA.key" -CAcreateserial \
  -extfile "$DIR/server.ext" -out "$DIR/cert.pem"

rm -f "$DIR/server.csr" "$DIR/server.ext" "$CA_DIR/rootCA.srl"

echo "Kiểm tra chuỗi:"
openssl verify -CAfile "$CA_DIR/rootCA.crt" "$DIR/cert.pem"

echo ""
echo "Xong. Tiếp theo:"
echo "  1. docker compose restart frontend"
echo "  2. Cài tin cậy CA trên TỪNG máy khách: frontend/certs/ca/rootCA.crt"
echo "  3. Truy cập: https://$LAN_IP:3443"
